import type { Candle, CandleFlag } from "../types/market";
import {
  epochSecondsToIsoDate,
  isoDateToEpochSeconds,
} from "../utils/format";
import {
  DEFAULT_NORM200_PARAMS,
  NORM200_PARAM_LIMITS,
  type AssetStrategyStatus,
  type BuyHoldBenchmark,
  type BuyHoldProfitBenchmark,
  type ExecutionLeg,
  type HaMaStatusContext,
  type MaStackOverlay,
  type Norm200StrategyParams,
  type SimulateOptions,
  type StrategyChartEvent,
  type StrategyDailyPoint,
  type StrategyDefinition,
  type StrategyKpis,
  type StrategyParamField,
  type StrategySimulationResult,
  type TradeCohort,
} from "./types";
import { sanitizeNorm200Params } from "./norm200MeanReversion";

const DAY_SECONDS = 86_400;
const SMA_21 = 21;
const SMA_50 = 50;
const SMA_100 = 100;
const SMA_200 = 200;

export interface MonthlyHaCandle {
  year: number;
  month: number;
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  haOpen: number;
  haHigh: number;
  haLow: number;
  haClose: number;
  color: "green" | "red" | "neutral";
}

interface InternalCohort {
  id: string;
  cohortNumber: number;
  status: TradeCohort["status"];
  entrySignalTime: number;
  entrySignalIsoDate: string;
  entrySignalBarIndex: number;
  entryTime: number;
  entryIsoDate: string;
  entryBarIndex: number;
  entryPrice: number;
  entryAllocation: number;
  initialQty: number;
  remainingQty: number;
  remainingPct: number;
  initialStopPrice: number;
  activeStopPrice: number;
  stopPhase: TradeCohort["stopPhase"];
  overlappingCountAtEntry: number;
  overlapsAnyOther: boolean;
  exitTime: number | null;
  exitIsoDate: string | null;
  exitBarIndex: number | null;
  grossRealizedDollars: number;
  totalFeesDollars: number;
  flagsSet: Set<CandleFlag>;
  legs: ExecutionLeg[];
  pendingExit: { signalBarIndex: number; signalTime: number; signalIsoDate: string; barFlags: CandleFlag[] } | null;
  pendingTimeStop: { signalBarIndex: number; signalTime: number; signalIsoDate: string; barFlags: CandleFlag[] } | null;
}

function floorUtcDay(epochSeconds: number): number {
  return Math.floor(epochSeconds / DAY_SECONDS) * DAY_SECONDS;
}

function utcYearMonth(epochSeconds: number): [number, number] {
  const dt = new Date(epochSeconds * 1000);
  return [dt.getUTCFullYear(), dt.getUTCMonth() + 1];
}

function sanitizeFlags(raw: readonly CandleFlag[] | undefined): CandleFlag[] {
  if (!raw || raw.length === 0) return [];
  const unique = new Set<CandleFlag>();
  for (const f of raw) {
    if (f === "synthetic_ohlc" || f === "roll_suspect") {
      unique.add(f);
    }
  }
  return [...unique];
}

function computeSmaValues(closes: readonly number[], period: number): Array<number | null> {
  const n = closes.length;
  const out: Array<number | null> = new Array(n).fill(null);
  if (period <= 0 || n < period) return out;
  const prefix = new Float64Array(n + 1);
  const invalid = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) {
    const val = closes[i];
    if (Number.isFinite(val)) {
      prefix[i + 1] = prefix[i] + val;
      invalid[i + 1] = invalid[i];
    } else {
      prefix[i + 1] = prefix[i];
      invalid[i + 1] = invalid[i] + 1;
    }
  }
  for (let i = period - 1; i < n; i++) {
    if (invalid[i + 1] === invalid[i + 1 - period]) {
      const avg = (prefix[i + 1] - prefix[i + 1 - period]) / period;
      if (Number.isFinite(avg)) out[i] = avg;
    }
  }
  return out;
}

/** Resample sorted closed UTC daily bars into calendar monthly bars and Heikin Ashi candles. */
export function resampleDailyToMonthly(
  closedDaily: readonly Candle[]
): { monthlyHa: MonthlyHaCandle[]; dailyToMonthIndex: number[] } {
  const n = closedDaily.length;
  if (n === 0) return { monthlyHa: [], dailyToMonthIndex: [] };

  const raw: Array<{
    year: number;
    month: number;
    time: number;
    open: number;
    high: number;
    low: number;
    close: number;
  }> = [];
  const dailyToMonthIndex: number[] = new Array(n).fill(0);

  let [curY, curM] = utcYearMonth(closedDaily[0].time);
  let mTime = Math.floor(Date.UTC(curY, curM - 1, 1) / 1000);
  let mOpen = closedDaily[0].open;
  let mHigh = closedDaily[0].high;
  let mLow = closedDaily[0].low;
  let mClose = closedDaily[0].close;

  for (let i = 1; i < n; i++) {
    const c = closedDaily[i];
    const [y, m] = utcYearMonth(c.time);
    if (y !== curY || m !== curM) {
      raw.push({ year: curY, month: curM, time: mTime, open: mOpen, high: mHigh, low: mLow, close: mClose });
      curY = y;
      curM = m;
      mTime = Math.floor(Date.UTC(curY, curM - 1, 1) / 1000);
      mOpen = c.open;
      mHigh = c.high;
      mLow = c.low;
      mClose = c.close;
    } else {
      if (c.high > mHigh) mHigh = c.high;
      if (c.low < mLow) mLow = c.low;
      mClose = c.close;
    }
    dailyToMonthIndex[i] = raw.length;
  }
  raw.push({ year: curY, month: curM, time: mTime, open: mOpen, high: mHigh, low: mLow, close: mClose });

  const monthlyHa: MonthlyHaCandle[] = new Array(raw.length);
  for (let k = 0; k < raw.length; k++) {
    const b = raw[k];
    const haClose = (b.open + b.high + b.low + b.close) / 4;
    const haOpen =
      k === 0
        ? (b.open + b.close) / 2
        : (monthlyHa[k - 1].haOpen + monthlyHa[k - 1].haClose) / 2;
    const haHigh = Math.max(b.high, haOpen, haClose);
    const haLow = Math.min(b.low, haOpen, haClose);
    const color: MonthlyHaCandle["color"] =
      haClose > haOpen ? "green" : haClose < haOpen ? "red" : "neutral";
    monthlyHa[k] = {
      ...b,
      haOpen,
      haHigh,
      haLow,
      haClose,
      color,
    };
  }

  return { monthlyHa, dailyToMonthIndex };
}

function emptyBuyHold(capitalBasisDollars: number): BuyHoldBenchmark {
  return {
    available: false,
    startIsoDate: null,
    endIsoDate: null,
    entryPrice: null,
    exitPrice: null,
    capitalBasisDollars,
    netPnlDollars: null,
    returnPct: null,
    maxDrawdownDollars: null,
    maxDrawdownPct: null,
  };
}

function emptyBuyHoldProfit(): BuyHoldProfitBenchmark {
  return {
    available: false,
    startIsoDate: null,
    endIsoDate: null,
    entryCount: 0,
    totalQty: 0,
    avgEntryPrice: null,
    exitPrice: null,
    totalInvestedDollars: 0,
    totalEntryFeesDollars: 0,
    currentValueDollars: null,
    netPnlDollars: null,
    returnPct: null,
  };
}

function emptyKpis(capitalBasisDollars: number): StrategyKpis {
  return {
    totalCohorts: 0,
    openCohorts: 0,
    closedCohorts: 0,
    overlappingCohorts: 0,
    tpExitCount: 0,
    timeStopCount: 0,
    initialSlCount: 0,
    profitableClosedCount: 0,
    winRatePct: 0,
    avgCohortReturnPct: 0,
    medianCohortReturnPct: 0,
    realizedPnlDollars: 0,
    unrealizedPnlDollars: 0,
    totalNetPnlDollars: 0,
    totalFeesDollars: 0,
    grossProfitDollars: 0,
    grossLossDollars: 0,
    profitFactor: null,
    maxConcurrentCohorts: 0,
    peakCapitalDeployed: 0,
    returnOnPeakCapitalPct: 0,
    exposureDays: 0,
    evaluatedTradingDays: 0,
    exposurePct: 0,
    maxDrawdownDollars: 0,
    maxDrawdownPctOfPeakCapital: 0,
    benchmarkBuyHold: emptyBuyHold(capitalBasisDollars),
    benchmarkBuyHoldProfit: emptyBuyHoldProfit(),
  };
}

function buildLinePoints(
  closedDaily: readonly Candle[],
  values: readonly (number | null)[]
): Array<{ time: number; value: number }> {
  const pts: Array<{ time: number; value: number }> = [];
  for (let i = 0; i < closedDaily.length; i++) {
    const v = values[i];
    if (v !== null && Number.isFinite(v)) {
      pts.push({ time: closedDaily[i].time, value: v });
    }
  }
  return pts;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

export const HA_MA_PARAM_FIELDS: readonly StrategyParamField[] = [
  {
    key: "allocation",
    label: "Capital / Entry",
    type: "number",
    unit: "$",
    min: NORM200_PARAM_LIMITS.allocation.min,
    max: NORM200_PARAM_LIMITS.allocation.max,
    step: NORM200_PARAM_LIMITS.allocation.step,
    presets: [100, 500, 1000, 5000],
    defaultValue: DEFAULT_NORM200_PARAMS.allocation,
    description: "Fixed allocation deployed on each qualifying Monthly HA + MA Stack entry.",
  },
  {
    key: "feePct",
    label: "Fee / Side",
    type: "number",
    unit: "%",
    min: NORM200_PARAM_LIMITS.feePct.min,
    max: NORM200_PARAM_LIMITS.feePct.max,
    step: NORM200_PARAM_LIMITS.feePct.step,
    defaultValue: DEFAULT_NORM200_PARAMS.feePct,
    description: "Per-side brokerage fee percentage applied on entry and exit fills.",
  },
  {
    key: "slPct",
    label: "Initial SL",
    type: "number",
    unit: "%",
    min: NORM200_PARAM_LIMITS.slPct.min,
    max: NORM200_PARAM_LIMITS.slPct.max,
    step: NORM200_PARAM_LIMITS.slPct.step,
    defaultValue: DEFAULT_NORM200_PARAMS.slPct,
    description: "Hard intrabar stop-loss percentage below entry price.",
  },
  {
    key: "timeStopBars",
    label: "Time Stop",
    type: "number",
    unit: "bars",
    min: NORM200_PARAM_LIMITS.timeStopBars.min,
    max: NORM200_PARAM_LIMITS.timeStopBars.max,
    step: NORM200_PARAM_LIMITS.timeStopBars.step,
    defaultValue: DEFAULT_NORM200_PARAMS.timeStopBars,
    description: "Maximum holding duration in closed daily bars before exiting at next open.",
  },
  {
    key: "startDate",
    label: "Start Date",
    type: "date",
    defaultValue: null,
    description: "Optional evaluation start date (YYYY-MM-DD). Earlier bars still warm up MAs and 1M HA.",
  },
];

export function simulateHaMaStack(
  candles: readonly Candle[],
  rawParams?: Partial<Norm200StrategyParams>,
  options?: SimulateOptions
): StrategySimulationResult {
  const params = sanitizeNorm200Params(rawParams);
  const symbol = (options?.symbol ?? "").trim().toUpperCase();
  const nowEpoch =
    options?.nowEpochSeconds !== undefined
      ? Math.floor(options.nowEpochSeconds)
      : Math.floor(Date.now() / 1000);
  const todayUtcEpoch = floorUtcDay(nowEpoch);
  const [nowY, nowM] = utcYearMonth(todayUtcEpoch);

  const sorted = [...candles].sort((a, b) => a.time - b.time);
  let droppedUnclosedBars = 0;
  const closedRaw: Candle[] = [];
  for (const c of sorted) {
    if (floorUtcDay(c.time) < todayUtcEpoch) {
      closedRaw.push(c);
    } else {
      droppedUnclosedBars++;
    }
  }

  // Deduplicate same UTC calendar day keeping the latest bar
  const closedCandles: Candle[] = [];
  for (const c of closedRaw) {
    const dayEpoch = floorUtcDay(c.time);
    if (
      closedCandles.length > 0 &&
      floorUtcDay(closedCandles[closedCandles.length - 1].time) === dayEpoch
    ) {
      closedCandles[closedCandles.length - 1] = c;
    } else {
      closedCandles.push(c);
    }
  }

  const n = closedCandles.length;
  const closes = closedCandles.map((c) => c.close);
  const sma21 = computeSmaValues(closes, SMA_21);
  const sma50 = computeSmaValues(closes, SMA_50);
  const sma100 = computeSmaValues(closes, SMA_100);
  const sma200 = computeSmaValues(closes, SMA_200);
  const { monthlyHa, dailyToMonthIndex } = resampleDailyToMonthly(closedCandles);

  const newlyClosedMonthIndex: Array<number | null> = new Array(n).fill(null);
  let closedMonthCount = 0;
  for (let i = 0; i < n; i++) {
    const mIdx = dailyToMonthIndex[i];
    const mBar = monthlyHa[mIdx];
    const isPriorMonth = mBar.year < nowY || (mBar.year === nowY && mBar.month < nowM);
    const isClosed =
      (i + 1 < n && dailyToMonthIndex[i + 1] > mIdx) ||
      (i === n - 1 && isPriorMonth);
    if (isClosed) {
      newlyClosedMonthIndex[i] = mIdx;
      closedMonthCount = mIdx + 1;
    }
  }

  let earliestReadyIndex: number | null = null;
  let seenClosedMonths = 0;
  for (let i = 0; i < n; i++) {
    const nc = newlyClosedMonthIndex[i];
    if (nc !== null) seenClosedMonths = nc + 1;
    if (
      seenClosedMonths >= 2 &&
      sma21[i] !== null &&
      sma50[i] !== null &&
      sma100[i] !== null &&
      sma200[i] !== null
    ) {
      earliestReadyIndex = i;
      break;
    }
  }

  const maStackOverlay: MaStackOverlay = {
    sma21: buildLinePoints(closedCandles, sma21),
    sma50: buildLinePoints(closedCandles, sma50),
    sma100: buildLinePoints(closedCandles, sma100),
    sma200: buildLinePoints(closedCandles, sma200),
  };

  const insufficientHistory =
    n < SMA_200 || closedMonthCount < 2 || earliestReadyIndex === null;

  if (insufficientHistory || n === 0) {
    const lastIso = n > 0 ? epochSecondsToIsoDate(closedCandles[n - 1].time) : null;
    const status: AssetStrategyStatus = {
      strategyId: "ha_ma_1m",
      code: "insufficient",
      label: "< 200D / 2M",
      lastClosedIsoDate: lastIso,
      latestNorm200: null,
      latestZScore: null,
      armed: false,
      entryPendingNextOpen: false,
      exitPendingNextOpen: false,
      openCohortCount: 0,
      openUnrealizedPnlDollars: 0,
    };
    return {
      strategyId: "ha_ma_1m",
      symbol,
      insufficientHistory: true,
      closedCandleCount: n,
      droppedUnclosedBars,
      dataCaveats: [],
      flaggedCohortCount: 0,
      cohorts: [],
      events: [],
      normCrossovers: [],
      kpis: emptyKpis(params.allocation),
      status,
      ...(options?.includeDailySeries ? { dailySeries: [] } : {}),
      maStackOverlay,
    };
  }

  const startBoundIso = options?.windowStartDate ?? params.startDate ?? null;
  const endBoundIso = options?.windowEndDate ?? null;
  const liquidateOnWindowEnd = Boolean(options?.liquidateOnWindowEnd && endBoundIso);
  const hasLiquidationOverride =
    options?.liquidationPriceOverride !== null &&
    options?.liquidationPriceOverride !== undefined &&
    Number.isFinite(options.liquidationPriceOverride) &&
    options.liquidationPriceOverride > 0;

  let effectiveStartEpoch = -Infinity;
  if (startBoundIso) {
    try {
      effectiveStartEpoch = isoDateToEpochSeconds(startBoundIso);
    } catch {
      effectiveStartEpoch = -Infinity;
    }
  }
  let endBoundEpoch = Infinity;
  if (endBoundIso) {
    try {
      endBoundEpoch = isoDateToEpochSeconds(endBoundIso);
    } catch {
      endBoundEpoch = Infinity;
    }
  }

  let loopEndIndex = n - 1;
  while (loopEndIndex >= 0 && closedCandles[loopEndIndex].time > endBoundEpoch) {
    loopEndIndex--;
  }
  if (loopEndIndex < 0) {
    const status: AssetStrategyStatus = {
      strategyId: "ha_ma_1m",
      code: "flat",
      label: "Flat",
      lastClosedIsoDate: epochSecondsToIsoDate(closedCandles[n - 1].time),
      latestNorm200: null,
      latestZScore: null,
      armed: false,
      entryPendingNextOpen: false,
      exitPendingNextOpen: false,
      openCohortCount: 0,
      openUnrealizedPnlDollars: 0,
    };
    return {
      strategyId: "ha_ma_1m",
      symbol,
      insufficientHistory: false,
      closedCandleCount: n,
      droppedUnclosedBars,
      dataCaveats: [],
      flaggedCohortCount: 0,
      cohorts: [],
      events: [],
      normCrossovers: [],
      kpis: emptyKpis(params.allocation),
      status,
      ...(options?.includeDailySeries ? { dailySeries: [] } : {}),
      maStackOverlay,
    };
  }

  const feeRate = params.feePct / 100;
  const slMultiplier = 1 - params.slPct / 100;

  const allCohorts: InternalCohort[] = [];
  const openCohorts: InternalCohort[] = [];
  const events: StrategyChartEvent[] = [];
  const dailySeries: StrategyDailyPoint[] = [];
  const caveatsSet = new Set<CandleFlag>();

  let lastHaColor: "green" | "red" | null = null;
  let lastMonthFlippedGreen = false;
  let lastMonthFlippedRed = false;
  let awaitingEntryMaStack = false;
  let awaitingExitMaStack = false;
  let pendingEntry: { signalBarIndex: number; signalTime: number; signalIsoDate: string; barFlags: CandleFlag[] } | null = null;

  let nextCohortNumber = 1;
  let realizedGrossTotal = 0;
  let totalFeesPaid = 0;
  let maxConcurrentCohorts = 0;
  let peakCapitalDeployed = 0;
  let exposureDays = 0;
  let evaluatedTradingDays = 0;
  let peakEquity = 0;
  let maxDrawdownDollars = 0;

  let bhProfitEntryCount = 0;
  let bhProfitTotalQty = 0;
  let bhProfitTotalInvested = 0;
  let bhProfitTotalFees = 0;
  let bhStartIso: string | null = null;
  let bhStartPrice: number | null = null;
  let bhPeak = -Infinity;
  let bhMaxDdDollars = 0;
  let bhMaxDdPct = 0;

  const closeCohortAt = (
    cohort: InternalCohort,
    kind: "tp" | "time_stop" | "sl_initial" | "portfolio_exit",
    status: TradeCohort["status"],
    execIndex: number,
    execTime: number,
    execIsoDate: string,
    fillPrice: number,
    barFlags: CandleFlag[],
    triggerReason: string,
    signalTime: number | null,
    signalIsoDate: string | null,
    note: string
  ) => {
    const sellQty = cohort.remainingQty;
    const pctClosed = cohort.remainingPct;
    const grossProceeds = sellQty * fillPrice;
    const exitFee = grossProceeds * feeRate;
    const grossPnl = (fillPrice - cohort.entryPrice) * sellQty;

    for (const f of barFlags) cohort.flagsSet.add(f);
    cohort.grossRealizedDollars += grossPnl;
    cohort.totalFeesDollars += exitFee;
    realizedGrossTotal += grossPnl;
    totalFeesPaid += exitFee;

    cohort.legs.push({
      id: `${cohort.id}-${kind}`,
      type: kind,
      status: "executed",
      label:
        kind === "tp"
          ? `EXIT (${pctClosed}%)`
          : kind === "sl_initial"
          ? `SL EXIT (${pctClosed}%)`
          : kind === "time_stop"
          ? `TIME STOP (${pctClosed}%)`
          : `PORTFOLIO EXIT (${pctClosed}%)`,
      triggerReason,
      signalTime,
      signalIsoDate,
      targetTime: execTime,
      targetIsoDate: execIsoDate,
      execTime,
      execIsoDate,
      price: fillPrice,
      qty: sellQty,
      pctOfInitial: pctClosed,
      feeDollars: exitFee,
      grossPnlDollars: grossPnl,
      netPnlDollars: grossPnl - exitFee,
      returnPct:
        cohort.entryPrice > 0
          ? ((fillPrice - cohort.entryPrice) / cohort.entryPrice) * 100
          : 0,
      barFlags,
      note,
    });

    events.push({
      cohortId: cohort.id,
      kind,
      time: execTime,
      isoDate: execIsoDate,
      barIndex: execIndex,
      price: fillPrice,
      signalTime,
      signalIsoDate,
      normValue: null,
      zScore: null,
      barFlags,
    });

    cohort.remainingQty = 0;
    cohort.remainingPct = 0;
    cohort.stopPhase = "closed";
    cohort.status = status;
    cohort.exitTime = execTime;
    cohort.exitIsoDate = execIsoDate;
    cohort.exitBarIndex = execIndex;
  };

  for (let i = 0; i <= loopEndIndex; i++) {
    const bar = closedCandles[i];
    const barIso = epochSecondsToIsoDate(bar.time);
    const barFlags = sanitizeFlags(bar.flags);
    for (const f of barFlags) caveatsSet.add(f);
    const inEvaluationWindow = bar.time >= effectiveStartEpoch;
    const isClosingBar =
      liquidateOnWindowEnd && !hasLiquidationOverride && i === loopEndIndex;

    if (inEvaluationWindow) {
      evaluatedTradingDays++;
      if (bhStartIso === null && bar.close > 0) {
        bhStartIso = barIso;
        bhStartPrice = bar.close;
        bhPeak = bar.close;
      } else if (bhStartPrice !== null && bar.close > 0) {
        const qty = params.allocation / bhStartPrice;
        const eq = bar.close * qty;
        const pk = bhPeak * qty;
        if (bar.close > bhPeak) bhPeak = bar.close;
        else {
          const dd = pk - eq;
          if (dd > bhMaxDdDollars) {
            bhMaxDdDollars = dd;
            bhMaxDdPct = pk > 0 ? (dd / pk) * 100 : 0;
          }
        }
      }
    }

    let barHadExposure = openCohorts.length > 0;

    // 1. Intrabar Initial SL (SL beats exit)
    for (let idx = openCohorts.length - 1; idx >= 0; idx--) {
      const cohort = openCohorts[idx];
      if (bar.low <= cohort.activeStopPrice) {
        const fillPrice = Math.min(bar.open, cohort.activeStopPrice);
        closeCohortAt(
          cohort,
          "sl_initial",
          "closed_sl",
          i,
          bar.time,
          barIso,
          fillPrice,
          barFlags,
          `Low <= Initial SL (-${params.slPct}%)`,
          null,
          null,
          `Triggered at ${fillPrice.toFixed(2)}`
        );
        openCohorts.splice(idx, 1);
      }
    }

    // 2a. Pending Time Stop
    for (let idx = openCohorts.length - 1; idx >= 0; idx--) {
      const cohort = openCohorts[idx];
      if (cohort.pendingTimeStop) {
        const sig = cohort.pendingTimeStop;
        cohort.pendingTimeStop = null;
        closeCohortAt(
          cohort,
          "time_stop",
          "closed_time_stop",
          i,
          bar.time,
          barIso,
          bar.open,
          barFlags,
          `Time stop (${params.timeStopBars} closed daily bars)`,
          sig.signalTime,
          sig.signalIsoDate,
          `Exited at Open ${bar.open.toFixed(2)}`
        );
        openCohorts.splice(idx, 1);
      }
    }

    // 2b. Pending Mirror Exit
    for (let idx = openCohorts.length - 1; idx >= 0; idx--) {
      const cohort = openCohorts[idx];
      if (cohort.pendingExit) {
        const sig = cohort.pendingExit;
        cohort.pendingExit = null;
        closeCohortAt(
          cohort,
          "tp",
          "closed_tp",
          i,
          bar.time,
          barIso,
          bar.open,
          barFlags,
          "Monthly HA turned Red + daily SMA 21/50/100 < SMA 200",
          sig.signalTime,
          sig.signalIsoDate,
          `Exited at Open ${bar.open.toFixed(2)}`
        );
        openCohorts.splice(idx, 1);
      }
    }

    // 2c. Reset exit wait if flat
    if (openCohorts.length === 0) {
      awaitingExitMaStack = false;
    }

    // 2d. Pending Entry (filled at bar.open)
    const entrySig = pendingEntry;
    pendingEntry = null;
    if (entrySig !== null && !isClosingBar && bar.open > 0) {
      const entryPrice = bar.open;
      const qty = params.allocation / entryPrice;
      const entryFee = params.allocation * feeRate;
      const initialStop = entryPrice * slMultiplier;
      const overlapsNow = openCohorts.length;
      if (overlapsNow > 0) {
        for (const existing of openCohorts) existing.overlapsAnyOther = true;
      }

      const cohortId = `hama-${nextCohortNumber}`;
      const cohort: InternalCohort = {
        id: cohortId,
        cohortNumber: nextCohortNumber,
        status: "open",
        entrySignalTime: entrySig.signalTime,
        entrySignalIsoDate: entrySig.signalIsoDate,
        entrySignalBarIndex: entrySig.signalBarIndex,
        entryTime: bar.time,
        entryIsoDate: barIso,
        entryBarIndex: i,
        entryPrice,
        entryAllocation: params.allocation,
        initialQty: qty,
        remainingQty: qty,
        remainingPct: 100,
        initialStopPrice: initialStop,
        activeStopPrice: initialStop,
        stopPhase: "initial",
        overlappingCountAtEntry: overlapsNow,
        overlapsAnyOther: overlapsNow > 0,
        exitTime: null,
        exitIsoDate: null,
        exitBarIndex: null,
        grossRealizedDollars: 0,
        totalFeesDollars: entryFee,
        flagsSet: new Set([...entrySig.barFlags, ...barFlags]),
        legs: [
          {
            id: `${cohortId}-entry`,
            type: "entry",
            status: "executed",
            label: "ENTRY (100%)",
            triggerReason: "Monthly HA flipped Green + daily SMA 21/50/100 > SMA 200",
            signalTime: entrySig.signalTime,
            signalIsoDate: entrySig.signalIsoDate,
            targetTime: bar.time,
            targetIsoDate: barIso,
            execTime: bar.time,
            execIsoDate: barIso,
            price: entryPrice,
            qty,
            pctOfInitial: 100,
            feeDollars: entryFee,
            grossPnlDollars: null,
            netPnlDollars: null,
            returnPct: null,
            barFlags,
            note: `Filled at Open ${entryPrice.toFixed(2)}`,
          },
        ],
        pendingExit: null,
        pendingTimeStop: null,
      };
      nextCohortNumber++;
      totalFeesPaid += entryFee;
      bhProfitEntryCount++;
      bhProfitTotalQty += qty;
      bhProfitTotalInvested += params.allocation;
      bhProfitTotalFees += entryFee;

      allCohorts.push(cohort);
      events.push({
        cohortId,
        kind: "entry",
        time: bar.time,
        isoDate: barIso,
        barIndex: i,
        price: entryPrice,
        signalTime: entrySig.signalTime,
        signalIsoDate: entrySig.signalIsoDate,
        normValue: null,
        zScore: null,
        barFlags,
      });

      barHadExposure = true;
      if (bar.low > initialStop) {
        openCohorts.push(cohort);
      } else {
        closeCohortAt(
          cohort,
          "sl_initial",
          "closed_sl",
          i,
          bar.time,
          barIso,
          Math.min(bar.open, initialStop),
          barFlags,
          `Entry-bar Low <= Initial SL (-${params.slPct}%)`,
          null,
          null,
          "Closed immediately on entry bar"
        );
      }
    }

    // Optional window-end liquidation
    if (isClosingBar && openCohorts.length > 0) {
      for (let idx = openCohorts.length - 1; idx >= 0; idx--) {
        closeCohortAt(
          openCohorts[idx],
          "portfolio_exit",
          "closed_portfolio_exit",
          i,
          bar.time,
          barIso,
          bar.close,
          barFlags,
          "Portfolio interval end liquidation",
          bar.time,
          barIso,
          `Liquidated at Close ${bar.close.toFixed(2)}`
        );
        openCohorts.splice(idx, 1);
      }
    }

    // Track exposure, concurrency, equity & dailySeries
    if (inEvaluationWindow) {
      if (barHadExposure || openCohorts.length > 0) exposureDays++;
      if (openCohorts.length > maxConcurrentCohorts) {
        maxConcurrentCohorts = openCohorts.length;
      }
      const openCost = openCohorts.length * params.allocation;
      if (openCost > peakCapitalDeployed) peakCapitalDeployed = openCost;

      let unrealized = 0;
      for (const c of openCohorts) {
        unrealized += (bar.close - c.entryPrice) * c.remainingQty;
      }
      const realizedNet = realizedGrossTotal - totalFeesPaid;
      const netPnl = realizedNet + unrealized;
      if (netPnl > peakEquity) peakEquity = netPnl;
      const dd = peakEquity - netPnl;
      if (dd > maxDrawdownDollars) maxDrawdownDollars = dd;

      if (options?.includeDailySeries) {
        dailySeries.push({
          isoDate: barIso,
          time: bar.time,
          realizedNetPnl: realizedNet,
          unrealizedPnl: unrealized,
          netPnl,
          openCostBasis: openCost,
          openCohortCount: openCohorts.length,
          totalFeesPaid,
        });
      }
    }

    // 3. End-of-bar signal evaluation (strictly zero-lookahead closed months)
    const mIdx = newlyClosedMonthIndex[i];
    const s21 = sma21[i];
    const s50 = sma50[i];
    const s100 = sma100[i];
    const s200 = sma200[i];
    const maReady = s21 !== null && s50 !== null && s100 !== null && s200 !== null;
    const bullishStack = maReady && s21 > s200 && s50 > s200 && s100 > s200;
    const bearishStack = maReady && s21 < s200 && s50 < s200 && s100 < s200;

    if (!inEvaluationWindow) {
      if (mIdx !== null) {
        const mc = monthlyHa[mIdx].color;
        if (mc !== "neutral") {
          lastMonthFlippedGreen = mc === "green" && lastHaColor === "red";
          lastMonthFlippedRed = mc === "red" && lastHaColor === "green";
          lastHaColor = mc;
        }
      }
      continue;
    }

    if (mIdx !== null) {
      const mColor = monthlyHa[mIdx].color;
      if (mColor === "green") {
        if (lastHaColor === "red") {
          lastMonthFlippedGreen = true;
          lastMonthFlippedRed = false;
          awaitingExitMaStack = false;
          if (maReady && bullishStack) {
            if (!isClosingBar) {
              pendingEntry = { signalBarIndex: i, signalTime: bar.time, signalIsoDate: barIso, barFlags };
            }
            awaitingEntryMaStack = false;
          } else {
            awaitingEntryMaStack = true;
          }
        } else {
          lastMonthFlippedGreen = false;
          lastMonthFlippedRed = false;
          awaitingExitMaStack = false;
        }
        lastHaColor = "green";
      } else if (mColor === "red") {
        if (lastHaColor === "green") {
          lastMonthFlippedRed = true;
          lastMonthFlippedGreen = false;
          awaitingEntryMaStack = false;
          if (openCohorts.length > 0) {
            if (maReady && bearishStack) {
              for (const c of openCohorts) {
                c.pendingExit = { signalBarIndex: i, signalTime: bar.time, signalIsoDate: barIso, barFlags };
              }
              awaitingExitMaStack = false;
            } else {
              awaitingExitMaStack = true;
            }
          }
        } else {
          lastMonthFlippedGreen = false;
          lastMonthFlippedRed = false;
          awaitingEntryMaStack = false;
        }
        lastHaColor = "red";
      }
    }

    if (maReady && !isClosingBar) {
      if (awaitingEntryMaStack && bullishStack) {
        pendingEntry = { signalBarIndex: i, signalTime: bar.time, signalIsoDate: barIso, barFlags };
        awaitingEntryMaStack = false;
      }
      if (awaitingExitMaStack && openCohorts.length > 0 && bearishStack) {
        for (const c of openCohorts) {
          c.pendingExit = { signalBarIndex: i, signalTime: bar.time, signalIsoDate: barIso, barFlags };
        }
        awaitingExitMaStack = false;
      }
    }

    for (const c of openCohorts) {
      if (c.pendingExit === null && i - c.entryBarIndex >= params.timeStopBars) {
        c.pendingTimeStop = { signalBarIndex: i, signalTime: bar.time, signalIsoDate: barIso, barFlags };
      }
    }
  }

  // Handle liquidation override if set
  if (liquidateOnWindowEnd && hasLiquidationOverride && openCohorts.length > 0) {
    const liqPrice = options!.liquidationPriceOverride!;
    const endBar = closedCandles[loopEndIndex];
    const endIso = epochSecondsToIsoDate(endBar.time);
    for (let idx = openCohorts.length - 1; idx >= 0; idx--) {
      closeCohortAt(
        openCohorts[idx],
        "portfolio_exit",
        "closed_portfolio_exit",
        loopEndIndex,
        endBar.time,
        endIso,
        liqPrice,
        [],
        "Portfolio intraday liquidation override",
        endBar.time,
        endIso,
        `Liquidated at ${liqPrice.toFixed(2)}`
      );
      openCohorts.splice(idx, 1);
    }
  }

  const lastBar = closedCandles[loopEndIndex];
  const lastIso = epochSecondsToIsoDate(lastBar.time);
  const lastClose = lastBar.close;

  // Finalize cohorts
  let tpExitCount = 0;
  let timeStopCount = 0;
  let initialSlCount = 0;
  let profitableClosedCount = 0;
  let overlappingCohorts = 0;
  let grossProfitDollars = 0;
  let grossLossDollars = 0;
  let unrealizedPnlDollars = 0;
  const closedReturns: number[] = [];

  const cohorts: TradeCohort[] = allCohorts.map((c) => {
    const isOpen = c.status === "open";
    const unrealized = isOpen ? (lastClose - c.entryPrice) * c.remainingQty : 0;
    const totalPnl = c.grossRealizedDollars + unrealized - c.totalFeesDollars;
    const roiPct = c.entryAllocation > 0 ? (totalPnl / c.entryAllocation) * 100 : 0;
    if (c.overlapsAnyOther) overlappingCohorts++;
    if (isOpen) {
      unrealizedPnlDollars += unrealized;
    } else {
      if (c.status === "closed_tp") tpExitCount++;
      else if (c.status === "closed_time_stop") timeStopCount++;
      else if (c.status === "closed_sl") initialSlCount++;
      if (totalPnl > 0) profitableClosedCount++;
      if (totalPnl > 0) grossProfitDollars += totalPnl;
      else grossLossDollars += Math.abs(totalPnl);
      closedReturns.push(roiPct);
    }
    const flaggedReasons = [...c.flagsSet];
    return {
      id: c.id,
      cohortNumber: c.cohortNumber,
      status: c.status,
      entrySignalTime: c.entrySignalTime,
      entrySignalIsoDate: c.entrySignalIsoDate,
      entrySignalBarIndex: c.entrySignalBarIndex,
      entryTime: c.entryTime,
      entryIsoDate: c.entryIsoDate,
      entryBarIndex: c.entryBarIndex,
      entryPrice: c.entryPrice,
      entryAllocation: c.entryAllocation,
      initialQty: c.initialQty,
      remainingQty: c.remainingQty,
      remainingPct: c.remainingPct,
      initialStopPrice: c.initialStopPrice,
      activeStopPrice: c.activeStopPrice,
      stopPhase: c.stopPhase,
      overlappingCountAtEntry: c.overlappingCountAtEntry,
      overlapsAnyOther: c.overlapsAnyOther,
      exitTime: c.exitTime,
      exitIsoDate: c.exitIsoDate,
      exitBarIndex: c.exitBarIndex,
      realizedPnlDollars: c.grossRealizedDollars - c.totalFeesDollars,
      unrealizedPnlDollars: unrealized,
      totalPnlDollars: totalPnl,
      totalFeesDollars: c.totalFeesDollars,
      roiPct,
      hasFlaggedBar: flaggedReasons.length > 0,
      flaggedReasons,
      legs: c.legs,
    };
  });

  const closedCohorts = closedReturns.length;
  const avgCohortReturnPct =
    closedCohorts > 0
      ? closedReturns.reduce((a, b) => a + b, 0) / closedCohorts
      : 0;
  const totalNetPnlDollars = realizedGrossTotal + unrealizedPnlDollars - totalFeesPaid;

  const bhAvailable = bhStartIso !== null && bhStartPrice !== null && bhStartPrice > 0;
  const bhNet = bhAvailable
    ? ((lastClose - bhStartPrice!) / bhStartPrice!) * params.allocation
    : null;
  const benchmarkBuyHold: BuyHoldBenchmark = {
    available: bhAvailable,
    startIsoDate: bhStartIso,
    endIsoDate: bhAvailable ? lastIso : null,
    entryPrice: bhStartPrice,
    exitPrice: bhAvailable ? lastClose : null,
    capitalBasisDollars: params.allocation,
    netPnlDollars: bhNet,
    returnPct: bhNet !== null ? (bhNet / params.allocation) * 100 : null,
    maxDrawdownDollars: bhAvailable ? bhMaxDdDollars : null,
    maxDrawdownPct: bhAvailable ? bhMaxDdPct : null,
  };

  const bhProfitAvailable = bhProfitEntryCount > 0 && bhProfitTotalQty > 0;
  const bhProfitCurrentValue = bhProfitAvailable ? bhProfitTotalQty * lastClose : null;
  const bhProfitNet =
    bhProfitCurrentValue !== null
      ? bhProfitCurrentValue - bhProfitTotalInvested - bhProfitTotalFees
      : null;
  const benchmarkBuyHoldProfit: BuyHoldProfitBenchmark = {
    available: bhProfitAvailable,
    startIsoDate: bhStartIso,
    endIsoDate: bhProfitAvailable ? lastIso : null,
    entryCount: bhProfitEntryCount,
    totalQty: bhProfitTotalQty,
    avgEntryPrice: bhProfitAvailable ? bhProfitTotalInvested / bhProfitTotalQty : null,
    exitPrice: bhProfitAvailable ? lastClose : null,
    totalInvestedDollars: bhProfitTotalInvested,
    totalEntryFeesDollars: bhProfitTotalFees,
    currentValueDollars: bhProfitCurrentValue,
    netPnlDollars: bhProfitNet,
    returnPct:
      bhProfitNet !== null && bhProfitTotalInvested > 0
        ? (bhProfitNet / bhProfitTotalInvested) * 100
        : null,
  };

  const kpis: StrategyKpis = {
    totalCohorts: cohorts.length,
    openCohorts: openCohorts.length,
    closedCohorts,
    overlappingCohorts,
    tpExitCount,
    timeStopCount,
    initialSlCount,
    profitableClosedCount,
    winRatePct: closedCohorts > 0 ? (profitableClosedCount / closedCohorts) * 100 : 0,
    avgCohortReturnPct,
    medianCohortReturnPct: median(closedReturns),
    realizedPnlDollars: realizedGrossTotal - totalFeesPaid,
    unrealizedPnlDollars,
    totalNetPnlDollars,
    totalFeesDollars: totalFeesPaid,
    grossProfitDollars,
    grossLossDollars,
    profitFactor: grossLossDollars > 0 ? grossProfitDollars / grossLossDollars : null,
    maxConcurrentCohorts,
    peakCapitalDeployed,
    returnOnPeakCapitalPct:
      peakCapitalDeployed > 0 ? (totalNetPnlDollars / peakCapitalDeployed) * 100 : 0,
    exposureDays,
    evaluatedTradingDays,
    exposurePct: evaluatedTradingDays > 0 ? (exposureDays / evaluatedTradingDays) * 100 : 0,
    maxDrawdownDollars,
    maxDrawdownPctOfPeakCapital:
      peakCapitalDeployed > 0 ? (maxDrawdownDollars / peakCapitalDeployed) * 100 : 0,
    benchmarkBuyHold,
    benchmarkBuyHoldProfit,
  };

  const lastS21 = sma21[loopEndIndex];
  const lastS50 = sma50[loopEndIndex];
  const lastS100 = sma100[loopEndIndex];
  const lastS200 = sma200[loopEndIndex];
  let maAbove200Count = 0;
  if (lastS200 !== null) {
    if (lastS21 !== null && lastS21 > lastS200) maAbove200Count++;
    if (lastS50 !== null && lastS50 > lastS200) maAbove200Count++;
    if (lastS100 !== null && lastS100 > lastS200) maAbove200Count++;
  }

  const haMaContext: HaMaStatusContext = {
    monthlyHaColor: lastHaColor,
    flippedGreen: lastMonthFlippedGreen,
    flippedRed: lastMonthFlippedRed,
    maAbove200Count,
    sma21: lastS21,
    sma50: lastS50,
    sma100: lastS100,
    sma200: lastS200,
    awaitingMaStack: awaitingEntryMaStack,
    awaitingExitMaStack,
  };

  const hasExitPending = openCohorts.some((c) => c.pendingExit !== null || c.pendingTimeStop !== null);
  let statusCode: AssetStrategyStatus["code"] = "flat";
  let statusLabel = "Flat";
  if (pendingEntry !== null) {
    statusCode = "entry_signal";
    statusLabel = "Entry Pending";
  } else if (awaitingEntryMaStack) {
    statusCode = "awaiting_speed";
    statusLabel = `Wait MAs (${maAbove200Count}/3)`;
  } else if (openCohorts.length > 0) {
    statusCode = "open";
    statusLabel = hasExitPending ? "Exit Pending" : `Open (${openCohorts.length})`;
  } else if (lastHaColor === "red") {
    statusCode = "primed";
    statusLabel = "HA Red";
  }

  const status: AssetStrategyStatus = {
    strategyId: "ha_ma_1m",
    code: statusCode,
    label: statusLabel,
    lastClosedIsoDate: lastIso,
    latestNorm200: null,
    latestZScore: null,
    armed: lastHaColor === "red",
    awaitingSpeed: awaitingEntryMaStack,
    awaitingExitSpeed: awaitingExitMaStack,
    entryPendingNextOpen: pendingEntry !== null,
    exitPendingNextOpen: hasExitPending,
    openCohortCount: openCohorts.length,
    openUnrealizedPnlDollars: unrealizedPnlDollars,
    haMaContext,
  };

  return {
    strategyId: "ha_ma_1m",
    symbol,
    insufficientHistory: false,
    closedCandleCount: n,
    droppedUnclosedBars,
    dataCaveats: [...caveatsSet],
    flaggedCohortCount: cohorts.filter((c) => c.hasFlaggedBar).length,
    cohorts,
    events,
    normCrossovers: [],
    kpis,
    status,
    ...(options?.includeDailySeries ? { dailySeries } : {}),
    maStackOverlay,
  };
}

export const HA_MA_STACK_STRATEGY: StrategyDefinition<Norm200StrategyParams> = {
  id: "ha_ma_1m",
  name: "Monthly HA + MA Stack",
  shortName: "HA MA 1M",
  summary:
    "Enters long on the next daily open after a closed monthly Heikin Ashi green-after-red reversal once daily SMA 21, 50, and 100 are all above SMA 200; exits on the mirror red reversal with SMA 21/50/100 below SMA 200.",
  fixedRules: [
    "Monthly (1M) Heikin Ashi candles are resampled strictly from closed UTC daily bars (no lookahead into in-progress months).",
    "Entry trigger: closed monthly HA flips Green after one or more Red months (exact-float dojis are neutral).",
    "Entry confirmation: daily SMA 21, SMA 50, and SMA 100 are all strictly above SMA 200 (waits until aligned; canceled if monthly HA flips Red).",
    "Mirror exit: closed monthly HA flips Red after Green, followed by daily SMA 21, 50, and 100 all below SMA 200.",
    "Risk controls: Initial intrabar stop-loss (SL beats exit) and optional daily-bar time stop.",
  ],
  defaultParams: DEFAULT_NORM200_PARAMS,
  paramFields: HA_MA_PARAM_FIELDS,
  simulate: simulateHaMaStack,
};
