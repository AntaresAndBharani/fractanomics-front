import { describe, expect, it } from "vitest";
import type { Candle } from "../types/market";
import { buildIndicatorMap, calculateEMA, calculateSMA } from "./indicators";

function makeCandles(closes: number[]): Candle[] {
  return closes.map((close, idx) => ({
    time: 1796860800 + idx * 3600,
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
    // k = 2 / (3 + 1) = 0.5; seed = (10+20+30)/3 = 20
    // next: 40*0.5 + 20*0.5 = 30; next: 50*0.5 + 30*0.5 = 40
    expect(ema3).toEqual([
      { time: series[2].time, value: 20 },
      { time: series[3].time, value: 30 },
      { time: series[4].time, value: 40 },
    ]);
  });

  it("builds indicator lookup map for SMA 20 and EMA 50", () => {
    const closes = Array.from({ length: 55 }, (_, idx) => 100 + idx);
    const candles = makeCandles(closes);
    const lookup = buildIndicatorMap(candles);

    expect(lookup.get(candles[0].time)).toEqual({ sma20: null, ema50: null });
    expect(lookup.get(candles[19].time)?.sma20).toBeCloseTo(109.5, 5);
    expect(lookup.get(candles[19].time)?.ema50).toBeNull();
    expect(lookup.get(candles[54].time)?.ema50).not.toBeNull();
  });
});
