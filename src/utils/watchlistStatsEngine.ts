import type {
  AssetStrategyStatus,
  StrategyDailyPoint,
  StrategyKpis,
  StrategySimulationResult,
} from "../strategies/types";
import { solveXirrPct } from "./buyHoldProfitAnalytics";
import { isoDateToEpochSeconds } from "./format";

const DAY_SECONDS = 86_400;
const CALENDAR_DAYS_PER_YEAR = 365.25;
const MIN_POOLED_XIRR_SPAN_DAYS = 365;

export interface WatchlistAssetMeta {
  symbol: string;
  name: string;
  currency: string;
  decimals: number;
}

export interface WatchlistAssetStatSummary {
  symbol: string;
  name: string;
  currency: string;
  decimals: number;
  loading: boolean;
  error: string | null;
  insufficientHistory: boolean;
  closedCandleCount: number;
  status: AssetStrategyStatus | null;
  kpis: StrategyKpis | null;
  closedCohortReturnsPct: number[];
  allCohortReturnsPct: number[];
  dailySeries: StrategyDailyPoint[];
  buyHoldProfitCashflows?: Record<string, number>;
  buyHoldProfitEndIsoDate?: string | null;
}

export interface WatchlistBuyHoldBenchAggregate {
  available: boolean;
  netPnlDollars: number;
  capitalBasisDollars: number;
  returnPct: number;
}

export interface WatchlistBuyHoldProfitAggregate {
  available: boolean;
  netPnlDollars: number;
  totalInvestedDollars: number;
  totalEntryFeesDollars: number;
  currentValueDollars: number;
  entryCount: number;
  returnPct: number;
  xirrPct: number | null;
  capitalSpanDays: number | null;
  firstEntryIsoDate: string | null;
  endIsoDate: string | null;
}

export interface WatchlistGlobalStats {
  includedCount: number;
  eligibleCount: number;
  excludedCount: number;
  insufficientCount: number;
  errorCount: number;
  loadingCount: number;
  isMultiCurrency: boolean;
  displayCurrency: string;
  distinctCurrencies: string[];
  totalCohorts: number;
  closedCohorts: number;
  openCohorts: number;
  tpExitCount: number;
  timeStopCount: number;
  initialSlCount: number;
  profitableClosedCount: number;
  winRatePct: number;
  avgCohortReturnPct: number;
  medianCohortReturnPct: number;
  realizedPnlDollars: number;
  unrealizedPnlDollars: number;
  totalNetPnlDollars: number;
  totalFeesDollars: number;
  grossProfitDollars: number;
  grossLossDollars: number;
  profitFactor: number | null;
  maxConcurrentCohorts: number;
  peakCapitalDeployed: number;
  returnOnPeakCapitalPct: number;
  exposureDays: number;
  evaluatedTradingDays: number;
  exposurePct: number;
  maxDrawdownDollars: number;
  maxDrawdownPctOfPeakCapital: number;
  buyHoldBench: WatchlistBuyHoldBenchAggregate;
  buyHoldProfit: WatchlistBuyHoldProfitAggregate;
  earliestDateIso: string | null;
  latestDateIso: string | null;
}

function computeMedian(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

function isOpenCohortStatus(status: string): boolean {
  return status === "open";
}

/**
 * Extracts a compact per-asset summary from a full StrategySimulationResult so
 * raw candles, chart events, norm crossovers, and full trade legs can be evicted
 * immediately during large watchlist scans.
 */
export function extractWatchlistAssetSummary(
  sim: StrategySimulationResult,
  meta: WatchlistAssetMeta
): WatchlistAssetStatSummary {
  const closedCohortReturnsPct: number[] = [];
  const allCohortReturnsPct: number[] = [];
  for (const cohort of sim.cohorts) {
    allCohortReturnsPct.push(cohort.roiPct);
    if (!isOpenCohortStatus(cohort.status)) {
      closedCohortReturnsPct.push(cohort.roiPct);
    }
  }

  const bhp = sim.kpis.benchmarkBuyHoldProfit;
  let buyHoldProfitCashflows: Record<string, number> | undefined;
  let buyHoldProfitEndIsoDate: string | null = null;
  if (
    bhp.available &&
    bhp.endIsoDate &&
    bhp.currentValueDollars !== null &&
    Number.isFinite(bhp.currentValueDollars) &&
    bhp.totalInvestedDollars > 0
  ) {
    const feeRate = bhp.totalEntryFeesDollars / bhp.totalInvestedDollars;
    const cfMap: Record<string, number> = {};
    for (const cohort of sim.cohorts) {
      if (
        !Number.isFinite(cohort.entryAllocation) ||
        cohort.entryAllocation <= 0 ||
        !Number.isFinite(cohort.initialQty) ||
        cohort.initialQty <= 0
      ) {
        continue;
      }
      const outflow = -(cohort.entryAllocation + cohort.entryAllocation * feeRate);
      cfMap[cohort.entryIsoDate] = (cfMap[cohort.entryIsoDate] ?? 0) + outflow;
    }
    cfMap[bhp.endIsoDate] = (cfMap[bhp.endIsoDate] ?? 0) + bhp.currentValueDollars;
    buyHoldProfitCashflows = cfMap;
    buyHoldProfitEndIsoDate = bhp.endIsoDate;
  }

  return {
    symbol: meta.symbol,
    name: meta.name,
    currency: (meta.currency || "USD").trim().toUpperCase() || "USD",
    decimals: meta.decimals,
    loading: false,
    error: null,
    insufficientHistory: sim.insufficientHistory,
    closedCandleCount: sim.closedCandleCount,
    status: sim.status,
    kpis: sim.kpis,
    closedCohortReturnsPct,
    allCohortReturnsPct,
    dailySeries: sim.dailySeries ? [...sim.dailySeries] : [],
    ...(buyHoldProfitCashflows ? { buyHoldProfitCashflows } : {}),
    buyHoldProfitEndIsoDate,
  };
}

export function isEligibleSummary(summary: WatchlistAssetStatSummary): boolean {
  return !summary.loading && !summary.error && !summary.insufficientHistory && summary.kpis !== null;
}

export function getAssetVsBuyHoldDelta(
  summary: WatchlistAssetStatSummary
): number | null {
  if (!summary.kpis) return null;
  const bh = summary.kpis.benchmarkBuyHold;
  if (!bh.available || bh.netPnlDollars === null) return null;
  return summary.kpis.totalNetPnlDollars - bh.netPnlDollars;
}

/**
 * Pools trades, KPI counts, benchmarks, and UTC date-aligned daily equity curves
 * across all eligible, non-excluded assets in a watchlist scope.
 */
export function aggregateWatchlistStats(
  summaries: readonly WatchlistAssetStatSummary[],
  excludedSymbols: ReadonlySet<string>,
  allocationPerTrade: number
): WatchlistGlobalStats {
  let loadingCount = 0;
  let errorCount = 0;
  let insufficientCount = 0;
  const eligible: WatchlistAssetStatSummary[] = [];

  for (const s of summaries) {
    if (s.loading) {
      loadingCount += 1;
    } else if (s.error) {
      errorCount += 1;
    } else if (s.insufficientHistory || !s.kpis) {
      insufficientCount += 1;
    } else {
      eligible.push(s);
    }
  }

  const included = eligible.filter((s) => !excludedSymbols.has(s.symbol));
  const excludedCount = eligible.length - included.length;

  const currencySet = new Set<string>();
  for (const s of included) {
    currencySet.add((s.currency || "USD").trim().toUpperCase() || "USD");
  }
  const distinctCurrencies = [...currencySet].sort();
  const isMultiCurrency = distinctCurrencies.length > 1;
  const displayCurrency = isMultiCurrency
    ? "NOM"
    : distinctCurrencies[0] ?? "USD";

  let totalCohorts = 0;
  let closedCohorts = 0;
  let openCohorts = 0;
  let tpExitCount = 0;
  let timeStopCount = 0;
  let initialSlCount = 0;
  let profitableClosedCount = 0;
  let realizedPnlDollars = 0;
  let unrealizedPnlDollars = 0;
  let totalNetPnlDollars = 0;
  let totalFeesDollars = 0;
  let grossProfitDollars = 0;
  let grossLossDollars = 0;

  let bhAvailable = false;
  let bhNetPnlDollars = 0;
  let bhCapitalBasisDollars = 0;

  let bhpAvailable = false;
  let bhpNetPnlDollars = 0;
  let bhpTotalInvestedDollars = 0;
  let bhpTotalEntryFeesDollars = 0;
  let bhpCurrentValueDollars = 0;
  let bhpEntryCount = 0;
  let bhpFirstEntryIsoDate: string | null = null;
  let bhpEndIsoDate: string | null = null;
  const bhpPooledCashflows = new Map<string, number>();

  const pooledClosedReturns: number[] = [];
  const pooledAllReturns: number[] = [];

  for (const s of included) {
    const k = s.kpis!;
    totalCohorts += k.totalCohorts;
    closedCohorts += k.closedCohorts;
    openCohorts += k.openCohorts;
    tpExitCount += k.tpExitCount;
    timeStopCount += k.timeStopCount;
    initialSlCount += k.initialSlCount;
    profitableClosedCount += k.profitableClosedCount;
    realizedPnlDollars += k.realizedPnlDollars;
    unrealizedPnlDollars += k.unrealizedPnlDollars;
    totalNetPnlDollars += k.totalNetPnlDollars;
    totalFeesDollars += k.totalFeesDollars;
    grossProfitDollars += k.grossProfitDollars;
    grossLossDollars += k.grossLossDollars;

    for (const r of s.closedCohortReturnsPct) {
      pooledClosedReturns.push(r);
    }
    for (const r of s.allCohortReturnsPct) {
      pooledAllReturns.push(r);
    }

    if (k.benchmarkBuyHold.available && k.benchmarkBuyHold.netPnlDollars !== null) {
      bhAvailable = true;
      bhNetPnlDollars += k.benchmarkBuyHold.netPnlDollars;
      bhCapitalBasisDollars += k.benchmarkBuyHold.capitalBasisDollars;
    }

    const bhp = k.benchmarkBuyHoldProfit;
    if (bhp.available && bhp.netPnlDollars !== null && bhp.currentValueDollars !== null) {
      bhpAvailable = true;
      bhpNetPnlDollars += bhp.netPnlDollars;
      bhpTotalInvestedDollars += bhp.totalInvestedDollars;
      bhpTotalEntryFeesDollars += bhp.totalEntryFeesDollars;
      bhpCurrentValueDollars += bhp.currentValueDollars;
      bhpEntryCount += bhp.entryCount;
      if (
        bhp.startIsoDate &&
        (!bhpFirstEntryIsoDate || bhp.startIsoDate < bhpFirstEntryIsoDate)
      ) {
        bhpFirstEntryIsoDate = bhp.startIsoDate;
      }
      const assetEndIso = s.buyHoldProfitEndIsoDate ?? bhp.endIsoDate;
      if (assetEndIso && (!bhpEndIsoDate || assetEndIso > bhpEndIsoDate)) {
        bhpEndIsoDate = assetEndIso;
      }
      if (s.buyHoldProfitCashflows) {
        for (const [iso, amt] of Object.entries(s.buyHoldProfitCashflows)) {
          if (Number.isFinite(amt) && amt !== 0) {
            bhpPooledCashflows.set(iso, (bhpPooledCashflows.get(iso) ?? 0) + amt);
          }
        }
      }
    }
  }

  const returnList =
    pooledClosedReturns.length > 0 ? pooledClosedReturns : pooledAllReturns;
  const avgCohortReturnPct =
    returnList.length > 0
      ? returnList.reduce((sum, v) => sum + v, 0) / returnList.length
      : 0;
  const medianCohortReturnPct = computeMedian(returnList);

  const winRatePct =
    closedCohorts > 0 ? (profitableClosedCount / closedCohorts) * 100 : 0;

  const profitFactor =
    closedCohorts === 0
      ? 0
      : grossLossDollars === 0
        ? grossProfitDollars > 0
          ? null
          : 0
        : grossProfitDollars / grossLossDollars;

  // Date-aligned combined equity curve across included assets (forward-fill non-trading days).
  const allDatesSet = new Set<string>();
  const seriesByAsset = included.map((s) => {
    const byDate = new Map<string, StrategyDailyPoint>();
    for (const pt of s.dailySeries) {
      byDate.set(pt.isoDate, pt);
      allDatesSet.add(pt.isoDate);
    }
    return byDate;
  });

  const sortedDates = [...allDatesSet].sort();
  const lastNetPnl = new Array<number>(included.length).fill(0);
  const lastOpenCount = new Array<number>(included.length).fill(0);

  let runningPeak = 0;
  let maxDrawdownDollars = 0;
  let maxConcurrentCohorts = 0;
  let exposureDays = 0;

  for (const isoDate of sortedDates) {
    let dayNetPnl = 0;
    let dayOpenCohorts = 0;
    for (let idx = 0; idx < seriesByAsset.length; idx += 1) {
      const pt = seriesByAsset[idx].get(isoDate);
      if (pt) {
        lastNetPnl[idx] = pt.netPnl;
        lastOpenCount[idx] = pt.openCohortCount;
      }
      dayNetPnl += lastNetPnl[idx];
      dayOpenCohorts += lastOpenCount[idx];
    }
    if (dayOpenCohorts > 0) {
      exposureDays += 1;
    }
    if (dayOpenCohorts > maxConcurrentCohorts) {
      maxConcurrentCohorts = dayOpenCohorts;
    }
    if (dayNetPnl > runningPeak) {
      runningPeak = dayNetPnl;
    }
    const dd = dayNetPnl - runningPeak;
    if (dd < maxDrawdownDollars) {
      maxDrawdownDollars = dd;
    }
  }

  const evaluatedTradingDays = sortedDates.length;
  const peakCapitalDeployed =
    maxConcurrentCohorts * Math.max(0, allocationPerTrade);
  const returnOnPeakCapitalPct =
    peakCapitalDeployed > 0
      ? (totalNetPnlDollars / peakCapitalDeployed) * 100
      : 0;
  const maxDrawdownPctOfPeakCapital =
    peakCapitalDeployed > 0
      ? (maxDrawdownDollars / peakCapitalDeployed) * 100
      : 0;
  const exposurePct =
    evaluatedTradingDays > 0 ? (exposureDays / evaluatedTradingDays) * 100 : 0;

  let bhpCapitalSpanDays: number | null = null;
  let bhpXirrPct: number | null = null;
  if (bhpAvailable && bhpFirstEntryIsoDate && bhpEndIsoDate && bhpPooledCashflows.size >= 2) {
    const t0 = isoDateToEpochSeconds(bhpFirstEntryIsoDate);
    const tEnd = isoDateToEpochSeconds(bhpEndIsoDate);
    if (Number.isFinite(t0) && Number.isFinite(tEnd) && tEnd >= t0) {
      bhpCapitalSpanDays = Math.floor((tEnd - t0) / DAY_SECONDS);
      if (bhpCapitalSpanDays >= MIN_POOLED_XIRR_SPAN_DAYS) {
        const cashflows = [...bhpPooledCashflows.entries()]
          .filter(([, amt]) => amt !== 0 && Number.isFinite(amt))
          .map(([iso, amount]) => ({
            years:
              (isoDateToEpochSeconds(iso) - t0) /
              (DAY_SECONDS * CALENDAR_DAYS_PER_YEAR),
            amount,
          }));
        bhpXirrPct = solveXirrPct(cashflows);
      }
    }
  }

  return {
    includedCount: included.length,
    eligibleCount: eligible.length,
    excludedCount,
    insufficientCount,
    errorCount,
    loadingCount,
    isMultiCurrency,
    displayCurrency,
    distinctCurrencies,
    totalCohorts,
    closedCohorts,
    openCohorts,
    tpExitCount,
    timeStopCount,
    initialSlCount,
    profitableClosedCount,
    winRatePct,
    avgCohortReturnPct,
    medianCohortReturnPct,
    realizedPnlDollars,
    unrealizedPnlDollars,
    totalNetPnlDollars,
    totalFeesDollars,
    grossProfitDollars,
    grossLossDollars,
    profitFactor,
    maxConcurrentCohorts,
    peakCapitalDeployed,
    returnOnPeakCapitalPct,
    exposureDays,
    evaluatedTradingDays,
    exposurePct,
    maxDrawdownDollars,
    maxDrawdownPctOfPeakCapital,
    buyHoldBench: {
      available: bhAvailable,
      netPnlDollars: bhNetPnlDollars,
      capitalBasisDollars: bhCapitalBasisDollars,
      returnPct:
        bhCapitalBasisDollars > 0
          ? (bhNetPnlDollars / bhCapitalBasisDollars) * 100
          : 0,
    },
    buyHoldProfit: {
      available: bhpAvailable,
      netPnlDollars: bhpNetPnlDollars,
      totalInvestedDollars: bhpTotalInvestedDollars,
      totalEntryFeesDollars: bhpTotalEntryFeesDollars,
      currentValueDollars: bhpCurrentValueDollars,
      entryCount: bhpEntryCount,
      returnPct:
        bhpTotalInvestedDollars > 0
          ? (bhpNetPnlDollars / bhpTotalInvestedDollars) * 100
          : 0,
      xirrPct: bhpXirrPct,
      capitalSpanDays: bhpCapitalSpanDays,
      firstEntryIsoDate: bhpFirstEntryIsoDate,
      endIsoDate: bhpEndIsoDate,
    },
    earliestDateIso: sortedDates.length > 0 ? sortedDates[0] : null,
    latestDateIso:
      sortedDates.length > 0 ? sortedDates[sortedDates.length - 1] : null,
  };
}
