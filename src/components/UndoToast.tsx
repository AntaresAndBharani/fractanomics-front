import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

export interface UndoToastState {
  id: number;
  message: string;
  undoLabel?: string;
  onUndo?: () => void;
}

interface UndoToastProps {
  toast: UndoToastState | null;
  onDismiss: () => void;
  durationMs?: number;
}

export function UndoToast({ toast, onDismiss, durationMs = 5000 }: UndoToastProps) {
  // Keep the latest onDismiss in a ref so parent re-renders (which usually pass a fresh
  // inline callback) do not restart the auto-dismiss timer.
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => onDismissRef.current(), durationMs);
    return () => window.clearTimeout(timer);
  }, [toast, durationMs]);

  if (!toast || typeof window === "undefined") return null;

  return createPortal(
    <div
      className="fixed left-1/2 -translate-x-1/2 md:left-auto md:translate-x-0 md:right-5 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] md:bottom-5 z-50 max-w-[calc(100vw-2rem)]"
      role="status"
      aria-live="polite"
    >
      <div className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#131b2b] border border-cyan-500/60 shadow-xl text-xs text-slate-900 dark:text-slate-100">
        <span className="min-w-0 truncate">{toast.message}</span>
        {toast.onUndo && (
          <button
            type="button"
            onClick={() => {
              toast.onUndo?.();
              onDismiss();
            }}
            className="shrink-0 font-semibold text-cyan-600 dark:text-cyan-400 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 rounded px-1 py-0.5"
          >
            {toast.undoLabel ?? "Undo"}
          </button>
        )}
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="shrink-0 p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>,
    window.document.body
  );
}
