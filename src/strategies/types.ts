import type { Candle, CandleFlag } from "../types/market";
import type { ComputedIndicators } from "../utils/indicators";

export type StrategyId = "norm200_1s";

export interface StrategyParamField {
  key: string;
  label: string;
  type: "number" | "date";
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  presets?: readonly number[];
  defaultValue: number | string | null;
  description: string;
}

export interface Norm200StrategyParams {
  allocation: number;
  feePct: number;
  slPct: number;
  timeStopBars: number;
  reArmDepth: number;
  startDate: string | null;
}

export const DEFAULT_NORM200_PARAMS: Norm200StrategyParams = {
  allocation: 1000,
  feePct: 0,
  slPct: 50,
  timeStopBars: 252,
  reArmDepth: 1.5,
  startDate: null,
};

export const NORM200_PARAM_LIMITS = {
  allocation: { min: 10, max: 10_000_000, step: 100 },
  feePct: { min: 0, max: 5, step: 0.05 },
  slPct: { min: 1, max: 99, step: 1 },
  timeStopBars: { min: 5, max: 2500, step: 1 },
  reArmDepth: { min: 1.0, max: 4.0, step: 0.1 },
} as const;

export type CohortStatus =
  | "open_pre_tp1"
  | "open_post_tp1"
  | "closed_full_tp"
  | "closed_breakeven"
  | "closed_sl"
  | "closed_time_stop"
  | "closed_portfolio_exit";

export type ExecutionLegType =
  | "entry"
  | "tp1"
  | "tp2"
  | "tp3"
  | "sl_initial"
  | "sl_breakeven"
  | "time_stop"
  | "portfolio_exit";

export type ExecutionLegStatus = "executed" | "scheduled" | "canceled";

export interface ExecutionLeg {
  id: string;
  type: ExecutionLegType;
  status: ExecutionLegStatus;
  label: string;
  triggerReason: string;
  signalTime: number | null;
  signalIsoDate: string | null;
  targetTime: number | null;
  targetIsoDate: string | null;
  execTime: number | null;
  execIsoDate: string | null;
  price: number | null;
  qty: number;
  pctOfInitial: number;
  feeDollars: number;
  grossPnlDollars: number | null;
  netPnlDollars: number | null;
  returnPct: number | null;
  barFlags: CandleFlag[];
  note: string;
}

export interface TradeCohort {
  id: string;
  cohortNumber: number;
  status: CohortStatus;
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
  stopPhase: "initial" | "breakeven" | "closed";
  overlappingCountAtEntry: number;
  overlapsAnyOther: boolean;
  tp1Time: number | null;
  tp1IsoDate: string | null;
  tp1BarIndex: number | null;
  tp2TargetTime: number | null;
  tp2TargetIsoDate: string | null;
  tp2Time: number | null;
  tp2IsoDate: string | null;
  tp3TargetTime: number | null;
  tp3TargetIsoDate: string | null;
  tp3Time: number | null;
  tp3IsoDate: string | null;
  exitTime: number | null;
  exitIsoDate: string | null;
  exitBarIndex: number | null;
  realizedPnlDollars: number;
  unrealizedPnlDollars: number;
  totalPnlDollars: number;
  totalFeesDollars: number;
  roiPct: number;
  hasFlaggedBar: boolean;
  flaggedReasons: CandleFlag[];
  legs: ExecutionLeg[];
}

export interface StrategyChartEvent {
  cohortId: string;
  kind: ExecutionLegType;
  time: number;
  isoDate: string;
  barIndex: number;
  price: number;
  signalTime: number | null;
  signalIsoDate: string | null;
  normValue: number | null;
  zScore: number | null;
  barFlags: CandleFlag[];
}

export interface StrategyNormCrossover {
  kind: "cross_up_lower_1s" | "cross_up_upper_1s";
  time: number;
  isoDate: string;
  value: number;
  zScore: number;
  triggeredEntry: boolean;
  triggeredTp1: boolean;
}

export interface ScheduledExitProjection {
  cohortId: string;
  kind: "tp2" | "tp3";
  targetTime: number;
  targetIsoDate: string;
  pctOfInitial: number;
}

export interface BuyHoldBenchmark {
  available: boolean;
  startIsoDate: string | null;
  endIsoDate: string | null;
  entryPrice: number | null;
  exitPrice: number | null;
  capitalBasisDollars: number;
  netPnlDollars: number | null;
  returnPct: number | null;
  maxDrawdownDollars: number | null;
  maxDrawdownPct: number | null;
}

export interface BuyHoldProfitBenchmark {
  available: boolean;
  startIsoDate: string | null;
  endIsoDate: string | null;
  entryCount: number;
  totalQty: number;
  avgEntryPrice: number | null;
  exitPrice: number | null;
  totalInvestedDollars: number;
  totalEntryFeesDollars: number;
  currentValueDollars: number | null;
  netPnlDollars: number | null;
  returnPct: number | null;
}

export interface StrategyKpis {
  totalCohorts: number;
  openCohorts: number;
  closedCohorts: number;
  overlappingCohorts: number;
  fullTpCount: number;
  breakevenStopCount: number;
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
  benchmarkBuyHold: BuyHoldBenchmark;
  benchmarkBuyHoldProfit: BuyHoldProfitBenchmark;
}

export type AssetStrategyStatusCode =
  | "insufficient"
  | "entry_signal"
  | "awaiting_speed"
  | "open"
  | "primed"
  | "rearm_pending"
  | "flat";

export interface AssetStrategyStatus {
  strategyId: StrategyId;
  code: AssetStrategyStatusCode;
  label: string;
  lastClosedIsoDate: string | null;
  latestNorm200: number | null;
  latestZScore: number | null;
  armed: boolean;
  awaitingSpeed?: boolean;
  entryPendingNextOpen: boolean;
  tp1PendingNextOpen: boolean;
  openCohortCount: number;
  nextScheduledExitIsoDate: string | null;
  nextScheduledExitKind: "tp2" | "tp3" | null;
  openUnrealizedPnlDollars: number;
}

export interface StrategyDailyPoint {
  isoDate: string;
  time: number;
  realizedNetPnl: number;
  unrealizedPnl: number;
  netPnl: number;
  openCostBasis: number;
  openCohortCount: number;
  totalFeesPaid: number;
}

export interface StrategySimulationResult {
  strategyId: StrategyId;
  symbol: string;
  insufficientHistory: boolean;
  closedCandleCount: number;
  droppedUnclosedBars: number;
  dataCaveats: CandleFlag[];
  flaggedCohortCount: number;
  cohorts: TradeCohort[];
  events: StrategyChartEvent[];
  normCrossovers: StrategyNormCrossover[];
  scheduledProjections: ScheduledExitProjection[];
  kpis: StrategyKpis;
  status: AssetStrategyStatus;
  dailySeries?: StrategyDailyPoint[];
}

export interface SimulateOptions {
  symbol?: string;
  nowEpochSeconds?: number;
  indicators?: ComputedIndicators;
  /** Inclusive lower bound ISO date (YYYY-MM-DD) for portfolio interval evaluation. */
  windowStartDate?: string | null;
  /** Inclusive upper bound ISO date (YYYY-MM-DD) for portfolio interval evaluation. */
  windowEndDate?: string | null;
  /** When true and windowEndDate is set, skip new entries on the end boundary and liquidate open cohorts. */
  liquidateOnWindowEnd?: boolean;
  /** Optional intraday quote price for same-day liquidation (freezes realized P&L before 1D bar closes). */
  liquidationPriceOverride?: number | null;
  /** Opt-in emission of daily mark-to-market series for portfolio aggregation (default false). */
  includeDailySeries?: boolean;
}

export interface StrategyDefinition<TParams> {
  id: StrategyId;
  name: string;
  shortName: string;
  summary: string;
  fixedRules: readonly string[];
  defaultParams: TParams;
  paramFields: readonly StrategyParamField[];
  simulate: (
    candles: readonly Candle[],
    params: TParams,
    options?: SimulateOptions
  ) => StrategySimulationResult;
}
