import { Activity, AlertCircle, AlertTriangle } from "lucide-react";
import type { Interval } from "../types/market";

export function StaleBanner({
  warning,
  onRetry,
}: {
  warning: string | null;
  onRetry: () => void;
}) {
  return (
    <div
      role="status"
      data-testid="stale-banner"
      className="border-b border-amber-500/70 bg-amber-50 dark:bg-amber-950/30 px-4 py-2"
    >
      <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300 font-medium">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            {warning || "Daily history snapshot or market feed delayed — displaying cached data."}
          </span>
        </div>
        <button
          type="button"
          onClick={onRetry}
          className="px-2.5 py-1 rounded border border-amber-500 text-amber-800 dark:text-amber-300 font-medium hover:opacity-80"
        >
          Retry live fetch
        </button>
      </div>
    </div>
  );
}

export function ChartLoadingState() {
  const heights = [
    "h-2/5",
    "h-3/5",
    "h-1/2",
    "h-4/5",
    "h-2/3",
    "h-3/4",
    "h-5/6",
    "h-3/5",
    "h-4/5",
    "h-2/3",
  ];
  return (
    <div
      data-testid="chart-loading"
      className="absolute inset-0 p-4 flex flex-col justify-between bg-white dark:bg-[#131b2b]"
    >
      <div className="flex items-end gap-2 h-full pt-8 pb-6 px-4 animate-pulse">
        {heights.map((heightClass, idx) => (
          <div
            key={idx}
            className={`flex-1 ${heightClass} rounded bg-slate-200 dark:bg-slate-800`}
          />
        ))}
      </div>
      <div className="text-center text-xs text-slate-500 dark:text-slate-400 pb-2">
        Loading normalized daily history…
      </div>
    </div>
  );
}

export function ChartEmptyState({
  symbol,
  interval,
  onSwitchDaily,
  onReload,
}: {
  symbol: string;
  interval: Interval;
  onSwitchDaily: () => void;
  onReload: () => void;
}) {
  return (
    <div
      data-testid="chart-empty"
      className="absolute inset-0 p-6 flex flex-col items-center justify-center text-center bg-white dark:bg-[#131b2b]"
    >
      <div className="w-11 h-11 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-500 dark:text-slate-400 mb-3">
        <Activity className="w-5 h-5" />
      </div>
      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1">
        No candle data for this interval
      </h3>
      <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mb-4">
        The daily history snapshot returned zero OHLCV bars for{" "}
        <span className="font-mono text-slate-900 dark:text-slate-100">{symbol}</span> (
        <span className="font-mono text-slate-900 dark:text-slate-100">{interval}</span>). Ensure the
        scheduled daily sync job has populated storage.
      </p>
      <div className="flex flex-wrap items-center justify-center gap-2">
        {interval !== "1D" && (
          <button
            type="button"
            onClick={onSwitchDaily}
            className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium hover:opacity-90"
          >
            Switch to 1D view
          </button>
        )}
        <button
          type="button"
          onClick={onReload}
          className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs font-medium hover:opacity-90"
        >
          Reload
        </button>
      </div>
    </div>
  );
}

export function ChartErrorState({
  error,
  onRetry,
}: {
  error: string;
  onRetry: () => void;
}) {
  return (
    <div
      role="alert"
      data-testid="chart-error"
      className="absolute inset-0 p-6 flex flex-col items-center justify-center text-center bg-white dark:bg-[#131b2b]"
    >
      <div className="w-11 h-11 rounded-full bg-slate-100 dark:bg-slate-800 border border-rose-500 flex items-center justify-center text-rose-500 mb-3">
        <AlertCircle className="w-5 h-5" />
      </div>
      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1">
        Unable to load market data
      </h3>
      <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mb-4 font-mono">{error}</p>
      <button
        type="button"
        onClick={onRetry}
        className="px-3.5 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium hover:opacity-90"
      >
        Retry Request
      </button>
    </div>
  );
}
