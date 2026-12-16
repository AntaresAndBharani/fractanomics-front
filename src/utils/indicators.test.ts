import { describe, expect, it } from "vitest";
import type { Candle } from "../types/market";
import {
  buildIndicatorMap,
  calculateEMA,
  calculateHeikinAshi,
  calculateIndexNormalization,
  calculateLineSMA,
  calculateMaSpeed,
  calculateSMA,
  computeIndicators,
  computeMaSpeedAverages,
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

  it("computes MA Speed as signed 1-bar slope of SMA(OHLC4, N) and enforces N+1 warmup", () => {
    const exactN = [10, 20, 30].map((v, idx) => ({
      time: 1000 + idx * 86400,
      open: v,
      high: v,
      low: v,
      close: v,
      volume: 10,
    }));
    // Exactly N bars yields [] since MA[t-1] does not exist yet
    expect(calculateMaSpeed(exactN, 3)).toEqual([]);
    expect(calculateMaSpeed(exactN, 0)).toEqual([]);
    expect(calculateMaSpeed(exactN, 1.5)).toEqual([]);

    // OHLC4 sequence [10, 20, 30, 40, 40, 10] with period 3:
    // MA[2]=20, MA[3]=30 -> speed[3]=+10
    // MA[4]=(20+30+40)/3? Wait: [20,30,40]=30 -> MA[4]=(30+40+40)/3=110/3 -> speed[4]=+20/3
    // Wait: let's test [10, 10, 10, 10, 16, 4]:
    // MA[2]=10, MA[3]=10 -> speed=0 (not -0)
    // MA[4]=(10+10+16)/3=12 -> speed=+2
    // MA[5]=(10+16+4)/3=10 -> speed=-2
    const seq: Candle[] = [10, 10, 10, 10, 16, 4].map((v, idx) => ({
      time: 2000 + idx * 86400,
      open: v - 1,
      high: v + 3,
      low: v - 3,
      close: v + 1, // OHLC4 === v
      volume: 20,
    }));
    const spd = calculateMaSpeed(seq, 3);
    expect(spd).toHaveLength(3);
    expect(spd[0].time).toBe(seq[3].time);
    expect(Object.is(spd[0].value, -0)).toBe(false);
    expect(spd[0].value).toBe(0);
    expect(spd[1].value).toBeCloseTo(2, 6);
    expect(spd[2].value).toBeCloseTo(-2, 6);

    // Non-finite bar only invalidates overlapping windows and never poisons later clean bars
    const dirty: Candle[] = [10, 20, Number.NaN, 30, 40, 50, 60].map((v, idx) => ({
      time: 3000 + idx * 86400,
      open: v,
      high: v,
      low: v,
      close: v,
      volume: 10,
    }));
    const cleanAfterNaN = calculateMaSpeed(dirty, 2);
    // Clean windows of 3 bars [i-2..i]: only index 5 ([30,40,50] -> speed +10) and 6 ([40,50,60] -> speed +10)
    expect(cleanAfterNaN).toHaveLength(2);
    expect(cleanAfterNaN[0]).toEqual({ time: dirty[5].time, value: 10 });
    expect(cleanAfterNaN[1]).toEqual({ time: dirty[6].time, value: 10 });
  });

  it("computes strict K-bar LineSMA and Match-MA vs custom override averages", () => {
    const pts = [1, 2, 3, 4, 5].map((value, idx) => ({
      time: 5000 + idx * 86400,
      value,
    }));
    expect(calculateLineSMA(pts, 6)).toEqual([]);
    expect(calculateLineSMA(pts, 0)).toEqual([]);

    const sma3 = calculateLineSMA(pts, 3);
    expect(sma3).toEqual([
      { time: pts[2].time, value: 2 },
      { time: pts[3].time, value: 3 },
      { time: pts[4].time, value: 4 },
    ]);

    const rawCandles = makeCandles(Array.from({ length: 120 }, (_, i) => 100 + i * 2));
    const computed = computeIndicators(rawCandles);
    // 120 bars -> speed50 has 120 - 50 = 70 points; speed200 and speed1000 empty
    expect(computed.maSpeed[50]).toHaveLength(70);
    expect(computed.maSpeed[200]).toEqual([]);
    expect(computed.maSpeed[1000]).toEqual([]);

    const matchAvgs = computeMaSpeedAverages(computed.maSpeed, null);
    expect(matchAvgs[50].effectivePeriod).toBe(50);
    expect(matchAvgs[200].effectivePeriod).toBe(200);
    expect(matchAvgs[1000].effectivePeriod).toBe(1000);
    // 70 speed50 points with K=50 -> 70 - 50 + 1 = 21 averaged points
    expect(matchAvgs[50].points).toHaveLength(21);
    expect(matchAvgs[50].byTime.get(rawCandles[119].time)).toBeCloseTo(2, 6);

    const customAvgs = computeMaSpeedAverages(computed.maSpeed, 20);
    expect(customAvgs[50].effectivePeriod).toBe(20);
    expect(customAvgs[200].effectivePeriod).toBe(20);
    // 70 speed50 points with K=20 -> 70 - 20 + 1 = 51 averaged points
    expect(customAvgs[50].points).toHaveLength(51);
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
    expect(computed.maSpeed[50]).toHaveLength(1000);
    expect(computed.maSpeed[200]).toHaveLength(850);
    expect(computed.maSpeed[1000]).toHaveLength(50);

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
    expect(computed.maSpeedByTime[200].get(candles[1049].time)).toBeCloseTo(1, 5);
  });
});
