import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Plus, Settings2, X } from "lucide-react";
import {
  MAX_WATCHLISTS,
  MAX_WATCHLIST_NAME_LENGTH,
  MAX_WATCHLIST_SYMBOLS,
  type PortfolioWatchlist,
} from "../types/portfolio";
import { acquireBodyScrollLock } from "../utils/scrollLock";

interface WatchlistStarPopoverProps {
  open: boolean;
  symbol: string;
  anchorEl: HTMLElement | null;
  watchlists: readonly PortfolioWatchlist[];
  escapeDisabled?: boolean;
  onClose: () => void;
  onToggleSymbol: (watchlistId: string, symbol: string) => { ok: boolean; error?: string };
  onQuickCreate: (name: string, symbol: string) => { ok: boolean; error?: string };
  onOpenManager: () => void;
}

export function WatchlistStarPopover({
  open,
  symbol,
  anchorEl,
  watchlists,
  escapeDisabled = false,
  onClose,
  onToggleSymbol,
  onQuickCreate,
  onOpenManager,
}: WatchlistStarPopoverProps) {
  const [newName, setNewName] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [coords, setCoords] = useState<{ top: number; left: number }>({
    top: 96,
    left: 24,
  });
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(max-width: 767px)").matches
      : false
  );

  const popoverRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const escapeDisabledRef = useRef(escapeDisabled);
  escapeDisabledRef.current = escapeDisabled;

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
      setNewName("");
      setFeedback(null);
      return undefined;
    }
    const releaseLock = isMobile ? acquireBodyScrollLock() : undefined;

    if (!isMobile && anchorEl && typeof anchorEl.getBoundingClientRect === "function") {
      const rect = anchorEl.getBoundingClientRect();
      const width = Math.min(280, window.innerWidth - 24);
      const estHeight = Math.min(340, 140 + watchlists.length * 40);
      const left = Math.max(
        12,
        Math.min(rect.right - width, window.innerWidth - width - 12)
      );
      const fitsBelow = rect.bottom + 8 + estHeight <= window.innerHeight - 12;
      const top = fitsBelow
        ? rect.bottom + 6
        : Math.max(12, rect.top - estHeight - 6);
      setCoords({ top, left });
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !escapeDisabledRef.current && !e.defaultPrevented) {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
      }
    };

    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (
        popoverRef.current?.contains(target) ||
        anchorEl?.contains(target)
      ) {
        return;
      }
      onCloseRef.current();
    };

    window.addEventListener("keydown", handleKeyDown, { capture: true });
    window.addEventListener("mousedown", handleMouseDown);
    return () => {
      releaseLock?.();
      window.removeEventListener("keydown", handleKeyDown, { capture: true });
      window.removeEventListener("mousedown", handleMouseDown);
    };
  }, [open, isMobile, anchorEl, watchlists.length]);

  if (!open || typeof window === "undefined" || !window.document.body) {
    return null;
  }

  const atListLimit = watchlists.length >= MAX_WATCHLISTS;

  const handleQuickCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = onQuickCreate(newName, symbol);
    if (!res.ok) {
      setFeedback(res.error ?? "Could not create watchlist.");
      return;
    }
    setNewName("");
    setFeedback(null);
  };

  const panelContent = (
    <div
      ref={popoverRef}
      role="dialog"
      aria-label={`Assign ${symbol} to watchlists`}
      data-testid="watchlist-star-popover"
      style={
        isMobile
          ? undefined
          : {
              position: "fixed",
              top: coords.top,
              left: coords.left,
              width: "280px",
            }
      }
      className={`z-30 bg-white dark:bg-[#131b2b] border border-slate-200 dark:border-slate-700/90 shadow-2xl flex flex-col overflow-hidden ${
        isMobile
          ? "w-full rounded-t-2xl max-h-[82vh] p-4 pb-6 gap-3"
          : "rounded-xl max-h-[380px] p-3 gap-2.5"
      }`}
    >
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800 shrink-0">
        <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
          Watchlists for <span className="font-mono text-cyan-700 dark:text-cyan-400">{symbol}</span>
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close watchlist picker"
          className="p-1 rounded text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="space-y-1 overflow-y-auto thin-scrollbar flex-1 pr-0.5">
        {watchlists.map((wl) => {
          const checked = wl.symbols.includes(symbol);
          const isFull = !checked && wl.symbols.length >= MAX_WATCHLIST_SYMBOLS;
          return (
            <button
              key={wl.id}
              type="button"
              disabled={isFull}
              data-testid={`star-popover-item-${wl.id}`}
              aria-pressed={checked}
              title={
                isFull
                  ? `Watchlist is full (${MAX_WATCHLIST_SYMBOLS} symbols max)`
                  : undefined
              }
              onClick={() => {
                const res = onToggleSymbol(wl.id, symbol);
                if (!res.ok) {
                  setFeedback(res.error ?? "Failed to update watchlist.");
                } else {
                  setFeedback(null);
                }
              }}
              className={`w-full px-2.5 py-2 rounded-lg border text-left flex items-center justify-between gap-2 text-xs transition-colors ${
                checked
                  ? "border-cyan-500/50 bg-cyan-50 dark:bg-cyan-950/35 text-slate-900 dark:text-slate-100"
                  : "border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0b0f17]/70 text-slate-700 dark:text-slate-300 hover:border-slate-400"
              } disabled:opacity-45 disabled:cursor-not-allowed`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <span
                  className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                    checked
                      ? "bg-cyan-600 border-cyan-600 text-white"
                      : "border-slate-300 dark:border-slate-600"
                  }`}
                >
                  {checked && <Check className="w-3 h-3" />}
                </span>
                <span className="font-medium truncate">{wl.name}</span>
                {wl.isDefault && (
                  <span className="px-1 py-0.2 rounded bg-slate-200/80 dark:bg-slate-800 text-[9px] text-slate-600 dark:text-slate-400 shrink-0">
                    Default
                  </span>
                )}
              </span>
              <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 shrink-0">
                {wl.symbols.length}/{MAX_WATCHLIST_SYMBOLS}
              </span>
            </button>
          );
        })}
      </div>

      {!atListLimit && (
        <form
          onSubmit={handleQuickCreateSubmit}
          className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1.5 shrink-0"
        >
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              data-testid="star-popover-new-input"
              aria-label="New watchlist name"
              value={newName}
              maxLength={MAX_WATCHLIST_NAME_LENGTH}
              onChange={(e) => {
                setNewName(e.target.value);
                if (feedback) setFeedback(null);
              }}
              placeholder="+ New watchlist..."
              className={`flex-1 min-w-0 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-cyan-500 ${
                isMobile ? "text-base" : "text-xs"
              }`}
            />
            <button
              type="submit"
              data-testid="star-popover-new-submit"
              className="px-2.5 py-1.5 rounded-md bg-cyan-600 text-white text-xs font-medium hover:bg-cyan-700 inline-flex items-center gap-1 shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add</span>
            </button>
          </div>
          {feedback && (
            <p className="text-[11px] text-rose-600 dark:text-rose-400">{feedback}</p>
          )}
        </form>
      )}

      <div className="flex items-center justify-end pt-1 shrink-0">
        <button
          type="button"
          data-testid="star-popover-manage-btn"
          onClick={() => {
            onClose();
            onOpenManager();
          }}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-cyan-700 dark:text-cyan-400 hover:underline"
        >
          <Settings2 className="w-3 h-3" />
          <span>Manage watchlists…</span>
        </button>
      </div>
    </div>
  );

  if (isMobile) {
    return createPortal(
      <div
        className="fixed inset-0 z-30 flex items-end justify-center bg-slate-950/60 backdrop-blur-[1px]"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) {
            onClose();
          }
        }}
      >
        {panelContent}
      </div>,
      window.document.body
    );
  }

  return createPortal(panelContent, window.document.body);
}
