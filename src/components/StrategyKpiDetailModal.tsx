import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { acquireBodyScrollLock } from "../utils/scrollLock";

interface StrategyKpiDetailModalProps {
  open: boolean;
  titleId: string;
  title: ReactNode;
  subtitle?: ReactNode;
  headerActions?: ReactNode;
  testId?: string;
  escapeDisabled?: boolean;
  onClose: () => void;
  children: ReactNode;
}

export function StrategyKpiDetailModal({
  open,
  titleId,
  title,
  subtitle,
  headerActions,
  testId,
  escapeDisabled = false,
  onClose,
  children,
}: StrategyKpiDetailModalProps) {
  const escapeDisabledRef = useRef(escapeDisabled);
  escapeDisabledRef.current = escapeDisabled;

  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(max-width: 767px)").matches
      : false
  );

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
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
    if (!open) return;
    return acquireBodyScrollLock();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !escapeDisabledRef.current && !e.defaultPrevented) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown, { capture: true });
    return () =>
      window.removeEventListener("keydown", handleKeyDown, { capture: true });
  }, [open, onClose]);

  if (!open || typeof window === "undefined" || !window.document.body) {
    return null;
  }

  return createPortal(
    <div
      data-testid={testId ? `${testId}-backdrop` : undefined}
      className="fixed inset-0 z-30 flex items-end md:items-center justify-center bg-slate-950/60 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid={testId}
        className={`w-full md:max-w-5xl bg-white dark:bg-[#131b2b] border border-slate-200 dark:border-slate-700 shadow-2xl flex flex-col overflow-hidden ${
          isMobile
            ? "rounded-t-2xl max-h-[92dvh]"
            : "rounded-xl max-h-[90vh] mx-4"
        }`}
      >
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#101725] flex flex-wrap items-start justify-between gap-3 shrink-0">
          <div className="min-w-0 flex-1 space-y-1">
            <h2
              id={titleId}
              className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100 flex flex-wrap items-center gap-2"
            >
              {title}
            </h2>
            {subtitle && (
              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                {subtitle}
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {headerActions}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close detail modal"
              data-testid={testId ? `${testId}-close` : undefined}
              className="min-w-[36px] min-h-[36px] rounded-md flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-5 flex-1">
          {children}
        </div>
      </div>
    </div>,
    window.document.body
  );
}
