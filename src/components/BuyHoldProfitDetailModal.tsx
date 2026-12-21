import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDownUp,
  BookOpen,
  Crosshair,
  Download,
  Info,
} from "lucide-react";
import type {
  Norm200StrategyParams,
  StrategySimulationResult,
} from "../strategies/types";
import type { AssetClass, Candle, ThemeMode } from "../types/market";
import {
  MIN_ANNUALIZED_DAYS,
  MIN_RISK_RATIO_BARS,
  computeBuyHoldProfitAnalytics,
  type BuyHoldProfitLotRow,
} from "../utils/buyHoldProfitAnalytics";
import {
  formatAllocationChip,
  formatIsoDateReadable,
  formatMoneyInCurrency,
  formatPrice,
  formatSignedPercent,
} from "../utils/format";
import { downloadBuyHoldProfitCsv } from "../utils/strategyCsv";
import { BuyHoldProfitChart } from "./BuyHoldProfitChart";
import { StrategyKpiDetailModal } from "./StrategyKpiDetailModal";

type LotFilter = "all" | "profitable" | "underwater" | "beat_strategy" | "flagged";
type LotSortCol = "date" | "invested" | "pnl" | "roi" | "delta";
type SortDir = "asc" | "desc";

interface BuyHoldProfitDetailModalProps {
  open: boolean;
  symbol: string;
  currency: string;
  decimals: number;
  assetClass: AssetClass;
  theme: ThemeMode;
  params: Norm200StrategyParams;
  simulation: StrategySimulationResult;
  candles1D: readonly Candle[];
  escapeDisabled?: boolean;
  onClose: () => void;
  onFocusLot: (cohortId: string) => void;
  onClearStartDate: () => void;
  onOpenRulebook: () => void;
}

const FORMULA_TIPS = {
  xirr: "Internal Rate of Return solving NPV(r) = 0 across -(Alloc + Entry Fee) outflows on each entry date and Gross Market Value inflow on end date (365.25d/yr). Requires ≥30 calendar days.",
  twr: "Cash-flow-adjusted daily chain: r_t = ΔNetPnL_t / (MV_{t-1} + Outlay_t). Annualized CAGR uses 365.25 calendar days (requires ≥30 calendar days).",
  timingAlpha:
    "XIRR − Annualized TWR. Positive values indicate signal-timed capital additions outperformed the underlying time-weighted path.",
  entryDiscount:
    "(Weighted Avg Entry − Period Mean Close) / Period Mean Close. Negative values mean entries executed below the period mean close.",
  maxDrawdown:
    "Peak-to-trough decline of the TWR index (immune to cash-inflow dilution). Currency DD tracks peak-to-trough Net Unrealized PnL.",
  runUp:
    "Highest Net Unrealized PnL reached during the evaluated window, plus percentage of that peak profit still retained today.",
  underwater:
    "Share of closed bars where Market Value < Total Cost Basis (or TWR < prior peak), with longest consecutive bar streak.",
  ratios:
    "Annualized Volatility, Sharpe (Rf = 0%), Sortino (Rf = 0%, MAR = 0%), and Calmar from daily cash-flow-adjusted TWR returns. Annualized by 365 (crypto_spot) or 252 (TradFi). Requires ≥20 daily return observations.",
  headToHeadCurrentValue:
    "Ending value per model: Active Strategy = Peak Capital + Net PnL; Buy & Hold Profit = Gross Market Value (units × close, before entry fees); Buy & Hold Bench = Lump Sum + Net PnL.",
} as const;

function matchesLotFilter(lot: BuyHoldProfitLotRow, filter: LotFilter): boolean {
  switch (filter) {
    case "all":
      return true;
    case "profitable":
      return lot.netUnrealizedPnlDollars > 1e-9;
    case "underwater":
      return lot.netUnrealizedPnlDollars < -1e-9;
    case "beat_strategy":
      return lot.holdVsStrategyPnlDelta > 1e-9;
    case "flagged":
      return lot.hasFlaggedBar;
  }
}

function MetricCard({
  label,
  value,
  sub,
  tooltip,
  valueClass = "text-slate-900 dark:text-slate-100",
}: {
  label: string;
  value: string;
  sub: string;
  tooltip?: string;
  valueClass?: string;
}) {
  return (
    <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#0b0f17] border border-slate-200 dark:border-slate-800 space-y-1 min-w-0">
      <div className="flex items-center justify-between gap-1">
        <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
          {label}
        </span>
        {tooltip && (
          <span
            tabIndex={0}
            title={tooltip}
            aria-label={`${label}: ${tooltip}`}
            className="text-slate-400 hover:text-cyan-600 dark:hover:text-cyan-400 focus:text-cyan-600 focus:outline-none shrink-0 cursor-help"
          >
            <Info className="w-3.5 h-3.5" />
          </span>
        )}
      </div>
      <div className={`text-sm font-mono font-semibold tabular-nums truncate ${valueClass}`}>
        {value}
      </div>
      <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
        {sub}
      </div>
    </div>
  );
}

export function BuyHoldProfitDetailModal({
  open,
  symbol,
  currency,
  decimals,
  assetClass,
  theme,
  params,
  simulation,
  candles1D,
  escapeDisabled = false,
  onClose,
  onFocusLot,
  onClearStartDate,
  onOpenRulebook,
}: BuyHoldProfitDetailModalProps) {
  const [filter, setFilter] = useState<LotFilter>("all");
  const [sortCol, setSortCol] = useState<LotSortCol>("date");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [showBarsInfo, setShowBarsInfo] = useState(false);

  useEffect(() => {
    setFilter("all");
    setSortCol("date");
    setSortDir("desc");
    setShowBarsInfo(false);
  }, [symbol, open]);

  const analytics = useMemo(() => {
    if (!open) return null;
    return computeBuyHoldProfitAnalytics({
      simulation,
      params,
      candles1D,
      assetClass,
    });
  }, [open, simulation, params, candles1D, assetClass]);

  const formatSignedCcy = (val: number) =>
    formatMoneyInCurrency(val, currency, { signed: true });
  const formatCcy = (val: number, opts?: { decimals?: number }) =>
    formatMoneyInCurrency(val, currency, opts);
  const formatUnits = (qty: number) =>
    qty.toLocaleString("en-US", { maximumFractionDigits: 6 });

  const filterCounts = useMemo(() => {
    const lots = analytics?.lots ?? [];
    return {
      all: lots.length,
      profitable: lots.filter((l) => matchesLotFilter(l, "profitable")).length,
      underwater: lots.filter((l) => matchesLotFilter(l, "underwater")).length,
      beat_strategy: lots.filter((l) => matchesLotFilter(l, "beat_strategy")).length,
      flagged: lots.filter((l) => matchesLotFilter(l, "flagged")).length,
    };
  }, [analytics]);

  const sortedFilteredLots = useMemo(() => {
    const lots = analytics?.lots ?? [];
    const filtered = lots.filter((l) => matchesLotFilter(l, filter));
    return [...filtered].sort((a, b) => {
      let cmp = 0;
      switch (sortCol) {
        case "date":
          cmp = a.entryTime - b.entryTime || a.cohortNumber - b.cohortNumber;
          break;
        case "invested":
          cmp = a.investedDollars - b.investedDollars;
          break;
        case "pnl":
          cmp = a.netUnrealizedPnlDollars - b.netUnrealizedPnlDollars;
          break;
        case "roi":
          cmp = a.unrealizedRoiPct - b.unrealizedRoiPct;
          break;
        case "delta":
          cmp = a.holdVsStrategyPnlDelta - b.holdVsStrategyPnlDelta;
          break;
      }
      return sortDir === "asc" ? cmp : -cmp;
    });
  }, [analytics, filter, sortCol, sortDir]);

  const handleSort = (col: LotSortCol) => {
    if (sortCol === col) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortCol(col);
      setSortDir("desc");
    }
  };

  if (!open || !analytics) {
    return null;
  }

  const annBadge =
    analytics.annualizationBarsPerYear === 365 ? "365d Crypto" : "252d TradFi";

  const headerActions = (
    <>
      {analytics.available && (
        <button
          type="button"
          data-testid="bhp-modal-export-csv"
          onClick={() =>
            downloadBuyHoldProfitCsv(
              symbol,
              simulation.strategyId,
              analytics.lots,
              analytics.endIsoDate ?? "",
              analytics.exitPrice ?? 0,
              currency
            )
          }
          className="inline-flex items-center justify-center gap-1.5 flex-1 md:flex-none whitespace-nowrap min-h-[40px] md:min-h-0 px-3 md:px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b0f17] text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-cyan-500 transition-colors"
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span>Export Lots CSV</span>
        </button>
      )}
      <button
        type="button"
        data-testid="bhp-modal-open-rulebook"
        onClick={onOpenRulebook}
        className="inline-flex items-center justify-center gap-1.5 flex-1 md:flex-none whitespace-nowrap min-h-[40px] md:min-h-0 px-3 md:px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b0f17] text-xs font-medium text-cyan-700 dark:text-cyan-400 hover:border-cyan-500 transition-colors"
      >
        <BookOpen className="w-3.5 h-3.5 shrink-0" />
        <span>Rulebook</span>
      </button>
    </>
  );

  const badgesNode = (
    <>
      <span className="whitespace-nowrap px-2 py-0.5 rounded-full text-[11px] font-mono bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300/70 dark:border-slate-700">
        {currency}
      </span>
      <span className="whitespace-nowrap px-2 py-0.5 rounded-full text-[11px] font-mono bg-cyan-50 dark:bg-cyan-950/50 text-cyan-800 dark:text-cyan-300 border border-cyan-500/30">
        {annBadge}
      </span>
      <span className="whitespace-nowrap px-2 py-0.5 rounded-full text-[11px] font-mono bg-slate-100 dark:bg-slate-800/70 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700">
        Rf = 0%
      </span>
    </>
  );

  const dayLabel = analytics.holdingCalendarDays === 1 ? "day" : "days";
  const entryLabel = analytics.entryCount === 1 ? "entry" : "entries";
  const barLabel = analytics.evaluatedBars === 1 ? "bar" : "bars";
  const barsDetailText = `${analytics.evaluatedBars.toLocaleString("en-US")} closed daily ${barLabel} evaluated`;

  const subtitleNode = analytics.available ? (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-600 dark:text-slate-400 leading-snug">
        <span>
          {formatIsoDateReadable(analytics.startIsoDate)} →{" "}
          {formatIsoDateReadable(analytics.endIsoDate)}
        </span>
        <span aria-hidden="true">·</span>
        <span>
          {analytics.holdingCalendarDays.toLocaleString("en-US")} {dayLabel}
        </span>
        <span aria-hidden="true">·</span>
        <span>
          {analytics.entryCount} {entryLabel}
        </span>
        <button
          type="button"
          data-testid="bhp-modal-bars-info-toggle"
          aria-expanded={showBarsInfo}
          aria-controls="bhp-modal-bars-info-note"
          title={barsDetailText}
          aria-label={barsDetailText}
          onClick={() => setShowBarsInfo((prev) => !prev)}
          className="inline-flex items-center justify-center p-1 -m-1 rounded text-slate-400 hover:text-cyan-600 dark:hover:text-cyan-400 focus:text-cyan-600 dark:focus:text-cyan-400 focus:outline-none focus:ring-2 focus:ring-cyan-500/60 transition-colors"
        >
          <Info className="w-3.5 h-3.5" />
        </button>
      </div>
      {showBarsInfo && (
        <p
          id="bhp-modal-bars-info-note"
          data-testid="bhp-modal-bars-info-note"
          className="inline-block text-[11px] text-slate-600 dark:text-slate-300 bg-slate-200/60 dark:bg-slate-800/80 border border-slate-300/60 dark:border-slate-700 rounded px-2 py-0.5"
        >
          {barsDetailText}
        </p>
      )}
    </div>
  ) : (
    <span>
      Closed 1D real OHLC simulation
      {params.startDate
        ? ` · Start date: ${formatIsoDateReadable(params.startDate)}`
        : ""}
    </span>
  );

  return (
    <StrategyKpiDetailModal
      open={open}
      titleId="bhp-detail-modal-title"
      title={`Buy & Hold Profit — ${symbol}`}
      badges={badgesNode}
      subtitle={subtitleNode}
      headerActions={headerActions}
      testId="bhp-detail-modal"
      escapeDisabled={escapeDisabled}
      onClose={onClose}
    >
      {!analytics.available ? (
        <div
          data-testid="bhp-modal-empty"
          className="py-10 px-4 text-center max-w-xl mx-auto space-y-4"
        >
          <div className="w-12 h-12 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 font-mono text-lg flex items-center justify-center mx-auto">
            0
          </div>
          <div className="space-y-1.5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              No confirmed entries executed yet
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              <strong>Buy &amp; Hold Profit</strong> invests a fresh{" "}
              <span className="font-mono">
                {formatAllocationChip(params.allocation, currency)}
              </span>{" "}
              allocation on every executed strategy entry signal and holds all units
              untouched through the final closed 1D bar (deducting entry fees only).
              Unexecuted <span className="font-mono">ENTRY NEXT OPEN</span> signals
              are excluded.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {params.startDate !== null && (
              <button
                type="button"
                data-testid="bhp-modal-clear-start"
                onClick={() => {
                  onClearStartDate();
                }}
                className="px-3.5 py-2 rounded-md bg-cyan-600 text-white text-xs font-medium hover:bg-cyan-700 transition-colors"
              >
                Clear Start Date ({params.startDate})
              </button>
            )}
            <button
              type="button"
              onClick={onOpenRulebook}
              className="px-3.5 py-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b0f17] text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-cyan-500 transition-colors"
            >
              View Strategy Rulebook
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Section 1: Position & Cost Basis Hero Strip */}
          <section className="space-y-2">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Position &amp; Cost Basis
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0b0f17] border border-slate-200 dark:border-slate-800 space-y-1">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Net Unrealized Profit
                </div>
                <div
                  className={`text-base font-mono font-bold tabular-nums ${
                    (analytics.netUnrealizedPnlDollars ?? 0) >= 0
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-rose-600 dark:text-rose-400"
                  }`}
                >
                  {formatSignedCcy(analytics.netUnrealizedPnlDollars ?? 0)}
                </div>
                <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {formatSignedPercent(analytics.returnPct ?? 0)} ROI on invested
                </div>
                {analytics.exitFeeEstimate && (
                  <div
                    data-testid="bhp-modal-exit-fee-note"
                    className="pt-1.5 mt-1 border-t border-slate-200 dark:border-slate-800 text-[11px] font-mono text-amber-700 dark:text-amber-300"
                  >
                    Net if liquidated ({analytics.exitFeeEstimate.feePct}% fee):{" "}
                    {formatSignedCcy(
                      analytics.exitFeeEstimate.netIfLiquidatedTodayDollars
                    )}{" "}
                    (exit fee{" "}
                    {formatCcy(analytics.exitFeeEstimate.estExitFeeDollars)})
                  </div>
                )}
              </div>

              <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0b0f17] border border-slate-200 dark:border-slate-800 space-y-1">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Gross Market Value
                </div>
                <div className="text-base font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {formatCcy(analytics.currentValueDollars ?? 0)}
                </div>
                <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {formatUnits(analytics.totalQty)} units @{" "}
                  {formatPrice(analytics.exitPrice, decimals)}
                </div>
              </div>

              <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0b0f17] border border-slate-200 dark:border-slate-800 space-y-1">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Total Invested ({analytics.entryCount}{" "}
                  {analytics.entryCount === 1 ? "Lot" : "Lots"})
                </div>
                <div className="text-base font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {formatCcy(analytics.totalInvestedDollars)}
                </div>
                <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  Entry Fees: {formatCcy(analytics.totalEntryFeesDollars)} (
                  {analytics.feeDragPct.toFixed(2)}% drag)
                </div>
              </div>

              <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0b0f17] border border-slate-200 dark:border-slate-800 space-y-1">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Avg Entry / Break-Even
                </div>
                <div className="text-base font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {formatPrice(analytics.avgEntryPrice, decimals)}
                </div>
                <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  BE {formatPrice(analytics.breakEvenPrice, decimals)}
                  {analytics.marginToBreakEvenPct !== null && (
                    <>
                      {" "}
                      •{" "}
                      <span
                        className={
                          analytics.marginToBreakEvenPct >= 0
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-rose-600 dark:text-rose-400"
                        }
                      >
                        {formatSignedPercent(analytics.marginToBreakEvenPct)}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* Section 2: Economist & Trader Risk Grids */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <section className="space-y-2">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Economist &amp; Time-Value Analytics
              </h3>
              <div className="grid grid-cols-2 gap-2">
                <MetricCard
                  label="XIRR (Money-Weighted)"
                  value={
                    analytics.xirrPct !== null
                      ? formatSignedPercent(analytics.xirrPct)
                      : "N/A"
                  }
                  sub={
                    analytics.xirrPct !== null
                      ? "365.25d calendar basis"
                      : `Needs ≥${MIN_ANNUALIZED_DAYS} cal days`
                  }
                  tooltip={FORMULA_TIPS.xirr}
                  valueClass={
                    analytics.xirrPct === null
                      ? "text-slate-500 dark:text-slate-400"
                      : analytics.xirrPct >= 0
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-rose-600 dark:text-rose-400"
                  }
                />
                <MetricCard
                  label="TWR / Annualized CAGR"
                  value={
                    analytics.twrPct !== null
                      ? formatSignedPercent(analytics.twrPct)
                      : "N/A"
                  }
                  sub={
                    analytics.twrCagrPct !== null
                      ? `CAGR ${formatSignedPercent(analytics.twrCagrPct)}`
                      : `Needs ≥${MIN_ANNUALIZED_DAYS} cal days`
                  }
                  tooltip={FORMULA_TIPS.twr}
                  valueClass={
                    analytics.twrPct === null
                      ? "text-slate-500 dark:text-slate-400"
                      : analytics.twrPct >= 0
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-rose-600 dark:text-rose-400"
                  }
                />
                <MetricCard
                  label="Timing Alpha"
                  value={
                    analytics.timingAlphaPct !== null
                      ? formatSignedPercent(analytics.timingAlphaPct)
                      : "N/A"
                  }
                  sub="XIRR − TWR CAGR"
                  tooltip={FORMULA_TIPS.timingAlpha}
                  valueClass={
                    analytics.timingAlphaPct === null
                      ? "text-slate-500 dark:text-slate-400"
                      : analytics.timingAlphaPct >= 0
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-rose-600 dark:text-rose-400"
                  }
                />
                <MetricCard
                  label="Entry vs. Mean Close"
                  value={
                    analytics.entryDiscountVsMeanPct !== null
                      ? formatSignedPercent(analytics.entryDiscountVsMeanPct)
                      : "N/A"
                  }
                  sub={
                    analytics.timeWeightedAvgInvestedDollars !== null
                      ? `Avg cap ${formatCcy(analytics.timeWeightedAvgInvestedDollars, { decimals: 0 })} • ${Math.round(analytics.capitalWeightedAvgHoldingDays)}d avg`
                      : `${Math.round(analytics.capitalWeightedAvgHoldingDays)}d weighted hold`
                  }
                  tooltip={FORMULA_TIPS.entryDiscount}
                  valueClass={
                    analytics.entryDiscountVsMeanPct === null
                      ? "text-slate-500 dark:text-slate-400"
                      : analytics.entryDiscountVsMeanPct <= 0
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-amber-600 dark:text-amber-400"
                  }
                />
              </div>
            </section>

            <section className="space-y-2">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Trader Risk &amp; Lot Attribution
              </h3>
              <div className="grid grid-cols-2 gap-2">
                <MetricCard
                  label="Max Drawdown (TWR)"
                  value={
                    analytics.maxDrawdownPct !== null
                      ? `${analytics.maxDrawdownPct.toFixed(2)}%`
                      : "N/A"
                  }
                  sub={
                    analytics.currentDrawdownPct !== null &&
                    analytics.maxDrawdownDollars !== null
                      ? `Curr ${analytics.currentDrawdownPct.toFixed(2)}% • ${formatSignedCcy(analytics.maxDrawdownDollars)}`
                      : "No daily bars"
                  }
                  tooltip={FORMULA_TIPS.maxDrawdown}
                  valueClass={
                    analytics.maxDrawdownPct !== null && analytics.maxDrawdownPct < 0
                      ? "text-rose-600 dark:text-rose-400"
                      : "text-slate-900 dark:text-slate-100"
                  }
                />
                <MetricCard
                  label="Peak Run-Up Retained"
                  value={
                    analytics.retainedPeakProfitPct !== null
                      ? `${analytics.retainedPeakProfitPct.toFixed(1)}%`
                      : "—"
                  }
                  sub={
                    analytics.maxRunUpDollars !== null
                      ? `Peak ${formatSignedCcy(analytics.maxRunUpDollars)}${analytics.maxRunUpIsoDate ? ` (${analytics.maxRunUpIsoDate})` : ""}`
                      : "No daily bars"
                  }
                  tooltip={FORMULA_TIPS.runUp}
                />
                <MetricCard
                  label="Time Underwater"
                  value={
                    analytics.pctBelowCostBasis !== null
                      ? `${analytics.pctBelowCostBasis.toFixed(1)}% < cost`
                      : "N/A"
                  }
                  sub={
                    analytics.pctBelowPeak !== null
                      ? `${analytics.pctBelowPeak.toFixed(1)}% < peak • Streak ${analytics.longestBelowCostBasisBars}b`
                      : "No daily bars"
                  }
                  tooltip={FORMULA_TIPS.underwater}
                />
                <MetricCard
                  label="Sharpe / Sortino / Calmar"
                  value={
                    analytics.sharpeRatio !== null || analytics.sortinoRatio !== null
                      ? `${analytics.sharpeRatio !== null ? analytics.sharpeRatio.toFixed(2) : "—"} / ${analytics.sortinoRatio !== null ? analytics.sortinoRatio.toFixed(2) : "∞"}`
                      : "N/A"
                  }
                  sub={
                    analytics.annualizedVolatilityPct !== null
                      ? `Calmar ${analytics.calmarRatio !== null ? analytics.calmarRatio.toFixed(2) : "—"} • Vol ${analytics.annualizedVolatilityPct.toFixed(1)}%`
                      : `Needs ≥${MIN_RISK_RATIO_BARS} bars (${annBadge})`
                  }
                  tooltip={FORMULA_TIPS.ratios}
                />
              </div>
            </section>
          </div>

          {/* Section 3: 3-Way Head-to-Head Comparison */}
          <section className="space-y-2">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Head-to-Head Benchmark Comparison
            </h3>
            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
              <table
                data-testid="bhp-head-to-head-table"
                className="w-full text-left text-xs border-collapse min-w-[680px]"
              >
                <thead className="bg-slate-50 dark:bg-[#101725] border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="px-3 py-2 font-medium">Model</th>
                    <th className="px-3 py-2 font-medium text-right">Capital Basis</th>
                    <th className="px-3 py-2 font-medium text-right">
                      <span className="inline-flex items-center justify-end gap-1 whitespace-nowrap">
                        <span>Current Value</span>
                        <span
                          tabIndex={0}
                          title={FORMULA_TIPS.headToHeadCurrentValue}
                          aria-label={`Current Value: ${FORMULA_TIPS.headToHeadCurrentValue}`}
                          className="text-slate-400 hover:text-cyan-600 dark:hover:text-cyan-400 focus:text-cyan-600 focus:outline-none shrink-0 cursor-help"
                        >
                          <Info className="w-3.5 h-3.5" />
                        </span>
                      </span>
                    </th>
                    <th className="px-3 py-2 font-medium text-right">Net PnL</th>
                    <th className="px-3 py-2 font-medium text-right">Return %</th>
                    <th className="px-3 py-2 font-medium text-right">Max DD %</th>
                    <th className="px-3 py-2 font-medium text-right">
                      PnL Δ vs. Active
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70 font-mono tabular-nums">
                  {analytics.headToHead.map((row) => (
                    <tr
                      key={row.id}
                      className={
                        row.id === "buy_hold_profit"
                          ? "bg-cyan-50/50 dark:bg-cyan-950/25"
                          : ""
                      }
                    >
                      <td className="px-3 py-2 font-sans font-medium text-slate-900 dark:text-slate-100">
                        {row.label}
                      </td>
                      <td className="px-3 py-2 text-right text-slate-700 dark:text-slate-300">
                        {formatCcy(row.capitalBasisDollars, { decimals: 0 })}{" "}
                        <span className="text-[11px] font-sans text-slate-500 dark:text-slate-400">
                          {row.capitalBasisLabel}
                        </span>
                      </td>
                      <td
                        className={`px-3 py-2 text-right font-semibold ${
                          row.currentValueDollars === null
                            ? "text-slate-400 font-normal"
                            : "text-slate-900 dark:text-slate-100"
                        }`}
                      >
                        {row.currentValueDollars !== null
                          ? formatCcy(row.currentValueDollars)
                          : "N/A"}
                      </td>
                      <td
                        className={`px-3 py-2 text-right font-semibold ${
                          row.netPnlDollars === null
                            ? "text-slate-400"
                            : row.netPnlDollars >= 0
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-rose-600 dark:text-rose-400"
                        }`}
                      >
                        {row.netPnlDollars !== null
                          ? formatSignedCcy(row.netPnlDollars)
                          : "N/A"}
                      </td>
                      <td
                        className={`px-3 py-2 text-right ${
                          row.returnPct === null
                            ? "text-slate-400"
                            : row.returnPct >= 0
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-rose-600 dark:text-rose-400"
                        }`}
                      >
                        {row.returnPct !== null
                          ? formatSignedPercent(row.returnPct)
                          : "N/A"}
                      </td>
                      <td className="px-3 py-2 text-right text-rose-600 dark:text-rose-400">
                        {row.maxDrawdownPct !== null
                          ? `${row.maxDrawdownPct.toFixed(2)}%`
                          : "N/A"}
                      </td>
                      <td
                        className={`px-3 py-2 text-right font-semibold ${
                          row.deltaVsStrategyDollars === null
                            ? "text-slate-400 font-sans font-normal"
                            : row.deltaVsStrategyDollars >= 0
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-rose-600 dark:text-rose-400"
                        }`}
                      >
                        {row.deltaVsStrategyDollars !== null
                          ? formatSignedCcy(row.deltaVsStrategyDollars)
                          : row.id === "strategy"
                            ? "Baseline"
                            : "N/A"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Section 4: Embedded Performance Chart */}
          <section className="space-y-2">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Performance Curve (Closed 1D Marks)
            </h3>
            <BuyHoldProfitChart
              dailySeries={analytics.dailySeries}
              entryMarkers={analytics.entryMarkers}
              currency={currency}
              theme={theme}
              historicalAvgDrawdownPct={analytics.historicalAvgDrawdownPct}
              historicalDrawdownBars={analytics.historicalDrawdownBars}
              historicalStartIsoDate={analytics.historicalStartIsoDate}
            />
          </section>

          {/* Section 5: Per-Trade Entry Lot Breakdown Table */}
          <section className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Per-Trade Entry Lots ({analytics.winningLots}W /{" "}
                {analytics.losingLots}L
                {analytics.flatLots > 0 ? ` / ${analytics.flatLots}F` : ""} •
                Top-1 Profit Share {analytics.topLotProfitSharePct.toFixed(1)}%)
              </div>
              <div
                className="flex flex-wrap items-center gap-1"
                role="group"
                aria-label="Filter Buy and Hold lots"
              >
                {(
                  [
                    { id: "all", label: "All" },
                    { id: "profitable", label: "Profitable" },
                    { id: "underwater", label: "Underwater" },
                    { id: "beat_strategy", label: "Beat Strategy" },
                    { id: "flagged", label: "Flagged" },
                  ] as const
                ).map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    data-testid={`bhp-lot-filter-${pill.id}`}
                    aria-pressed={filter === pill.id}
                    onClick={() => setFilter(pill.id)}
                    className={`px-2 py-0.5 rounded-full text-[11px] font-medium border transition-colors ${
                      filter === pill.id
                        ? "bg-cyan-600 text-white border-cyan-600"
                        : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-cyan-500"
                    }`}
                  >
                    {pill.label} ({filterCounts[pill.id]})
                  </button>
                ))}
              </div>
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
              <table
                data-testid="bhp-lots-table"
                className="w-full text-left text-xs border-collapse"
              >
                <thead className="bg-slate-50 dark:bg-[#101725] border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="px-2.5 py-2 font-medium">Cohort</th>
                    <th className="px-2.5 py-2 font-medium">
                      <button
                        type="button"
                        data-testid="bhp-sort-date"
                        onClick={() => handleSort("date")}
                        className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100"
                      >
                        <span>Entry Date</span>
                        <ArrowDownUp className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="px-2.5 py-2 font-medium text-right">
                      <button
                        type="button"
                        data-testid="bhp-sort-invested"
                        onClick={() => handleSort("invested")}
                        className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100"
                      >
                        <span>Invested (+Fee)</span>
                        <ArrowDownUp className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="px-2.5 py-2 font-medium text-right">Entry Price</th>
                    <th className="px-2.5 py-2 font-medium text-right">Units</th>
                    <th className="px-2.5 py-2 font-medium text-right">Value</th>
                    <th className="px-2.5 py-2 font-medium text-right">
                      <button
                        type="button"
                        data-testid="bhp-sort-pnl"
                        onClick={() => handleSort("pnl")}
                        className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100"
                      >
                        <span>Unrealized PnL</span>
                        <ArrowDownUp className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="px-2.5 py-2 font-medium text-right">
                      <button
                        type="button"
                        data-testid="bhp-sort-roi"
                        onClick={() => handleSort("roi")}
                        className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100"
                      >
                        <span>ROI %</span>
                        <ArrowDownUp className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="px-2.5 py-2 font-medium text-right">Share</th>
                    <th className="px-2.5 py-2 font-medium text-right">
                      <button
                        type="button"
                        data-testid="bhp-sort-delta"
                        onClick={() => handleSort("delta")}
                        className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100"
                      >
                        <span>Hold vs. Strat Δ</span>
                        <ArrowDownUp className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="px-2.5 py-2 font-medium text-right">Chart</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70 font-mono tabular-nums">
                  {sortedFilteredLots.length === 0 ? (
                    <tr>
                      <td
                        colSpan={11}
                        className="px-3 py-6 text-center font-sans text-slate-500 dark:text-slate-400"
                      >
                        No entry lots match the selected filter.
                      </td>
                    </tr>
                  ) : (
                    sortedFilteredLots.map((lot) => (
                      <tr
                        key={lot.cohortId}
                        data-testid={`bhp-lot-row-${lot.cohortId}`}
                        className="hover:bg-slate-50 dark:hover:bg-slate-900/50 transition-colors"
                      >
                        <td className="px-2.5 py-2 font-semibold text-slate-900 dark:text-slate-100">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span>{lot.cohortId}</span>
                            {lot.hasFlaggedBar && (
                              <span
                                title={`Flagged bar(s): ${lot.flaggedReasons.join(", ")}`}
                                className="inline-flex items-center gap-0.5 px-1 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px]"
                              >
                                <AlertTriangle className="w-2.5 h-2.5" />
                                <span>{lot.flaggedReasons[0]}</span>
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-2.5 py-2 text-slate-800 dark:text-slate-200">
                          {lot.entryIsoDate}{" "}
                          <span className="text-[10px] text-slate-500 dark:text-slate-400">
                            ({lot.holdingDays}d)
                          </span>
                        </td>
                        <td className="px-2.5 py-2 text-right text-slate-800 dark:text-slate-200">
                          {formatCcy(lot.investedDollars, { decimals: 0 })}
                          {lot.entryFeeDollars > 0 && (
                            <span className="text-[10px] text-slate-500 dark:text-slate-400">
                              {" "}
                              +{lot.entryFeeDollars.toFixed(2)}
                            </span>
                          )}
                        </td>
                        <td className="px-2.5 py-2 text-right text-slate-700 dark:text-slate-300">
                          {formatPrice(lot.entryPrice, decimals)}
                        </td>
                        <td className="px-2.5 py-2 text-right text-slate-700 dark:text-slate-300">
                          {formatUnits(lot.qty)}
                        </td>
                        <td className="px-2.5 py-2 text-right text-slate-800 dark:text-slate-200">
                          {formatCcy(lot.currentValueDollars)}
                        </td>
                        <td
                          className={`px-2.5 py-2 text-right font-semibold ${
                            lot.netUnrealizedPnlDollars >= 0
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-rose-600 dark:text-rose-400"
                          }`}
                        >
                          {formatSignedCcy(lot.netUnrealizedPnlDollars)}
                        </td>
                        <td
                          className={`px-2.5 py-2 text-right font-semibold ${
                            lot.unrealizedRoiPct >= 0
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-rose-600 dark:text-rose-400"
                          }`}
                        >
                          {formatSignedPercent(lot.unrealizedRoiPct)}
                        </td>
                        <td className="px-2.5 py-2 text-right text-slate-500 dark:text-slate-400">
                          {lot.valueSharePct.toFixed(1)}%
                        </td>
                        <td
                          className={`px-2.5 py-2 text-right ${
                            lot.holdVsStrategyPnlDelta >= 0
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-rose-600 dark:text-rose-400"
                          }`}
                        >
                          {formatSignedCcy(lot.holdVsStrategyPnlDelta)}
                        </td>
                        <td className="px-2.5 py-2 text-right">
                          <button
                            type="button"
                            data-testid={`bhp-focus-lot-${lot.cohortId}`}
                            onClick={() => {
                              onFocusLot(lot.cohortId);
                              onClose();
                            }}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 font-sans text-[11px] text-cyan-700 dark:text-cyan-400 hover:border-cyan-500"
                          >
                            <Crosshair className="w-3 h-3" />
                            <span>Focus</span>
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                <tfoot
                  data-testid="bhp-lots-footer"
                  className="bg-slate-50 dark:bg-[#101725] border-t border-slate-300 dark:border-slate-700 font-mono font-semibold tabular-nums"
                >
                  <tr>
                    <td
                      colSpan={2}
                      className="px-2.5 py-2 font-sans text-slate-900 dark:text-slate-100"
                    >
                      Total / Weighted Avg ({analytics.entryCount}{" "}
                      {analytics.entryCount === 1 ? "Lot" : "Lots"}
                      {filter !== "all" ? ", All" : ""})
                    </td>
                    <td className="px-2.5 py-2 text-right text-slate-900 dark:text-slate-100">
                      {formatCcy(analytics.totalInvestedDollars, { decimals: 0 })}
                      {analytics.totalEntryFeesDollars > 0 && (
                        <span className="text-[10px] text-slate-500 dark:text-slate-400">
                          {" "}
                          +{analytics.totalEntryFeesDollars.toFixed(2)}
                        </span>
                      )}
                    </td>
                    <td className="px-2.5 py-2 text-right text-slate-900 dark:text-slate-100">
                      {formatPrice(analytics.avgEntryPrice, decimals)}
                    </td>
                    <td className="px-2.5 py-2 text-right text-slate-900 dark:text-slate-100">
                      {formatUnits(analytics.totalQty)}
                    </td>
                    <td className="px-2.5 py-2 text-right text-slate-900 dark:text-slate-100">
                      {formatCcy(analytics.currentValueDollars ?? 0)}
                    </td>
                    <td
                      className={`px-2.5 py-2 text-right ${
                        (analytics.netUnrealizedPnlDollars ?? 0) >= 0
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-rose-600 dark:text-rose-400"
                      }`}
                    >
                      {formatSignedCcy(analytics.netUnrealizedPnlDollars ?? 0)}
                    </td>
                    <td
                      className={`px-2.5 py-2 text-right ${
                        (analytics.returnPct ?? 0) >= 0
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-rose-600 dark:text-rose-400"
                      }`}
                    >
                      {formatSignedPercent(analytics.returnPct ?? 0)}
                    </td>
                    <td className="px-2.5 py-2 text-right text-slate-500 dark:text-slate-400">
                      100.0%
                    </td>
                    <td
                      className={`px-2.5 py-2 text-right ${
                        analytics.holdVsStrategyTotalDelta >= 0
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-rose-600 dark:text-rose-400"
                      }`}
                    >
                      {formatSignedCcy(analytics.holdVsStrategyTotalDelta)}
                    </td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Mobile Stacked Lot Cards */}
            <div className="md:hidden space-y-2">
              {sortedFilteredLots.length === 0 ? (
                <div className="py-5 text-center text-xs text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-800 rounded-lg">
                  No entry lots match the selected filter.
                </div>
              ) : (
                sortedFilteredLots.map((lot) => (
                  <div
                    key={lot.cohortId}
                    className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0b0f17] space-y-1.5 text-xs font-mono tabular-nums"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {lot.cohortId} • {lot.entryIsoDate} ({lot.holdingDays}d)
                      </span>
                      <span
                        className={`font-semibold ${
                          lot.netUnrealizedPnlDollars >= 0
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-rose-600 dark:text-rose-400"
                        }`}
                      >
                        {formatSignedCcy(lot.netUnrealizedPnlDollars)} (
                        {formatSignedPercent(lot.unrealizedRoiPct)})
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                      <span>
                        In {formatCcy(lot.investedDollars, { decimals: 0 })} @{" "}
                        {formatPrice(lot.entryPrice, decimals)}
                      </span>
                      <span>Val {formatCcy(lot.currentValueDollars)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span
                        className={
                          lot.holdVsStrategyPnlDelta >= 0
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-rose-600 dark:text-rose-400"
                        }
                      >
                        vs Strat {formatSignedCcy(lot.holdVsStrategyPnlDelta)}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          onFocusLot(lot.cohortId);
                          onClose();
                        }}
                        className="min-h-[36px] px-3 rounded border border-slate-200 dark:border-slate-700 font-sans text-cyan-700 dark:text-cyan-400 hover:border-cyan-500"
                      >
                        Focus on Chart
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </>
      )}
    </StrategyKpiDetailModal>
  );
}
