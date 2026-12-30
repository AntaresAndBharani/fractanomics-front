import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Plus, Star, Zap } from "lucide-react";
import { isReadOnlyWatchlistId } from "../../types/ibkr";
import type { PortfolioWatchlist } from "../../types/portfolio";
import { MAX_WATCHLIST_NAME_LENGTH } from "../../types/portfolio";
import { useIsMobile } from "../../hooks/useIsMobile";
import { useSheetBackNavigation } from "../../hooks/useSheetBackNavigation";

interface ActiveTargetBarProps {
  watchlists: readonly PortfolioWatchlist[];
  activeWatchlist: PortfolioWatchlist;
  resolvedCountById: ReadonlyMap<string, number>;
  onSelectWatchlist: (id: string) => void;
  onCreateWatchlist: (name: string) => { ok: boolean; error?: string; watchlist?: PortfolioWatchlist };
  onOpenManage: () => void;
}

export function ActiveTargetBar({
  watchlists,
  activeWatchlist,
  resolvedCountById,
  onSelectWatchlist,
  onCreateWatchlist,
  onOpenManage,
}: ActiveTargetBarProps) {
  const editableWatchlists = watchlists.filter((wl) => !isReadOnlyWatchlistId(wl.id));
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useSheetBackNavigation(open && isMobile, () => setOpen(false));

  useEffect(() => {
    if (!open || isMobile) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (rootRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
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

  const activeCount = resolvedCountById.get(activeWatchlist.id) ?? activeWatchlist.symbols.length;

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const res = onCreateWatchlist(newName);
    if (!res.ok) {
      setCreateError(res.error ?? "Could not create watchlist.");
      return;
    }
    setNewName("");
    setCreateError(null);
    if (res.watchlist) {
      onSelectWatchlist(res.watchlist.id);
    }
    setOpen(false);
  };

  const menuContent = (
    <div className="space-y-2">
      <div className="max-h-56 overflow-y-auto thin-scrollbar space-y-1">
        {editableWatchlists.map((wl) => {
          const isSelected = wl.id === activeWatchlist.id;
          const count = resolvedCountById.get(wl.id) ?? wl.symbols.length;
          const ruleCount = wl.rules?.length ?? 0;
          return (
            <button
              key={wl.id}
              type="button"
              onClick={() => {
                onSelectWatchlist(wl.id);
                setOpen(false);
              }}
              className={`w-full flex items-center justify-between gap-2 px-2.5 ${
                isMobile ? "min-h-[44px]" : "py-1.5"
              } rounded-lg text-xs transition-colors ${
                isSelected
                  ? "bg-cyan-50 dark:bg-cyan-950/35 text-cyan-700 dark:text-cyan-300 font-semibold"
                  : "text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/70"
              }`}
            >
              <span className="flex items-center gap-1.5 min-w-0">
                {isSelected ? (
                  <Check className="w-3.5 h-3.5 shrink-0" />
                ) : wl.isDefault ? (
                  <Star className="w-3 h-3 shrink-0 fill-cyan-500 text-cyan-500" />
                ) : (
                  <span className="w-3.5 shrink-0" />
                )}
                <span className="truncate">{wl.name}</span>
                {wl.isDefault && (
                  <span className="text-[10px] font-medium text-slate-400 shrink-0">Default</span>
                )}
              </span>
              <span className="flex items-center gap-1.5 shrink-0 font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                {ruleCount > 0 && (
                  <span className="inline-flex items-center gap-0.5 text-cyan-600 dark:text-cyan-400">
                    <Zap className="w-3 h-3" />
                    {ruleCount}
                  </span>
                )}
                <span>{count}</span>
              </span>
            </button>
          );
        })}
      </div>

      <form onSubmit={handleCreate} className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1">
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={newName}
            maxLength={MAX_WATCHLIST_NAME_LENGTH}
            onChange={(e) => {
              setNewName(e.target.value);
              if (createError) setCreateError(null);
            }}
            placeholder="New watchlist…"
            className="flex-1 min-w-0 px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-cyan-500"
          />
          <button
            type="submit"
            disabled={!newName.trim()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white text-xs font-semibold shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Add
          </button>
        </div>
        {createError && (
          <p className="text-[11px] text-rose-600 dark:text-rose-400">{createError}</p>
        )}
      </form>

      <div className="flex justify-end pt-1">
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            onOpenManage();
          }}
          className="text-[11px] font-medium text-cyan-600 dark:text-cyan-400 hover:underline"
        >
          Manage watchlists…
        </button>
      </div>
    </div>
  );

  return (
    <div
      ref={rootRef}
      className="relative px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#101725] flex items-center justify-between gap-2 text-xs"
    >
      <div className="flex items-center gap-1.5 min-w-0">
        <span className="text-slate-500 dark:text-slate-400 shrink-0">Adding to:</span>
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-label={`Active target watchlist: ${activeWatchlist.name}, ${activeCount} assets`}
          className={`inline-flex items-center gap-1 px-2 ${
            isMobile ? "min-h-[36px]" : "py-1"
          } rounded-lg border border-cyan-500/50 bg-cyan-50 dark:bg-cyan-950/35 text-cyan-700 dark:text-cyan-300 font-semibold min-w-0 max-w-[165px] hover:border-cyan-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500`}
        >
          {activeWatchlist.isDefault && (
            <Star className="w-3 h-3 shrink-0 fill-cyan-500 text-cyan-500" />
          )}
          <span className="truncate">{activeWatchlist.name}</span>
          <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-80" />
        </button>
      </div>
      <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
        {activeCount} active
      </span>

      {open && !isMobile && (
        <div
          ref={menuRef}
          role="dialog"
          aria-label="Choose active target watchlist"
          className="absolute left-3 right-3 top-full mt-1 z-40 rounded-xl bg-white dark:bg-[#131b2b] border border-slate-200 dark:border-slate-700 shadow-2xl p-2"
        >
          {menuContent}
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
              aria-label="Choose active target watchlist"
              className="relative z-10 w-full rounded-t-2xl bg-white dark:bg-[#131b2b] border-t border-slate-200 dark:border-slate-700 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] space-y-3"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Target watchlist for 1-click add
                </h3>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="text-xs font-medium text-slate-500 dark:text-slate-400"
                >
                  Done
                </button>
              </div>
              {menuContent}
            </div>
          </div>,
          window.document.body
        )}
    </div>
  );
}
