import type { ReactNode } from "react";
import {
  DEFAULT_STD_DEV_OPTION,
  SUPPORTED_INTERVALS,
  type ChartType,
  type Interval,
  type NormPeriod,
  type PriceScaleModeOption,
  type StdDevOption,
} from "../types/market";
import { StdDevSelector } from "./StdDevSelector";

interface ChartToolbarProps {
  interval: Interval;
  onIntervalChange: (interval: Interval) => void;
  onFitAll: () => void;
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
  normStdDev?: StdDevOption;
  onNormStdDevChange?: (next: StdDevOption) => void;
  onOpenGuide?: () => void;
  strategyControl?: ReactNode;
}

export function ChartToolbar({
  interval,
  onIntervalChange,
  onFitAll,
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
  normStdDev = DEFAULT_STD_DEV_OPTION,
  onNormStdDevChange,
  onOpenGuide,
  strategyControl,
}: ChartToolbarProps) {
  const normPeriods: ReadonlyArray<{
    period: NormPeriod;
    active: boolean;
    borderClass: string;
  }> = [
    { period: 50, active: showIndexNorm && showNorm50, borderClass: "border-teal-500" },
    { period: 200, active: showIndexNorm && showNorm200, borderClass: "border-orange-500" },
    { period: 1000, active: showIndexNorm && showNorm1000, borderClass: "border-indigo-500" },
  ];

  return (
    <div className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#101725] divide-y divide-slate-200/70 dark:divide-slate-800/70">
      {/* Row 1: Timeframes + All + Lin/Log + Candles/HA/Line */}
      <div className="px-4 py-2 flex flex-wrap items-center justify-between gap-2">
        <div
          className="flex items-center gap-1 overflow-x-auto whitespace-nowrap"
          role="group"
          aria-label="Timeframe selector"
        >
          {SUPPORTED_INTERVALS.map((tf) => {
            const active = tf === interval;
            return (
              <button
                key={tf}
                type="button"
                aria-pressed={active}
                onClick={() => onIntervalChange(tf)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                  active
                    ? "bg-blue-600 text-white"
                    : "text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100"
                }`}
              >
                {tf}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onFitAll}
            aria-label="Fit entire asset history"
            className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b0f17] text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-800 text-xs font-semibold transition-colors"
          >
            All
          </button>

          <div
            className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b0f17] p-0.5"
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
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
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
            className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b0f17] p-0.5"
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
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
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

      {/* Row 2: Price Overlays + Index Normalization */}
      <div className="px-4 py-2 flex flex-wrap items-center justify-between gap-2">
        <div
          className="inline-flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Price overlays"
        >
          <button
            type="button"
            aria-pressed={showVolume}
            onClick={onToggleVolume}
            className={`px-2.5 py-1 rounded-md border text-xs font-medium transition-colors ${
              showVolume
                ? "bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-slate-100 border-blue-500"
                : "border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400"
            }`}
          >
            Vol
          </button>
          <button
            type="button"
            aria-pressed={showSma20}
            onClick={onToggleSma20}
            className={`px-2.5 py-1 rounded-md border text-xs font-medium transition-colors ${
              showSma20
                ? "bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-slate-100 border-sky-500"
                : "border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400"
            }`}
          >
            SMA 20
          </button>
          <button
            type="button"
            aria-pressed={showEma50}
            onClick={onToggleEma50}
            className={`px-2.5 py-1 rounded-md border text-xs font-medium transition-colors ${
              showEma50
                ? "bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-slate-100 border-amber-500"
                : "border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400"
            }`}
          >
            EMA 50
          </button>
          <button
            type="button"
            aria-pressed={showSma200}
            onClick={onToggleSma200}
            className={`px-2.5 py-1 rounded-md border text-xs font-medium transition-colors ${
              showSma200
                ? "bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-slate-100 border-violet-500"
                : "border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400"
            }`}
          >
            SMA 200
          </button>
          <button
            type="button"
            aria-pressed={showSma1000}
            onClick={onToggleSma1000}
            className={`px-2.5 py-1 rounded-md border text-xs font-medium transition-colors ${
              showSma1000
                ? "bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-slate-100 border-pink-500"
                : "border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400"
            }`}
          >
            SMA 1000
          </button>
        </div>

        <div
          className="inline-flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Index normalization"
        >
          <button
            type="button"
            aria-pressed={showIndexNorm}
            onClick={onToggleIndexNorm}
            className={`px-2.5 py-1 rounded-md border text-xs font-medium transition-colors ${
              showIndexNorm
                ? "bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-slate-100 border-teal-500"
                : "border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400"
            }`}
          >
            Idx Norm
          </button>
          <div
            className={`inline-flex items-center gap-1 pl-1.5 border-l border-slate-200 dark:border-slate-700 transition-opacity ${
              showIndexNorm ? "opacity-100" : "opacity-60"
            }`}
          >
            {normPeriods.map(({ period, active, borderClass }) => (
              <button
                key={period}
                type="button"
                title={`Index Normalization ${period}`}
                aria-pressed={active}
                onClick={() => onToggleNormPeriod(period)}
                className={`px-2 py-1 rounded-md border text-xs font-mono font-medium transition-colors ${
                  active
                    ? `bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-slate-100 ${borderClass}`
                    : "border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400"
                }`}
              >
                {period}
              </button>
            ))}
          </div>
          {onNormStdDevChange && (
            <div className="inline-flex items-center pl-1.5 border-l border-slate-200 dark:border-slate-700">
              <StdDevSelector
                value={normStdDev}
                onChange={onNormStdDevChange}
                groupLabel="Index normalization standard deviation"
                testIdPrefix="terminal-sd"
                compact
                dimmed={!showIndexNorm}
                label="σ"
                onOpenInfo={onOpenGuide}
                infoLabel="Explain Normalized Index"
                infoTitle="Explain Normalized Index & ±σ bands"
              />
            </div>
          )}
          {strategyControl && (
            <div className="inline-flex items-center pl-1.5 border-l border-slate-200 dark:border-slate-700">
              {strategyControl}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
