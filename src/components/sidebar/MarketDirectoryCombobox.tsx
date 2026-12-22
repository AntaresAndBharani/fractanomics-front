import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search, X } from "lucide-react";
import type { MarketDirectoryItem } from "../../utils/stockIndices";
import { useIsMobile } from "../../hooks/useIsMobile";
import { useSheetBackNavigation } from "../../hooks/useSheetBackNavigation";

interface MarketDirectoryComboboxProps {
  items: readonly MarketDirectoryItem[];
  selectedId: string;
  onSelect: (item: MarketDirectoryItem) => void;
}

export function MarketDirectoryCombobox({
  items,
  selectedId,
  onSelect,
}: MarketDirectoryComboboxProps) {
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useSheetBackNavigation(open && isMobile, () => setOpen(false));

  useEffect(() => {
    if (open) {
      const id = window.requestAnimationFrame(() => inputRef.current?.focus());
      return () => window.cancelAnimationFrame(id);
    }
    setQuery("");
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (isMobile) return; // mobile uses a backdrop-dismissed portal sheet
      if (!rootRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, isMobile]);

  const selected = useMemo(
    () => items.find((i) => i.id === selectedId) ?? items[0],
    [items, selectedId]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (i) =>
        i.shortCode.toLowerCase().includes(q) ||
        i.label.toLowerCase().includes(q) ||
        i.fullLabel.toLowerCase().includes(q) ||
        (i.country ?? "").toLowerCase().includes(q)
    );
  }, [items, query]);

  const stocksByIndex = useMemo(
    () => filtered.filter((i) => i.section === "stocks_by_index"),
    [filtered]
  );
  const assetClasses = useMemo(
    () => filtered.filter((i) => i.section === "asset_classes"),
    [filtered]
  );

  const renderGroup = (heading: string, list: readonly MarketDirectoryItem[]) => {
    if (list.length === 0) return null;
    return (
      <div role="group" aria-label={heading} className="space-y-0.5">
        <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          {heading}
        </div>
        {list.map((item) => {
          const isActive = item.id === selectedId;
          return (
            <button
              key={item.id}
              type="button"
              role="option"
              data-testid={`market-dir-option-${item.id}`}
              aria-selected={isActive}
              onClick={() => {
                onSelect(item);
                setOpen(false);
              }}
              className={`w-full flex items-center justify-between gap-2 px-2.5 ${
                isMobile ? "min-h-[44px]" : "py-1.5"
              } rounded-lg text-xs transition-colors ${
                isActive
                  ? "bg-cyan-50 dark:bg-cyan-950/35 text-cyan-700 dark:text-cyan-300 font-semibold"
                  : "text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/70"
              }`}
            >
              <span className="flex items-center gap-1.5 min-w-0">
                {isActive ? (
                  <Check className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <span className="w-3.5 shrink-0" />
                )}
                <span className="truncate">{item.fullLabel}</span>
              </span>
              <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                {item.count}
              </span>
            </button>
          );
        })}
      </div>
    );
  };

  const panelBody = (
    <div className="space-y-2">
      <div className="relative">
        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter indices or asset classes…"
          className="w-full pl-8 pr-7 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-cyan-500"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery("")}
            aria-label="Clear filter"
            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
      <div
        role="listbox"
        className={`${isMobile ? "max-h-[55dvh]" : "max-h-64"} overflow-y-auto thin-scrollbar overscroll-y-contain space-y-2`}
      >
        {renderGroup("Stocks by Index", stocksByIndex)}
        {renderGroup("Asset Classes", assetClasses)}
        {filtered.length === 0 && (
          <div className="py-4 text-center text-xs text-slate-500 dark:text-slate-400">
            No matching markets for “{query}”.
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        data-testid="market-dir-trigger"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`w-full flex items-center justify-between gap-2 px-2.5 ${
          isMobile ? "min-h-[44px]" : "min-h-[34px]"
        } rounded-lg border border-slate-300 dark:border-slate-700 hover:border-cyan-500/60 bg-slate-50 dark:bg-[#0b0f17] text-xs font-semibold text-slate-900 dark:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500`}
      >
        <span className="truncate">
          {selected ? selected.fullLabel : "Select market"}{" "}
          {selected && (
            <span className="font-mono font-normal text-slate-500 dark:text-slate-400">
              ({selected.count})
            </span>
          )}
        </span>
        <ChevronDown className="w-3.5 h-3.5 shrink-0 text-slate-400" />
      </button>

      {open && !isMobile && (
        <div className="absolute left-0 right-0 top-full mt-1 z-40 rounded-xl bg-white dark:bg-[#131b2b] border border-slate-200 dark:border-slate-700 shadow-2xl p-2">
          {panelBody}
        </div>
      )}

      {open &&
        isMobile &&
        typeof window !== "undefined" &&
        createPortal(
          <div className="fixed inset-0 z-40 flex items-end justify-center bg-slate-950/60 backdrop-blur-[1px]">
            <div className="absolute inset-0" onClick={() => setOpen(false)} />
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Browse markets and stock indices"
              className="relative z-10 w-full rounded-t-2xl bg-white dark:bg-[#131b2b] border-t border-slate-200 dark:border-slate-700 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] space-y-3"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Markets & Stock Indices
                </h3>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="text-xs font-medium text-slate-500 dark:text-slate-400"
                >
                  Close
                </button>
              </div>
              {panelBody}
            </div>
          </div>,
          window.document.body
        )}
    </div>
  );
}
