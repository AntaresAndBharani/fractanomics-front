export type Interval = "1D" | "1W" | "2W" | "1M" | "2M" | "3M" | "1Y" | "2Y" | "3Y";

export const SUPPORTED_INTERVALS: readonly Interval[] = [
  "1D",
  "1W",
  "2W",
  "1M",
  "2M",
  "3M",
  "1Y",
  "2Y",
  "3Y",
];

export const CORE_5_SYMBOLS = [
  "US500",
  "US100",
  "XAUUSD",
  "XAGUSD",
  "BTCUSD",
] as const;

export type CatalogGroup =
  | "indices"
  | "stocks"
  | "commodities"
  | "etfs"
  | "crypto"
  | "crypto_etfs";

export type AssetClass =
  | "equity_index"
  | "equity"
  | "continuous_futures"
  | "crypto_spot"
  | "etf";

export type ChartType = "candlestick" | "heikinAshi" | "line";

export type NormPeriod = 50 | 200 | 1000;

export const STD_DEV_MULTIPLIERS = [1, 1.5, 2, 2.5, 3] as const;
export type StdDevMultiplier = (typeof STD_DEV_MULTIPLIERS)[number];
export type StdDevOption = "off" | StdDevMultiplier;
export const DEFAULT_STD_DEV_OPTION: StdDevOption = 1.5;
export const MIN_STD_DEV_WARMUP = 20;

export const MA_SPEED_AVG_LIMITS = { min: 1, max: 2000 } as const;
export const MA_SPEED_AVG_PRESETS = [20, 50, 200] as const;

export type InfoGuideTab = "normalized" | "maSpeed" | "comparator" | "playbook" | "strategy";

export type PriceScaleModeOption = "linear" | "log";

export type ThemeMode = "dark" | "light";

export type CandleFlag = "synthetic_ohlc" | "roll_suspect";

export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  flags?: CandleFlag[];
}

export interface HeikinAshiOhlc {
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface CatalogInstrument {
  symbol: string;
  name: string;
  category: string;
  group: CatalogGroup;
  asset_class: AssetClass;
  currency: string;
  decimals: number;
  provider: string;
  upstream_symbol: string;
  default_pinned?: boolean;
  curated?: boolean;
  indices?: string[];
  country?: string | null;
  market_cap?: number | null;
}

export interface CatalogResponse {
  count: number;
  instruments: CatalogInstrument[];
}

export interface SearchResultItem {
  symbol: string;
  name: string;
  category: string;
  group: CatalogGroup;
  asset_class: AssetClass;
  currency: string;
  decimals: number;
  provider: string;
  upstream_symbol: string;
  exchange?: string | null;
  curated: boolean;
  indices?: string[];
}

export interface MarketSearchResponse {
  query: string;
  results: SearchResultItem[];
}

export interface InstrumentSummary {
  symbol: string;
  name: string;
  category: string;
  provider: string;
  upstream_symbol: string;
  decimals: number;
  currency?: string;
  group?: CatalogGroup;
  asset_class?: AssetClass;
  default_pinned?: boolean;
  price: number;
  change: number;
  change_percent: number;
  updated_at: string;
  stale: boolean;
}

export interface MarketsResponse {
  updated_at: string;
  stale: boolean;
  warning?: string | null;
  instruments: InstrumentSummary[];
}

export interface CandlesResponse {
  symbol: string;
  name: string;
  category: string;
  interval: Interval;
  provider: string;
  upstream_symbol: string;
  decimals: number;
  currency?: string;
  stale: boolean;
  warning?: string | null;
  updated_at: string;
  candles: Candle[];
}

export type CompactCandleTuple =
  | readonly [number, number, number, number, number, number]
  | readonly [number, number, number, number, number, number, number];

export interface CandleBundleAssetWire {
  name: string;
  category: string;
  provider: string;
  upstream_symbol: string;
  decimals: number;
  currency?: string;
  updated_at: string;
  c: CompactCandleTuple[];
}

export interface CandleBundleResponse {
  schema_version: number;
  scope: string;
  interval: "1D";
  trading_day_utc: string;
  built_at: string;
  symbol_count: number;
  part?: number;
  total_parts?: number;
  total_scope_symbols?: number | null;
  missing_symbols: string[];
  assets: Record<string, CandleBundleAssetWire>;
}

export type StatsScanStage =
  | "idle"
  | "checking_cache"
  | "recomputing"
  | "downloading_bundle"
  | "scanning";

export type StatsCacheOrigin = "none" | "memory" | "indexeddb" | "mixed" | "network";

export interface CrosshairReadout {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  ha: HeikinAshiOhlc | null;
  sma20: number | null;
  ema50: number | null;
  sma200: number | null;
  sma1000: number | null;
  norm50: number | null;
  norm200: number | null;
  norm1000: number | null;
  norm50Z: number | null;
  norm200Z: number | null;
  norm1000Z: number | null;
  maSpeed50: number | null;
  maSpeed200: number | null;
  maSpeed1000: number | null;
  maSpeedAvg50: number | null;
  maSpeedAvg200: number | null;
  maSpeedAvg1000: number | null;
}

export type HorizonId = "ytd" | "y1" | "y2" | "y3" | "y5" | "y10" | "y20";

export type HorizonStatus =
  | "pending"
  | "ready"
  | "zero_entries"
  | "no_eligible_assets"
  | "error";

export interface BuyHoldHorizonDescriptor {
  horizon_id: HorizonId;
  horizon_label: string;
  requested_start_date: string;
}

export interface BuyHoldHorizonResult {
  horizon_id: HorizonId;
  horizon_label: string;
  requested_start_date: string;
  effective_start_date: string | null;
  end_date: string | null;
  elapsed_years: number | null;
  capital_span_days: number | null;
  status: HorizonStatus;
  return_basis: "split_adj_price_only";
  entries_count: number;
  capital_deployed: number;
  entry_fees: number;
  current_value: number;
  bh_profit: number;
  total_return_pct: number | null;
  xirr_pct: number | null;
  start_year_end_date: string | null;
  start_year_entries_count: number;
  start_year_capital_deployed: number;
  start_year_entry_fees: number;
  start_year_current_value: number;
  start_year_bh_profit: number;
  start_year_return_pct: number | null;
  eligible_count: number;
  market_total_assets: number;
  excluded_count: number;
  excluded_symbols: string[];
  missing_data_count: number;
  error: string | null;
}

export interface BuyHoldHorizonsStreamRequest {
  strategy_id: "norm200_1s" | "ha_ma_1m";
  scope_kind: "market" | "watchlist";
  scope_id: string;
  symbols: string[];
  excluded_symbols: string[];
  params: {
    allocation: number;
    fee_pct: number;
    sl_pct: number;
    time_stop_bars: number;
    re_arm_depth: number;
  };
  horizon_ids?: HorizonId[];
}

export interface BuyHoldHorizonsStreamMeta {
  type: "meta";
  request_id: string;
  strategy_id: "norm200_1s" | "ha_ma_1m";
  scope_kind: "market" | "watchlist";
  scope_id: string;
  reference_end_date: string;
  market_total_assets: number;
  excluded_count: number;
  currency_code: string;
  is_multi_currency: boolean;
  distinct_currencies: string[];
  buy_per_trade: number;
  selection_mode: "all" | "custom_subset";
  horizons: BuyHoldHorizonDescriptor[];
  cache_hit: boolean;
  as_of_utc: string;
}

export interface BuyHoldHorizonsStreamProgress {
  type: "progress";
  loaded: number;
  total: number;
  stage: string;
}

export interface BuyHoldHorizonsStreamHorizonFrame {
  type: "horizon";
  horizon: BuyHoldHorizonResult;
}

export interface BuyHoldHorizonsStreamDone {
  type: "done";
  completed_horizons: number;
  failed_horizons: number;
  duration_ms: number;
}

export type BuyHoldHorizonsStreamFrame =
  | BuyHoldHorizonsStreamMeta
  | BuyHoldHorizonsStreamProgress
  | BuyHoldHorizonsStreamHorizonFrame
  | BuyHoldHorizonsStreamDone;
