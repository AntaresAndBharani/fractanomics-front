export type Interval = "15m" | "1H" | "4H" | "1D" | "1W";

export const SUPPORTED_INTERVALS: readonly Interval[] = [
  "15m",
  "1H",
  "4H",
  "1D",
  "1W",
];

export type ChartType = "candlestick" | "line";

export type ThemeMode = "dark" | "light";

export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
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
  sma20: number | null;
  ema50: number | null;
}
