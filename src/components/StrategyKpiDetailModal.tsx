import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useIsMobile } from "../hooks/useIsMobile";
import { acquireBodyScrollLock } from "../utils/scrollLock";

interface StrategyKpiDetailModalProps {
  open: boolean;
  titleId: string;
  title: ReactNode;
  badges?: ReactNode;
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
  badges,
  subtitle,
  headerActions,
  testId,
  escapeDisabled = false,
  onClose,
  children,
}: StrategyKpiDetailModalProps) {
  const escapeDisabledRef = useRef(escapeDisabled);
  escapeDisabledRef.current = escapeDisabled;
  const isMobile = useIsMobile();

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
      className="fixed inset-0 z-40 flex items-end md:items-center justify-center bg-slate-950/60 backdrop-blur-[1px]"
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
            ? "rounded-t-2xl max-h-[92dvh] pb-[env(safe-area-inset-bottom)]"
            : "rounded-xl max-h-[90vh] mx-4"
        }`}
      >
        <div
          className={`px-4 sm:px-5 py-3 md:py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#101725] grid grid-cols-[minmax(0,1fr)_auto] ${
            headerActions
              ? "md:grid-cols-[minmax(0,1fr)_auto_auto]"
              : "md:grid-cols-[minmax(0,1fr)_auto]"
          } items-start gap-x-2 md:gap-x-3 gap-y-2 md:gap-y-1.5 shrink-0`}
        >
          <h2
            id={titleId}
            className="col-start-1 row-start-1 min-w-0 text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100 leading-snug pt-0.5 md:pt-0 flex flex-wrap items-center gap-2"
          >
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close detail modal"
            data-testid={testId ? `${testId}-close` : undefined}
            className={`col-start-2 row-start-1 ${
              headerActions ? "md:col-start-3" : "md:col-start-2"
            } md:row-start-1 md:row-span-3 md:self-start -mr-1.5 -mt-1.5 md:mr-0 md:mt-0 min-w-[44px] min-h-[44px] md:min-w-[36px] md:min-h-[36px] rounded-md flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors shrink-0`}
          >
            <X className="w-4 h-4" />
          </button>
          {badges && (
            <div className="col-span-2 md:col-span-1 md:col-start-1 min-w-0 flex flex-wrap items-center gap-1.5">
              {badges}
            </div>
          )}
          {subtitle && (
            <div className="col-span-2 md:col-span-1 md:col-start-1 min-w-0 text-xs text-slate-600 dark:text-slate-400 leading-snug">
              {subtitle}
            </div>
          )}
          {headerActions && (
            <div className="col-span-2 md:col-span-1 md:col-start-2 md:row-start-1 md:row-span-3 md:self-start pt-0.5 md:pt-0 flex flex-wrap md:flex-nowrap items-center gap-2 shrink-0">
              {headerActions}
            </div>
          )}
        </div>

        <div className="overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-5 flex-1">
          {children}
        </div>
      </div>
    </div>,
    window.document.body
  );
}
