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
