import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X, Zap } from "lucide-react";
import type { WatchlistIndexRule, WatchlistRuleMode } from "../../types/portfolio";
import { computePresetCount } from "../../utils/watchlistRules";
import { useIsMobile } from "../../hooks/useIsMobile";
import { useSheetBackNavigation } from "../../hooks/useSheetBackNavigation";

interface CustomPresetPopoverProps {
  open: boolean;
  indexId: string;
  indexLabel: string;
  totalCount: number;
  targetWatchlistName: string;
  initialRule?: WatchlistIndexRule | null;
  onApply: (mode: WatchlistRuleMode, value: number) => void;
  onClose: () => void;
}

export function CustomPresetPopover({
  open,
  indexId,
  indexLabel,
  totalCount,
  targetWatchlistName,
  initialRule,
  onApply,
  onClose,
}: CustomPresetPopoverProps) {
  const isMobile = useIsMobile();
  const [mode, setMode] = useState<"top_n" | "top_pct">(
    initialRule?.mode === "top_n" ? "top_n" : "top_pct"
  );
  const [rawVal, setRawVal] = useState<string>(() => {
    if (initialRule?.mode === "top_n" && initialRule.value) return String(initialRule.value);
    if (initialRule?.mode === "top_pct" && initialRule.value) return String(initialRule.value);
    return "25";
  });
  const inputRef = useRef<HTMLInputElement | null>(null);

  useSheetBackNavigation(open && isMobile, onClose);

  useEffect(() => {
    if (!open) return;
    if (initialRule?.mode === "top_n" && initialRule.value) {
      setMode("top_n");
      setRawVal(String(initialRule.value));
    } else if (initialRule?.mode === "top_pct" && initialRule.value) {
      setMode("top_pct");
      setRawVal(String(initialRule.value));
    } else {
      setMode("top_pct");
      setRawVal("25");
    }
    const id = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => window.cancelAnimationFrame(id);
  }, [open, initialRule]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open || typeof window === "undefined") return null;

  const maxVal = mode === "top_pct" ? 100 : Math.max(1, totalCount);
  const parsed = Number(rawVal);
  const isValid =
    rawVal.trim() !== "" &&
    Number.isInteger(parsed) &&
    parsed >= 1 &&
    parsed <= maxVal;
  const previewCount = isValid ? computePresetCount(totalCount, mode, parsed) : 0;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValid) return;
    onApply(mode, parsed);
    onClose();
  };

  return createPortal(
    <div className="fixed inset-0 z-40 flex items-end md:items-center justify-center bg-slate-950/60 backdrop-blur-[1px]">
      <div className="absolute inset-0" onClick={onClose} />
      <form
        onSubmit={handleSubmit}
        role="dialog"
        aria-modal="true"
        aria-label={`Custom live rule for ${indexLabel}`}
        className="relative z-10 w-full md:max-w-sm rounded-t-2xl md:rounded-xl bg-white dark:bg-[#131b2b] border border-slate-200 dark:border-slate-700 shadow-2xl p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] md:pb-4 space-y-3"
      >
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2.5">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-cyan-600 dark:text-cyan-400">
              <Zap className="w-3.5 h-3.5" />
              <span>Live Index Rule · Market Cap</span>
            </div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate mt-0.5">
              {indexId} · {indexLabel} ({totalCount})
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close custom preset dialog"
            className="p-1 rounded-lg text-slate-400 hover:text-slate-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="inline-flex w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] p-1 text-xs">
          <button
            type="button"
            onClick={() => {
              setMode("top_n");
              setRawVal(String(Math.min(15, Math.max(1, totalCount))));
            }}
            className={`flex-1 py-1.5 rounded-md font-medium transition-colors ${
              mode === "top_n"
                ? "bg-cyan-600 text-white font-semibold"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
            }`}
          >
            Top Count
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("top_pct");
              setRawVal("25");
            }}
            className={`flex-1 py-1.5 rounded-md font-medium transition-colors ${
              mode === "top_pct"
                ? "bg-cyan-600 text-white font-semibold"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
            }`}
          >
            Top Percentage (%)
          </button>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs">
            <label htmlFor="custom-rule-input" className="text-slate-600 dark:text-slate-300">
              {mode === "top_pct" ? "Percentage (1%–100%)" : `Top N stocks (1–${maxVal})`}
            </label>
            <input
              ref={inputRef}
              id="custom-rule-input"
              type="number"
              inputMode="numeric"
              min={1}
              max={maxVal}
              step={1}
              value={rawVal}
              onChange={(e) => setRawVal(e.target.value)}
              className={`w-20 px-2 py-1 rounded-lg border text-right font-mono tabular-nums text-xs bg-slate-50 dark:bg-[#0b0f17] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 ${
                isValid
                  ? "border-slate-300 dark:border-slate-700 focus:ring-cyan-500"
                  : "border-rose-500 focus:ring-rose-500"
              }`}
            />
          </div>
          <input
            type="range"
            min={1}
            max={maxVal}
            value={isValid ? parsed : 1}
            onChange={(e) => setRawVal(e.target.value)}
            aria-label="Adjust custom rule value"
            className="w-full accent-cyan-500"
          />
          {!isValid && (
            <p className="text-[11px] text-rose-600 dark:text-rose-400">
              Enter a whole number between 1 and {maxVal}
              {mode === "top_pct" ? "%" : ""}.
            </p>
          )}
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0b0f17] p-2.5 text-xs text-slate-600 dark:text-slate-300">
          {isValid ? (
            <>
              Will follow{" "}
              <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                {previewCount}
              </span>{" "}
              stock{previewCount === 1 ? "" : "s"} in{" "}
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {targetWatchlistName}
              </span>{" "}
              <span className="text-slate-500 dark:text-slate-400">(Math.ceil rounding)</span>.
            </>
          ) : (
            <span>Adjust the value above to preview the rule count.</span>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!isValid}
            className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white text-xs font-semibold"
          >
            Apply Live Rule
          </button>
        </div>
      </form>
    </div>,
    window.document.body
  );
}
