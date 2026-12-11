import { describe, expect, it } from "vitest";
import type { Candle } from "../types/market";
import {
  buildIndicatorMap,
  calculateEMA,
  calculateHeikinAshi,
  calculateIndexNormalization,
  calculateSMA,
  computeIndicators,
} from "./indicators";

function makeCandles(closes: number[], startEpoch = 1790000000): Candle[] {
  return closes.map((close, idx) => ({
    time: startEpoch + idx * 86400,
    open: close - 1,
    high: close + 2,
    low: close - 2,
    close,
    volume: 100 + idx * 10,
  }));
}

describe("indicators", () => {
  it("computes SMA accurately and returns empty when insufficient bars", () => {
    const short = makeCandles([10, 20, 30]);
    expect(calculateSMA(short, 5)).toEqual([]);

    const series = makeCandles([10, 20, 30, 40, 50]);
    const sma3 = calculateSMA(series, 3);
    expect(sma3).toEqual([
      { time: series[2].time, value: 20 },
      { time: series[3].time, value: 30 },
      { time: series[4].time, value: 40 },
    ]);
  });

  it("computes EMA accurately starting from initial SMA seed", () => {
    const series = makeCandles([10, 20, 30, 40, 50]);
    const ema3 = calculateEMA(series, 3);
    expect(ema3).toEqual([
      { time: series[2].time, value: 20 },
      { time: series[3].time, value: 30 },
      { time: series[4].time, value: 40 },
    ]);
  });

  it("computes Heikin Ashi candles accurately and respects wick invariants", () => {
    expect(calculateHeikinAshi([])).toEqual([]);

    const candles: Candle[] = [
      { time: 100, open: 10, high: 15, low: 8, close: 13, volume: 100 },
      { time: 200, open: 13, high: 18, low: 11, close: 16, volume: 200 },
      { time: 300, open: 16, high: 17, low: 9, close: 10, volume: 300 },
    ];
    const ha = calculateHeikinAshi(candles);
    expect(ha).toHaveLength(3);

    // Bar 0: haClose = (10+15+8+13)/4 = 11.5, haOpen = (10+13)/2 = 11.5
    expect(ha[0].open).toBeCloseTo(11.5, 6);
    expect(ha[0].close).toBeCloseTo(11.5, 6);
    expect(ha[0].high).toBe(15);
    expect(ha[0].low).toBe(8);

    // Bar 1: haClose = (13+18+11+16)/4 = 14.5, haOpen = (11.5+11.5)/2 = 11.5
    expect(ha[1].open).toBeCloseTo(11.5, 6);
    expect(ha[1].close).toBeCloseTo(14.5, 6);
    expect(ha[1].high).toBe(18);
    expect(ha[1].low).toBe(11);

    // Bar 2: haClose = (16+17+9+10)/4 = 13.0, haOpen = (11.5+14.5)/2 = 13.0
    expect(ha[2].open).toBeCloseTo(13, 6);
    expect(ha[2].close).toBeCloseTo(13, 6);
    expect(ha[2].high).toBe(17);
    expect(ha[2].low).toBe(9);

    for (let i = 0; i < candles.length; i++) {
      expect(ha[i].high).toBeGreaterThanOrEqual(Math.max(candles[i].high, ha[i].open, ha[i].close));
      expect(ha[i].low).toBeLessThanOrEqual(Math.min(candles[i].low, ha[i].open, ha[i].close));
    }
  });

  it("computes Index Normalization as OHLC4 / SMA(OHLC4, N) and guards short/zero inputs", () => {
    const short = makeCandles([10, 20, 30]);
    expect(calculateIndexNormalization(short, 5)).toEqual([]);

    // Constant OHLC4 = 100 -> exact ratio 1.0
    const flat: Candle[] = Array.from({ length: 5 }, (_, idx) => ({
      time: 1000 + idx * 86400,
      open: 100,
      high: 102,
      low: 98,
      close: 100,
      volume: 10,
    }));
    expect(calculateIndexNormalization(flat, 3)).toEqual([
      { time: flat[2].time, value: 1 },
      { time: flat[3].time, value: 1 },
      { time: flat[4].time, value: 1 },
    ]);

    // Varying OHLC4: [10, 20, 30, 40], period 3 -> bar2: 30 / 20 = 1.5, bar3: 40 / 30 = 4/3
    const ramp: Candle[] = [10, 20, 30, 40].map((v, idx) => ({
      time: 2000 + idx * 86400,
      open: v - 2,
      high: v + 4,
      low: v - 4,
      close: v + 2, // (v-2 + v+4 + v-4 + v+2)/4 === v
      volume: 50,
    }));
    const norm = calculateIndexNormalization(ramp, 3);
    expect(norm).toHaveLength(2);
    expect(norm[0].value).toBeCloseTo(1.5, 6);
    expect(norm[1].value).toBeCloseTo(4 / 3, 6);

    // Zero-price denominator safely skipped without NaN/Infinity
    const zeros: Candle[] = Array.from({ length: 4 }, (_, idx) => ({
      time: 3000 + idx * 86400,
      open: 0,
      high: 0,
      low: 0,
      close: 0,
      volume: 0,
    }));
    expect(calculateIndexNormalization(zeros, 3)).toEqual([]);
  });

  it("builds all indicators and lookup map in one pass across 1,050 bars including pre-1970 timestamps", () => {
    const closes = Array.from({ length: 1050 }, (_, idx) => 100 + idx);
    const candles = makeCandles(closes, -1325635200);
    const computed = computeIndicators(candles);
    const lookup = buildIndicatorMap(candles);

    expect(computed.heikinAshi).toHaveLength(1050);
    expect(computed.sma20).toHaveLength(1031);
    expect(computed.ema50).toHaveLength(1001);
    expect(computed.sma200).toHaveLength(851);
    expect(computed.sma1000).toHaveLength(51);
    expect(computed.norm50).toHaveLength(1001);
    expect(computed.norm200).toHaveLength(851);
    expect(computed.norm1000).toHaveLength(51);

    expect(computed.lookup.get(candles[0].time)).toEqual({
      sma20: null,
      ema50: null,
      sma200: null,
      sma1000: null,
      norm50: null,
      norm200: null,
      norm1000: null,
    });
    expect(computed.lookup.get(candles[19].time)?.sma20).toBeCloseTo(109.5, 5);
    expect(computed.lookup.get(candles[19].time)?.ema50).toBeNull();
    expect(computed.lookup.get(candles[199].time)?.sma200).toBeCloseTo(199.5, 5);
    expect(computed.lookup.get(candles[199].time)?.sma1000).toBeNull();
    expect(computed.lookup.get(candles[999].time)?.sma1000).toBeCloseTo(599.5, 5);

    const lastReadout = computed.lookup.get(candles[1049].time);
    expect(lastReadout?.sma1000).not.toBeNull();
    expect(lastReadout?.norm50).toBeGreaterThan(1);
    expect(lastReadout?.norm200).toBeGreaterThan(1);
    expect(lastReadout?.norm1000).toBeGreaterThan(1);
    expect(lookup.get(candles[1049].time)).toEqual(lastReadout);
    expect(computed.heikinAshiByTime.get(candles[0].time)).toEqual(computed.heikinAshi[0]);
  });
});
