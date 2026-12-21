import type {
  Norm200StrategyParams,
  StrategySimulationResult,
} from "../strategies/types";
import type { AssetClass, Candle } from "../types/market";
import { epochSecondsToIsoDate, isoDateToEpochSeconds } from "./format";

const DAY_SECONDS = 86_400;
const CALENDAR_DAYS_PER_YEAR = 365.25;
export const MIN_ANNUALIZED_DAYS = 30;
export const MIN_RISK_RATIO_BARS = 20;

export interface BuyHoldProfitDailyPoint {
  isoDate: string;
  time: number;
  closePrice: number;
  marketValueDollars: number;
  investedDollars: number;
  entryFeesDollars: number;
  costBasisDollars: number;
  netUnrealizedPnlDollars: number;
  dailyReturn: number;
  twrIndex: number;
  twrPct: number;
  drawdownPct: number;
  drawdownDollars: number;
  entriesCount: number;
}

export interface BuyHoldProfitEntryMarker {
  isoDate: string;
  cohortId: string;
  cohortNumber: number;
  entryPrice: number;
  allocation: number;
  entryFee: number;
  marketValueOnEntry: number;
  netPnlOnEntry: number;
}

export interface BuyHoldProfitLotRow {
  cohortId: string;
  cohortNumber: number;
  entrySignalIsoDate: string;
  entryIsoDate: string;
  entryTime: number;
  holdingDays: number;
  investedDollars: number;
  entryFeeDollars: number;
  totalCostDollars: number;
  entryPrice: number;
  breakEvenPrice: number;
  qty: number;
  currentValueDollars: number;
  grossUnrealizedPnlDollars: number;
  netUnrealizedPnlDollars: number;
  unrealizedRoiPct: number;
  valueSharePct: number;
  strategyStatus: string;
  strategyNetPnlDollars: number;
  strategyRoiPct: number;
  holdVsStrategyPnlDelta: number;
  hasFlaggedBar: boolean;
  flaggedReasons: string[];
}

export interface BuyHoldHeadToHeadRow {
  id: "strategy" | "buy_hold_profit" | "buy_hold_bench";
  label: string;
  capitalBasisLabel: string;
  capitalBasisDollars: number;
  currentValueDollars: number | null;
  netPnlDollars: number | null;
  returnPct: number | null;
  maxDrawdownPct: number | null;
  deltaVsStrategyDollars: number | null;
}

export interface BuyHoldExitFeeEstimate {
  feePct: number;
  estExitFeeDollars: number;
  netIfLiquidatedTodayDollars: number;
  netIfLiquidatedTodayRoiPct: number;
}

export interface BuyHoldProfitAnalytics {
  available: boolean;
  symbol: string;
  assetClass: AssetClass;
  annualizationBarsPerYear: number;
  startIsoDate: string | null;
  endIsoDate: string | null;
  holdingCalendarDays: number;
  evaluatedBars: number;
  entryCount: number;
  totalQty: number;
  totalInvestedDollars: number;
  totalEntryFeesDollars: number;
  totalOutlayDollars: number;
  feeDragPct: number;
  avgEntryPrice: number | null;
  breakEvenPrice: number | null;
  exitPrice: number | null;
  marginToBreakEvenPct: number | null;
  currentValueDollars: number | null;
  grossUnrealizedPnlDollars: number | null;
  netUnrealizedPnlDollars: number | null;
  returnPct: number | null;
  exitFeeEstimate: BuyHoldExitFeeEstimate | null;
  // Economist & Time-Value
  xirrPct: number | null;
  twrPct: number | null;
  twrCagrPct: number | null;
  timingAlphaPct: number | null;
  timeWeightedAvgInvestedDollars: number | null;
  capitalWeightedAvgHoldingDays: number;
  periodMeanClose: number | null;
  entryDiscountVsMeanPct: number | null;
  // Trader Risk
  maxDrawdownPct: number | null;
  currentDrawdownPct: number | null;
  historicalAvgDrawdownPct: number | null;
  historicalDrawdownBars: number;
  historicalStartIsoDate: string | null;
  maxDrawdownDollars: number | null;
  currentDrawdownDollars: number | null;
  maxDrawdownPctOfOutlay: number | null;
  maxRunUpDollars: number | null;
  maxRunUpIsoDate: string | null;
  retainedPeakProfitPct: number | null;
  barsBelowCostBasis: number;
  pctBelowCostBasis: number | null;
  longestBelowCostBasisBars: number;
  barsBelowPeak: number;
  pctBelowPeak: number | null;
  longestBelowPeakBars: number;
  annualizedVolatilityPct: number | null;
  sharpeRatio: number | null;
  sortinoRatio: number | null;
  calmarRatio: number | null;
  // Lot Attribution
  winningLots: number;
  losingLots: number;
  flatLots: number;
  bestLot: BuyHoldProfitLotRow | null;
  worstLot: BuyHoldProfitLotRow | null;
  topLotProfitSharePct: number;
  // Collections
  lots: BuyHoldProfitLotRow[];
  dailySeries: BuyHoldProfitDailyPoint[];
  entryMarkers: BuyHoldProfitEntryMarker[];
  headToHead: BuyHoldHeadToHeadRow[];
  strategyTotalNetPnlDollars: number;
  holdVsStrategyTotalDelta: number;
}

export interface ComputeBuyHoldProfitAnalyticsInput {
  simulation: StrategySimulationResult;
  params: Norm200StrategyParams;
  candles1D: readonly Candle[];
  assetClass: AssetClass;
}

export function getAnnualizationBarsPerYear(assetClass: AssetClass): number {
  return assetClass === "crypto_spot" ? 365 : 252;
}

/**
 * Computes arithmetic mean drawdown percentage across all supplied bars,
 * including 0% peak bars. Returns null when the input is empty.
 */
export function computeMeanDrawdownPct(
  points: readonly Pick<BuyHoldProfitDailyPoint, "drawdownPct">[]
): number | null {
  if (points.length === 0) return null;
  let sum = 0;
  let count = 0;
  for (const pt of points) {
    if (!Number.isFinite(pt.drawdownPct)) continue;
    sum += pt.drawdownPct;
    count++;
  }
  return count > 0 ? sum / count : null;
}

interface HistoricalAvgDrawdownResult {
  avgDrawdownPct: number | null;
  barCount: number;
  startIsoDate: string | null;
}

/**
 * Computes the asset's full-history close-price drawdown average vs. its running
 * all-time high from the earliest loaded 1D candle through endIsoDate (inclusive),
 * counting 0% peak bars. Returns null avgDrawdownPct when fewer than 2 valid bars exist.
 */
function computeHistoricalAvgDrawdown(
  candles1D: readonly Candle[],
  endIsoDate: string,
  exitPrice: number
): HistoricalAvgDrawdownResult {
  const filtered = candles1D
    .filter((c) => Number.isFinite(c.time) && Number.isFinite(c.close) && c.close > 0)
    .map((candle) => ({ isoDate: epochSecondsToIsoDate(candle.time), candle }))
    .filter((item) => (!endIsoDate || item.isoDate <= endIsoDate))
    .sort((a, b) => a.candle.time - b.candle.time);

  const validBars: Array<{ isoDate: string; candle: Candle }> = [];
  const seenIso = new Set<string>();
  for (const item of filtered) {
    if (!seenIso.has(item.isoDate)) {
      seenIso.add(item.isoDate);
      validBars.push(item);
    }
  }

  if (validBars.length < 2) {
    return {
      avgDrawdownPct: null,
      barCount: validBars.length,
      startIsoDate: validBars[0]?.isoDate ?? null,
    };
  }

  let runningPeak = 0;
  let sumDrawdownPct = 0;
  for (let i = 0; i < validBars.length; i++) {
    const { isoDate, candle } = validBars[i];
    const barClose =
      i === validBars.length - 1 &&
      endIsoDate !== "" &&
      isoDate === endIsoDate &&
      Number.isFinite(exitPrice) &&
      exitPrice > 0
        ? exitPrice
        : candle.close;
    if (barClose > runningPeak) {
      runningPeak = barClose;
    }
    const ddPct = runningPeak > 0 ? ((barClose - runningPeak) / runningPeak) * 100 : 0;
    sumDrawdownPct += ddPct;
  }

  return {
    avgDrawdownPct: sumDrawdownPct / validBars.length,
    barCount: validBars.length,
    startIsoDate: validBars[0].isoDate,
  };
}

function emptyAnalytics(
  symbol: string,
  assetClass: AssetClass,
  strategyTotalNetPnlDollars: number
): BuyHoldProfitAnalytics {
  return {
    available: false,
    symbol,
    assetClass,
    annualizationBarsPerYear: getAnnualizationBarsPerYear(assetClass),
    startIsoDate: null,
    endIsoDate: null,
    holdingCalendarDays: 0,
    evaluatedBars: 0,
    entryCount: 0,
    totalQty: 0,
    totalInvestedDollars: 0,
    totalEntryFeesDollars: 0,
    totalOutlayDollars: 0,
    feeDragPct: 0,
    avgEntryPrice: null,
    breakEvenPrice: null,
    exitPrice: null,
    marginToBreakEvenPct: null,
    currentValueDollars: null,
    grossUnrealizedPnlDollars: null,
    netUnrealizedPnlDollars: null,
    returnPct: null,
    exitFeeEstimate: null,
    xirrPct: null,
    twrPct: null,
    twrCagrPct: null,
    timingAlphaPct: null,
    timeWeightedAvgInvestedDollars: null,
    capitalWeightedAvgHoldingDays: 0,
    periodMeanClose: null,
    entryDiscountVsMeanPct: null,
    maxDrawdownPct: null,
    currentDrawdownPct: null,
    historicalAvgDrawdownPct: null,
    historicalDrawdownBars: 0,
    historicalStartIsoDate: null,
    maxDrawdownDollars: null,
    currentDrawdownDollars: null,
    maxDrawdownPctOfOutlay: null,
    maxRunUpDollars: null,
    maxRunUpIsoDate: null,
    retainedPeakProfitPct: null,
    barsBelowCostBasis: 0,
    pctBelowCostBasis: null,
    longestBelowCostBasisBars: 0,
    barsBelowPeak: 0,
    pctBelowPeak: null,
    longestBelowPeakBars: 0,
    annualizedVolatilityPct: null,
    sharpeRatio: null,
    sortinoRatio: null,
    calmarRatio: null,
    winningLots: 0,
    losingLots: 0,
    flatLots: 0,
    bestLot: null,
    worstLot: null,
    topLotProfitSharePct: 0,
    lots: [],
    dailySeries: [],
    entryMarkers: [],
    headToHead: [],
    strategyTotalNetPnlDollars,
    holdVsStrategyTotalDelta: 0,
  };
}

interface XirrCashflow {
  years: number;
  amount: number;
}

/**
 * Solves annualized money-weighted IRR (XIRR) using hybrid Newton-Raphson + bisection.
 * Returns percentage (e.g. 12.5 for +12.5%/yr) or null if unsolvable.
 */
export function solveXirrPct(cashflows: readonly XirrCashflow[]): number | null {
  if (cashflows.length < 2) return null;
  let hasPos = false;
  let hasNeg = false;
  for (const cf of cashflows) {
    if (!Number.isFinite(cf.years) || !Number.isFinite(cf.amount)) return null;
    if (cf.amount > 0) hasPos = true;
    if (cf.amount < 0) hasNeg = true;
  }
  if (!hasPos || !hasNeg) return null;

  const npv = (rate: number): number => {
    const base = 1 + rate;
    if (base <= 0) return Number.NaN;
    let sum = 0;
    for (const cf of cashflows) {
      sum += cf.amount / Math.pow(base, cf.years);
    }
    return sum;
  };

  const dNpv = (rate: number): number => {
    const base = 1 + rate;
    if (base <= 0) return Number.NaN;
    let sum = 0;
    for (const cf of cashflows) {
      if (cf.years === 0) continue;
      sum -= (cf.years * cf.amount) / Math.pow(base, cf.years + 1);
    }
    return sum;
  };

  // First try fast Newton-Raphson from 0.1
  let rate = 0.1;
  for (let iter = 0; iter < 50; iter++) {
    const f = npv(rate);
    if (!Number.isFinite(f)) break;
    if (Math.abs(f) < 1e-7) {
      return Number.isFinite(rate) && rate > -0.99999 && rate < 1000
        ? rate * 100
        : null;
    }
    const df = dNpv(rate);
    if (!Number.isFinite(df) || Math.abs(df) < 1e-12) break;
    const next = rate - f / df;
    if (next <= -0.9999 || next > 1000 || !Number.isFinite(next)) break;
    if (Math.abs(next - rate) < 1e-9) {
      const check = npv(next);
      if (Number.isFinite(check) && Math.abs(check) < 1e-5) {
        return next * 100;
      }
      break;
    }
    rate = next;
  }

  // Fallback: bracketed bisection across [-0.999, 100]
  let low = -0.999;
  let high = 100;
  let fLow = npv(low);
  let fHigh = npv(high);
  if (!Number.isFinite(fLow) || !Number.isFinite(fHigh)) return null;

  if (Math.abs(fLow) < 1e-7) return low * 100;
  if (Math.abs(fHigh) < 1e-7) return high * 100;

  if (fLow * fHigh > 0) {
    // Expand upper bound for extreme multi-decade assets if needed
    const upperCandidates = [200, 500, 1000];
    let found = false;
    for (const cand of upperCandidates) {
      const fCand = npv(cand);
      if (Number.isFinite(fCand) && fLow * fCand <= 0) {
        high = cand;
        fHigh = fCand;
        found = true;
        break;
      }
    }
    if (!found) return null;
  }

  for (let iter = 0; iter < 120; iter++) {
    const mid = (low + high) / 2;
    const fMid = npv(mid);
    if (!Number.isFinite(fMid)) return null;
    if (Math.abs(fMid) < 1e-7 || Math.abs(high - low) < 1e-9) {
      return mid * 100;
    }
    if (fLow * fMid <= 0) {
      high = mid;
      fHigh = fMid;
    } else {
      low = mid;
      fLow = fMid;
    }
  }

  const finalMid = (low + high) / 2;
  return Number.isFinite(finalMid) ? finalMid * 100 : null;
}

export function computeBuyHoldProfitAnalytics({
  simulation,
  params,
  candles1D,
  assetClass,
}: ComputeBuyHoldProfitAnalyticsInput): BuyHoldProfitAnalytics {
  const bhp = simulation.kpis.benchmarkBuyHoldProfit;
  const bh = simulation.kpis.benchmarkBuyHold;
  const annBars = getAnnualizationBarsPerYear(assetClass);
  const stratNetPnl = simulation.kpis.totalNetPnlDollars;

  if (
    !bhp.available ||
    !bhp.startIsoDate ||
    !bhp.endIsoDate ||
    bhp.avgEntryPrice === null ||
    bhp.exitPrice === null ||
    bhp.exitPrice <= 0 ||
    bhp.currentValueDollars === null ||
    bhp.netPnlDollars === null ||
    bhp.returnPct === null ||
    bhp.totalQty <= 0 ||
    bhp.totalInvestedDollars <= 0
  ) {
    return emptyAnalytics(simulation.symbol, assetClass, stratNetPnl);
  }

  const safeFeePct = Number.isFinite(params.feePct) && params.feePct > 0 ? params.feePct : 0;
  const safeFeeRate = safeFeePct / 100;
  const exitPrice = bhp.exitPrice;
  const endIsoDate = bhp.endIsoDate;
  const endEpoch = isoDateToEpochSeconds(endIsoDate);

  const validCohorts = simulation.cohorts
    .filter(
      (c) =>
        Number.isFinite(c.entryAllocation) &&
        c.entryAllocation > 0 &&
        Number.isFinite(c.initialQty) &&
        c.initialQty > 0
    )
    .sort((a, b) => a.entryTime - b.entryTime || a.cohortNumber - b.cohortNumber);

  if (validCohorts.length === 0) {
    return emptyAnalytics(simulation.symbol, assetClass, stratNetPnl);
  }

  const startIsoDate = bhp.startIsoDate;
  const startEpoch = isoDateToEpochSeconds(startIsoDate);
  const holdingCalendarDays = Math.max(
    0,
    Math.round((endEpoch - startEpoch) / DAY_SECONDS)
  );

  // Position & Cost-Basis Totals
  const totalInvestedDollars = bhp.totalInvestedDollars;
  const totalEntryFeesDollars = bhp.totalEntryFeesDollars;
  const totalOutlayDollars = totalInvestedDollars + totalEntryFeesDollars;
  const feeDragPct = (totalEntryFeesDollars / totalInvestedDollars) * 100;
  const avgEntryPrice = bhp.avgEntryPrice;
  const breakEvenPrice = totalOutlayDollars / bhp.totalQty;
  const marginToBreakEvenPct =
    breakEvenPrice > 0 ? ((exitPrice - breakEvenPrice) / breakEvenPrice) * 100 : null;
  const currentValueDollars = bhp.currentValueDollars;
  const grossUnrealizedPnlDollars = currentValueDollars - totalInvestedDollars;
  const netUnrealizedPnlDollars = bhp.netPnlDollars;
  const returnPct = bhp.returnPct;

  const exitFeeEstimate: BuyHoldExitFeeEstimate | null =
    safeFeePct > 0
      ? (() => {
          const estExitFeeDollars = currentValueDollars * safeFeeRate;
          const netIfLiquidatedTodayDollars = netUnrealizedPnlDollars - estExitFeeDollars;
          const netIfLiquidatedTodayRoiPct =
            (netIfLiquidatedTodayDollars / totalInvestedDollars) * 100;
          return {
            feePct: safeFeePct,
            estExitFeeDollars,
            netIfLiquidatedTodayDollars,
            netIfLiquidatedTodayRoiPct,
          };
        })()
      : null;

  // Per-lot Breakdown & Attribution
  let weightedHoldingNumerator = 0;
  let winningLots = 0;
  let losingLots = 0;
  let flatLots = 0;
  let positiveProfitSum = 0;
  let bestLot: BuyHoldProfitLotRow | null = null;
  let worstLot: BuyHoldProfitLotRow | null = null;

  const lots: BuyHoldProfitLotRow[] = validCohorts.map((c) => {
    const entryFeeDollars = c.entryAllocation * safeFeeRate;
    const totalCostDollars = c.entryAllocation + entryFeeDollars;
    const lotBreakEvenPrice = totalCostDollars / c.initialQty;
    const lotCurrentValue = c.initialQty * exitPrice;
    const lotGrossPnl = lotCurrentValue - c.entryAllocation;
    const lotNetPnl = lotCurrentValue - totalCostDollars;
    const lotRoiPct = (lotNetPnl / c.entryAllocation) * 100;
    const lotSharePct =
      currentValueDollars > 0 ? (lotCurrentValue / currentValueDollars) * 100 : 0;
    const holdingDays = Math.max(0, Math.round((endEpoch - c.entryTime) / DAY_SECONDS));
    weightedHoldingNumerator += holdingDays * c.entryAllocation;

    if (lotNetPnl > 1e-9) {
      winningLots++;
      positiveProfitSum += lotNetPnl;
    } else if (lotNetPnl < -1e-9) {
      losingLots++;
    } else {
      flatLots++;
    }

    const row: BuyHoldProfitLotRow = {
      cohortId: c.id,
      cohortNumber: c.cohortNumber,
      entrySignalIsoDate: c.entrySignalIsoDate,
      entryIsoDate: c.entryIsoDate,
      entryTime: c.entryTime,
      holdingDays,
      investedDollars: c.entryAllocation,
      entryFeeDollars,
      totalCostDollars,
      entryPrice: c.entryPrice,
      breakEvenPrice: lotBreakEvenPrice,
      qty: c.initialQty,
      currentValueDollars: lotCurrentValue,
      grossUnrealizedPnlDollars: lotGrossPnl,
      netUnrealizedPnlDollars: lotNetPnl,
      unrealizedRoiPct: lotRoiPct,
      valueSharePct: lotSharePct,
      strategyStatus: c.status,
      strategyNetPnlDollars: c.totalPnlDollars,
      strategyRoiPct: c.roiPct,
      holdVsStrategyPnlDelta: lotNetPnl - c.totalPnlDollars,
      hasFlaggedBar: c.hasFlaggedBar,
      flaggedReasons: [...c.flaggedReasons],
    };

    if (!bestLot || row.netUnrealizedPnlDollars > bestLot.netUnrealizedPnlDollars) {
      bestLot = row;
    }
    if (!worstLot || row.netUnrealizedPnlDollars < worstLot.netUnrealizedPnlDollars) {
      worstLot = row;
    }

    return row;
  });

  const capitalWeightedAvgHoldingDays =
    totalInvestedDollars > 0 ? weightedHoldingNumerator / totalInvestedDollars : 0;
  const bestPositiveLotPnl =
    bestLot !== null ? Math.max(0, (bestLot as BuyHoldProfitLotRow).netUnrealizedPnlDollars) : 0;
  const topLotProfitSharePct =
    positiveProfitSum > 0 ? (bestPositiveLotPnl / positiveProfitSum) * 100 : 0;

  // XIRR (Money-Weighted Annualized Return, 365.25d calendar basis)
  let xirrPct: number | null = null;
  if (holdingCalendarDays >= MIN_ANNUALIZED_DAYS) {
    const t0 = startEpoch;
    const cashflows: XirrCashflow[] = validCohorts.map((c) => ({
      years: Math.max(0, (isoDateToEpochSeconds(c.entryIsoDate) - t0) / (DAY_SECONDS * CALENDAR_DAYS_PER_YEAR)),
      amount: -(c.entryAllocation + c.entryAllocation * safeFeeRate),
    }));
    cashflows.push({
      years: Math.max(0, (endEpoch - t0) / (DAY_SECONDS * CALENDAR_DAYS_PER_YEAR)),
      amount: currentValueDollars,
    });
    xirrPct = solveXirrPct(cashflows);
  }

  // Daily Closed-Bar Series (cash-flow-adjusted TWR, drawdowns, underwater, risk ratios)
  const sortedWindowBars: Array<{ isoDate: string; candle: Candle }> = [];
  const seenIso = new Set<string>();
  const rawFiltered = candles1D
    .map((candle) => ({ isoDate: epochSecondsToIsoDate(candle.time), candle }))
    .filter((item) => item.isoDate >= startIsoDate && item.isoDate <= endIsoDate)
    .sort((a, b) => a.candle.time - b.candle.time);
  for (const item of rawFiltered) {
    if (!seenIso.has(item.isoDate)) {
      seenIso.add(item.isoDate);
      sortedWindowBars.push(item);
    }
  }

  const dailySeries: BuyHoldProfitDailyPoint[] = [];
  const entryMarkers: BuyHoldProfitEntryMarker[] = [];
  const dailyReturns: number[] = [];

  let cohortCursor = 0;
  let cumInvested = 0;
  let cumFees = 0;
  let cumQty = 0;
  let prevNetPnl = 0;
  let prevMarketValue = 0;
  let twrIndex = 1;
  let peakTwrIndex = 1;
  let maxDrawdownPct = 0;
  let peakNetPnl = 0;
  let maxDrawdownDollars = 0;
  let maxRunUpDollars: number | null = null;
  let maxRunUpIsoDate: string | null = null;
  let barsBelowCostBasis = 0;
  let curBelowCostStreak = 0;
  let longestBelowCostBasisBars = 0;
  let barsBelowPeak = 0;
  let curBelowPeakStreak = 0;
  let longestBelowPeakBars = 0;
  let sumInvestedOverBars = 0;
  let sumCloseOverBars = 0;

  for (let i = 0; i < sortedWindowBars.length; i++) {
    const { isoDate, candle } = sortedWindowBars[i];
    const barClose = i === sortedWindowBars.length - 1 ? exitPrice : candle.close;

    const addedToday: typeof validCohorts = [];
    let dayInflow = 0;
    let dayFees = 0;
    let dayQty = 0;
    while (
      cohortCursor < validCohorts.length &&
      validCohorts[cohortCursor].entryIsoDate <= isoDate
    ) {
      const c = validCohorts[cohortCursor++];
      const fee = c.entryAllocation * safeFeeRate;
      addedToday.push(c);
      dayInflow += c.entryAllocation;
      dayFees += fee;
      dayQty += c.initialQty;
    }

    const dayOutlay = dayInflow + dayFees;
    cumInvested += dayInflow;
    cumFees += dayFees;
    cumQty += dayQty;

    const costBasisDollars = cumInvested + cumFees;
    const marketValueDollars = cumQty * barClose;
    const netUnrealizedPnl = marketValueDollars - costBasisDollars;

    const pnlDelta = netUnrealizedPnl - prevNetPnl;
    const denom = prevMarketValue + dayOutlay;
    const dailyReturn = denom > 0 && pnlDelta !== 0 ? pnlDelta / denom : 0;

    if (cumQty > 0) {
      dailyReturns.push(dailyReturn);
      sumInvestedOverBars += cumInvested;
      sumCloseOverBars += barClose;
    }

    twrIndex = Math.max(0, twrIndex * (1 + dailyReturn));
    const twrPct = (twrIndex - 1) * 100;
    if (twrIndex > peakTwrIndex) {
      peakTwrIndex = twrIndex;
    }
    const drawdownPct =
      peakTwrIndex > 0 ? ((twrIndex - peakTwrIndex) / peakTwrIndex) * 100 : 0;
    if (drawdownPct < maxDrawdownPct) {
      maxDrawdownPct = drawdownPct;
    }

    if (netUnrealizedPnl > peakNetPnl) {
      peakNetPnl = netUnrealizedPnl;
    }
    const drawdownDollars = netUnrealizedPnl - peakNetPnl;
    if (drawdownDollars < maxDrawdownDollars) {
      maxDrawdownDollars = drawdownDollars;
    }

    if (maxRunUpDollars === null || netUnrealizedPnl > maxRunUpDollars) {
      maxRunUpDollars = netUnrealizedPnl;
      maxRunUpIsoDate = isoDate;
    }

    if (netUnrealizedPnl < -1e-9) {
      barsBelowCostBasis++;
      curBelowCostStreak++;
      if (curBelowCostStreak > longestBelowCostBasisBars) {
        longestBelowCostBasisBars = curBelowCostStreak;
      }
    } else {
      curBelowCostStreak = 0;
    }

    if (drawdownPct < -1e-6) {
      barsBelowPeak++;
      curBelowPeakStreak++;
      if (curBelowPeakStreak > longestBelowPeakBars) {
        longestBelowPeakBars = curBelowPeakStreak;
      }
    } else {
      curBelowPeakStreak = 0;
    }

    dailySeries.push({
      isoDate,
      time: candle.time,
      closePrice: barClose,
      marketValueDollars,
      investedDollars: cumInvested,
      entryFeesDollars: cumFees,
      costBasisDollars,
      netUnrealizedPnlDollars: netUnrealizedPnl,
      dailyReturn,
      twrIndex,
      twrPct,
      drawdownPct,
      drawdownDollars,
      entriesCount: addedToday.length,
    });

    for (const c of addedToday) {
      entryMarkers.push({
        isoDate,
        cohortId: c.id,
        cohortNumber: c.cohortNumber,
        entryPrice: c.entryPrice,
        allocation: c.entryAllocation,
        entryFee: c.entryAllocation * safeFeeRate,
        marketValueOnEntry: marketValueDollars,
        netPnlOnEntry: netUnrealizedPnl,
      });
    }

    prevNetPnl = netUnrealizedPnl;
    prevMarketValue = marketValueDollars;
  }

  const evaluatedBars = dailySeries.length;
  const lastPoint = evaluatedBars > 0 ? dailySeries[evaluatedBars - 1] : null;
  const twrPct = lastPoint ? lastPoint.twrPct : null;

  let twrCagrPct: number | null = null;
  if (lastPoint && holdingCalendarDays >= MIN_ANNUALIZED_DAYS) {
    const years = holdingCalendarDays / CALENDAR_DAYS_PER_YEAR;
    if (years > 0 && lastPoint.twrIndex >= 0) {
      const cagr = (Math.pow(lastPoint.twrIndex, 1 / years) - 1) * 100;
      if (Number.isFinite(cagr)) twrCagrPct = cagr;
    }
  }

  const timingAlphaPct =
    xirrPct !== null && twrCagrPct !== null ? xirrPct - twrCagrPct : null;

  const timeWeightedAvgInvestedDollars =
    evaluatedBars > 0 ? sumInvestedOverBars / evaluatedBars : null;
  const periodMeanClose = evaluatedBars > 0 ? sumCloseOverBars / evaluatedBars : null;
  const entryDiscountVsMeanPct =
    periodMeanClose !== null && periodMeanClose > 0
      ? ((avgEntryPrice - periodMeanClose) / periodMeanClose) * 100
      : null;

  const currentDrawdownPct = lastPoint ? lastPoint.drawdownPct : null;
  const currentDrawdownDollars = lastPoint ? lastPoint.drawdownDollars : null;
  const maxDrawdownPctOfOutlay =
    evaluatedBars > 0 && totalOutlayDollars > 0
      ? (maxDrawdownDollars / totalOutlayDollars) * 100
      : null;
  const retainedPeakProfitPct =
    maxRunUpDollars !== null && maxRunUpDollars > 0
      ? Math.max(0, (netUnrealizedPnlDollars / maxRunUpDollars) * 100)
      : null;

  const pctBelowCostBasis =
    evaluatedBars > 0 ? (barsBelowCostBasis / evaluatedBars) * 100 : null;
  const pctBelowPeak =
    evaluatedBars > 0 ? (barsBelowPeak / evaluatedBars) * 100 : null;

  // Risk-Adjusted Ratios (Rf = 0%, asset-aware annualization, >= 20 daily returns)
  let annualizedVolatilityPct: number | null = null;
  let sharpeRatio: number | null = null;
  let sortinoRatio: number | null = null;
  let calmarRatio: number | null = null;

  if (dailyReturns.length >= MIN_RISK_RATIO_BARS) {
    const n = dailyReturns.length;
    const mean = dailyReturns.reduce((s, r) => s + r, 0) / n;
    const variance =
      dailyReturns.reduce((s, r) => s + Math.pow(r - mean, 2), 0) / (n - 1);
    const stdDev = Math.sqrt(variance);
    const downsideSqSum = dailyReturns.reduce((s, r) => (r < 0 ? s + r * r : s), 0);
    const downsideDev = Math.sqrt(downsideSqSum / n);
    const sqrtAnn = Math.sqrt(annBars);

    if (Number.isFinite(stdDev)) {
      annualizedVolatilityPct = stdDev * sqrtAnn * 100;
      if (stdDev > 0) {
        sharpeRatio = (mean / stdDev) * sqrtAnn;
      }
    }
    if (downsideDev > 0 && Number.isFinite(downsideDev)) {
      sortinoRatio = (mean / downsideDev) * sqrtAnn;
    }
    if (twrCagrPct !== null && maxDrawdownPct < -1e-6) {
      calmarRatio = twrCagrPct / Math.abs(maxDrawdownPct);
    }
  }

  const headToHead: BuyHoldHeadToHeadRow[] = [
    {
      id: "strategy",
      label: "Active Strategy (Norm200 ±1σ)",
      capitalBasisLabel: "peak",
      capitalBasisDollars: simulation.kpis.peakCapitalDeployed,
      currentValueDollars: simulation.kpis.peakCapitalDeployed + stratNetPnl,
      netPnlDollars: stratNetPnl,
      returnPct: simulation.kpis.returnOnPeakCapitalPct,
      maxDrawdownPct: simulation.kpis.maxDrawdownPctOfPeakCapital,
      deltaVsStrategyDollars: null,
    },
    {
      id: "buy_hold_profit",
      label: "Buy & Hold Profit (Signal Accumulate)",
      capitalBasisLabel: "total",
      capitalBasisDollars: totalInvestedDollars,
      currentValueDollars,
      netPnlDollars: netUnrealizedPnlDollars,
      returnPct,
      maxDrawdownPct: evaluatedBars > 0 ? maxDrawdownPct : null,
      deltaVsStrategyDollars: netUnrealizedPnlDollars - stratNetPnl,
    },
    {
      id: "buy_hold_bench",
      label: "Buy & Hold Bench (Peak Lump Sum)",
      capitalBasisLabel: "lump",
      capitalBasisDollars: bh.capitalBasisDollars,
      currentValueDollars:
        bh.available && bh.netPnlDollars !== null
          ? bh.capitalBasisDollars + bh.netPnlDollars
          : null,
      netPnlDollars: bh.available ? bh.netPnlDollars : null,
      returnPct: bh.available ? bh.returnPct : null,
      maxDrawdownPct: bh.available ? bh.maxDrawdownPct : null,
      deltaVsStrategyDollars:
        bh.available && bh.netPnlDollars !== null ? bh.netPnlDollars - stratNetPnl : null,
    },
  ];

  const historicalDrawdown = computeHistoricalAvgDrawdown(
    candles1D,
    endIsoDate,
    exitPrice
  );

  return {
    available: true,
    symbol: simulation.symbol,
    assetClass,
    annualizationBarsPerYear: annBars,
    startIsoDate,
    endIsoDate,
    holdingCalendarDays,
    evaluatedBars,
    entryCount: validCohorts.length,
    totalQty: bhp.totalQty,
    totalInvestedDollars,
    totalEntryFeesDollars,
    totalOutlayDollars,
    feeDragPct,
    avgEntryPrice,
    breakEvenPrice,
    exitPrice,
    marginToBreakEvenPct,
    currentValueDollars,
    grossUnrealizedPnlDollars,
    netUnrealizedPnlDollars,
    returnPct,
    exitFeeEstimate,
    xirrPct,
    twrPct,
    twrCagrPct,
    timingAlphaPct,
    timeWeightedAvgInvestedDollars,
    capitalWeightedAvgHoldingDays,
    periodMeanClose,
    entryDiscountVsMeanPct,
    maxDrawdownPct: evaluatedBars > 0 ? maxDrawdownPct : null,
    currentDrawdownPct,
    historicalAvgDrawdownPct: historicalDrawdown.avgDrawdownPct,
    historicalDrawdownBars: historicalDrawdown.barCount,
    historicalStartIsoDate: historicalDrawdown.startIsoDate,
    maxDrawdownDollars: evaluatedBars > 0 ? maxDrawdownDollars : null,
    currentDrawdownDollars,
    maxDrawdownPctOfOutlay,
    maxRunUpDollars,
    maxRunUpIsoDate,
    retainedPeakProfitPct,
    barsBelowCostBasis,
    pctBelowCostBasis,
    longestBelowCostBasisBars,
    barsBelowPeak,
    pctBelowPeak,
    longestBelowPeakBars,
    annualizedVolatilityPct,
    sharpeRatio,
    sortinoRatio,
    calmarRatio,
    winningLots,
    losingLots,
    flatLots,
    bestLot,
    worstLot,
    topLotProfitSharePct,
    lots,
    dailySeries,
    entryMarkers,
    headToHead,
    strategyTotalNetPnlDollars: stratNetPnl,
    holdVsStrategyTotalDelta: netUnrealizedPnlDollars - stratNetPnl,
  };
}
