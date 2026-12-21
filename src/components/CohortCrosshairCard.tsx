import { AlertTriangle, X } from "lucide-react";
import type { StrategyChartEvent, TradeCohort } from "../strategies/types";
import type { Interval } from "../types/market";
import { formatPrice, formatSignedChange, formatSignedPercent } from "../utils/format";

interface CohortCrosshairCardProps {
  strategyEnabled: boolean;
  interval: Interval;
  decimals: number;
  cohorts: readonly TradeCohort[];
  activeCohortId: string | null;
  inspectedBarIsoDate: string | null;
  inspectedEvents: readonly StrategyChartEvent[];
  inspectedPinned: boolean;
  onFocusCohort: (cohortId: string | null) => void;
  onClearInspection: () => void;
  onSwitchToDaily: () => void;
}

function formatStatusLabel(status: TradeCohort["status"]): string {
  switch (status) {
    case "open_pre_tp1":
      return "Open (Pre-TP1)";
    case "open_post_tp1":
      return "Open (BE Protected)";
    case "closed_full_tp":
      return "Full TP";
    case "closed_breakeven":
      return "Breakeven";
    case "closed_sl":
      return "Initial SL";
    case "closed_time_stop":
      return "Time Stop";
    case "closed_portfolio_exit":
      return "Portfolio Exit";
  }
}

export function CohortCrosshairCard({
  strategyEnabled,
  interval,
  decimals,
  cohorts,
  activeCohortId,
  inspectedBarIsoDate,
  inspectedEvents,
  inspectedPinned,
  onFocusCohort,
  onClearInspection,
  onSwitchToDaily,
}: CohortCrosshairCardProps) {
  if (!strategyEnabled) return null;

  const isDriftedTf = interval !== "1D";
  const focusedCohort = activeCohortId
    ? cohorts.find((c) => c.id === activeCohortId) ?? null
    : null;
  const singleBarCohort =
    !focusedCohort && inspectedEvents.length === 1
      ? cohorts.find((c) => c.id === inspectedEvents[0].cohortId) ?? null
      : null;

  const displayedCohort = focusedCohort ?? singleBarCohort;
  const showClusterList = !focusedCohort && inspectedEvents.length > 1;
  const showCard = !isDriftedTf && (displayedCohort !== null || showClusterList);

  if (!isDriftedTf && !showCard) {
    return null;
  }

  return (
    <div className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-between p-2.5 sm:p-3">
      <div className="flex items-start justify-between gap-2">
        {/* Top-left floating cohort card (Desktop/Tablet) */}
        {showCard ? (
          <div
            data-testid="cohort-crosshair-card"
            className="pointer-events-auto hidden md:block w-72 rounded-lg border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-[#131b2b]/95 backdrop-blur-sm shadow-lg p-2.5 text-xs"
          >
            {showClusterList ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    {inspectedEvents.length} Signals on {inspectedBarIsoDate}
                  </span>
                  {inspectedPinned && (
                    <button
                      type="button"
                      onClick={onClearInspection}
                      aria-label="Close cohort inspection"
                      className="p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <div className="space-y-1 max-h-36 overflow-y-auto">
                  {inspectedEvents.map((evt, idx) => (
                    <button
                      key={`${evt.cohortId}-${evt.kind}-${idx}`}
                      type="button"
                      onClick={() => onFocusCohort(evt.cohortId)}
                      className="w-full flex items-center justify-between px-2 py-1 rounded border border-slate-200 dark:border-slate-800 hover:border-cyan-500 text-left font-mono text-[11px] text-slate-700 dark:text-slate-200"
                    >
                      <span>
                        {evt.cohortId} • {evt.kind.toUpperCase()}
                      </span>
                      <span>{formatPrice(evt.price, decimals)}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : displayedCohort ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono font-bold text-cyan-700 dark:text-cyan-300">
                      {displayedCohort.id}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-medium text-slate-700 dark:text-slate-300">
                      {formatStatusLabel(displayedCohort.status)}
                    </span>
                  </div>
                  {(focusedCohort || inspectedPinned) && (
                    <button
                      type="button"
                      onClick={() => {
                        onFocusCohort(null);
                        onClearInspection();
                      }}
                      aria-label="Clear cohort focus"
                      className="p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-x-2 gap-y-1 font-mono text-[11px] tabular-nums">
                  <div className="text-slate-500 dark:text-slate-400">
                    In {displayedCohort.entryIsoDate}
                  </div>
                  <div className="text-right text-slate-900 dark:text-slate-100">
                    {formatPrice(displayedCohort.entryPrice, decimals)}
                  </div>
                  <div className="text-slate-500 dark:text-slate-400">
                    Active SL ({displayedCohort.stopPhase})
                  </div>
                  <div className="text-right text-slate-900 dark:text-slate-100">
                    {formatPrice(displayedCohort.activeStopPrice, decimals)}
                  </div>
                  <div className="text-slate-500 dark:text-slate-400">Net PnL</div>
                  <div
                    className={`text-right font-semibold ${
                      displayedCohort.totalPnlDollars >= 0
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-rose-600 dark:text-rose-400"
                    }`}
                  >
                    {formatSignedChange(displayedCohort.totalPnlDollars, 2)} (
                    {formatSignedPercent(displayedCohort.roiPct)})
                  </div>
                </div>

                {displayedCohort.hasFlaggedBar && (
                  <div className="flex items-center gap-1 text-[10px] text-amber-700 dark:text-amber-300">
                    <AlertTriangle className="w-3 h-3 shrink-0" />
                    <span>Flags: {displayedCohort.flaggedReasons.join(", ")}</span>
                  </div>
                )}

                {!focusedCohort && (
                  <button
                    type="button"
                    onClick={() => onFocusCohort(displayedCohort.id)}
                    className="w-full py-1 rounded bg-cyan-50 dark:bg-cyan-950/50 border border-cyan-500/50 text-cyan-700 dark:text-cyan-300 font-medium text-[11px] hover:bg-cyan-100 dark:hover:bg-cyan-900/50"
                  >
                    Focus Cohort {displayedCohort.id}
                  </button>
                )}
              </div>
            ) : null}
          </div>
        ) : (
          <div />
        )}

        {/* Top-right drift pill when viewing non-1D interval */}
        {isDriftedTf && (
          <div
            data-testid="strategy-drift-banner"
            className="pointer-events-auto inline-flex items-center gap-2 px-2.5 py-1 rounded-md border border-amber-500/70 bg-amber-50/95 dark:bg-amber-950/90 text-amber-800 dark:text-amber-200 text-xs shadow-sm"
          >
            <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            <span>Signals hidden on {interval}</span>
            <button
              type="button"
              data-testid="strategy-drift-switch-1d"
              onClick={onSwitchToDaily}
              className="font-semibold underline text-amber-900 dark:text-amber-100 hover:no-underline"
            >
              Switch to 1D
            </button>
          </div>
        )}
      </div>

      {/* Mobile sticky cohort readout at bottom of chart */}
      {showCard && displayedCohort && (
        <div
          data-testid="mobile-cohort-readout"
          className="pointer-events-auto md:hidden rounded-lg border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-[#131b2b]/95 pl-3 pr-1 py-1 shadow flex items-center justify-between gap-2 text-xs font-mono tabular-nums"
        >
          <span className="truncate text-slate-800 dark:text-slate-100">
            <strong className="text-cyan-700 dark:text-cyan-300">{displayedCohort.id}</strong>{" "}
            {displayedCohort.entryIsoDate} •{" "}
            {formatSignedPercent(displayedCohort.roiPct)}
          </span>
          <button
            type="button"
            onClick={() => {
              onFocusCohort(null);
              onClearInspection();
            }}
            aria-label="Clear mobile cohort readout"
            className="min-w-[44px] min-h-[44px] rounded-md flex items-center justify-center shrink-0 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {showCard && !displayedCohort && showClusterList && (
        <div
          data-testid="mobile-cohort-cluster-readout"
          className="pointer-events-auto md:hidden rounded-lg border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-[#131b2b]/95 px-2.5 py-2 shadow space-y-1.5 text-xs font-mono tabular-nums"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-sans font-semibold text-slate-900 dark:text-slate-100">
              {inspectedEvents.length} Signals on {inspectedBarIsoDate}
            </span>
            <button
              type="button"
              onClick={onClearInspection}
              aria-label="Clear mobile cohort cluster"
              className="min-w-[44px] min-h-[44px] -my-2 -mr-1.5 rounded-md flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto whitespace-nowrap pb-0.5">
            {inspectedEvents.map((evt, idx) => (
              <button
                key={`${evt.cohortId}-${evt.kind}-${idx}`}
                type="button"
                onClick={() => onFocusCohort(evt.cohortId)}
                className="shrink-0 min-h-[40px] px-2.5 rounded-md border border-cyan-500/40 bg-cyan-50 dark:bg-cyan-950/40 text-cyan-800 dark:text-cyan-200 font-medium"
              >
                {evt.cohortId} • {evt.kind.toUpperCase()}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
