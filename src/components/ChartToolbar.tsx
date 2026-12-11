import {
  SUPPORTED_INTERVALS,
  type ChartType,
  type Interval,
  type PriceScaleModeOption,
} from "../types/market";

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
}: ChartToolbarProps) {
  return (
    <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#101725] flex flex-wrap items-center justify-between gap-2">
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

        <div className="inline-flex flex-wrap items-center gap-1.5">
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
        </div>
      </div>
    </div>
  );
}
