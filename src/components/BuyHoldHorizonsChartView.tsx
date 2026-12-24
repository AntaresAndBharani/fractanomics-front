import { type KeyboardEvent, useMemo, useState } from "react";
import { CalendarCheck2, RefreshCw, Table2, X } from "lucide-react";
import type { BuyHoldHorizonResult, HorizonId } from "../types/market";
import { computeHorizonDeltas } from "../utils/buyHoldHorizonsCsv";
import {
  formatAbbreviatedMoney,
  formatCompactSignedPercent,
  formatFullMoney,
  formatXirrCell,
  getCompactProfitMetricLabel,
  getProfitMetricLabel,
  isXirrSubYear,
} from "../utils/buyHoldHorizonFormat";
import {
  type HorizonChartMetric,
  type HorizonChartScale,
  evaluateChartModel,
  resolveDefaultSelectedHorizonId,
} from "../utils/buyHoldHorizonsChart";
import { formatSignedPercent } from "../utils/format";

export interface BuyHoldHorizonsChartViewProps {
  horizons: readonly BuyHoldHorizonResult[];
  loading: boolean;
  currencyCode: string;
  isMultiCurrency: boolean;
  activeStartDate: string | null;
  activeXirrPct: number | null;
  activeReturnPct: number | null;
  isMobile: boolean;
  metric: HorizonChartMetric;
  scale: HorizonChartScale;
  onMetricChange: (metric: HorizonChartMetric) => void;
  onScaleChange: (scale: HorizonChartScale) => void;
  onApplyStartDate: (isoDate: string) => void;
  onOpenExcluded: (horizon: BuyHoldHorizonResult) => void;
  onViewInTable: (horizonId: HorizonId) => void;
  onOpenSheet: (horizonId: HorizonId) => void;
  onRetryHorizon: (horizonId: HorizonId) => void;
  onSwitchToTiles: () => void;
}

function formatPrimaryMetricText(
  h: BuyHoldHorizonResult,
  metric: HorizonChartMetric,
  currencyCode: string,
  isMultiCurrency: boolean
): string {
  if (h.status === "pending") return "Streaming…";
  if (h.status === "no_eligible_assets") return "No history";
  if (h.status === "zero_entries") return "0 entries";
  if (h.status === "error") return h.error ? `Error: ${h.error}` : "Unavailable";

  if (metric === "profit") {
    return Number.isFinite(h.bh_profit)
      ? formatFullMoney(h.bh_profit, currencyCode, isMultiCurrency)
      : "—";
  }
  if (metric === "return_pct") {
    return h.total_return_pct !== null && Number.isFinite(h.total_return_pct)
      ? formatSignedPercent(h.total_return_pct)
      : "—";
  }
  return formatXirrCell(h);
}

function getPrimaryMetricTone(
  h: BuyHoldHorizonResult,
  metric: HorizonChartMetric
): string {
  if (h.status === "error") return "text-rose-600 dark:text-rose-400";
  if (h.status !== "ready") return "text-slate-500 dark:text-slate-400";

  const value =
    metric === "profit"
      ? h.bh_profit
      : metric === "return_pct"
        ? h.total_return_pct
        : isXirrSubYear(h)
          ? null
          : h.xirr_pct;

  if (value === null || !Number.isFinite(value)) {
    return "text-slate-500 dark:text-slate-400";
  }
  if (value > 0) return "text-emerald-600 dark:text-emerald-400";
  if (value < 0) return "text-rose-600 dark:text-rose-400";
  return "text-slate-900 dark:text-slate-100";
}

function formatStartYearSummary(
  h: BuyHoldHorizonResult,
  currencyCode: string,
  isMultiCurrency: boolean
): string {
  if (h.status !== "ready") return "—";
  if (h.horizon_id === "ytd") return "Current year (YTD)";
  if (typeof h.start_year_entries_count !== "number") return "—";
  const startYear = h.requested_start_date.slice(0, 4);
  if (h.start_year_entries_count <= 0) {
    return `${startYear}: 0 entries`;
  }
  const profitText = Number.isFinite(h.start_year_bh_profit)
    ? formatAbbreviatedMoney(h.start_year_bh_profit, currencyCode, isMultiCurrency)
    : "—";
  const pctText =
    h.start_year_return_pct != null && Number.isFinite(h.start_year_return_pct)
      ? ` (${formatCompactSignedPercent(h.start_year_return_pct)})`
      : "";
  return `${startYear}: ${profitText}${pctText}`;
}

export function BuyHoldHorizonsChartView({
  horizons,
  loading,
  currencyCode,
  isMultiCurrency,
  activeStartDate,
  activeXirrPct,
  activeReturnPct,
  isMobile,
  metric,
  scale,
  onMetricChange,
  onScaleChange,
  onApplyStartDate,
  onOpenExcluded,
  onViewInTable,
  onOpenSheet,
  onRetryHorizon,
  onSwitchToTiles,
}: BuyHoldHorizonsChartViewProps) {
  const [pinnedId, setPinnedId] = useState<HorizonId | null>(null);
  const [hoveredId, setHoveredId] = useState<HorizonId | null>(null);

  const model = useMemo(
    () =>
      evaluateChartModel({
        horizons,
        metric,
        requestedScale: scale,
        currencyCode,
        isMultiCurrency,
        activeStartDate,
        loading,
        isMobile,
      }),
    [horizons, metric, scale, currencyCode, isMultiCurrency, activeStartDate, loading, isMobile]
  );

  const defaultSelectedId = useMemo(
    () => resolveDefaultSelectedHorizonId(horizons, activeStartDate),
    [horizons, activeStartDate]
  );

  const activeHorizon = useMemo(() => {
    if (!isMobile && hoveredId) {
      const hovered = horizons.find((h) => h.horizon_id === hoveredId);
      if (hovered) return hovered;
    }
    if (pinnedId) {
      const pinned = horizons.find((h) => h.horizon_id === pinnedId);
      if (pinned) return pinned;
    }
    return (
      horizons.find((h) => h.horizon_id === defaultSelectedId) ?? horizons[0] ?? null
    );
  }, [horizons, isMobile, hoveredId, pinnedId, defaultSelectedId]);

  const activeIndex = useMemo(() => {
    if (!activeHorizon) return 0;
    const found = horizons.findIndex((h) => h.horizon_id === activeHorizon.horizon_id);
    return found >= 0 ? found : 0;
  }, [horizons, activeHorizon]);

  const isActivePinned =
    pinnedId !== null && horizons.some((h) => h.horizon_id === pinnedId);

  const handlePlotKeyDown = (e: KeyboardEvent<SVGSVGElement>) => {
    if (horizons.length === 0) return;
    if (e.key === "ArrowRight") {
      e.preventDefault();
      const next = Math.min(horizons.length - 1, activeIndex + 1);
      setPinnedId(horizons[next].horizon_id);
      setHoveredId(null);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      const prev = Math.max(0, activeIndex - 1);
      setPinnedId(horizons[prev].horizon_id);
      setHoveredId(null);
    } else if (e.key === "Home") {
      e.preventDefault();
      setPinnedId(horizons[0].horizon_id);
      setHoveredId(null);
    } else if (e.key === "End") {
      e.preventDefault();
      setPinnedId(horizons[horizons.length - 1].horizon_id);
      setHoveredId(null);
    } else if (e.key === "Escape" && isActivePinned) {
      e.stopPropagation();
      setPinnedId(null);
    }
  };

  if (model.isAllEmpty) {
    return (
      <div
        data-testid="bh-chart-empty"
        className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#131b2b] p-6 text-center space-y-2.5"
      >
        <div className="text-sm font-semibold text-slate-800 dark:text-slate-100">
          No horizon history available to plot
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
          None of the assets in this scope currently have eligible Buy &amp; Hold entries
          across the available horizons.
        </p>
        <button
          type="button"
          data-testid="bh-chart-switch-tiles-btn"
          onClick={onSwitchToTiles}
          className={`${
            isMobile ? "min-h-[44px]" : "min-h-[36px]"
          } px-3 rounded-lg border border-cyan-500/60 bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 text-xs font-medium hover:bg-cyan-500/20 transition-colors`}
        >
          Switch to Tiles
        </button>
      </div>
    );
  }

  const profitLabel = getProfitMetricLabel(currencyCode, isMultiCurrency);
  const compactProfitLabel = getCompactProfitMetricLabel(currencyCode, isMultiCurrency);

  const metricOptions: ReadonlyArray<{
    id: HorizonChartMetric;
    label: string;
    mobileLabel: string;
    ariaLabel: string;
  }> = [
    {
      id: "profit",
      label: profitLabel,
      mobileLabel: compactProfitLabel,
      ariaLabel: profitLabel,
    },
    {
      id: "return_pct",
      label: "% Return",
      mobileLabel: "% Ret",
      ariaLabel: "Total return percentage",
    },
    {
      id: "xirr_pct",
      label: "XIRR %/yr",
      mobileLabel: "XIRR",
      ariaLabel: "Annualized XIRR percent per year",
    },
  ];

  const scaleOptions: ReadonlyArray<{
    id: HorizonChartScale;
    label: string;
    mobileLabel: string;
    disabled: boolean;
  }> = [
    { id: "linear", label: "Linear", mobileLabel: "Lin", disabled: false },
    { id: "log", label: "Log", mobileLabel: "Log", disabled: model.logDisabled },
  ];

  const controlBtnHeight = isMobile ? "min-h-[44px]" : "min-h-[30px]";
  const metricAriaName =
    metric === "profit"
      ? model.effectiveScale === "log"
        ? "Market Value (Log scale)"
        : "Cumulative Buy & Hold Profit"
      : metric === "return_pct"
        ? model.effectiveScale === "log"
          ? "Growth Multiple formatted as % Return (Log scale)"
          : "Total Return %"
        : "Annualized XIRR %/yr";

  const activeIsMatched =
    activeHorizon !== null &&
    activeStartDate !== null &&
    activeStartDate === activeHorizon.requested_start_date;

  const activePrimaryText = activeHorizon
    ? formatPrimaryMetricText(activeHorizon, metric, currencyCode, isMultiCurrency)
    : "—";

  const activePrimaryTone = activeHorizon
    ? getPrimaryMetricTone(activeHorizon, metric)
    : "text-slate-500 dark:text-slate-400";

  const activeStartYear = activeHorizon?.requested_start_date.slice(0, 4) ?? "";
  const activeStartYearText = activeHorizon
    ? formatStartYearSummary(activeHorizon, currencyCode, isMultiCurrency)
    : "—";

  const activeDeltas = activeHorizon
    ? computeHorizonDeltas(activeHorizon, activeXirrPct, activeReturnPct)
    : { deltaXirrPp: null, deltaReturnPp: null };

  const activeDeltaLabel =
    activeDeltas.deltaXirrPp !== null
      ? `Δ ${activeDeltas.deltaXirrPp >= 0 ? "+" : ""}${activeDeltas.deltaXirrPp.toFixed(1)} pp/yr`
      : activeDeltas.deltaReturnPp !== null
        ? `Δ ${activeDeltas.deltaReturnPp >= 0 ? "+" : ""}${activeDeltas.deltaReturnPp.toFixed(1)} pp`
        : null;

  const liveAnnouncement = activeHorizon
    ? `${activeHorizon.horizon_label} (Since ${activeStartYear}): ${activePrimaryText}. ${activeHorizon.eligible_count} of ${activeHorizon.market_total_assets} eligible.`
    : "";

  const { geometry, plotTop, plotBottom } = model;

  return (
    <div data-testid="bh-horizons-chart-view" className="space-y-2.5">
      {/* Metric & Scale Sub-bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Chart metric"
            className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] p-0.5"
          >
            {metricOptions.map((opt) => {
              const isSelected = metric === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`bh-chart-metric-${opt.id}`}
                  aria-label={opt.ariaLabel}
                  aria-pressed={isSelected}
                  onClick={() => onMetricChange(opt.id)}
                  className={`${controlBtnHeight} px-2.5 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                    isSelected
                      ? "bg-cyan-500/15 text-cyan-700 dark:text-cyan-300"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                  }`}
                >
                  {isMobile ? opt.mobileLabel : opt.label}
                </button>
              );
            })}
          </div>

          <div
            role="group"
            aria-label="Chart scale"
            className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] p-0.5"
          >
            {scaleOptions.map((opt) => {
              const isSelected = !opt.disabled && model.effectiveScale === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`bh-chart-scale-${opt.id}`}
                  disabled={opt.disabled}
                  aria-pressed={isSelected}
                  aria-disabled={opt.disabled}
                  title={opt.disabled ? (model.logDisabledReason ?? undefined) : undefined}
                  onClick={() => {
                    if (!opt.disabled) onScaleChange(opt.id);
                  }}
                  className={`${controlBtnHeight} px-2.5 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                    opt.disabled
                      ? "opacity-40 cursor-not-allowed text-slate-400 dark:text-slate-500"
                      : isSelected
                        ? "bg-cyan-500/15 text-cyan-700 dark:text-cyan-300"
                        : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                  }`}
                >
                  {isMobile ? opt.mobileLabel : opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {model.effectiveScale === "log" && (
          <div
            data-testid="bh-chart-log-legend"
            className="inline-flex flex-wrap items-center gap-2 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#101725] px-2.5 py-0.5 text-[11px] text-slate-600 dark:text-slate-300"
          >
            {metric === "profit" ? (
              <>
                <span className="font-medium">Log: Market Value</span>
                <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
                  <span
                    aria-hidden="true"
                    className="inline-block w-3 h-0.5 rounded bg-slate-900 dark:bg-slate-100"
                  />
                  <span>Cost Basis</span>
                </span>
              </>
            ) : (
              <span className="font-medium">Log: Growth Multiple (0% = 1.00×)</span>
            )}
          </div>
        )}
      </div>

      {/* Active-Horizon Readout Strip */}
      {activeHorizon && (
        <div
          data-testid="bh-chart-readout"
          className={`rounded-lg border p-2.5 sm:p-3 space-y-2 bg-slate-50/70 dark:bg-[#101725] ${
            activeIsMatched
              ? "border-cyan-500 ring-1 ring-cyan-500/25"
              : "border-slate-200 dark:border-slate-800"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <span className="text-xs font-mono font-bold text-slate-900 dark:text-slate-100">
                {activeHorizon.horizon_label}
              </span>
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                Since {activeStartYear}
              </span>
              {activeIsMatched && (
                <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 text-[10px] font-semibold uppercase">
                  Match
                </span>
              )}
              {activeHorizon.horizon_id === "ytd" && (
                <span className="px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700 text-[10px] text-slate-500 dark:text-slate-400">
                  Partial yr
                </span>
              )}
              {isActivePinned && (
                <button
                  type="button"
                  data-testid="bh-chart-unpin"
                  onClick={() => setPinnedId(null)}
                  className={`${
                    isMobile ? "min-h-[44px] min-w-[44px]" : "min-h-[24px]"
                  } px-2 rounded border border-slate-300 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300 hover:border-slate-400 dark:hover:border-slate-500 inline-flex items-center gap-1`}
                  aria-label="Clear pinned horizon"
                >
                  <span>Pinned</span>
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {activeHorizon.excluded_symbols.length > 0 ? (
                <button
                  type="button"
                  data-testid="bh-chart-excl-btn"
                  onClick={() => onOpenExcluded(activeHorizon)}
                  className={`${
                    isMobile ? "min-h-[44px]" : "min-h-[28px]"
                  } px-2 rounded border border-amber-400/70 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 font-mono text-[11px] font-medium hover:underline`}
                >
                  {activeHorizon.excluded_count} excl.
                </button>
              ) : (
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 px-1">
                  {activeHorizon.eligible_count}/{activeHorizon.market_total_assets} el.
                </span>
              )}

              {activeHorizon.status === "error" ? (
                <button
                  type="button"
                  data-testid="bh-chart-retry-btn"
                  onClick={() => onRetryHorizon(activeHorizon.horizon_id)}
                  className={`${
                    isMobile ? "min-h-[44px]" : "min-h-[28px]"
                  } px-2.5 rounded border border-rose-400/80 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-[11px] font-medium inline-flex items-center gap-1`}
                >
                  <RefreshCw className="w-3 h-3" aria-hidden="true" />
                  <span>Retry {activeHorizon.horizon_label}</span>
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="bh-chart-apply-btn"
                  disabled={activeIsMatched}
                  onClick={() => onApplyStartDate(activeHorizon.requested_start_date)}
                  className={`${
                    isMobile ? "min-h-[44px]" : "min-h-[28px]"
                  } px-2.5 rounded border border-cyan-500/60 bg-cyan-50 dark:bg-cyan-950/40 text-cyan-700 dark:text-cyan-300 disabled:opacity-50 disabled:cursor-not-allowed text-[11px] font-medium inline-flex items-center gap-1`}
                >
                  <CalendarCheck2 className="w-3 h-3" aria-hidden="true" />
                  <span>{activeIsMatched ? "Active" : "Apply Start Date"}</span>
                </button>
              )}

              {isMobile ? (
                <button
                  type="button"
                  data-testid="bh-chart-details-btn"
                  onClick={() => onOpenSheet(activeHorizon.horizon_id)}
                  className="min-h-[44px] px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#131b2b] text-slate-700 dark:text-slate-200 text-[11px] font-medium hover:border-cyan-500 transition-colors"
                >
                  Details
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="bh-chart-view-table-btn"
                  onClick={() => onViewInTable(activeHorizon.horizon_id)}
                  className="min-h-[28px] px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#131b2b] text-slate-700 dark:text-slate-200 text-[11px] font-medium hover:border-cyan-500 inline-flex items-center gap-1 transition-colors"
                >
                  <Table2 className="w-3 h-3" aria-hidden="true" />
                  <span>View in Table</span>
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-2 pt-1.5 border-t border-slate-200 dark:border-slate-800 text-[11px]">
            <div className="min-w-0">
              <div className="text-slate-500 dark:text-slate-400">
                {metric === "profit"
                  ? "Cumulative Profit"
                  : metric === "return_pct"
                    ? "Total Return"
                    : "Annualized XIRR"}
              </div>
              <div
                data-testid="bh-chart-readout-primary"
                className={`text-sm font-mono font-bold tabular-nums truncate ${activePrimaryTone}`}
              >
                {activePrimaryText}
              </div>
            </div>

            <div className="min-w-0">
              <div className="text-slate-500 dark:text-slate-400">Market Val / Basis</div>
              <div className="font-mono font-semibold tabular-nums text-slate-800 dark:text-slate-200 truncate">
                {activeHorizon.status === "ready"
                  ? `${
                      Number.isFinite(activeHorizon.current_value)
                        ? formatAbbreviatedMoney(
                            activeHorizon.current_value,
                            currencyCode,
                            isMultiCurrency
                          ).replace(/^\+/, "")
                        : "—"
                    } / ${
                      Number.isFinite(activeHorizon.capital_deployed)
                        ? formatAbbreviatedMoney(
                            activeHorizon.capital_deployed,
                            currencyCode,
                            isMultiCurrency
                          ).replace(/^\+/, "")
                        : "—"
                    }`
                  : "—"}
              </div>
            </div>

            <div className="min-w-0">
              <div className="text-slate-500 dark:text-slate-400">Return · XIRR</div>
              <div className="font-mono font-semibold tabular-nums text-slate-700 dark:text-slate-300 truncate">
                {activeHorizon.status === "ready"
                  ? `${
                      activeHorizon.total_return_pct !== null &&
                      Number.isFinite(activeHorizon.total_return_pct)
                        ? formatCompactSignedPercent(activeHorizon.total_return_pct)
                        : "—"
                    } · ${formatXirrCell(activeHorizon)}`
                  : "—"}
              </div>
              {activeDeltaLabel && (
                <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
                  {activeDeltaLabel} vs active
                </div>
              )}
            </div>

            <div className="min-w-0">
              <div className="text-slate-500 dark:text-slate-400">Start Year Only</div>
              <div
                data-testid="bh-chart-readout-sy"
                className="font-mono font-semibold tabular-nums text-slate-700 dark:text-slate-300 truncate"
              >
                {activeStartYearText}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Polite aria-live readout announcement for keyboard navigation */}
      <div
        data-testid="bh-chart-live-region"
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
      >
        {liveAnnouncement}
      </div>

      {/* Responsive SVG Bar Chart */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131b2b] p-2">
        <svg
          data-testid="bh-chart-svg"
          viewBox={`0 0 ${geometry.width} ${geometry.height}`}
          className="w-full h-auto select-none touch-pan-y focus:outline-none focus:ring-2 focus:ring-cyan-500/50 rounded"
          tabIndex={0}
          role="region"
          aria-label={`Multi-Horizon Buy and Hold ${metricAriaName} bar chart across ${horizons.length} horizons. Use Left and Right arrow keys to inspect horizons.`}
          onKeyDown={handlePlotKeyDown}
        >
          {/* Horizontal gridlines & Y-axis ticks */}
          {model.ticks.map((tick) => (
            <g key={`${tick.value}-${tick.label}`}>
              <line
                x1={geometry.padLeft}
                y1={tick.y}
                x2={geometry.width - geometry.padRight}
                y2={tick.y}
                className={
                  tick.isBaseline
                    ? "stroke-slate-500 dark:stroke-slate-400"
                    : "stroke-slate-200 dark:stroke-slate-800"
                }
                strokeWidth={tick.isBaseline ? 1.25 : 1}
                strokeDasharray={tick.isBaseline ? "4 3" : undefined}
              />
              <text
                x={geometry.padLeft - 8}
                y={tick.y + 4}
                textAnchor="end"
                fontSize={11}
                className={`tabular-nums ${
                  tick.isBaseline
                    ? "fill-slate-700 dark:fill-slate-200 font-medium"
                    : "fill-slate-500 dark:fill-slate-400"
                }`}
              >
                {tick.label}
              </text>
            </g>
          ))}

          {/* Horizon Columns */}
          {model.bars.map((bar) => {
            const h = bar.horizon;
            const isSelected = activeHorizon?.horizon_id === h.horizon_id;
            const colStrokeClass = bar.isMatched
              ? "stroke-cyan-500"
              : isSelected
                ? "stroke-slate-300 dark:stroke-slate-600"
                : "stroke-transparent";
            const colFillClass = isSelected
              ? "fill-cyan-500/10 dark:fill-cyan-400/10"
              : "fill-transparent";
            const startYear = h.requested_start_date.slice(0, 4);

            return (
              <g
                key={h.horizon_id}
                data-testid={`bh-chart-col-${h.horizon_id}`}
                className="cursor-pointer"
                onMouseEnter={() => {
                  if (!isMobile && !isActivePinned) {
                    setHoveredId(h.horizon_id);
                  }
                }}
                onMouseLeave={() => {
                  if (!isMobile && hoveredId === h.horizon_id) {
                    setHoveredId(null);
                  }
                }}
                onClick={() => {
                  setPinnedId((prev) =>
                    prev === h.horizon_id ? null : h.horizon_id
                  );
                  setHoveredId(null);
                }}
              >
                {/* Full-column accessible hit area */}
                <rect
                  x={bar.colX + 2}
                  y={plotTop - 8}
                  width={Math.max(4, bar.colWidth - 4)}
                  height={plotBottom - plotTop + geometry.padBottom - 4}
                  rx={6}
                  className={`${colFillClass} ${colStrokeClass} transition-colors`}
                  strokeWidth={bar.isMatched ? 1.4 : 1}
                />

                {bar.slotState === "pending" && (
                  <rect
                    data-testid={`bh-chart-bar-${h.horizon_id}`}
                    x={bar.barX}
                    y={bar.yTop}
                    width={bar.barWidth}
                    height={bar.barHeight}
                    rx={4}
                    className="fill-slate-200 dark:fill-slate-700 animate-pulse motion-reduce:animate-none"
                  />
                )}

                {(bar.slotState === "no_eligible_assets" ||
                  bar.slotState === "zero_entries" ||
                  bar.slotState === "xirr_sub_1y") && (
                  <g data-testid={`bh-chart-bar-${h.horizon_id}`}>
                    <rect
                      x={bar.barX}
                      y={Math.max(plotTop, Math.min(plotBottom - 22, bar.yTop))}
                      width={bar.barWidth}
                      height={22}
                      rx={4}
                      className="fill-slate-100 dark:fill-[#101725] stroke-slate-300 dark:stroke-slate-600"
                      strokeDasharray="3 2"
                    />
                    <text
                      x={bar.cx}
                      y={Math.max(plotTop, Math.min(plotBottom - 22, bar.yTop)) + 15}
                      textAnchor="middle"
                      fontSize={10}
                      className="fill-slate-500 dark:fill-slate-400 font-medium"
                    >
                      {bar.slotLabel}
                    </text>
                  </g>
                )}

                {bar.slotState === "error" && (
                  <g data-testid={`bh-chart-bar-${h.horizon_id}`}>
                    <rect
                      x={bar.barX}
                      y={Math.max(plotTop, Math.min(plotBottom - 22, bar.yTop))}
                      width={bar.barWidth}
                      height={22}
                      rx={4}
                      className="fill-rose-500/15 stroke-rose-500 dark:stroke-rose-400"
                      strokeDasharray="3 2"
                    />
                    <text
                      x={bar.cx}
                      y={Math.max(plotTop, Math.min(plotBottom - 22, bar.yTop)) + 15}
                      textAnchor="middle"
                      fontSize={10}
                      className="fill-rose-600 dark:fill-rose-400 font-semibold"
                    >
                      {bar.slotLabel}
                    </text>
                  </g>
                )}

                {bar.slotState === "ready" && (
                  <g data-testid={`bh-chart-bar-${h.horizon_id}`}>
                    <rect
                      x={bar.barX}
                      y={bar.yTop}
                      width={bar.barWidth}
                      height={bar.barHeight}
                      rx={4}
                      className={`${
                        bar.isPositive
                          ? "fill-emerald-500/80 dark:fill-emerald-400/80"
                          : "fill-rose-500/80 dark:fill-rose-400/80"
                      } ${
                        bar.isPartialYtd
                          ? "stroke-slate-500 dark:stroke-slate-300"
                          : "stroke-transparent"
                      }`}
                      strokeWidth={bar.isPartialYtd ? 1.1 : 0}
                      strokeDasharray={bar.isPartialYtd ? "3 2" : undefined}
                    />

                    {/* Cost Basis tick marker for Profit + Log Market Value bars */}
                    {bar.costBasisY !== null && (
                      <g data-testid={`bh-chart-basis-marker-${h.horizon_id}`}>
                        <line
                          x1={bar.barX - 3}
                          y1={bar.costBasisY}
                          x2={bar.barX + bar.barWidth + 3}
                          y2={bar.costBasisY}
                          className="stroke-slate-900 dark:stroke-slate-50"
                          strokeWidth={2.2}
                          strokeLinecap="round"
                        />
                        <circle
                          cx={bar.barX - 3}
                          cy={bar.costBasisY}
                          r={1.9}
                          className="fill-slate-900 dark:fill-slate-50"
                        />
                        <circle
                          cx={bar.barX + bar.barWidth + 3}
                          cy={bar.costBasisY}
                          r={1.9}
                          className="fill-slate-900 dark:fill-slate-50"
                        />
                      </g>
                    )}

                    {/* Compact value label above/below bar on desktop */}
                    {!isMobile && bar.valueLabel && bar.valueLabelY !== null && (
                      <text
                        x={bar.cx}
                        y={bar.valueLabelY}
                        textAnchor="middle"
                        fontSize={10.5}
                        className={`tabular-nums font-semibold ${
                          bar.isPositive
                            ? "fill-emerald-700 dark:fill-emerald-400"
                            : "fill-rose-700 dark:fill-rose-400"
                        }`}
                      >
                        {bar.valueLabel}
                      </text>
                    )}
                  </g>
                )}

                {/* X-axis horizon label */}
                <text
                  x={bar.cx}
                  y={plotBottom + 16}
                  textAnchor="middle"
                  fontSize={11.5}
                  className={`font-mono ${
                    bar.isMatched
                      ? "fill-cyan-700 dark:fill-cyan-300 font-bold"
                      : isSelected
                        ? "fill-slate-900 dark:fill-slate-100 font-bold"
                        : "fill-slate-700 dark:fill-slate-200 font-semibold"
                  }`}
                >
                  {h.horizon_label}
                </text>

                {/* Start year label on desktop */}
                {!isMobile && (
                  <text
                    x={bar.cx}
                    y={plotBottom + 30}
                    textAnchor="middle"
                    fontSize={10}
                    className="fill-slate-500 dark:fill-slate-400 tabular-nums"
                  >
                    {startYear}
                  </text>
                )}

                {/* Per-horizon amber exclusion indicator */}
                {h.excluded_count > 0 && (
                  <text
                    x={bar.cx}
                    y={plotBottom + (isMobile ? 31 : 43)}
                    textAnchor="middle"
                    fontSize={10}
                    className="fill-amber-700 dark:fill-amber-400 tabular-nums font-medium"
                  >
                    {h.excluded_count} excl.
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* Notices */}
      {model.fallbackNotice && (
        <div
          data-testid="bh-chart-fallback-notice"
          className="rounded-lg border border-amber-400/70 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1.5 text-[11px] text-amber-800 dark:text-amber-300"
        >
          {model.fallbackNotice}
        </div>
      )}

      {model.hasMixedEligibility && (
        <div
          data-testid="bh-chart-mixed-eligibility-notice"
          className="text-[11px] text-slate-500 dark:text-slate-400"
        >
          Eligible baskets differ across horizons (see amber <code>excl.</code> counts
          below each bar). Bars compare each horizon&rsquo;s pre-start warmed cohort independently.
        </div>
      )}

      {/* Screen-reader semantic data table */}
      <table data-testid="bh-chart-sr-table" className="sr-only">
        <caption>Multi-Horizon Buy and Hold Profit data</caption>
        <thead>
          <tr>
            <th>Horizon</th>
            <th>Start Year</th>
            <th>Status</th>
            <th>B&amp;H Profit</th>
            <th>Market Value</th>
            <th>Deployed Capital</th>
            <th>Total Return</th>
            <th>XIRR</th>
            <th>Start Year Only</th>
            <th>Eligible</th>
          </tr>
        </thead>
        <tbody>
          {horizons.map((h) => (
            <tr key={h.horizon_id}>
              <td>{h.horizon_label}</td>
              <td>{h.requested_start_date.slice(0, 4)}</td>
              <td>{h.status}</td>
              <td>
                {h.status === "ready" && Number.isFinite(h.bh_profit)
                  ? formatFullMoney(h.bh_profit, currencyCode, isMultiCurrency)
                  : "—"}
              </td>
              <td>
                {h.status === "ready" && Number.isFinite(h.current_value)
                  ? formatFullMoney(h.current_value, currencyCode, isMultiCurrency).replace(/^\+/, "")
                  : "—"}
              </td>
              <td>
                {h.status === "ready" && Number.isFinite(h.capital_deployed)
                  ? formatFullMoney(h.capital_deployed, currencyCode, isMultiCurrency).replace(/^\+/, "")
                  : "—"}
              </td>
              <td>
                {h.status === "ready" &&
                h.total_return_pct !== null &&
                Number.isFinite(h.total_return_pct)
                  ? formatSignedPercent(h.total_return_pct)
                  : "—"}
              </td>
              <td>{formatXirrCell(h)}</td>
              <td>{formatStartYearSummary(h, currencyCode, isMultiCurrency)}</td>
              <td>
                {h.eligible_count}/{h.market_total_assets}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
