import type { Candle, HeikinAshiOhlc, NormPeriod } from "../types/market";
import { computeRollingLogStats, type RollingLogStatsSeries } from "./bands";

export interface LinePoint {
  time: number;
  value: number;
}

export interface HeikinAshiPoint extends HeikinAshiOhlc {
  time: number;
}

export interface IndicatorReadout {
  sma20: number | null;
  ema50: number | null;
  sma200: number | null;
  sma1000: number | null;
  norm50: number | null;
  norm200: number | null;
  norm1000: number | null;
}

export interface MaSpeedAverageSeries {
  points: LinePoint[];
  byTime: Map<number, number>;
  effectivePeriod: number;
}

export interface ComputedIndicators {
  heikinAshi: HeikinAshiPoint[];
  heikinAshiByTime: Map<number, HeikinAshiPoint>;
  sma20: LinePoint[];
  ema50: LinePoint[];
  sma200: LinePoint[];
  sma1000: LinePoint[];
  norm50: LinePoint[];
  norm200: LinePoint[];
  norm1000: LinePoint[];
  normBandStats: Record<NormPeriod, RollingLogStatsSeries>;
  maSpeed: Record<NormPeriod, LinePoint[]>;
  maSpeedByTime: Record<NormPeriod, Map<number, number>>;
  lookup: Map<number, IndicatorReadout>;
}

export function calculateHeikinAshi(candles: readonly Candle[]): HeikinAshiPoint[] {
  if (candles.length === 0) {
    return [];
  }
  const result: HeikinAshiPoint[] = new Array(candles.length);
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const haClose = (c.open + c.high + c.low + c.close) / 4;
    const haOpen =
      i === 0 ? (c.open + c.close) / 2 : (result[i - 1].open + result[i - 1].close) / 2;
    const haHigh = Math.max(c.high, haOpen, haClose);
    const haLow = Math.min(c.low, haOpen, haClose);
    result[i] = {
      time: c.time,
      open: haOpen,
      high: haHigh,
      low: haLow,
      close: haClose,
    };
  }
  return result;
}

export function calculateSMA(candles: readonly Candle[], period: number): LinePoint[] {
  if (period <= 0 || candles.length < period) {
    return [];
  }
  const prefix = new Float64Array(candles.length + 1);
  for (let i = 0; i < candles.length; i++) {
    prefix[i + 1] = prefix[i] + candles[i].close;
  }
  const result: LinePoint[] = [];
  for (let i = period - 1; i < candles.length; i++) {
    const value = (prefix[i + 1] - prefix[i + 1 - period]) / period;
    if (Number.isFinite(value)) {
      result.push({
        time: candles[i].time,
        value,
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

export function calculateIndexNormalization(
  candles: readonly Candle[],
  period: number
): LinePoint[] {
  if (period <= 0 || candles.length < period) {
    return [];
  }
  const ohlc4 = new Float64Array(candles.length);
  const prefix = new Float64Array(candles.length + 1);
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const avgPrice = (c.open + c.high + c.low + c.close) / 4;
    ohlc4[i] = avgPrice;
    prefix[i + 1] = prefix[i] + avgPrice;
  }
  const result: LinePoint[] = [];
  for (let i = period - 1; i < candles.length; i++) {
    const smaOhlc4 = (prefix[i + 1] - prefix[i + 1 - period]) / period;
    if (smaOhlc4 > 0 && Number.isFinite(smaOhlc4)) {
      const ratio = ohlc4[i] / smaOhlc4;
      if (Number.isFinite(ratio)) {
        result.push({
          time: candles[i].time,
          value: ratio,
        });
      }
    }
  }
  return result;
}

export function calculateMaSpeed(
  candles: readonly Candle[],
  period: number
): LinePoint[] {
  if (period <= 0 || !Number.isInteger(period) || candles.length <= period) {
    return [];
  }
  const prefix = new Float64Array(candles.length + 1);
  const invalidCount = new Int32Array(candles.length + 1);
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const avgPrice = (c.open + c.high + c.low + c.close) / 4;
    if (Number.isFinite(avgPrice)) {
      prefix[i + 1] = prefix[i] + avgPrice;
      invalidCount[i + 1] = invalidCount[i];
    } else {
      prefix[i + 1] = prefix[i];
      invalidCount[i + 1] = invalidCount[i] + 1;
    }
  }
  const result: LinePoint[] = [];
  for (let i = period; i < candles.length; i++) {
    if (invalidCount[i + 1] - invalidCount[i - period] !== 0) {
      continue;
    }
    const prevSma = (prefix[i] - prefix[i - period]) / period;
    const currSma = (prefix[i + 1] - prefix[i + 1 - period]) / period;
    const raw = currSma - prevSma;
    if (Number.isFinite(raw)) {
      const value = Object.is(raw, -0) || raw === 0 ? 0 : raw;
      result.push({
        time: candles[i].time,
        value,
      });
    }
  }
  return result;
}

export function calculateLineSMA(
  points: readonly LinePoint[],
  period: number
): LinePoint[] {
  if (period <= 0 || !Number.isInteger(period) || points.length < period) {
    return [];
  }
  const prefix = new Float64Array(points.length + 1);
  const invalidCount = new Int32Array(points.length + 1);
  for (let i = 0; i < points.length; i++) {
    const v = points[i].value;
    if (Number.isFinite(v)) {
      prefix[i + 1] = prefix[i] + v;
      invalidCount[i + 1] = invalidCount[i];
    } else {
      prefix[i + 1] = prefix[i];
      invalidCount[i + 1] = invalidCount[i] + 1;
    }
  }
  const result: LinePoint[] = [];
  for (let i = period - 1; i < points.length; i++) {
    if (invalidCount[i + 1] - invalidCount[i + 1 - period] !== 0) {
      continue;
    }
    const raw = (prefix[i + 1] - prefix[i + 1 - period]) / period;
    if (Number.isFinite(raw)) {
      const value = Object.is(raw, -0) || raw === 0 ? 0 : raw;
      result.push({
        time: points[i].time,
        value,
      });
    }
  }
  return result;
}

export function computeMaSpeedAverages(
  maSpeed: Record<NormPeriod, readonly LinePoint[]>,
  overridePeriod: number | null
): Record<NormPeriod, MaSpeedAverageSeries> {
  const validOverride =
    overridePeriod !== null && Number.isInteger(overridePeriod) && overridePeriod >= 1
      ? overridePeriod
      : null;
  const buildFor = (period: NormPeriod): MaSpeedAverageSeries => {
    const effectivePeriod = validOverride ?? period;
    const points = calculateLineSMA(maSpeed[period], effectivePeriod);
    return {
      points,
      byTime: new Map(points.map((pt) => [pt.time, pt.value])),
      effectivePeriod,
    };
  };
  return {
    50: buildFor(50),
    200: buildFor(200),
    1000: buildFor(1000),
  };
}

export function computeIndicators(candles: readonly Candle[]): ComputedIndicators {
  const heikinAshi = calculateHeikinAshi(candles);
  const sma20 = calculateSMA(candles, 20);
  const ema50 = calculateEMA(candles, 50);
  const sma200 = calculateSMA(candles, 200);
  const sma1000 = calculateSMA(candles, 1000);
  const norm50 = calculateIndexNormalization(candles, 50);
  const norm200 = calculateIndexNormalization(candles, 200);
  const norm1000 = calculateIndexNormalization(candles, 1000);
  const maSpeed50 = calculateMaSpeed(candles, 50);
  const maSpeed200 = calculateMaSpeed(candles, 200);
  const maSpeed1000 = calculateMaSpeed(candles, 1000);

  const heikinAshiByTime = new Map(heikinAshi.map((p) => [p.time, p]));
  const sma20ByTime = new Map(sma20.map((p) => [p.time, p.value]));
  const ema50ByTime = new Map(ema50.map((p) => [p.time, p.value]));
  const sma200ByTime = new Map(sma200.map((p) => [p.time, p.value]));
  const sma1000ByTime = new Map(sma1000.map((p) => [p.time, p.value]));
  const norm50ByTime = new Map(norm50.map((p) => [p.time, p.value]));
  const norm200ByTime = new Map(norm200.map((p) => [p.time, p.value]));
  const norm1000ByTime = new Map(norm1000.map((p) => [p.time, p.value]));

  const lookup = new Map<number, IndicatorReadout>();
  for (const candle of candles) {
    lookup.set(candle.time, {
      sma20: sma20ByTime.get(candle.time) ?? null,
      ema50: ema50ByTime.get(candle.time) ?? null,
      sma200: sma200ByTime.get(candle.time) ?? null,
      sma1000: sma1000ByTime.get(candle.time) ?? null,
      norm50: norm50ByTime.get(candle.time) ?? null,
      norm200: norm200ByTime.get(candle.time) ?? null,
      norm1000: norm1000ByTime.get(candle.time) ?? null,
    });
  }

  const normBandStats: Record<NormPeriod, RollingLogStatsSeries> = {
    50: computeRollingLogStats(norm50, 50),
    200: computeRollingLogStats(norm200, 200),
    1000: computeRollingLogStats(norm1000, 1000),
  };

  const maSpeed: Record<NormPeriod, LinePoint[]> = {
    50: maSpeed50,
    200: maSpeed200,
    1000: maSpeed1000,
  };

  const maSpeedByTime: Record<NormPeriod, Map<number, number>> = {
    50: new Map(maSpeed50.map((p) => [p.time, p.value])),
    200: new Map(maSpeed200.map((p) => [p.time, p.value])),
    1000: new Map(maSpeed1000.map((p) => [p.time, p.value])),
  };

  return {
    heikinAshi,
    heikinAshiByTime,
    sma20,
    ema50,
    sma200,
    sma1000,
    norm50,
    norm200,
    norm1000,
    normBandStats,
    maSpeed,
    maSpeedByTime,
    lookup,
  };
}

export function buildIndicatorMap(candles: readonly Candle[]): Map<number, IndicatorReadout> {
  return computeIndicators(candles).lookup;
}
