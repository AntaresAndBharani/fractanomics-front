import type { Candle } from "../types/market";

export interface LinePoint {
  time: number;
  value: number;
}

export interface IndicatorReadout {
  sma20: number | null;
  ema50: number | null;
}

export interface ComputedIndicators {
  sma20: LinePoint[];
  ema50: LinePoint[];
  lookup: Map<number, IndicatorReadout>;
}

export function calculateSMA(candles: readonly Candle[], period: number): LinePoint[] {
  if (period <= 0 || candles.length < period) {
    return [];
  }
  const result: LinePoint[] = [];
  let windowSum = 0;
  for (let i = 0; i < candles.length; i++) {
    windowSum += candles[i].close;
    if (i >= period) {
      windowSum -= candles[i - period].close;
    }
    if (i >= period - 1) {
      result.push({
        time: candles[i].time,
        value: windowSum / period,
      });
    }
  }
  return result;
}

export function calculateEMA(candles: readonly Candle[], period: number): LinePoint[] {
  if (period <= 0 || candles.length < period) {
    return [];
  }
  const result: LinePoint[] = [];
  const k = 2 / (period + 1);
  let seedSum = 0;
  for (let i = 0; i < period; i++) {
    seedSum += candles[i].close;
  }
  let prev = seedSum / period;
  result.push({ time: candles[period - 1].time, value: prev });

  for (let i = period; i < candles.length; i++) {
    prev = candles[i].close * k + prev * (1 - k);
    result.push({ time: candles[i].time, value: prev });
  }
  return result;
}

export function computeIndicators(candles: readonly Candle[]): ComputedIndicators {
  const sma20 = calculateSMA(candles, 20);
  const ema50 = calculateEMA(candles, 50);

  const smaByTime = new Map(sma20.map((p) => [p.time, p.value]));
  const emaByTime = new Map(ema50.map((p) => [p.time, p.value]));

  const lookup = new Map<number, IndicatorReadout>();
  for (const candle of candles) {
    lookup.set(candle.time, {
      sma20: smaByTime.get(candle.time) ?? null,
      ema50: emaByTime.get(candle.time) ?? null,
    });
  }

  return { sma20, ema50, lookup };
}

export function buildIndicatorMap(candles: readonly Candle[]): Map<number, IndicatorReadout> {
  return computeIndicators(candles).lookup;
}
