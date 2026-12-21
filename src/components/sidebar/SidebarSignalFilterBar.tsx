import type { WatchlistStrategyProgress } from "../../hooks/useWatchlistStrategy";
import {
  SIGNAL_FILTER_DEFS,
  signalDotClass,
  type StockSignalFilter,
} from "./types";

interface SidebarSignalFilterBarProps {
  signalCounts: Readonly<Record<string, number>>;
  activeFilter: StockSignalFilter;
  onFilterChange: (filter: StockSignalFilter) => void;
  strategyProgress?: WatchlistStrategyProgress;
  scanUnitLabel?: string;
}

export function SidebarSignalFilterBar({
  signalCounts,
  activeFilter,
  onFilterChange,
  strategyProgress,
  scanUnitLabel = "assets",
}: SidebarSignalFilterBarProps) {
  return (
    <div className="space-y-1.5 pt-0.5">
      {strategyProgress && strategyProgress.total > 0 && (
        <div data-testid="strategy-scan-progress" className="space-y-1">
          <div className="flex items-center justify-between text-[10px] font-mono text-slate-500 dark:text-slate-400">
            <span>
              {strategyProgress.scanning
                ? `Scanning ${strategyProgress.scanned}/${strategyProgress.total}...`
                : `Scanned ${strategyProgress.total} ${scanUnitLabel}`}
            </span>
            {strategyProgress.errors > 0 && (
              <span className="text-amber-600 dark:text-amber-400">
                {strategyProgress.errors} unavailable
              </span>
            )}
          </div>
          {strategyProgress.scanning && (
            <div className="h-1 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-cyan-500 transition-all duration-150"
                style={{
                  width: `${Math.min(
                    100,
                    Math.round(
                      (strategyProgress.scanned / strategyProgress.total) * 100
                    )
                  )}%`,
                }}
              />
            </div>
          )}
        </div>
      )}

      <div
        role="group"
        aria-label="Filter by 1D strategy signal"
        className="flex flex-wrap items-center gap-1"
      >
        {SIGNAL_FILTER_DEFS.map((def) => {
          const active = activeFilter === def.id;
          const count = signalCounts[def.id] ?? 0;
          return (
            <button
              key={def.id}
              type="button"
              data-testid={`signal-filter-${def.id}`}
              aria-pressed={active}
              onClick={() => onFilterChange(def.id)}
              className={`px-1.5 py-0.5 rounded-full border text-[10px] font-mono inline-flex items-center gap-1 transition-colors ${
                active
                  ? "border-cyan-600 bg-cyan-600 text-white font-semibold"
                  : "border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#0b0f17] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:border-cyan-500/50"
              }`}
            >
              {def.id !== "all" && !active && (
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${signalDotClass(def.id)}`}
                  aria-hidden="true"
                />
              )}
              <span>
                {def.label} ({count})
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
