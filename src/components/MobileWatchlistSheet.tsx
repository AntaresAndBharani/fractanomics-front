import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { acquireBodyScrollLock } from "../utils/scrollLock";
import { useSheetBackNavigation } from "../hooks/useSheetBackNavigation";

interface MobileWatchlistSheetProps {
  open: boolean;
  onClose: () => void;
  escapeDisabled?: boolean;
  children: ReactNode;
}

export function MobileWatchlistSheet({
  open,
  onClose,
  escapeDisabled = false,
  children,
}: MobileWatchlistSheetProps) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const escapeDisabledRef = useRef(escapeDisabled);
  escapeDisabledRef.current = escapeDisabled;

  useSheetBackNavigation(open, () => {
    if (!escapeDisabledRef.current) onCloseRef.current();
  });

  useEffect(() => {
    if (!open) return undefined;
    const previousActive =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const releaseLock = acquireBodyScrollLock();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === "Escape" &&
        !escapeDisabledRef.current &&
        !event.defaultPrevented
      ) {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      releaseLock();
      if (previousActive && previousActive.isConnected) {
        previousActive.focus();
      }
    };
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div
      data-testid="mobile-watchlist-sheet-backdrop"
      className="fixed inset-0 z-30 flex items-end justify-center bg-slate-950/60 backdrop-blur-[1px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Markets and watchlists"
        data-testid="mobile-watchlist-sheet"
        className="w-full h-[88dvh] max-h-[88dvh] rounded-t-2xl border-t border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] shadow-2xl flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]"
      >
        <div className="shrink-0 pt-2 pb-1 flex justify-center" aria-hidden="true">
          <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>
        <div className="shrink-0 px-3 pb-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
              Markets &amp; Watchlists
            </h2>
          </div>
          <button
            type="button"
            data-testid="mobile-watchlist-sheet-close"
            aria-label="Close markets drawer"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 flex items-center justify-center shrink-0 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          {children}
        </div>
      </div>
    </div>,
    document.body
  );
}
