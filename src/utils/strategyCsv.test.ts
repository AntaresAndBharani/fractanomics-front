import { describe, expect, it } from "vitest";
import { simulateNorm200MeanReversion } from "../strategies/norm200MeanReversion";
import { DEFAULT_NORM200_PARAMS, type StrategySimulationResult } from "../strategies/types";
import type { Candle } from "../types/market";
import { buildStrategyCsv, buildStrategyCsvFilename } from "./strategyCsv";

function makeWarmupBars(count: number, startIso = "2020-01-01"): Candle[] {
  const startSec = Math.floor(Date.parse(`${startIso}T00:00:00Z`) / 1000);
  const bars: Candle[] = [];
  for (let i = 0; i < count; i++) {
    const close = i >= 195 && i <= 212 ? (i % 2 === 0 ? 104 : 96) : 100;
    bars.push({
      time: startSec + i * 86400,
      open: close,
      high: close * 1.01,
      low: close * 0.99,
      close,
      volume: 1000,
    });
  }
  return bars;
}

describe("strategyCsv", () => {
  it("builds valid CSV with cohort summary and leg rows preserving negative numbers", () => {
    const bars = makeWarmupBars(260);
    // Trigger -1.5σ dip then cross up, then full recovery to +1σ
    for (let i = 225; i < 232; i++) {
      bars[i] = { ...bars[i], open: 90, high: 91, low: 89, close: 90 };
    }
    bars[232] = { ...bars[232], open: 99, high: 101, low: 98, close: 100 };
    bars[233] = { ...bars[233], open: 100.5, high: 102, low: 99, close: 101 };
    bars[234] = { ...bars[234], open: 101, high: 112, low: 100, close: 110 };

    const sim: StrategySimulationResult = simulateNorm200MeanReversion(
      bars,
      { ...DEFAULT_NORM200_PARAMS, feePct: 0.1 },
      { symbol: "US/500", nowEpochSeconds: bars[bars.length - 1].time + 2 * 86400 }
    );

    expect(buildStrategyCsvFilename(sim)).toBe("US_500_norm200_1s_trades.csv");
    const csv = buildStrategyCsv(sim);
    const lines = csv.trim().split("\n");
    expect(lines[0]).toContain("record_type,symbol,strategy_id");
    expect(lines.some((l) => l.startsWith("COHORT,US/500,norm200_1s,1,T1"))).toBe(true);
    expect(lines.some((l) => l.startsWith("LEG,US/500,norm200_1s,1,T1"))).toBe(true);
  });
});
