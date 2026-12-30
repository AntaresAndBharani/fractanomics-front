import type {
  ExecutionLeg,
  StrategySimulationResult,
  TradeCohort,
} from "../strategies/types";
import type { AssetClass, CandleFlag, CatalogGroup } from "./market";

export const PORTFOLIO_SCHEMA_VERSION = 1 as const;
export const PORTFOLIO_MAX_INTERVALS = 500;

export type PortfolioIntervalStatus = "ACTIVE" | "CLOSED";
export type PortfolioSyncStatus =
  | "idle"
  | "local_only"
  | "loading"
  | "syncing"
  | "synced"
  | "conflict"
  | "error";

export interface CustomPortfolioInstrument {
  symbol: string;
  name: string;
  category: string;
  group: CatalogGroup;
  assetClass: AssetClass;
  currency: string;
  decimals: number;
  provider: string;
  upstreamSymbol: string;
}

export interface CustomPortfolioInstrumentWire {
  symbol: string;
  name: string;
  category: string;
  group: CatalogGroup;
  asset_class: AssetClass;
  currency: string;
  decimals: number;
  provider: string;
  upstream_symbol: string;
}

export interface PortfolioStrategyParams {
  allocation: number;
  feePct: number;
  slPct: number;
  timeStopBars: number;
  reArmDepth: number;
}

export interface PortfolioInterval {
  intervalId: string;
  symbol: string;
  strategyId: "norm200_1s" | "ha_ma_1m";
  strategyParams: PortfolioStrategyParams;
  addedAt: string;
  removedAt: string | null;
  status: PortfolioIntervalStatus;
  exitPriceOverride: number | null;
  createdAt: string;
  updatedAt: string;
}

export const MAX_WATCHLISTS = 20;
export const MAX_WATCHLIST_SYMBOLS = 1000;
export const MAX_WATCHLIST_RULES = 20;
export const MAX_WATCHLIST_RULE_EXCLUSIONS = 200;
export const MAX_WATCHLIST_NAME_LENGTH = 40;

export type WatchlistRuleMode = "all" | "top_n" | "top_pct";

export interface WatchlistIndexRule {
  indexId: string;
  mode: WatchlistRuleMode;
  value: number | null;
  excludedSymbols: string[];
}

export interface WatchlistIndexRuleWire {
  index_id: string;
  mode: WatchlistRuleMode;
  value: number | null;
  excluded_symbols: string[];
}

export interface PortfolioWatchlist {
  id: string;
  name: string;
  symbols: string[];
  rules?: WatchlistIndexRule[];
  isDefault: boolean;
}

export interface PortfolioWatchlistWire {
  id: string;
  name: string;
  symbols: string[];
  rules?: WatchlistIndexRuleWire[];
  is_default: boolean;
}

export interface PortfolioDocument {
  schemaVersion: 1;
  updatedAt: string;
  intervals: PortfolioInterval[];
  pinnedSymbols?: string[];
  customInstruments?: CustomPortfolioInstrument[];
  watchlists?: PortfolioWatchlist[];
}

export interface PortfolioStrategyParamsWire {
  allocation: number;
  fee_pct: number;
  sl_pct: number;
  time_stop_bars: number;
  re_arm_depth: number;
}

export interface PortfolioIntervalWire {
  interval_id: string;
  symbol: string;
  strategy_id: "norm200_1s" | "ha_ma_1m";
  strategy_params: PortfolioStrategyParamsWire;
  added_at: string;
  removed_at: string | null;
  status: PortfolioIntervalStatus;
  exit_price_override: number | null;
  created_at: string;
  updated_at: string;
}

export interface PortfolioDocumentWire {
  schema_version: 1;
  updated_at: string;
  intervals: PortfolioIntervalWire[];
  pinned_symbols?: string[];
  custom_instruments?: CustomPortfolioInstrumentWire[];
  watchlists?: PortfolioWatchlistWire[];
}

export interface PortfolioEnvelopeResponseWire {
  version: string;
  portfolio: PortfolioDocumentWire;
}

export interface PortfolioEnvelope {
  version: string;
  portfolio: PortfolioDocument;
}

export interface PortfolioOpenCohort {
  intervalId: string;
  symbol: string;
  addedAt: string;
  cohort: TradeCohort;
  openCostBasisDollars: number;
  cohortCurrentValueDollars: number;
  livePrice: number | null;
  lastClosedPrice: number | null;
  usingLivePrice: boolean;
  liveUnrealizedPnlDollars: number;
  liveTotalPnlDollars: number;
  liveRoiPct: number;
}

export interface PortfolioActiveIntervalRow {
  interval: PortfolioInterval;
  simulation: StrategySimulationResult | null;
  openCohorts: PortfolioOpenCohort[];
  closedCohortsInInterval: TradeCohort[];
  livePrice: number | null;
  lastClosedPrice: number | null;
  usingLivePrice: boolean;
  openCostBasisDollars: number;
  marketValueDollars: number;
  committedCapitalDollars: number;
  realizedPnlDollars: number;
  unrealizedPnlDollars: number;
  totalNetPnlDollars: number;
  totalFeesDollars: number;
  closedCount: number;
  winRatePct: number;
  insufficientHistory: boolean;
  hasFailedLoad: boolean;
  errorMessage: string | null;
}

export interface PortfolioClosedIntervalRow {
  interval: PortfolioInterval;
  simulation: StrategySimulationResult | null;
  durationDays: number;
  totalTrades: number;
  winRatePct: number;
  realizedPnlDollars: number;
  totalFeesDollars: number;
  peakCapitalDeployedDollars: number;
  returnOnPeakCapitalPct: number;
  liquidationType: "live_override" | "bar_close" | "none";
  cohorts: TradeCohort[];
  insufficientHistory: boolean;
  hasFailedLoad: boolean;
  errorMessage: string | null;
}

export interface PortfolioExecutionLotRow {
  rowKey: string;
  intervalId: string;
  symbol: string;
  intervalStatus: PortfolioIntervalStatus;
  addedAt: string;
  removedAt: string | null;
  cohort: TradeCohort;
  cohortId: string;
  cohortNumber: number;
  cohortStatus: TradeCohort["status"];
  entryIsoDate: string;
  exitIsoDate: string | null;
  entryPrice: number;
  allocationDollars: number;
  remainingPct: number;
  remainingQty: number;
  liveValuationPrice: number | null;
  realizedPnlDollars: number;
  unrealizedPnlDollars: number;
  totalPnlDollars: number;
  roiPct: number;
  totalFeesDollars: number;
  legs: ExecutionLeg[];
  flags: CandleFlag[];
}

export interface PortfolioChartPoint {
  isoDate: string;
  time: number;
  twrPct: number;
  netPnlDollars: number;
  drawdownPct: number;
  committedCapitalDollars: number;
  openCostBasisDollars: number;
  activeAssetCount: number;
  totalOpenCohorts: number;
  realizedPnlDollars: number;
  unrealizedPnlDollars: number;
  dailyReturnPct: number;
  isSyntheticWeekend: boolean;
}

export interface PortfolioChartMarker {
  time: number;
  isoDate: string;
  kind: "entry" | "tp" | "sl" | "time_stop" | "portfolio_exit";
  symbol: string;
  count: number;
  summary: string;
}

export interface PortfolioKpis {
  activeInvestedDollars: number;
  committedCapitalDollars: number;
  idleCashDollars: number;
  portfolioValueDollars: number;
  unrealizedPnlDollars: number;
  unrealizedPnlPct: number;
  realizedPnlDollars: number;
  realizedPnlPct: number;
  totalNetPnlDollars: number;
  totalNetPnlPct: number;
  twrPct: number;
  maxDrawdownPct: number;
  maxDrawdownDollars: number;
  totalFeesDollars: number;
  closedCohortsCount: number;
  winRatePct: number;
  activeAssetCount: number;
  openCohortsCount: number;
}

export interface PortfolioAnalyticsResult {
  kpis: PortfolioKpis;
  activeRows: PortfolioActiveIntervalRow[];
  closedRows: PortfolioClosedIntervalRow[];
  executionLots: PortfolioExecutionLotRow[];
  dailySeries: PortfolioChartPoint[];
  markers: PortfolioChartMarker[];
  activeSymbolsSet: Set<string>;
  latestDateIso: string | null;
  isUsingFallbackCloseCount: number;
  failedSymbols: Array<{ symbol: string; error: string }>;
  hasWeekendCarryoverOnLastBar: boolean;
}
