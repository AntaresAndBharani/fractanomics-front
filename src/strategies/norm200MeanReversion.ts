import type { Candle, CandleFlag } from "../types/market";
import {
  epochSecondsToIsoDate,
  isoDateToEpochSeconds,
} from "../utils/format";
import {
  calculateIndexNormalization,
  calculateLineSMA,
  calculateMaSpeed,
} from "../utils/indicators";
import { computeRollingLogStats } from "../utils/bands";
import {
  DEFAULT_NORM200_PARAMS,
  NORM200_PARAM_LIMITS,
  type AssetStrategyStatus,
  type BuyHoldBenchmark,
  type BuyHoldProfitBenchmark,
  type ExecutionLeg,
  type Norm200StrategyParams,
  type SimulateOptions,
  type StrategyChartEvent,
  type StrategyDailyPoint,
  type StrategyDefinition,
  type StrategyKpis,
  type StrategyNormCrossover,
  type StrategySimulationResult,
  type TradeCohort,
} from "./types";

const DAY_SECONDS = 86_400;
const MA_SPEED_AVG_PERIOD = 20;

interface PendingSignal {
  signalBarIndex: number;
  signalTime: number;
  signalIsoDate: string;
  crossIsoDate?: string;
  normValue: number;
  zScore: number;
  barFlags: CandleFlag[];
}

interface AwaitingSpeedSetup {
  crossBarIndex: number;
  crossTime: number;
  crossIsoDate: string;
  touchedUpper1s: boolean;
  crossBarFlags: CandleFlag[];
}

interface AwaitingExitSpeedSetup {
  crossBarIndex: number;
  crossTime: number;
  crossIsoDate: string;
  touchedLower1s: boolean;
  crossBarFlags: CandleFlag[];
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
  pendingExit: PendingSignal | null;
  pendingTimeStop: PendingSignal | null;
}

function floorUtcDay(epochSeconds: number): number {
  return Math.floor(epochSeconds / DAY_SECONDS) * DAY_SECONDS;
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

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function sanitizeNorm200Params(
  raw: Partial<Norm200StrategyParams> | undefined
): Norm200StrategyParams {
  const allocRaw = raw?.allocation ?? DEFAULT_NORM200_PARAMS.allocation;
  const feeRaw = raw?.feePct ?? DEFAULT_NORM200_PARAMS.feePct;
  const slRaw = raw?.slPct ?? DEFAULT_NORM200_PARAMS.slPct;
  const tstopRaw = raw?.timeStopBars ?? DEFAULT_NORM200_PARAMS.timeStopBars;
  const rearmRaw = raw?.reArmDepth ?? DEFAULT_NORM200_PARAMS.reArmDepth;
  const startRaw = raw?.startDate ?? DEFAULT_NORM200_PARAMS.startDate;

  let startDate: string | null = null;
  if (typeof startRaw === "string" && /^\d{4}-\d{2}-\d{2}$/.test(startRaw.trim())) {
    const parsedEpoch = isoDateToEpochSeconds(startRaw.trim());
    if (
      Number.isFinite(parsedEpoch) &&
      epochSecondsToIsoDate(parsedEpoch) === startRaw.trim()
    ) {
      startDate = startRaw.trim();
    }
  }

  return {
    allocation: Number(
      clamp(
        allocRaw,
        NORM200_PARAM_LIMITS.allocation.min,
        NORM200_PARAM_LIMITS.allocation.max
      ).toFixed(2)
    ),
    feePct: Number(
      clamp(
        feeRaw,
        NORM200_PARAM_LIMITS.feePct.min,
        NORM200_PARAM_LIMITS.feePct.max
      ).toFixed(4)
    ),
    slPct: Number(
      clamp(
        slRaw,
        NORM200_PARAM_LIMITS.slPct.min,
        NORM200_PARAM_LIMITS.slPct.max
      ).toFixed(2)
    ),
    timeStopBars: Math.round(
      clamp(
        tstopRaw,
        NORM200_PARAM_LIMITS.timeStopBars.min,
        NORM200_PARAM_LIMITS.timeStopBars.max
      )
    ),
    reArmDepth: Number(
      clamp(
        rearmRaw,
        NORM200_PARAM_LIMITS.reArmDepth.min,
        NORM200_PARAM_LIMITS.reArmDepth.max
      ).toFixed(2)
    ),
    startDate,
  };
}

function emptyBuyHoldProfitBenchmark(): BuyHoldProfitBenchmark {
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

function emptyKpis(): StrategyKpis {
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
    profitFactor: 0,
    maxConcurrentCohorts: 0,
    peakCapitalDeployed: 0,
    returnOnPeakCapitalPct: 0,
    exposureDays: 0,
    evaluatedTradingDays: 0,
    exposurePct: 0,
    maxDrawdownDollars: 0,
    maxDrawdownPctOfPeakCapital: 0,
    benchmarkBuyHold: {
      available: false,
      startIsoDate: null,
      endIsoDate: null,
      entryPrice: null,
      exitPrice: null,
      capitalBasisDollars: 0,
      netPnlDollars: null,
      returnPct: null,
      maxDrawdownDollars: null,
      maxDrawdownPct: null,
    },
    benchmarkBuyHoldProfit: emptyBuyHoldProfitBenchmark(),
  };
}

function computeMedian(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

function computeBuyHoldBenchmark(
  closedCandles: readonly Candle[],
  firstEntryBarIndex: number | null,
  entryPrice: number | null,
  capitalBasisDollars: number
): BuyHoldBenchmark {
  if (
    firstEntryBarIndex === null ||
    entryPrice === null ||
    entryPrice <= 0 ||
    capitalBasisDollars <= 0 ||
    firstEntryBarIndex >= closedCandles.length
  ) {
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

  const exitBar = closedCandles[closedCandles.length - 1];
  const exitPrice = exitBar.close;
  const startIsoDate = epochSecondsToIsoDate(closedCandles[firstEntryBarIndex].time);
  const endIsoDate = epochSecondsToIsoDate(exitBar.time);
  const netPnlDollars = capitalBasisDollars * (exitPrice / entryPrice - 1);
  const returnPct = (exitPrice / entryPrice - 1) * 100;

  let peakValue = capitalBasisDollars;
  let maxDdDollars = 0;
  let maxDdPct = 0;
  for (let i = firstEntryBarIndex; i < closedCandles.length; i++) {
    const val = capitalBasisDollars * (closedCandles[i].close / entryPrice);
    if (val > peakValue) {
      peakValue = val;
    }
    const ddDollars = val - peakValue;
    const ddPct = peakValue > 0 ? (ddDollars / peakValue) * 100 : 0;
    if (ddDollars < maxDdDollars) maxDdDollars = ddDollars;
    if (ddPct < maxDdPct) maxDdPct = ddPct;
  }

  return {
    available: true,
    startIsoDate,
    endIsoDate,
    entryPrice,
    exitPrice,
    capitalBasisDollars,
    netPnlDollars,
    returnPct,
    maxDrawdownDollars: maxDdDollars,
    maxDrawdownPct: maxDdPct,
  };
}

function computeBuyHoldProfitBenchmark(
  closedCandles: readonly Candle[],
  cohorts: readonly TradeCohort[],
  feeRate: number
): BuyHoldProfitBenchmark {
  if (cohorts.length === 0 || closedCandles.length === 0) {
    return emptyBuyHoldProfitBenchmark();
  }

  const exitBar = closedCandles[closedCandles.length - 1];
  const exitPrice = exitBar.close;
  if (!Number.isFinite(exitPrice) || exitPrice <= 0) {
    return emptyBuyHoldProfitBenchmark();
  }

  const safeFeeRate = Number.isFinite(feeRate) && feeRate > 0 ? feeRate : 0;
  let entryCount = 0;
  let startIsoDate: string | null = null;
  let totalInvestedDollars = 0;
  let totalEntryFeesDollars = 0;
  let totalQty = 0;

  for (const cohort of cohorts) {
    if (
      !Number.isFinite(cohort.entryAllocation) ||
      cohort.entryAllocation <= 0 ||
      !Number.isFinite(cohort.initialQty) ||
      cohort.initialQty <= 0
    ) {
      continue;
    }
    if (startIsoDate === null) {
      startIsoDate = cohort.entryIsoDate;
    }
    entryCount++;
    totalInvestedDollars += cohort.entryAllocation;
    totalEntryFeesDollars += cohort.entryAllocation * safeFeeRate;
    totalQty += cohort.initialQty;
  }

  if (
    entryCount === 0 ||
    startIsoDate === null ||
    totalInvestedDollars <= 0 ||
    totalQty <= 0
  ) {
    return emptyBuyHoldProfitBenchmark();
  }

  const avgEntryPrice = totalInvestedDollars / totalQty;
  const currentValueDollars = totalQty * exitPrice;
  const netPnlDollars = currentValueDollars - totalInvestedDollars - totalEntryFeesDollars;
  const returnPct = (netPnlDollars / totalInvestedDollars) * 100;

  return {
    available: true,
    startIsoDate,
    endIsoDate: epochSecondsToIsoDate(exitBar.time),
    entryCount,
    totalQty,
    avgEntryPrice,
    exitPrice,
    totalInvestedDollars,
    totalEntryFeesDollars,
    currentValueDollars,
    netPnlDollars,
    returnPct,
  };
}

function buildCohortView(
  c: InternalCohort,
  lastClosePrice: number
): TradeCohort {
  const realizedPnlDollars = c.grossRealizedDollars - c.totalFeesDollars;
  const unrealizedPnlDollars =
    c.remainingQty > 0 ? (lastClosePrice - c.entryPrice) * c.remainingQty : 0;
  const totalPnlDollars = realizedPnlDollars + unrealizedPnlDollars;
  const roiPct =
    c.entryAllocation > 0 ? (totalPnlDollars / c.entryAllocation) * 100 : 0;

  const legs: ExecutionLeg[] = c.legs.map((leg) => ({ ...leg }));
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
    realizedPnlDollars,
    unrealizedPnlDollars,
    totalPnlDollars,
    totalFeesDollars: c.totalFeesDollars,
    roiPct,
    hasFlaggedBar: flaggedReasons.length > 0,
    flaggedReasons,
    legs,
  };
}

export function simulateNorm200MeanReversion(
  candles: readonly Candle[],
  rawParams: Partial<Norm200StrategyParams> = DEFAULT_NORM200_PARAMS,
  options: SimulateOptions = {}
): StrategySimulationResult {
  const params = sanitizeNorm200Params(rawParams);
  const symbol = options.symbol ?? "ASSET";
  const nowEpochSeconds = options.nowEpochSeconds ?? Math.floor(Date.now() / 1000);
  const todayUtcMidnight = floorUtcDay(nowEpochSeconds);

  const closedCandles: Candle[] = [];
  for (const c of candles) {
    if (floorUtcDay(c.time) < todayUtcMidnight) {
      closedCandles.push(c);
    }
  }
  const droppedUnclosedBars = candles.length - closedCandles.length;

  const dataCaveatSet = new Set<CandleFlag>();
  for (const c of closedCandles) {
    for (const flag of sanitizeFlags(c.flags)) {
      dataCaveatSet.add(flag);
    }
  }

  // Reuse passed indicators only when they were built over the exact closed candle array;
  // otherwise compute Norm200 + rolling log-space σ bands + MA Speed(200) directly over closedCandles.
  const norm200Series =
    options.indicators && droppedUnclosedBars === 0
      ? options.indicators.norm200
      : calculateIndexNormalization(closedCandles, 200);
  const normBandStats200 =
    options.indicators && droppedUnclosedBars === 0
      ? options.indicators.normBandStats[200]
      : computeRollingLogStats(norm200Series, 200);
  const speed200Series =
    options.indicators && droppedUnclosedBars === 0
      ? options.indicators.maSpeed[200]
      : calculateMaSpeed(closedCandles, 200);
  const speed200ByTime =
    options.indicators && droppedUnclosedBars === 0
      ? options.indicators.maSpeedByTime[200]
      : new Map(speed200Series.map((p) => [p.time, p.value]));
  const speed200Avg20Series = calculateLineSMA(
    speed200Series,
    MA_SPEED_AVG_PERIOD
  );
  const speed200Avg20ByTime = new Map(
    speed200Avg20Series.map((p) => [p.time, p.value])
  );

  if (
    closedCandles.length < 200 ||
    normBandStats200.points.length < 2 ||
    speed200Avg20Series.length === 0
  ) {
    const lastBar = closedCandles[closedCandles.length - 1];
    const lastIso = lastBar ? epochSecondsToIsoDate(lastBar.time) : null;
    const lastNormPoint =
      lastBar && norm200Series.length > 0
        ? norm200Series[norm200Series.length - 1]
        : undefined;
    const latestNorm200 =
      lastBar && lastNormPoint && lastNormPoint.time === lastBar.time
        ? lastNormPoint.value
        : null;
    const latestZScore = lastBar
      ? normBandStats200.byTime.get(lastBar.time)?.zScore ?? null
      : null;

    return {
      strategyId: "norm200_1s",
      symbol,
      insufficientHistory: true,
      closedCandleCount: closedCandles.length,
      droppedUnclosedBars,
      dataCaveats: [...dataCaveatSet],
      flaggedCohortCount: 0,
      cohorts: [],
      events: [],
      normCrossovers: [],
      kpis: emptyKpis(),
      status: {
        strategyId: "norm200_1s",
        code: "insufficient",
        label: "NEEDS 200+ BARS",
        lastClosedIsoDate: lastIso,
        latestNorm200,
        latestZScore,
        armed: false,
        awaitingSpeed: false,
        awaitingExitSpeed: false,
        entryPendingNextOpen: false,
        exitPendingNextOpen: false,
        openCohortCount: 0,
        openUnrealizedPnlDollars: 0,
      },
    };
  }

  const parseStrictIsoEpoch = (raw: string | null | undefined): number | null => {
    if (typeof raw !== "string") return null;
    const trimmed = raw.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
    const epoch = isoDateToEpochSeconds(trimmed);
    if (!Number.isFinite(epoch) || epochSecondsToIsoDate(epoch) !== trimmed) {
      return null;
    }
    return epoch;
  };

  const startEpoch =
    params.startDate !== null ? isoDateToEpochSeconds(params.startDate) : -Infinity;
  const windowStartEpoch = parseStrictIsoEpoch(options.windowStartDate) ?? -Infinity;
  const effectiveStartEpoch = Math.max(startEpoch, windowStartEpoch);
  const windowEndIso =
    parseStrictIsoEpoch(options.windowEndDate) !== null
      ? options.windowEndDate!.trim()
      : null;
  const windowEndEpoch = parseStrictIsoEpoch(windowEndIso);
  const liquidateOnWindowEnd = Boolean(
    options.liquidateOnWindowEnd && windowEndEpoch !== null
  );
  const hasLiquidationOverride =
    typeof options.liquidationPriceOverride === "number" &&
    Number.isFinite(options.liquidationPriceOverride) &&
    options.liquidationPriceOverride > 0;

  let loopEndIndex = closedCandles.length - 1;
  if (windowEndEpoch !== null) {
    loopEndIndex = -1;
    for (let k = closedCandles.length - 1; k >= 0; k--) {
      const barTime = closedCandles[k].time;
      const matches =
        liquidateOnWindowEnd && hasLiquidationOverride
          ? barTime < windowEndEpoch
          : barTime <= windowEndEpoch;
      if (matches) {
        loopEndIndex = k;
        break;
      }
    }
  }

  if (loopEndIndex < 0) {
    return {
      strategyId: "norm200_1s",
      symbol,
      insufficientHistory: false,
      closedCandleCount: closedCandles.length,
      droppedUnclosedBars,
      dataCaveats: [...dataCaveatSet],
      flaggedCohortCount: 0,
      cohorts: [],
      events: [],
      normCrossovers: [],
      kpis: emptyKpis(),
      status: {
        strategyId: "norm200_1s",
        code: "flat",
        label: "FLAT",
        lastClosedIsoDate: windowEndIso,
        latestNorm200: null,
        latestZScore: null,
        armed: false,
        awaitingSpeed: false,
        awaitingExitSpeed: false,
        entryPendingNextOpen: false,
        exitPendingNextOpen: false,
        openCohortCount: 0,
        openUnrealizedPnlDollars: 0,
      },
      ...(options.includeDailySeries ? { dailySeries: [] } : {}),
    };
  }

  const feeRate = params.feePct / 100;
  const slMultiplier = 1 - params.slPct / 100;

  const allCohorts: InternalCohort[] = [];
  const openCohorts: InternalCohort[] = [];
  const events: StrategyChartEvent[] = [];
  const normCrossovers: StrategyNormCrossover[] = [];
  const dailySeries: StrategyDailyPoint[] | null = options.includeDailySeries
    ? []
    : null;

  let armed = true;
  let awaitingSpeed: AwaitingSpeedSetup | null = null;
  let awaitingExitSpeed: AwaitingExitSpeedSetup | null = null;
  let pendingEntry: PendingSignal | null = null;
  let nextCohortNum = 1;
  let maxConcurrentCohorts = 0;
  let exposureDays = 0;
  let evaluatedTradingDays = 0;
  let realizedGrossTotal = 0;
  let totalFeesPaid = 0;
  let peakEquity = 0;
  let maxDrawdownDollars = 0;

  const cancelUnfilledTranches = (
    cohort: InternalCohort,
    reason: string,
    canceledAtIso: string
  ): string => {
    const hadPendingExit = cohort.pendingExit !== null;
    cohort.pendingExit = null;
    cohort.pendingTimeStop = null;
    if (!hadPendingExit) return "";
    return `${reason} on ${canceledAtIso}; canceled pending exit`;
  };

  const liquidateRemainingCohorts = (
    fillPrice: number,
    execTime: number,
    execIsoDate: string,
    execBarIndex: number,
    barFlags: CandleFlag[],
    triggerReason: string,
    notePrefix: string
  ): number => {
    let liquidatedCount = 0;
    for (let idx = openCohorts.length - 1; idx >= 0; idx--) {
      const cohort = openCohorts[idx];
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

      const cancelNote = cancelUnfilledTranches(
        cohort,
        "Removed from portfolio",
        execIsoDate
      );

      cohort.legs.push({
        id: `${cohort.id}-portfolio_exit`,
        type: "portfolio_exit",
        status: "executed",
        label: `PORTFOLIO EXIT (${pctClosed}%)`,
        triggerReason,
        signalTime: execTime,
        signalIsoDate: execIsoDate,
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
        note: cancelNote ? `${notePrefix}; ${cancelNote}` : notePrefix,
      });

      events.push({
        cohortId: cohort.id,
        kind: "portfolio_exit",
        time: execTime,
        isoDate: execIsoDate,
        barIndex: execBarIndex,
        price: fillPrice,
        signalTime: execTime,
        signalIsoDate: execIsoDate,
        normValue: null,
        zScore: null,
        barFlags,
      });

      cohort.remainingQty = 0;
      cohort.remainingPct = 0;
      cohort.stopPhase = "closed";
      cohort.status = "closed_portfolio_exit";
      cohort.exitTime = execTime;
      cohort.exitIsoDate = execIsoDate;
      cohort.exitBarIndex = execBarIndex;
      openCohorts.splice(idx, 1);
      liquidatedCount++;
    }
    return liquidatedCount;
  };

  for (let i = 0; i <= loopEndIndex; i++) {
    const bar = closedCandles[i];
    const barIso = epochSecondsToIsoDate(bar.time);
    const barFlags = sanitizeFlags(bar.flags);
    const inEvaluationWindow = bar.time >= effectiveStartEpoch;
    const isClosingBar =
      liquidateOnWindowEnd && !hasLiquidationOverride && i === loopEndIndex;
    if (inEvaluationWindow) {
      evaluatedTradingDays++;
    }
    let barHadExposure = openCohorts.length > 0;

    // 1. Existing open cohorts: check intrabar Initial Stop-Loss FIRST (SL beats Exit)
    for (let idx = openCohorts.length - 1; idx >= 0; idx--) {
      const cohort = openCohorts[idx];
      if (bar.low <= cohort.activeStopPrice) {
        const fillPrice = Math.min(bar.open, cohort.activeStopPrice);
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

        const cancelNote = cancelUnfilledTranches(
          cohort,
          "Initial SL hit",
          barIso
        );
        const gapNote =
          bar.open < cohort.activeStopPrice
            ? `Gap fill at Open ${fillPrice.toFixed(2)} (stop ${cohort.activeStopPrice.toFixed(2)})`
            : `Triggered at stop ${fillPrice.toFixed(2)}`;

        cohort.legs.push({
          id: `${cohort.id}-sl_initial`,
          type: "sl_initial",
          status: "executed",
          label: `SL EXIT (${pctClosed}%)`,
          triggerReason: `Low <= Initial SL (-${params.slPct}%)`,
          signalTime: null,
          signalIsoDate: null,
          targetTime: bar.time,
          targetIsoDate: barIso,
          execTime: bar.time,
          execIsoDate: barIso,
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
          note: cancelNote ? `${gapNote}; ${cancelNote}` : gapNote,
        });

        events.push({
          cohortId: cohort.id,
          kind: "sl_initial",
          time: bar.time,
          isoDate: barIso,
          barIndex: i,
          price: fillPrice,
          signalTime: null,
          signalIsoDate: null,
          normValue: null,
          zScore: null,
          barFlags,
        });

        cohort.remainingQty = 0;
        cohort.remainingPct = 0;
        cohort.stopPhase = "closed";
        cohort.status = "closed_sl";
        cohort.exitTime = bar.time;
        cohort.exitIsoDate = barIso;
        cohort.exitBarIndex = i;
        openCohorts.splice(idx, 1);
      }
    }

    // 2a. Pending Time Stops from bar i - 1 (filled at bar.open)
    for (let idx = openCohorts.length - 1; idx >= 0; idx--) {
      const cohort = openCohorts[idx];
      if (cohort.status !== "open" || !cohort.pendingTimeStop) continue;
      const sig = cohort.pendingTimeStop;
      const fillPrice = bar.open;
      const sellQty = cohort.remainingQty;
      const grossProceeds = sellQty * fillPrice;
      const exitFee = grossProceeds * feeRate;
      const grossPnl = (fillPrice - cohort.entryPrice) * sellQty;

      for (const f of barFlags) cohort.flagsSet.add(f);
      for (const f of sig.barFlags) cohort.flagsSet.add(f);
      cohort.grossRealizedDollars += grossPnl;
      cohort.totalFeesDollars += exitFee;
      realizedGrossTotal += grossPnl;
      totalFeesPaid += exitFee;

      const cancelNote = cancelUnfilledTranches(
        cohort,
        `Time stop (${params.timeStopBars} bars without exit)`,
        barIso
      );

      cohort.legs.push({
        id: `${cohort.id}-time_stop`,
        type: "time_stop",
        status: "executed",
        label: "TIME STOP (100%)",
        triggerReason: `${params.timeStopBars} Trading Bars without Exit`,
        signalTime: sig.signalTime,
        signalIsoDate: sig.signalIsoDate,
        targetTime: bar.time,
        targetIsoDate: barIso,
        execTime: bar.time,
        execIsoDate: barIso,
        price: fillPrice,
        qty: sellQty,
        pctOfInitial: 100,
        feeDollars: exitFee,
        grossPnlDollars: grossPnl,
        netPnlDollars: grossPnl - exitFee,
        returnPct:
          cohort.entryPrice > 0
            ? ((fillPrice - cohort.entryPrice) / cohort.entryPrice) * 100
            : 0,
        barFlags,
        note: cancelNote ? `Filled at Open[i+1]; ${cancelNote}` : "Filled at Open[i+1]",
      });

      events.push({
        cohortId: cohort.id,
        kind: "time_stop",
        time: bar.time,
        isoDate: barIso,
        barIndex: i,
        price: fillPrice,
        signalTime: sig.signalTime,
        signalIsoDate: sig.signalIsoDate,
        normValue: sig.normValue,
        zScore: sig.zScore,
        barFlags,
      });

      cohort.pendingTimeStop = null;
      cohort.remainingQty = 0;
      cohort.remainingPct = 0;
      cohort.stopPhase = "closed";
      cohort.status = "closed_time_stop";
      cohort.exitTime = bar.time;
      cohort.exitIsoDate = barIso;
      cohort.exitBarIndex = i;
      openCohorts.splice(idx, 1);
    }

    // 2b. Pending Mirror Exit (+1σ cross-down + Speed200 < Avg20) from bar i - 1 (sell 100% at bar.open)
    for (let idx = openCohorts.length - 1; idx >= 0; idx--) {
      const cohort = openCohorts[idx];
      if (cohort.status !== "open" || !cohort.pendingExit) continue;
      const sig = cohort.pendingExit;
      const fillPrice = bar.open;
      const sellQty = cohort.remainingQty;
      const pctClosed = cohort.remainingPct;
      const grossProceeds = sellQty * fillPrice;
      const exitFee = grossProceeds * feeRate;
      const grossPnl = (fillPrice - cohort.entryPrice) * sellQty;

      for (const f of barFlags) cohort.flagsSet.add(f);
      for (const f of sig.barFlags) cohort.flagsSet.add(f);
      cohort.grossRealizedDollars += grossPnl;
      cohort.totalFeesDollars += exitFee;
      realizedGrossTotal += grossPnl;
      totalFeesPaid += exitFee;

      cohort.legs.push({
        id: `${cohort.id}-tp`,
        type: "tp",
        status: "executed",
        label: "TP EXIT (100%)",
        triggerReason:
          sig.crossIsoDate && sig.crossIsoDate !== sig.signalIsoDate
            ? `+1σ Cross (${sig.crossIsoDate}) -> Speed200 < Avg20 (z=${sig.zScore.toFixed(2)}σ on ${sig.signalIsoDate})`
            : `+1σ Cross Down + Speed200 < Avg20 (z=${sig.zScore.toFixed(2)}σ on ${sig.signalIsoDate})`,
        signalTime: sig.signalTime,
        signalIsoDate: sig.signalIsoDate,
        targetTime: bar.time,
        targetIsoDate: barIso,
        execTime: bar.time,
        execIsoDate: barIso,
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
        note: "Filled at Open[i+1]; 100% mirror exit",
      });

      events.push({
        cohortId: cohort.id,
        kind: "tp",
        time: bar.time,
        isoDate: barIso,
        barIndex: i,
        price: fillPrice,
        signalTime: sig.signalTime,
        signalIsoDate: sig.signalIsoDate,
        normValue: sig.normValue,
        zScore: sig.zScore,
        barFlags,
      });

      cohort.pendingExit = null;
      cohort.remainingQty = 0;
      cohort.remainingPct = 0;
      cohort.stopPhase = "closed";
      cohort.status = "closed_tp";
      cohort.exitTime = bar.time;
      cohort.exitIsoDate = barIso;
      cohort.exitBarIndex = i;
      openCohorts.splice(idx, 1);
    }

    // 2c. Pending Entry from bar i - 1 (filled at bar.open)
    // A stale exit-speed wait must not carry over to a new cohort when every prior cohort
    // already closed on this bar (e.g., SL/exit/time-stop on the same bar as the entry fill).
    if (openCohorts.length === 0) {
      awaitingExitSpeed = null;
    }
    const entrySig = pendingEntry;
    pendingEntry = null;
    if (entrySig && bar.open > 0 && !isClosingBar) {
      const sig = entrySig;
      const entryPrice = bar.open;
      const initialQty = params.allocation / entryPrice;
      const entryFee = params.allocation * feeRate;
      const initialStopPrice = entryPrice * slMultiplier;
      const overlappingCountAtEntry = openCohorts.length + 1;
      const overlapsExisting = openCohorts.length > 0;
      barHadExposure = true;
      if (inEvaluationWindow && overlappingCountAtEntry > maxConcurrentCohorts) {
        maxConcurrentCohorts = overlappingCountAtEntry;
      }
      if (overlapsExisting) {
        for (const existing of openCohorts) {
          existing.overlapsAnyOther = true;
        }
      }

      const id = `T${nextCohortNum}`;
      const flagsSet = new Set<CandleFlag>([...sig.barFlags, ...barFlags]);
      const cohort: InternalCohort = {
        id,
        cohortNumber: nextCohortNum++,
        status: "open",
        entrySignalTime: sig.signalTime,
        entrySignalIsoDate: sig.signalIsoDate,
        entrySignalBarIndex: sig.signalBarIndex,
        entryTime: bar.time,
        entryIsoDate: barIso,
        entryBarIndex: i,
        entryPrice,
        entryAllocation: params.allocation,
        initialQty,
        remainingQty: initialQty,
        remainingPct: 100,
        initialStopPrice,
        activeStopPrice: initialStopPrice,
        stopPhase: "initial",
        overlappingCountAtEntry,
        overlapsAnyOther: overlapsExisting,
        exitTime: null,
        exitIsoDate: null,
        exitBarIndex: null,
        grossRealizedDollars: 0,
        totalFeesDollars: entryFee,
        flagsSet,
        legs: [
          {
            id: `${id}-entry`,
            type: "entry",
            status: "executed",
            label: "ENTRY (100%)",
            triggerReason:
              sig.crossIsoDate && sig.crossIsoDate !== sig.signalIsoDate
                ? `-1σ Cross (${sig.crossIsoDate}) -> Speed200 > Avg20 (z=${sig.zScore.toFixed(2)}σ on ${sig.signalIsoDate})`
                : `-1σ Cross Up + Speed200 > Avg20 (z=${sig.zScore.toFixed(2)}σ on ${sig.signalIsoDate})`,
            signalTime: sig.signalTime,
            signalIsoDate: sig.signalIsoDate,
            targetTime: bar.time,
            targetIsoDate: barIso,
            execTime: bar.time,
            execIsoDate: barIso,
            price: entryPrice,
            qty: initialQty,
            pctOfInitial: 100,
            feeDollars: entryFee,
            grossPnlDollars: null,
            netPnlDollars: null,
            returnPct: null,
            barFlags,
            note: `Filled at Open[i+1]; Initial SL ${initialStopPrice.toFixed(2)} (-${params.slPct}%)`,
          },
        ],
        pendingExit: null,
        pendingTimeStop: null,
      };
      totalFeesPaid += entryFee;

      events.push({
        cohortId: id,
        kind: "entry",
        time: bar.time,
        isoDate: barIso,
        barIndex: i,
        price: entryPrice,
        signalTime: sig.signalTime,
        signalIsoDate: sig.signalIsoDate,
        normValue: sig.normValue,
        zScore: sig.zScore,
        barFlags,
      });

      allCohorts.push(cohort);

      // Immediate intrabar stop check on entry bar (e.g., catastrophic flash crash on entry day)
      if (bar.low <= initialStopPrice) {
        const fillPrice = initialStopPrice;
        const grossProceeds = initialQty * fillPrice;
        const exitFee = grossProceeds * feeRate;
        const grossPnl = (fillPrice - entryPrice) * initialQty;
        cohort.grossRealizedDollars += grossPnl;
        cohort.totalFeesDollars += exitFee;
        realizedGrossTotal += grossPnl;
        totalFeesPaid += exitFee;

        const cancelNote = cancelUnfilledTranches(cohort, "Entry-bar initial SL hit", barIso);
        cohort.legs.push({
          id: `${id}-sl_initial`,
          type: "sl_initial",
          status: "executed",
          label: "SL EXIT (100%)",
          triggerReason: `Entry-bar Low <= Initial SL (-${params.slPct}%)`,
          signalTime: null,
          signalIsoDate: null,
          targetTime: bar.time,
          targetIsoDate: barIso,
          execTime: bar.time,
          execIsoDate: barIso,
          price: fillPrice,
          qty: initialQty,
          pctOfInitial: 100,
          feeDollars: exitFee,
          grossPnlDollars: grossPnl,
          netPnlDollars: grossPnl - exitFee,
          returnPct: ((fillPrice - entryPrice) / entryPrice) * 100,
          barFlags,
          note: cancelNote,
        });
        events.push({
          cohortId: id,
          kind: "sl_initial",
          time: bar.time,
          isoDate: barIso,
          barIndex: i,
          price: fillPrice,
          signalTime: null,
          signalIsoDate: null,
          normValue: null,
          zScore: null,
          barFlags,
        });
        cohort.remainingQty = 0;
        cohort.remainingPct = 0;
        cohort.stopPhase = "closed";
        cohort.status = "closed_sl";
        cohort.exitTime = bar.time;
        cohort.exitIsoDate = barIso;
        cohort.exitBarIndex = i;
      } else {
        openCohorts.push(cohort);
      }
    }

    // 3. End-of-bar signal evaluation (scheduled for next bar's Open, or flagged as Pending Next Open on last closed bar)
    if (inEvaluationWindow && i > 0 && !isClosingBar) {
      const prevBar = closedCandles[i - 1];
      const prevStat = normBandStats200.byTime.get(prevBar.time);
      const currStat = normBandStats200.byTime.get(bar.time);
      const currSpeed200 = speed200ByTime.get(bar.time);
      const currSpeedAvg20 = speed200Avg20ByTime.get(bar.time);
      const hasFiniteSpeed =
        currSpeed200 !== undefined &&
        currSpeedAvg20 !== undefined &&
        Number.isFinite(currSpeed200) &&
        Number.isFinite(currSpeedAvg20);
      const isSpeedOverAvg20 = hasFiniteSpeed && currSpeed200 > currSpeedAvg20;
      const isSpeedUnderAvg20 = hasFiniteSpeed && currSpeed200 < currSpeedAvg20;

      if (openCohorts.length === 0) {
        awaitingExitSpeed = null;
      }

      if (currStat) {
        if (!armed && currStat.zScore < -params.reArmDepth) {
          armed = true;
        }

        if (awaitingSpeed !== null) {
          if (!armed) {
            awaitingSpeed = null;
          } else if (currStat.zScore < -1) {
            // Invalidated by closing back below -1σ before Speed200 > Avg20; keep armed = true.
            awaitingSpeed = null;
          } else if (awaitingSpeed.touchedUpper1s && currStat.zScore < 1) {
            // Invalidated by crossing +1σ before Speed200 > Avg20 and then dropping under +1σ; keep armed = true.
            awaitingSpeed = null;
          } else {
            if (currStat.zScore >= 1) {
              awaitingSpeed.touchedUpper1s = true;
            }
            if (isSpeedOverAvg20) {
              const mergedFlags = Array.from(
                new Set<CandleFlag>([...awaitingSpeed.crossBarFlags, ...barFlags])
              );
              pendingEntry = {
                signalBarIndex: i,
                signalTime: bar.time,
                signalIsoDate: barIso,
                crossIsoDate: awaitingSpeed.crossIsoDate,
                normValue: currStat.value,
                zScore: currStat.zScore,
                barFlags: mergedFlags,
              };
              awaitingSpeed = null;
              armed = false;
            }
          }
        }

        if (awaitingExitSpeed !== null) {
          if (openCohorts.length === 0) {
            awaitingExitSpeed = null;
          } else if (currStat.zScore > 1) {
            // Invalidated by closing back above +1σ before Speed200 < Avg20.
            awaitingExitSpeed = null;
          } else if (awaitingExitSpeed.touchedLower1s && currStat.zScore > -1) {
            // Invalidated by touching <= -1σ before Speed200 < Avg20 and then bouncing above -1σ.
            awaitingExitSpeed = null;
          } else {
            if (currStat.zScore <= -1) {
              awaitingExitSpeed.touchedLower1s = true;
            }
            if (isSpeedUnderAvg20) {
              const mergedFlags = Array.from(
                new Set<CandleFlag>([...awaitingExitSpeed.crossBarFlags, ...barFlags])
              );
              for (const cohort of openCohorts) {
                if (cohort.status === "open") {
                  cohort.pendingExit = {
                    signalBarIndex: i,
                    signalTime: bar.time,
                    signalIsoDate: barIso,
                    crossIsoDate: awaitingExitSpeed.crossIsoDate,
                    normValue: currStat.value,
                    zScore: currStat.zScore,
                    barFlags: mergedFlags,
                  };
                }
              }
              awaitingExitSpeed = null;
            }
          }
        }

        if (prevStat) {
          if (prevStat.zScore < -1 && currStat.zScore >= -1) {
            let triggeredEntry = false;
            if (armed) {
              if (isSpeedOverAvg20) {
                pendingEntry = {
                  signalBarIndex: i,
                  signalTime: bar.time,
                  signalIsoDate: barIso,
                  crossIsoDate: barIso,
                  normValue: currStat.value,
                  zScore: currStat.zScore,
                  barFlags,
                };
                awaitingSpeed = null;
                armed = false;
                triggeredEntry = true;
              } else {
                awaitingSpeed = {
                  crossBarIndex: i,
                  crossTime: bar.time,
                  crossIsoDate: barIso,
                  touchedUpper1s: currStat.zScore >= 1,
                  crossBarFlags: [...barFlags],
                };
              }
            }
            normCrossovers.push({
              kind: "cross_up_lower_1s",
              time: bar.time,
              isoDate: barIso,
              value: currStat.value,
              zScore: currStat.zScore,
              triggeredEntry,
              triggeredExit: false,
            });
          }

          if (prevStat.zScore > 1 && currStat.zScore <= 1) {
            let triggeredExit = false;
            if (openCohorts.length > 0) {
              if (isSpeedUnderAvg20) {
                for (const cohort of openCohorts) {
                  if (cohort.status === "open") {
                    cohort.pendingExit = {
                      signalBarIndex: i,
                      signalTime: bar.time,
                      signalIsoDate: barIso,
                      crossIsoDate: barIso,
                      normValue: currStat.value,
                      zScore: currStat.zScore,
                      barFlags,
                    };
                    triggeredExit = true;
                  }
                }
                awaitingExitSpeed = null;
              } else {
                awaitingExitSpeed = {
                  crossBarIndex: i,
                  crossTime: bar.time,
                  crossIsoDate: barIso,
                  touchedLower1s: currStat.zScore <= -1,
                  crossBarFlags: [...barFlags],
                };
              }
            }
            normCrossovers.push({
              kind: "cross_down_upper_1s",
              time: bar.time,
              isoDate: barIso,
              value: currStat.value,
              zScore: currStat.zScore,
              triggeredEntry: false,
              triggeredExit,
            });
          }
        }
      }

      // Check time-stop on any open cohort not already triggering mirror exit
      for (const cohort of openCohorts) {
        if (
          cohort.status === "open" &&
          !cohort.pendingExit &&
          i - cohort.entryBarIndex >= params.timeStopBars
        ) {
          cohort.pendingTimeStop = {
            signalBarIndex: i,
            signalTime: bar.time,
            signalIsoDate: barIso,
            normValue: currStat?.value ?? 0,
            zScore: currStat?.zScore ?? 0,
            barFlags,
          };
        }
      }
    }

    if (isClosingBar) {
      pendingEntry = null;
      awaitingSpeed = null;
      awaitingExitSpeed = null;
      for (const cohort of openCohorts) {
        cohort.pendingExit = null;
        cohort.pendingTimeStop = null;
      }
      if (openCohorts.length > 0 && bar.close > 0) {
        liquidateRemainingCohorts(
          bar.close,
          bar.time,
          barIso,
          i,
          barFlags,
          `Removed from Portfolio (${barIso})`,
          `Liquidated at Close (${barIso}) upon portfolio removal`
        );
      }
    }

    // 4. Mark-to-market daily exposure & drawdown tracking
    if (inEvaluationWindow) {
      if (barHadExposure || openCohorts.length > 0) {
        exposureDays++;
      }
      if (openCohorts.length > maxConcurrentCohorts) {
        maxConcurrentCohorts = openCohorts.length;
      }
      let openUnrealized = 0;
      let openCostBasis = 0;
      for (const cohort of openCohorts) {
        openUnrealized += (bar.close - cohort.entryPrice) * cohort.remainingQty;
        openCostBasis += cohort.remainingQty * cohort.entryPrice;
      }
      const mtmEquity = realizedGrossTotal - totalFeesPaid + openUnrealized;
      if (mtmEquity > peakEquity) {
        peakEquity = mtmEquity;
      }
      const dd = mtmEquity - peakEquity;
      if (dd < maxDrawdownDollars) {
        maxDrawdownDollars = dd;
      }
      if (dailySeries !== null) {
        dailySeries.push({
          isoDate: barIso,
          time: bar.time,
          realizedNetPnl: realizedGrossTotal - totalFeesPaid,
          unrealizedPnl: openUnrealized,
          netPnl: mtmEquity,
          openCostBasis,
          openCohortCount: openCohorts.length,
          totalFeesPaid,
        });
      }
    }
  }

  if (liquidateOnWindowEnd && windowEndEpoch !== null && windowEndIso !== null) {
    pendingEntry = null;
    awaitingSpeed = null;
    awaitingExitSpeed = null;
    for (const cohort of openCohorts) {
      cohort.pendingExit = null;
      cohort.pendingTimeStop = null;
    }
    if (hasLiquidationOverride && openCohorts.length > 0) {
      const overridePrice = options.liquidationPriceOverride!;
      liquidateRemainingCohorts(
        overridePrice,
        windowEndEpoch,
        windowEndIso,
        loopEndIndex,
        [],
        `Removed from Portfolio (${windowEndIso})`,
        `Liquidated at live quote (${overridePrice.toFixed(2)}) upon portfolio removal on ${windowEndIso}`
      );
      const mtmEquity = realizedGrossTotal - totalFeesPaid;
      if (mtmEquity > peakEquity) {
        peakEquity = mtmEquity;
      }
      const dd = mtmEquity - peakEquity;
      if (dd < maxDrawdownDollars) {
        maxDrawdownDollars = dd;
      }
      if (dailySeries !== null) {
        const point: StrategyDailyPoint = {
          isoDate: windowEndIso,
          time: windowEndEpoch,
          realizedNetPnl: realizedGrossTotal - totalFeesPaid,
          unrealizedPnl: 0,
          netPnl: realizedGrossTotal - totalFeesPaid,
          openCostBasis: 0,
          openCohortCount: 0,
          totalFeesPaid,
        };
        const lastPt = dailySeries[dailySeries.length - 1];
        if (lastPt && lastPt.isoDate === windowEndIso) {
          dailySeries[dailySeries.length - 1] = point;
        } else {
          dailySeries.push(point);
        }
      }
    }
  }

  const lastBar = closedCandles[loopEndIndex];
  const lastIsoDate = epochSecondsToIsoDate(lastBar.time);
  const lastStat = normBandStats200.byTime.get(lastBar.time);

  const cohorts = allCohorts.map((c) => buildCohortView(c, lastBar.close));
  const flaggedCohortCount = cohorts.filter((c) => c.hasFlaggedBar).length;

  // Aggregate KPIs
  const closedList = cohorts.filter((c) => c.status !== "open");
  const openList = cohorts.filter((c) => c.status === "open");

  let tpExitCount = 0;
  let timeStopCount = 0;
  let initialSlCount = 0;
  let profitableClosedCount = 0;
  let grossProfitDollars = 0;
  let grossLossDollars = 0;

  for (const c of closedList) {
    if (c.status === "closed_tp") tpExitCount++;
    else if (c.status === "closed_time_stop") timeStopCount++;
    else if (c.status === "closed_sl") initialSlCount++;

    if (c.totalPnlDollars > 0) {
      profitableClosedCount++;
      grossProfitDollars += c.totalPnlDollars;
    } else if (c.totalPnlDollars < 0) {
      grossLossDollars += Math.abs(c.totalPnlDollars);
    }
  }

  const returnList = (closedList.length > 0 ? closedList : cohorts).map((c) => c.roiPct);
  const avgCohortReturnPct =
    returnList.length > 0
      ? returnList.reduce((sum, v) => sum + v, 0) / returnList.length
      : 0;
  const medianCohortReturnPct = computeMedian(returnList);

  const realizedPnlDollars = cohorts.reduce((sum, c) => sum + c.realizedPnlDollars, 0);
  const unrealizedPnlDollars = cohorts.reduce((sum, c) => sum + c.unrealizedPnlDollars, 0);
  const totalNetPnlDollars = realizedPnlDollars + unrealizedPnlDollars;
  const peakCapitalDeployed = maxConcurrentCohorts * params.allocation;
  const returnOnPeakCapitalPct =
    peakCapitalDeployed > 0 ? (totalNetPnlDollars / peakCapitalDeployed) * 100 : 0;
  const exposurePct =
    evaluatedTradingDays > 0 ? (exposureDays / evaluatedTradingDays) * 100 : 0;
  const maxDrawdownPctOfPeakCapital =
    peakCapitalDeployed > 0 ? (maxDrawdownDollars / peakCapitalDeployed) * 100 : 0;
  const profitFactor =
    closedList.length === 0
      ? 0
      : grossLossDollars === 0
        ? grossProfitDollars > 0
          ? null
          : 0
        : grossProfitDollars / grossLossDollars;

  const firstCohort = cohorts[0] ?? null;
  const effectiveCandlesForBenchmark =
    windowEndEpoch !== null ? closedCandles.slice(0, loopEndIndex + 1) : closedCandles;
  const benchmarkBuyHold = computeBuyHoldBenchmark(
    effectiveCandlesForBenchmark,
    firstCohort ? firstCohort.entryBarIndex : null,
    firstCohort ? firstCohort.entryPrice : null,
    peakCapitalDeployed
  );
  const benchmarkBuyHoldProfit = computeBuyHoldProfitBenchmark(
    effectiveCandlesForBenchmark,
    cohorts,
    feeRate
  );

  // Live Status on last closed daily bar
  const entryPendingNextOpen = pendingEntry !== null;
  const exitPendingNextOpen = openCohorts.some((c) => c.pendingExit !== null);
  const awaitingSpeedConfirmation = awaitingSpeed !== null;
  const awaitingExitSpeedConfirmation = awaitingExitSpeed !== null && openList.length > 0;
  const latestZScore = lastStat?.zScore ?? null;
  const latestNorm200 = lastStat?.value ?? null;

  let statusCode: AssetStrategyStatus["code"] = "flat";
  let statusLabel = "FLAT";
  if (entryPendingNextOpen) {
    statusCode = "entry_signal";
    statusLabel = "ENTRY NEXT OPEN";
  } else if (openList.length > 0) {
    statusCode = "open";
    if (exitPendingNextOpen) {
      statusLabel = `OPEN ×${openList.length} • EXIT NEXT OPEN`;
    } else if (awaitingExitSpeedConfirmation) {
      statusLabel = `OPEN ×${openList.length} • WAIT EXIT SPD`;
    } else if (awaitingSpeedConfirmation) {
      statusLabel = `OPEN ×${openList.length} • WAIT SPEED`;
    } else {
      statusLabel = `OPEN ×${openList.length}`;
    }
  } else if (awaitingSpeedConfirmation) {
    statusCode = "awaiting_speed";
    statusLabel = "WAIT SPEED200";
  } else if (!liquidateOnWindowEnd && latestZScore !== null && latestZScore < -1 && armed) {
    statusCode = "primed";
    statusLabel = "PRIMED (< -1σ)";
  } else if (!liquidateOnWindowEnd && !armed) {
    statusCode = "rearm_pending";
    statusLabel = `RE-ARM (< -${params.reArmDepth}σ)`;
  }

  return {
    strategyId: "norm200_1s",
    symbol,
    insufficientHistory: false,
    closedCandleCount: closedCandles.length,
    droppedUnclosedBars,
    dataCaveats: [...dataCaveatSet],
    flaggedCohortCount,
    cohorts,
    events,
    normCrossovers,
    kpis: {
      totalCohorts: cohorts.length,
      openCohorts: openList.length,
      closedCohorts: closedList.length,
      overlappingCohorts: cohorts.filter((c) => c.overlapsAnyOther).length,
      tpExitCount,
      timeStopCount,
      initialSlCount,
      profitableClosedCount,
      winRatePct:
        closedList.length > 0 ? (profitableClosedCount / closedList.length) * 100 : 0,
      avgCohortReturnPct,
      medianCohortReturnPct,
      realizedPnlDollars,
      unrealizedPnlDollars,
      totalNetPnlDollars,
      totalFeesDollars: totalFeesPaid,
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
      benchmarkBuyHold,
      benchmarkBuyHoldProfit,
    },
    status: {
      strategyId: "norm200_1s",
      code: statusCode,
      label: statusLabel,
      lastClosedIsoDate: lastIsoDate,
      latestNorm200,
      latestZScore,
      armed,
      awaitingSpeed: awaitingSpeedConfirmation,
      awaitingExitSpeed: awaitingExitSpeedConfirmation,
      entryPendingNextOpen,
      exitPendingNextOpen,
      openCohortCount: openList.length,
      openUnrealizedPnlDollars: unrealizedPnlDollars,
    },
    ...(dailySeries !== null ? { dailySeries } : {}),
  };
}

export const NORM200_MEAN_REVERSION_STRATEGY: StrategyDefinition<Norm200StrategyParams> = {
  id: "norm200_1s",
  name: "Norm200 ±1σ Mean Reversion",
  shortName: "Norm200 1σ",
  summary:
    "Long-only 1D mean reversion entering 100% on an armed -1σ cross-up confirmed by MA Speed(200) > 20-bar MA, and exiting 100% on the exact mirror: +1σ cross-down confirmed by MA Speed(200) < 20-bar MA.",
  fixedRules: [
    "1D Closed Bars",
    "Next Open Fill",
    "Entry: -1σ↑ & Speed200 > Avg20",
    "Exit: 100% (+1σ↓ & Speed200 < Avg20)",
    "Overlap: ON",
  ],
  defaultParams: DEFAULT_NORM200_PARAMS,
  paramFields: [
    {
      key: "allocation",
      label: "Allocation per Signal",
      type: "number",
      unit: "USD",
      ...NORM200_PARAM_LIMITS.allocation,
      presets: [100, 500, 1000, 5000],
      defaultValue: DEFAULT_NORM200_PARAMS.allocation,
      description: "Fixed dollar capital allocated to each independent entry cohort.",
    },
    {
      key: "feePct",
      label: "Fee / Slippage per Fill",
      type: "number",
      unit: "%",
      ...NORM200_PARAM_LIMITS.feePct,
      defaultValue: DEFAULT_NORM200_PARAMS.feePct,
      description: "Commission & slippage percentage applied to each entry and exit fill.",
    },
    {
      key: "slPct",
      label: "Initial Stop-Loss",
      type: "number",
      unit: "%",
      ...NORM200_PARAM_LIMITS.slPct,
      defaultValue: DEFAULT_NORM200_PARAMS.slPct,
      description: "Percentage drop below entry price that closes the cohort intrabar.",
    },
    {
      key: "timeStopBars",
      label: "Time Stop",
      type: "number",
      unit: "bars",
      ...NORM200_PARAM_LIMITS.timeStopBars,
      defaultValue: DEFAULT_NORM200_PARAMS.timeStopBars,
      description: "Close open cohort at next Open if the mirror exit does not trigger within N 1D bars.",
    },
    {
      key: "reArmDepth",
      label: "Re-arm Depth",
      type: "number",
      unit: "σ",
      ...NORM200_PARAM_LIMITS.reArmDepth,
      defaultValue: DEFAULT_NORM200_PARAMS.reArmDepth,
      description: "After an entry, z-score must close below -reArmDepth before next entry.",
    },
    {
      key: "startDate",
      label: "Backtest Start Date",
      type: "date",
      defaultValue: DEFAULT_NORM200_PARAMS.startDate,
      description: "Indicators still warm up on full history; signals begin on/after date.",
    },
  ],
  simulate: simulateNorm200MeanReversion,
};
