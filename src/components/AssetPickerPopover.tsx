import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Loader2, Plus, Search, Sparkles, X } from "lucide-react";
import { searchMarkets } from "../api/client";
import type {
  CatalogGroup,
  CatalogInstrument,
  SearchResultItem,
} from "../types/market";
import { acquireBodyScrollLock } from "../utils/scrollLock";
import {
  buildConstituentsByIndex,
  buildIndexSelectGroups,
} from "../utils/stockIndices";

export interface AssetPickerPopoverProps {
  open: boolean;
  onClose: () => void;
  anchorEl: HTMLElement | null;
  catalog: readonly CatalogInstrument[];
  selectedSymbols: readonly string[];
  excludedSymbols?: readonly string[];
  maxSelected?: number;
  title?: string;
  onSelectSymbol: (item: CatalogInstrument | SearchResultItem) => void;
}

const GROUP_LABELS: Readonly<Record<CatalogGroup, string>> = {
  indices: "Indices",
  stocks: "Stocks",
  commodities: "Commodities",
  etfs: "ETFs",
  crypto: "Crypto",
  crypto_etfs: "Crypto ETFs",
};

const GROUP_ORDER: readonly CatalogGroup[] = [
  "indices",
  "stocks",
  "commodities",
  "etfs",
  "crypto",
  "crypto_etfs",
];

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === "AbortError";
}

export function AssetPickerPopover({
  open,
  onClose,
  anchorEl,
  catalog,
  selectedSymbols,
  excludedSymbols = [],
  maxSelected = 8,
  title = "Add Compared Assets",
  onSelectSymbol,
}: AssetPickerPopoverProps) {
  const [query, setQuery] = useState("");
  const [groupFilter, setGroupFilter] = useState<"all" | CatalogGroup>("all");
  const [stockIndexFilter, setStockIndexFilter] = useState<string>("ALL");
  const [remoteResults, setRemoteResults] = useState<SearchResultItem[]>([]);
  const [remoteLoading, setRemoteLoading] = useState(false);
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(max-width: 767px)").matches
      : false
  );
  const [coords, setCoords] = useState<{ top: number; left: number }>({
    top: 96,
    left: 24,
  });

  const popoverRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const selectedSet = useMemo(() => new Set(selectedSymbols), [selectedSymbols]);
  const excludedSet = useMemo(() => new Set(excludedSymbols), [excludedSymbols]);
  const atLimit = selectedSymbols.length >= maxSelected;

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return undefined;
    }
    const mql = window.matchMedia("(max-width: 767px)");
    const update = () => setIsMobile(mql.matches);
    update();
    if (typeof mql.addEventListener === "function") {
      mql.addEventListener("change", update);
      return () => mql.removeEventListener("change", update);
    }
    mql.addListener?.(update);
    return () => mql.removeListener?.(update);
  }, []);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setRemoteResults([]);
      setRemoteLoading(false);
      setRemoteError(null);
      return undefined;
    }

    const releaseLock = isMobile ? acquireBodyScrollLock() : undefined;

    if (!isMobile && anchorEl && typeof anchorEl.getBoundingClientRect === "function") {
      const rect = anchorEl.getBoundingClientRect();
      const panelWidth = Math.min(440, window.innerWidth - 24);
      const left = Math.max(
        12,
        Math.min(rect.left, window.innerWidth - panelWidth - 12)
      );
      const top = Math.min(
        window.innerHeight - 160,
        Math.max(12, rect.bottom + 8)
      );
      setCoords({ top, left });
    }

    const focusTimer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 0);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
      }
    };

    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (popoverRef.current?.contains(target)) return;
      if (anchorEl?.contains(target)) return;
      onCloseRef.current();
    };

    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("mousedown", handlePointerDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("mousedown", handlePointerDown);
      releaseLock?.();
    };
  }, [open, isMobile, anchorEl]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!open || trimmed.length < 2 || typeof searchMarkets !== "function") {
      setRemoteResults([]);
      setRemoteLoading(false);
      setRemoteError(null);
      return undefined;
    }

    const controller = new AbortController();
    setRemoteLoading(true);
    setRemoteError(null);

    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const res = await searchMarkets(trimmed, 20, controller.signal);
          if (controller.signal.aborted) return;
          setRemoteResults(res.results);
          setRemoteError(null);
        } catch (err) {
          if (isAbortError(err) || controller.signal.aborted) return;
          setRemoteError(
            err instanceof Error ? err.message : "Live market search unavailable"
          );
        } finally {
          if (!controller.signal.aborted) {
            setRemoteLoading(false);
          }
        }
      })();
    }, 250);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [open, query]);

  const constituentsByIndex = useMemo(
    () => buildConstituentsByIndex(catalog),
    [catalog]
  );

  const indexSelectGroups = useMemo(
    () => buildIndexSelectGroups(constituentsByIndex),
    [constituentsByIndex]
  );

  const localGrouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    const groups = new Map<CatalogGroup, CatalogInstrument[]>();
    for (const g of GROUP_ORDER) {
      groups.set(g, []);
    }

    for (const item of catalog) {
      if (excludedSet.has(item.symbol)) continue;
      if (groupFilter !== "all" && item.group !== groupFilter) continue;
      if (
        item.group === "stocks" &&
        groupFilter === "stocks" &&
        stockIndexFilter !== "ALL" &&
        !(item.indices ?? []).includes(stockIndexFilter)
      ) {
        continue;
      }
      if (
        q &&
        !item.symbol.toLowerCase().includes(q) &&
        !item.name.toLowerCase().includes(q) &&
        !item.category.toLowerCase().includes(q) &&
        !item.upstream_symbol.toLowerCase().includes(q) &&
        !(item.indices ?? []).some((idx) => idx.toLowerCase().includes(q))
      ) {
        continue;
      }
      const list = groups.get(item.group) ?? [];
      list.push(item);
      groups.set(item.group, list);
    }

    return GROUP_ORDER.map((g) => {
      const fullItems = groups.get(g) ?? [];
      const maxPreview =
        g === "stocks" && !q
          ? groupFilter === "all"
            ? 20
            : stockIndexFilter === "ALL"
              ? 60
              : 100
          : 80;
      const items = fullItems.slice(0, maxPreview);
      return {
        group: g,
        label: GROUP_LABELS[g],
        totalCount: fullItems.length,
        truncated: fullItems.length > items.length,
        items,
      };
    }).filter((entry) => entry.totalCount > 0);
  }, [catalog, excludedSet, groupFilter, stockIndexFilter, query]);

  const liveExtras = useMemo(() => {
    const localSyms = new Set(catalog.map((c) => c.symbol));
    return remoteResults.filter(
      (item) => !excludedSet.has(item.symbol) && !localSyms.has(item.symbol)
    );
  }, [catalog, excludedSet, remoteResults]);

  if (!open || typeof document === "undefined") {
    return null;
  }

  const content = (
    <div
      ref={popoverRef}
      role="dialog"
      aria-label={title}
      data-testid="asset-picker-popover"
      style={
        isMobile
          ? undefined
          : {
              position: "fixed",
              top: `${coords.top}px`,
              left: `${coords.left}px`,
              width: "min(440px, calc(100vw - 24px))",
            }
      }
      className={
        isMobile
          ? "fixed inset-x-0 bottom-0 z-30 rounded-t-2xl border-t border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] shadow-2xl max-h-[82vh] flex flex-col"
          : "z-30 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] shadow-2xl max-h-[72vh] flex flex-col overflow-hidden"
      }
    >
      <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            {title}
          </h3>
          <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
            {selectedSymbols.length}/{maxSelected} selected
            {atLimit ? " • limit reached (unselect one to swap)" : ""}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close asset picker"
          className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 space-y-2">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            ref={inputRef}
            type="text"
            aria-label="Search assets to compare"
            maxLength={64}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search symbol or name (e.g. IBEX, NATGAS, IBIT, SOL)..."
            className="w-full pl-8 pr-8 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-cyan-500"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => setGroupFilter("all")}
            className={`px-2 py-0.5 rounded text-[11px] font-medium border transition-colors ${
              groupFilter === "all"
                ? "border-cyan-500 bg-cyan-50 dark:bg-cyan-950/40 text-cyan-700 dark:text-cyan-300"
                : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400"
            }`}
          >
            All
          </button>
          {GROUP_ORDER.map((group) => (
            <button
              key={group}
              type="button"
              onClick={() => setGroupFilter(group)}
              className={`px-2 py-0.5 rounded text-[11px] font-medium border transition-colors ${
                groupFilter === group
                  ? "border-cyan-500 bg-cyan-50 dark:bg-cyan-950/40 text-cyan-700 dark:text-cyan-300"
                  : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400"
              }`}
            >
              {GROUP_LABELS[group]}
            </button>
          ))}
        </div>

        {groupFilter === "stocks" && indexSelectGroups.length > 0 && (
          <select
            aria-label="Filter stocks by index"
            data-testid="picker-stocks-index-select"
            value={stockIndexFilter}
            onChange={(e) => setStockIndexFilter(e.target.value)}
            className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] px-2 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-cyan-500"
          >
            <option value="ALL">All Curated Indices</option>
            {indexSelectGroups.map((grp) => (
              <optgroup key={grp.country} label={grp.country}>
                {grp.options.map((opt) => (
                  <option key={opt.symbol} value={opt.symbol}>
                    {opt.label} ({opt.count})
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-2.5 space-y-3">
        {localGrouped.map((section) => (
          <div key={section.group} className="space-y-1">
            <div className="flex items-center justify-between px-1">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {section.label} ({section.totalCount})
              </span>
              {section.group === "stocks" && groupFilter === "all" && section.truncated && (
                <button
                  type="button"
                  onClick={() => setGroupFilter("stocks")}
                  className="text-[10px] font-medium text-cyan-700 dark:text-cyan-400 hover:underline"
                >
                  Browse all {section.totalCount} &rarr;
                </button>
              )}
            </div>
            <div className="space-y-1">
              {section.items.map((item) => {
                const isSelected = selectedSet.has(item.symbol);
                const disabled = !isSelected && atLimit;
                return (
                  <button
                    key={item.symbol}
                    type="button"
                    disabled={disabled}
                    data-testid={`picker-item-${item.symbol}`}
                    onClick={() => onSelectSymbol(item)}
                    className={`w-full px-2.5 py-2 rounded-lg border text-left flex items-center justify-between gap-2 transition-colors ${
                      isSelected
                        ? "border-cyan-500/70 bg-cyan-50/70 dark:bg-cyan-950/35 text-slate-900 dark:text-slate-100"
                        : "border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 text-slate-800 dark:text-slate-200 disabled:opacity-45 disabled:cursor-not-allowed"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-semibold text-xs">
                          {item.symbol}
                        </span>
                        <span className="px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-mono text-slate-500 dark:text-slate-400">
                          {item.currency}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {item.name}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium ${
                        isSelected
                          ? "bg-cyan-600 text-white"
                          : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                      }`}
                    >
                      {isSelected ? (
                        <>
                          <Check className="w-3 h-3" />
                          Selected
                        </>
                      ) : (
                        <>
                          <Plus className="w-3 h-3" />
                          Compare
                        </>
                      )}
                    </span>
                  </button>
                );
              })}
              {section.truncated && (
                <div className="px-2 py-1 text-[10px] text-slate-500 dark:text-slate-400">
                  Showing first {section.items.length} of {section.totalCount} — narrow by index or search above.
                </div>
              )}
            </div>
          </div>
        ))}

        {query.trim().length >= 2 && (
          <div className="space-y-1.5 pt-1 border-t border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between px-1">
              <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <Sparkles className="w-3 h-3 text-cyan-500" />
                Live Search (Yahoo &amp; Binance)
              </span>
              {remoteLoading && (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-500" />
              )}
            </div>

            {remoteError && (
              <div className="px-2.5 py-1.5 rounded border border-rose-500/40 bg-rose-50/70 dark:bg-rose-950/30 text-[11px] text-rose-700 dark:text-rose-300">
                {remoteError}
              </div>
            )}

            {!remoteLoading && !remoteError && liveExtras.length === 0 && (
              <div className="px-2 py-1 text-[11px] text-slate-500 dark:text-slate-400">
                No additional indices, stocks, ETFs, futures, or crypto matches for &ldquo;
                {query.trim()}&rdquo;.
              </div>
            )}

            {liveExtras.map((item) => {
              const isSelected = selectedSet.has(item.symbol);
              const disabled = !isSelected && atLimit;
              return (
                <button
                  key={item.symbol}
                  type="button"
                  disabled={disabled}
                  data-testid={`picker-live-item-${item.symbol}`}
                  onClick={() => onSelectSymbol(item)}
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-cyan-500/70 text-left flex items-center justify-between gap-2 text-slate-800 dark:text-slate-200 disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-mono font-semibold text-xs">
                        {item.symbol}
                      </span>
                      <span className="px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-mono text-slate-500 dark:text-slate-400">
                        {item.currency}
                      </span>
                      <span className="px-1 py-0.5 rounded bg-cyan-500/10 text-[10px] font-mono text-cyan-700 dark:text-cyan-300">
                        {item.provider}
                        {item.exchange ? ` • ${item.exchange}` : ""}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {item.name}
                    </div>
                  </div>
                  <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px] font-medium text-slate-700 dark:text-slate-200">
                    {isSelected ? (
                      <>
                        <Check className="w-3 h-3" />
                        Selected
                      </>
                    ) : (
                      <>
                        <Plus className="w-3 h-3" />
                        Add &amp; Compare
                      </>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {localGrouped.length === 0 && query.trim().length < 2 && (
          <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
            No matching curated assets in this category. Type 2+ characters to search
            Yahoo Finance &amp; Binance live.
          </div>
        )}
      </div>
    </div>
  );

  return createPortal(
    isMobile ? (
      <div className="fixed inset-0 z-30 bg-slate-950/50 backdrop-blur-[1px]">
        {content}
      </div>
    ) : (
      content
    ),
    document.body
  );
}
