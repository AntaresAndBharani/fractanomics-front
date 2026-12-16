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

export interface InstrumentSummary {
  symbol: string;
  name: string;
  category: string;
  provider: string;
  upstream_symbol: string;
  decimals: number;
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
  stale: boolean;
  warning?: string | null;
  updated_at: string;
  candles: Candle[];
}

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
