import { describe, expect, it } from "vitest";
import type { Candle, CandleFlag } from "../types/market";
import { computeRollingLogStats } from "../utils/bands";
import { isoDateToEpochSeconds } from "../utils/format";
import { calculateIndexNormalization } from "../utils/indicators";
import { simulateNorm200MeanReversion } from "./norm200MeanReversion";
import { DEFAULT_NORM200_PARAMS } from "./types";

const DAY_SEC = 86_400;
const BASE_NOW = isoDateToEpochSeconds("2026-12-13");

function makeDailyCandlesFromCloses(
  closes: readonly number[],
  options: {
    startIso?: string;
    skipWeekends?: boolean;
    overrides?: Record<
      number,
      Partial<Pick<Candle, "open" | "high" | "low" | "close" | "flags">>
    >;
  } = {}
): Candle[] {
  const startEpoch = isoDateToEpochSeconds(options.startIso ?? "2024-01-01");
  const out: Candle[] = [];
  let cursor = startEpoch;
  for (let i = 0; i < closes.length; i++) {
    if (options.skipWeekends) {
      while (true) {
        const day = new Date(cursor * 1000).getUTCDay();
        if (day !== 0 && day !== 6) break;
        cursor += DAY_SEC;
      }
    }
    const c = closes[i];
    const ov = options.overrides?.[i];
    const open = ov?.open ?? c;
    const high = ov?.high ?? Math.max(open, c) * 1.004;
    const low = ov?.low ?? Math.min(open, c) * 0.996;
    const close = ov?.close ?? c;
    const candle: Candle = {
      time: cursor,
      open,
      high,
      low,
      close,
      volume: 10_000,
    };
    if (ov?.flags) {
      candle.flags = ov.flags;
    }
    out.push(candle);
    cursor += DAY_SEC;
  }
  return out;
}

/**
 * Generates `count` daily prices that seed rolling log-std-dev during bars 195..212
 * (before the 20-bar band warmup finishes at bar 218), then stays flat near 100 (|z| < 0.3)
 * so zero unintended crossovers occur during warm-up.
 */
function steadyWarmupPrices(count = 230): number[] {
  const arr: number[] = [];
  for (let i = 0; i < count; i++) {
    if (i >= 195 && i <= 212) {
      arr.push(i % 2 === 0 ? 104 : 96);
    } else {
      arr.push(100 + 0.2 * Math.sin(i * 0.4));
    }
  }
  return arr;
}

function getZScores(candles: readonly Candle[]): Map<number, number> {
  const norm = calculateIndexNormalization(candles, 200);
  const stats = computeRollingLogStats(norm, 200);
  const out = new Map<number, number>();
  for (const pt of stats.points) {
    out.set(pt.time, pt.zScore);
  }
  return out;
}

describe("Norm200 ±1σ Staged Mean Reversion Strategy Engine", () => {
  it("returns insufficient status when closed history is under warmup threshold", () => {
    const short = makeDailyCandlesFromCloses(steadyWarmupPrices(180));
    const sim = simulateNorm200MeanReversion(short, DEFAULT_NORM200_PARAMS, {
      symbol: "SHORT",
      nowEpochSeconds: BASE_NOW,
    });
    expect(sim.insufficientHistory).toBe(true);
    expect(sim.status.code).toBe("insufficient");
    expect(sim.cohorts).toHaveLength(0);
  });

  it("drops unclosed bars (>= today UTC) and treats missing candle.flags as none", () => {
    const closes = [...steadyWarmupPrices(235), 95, 92, 98.5, 99.5];
    const candles = makeDailyCandlesFromCloses(closes, { startIso: "2026-04-01" });
    candles[candles.length - 2].time = isoDateToEpochSeconds("2026-12-13");
    candles[candles.length - 1].time = isoDateToEpochSeconds("2026-12-14");
    expect(candles[0].flags).toBeUndefined();

    const sim = simulateNorm200MeanReversion(candles, DEFAULT_NORM200_PARAMS, {
      symbol: "US100",
      nowEpochSeconds: BASE_NOW,
    });
    expect(sim.droppedUnclosedBars).toBe(2);
    expect(sim.closedCandleCount).toBe(closes.length - 2);
    expect(sim.dataCaveats).toEqual([]);
  });

  it("enforces next-open entry fill, re-arm depth (< -1.5σ), overlapping cohorts, and simultaneous TP1 + BE transition", () => {
    const closes = steadyWarmupPrices(230);
    // 230..233: dip #1 crosses up -1σ (without needing deep re-arm for first entry)
    // 234..235: mild dip staying > -1.5σ then bouncing -> MUST be blocked by re-arm!
    // 236..239: deep dip < -1.5σ then bounce -> re-arms and opens overlapping Cohort #2!
    // 240..244: rally > +1σ -> triggers TP1 simultaneously for both Cohort #1 and #2
    // 245..265: stays above entry so TP2 (+7d) and TP3 (+14d) both complete
    closes.push(
      95.0, 96.5, 98.5, 99.2, // 230..233: dip 1 & bounce up -1σ
      96.6, 98.8,             // 234..235: shallow wobble around -1σ (blocked by re-arm!)
      88.0, 86.0, 92.0, 99.0, // 236..239: deep dip < -1.5σ + cross up -> opens Cohort #2!
      102.0, 105.0, 107.0, 108.0, 108.5,
      109, 109, 109, 109, 109, 109, 109, 109, 109, 109,
      110, 110, 110, 110, 110, 110, 110, 110, 110, 110
    );

    const overrides: Record<number, Partial<Candle>> = {};
    for (let i = 230; i < closes.length; i++) {
      overrides[i] = { open: closes[i] + 0.35 };
    }
    const candles = makeDailyCandlesFromCloses(closes, {
      startIso: "2025-01-01",
      overrides,
    });

    const zMap = getZScores(candles);
    expect(zMap.get(candles[234].time)!).toBeGreaterThan(-1.5);
    expect(zMap.get(candles[237].time)!).toBeLessThan(-1.5);

    const sim = simulateNorm200MeanReversion(
      candles,
      { ...DEFAULT_NORM200_PARAMS, allocation: 1000, feePct: 0.1 },
      { symbol: "BTCUSD", nowEpochSeconds: BASE_NOW }
    );

    expect(sim.cohorts.length).toBe(2);
    const [t1, t2] = sim.cohorts;

    // Next-open execution proof
    expect(t1.entryBarIndex).toBe(t1.entrySignalBarIndex + 1);
    expect(t1.entryPrice).toBeCloseTo(candles[t1.entryBarIndex].open, 6);
    expect(t1.entryPrice).not.toBeCloseTo(candles[t1.entrySignalBarIndex].close, 3);

    // Re-arm rule blocked shallow wobble; deep dip re-armed and overlapped
    expect(t2.entryBarIndex).toBeGreaterThan(237);
    expect(t2.overlappingCountAtEntry).toBe(2);
    expect(t1.overlapsAnyOther).toBe(true);
    expect(t2.overlapsAnyOther).toBe(true);

    // Simultaneous TP1 & exact 7d/14d 24/7 calendar fills
    expect(t1.tp1Time).toBe(t2.tp1Time);
    expect(t1.status).toBe("closed_full_tp");
    expect(t2.status).toBe("closed_full_tp");
    expect(t1.tp2Time! - t1.tp1Time!).toBe(7 * DAY_SEC);
    expect(t1.tp3Time! - t1.tp1Time!).toBe(14 * DAY_SEC);

    expect(sim.kpis.overlappingCohorts).toBe(2);
    expect(sim.kpis.maxConcurrentCohorts).toBe(2);
    expect(sim.kpis.peakCapitalDeployed).toBe(2000);
    expect(sim.kpis.totalFeesDollars).toBeGreaterThan(0);
    expect(sim.kpis.benchmarkBuyHold.available).toBe(true);
    expect(sim.kpis.benchmarkBuyHold.capitalBasisDollars).toBe(2000);
  });

  it("applies weekend/holiday roll for TP2/TP3 on 5-day equity markets", () => {
    const closes = steadyWarmupPrices(230);
    closes.push(
      95.0, 99.0, 100.0, 105.0, 108.0,
      109, 109, 109, 109, 109, 109, 109, 109, 109, 109,
      109, 109, 109, 109, 109, 109, 109, 109, 109, 109
    );
    const candles = makeDailyCandlesFromCloses(closes, {
      startIso: "2025-01-01",
      skipWeekends: true,
    });
    const preSim = simulateNorm200MeanReversion(candles, DEFAULT_NORM200_PARAMS, {
      symbol: "US100",
      nowEpochSeconds: BASE_NOW,
    });
    expect(preSim.cohorts).toHaveLength(1);
    expect(preSim.cohorts[0].tp2TargetTime).not.toBeNull();
    const tp2Target = preSim.cohorts[0].tp2TargetTime!;

    // Remove the exact tp2Target bar to simulate a market holiday / weekend closure
    const holidayCandles = candles.filter((c) => c.time !== tp2Target);
    const rolledSim = simulateNorm200MeanReversion(holidayCandles, DEFAULT_NORM200_PARAMS, {
      symbol: "US100",
      nowEpochSeconds: BASE_NOW,
    });
    const c = rolledSim.cohorts[0];
    expect(c.tp2Time!).toBeGreaterThan(tp2Target);
    const tp2Leg = c.legs.find((l) => l.type === "tp2")!;
    expect(tp2Leg.note).toContain("Weekend/holiday roll");
  });

  it("fills initial SL intrabar with gap-down protection and ensures SL beats TP on same bar", () => {
    const closes = steadyWarmupPrices(230);
    // 230: dip 95 (< -1σ), 231: cross up 99 -> entry fills Open[232] = 99
    // 233: gap down open=42 (< 50% SL 49.5) while closing high at 112 (would cross +1σ!)
    // 234: stays at 80 (< -1σ) so no second entry triggers after the OHLC4=77.25 dip
    closes.push(95.0, 99.0, 99.0, 99.0, 80.0);
    const overrides: Record<number, Partial<Candle>> = {
      233: { open: 42.0, high: 115.0, low: 40.0, close: 112.0 },
    };
    const candles = makeDailyCandlesFromCloses(closes, {
      startIso: "2025-01-01",
      overrides,
    });

    const sim = simulateNorm200MeanReversion(
      candles,
      { ...DEFAULT_NORM200_PARAMS, slPct: 50 },
      { symbol: "XAGUSD", nowEpochSeconds: BASE_NOW }
    );
    expect(sim.cohorts).toHaveLength(1);
    const c = sim.cohorts[0];
    expect(c.status).toBe("closed_sl");
    const slLeg = c.legs.find((l) => l.type === "sl_initial")!;
    expect(slLeg.price).toBeCloseTo(42, 6);
    expect(slLeg.note).toContain("Gap fill");
    expect(slLeg.note).toContain("canceled TP1");
    expect(c.tp1Time).toBeNull();
  });

  it("moves SL to entry (breakeven) effective next bar after TP1 and cancels TP2/TP3 if hit", () => {
    const closes = steadyWarmupPrices(230);
    closes.push(95.0, 99.0, 99.5, 105.0, 108.0, 108.0, 108.0, 108.0, 108.0, 108.0);
    const candles = makeDailyCandlesFromCloses(closes, { startIso: "2025-01-01" });
    const baseSim = simulateNorm200MeanReversion(candles, DEFAULT_NORM200_PARAMS, {
      symbol: "US500",
      nowEpochSeconds: BASE_NOW,
    });
    expect(baseSim.cohorts).toHaveLength(1);
    const tp1Idx = baseSim.cohorts[0].tp1BarIndex!;
    const entryPrice = baseSim.cohorts[0].entryPrice;

    // On bar after TP1, drop low below entryPrice
    candles[tp1Idx + 1].low = entryPrice - 1.5;
    candles[tp1Idx + 1].open = entryPrice + 2;
    candles[tp1Idx + 1].close = entryPrice + 0.5;

    const beSim = simulateNorm200MeanReversion(candles, DEFAULT_NORM200_PARAMS, {
      symbol: "US500",
      nowEpochSeconds: BASE_NOW,
    });
    const c = beSim.cohorts[0];
    expect(c.status).toBe("closed_breakeven");
    const beLeg = c.legs.find((l) => l.type === "sl_breakeven")!;
    expect(beLeg.price).toBeCloseTo(entryPrice, 6);
    expect(beLeg.grossPnlDollars).toBeCloseTo(0, 6);
    expect(beLeg.note).toContain("canceled TP2 (+7d 25%)");
    expect(c.totalPnlDollars).toBeGreaterThan(0);
  });

  it("exits open pre-TP1 cohort via configurable time stop at Open[i+1]", () => {
    const closes = steadyWarmupPrices(230);
    // 230: dip 95, 231: cross up 99 -> entry fills Open[232] = 99; then stays flat at 99 (< +1σ)
    closes.push(95.0, 99.0, 99.0, 99.0, 99.0, 99.0, 99.0, 99.0, 99.0, 99.0, 99.0, 99.0, 99.0);
    const candles = makeDailyCandlesFromCloses(closes, {
      startIso: "2025-01-01",
      overrides: {
        241: { open: 97.25 },
      },
    });
    const sim = simulateNorm200MeanReversion(
      candles,
      { ...DEFAULT_NORM200_PARAMS, timeStopBars: 8, slPct: 50 },
      { symbol: "XAGUSD", nowEpochSeconds: BASE_NOW }
    );
    expect(sim.cohorts).toHaveLength(1);
    const c = sim.cohorts[0];
    expect(c.status).toBe("closed_time_stop");
    expect(c.exitBarIndex! - c.entryBarIndex).toBe(9);
    expect(c.legs.find((l) => l.type === "time_stop")?.price).toBeCloseTo(97.25, 6);
  });

  it("reports live entry_signal when -1σ upward cross occurs on the last closed bar", () => {
    const closes = steadyWarmupPrices(230);
    closes.push(95.0, 99.0);
    const candles = makeDailyCandlesFromCloses(closes, { startIso: "2025-01-01" });
    const sim = simulateNorm200MeanReversion(candles, DEFAULT_NORM200_PARAMS, {
      symbol: "XAUUSD",
      nowEpochSeconds: BASE_NOW,
    });
    expect(sim.status.code).toBe("entry_signal");
    expect(sim.status.entryPendingNextOpen).toBe(true);
    expect(sim.status.label).toBe("ENTRY NEXT OPEN");
  });

  it("propagates bar flags cleanly without altering simulated fills and preserves pre-startDate warm-up", () => {
    const closes = steadyWarmupPrices(230);
    closes.push(
      95.0, 99.0, 102.0, 105.0, 108.0,
      109, 109, 109, 109, 109, 109, 109, 109, 109, 109,
      109, 109, 109, 109, 109, 109, 109, 109, 109, 109
    );
    const unflagged = makeDailyCandlesFromCloses(closes, { startIso: "2025-01-01" });
    const flags: CandleFlag[] = ["roll_suspect"];
    const flagged = makeDailyCandlesFromCloses(closes, {
      startIso: "2025-01-01",
      overrides: { 232: { flags } },
    });

    const simClean = simulateNorm200MeanReversion(unflagged, DEFAULT_NORM200_PARAMS, {
      symbol: "XAUUSD",
      nowEpochSeconds: BASE_NOW,
    });
    const simFlagged = simulateNorm200MeanReversion(flagged, DEFAULT_NORM200_PARAMS, {
      symbol: "XAUUSD",
      nowEpochSeconds: BASE_NOW,
    });

    expect(simFlagged.cohorts).toHaveLength(1);
    expect(simFlagged.kpis.totalNetPnlDollars).toBeCloseTo(
      simClean.kpis.totalNetPnlDollars,
      8
    );
    expect(simFlagged.dataCaveats).toEqual(["roll_suspect"]);
    expect(simFlagged.flaggedCohortCount).toBe(1);
    expect(simFlagged.cohorts[0].hasFlaggedBar).toBe(true);

    // Setting startDate after the entry signal skips that cohort while preserving indicator warm-up
    const futureStartIso = new Date(
      (unflagged[232].time + 2 * DAY_SEC) * 1000
    )
      .toISOString()
      .slice(0, 10);
    const simLater = simulateNorm200MeanReversion(
      unflagged,
      { ...DEFAULT_NORM200_PARAMS, startDate: futureStartIso },
      { symbol: "XAUUSD", nowEpochSeconds: BASE_NOW }
    );
    expect(simLater.cohorts).toHaveLength(0);
  });

  it("records peak capital, drawdown %, exposure, and benchmark when initial SL hits on the entry bar", () => {
    const closes = steadyWarmupPrices(230);
    // 230: dip 95, 231: cross up 99 -> entry fills Open[232] = 100
    // 232: intraday crash Low=45 <= SL=50 on entry bar itself!
    closes.push(95.0, 99.0, 60.0);
    const candles = makeDailyCandlesFromCloses(closes, {
      startIso: "2025-01-01",
      overrides: {
        232: { open: 100.0, high: 101.0, low: 45.0, close: 60.0 },
      },
    });

    const sim = simulateNorm200MeanReversion(
      candles,
      { ...DEFAULT_NORM200_PARAMS, allocation: 1000, slPct: 50 },
      { symbol: "BTCUSD", nowEpochSeconds: BASE_NOW }
    );
    expect(sim.cohorts).toHaveLength(1);
    const c = sim.cohorts[0];
    expect(c.status).toBe("closed_sl");
    expect(c.entryBarIndex).toBe(232);
    expect(c.exitBarIndex).toBe(232);
    expect(c.totalPnlDollars).toBeCloseTo(-500, 6);

    expect(sim.kpis.maxConcurrentCohorts).toBe(1);
    expect(sim.kpis.peakCapitalDeployed).toBe(1000);
    expect(sim.kpis.returnOnPeakCapitalPct).toBeCloseTo(-50, 6);
    expect(sim.kpis.maxDrawdownDollars).toBeCloseTo(-500, 6);
    expect(sim.kpis.maxDrawdownPctOfPeakCapital).toBeCloseTo(-50, 6);
    expect(sim.kpis.exposureDays).toBe(1);
    expect(sim.kpis.benchmarkBuyHold.available).toBe(true);
    expect(sim.kpis.benchmarkBuyHold.capitalBasisDollars).toBe(1000);
  });
});
