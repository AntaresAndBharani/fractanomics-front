import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { SlidersHorizontal, X } from "lucide-react";
import {
  MA_SPEED_AVG_LIMITS,
  MA_SPEED_AVG_PRESETS,
  type ChartType,
  type NormPeriod,
  type PriceScaleModeOption,
  type StdDevOption,
} from "../types/market";
import { acquireBodyScrollLock } from "../utils/scrollLock";
import { StdDevSelector } from "./StdDevSelector";

interface ChartControlsSheetProps {
  open: boolean;
  onClose: () => void;
  priceScaleMode: PriceScaleModeOption;
  onPriceScaleModeChange: (mode: PriceScaleModeOption) => void;
  chartType: ChartType;
  onChartTypeChange: (type: ChartType) => void;
  showVolume: boolean;
  onToggleVolume: () => void;
  showSma20: boolean;
  onToggleSma20: () => void;
  showEma50: boolean;
  onToggleEma50: () => void;
  showSma200: boolean;
  onToggleSma200: () => void;
  showSma1000: boolean;
  onToggleSma1000: () => void;
  showIndexNorm: boolean;
  onToggleIndexNorm: () => void;
  showNorm50: boolean;
  showNorm200: boolean;
  showNorm1000: boolean;
  onToggleNormPeriod: (period: NormPeriod) => void;
  normStdDev: StdDevOption;
  onNormStdDevChange?: (next: StdDevOption) => void;
  showMaSpeed: boolean;
  onToggleMaSpeed?: () => void;
  showMaSpeed50: boolean;
  showMaSpeed200: boolean;
  showMaSpeed1000: boolean;
  onToggleMaSpeedPeriod?: (period: NormPeriod) => void;
  maSpeedAvgOverride: number | null;
  avgDraft: string;
  avgError: boolean;
  onAvgDraftChange: (raw: string) => void;
  onSelectMatchMa: () => void;
  onSelectAvgPreset: (preset: number) => void;
  onOpenGuide?: () => void;
  onOpenMaSpeedGuide?: () => void;
}

export function ChartControlsSheet({
  open,
  onClose,
  priceScaleMode,
  onPriceScaleModeChange,
  chartType,
  onChartTypeChange,
  showVolume,
  onToggleVolume,
  showSma20,
  onToggleSma20,
  showEma50,
  onToggleEma50,
  showSma200,
  onToggleSma200,
  showSma1000,
  onToggleSma1000,
  showIndexNorm,
  onToggleIndexNorm,
  showNorm50,
  showNorm200,
  showNorm1000,
  onToggleNormPeriod,
  normStdDev,
  onNormStdDevChange,
  showMaSpeed,
  onToggleMaSpeed,
  showMaSpeed50,
  showMaSpeed200,
  showMaSpeed1000,
  onToggleMaSpeedPeriod,
  maSpeedAvgOverride,
  avgDraft,
  avgError,
  onAvgDraftChange,
  onSelectMatchMa,
  onSelectAvgPreset,
  onOpenGuide,
  onOpenMaSpeedGuide,
}: ChartControlsSheetProps) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return undefined;
    const previousActive =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const releaseLock = acquireBodyScrollLock();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
      }
    };

    window.addEventListener("keydown", handleKeyDown, { capture: true });
    return () => {
      window.removeEventListener("keydown", handleKeyDown, { capture: true });
      releaseLock();
      if (previousActive && previousActive.isConnected) {
        previousActive.focus();
      }
    };
  }, [open]);

  if (!open) return null;

  const normPeriods: ReadonlyArray<{
    period: NormPeriod;
    active: boolean;
    borderClass: string;
  }> = [
    { period: 50, active: showIndexNorm && showNorm50, borderClass: "border-teal-500" },
    { period: 200, active: showIndexNorm && showNorm200, borderClass: "border-orange-500" },
    { period: 1000, active: showIndexNorm && showNorm1000, borderClass: "border-indigo-500" },
  ];

  const maSpeedPeriods: ReadonlyArray<{
    period: NormPeriod;
    active: boolean;
    borderClass: string;
  }> = [
    { period: 50, active: showMaSpeed && showMaSpeed50, borderClass: "border-teal-500" },
    { period: 200, active: showMaSpeed && showMaSpeed200, borderClass: "border-orange-500" },
    { period: 1000, active: showMaSpeed && showMaSpeed1000, borderClass: "border-indigo-500" },
  ];

  return createPortal(
    <div
      data-testid="chart-controls-sheet-backdrop"
      className="fixed inset-0 z-40 flex items-end justify-center bg-slate-950/60 backdrop-blur-[1px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Chart indicators and display controls"
        data-testid="chart-controls-sheet"
        className="w-full max-h-[85dvh] rounded-t-2xl border-t border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] shadow-2xl flex flex-col overflow-hidden pb-[max(16px,env(safe-area-inset-bottom))]"
      >
        <div className="shrink-0 pt-2 pb-1 flex justify-center" aria-hidden="true">
          <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>

        <div className="shrink-0 px-4 pb-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <SlidersHorizontal className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
              Chart Indicators &amp; Display
            </h2>
          </div>
          <button
            type="button"
            data-testid="chart-controls-sheet-close"
            aria-label="Close chart indicators sheet"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 flex items-center justify-center shrink-0 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-4 text-xs">
          {/* Scale & Series */}
          <div className="space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Scale &amp; Series
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div
                className="grid grid-cols-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] p-0.5"
                role="group"
                aria-label="Price scale mode"
              >
                {(
                  [
                    { id: "linear", label: "Lin" },
                    { id: "log", label: "Log" },
                  ] as const
                ).map((item) => {
                  const active = priceScaleMode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onPriceScaleModeChange(item.id)}
                      className={`min-h-[44px] rounded-md text-xs font-medium transition-colors ${
                        active
                          ? "bg-blue-600 text-white"
                          : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>

              <div
                className="grid grid-cols-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] p-0.5"
                role="group"
                aria-label="Chart series type"
              >
                {(
                  [
                    { id: "candlestick", label: "Candles" },
                    { id: "heikinAshi", label: "HA" },
                    { id: "line", label: "Line" },
                  ] as const
                ).map((item) => {
                  const active = chartType === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onChartTypeChange(item.id)}
                      className={`min-h-[44px] rounded-md text-[11px] font-medium transition-colors px-1 ${
                        active
                          ? "bg-blue-600 text-white"
                          : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Price Overlays */}
          <div className="space-y-2" role="group" aria-label="Price overlays">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Price Overlays
            </div>
            <div className="grid grid-cols-3 gap-2">
              {[
                { label: "Vol", active: showVolume, onClick: onToggleVolume, border: "border-blue-500" },
                { label: "SMA 20", active: showSma20, onClick: onToggleSma20, border: "border-sky-500" },
                { label: "EMA 50", active: showEma50, onClick: onToggleEma50, border: "border-amber-500" },
                { label: "SMA 200", active: showSma200, onClick: onToggleSma200, border: "border-violet-500" },
                { label: "SMA 1000", active: showSma1000, onClick: onToggleSma1000, border: "border-pink-500" },
              ].map((item) => (
                <button
                  key={item.label}
                  type="button"
                  aria-pressed={item.active}
                  onClick={item.onClick}
                  className={`min-h-[44px] px-2 rounded-lg border text-xs font-medium transition-colors ${
                    item.active
                      ? `bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-slate-100 ${item.border}`
                      : "border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] text-slate-500 dark:text-slate-400"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {/* Index Normalization */}
          <div className="space-y-2" role="group" aria-label="Index normalization">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Index Normalization
              </div>
              {onOpenGuide && (
                <button
                  type="button"
                  aria-label="Explain Normalized Index"
                  onClick={() => {
                    onClose();
                    onOpenGuide();
                  }}
                  className="min-w-[36px] min-h-[36px] rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] text-xs font-mono font-bold text-slate-600 dark:text-slate-300"
                >
                  ?
                </button>
              )}
            </div>
            <div className="grid grid-cols-4 gap-2">
              <button
                type="button"
                aria-pressed={showIndexNorm}
                onClick={onToggleIndexNorm}
                className={`min-h-[44px] rounded-lg border text-xs font-medium transition-colors ${
                  showIndexNorm
                    ? "bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-slate-100 border-teal-500"
                    : "border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] text-slate-500 dark:text-slate-400"
                }`}
              >
                Idx Norm
              </button>
              {normPeriods.map(({ period, active, borderClass }) => (
                <button
                  key={period}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onToggleNormPeriod(period)}
                  className={`min-h-[44px] rounded-lg border text-xs font-mono font-medium transition-colors ${
                    active
                      ? `bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-slate-100 ${borderClass}`
                      : "border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] text-slate-500 dark:text-slate-400"
                  }`}
                >
                  {period}
                </button>
              ))}
            </div>
            {onNormStdDevChange && (
              <div className="pt-1 overflow-x-auto">
                <StdDevSelector
                  value={normStdDev}
                  onChange={onNormStdDevChange}
                  groupLabel="Index normalization standard deviation"
                  testIdPrefix="terminal-sd"
                  compact
                  dimmed={!showIndexNorm}
                  label="σ"
                />
              </div>
            )}
          </div>

          {/* MA Speed */}
          <div className="space-y-2" role="group" aria-label="MA Speed indicator">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                MA Speed Sub-Pane
              </div>
              {(onOpenMaSpeedGuide || onOpenGuide) && (
                <button
                  type="button"
                  data-testid="ma-speed-info"
                  aria-label="Explain MA Speed"
                  onClick={() => {
                    onClose();
                    (onOpenMaSpeedGuide ?? onOpenGuide)?.();
                  }}
                  className="min-w-[36px] min-h-[36px] rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] text-xs font-mono font-bold text-slate-600 dark:text-slate-300"
                >
                  ?
                </button>
              )}
            </div>
            <div className="grid grid-cols-4 gap-2">
              <button
                type="button"
                data-testid="ma-speed-toggle"
                aria-pressed={showMaSpeed}
                onClick={() => onToggleMaSpeed?.()}
                className={`min-h-[44px] rounded-lg border text-xs font-medium transition-colors ${
                  showMaSpeed
                    ? "bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-slate-100 border-orange-500"
                    : "border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] text-slate-500 dark:text-slate-400"
                }`}
              >
                MA Speed
              </button>
              {maSpeedPeriods.map(({ period, active, borderClass }) => (
                <button
                  key={period}
                  type="button"
                  data-testid={`ma-speed-period-${period}`}
                  aria-label={`MA Speed ${period}`}
                  aria-pressed={active}
                  onClick={() => onToggleMaSpeedPeriod?.(period)}
                  className={`min-h-[44px] rounded-lg border text-xs font-mono font-medium transition-colors ${
                    active
                      ? `bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-slate-100 ${borderClass}`
                      : "border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] text-slate-500 dark:text-slate-400"
                  }`}
                >
                  {period}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                data-testid="ma-speed-avg-match"
                aria-label="Match MA period for MA Speed average"
                aria-pressed={maSpeedAvgOverride === null && !avgError}
                onClick={onSelectMatchMa}
                className={`min-h-[44px] px-3 rounded-lg border text-xs font-mono font-medium transition-colors ${
                  maSpeedAvgOverride === null && !avgError
                    ? "bg-blue-600 text-white border-blue-600"
                    : "border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] text-slate-600 dark:text-slate-400"
                }`}
              >
                Avg: MA
              </button>
              <div
                className={`flex-1 min-w-[130px] min-h-[44px] inline-flex items-center gap-1.5 rounded-lg border bg-slate-50 dark:bg-[#0b0f17] px-2.5 ${
                  avgError
                    ? "border-rose-500 focus-within:ring-1 focus-within:ring-rose-500"
                    : "border-slate-200 dark:border-slate-700 focus-within:ring-1 focus-within:ring-blue-500"
                }`}
              >
                <input
                  type="text"
                  inputMode="numeric"
                  value={avgDraft}
                  onChange={(e) => onAvgDraftChange(e.target.value)}
                  data-testid="ma-speed-avg-input"
                  aria-label="MA Speed custom average period in bars"
                  aria-invalid={avgError}
                  placeholder="Custom K"
                  className="w-full min-w-0 bg-transparent text-base font-mono tabular-nums text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
                />
                <span className="text-xs font-mono text-slate-400 shrink-0">bars</span>
              </div>
            </div>

            {avgError && (
              <p
                data-testid="ma-speed-avg-error"
                className="text-xs font-mono text-rose-600 dark:text-rose-400"
              >
                Enter an integer between {MA_SPEED_AVG_LIMITS.min} and {MA_SPEED_AVG_LIMITS.max} bars.
              </p>
            )}

            <div className="flex flex-wrap items-center gap-1.5">
              {MA_SPEED_AVG_PRESETS.map((preset) => {
                const active = maSpeedAvgOverride === preset && !avgError;
                return (
                  <button
                    key={preset}
                    type="button"
                    data-testid={`ma-speed-avg-preset-${preset}`}
                    aria-label={`Set MA Speed average to ${preset} bars`}
                    aria-pressed={active}
                    onClick={() => onSelectAvgPreset(preset)}
                    className={`min-h-[40px] px-3 rounded-lg border text-xs font-mono transition-colors ${
                      active
                        ? "bg-blue-600 text-white border-blue-600"
                        : "border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] text-slate-600 dark:text-slate-400"
                    }`}
                  >
                    {preset}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="shrink-0 px-4 pt-2 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="w-full min-h-[44px] rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
