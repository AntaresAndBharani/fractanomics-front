import { describe, expect, it } from "vitest";
import type { Candle, CandleFlag } from "../types/market";
import { computeRollingLogStats } from "../utils/bands";
import { epochSecondsToIsoDate, isoDateToEpochSeconds } from "../utils/format";
import {
  calculateIndexNormalization,
  computeIndicators,
} from "../utils/indicators";
import {
  NORM200_MEAN_REVERSION_STRATEGY,
  simulateNorm200MeanReversion,
} from "./norm200MeanReversion";
import { DEFAULT_NORM200_PARAMS, NORM200_PARAM_LIMITS } from "./types";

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

describe("Norm200 ±1σ Mean Reversion Strategy Engine", () => {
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

  it("enforces next-open entry fill, re-arm depth (< -1.5σ), overlapping cohorts, and simultaneous 100% mirror exit", () => {
    const closes = steadyWarmupPrices(230);
    // 230..233: dip #1 crosses up -1σ with Speed200 > Avg20 (opens Cohort #1)
    // 234..235: mild dip staying > -1.5σ then bouncing -> MUST be blocked by re-arm!
    // 236..239: deep dip < -1.5σ then bounce -> re-arms and opens overlapping Cohort #2!
    // 240..244: rally > +1σ (without waiting for +1.5σ prerequisite)
    // 245..255: pullback crosses down <= +1σ with Speed200 < Avg20 -> exits 100% of BOTH cohorts together!
    closes.push(
      95.0, 100.6, 99.8, 99.2, // 230..233: dip 1 & speed-confirmed cross up -1σ
      96.6, 98.8,              // 234..235: shallow wobble around -1σ (blocked by re-arm!)
      88.0, 86.0, 92.0, 99.0,  // 236..239: deep dip < -1.5σ + cross up -> opens Cohort #2!
      108.0, 108.0, 108.0, 108.0, 108.0, // 240..244: above +1σ
      99.5, 99.0, 99.0, 99.0, 99.0, 99.0 // 245..250: cross down <= +1σ & Speed200 < Avg20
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

    // Simultaneous 100% mirror exit at Open[k+1]
    expect(t1.status).toBe("closed_tp");
    expect(t2.status).toBe("closed_tp");
    expect(t1.exitTime).not.toBeNull();
    expect(t1.exitTime).toBe(t2.exitTime);
    expect(t1.remainingPct).toBe(0);
    expect(t2.remainingPct).toBe(0);
    expect(t1.legs).toHaveLength(2);
    expect(t1.legs[1].type).toBe("tp");
    expect(t1.legs[1].pctOfInitial).toBe(100);
    expect(t1.legs[1].price).toBeCloseTo(candles[t1.exitBarIndex!].open, 6);

    expect(sim.kpis.tpExitCount).toBe(2);
    expect(sim.kpis.overlappingCohorts).toBe(2);
    expect(sim.kpis.maxConcurrentCohorts).toBe(2);
    expect(sim.kpis.peakCapitalDeployed).toBe(2000);
    expect(sim.kpis.totalFeesDollars).toBeGreaterThan(0);
    expect(sim.kpis.benchmarkBuyHold.available).toBe(true);
    expect(sim.kpis.benchmarkBuyHold.capitalBasisDollars).toBe(2000);
    // Multi-entry Buy & Hold Profit accumulates both cohorts with 0.1% entry fee deducted
    const expectedQty = t1.initialQty + t2.initialQty;
    const expectedExit = candles[candles.length - 1].close;
    const expectedValue = expectedQty * expectedExit;
    const expectedFees = 2000 * 0.001;
    const expectedNet = expectedValue - 2000 - expectedFees;
    expect(sim.kpis.benchmarkBuyHoldProfit).toMatchObject({
      available: true,
      startIsoDate: t1.entryIsoDate,
      endIsoDate: epochSecondsToIsoDate(candles[candles.length - 1].time),
      entryCount: 2,
      totalInvestedDollars: 2000,
    });
    expect(sim.kpis.benchmarkBuyHoldProfit.totalQty).toBeCloseTo(expectedQty, 8);
    expect(sim.kpis.benchmarkBuyHoldProfit.avgEntryPrice!).toBeCloseTo(2000 / expectedQty, 8);
    expect(sim.kpis.benchmarkBuyHoldProfit.totalEntryFeesDollars).toBeCloseTo(expectedFees, 8);
    expect(sim.kpis.benchmarkBuyHoldProfit.currentValueDollars!).toBeCloseTo(expectedValue, 8);
    expect(sim.kpis.benchmarkBuyHoldProfit.netPnlDollars!).toBeCloseTo(expectedNet, 8);
    expect(sim.kpis.benchmarkBuyHoldProfit.returnPct!).toBeCloseTo(
      (expectedNet / 2000) * 100,
      8
    );
  });

  it("fills initial SL intrabar with gap-down protection and ensures SL beats pending mirror exit on same bar", () => {
    const closes = steadyWarmupPrices(230);
    // 230: dip 95 (< -1σ), 231: cross up 100.8 with Speed200 > Avg20 -> entry fills Open[232] = 100
    // 233: rally above +1σ
    // 234: cross down <= +1σ with Speed200 < Avg20 -> schedules pendingExit for bar 235
    // 235: gap down open=42 (< 50% SL 50) -> SL MUST beat pendingExit!
    closes.push(95.0, 100.8, 100.0, 108.0, 99.0, 99.0, 80.0);
    const overrides: Record<number, Partial<Candle>> = {
      235: { open: 42.0, high: 100.0, low: 40.0, close: 98.0 },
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
    expect(c.legs.find((l) => l.type === "tp")).toBeUndefined();
  });

  it("does NOT move SL to breakeven when z crosses above +1σ (single-leg mirror exit only)", () => {
    const closes = steadyWarmupPrices(230);
    closes.push(95.0, 100.8, 100.2, 108.0, 108.0, 108.0, 108.0, 108.0);
    const candles = makeDailyCandlesFromCloses(closes, { startIso: "2025-01-01" });
    // Dip slightly below entry (NOT below 50% initial SL) while z > +1σ
    candles[235].low = 95.0;
    candles[235].open = 107.0;
    candles[235].close = 108.0;

    const sim = simulateNorm200MeanReversion(candles, DEFAULT_NORM200_PARAMS, {
      symbol: "US500",
      nowEpochSeconds: BASE_NOW,
    });
    expect(sim.cohorts).toHaveLength(1);
    const c = sim.cohorts[0];
    expect(c.status).toBe("open");
    expect(c.stopPhase).toBe("initial");
    expect(c.activeStopPrice).toBeCloseTo(c.entryPrice * 0.5, 6);
    expect(c.remainingPct).toBe(100);
    expect(sim.status.label).toBe("OPEN ×1");
  });

  it("exits open cohort via configurable time stop at Open[i+1]", () => {
    const closes = steadyWarmupPrices(230);
    // 230: dip 95, 231: cross up 100.8 (Speed200 > Avg20) -> entry fills Open[232] = 99; then stays flat at 99
    closes.push(95.0, 100.8, 99.0, 99.0, 99.0, 99.0, 99.0, 99.0, 99.0, 99.0, 99.0, 99.0, 99.0);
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

  it("reports live entry_signal when -1σ upward cross and Speed200 > Avg20 occur on the last closed bar", () => {
    const closes = steadyWarmupPrices(230);
    closes.push(95.0, 100.8);
    const candles = makeDailyCandlesFromCloses(closes, { startIso: "2025-01-01" });
    const sim = simulateNorm200MeanReversion(candles, DEFAULT_NORM200_PARAMS, {
      symbol: "XAUUSD",
      nowEpochSeconds: BASE_NOW,
    });
    expect(sim.status.code).toBe("entry_signal");
    expect(sim.status.entryPendingNextOpen).toBe(true);
    expect(sim.status.awaitingSpeed).toBe(false);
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
    // 230: dip 95, 231: cross up 100.8 (Speed200 > Avg20) -> entry fills Open[232] = 100
    // 232: intraday crash Low=45 <= SL=50 on entry bar itself!
    closes.push(95.0, 100.8, 60.0);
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
    // Single-entry Buy & Hold Profit matches Buy & Hold Bench at 0% fee even when SL hits on entry bar
    expect(sim.kpis.benchmarkBuyHoldProfit.available).toBe(true);
    expect(sim.kpis.benchmarkBuyHoldProfit.entryCount).toBe(1);
    expect(sim.kpis.benchmarkBuyHoldProfit.totalQty).toBeCloseTo(c.initialQty, 8);
    expect(sim.kpis.benchmarkBuyHoldProfit.avgEntryPrice!).toBeCloseTo(c.entryPrice, 8);
    expect(sim.kpis.benchmarkBuyHoldProfit.totalEntryFeesDollars).toBe(0);
    expect(sim.kpis.benchmarkBuyHoldProfit.netPnlDollars!).toBeCloseTo(
      sim.kpis.benchmarkBuyHold.netPnlDollars!,
      8
    );
    expect(sim.kpis.benchmarkBuyHoldProfit.returnPct!).toBeCloseTo(
      sim.kpis.benchmarkBuyHold.returnPct!,
      8
    );
  });

  it("enters awaiting_speed on -1σ cross when Speed200 <= Avg20 and confirms at Open[k+1] with indicator-reuse parity", () => {
    // On [95, 99], bar 231 crosses -1σ while Speed200 <= Avg20 -> status is awaiting_speed
    const waitingCloses = [...steadyWarmupPrices(230), 95.0, 99.0];
    const waitingCandles = makeDailyCandlesFromCloses(waitingCloses, {
      startIso: "2025-01-01",
    });
    const waitingSim = simulateNorm200MeanReversion(
      waitingCandles,
      DEFAULT_NORM200_PARAMS,
      { symbol: "US500", nowEpochSeconds: BASE_NOW }
    );
    expect(waitingSim.cohorts).toHaveLength(0);
    expect(waitingSim.status.code).toBe("awaiting_speed");
    expect(waitingSim.status.label).toBe("WAIT SPEED200");
    expect(waitingSim.status.awaitingSpeed).toBe(true);
    expect(waitingSim.status.armed).toBe(true);
    expect(waitingSim.normCrossovers.at(-1)?.kind).toBe("cross_up_lower_1s");
    expect(waitingSim.normCrossovers.at(-1)?.triggeredEntry).toBe(false);

    // Next bar bounces to 100.8 -> Speed200 > Avg20 confirms at bar 232, filling Open[233]
    const confirmedCloses = [...waitingCloses, 100.8, 101.5];
    const confirmedCandles = makeDailyCandlesFromCloses(confirmedCloses, {
      startIso: "2025-01-01",
      overrides: { 233: { open: 101.25 } },
    });
    const precomputed = computeIndicators(confirmedCandles);
    const simDirect = simulateNorm200MeanReversion(
      confirmedCandles,
      DEFAULT_NORM200_PARAMS,
      { symbol: "US500", nowEpochSeconds: BASE_NOW }
    );
    const simReused = simulateNorm200MeanReversion(
      confirmedCandles,
      DEFAULT_NORM200_PARAMS,
      { symbol: "US500", nowEpochSeconds: BASE_NOW, indicators: precomputed }
    );

    expect(simDirect.cohorts).toHaveLength(1);
    expect(simDirect.cohorts[0].entrySignalBarIndex).toBe(232);
    expect(simDirect.cohorts[0].entryBarIndex).toBe(233);
    expect(simDirect.cohorts[0].entryPrice).toBeCloseTo(101.25, 6);
    expect(simDirect.cohorts[0].legs[0].triggerReason).toContain("-> Speed200 > Avg20");
    expect(simDirect.normCrossovers.find((c) => c.kind === "cross_up_lower_1s")?.triggeredEntry).toBe(false);
    expect(simReused.cohorts).toEqual(simDirect.cohorts);
    expect(simReused.status).toEqual(simDirect.status);
  });

  it("invalidates awaiting_speed on drop below -1σ (even on same-bar speed turn) and stays armed without needing -1.5σ", () => {
    const closes = steadyWarmupPrices(230);
    // 230=95.0 (< -1σ), 231=99.0 (cross up -1σ -> awaiting_speed),
    // 232=96.8 (-1.5σ < z < -1.0σ -> invalidates without hitting reArmDepth!),
    // 233=100.8 (recovers > -1σ with Speed200 > Avg20 -> MUST enter because armed remained true).
    closes.push(95.0, 99.0, 96.8, 100.8, 101.0);
    const candles = makeDailyCandlesFromCloses(closes, { startIso: "2025-01-01" });
    const zMap = getZScores(candles);
    expect(zMap.get(candles[232].time)!).toBeLessThan(-1);
    expect(zMap.get(candles[232].time)!).toBeGreaterThan(-1.5);

    const sim = simulateNorm200MeanReversion(candles, DEFAULT_NORM200_PARAMS, {
      symbol: "XAGUSD",
      nowEpochSeconds: BASE_NOW,
    });
    expect(sim.cohorts).toHaveLength(1);
    expect(sim.cohorts[0].entrySignalBarIndex).toBe(233);
    expect(sim.cohorts[0].entryBarIndex).toBe(234);

    // Same-bar tie-breaker: dropping bar[32]=75 makes Speed200 > Avg20 true on bar 232,
    // while bar 232 closes at 95.0 (z < -1σ). Invalidation MUST beat confirmation.
    const tieCloses = steadyWarmupPrices(230);
    tieCloses[32] = 75.0;
    tieCloses.push(95.0, 99.0, 95.0);
    const tieCandlesStop = makeDailyCandlesFromCloses(tieCloses, {
      startIso: "2025-01-01",
    });
    const simCancelled = simulateNorm200MeanReversion(
      tieCandlesStop,
      DEFAULT_NORM200_PARAMS,
      { symbol: "US500", nowEpochSeconds: BASE_NOW }
    );
    expect(simCancelled.cohorts).toHaveLength(0);
    expect(simCancelled.status.code).toBe("primed");
    expect(simCancelled.status.armed).toBe(true);
    expect(simCancelled.status.awaitingSpeed).toBe(false);
  });

  it("invalidates awaiting_speed when crossing >= +1σ before Speed200 > Avg20 and then dropping < +1σ while preserving armed = true", () => {
    const closes = steadyWarmupPrices(230);
    // Warmup lookback control: bar 52 high (120) keeps Speed200 <= Avg20 when bar 252 hits >= +1σ;
    // bar 53 low (75) flips Speed200 > Avg20 ON bar 253 when bar 253 drops < +1σ (same-bar tie-breaker!).
    closes[52] = 120.0;
    closes[53] = 75.0;
    for (let k = 0; k < 20; k++) {
      closes.push(118.0); // 230..249 builds elevated positive SpeedAvg20 (~+0.09)
    }
    closes.push(95.0);  // 250: dip < -1σ
    closes.push(108.0); // 251: crosses up -1σ with Speed200 <= Avg20 -> awaiting_speed
    closes.push(118.0); // 252: >= +1σ while Speed200 <= Avg20 -> touchedUpper1s = true
    closes.push(109.0); // 253: drops < +1σ WHILE Speed200 > Avg20 flips true -> INVALIDATED!
    const candles = makeDailyCandlesFromCloses(closes, { startIso: "2025-01-01" });

    const zMap = getZScores(candles);
    expect(zMap.get(candles[251].time)!).toBeGreaterThanOrEqual(-1);
    expect(zMap.get(candles[252].time)!).toBeGreaterThanOrEqual(1);
    expect(zMap.get(candles[253].time)!).toBeLessThan(1);
    expect(zMap.get(candles[253].time)!).toBeGreaterThan(-1);

    const simMid = simulateNorm200MeanReversion(candles, DEFAULT_NORM200_PARAMS, {
      symbol: "US500",
      nowEpochSeconds: BASE_NOW,
    });
    expect(simMid.cohorts).toHaveLength(0);
    expect(simMid.status.code).toBe("flat");
    expect(simMid.status.awaitingSpeed).toBe(false);
    expect(simMid.status.armed).toBe(true);

    // Even if Speed200 > Avg20 persists on following bars, cancelled setup stays inactive
    const postSpikeCandles = makeDailyCandlesFromCloses([...closes, 118.0, 120.0], {
      startIso: "2025-01-01",
    });
    const simPost = simulateNorm200MeanReversion(
      postSpikeCandles,
      DEFAULT_NORM200_PARAMS,
      { symbol: "US500", nowEpochSeconds: BASE_NOW }
    );
    expect(simPost.cohorts).toHaveLength(0);

    // Subsequent shallow dip (< -1σ, > -1.5σ) then recovery with Speed200 > Avg20 still enters (armed preserved!)
    const shallowDipCandles = makeDailyCandlesFromCloses(
      [...closes, 99.0, 118.0, 120.0],
      { startIso: "2025-01-01" }
    );
    const zShallow = getZScores(shallowDipCandles);
    const dipZ = zShallow.get(shallowDipCandles[254].time)!;
    expect(dipZ).toBeLessThan(-1);
    expect(dipZ).toBeGreaterThan(-1.5);

    const simReentered = simulateNorm200MeanReversion(
      shallowDipCandles,
      DEFAULT_NORM200_PARAMS,
      { symbol: "US500", nowEpochSeconds: BASE_NOW }
    );
    expect(simReentered.cohorts).toHaveLength(1);
    expect(simReentered.cohorts[0].entrySignalBarIndex).toBe(255);
  });

  it("allows valid entry when Speed200 > Avg20 confirms while >= +1σ and triggers mirror exit only on a future +1σ cross-down with Speed200 < Avg20", () => {
    const closes = steadyWarmupPrices(230);
    closes.push(
      95.0,  // 230: < -1σ
      99.0,  // 231: cross up -1σ, awaiting_speed
      105.0, // 232: >= +1σ AND Speed200 > Avg20 -> valid entry!
      108.0, // 233: entry fills Open[233]=108 (stays >= +1σ)
      99.5,  // 234: crosses down <= +1σ
      99.0,  // 235: stays <= +1σ
      99.0,  // 236
      99.0,  // 237
      99.0,  // 238
      99.0   // 239
    );
    const candles = makeDailyCandlesFromCloses(closes, { startIso: "2025-01-01" });
    const zMap = getZScores(candles);
    expect(zMap.get(candles[232].time)!).toBeGreaterThanOrEqual(1);
    expect(zMap.get(candles[233].time)!).toBeGreaterThan(1);
    expect(zMap.get(candles[234].time)!).toBeLessThanOrEqual(1);

    const sim = simulateNorm200MeanReversion(candles, DEFAULT_NORM200_PARAMS, {
      symbol: "XAUUSD",
      nowEpochSeconds: BASE_NOW,
    });
    expect(sim.cohorts).toHaveLength(1);
    const c = sim.cohorts[0];
    expect(c.entrySignalBarIndex).toBe(232);
    expect(c.entryBarIndex).toBe(233);
    expect(c.status).toBe("closed_tp");
    expect(c.exitBarIndex).toBeGreaterThan(234);
    expect(c.legs).toHaveLength(2);
    expect(c.legs[1].type).toBe("tp");
    expect(c.legs[1].pctOfInitial).toBe(100);
  });

  it("handles awaitingExitSpeed (WAIT EXIT SPD), delayed confirmation, > +1σ invalidation, and EXIT NEXT OPEN status", () => {
    const base = steadyWarmupPrices(230);
    // Warmup control: bar 34..36 high/low keeps Speed200 >= Avg20 during cross-down on bar 234
    base.push(
      95.0,  // 230: dip < -1σ
      100.8, // 231: cross up -1σ with Speed200 > Avg20 -> pending entry
      101.0, // 232: entry fills Open[232]
      106.0, // 233: rally > +1σ
      101.0  // 234: pullback <= +1σ (cross down!) while checking speed
    );
    // Force Speed200 >= Avg20 on bar 234 by dropping bar 34 (SMA200 rises when bar 34 drops off)
    base[34] = 75.0;
    const waitCandles = makeDailyCandlesFromCloses(base, {
      startIso: "2025-01-01",
      overrides: { 234: { flags: ["roll_suspect"] } },
    });
    const waitSim = simulateNorm200MeanReversion(waitCandles, DEFAULT_NORM200_PARAMS, {
      symbol: "US500",
      nowEpochSeconds: BASE_NOW,
    });
    expect(waitSim.cohorts).toHaveLength(1);
    expect(waitSim.cohorts[0].status).toBe("open");
    expect(waitSim.status.code).toBe("open");
    expect(waitSim.status.awaitingExitSpeed).toBe(true);
    expect(waitSim.status.exitPendingNextOpen).toBe(false);
    expect(waitSim.status.label).toBe("OPEN ×1 • WAIT EXIT SPD");

    // Branch A: Bounce back > +1σ on bar 235 -> invalidates awaitingExitSpeed; cohort stays open
    const invalidatedCandles = makeDailyCandlesFromCloses([...base, 108.0], {
      startIso: "2025-01-01",
      overrides: { 234: { flags: ["roll_suspect"] } },
    });
    const zInv = getZScores(invalidatedCandles);
    expect(zInv.get(invalidatedCandles[235].time)!).toBeGreaterThan(1);
    const invSim = simulateNorm200MeanReversion(invalidatedCandles, DEFAULT_NORM200_PARAMS, {
      symbol: "US500",
      nowEpochSeconds: BASE_NOW,
    });
    expect(invSim.cohorts[0].status).toBe("open");
    expect(invSim.status.awaitingExitSpeed).toBe(false);
    expect(invSim.status.exitPendingNextOpen).toBe(false);
    expect(invSim.status.label).toBe("OPEN ×1");

    // Branch B: Stay <= +1σ on bar 235 while bar 35 is high (135) -> Speed200 < Avg20 confirms!
    const confirmCloses = [...base, 100.5];
    confirmCloses[35] = 135.0;
    const confirmCandles = makeDailyCandlesFromCloses(confirmCloses, {
      startIso: "2025-01-01",
      overrides: { 234: { flags: ["roll_suspect"] } },
    });
    const pendingSim = simulateNorm200MeanReversion(confirmCandles, DEFAULT_NORM200_PARAMS, {
      symbol: "US500",
      nowEpochSeconds: BASE_NOW,
    });
    expect(pendingSim.cohorts[0].status).toBe("open");
    expect(pendingSim.status.awaitingExitSpeed).toBe(false);
    expect(pendingSim.status.exitPendingNextOpen).toBe(true);
    expect(pendingSim.status.label).toBe("OPEN ×1 • EXIT NEXT OPEN");

    // Next bar executes the delayed mirror exit at Open[236] and merges cross-bar flags
    const filledCandles = makeDailyCandlesFromCloses([...confirmCloses, 102.0], {
      startIso: "2025-01-01",
      overrides: {
        234: { flags: ["roll_suspect"] },
        236: { open: 101.75 },
      },
    });
    const filledSim = simulateNorm200MeanReversion(filledCandles, DEFAULT_NORM200_PARAMS, {
      symbol: "US500",
      nowEpochSeconds: BASE_NOW,
    });
    expect(filledSim.cohorts[0].status).toBe("closed_tp");
    expect(filledSim.cohorts[0].exitBarIndex).toBe(236);
    expect(filledSim.cohorts[0].legs[1].price).toBeCloseTo(101.75, 6);
    expect(filledSim.cohorts[0].legs[1].triggerReason).toContain("-> Speed200 < Avg20");
    expect(filledSim.cohorts[0].hasFlaggedBar).toBe(true);
  });

  it("invalidates awaitingExitSpeed on <= -1σ -> > -1σ bounce before Speed200 < Avg20", () => {
    const closes = steadyWarmupPrices(230);
    closes.push(
      95.0,  // 230: dip < -1σ
      100.8, // 231: cross up -1σ
      101.0, // 232: entry fills
      106.0, // 233: > +1σ
      101.0, // 234: cross down <= +1σ while Speed200 >= Avg20 -> awaitingExitSpeed
      94.0,  // 235: touches <= -1σ while Speed200 >= Avg20 -> touchedLower1s = true
      99.5   // 236: bounces > -1σ (<= +1σ) while Speed200 < Avg20 turns true -> INVALIDATED!
    );
    closes[34] = 75.0;
    closes[35] = 75.0;
    closes[36] = 135.0;
    const candles = makeDailyCandlesFromCloses(closes, { startIso: "2025-01-01" });
    const zMap = getZScores(candles);
    expect(zMap.get(candles[234].time)!).toBeLessThanOrEqual(1);
    expect(zMap.get(candles[235].time)!).toBeLessThanOrEqual(-1);
    expect(zMap.get(candles[236].time)!).toBeGreaterThan(-1);
    expect(zMap.get(candles[236].time)!).toBeLessThanOrEqual(1);

    const sim = simulateNorm200MeanReversion(candles, DEFAULT_NORM200_PARAMS, {
      symbol: "US500",
      nowEpochSeconds: BASE_NOW,
    });
    expect(sim.cohorts[0].status).toBe("open");
    expect(sim.status.awaitingExitSpeed).toBe(false);
    expect(sim.status.exitPendingNextOpen).toBe(false);
  });

  it("reports OPEN ×1 • WAIT SPEED when holding an open cohort and a re-armed -1σ setup awaits speed", () => {
    const closes = steadyWarmupPrices(230);
    closes.push(
      95.0, 100.8, 100.8, // 230..232: opens Cohort #1 at bar 232
      86.0,               // 233: single deep dip < -1.5σ -> re-arms!
      97.0                // 234: crosses up -1σ with Speed200 (-0.0159) <= Avg20 (-0.0051) -> awaits speed while Cohort #1 is open!
    );
    const candles = makeDailyCandlesFromCloses(closes, { startIso: "2025-01-01" });
    const sim = simulateNorm200MeanReversion(
      candles,
      { ...DEFAULT_NORM200_PARAMS, slPct: 50 },
      { symbol: "US100", nowEpochSeconds: BASE_NOW }
    );
    expect(sim.cohorts).toHaveLength(1);
    expect(sim.status.code).toBe("open");
    expect(sim.status.label).toBe("OPEN ×1 • WAIT SPEED");
    expect(sim.status.awaitingSpeed).toBe(true);
  });

  it("does not leak an awaiting_speed setup across params.startDate boundary", () => {
    const closes = [...steadyWarmupPrices(230), 95.0, 99.0, 101.0, 102.0];
    const candles = makeDailyCandlesFromCloses(closes, { startIso: "2025-01-01" });
    // Bar 231 (99.0) entered awaiting_speed; set startDate to bar 232 (101.0)
    const startAfterCrossIso = new Date(candles[232].time * 1000)
      .toISOString()
      .slice(0, 10);
    const sim = simulateNorm200MeanReversion(
      candles,
      { ...DEFAULT_NORM200_PARAMS, startDate: startAfterCrossIso },
      { symbol: "XAUUSD", nowEpochSeconds: BASE_NOW }
    );
    expect(sim.cohorts).toHaveLength(0);
    expect(sim.status.awaitingSpeed).toBe(false);
  });

  it("bounds entry signals to [windowStartDate, windowEndDate] while preserving warmup and closing open cohorts at bar close", () => {
    const closes = steadyWarmupPrices(230);
    closes.push(
      95.0, // 230: dip < -1σ
      100.8, // 231: crosses up -1σ with Speed200 > Avg20 -> pending entry
      100.8, // 232: Cohort #1 enters @ 100.8 Open
      101.2, // 233: still pre-exit
      104.5, // 234: if NOT liquidated earlier, keeps rising
      105.0, // 235
      106.0 // 236
    );
    const candles = makeDailyCandlesFromCloses(closes, {
      startIso: "2025-01-01",
      overrides: {
        233: { open: 101.0, high: 101.4, low: 100.6, close: 102.8 },
      },
    });
    const entrySignalIso = new Date(candles[231].time * 1000).toISOString().slice(0, 10);
    const entryFillIso = new Date(candles[232].time * 1000).toISOString().slice(0, 10);
    const closeIso = new Date(candles[233].time * 1000).toISOString().slice(0, 10);

    // Window starting AFTER signal bar (231) ignores Cohort #1
    const afterSignalSim = simulateNorm200MeanReversion(candles, DEFAULT_NORM200_PARAMS, {
      symbol: "US500",
      nowEpochSeconds: BASE_NOW,
      windowStartDate: entryFillIso,
      includeDailySeries: true,
    });
    expect(afterSignalSim.cohorts).toHaveLength(0);
    expect(afterSignalSim.dailySeries?.length).toBeGreaterThan(0);
    expect(afterSignalSim.dailySeries?.[0].isoDate).toBe(entryFillIso);

    // Window including signal bar (231) and closing at bar 233 liquidates @ 102.8 with fee and flat status
    const closedSim = simulateNorm200MeanReversion(
      candles,
      { ...DEFAULT_NORM200_PARAMS, allocation: 1000, feePct: 0.1, slPct: 50 },
      {
        symbol: "US500",
        nowEpochSeconds: BASE_NOW,
        windowStartDate: entrySignalIso,
        windowEndDate: closeIso,
        liquidateOnWindowEnd: true,
        includeDailySeries: true,
      }
    );
    expect(closedSim.cohorts).toHaveLength(1);
    const liquidated = closedSim.cohorts[0];
    expect(liquidated.status).toBe("closed_portfolio_exit");
    expect(liquidated.exitIsoDate).toBe(closeIso);
    expect(liquidated.remainingPct).toBe(0);
    const exitLeg = liquidated.legs.find((l) => l.type === "portfolio_exit");
    expect(exitLeg).toBeDefined();
    expect(exitLeg?.price).toBeCloseTo(102.8, 6);
    expect(exitLeg?.feeDollars).toBeGreaterThan(0);
    expect(closedSim.status.code).toBe("flat");
    expect(closedSim.kpis.openCohorts).toBe(0);
    expect(closedSim.kpis.benchmarkBuyHold.endIsoDate).toBe(closeIso);
    expect(closedSim.dailySeries?.at(-1)?.isoDate).toBe(closeIso);
    expect(closedSim.dailySeries?.at(-1)?.openCohortCount).toBe(0);
  });

  it("keeps intraday liquidationPriceOverride immutable even after future closed bars land on windowEndDate", () => {
    const closes = steadyWarmupPrices(230);
    closes.push(
      95.0, // 230
      100.8, // 231: signal
      100.8 // 232: entry @ 100.8 Open
    );
    const candlesDay1 = makeDailyCandlesFromCloses(closes, { startIso: "2025-01-01" });
    const startIso = new Date(candlesDay1[231].time * 1000).toISOString().slice(0, 10);
    const removalDayEpoch = candlesDay1[232].time + DAY_SEC;
    const removalIso = new Date(removalDayEpoch * 1000).toISOString().slice(0, 10);
    const simBeforeClose = simulateNorm200MeanReversion(
      candlesDay1,
      { ...DEFAULT_NORM200_PARAMS, allocation: 1000, feePct: 0.1, slPct: 50 },
      {
        symbol: "BTCUSD",
        nowEpochSeconds: removalDayEpoch + DAY_SEC * 5,
        windowStartDate: startIso,
        windowEndDate: removalIso,
        liquidateOnWindowEnd: true,
        liquidationPriceOverride: 107.5,
        includeDailySeries: true,
      }
    );

    // Later, bar 233 (on removalIso) closes sharply down to 50.0 (would trigger SL if evaluated!)
    const candlesNextDay = makeDailyCandlesFromCloses([...closes, 50.0], {
      startIso: "2025-01-01",
    });
    const simAfterBarArrives = simulateNorm200MeanReversion(
      candlesNextDay,
      { ...DEFAULT_NORM200_PARAMS, allocation: 1000, feePct: 0.1, slPct: 50 },
      {
        symbol: "BTCUSD",
        nowEpochSeconds: removalDayEpoch + DAY_SEC * 5,
        windowStartDate: startIso,
        windowEndDate: removalIso,
        liquidateOnWindowEnd: true,
        liquidationPriceOverride: 107.5,
        includeDailySeries: true,
      }
    );

    expect(simBeforeClose.cohorts).toHaveLength(1);
    expect(simBeforeClose.cohorts[0].status).toBe("closed_portfolio_exit");
    expect(simBeforeClose.cohorts[0].exitIsoDate).toBe(removalIso);
    expect(simBeforeClose.kpis.realizedPnlDollars).toBeCloseTo(
      simAfterBarArrives.kpis.realizedPnlDollars,
      8
    );
    expect(simAfterBarArrives.cohorts[0].status).toBe("closed_portfolio_exit");
    expect(simAfterBarArrives.dailySeries?.at(-1)).toMatchObject({
      isoDate: removalIso,
      openCohortCount: 0,
      unrealizedPnl: 0,
    });
  });

  it("returns empty evaluated state safely when windowEndDate precedes all closed candles", () => {
    const candles = makeDailyCandlesFromCloses(steadyWarmupPrices(230), {
      startIso: "2025-01-01",
    });
    const sim = simulateNorm200MeanReversion(candles, DEFAULT_NORM200_PARAMS, {
      symbol: "XAGUSD",
      nowEpochSeconds: BASE_NOW,
      windowStartDate: "2024-01-01",
      windowEndDate: "2024-12-31",
      liquidateOnWindowEnd: true,
      includeDailySeries: true,
    });
    expect(sim.insufficientHistory).toBe(false);
    expect(sim.cohorts).toHaveLength(0);
    expect(sim.dailySeries).toEqual([]);
    expect(sim.kpis.benchmarkBuyHoldProfit).toEqual({
      available: false,
      startIsoDate: null,
      endIsoDate: null,
      entryCount: 0,
      totalQty: 0,
      avgEntryPrice: null,
      exitPrice: null,
      totalInvestedDollars: 0,
      totalEntryFeesDollars: 0,
      currentValueDollars: null,
      netPnlDollars: null,
      returnPct: null,
    });
  });

  it("excludes unexecuted trailing ENTRY NEXT OPEN signals from Buy & Hold Profit", () => {
    // 230: dip 95, 231: cross up 100.8 (Speed200 > Avg20) on last closed bar -> pending entry, 0 cohorts
    const closes = [...steadyWarmupPrices(230), 95.0, 100.8];
    const candles = makeDailyCandlesFromCloses(closes, { startIso: "2025-01-01" });
    const sim = simulateNorm200MeanReversion(candles, DEFAULT_NORM200_PARAMS, {
      symbol: "US500",
      nowEpochSeconds: BASE_NOW,
    });
    expect(sim.status.entryPendingNextOpen).toBe(true);
    expect(sim.cohorts).toHaveLength(0);
    expect(sim.kpis.benchmarkBuyHoldProfit.available).toBe(false);
    expect(sim.kpis.benchmarkBuyHoldProfit.entryCount).toBe(0);
  });

  it("returns unavailable Buy & Hold Profit when closing bar price is non-positive", () => {
    const closes = steadyWarmupPrices(230);
    closes.push(95.0, 100.8, 101.0);
    const candles = makeDailyCandlesFromCloses(closes, {
      startIso: "2025-01-01",
      overrides: {
        232: { open: 100.0, high: 101.0, low: 0, close: 0 },
      },
    });
    const sim = simulateNorm200MeanReversion(candles, DEFAULT_NORM200_PARAMS, {
      symbol: "US500",
      nowEpochSeconds: BASE_NOW,
    });
    expect(sim.cohorts).toHaveLength(1);
    expect(sim.kpis.benchmarkBuyHoldProfit.available).toBe(false);
    expect(sim.kpis.benchmarkBuyHoldProfit.entryCount).toBe(0);
  });

  it("anchors Buy & Hold Profit endIsoDate to windowEndDate when windowed", () => {
    const closes = steadyWarmupPrices(230);
    closes.push(95.0, 100.8, 102.0, 105.0, 108.0, 110.0);
    const candles = makeDailyCandlesFromCloses(closes, { startIso: "2025-01-01" });
    const windowEndIso = epochSecondsToIsoDate(candles[233].time);
    const sim = simulateNorm200MeanReversion(
      candles,
      { ...DEFAULT_NORM200_PARAMS, allocation: 1000, feePct: 0.25 },
      {
        symbol: "US500",
        nowEpochSeconds: BASE_NOW,
        windowEndDate: windowEndIso,
      }
    );
    expect(sim.kpis.benchmarkBuyHoldProfit.available).toBe(true);
    expect(sim.kpis.benchmarkBuyHoldProfit.endIsoDate).toBe(windowEndIso);
    expect(sim.kpis.benchmarkBuyHoldProfit.exitPrice).toBeCloseTo(candles[233].close, 8);
    expect(sim.kpis.benchmarkBuyHoldProfit.totalEntryFeesDollars).toBeCloseTo(2.5, 8);
  });

  it("exposes $100 default per-trade allocation, step=10, and [$100, $500, $1000, $5000] presets", () => {
    expect(DEFAULT_NORM200_PARAMS.allocation).toBe(100);
    expect(NORM200_PARAM_LIMITS.allocation.step).toBe(10);
    const allocField = NORM200_MEAN_REVERSION_STRATEGY.paramFields.find(
      (f) => f.key === "allocation"
    );
    expect(allocField?.presets).toEqual([100, 500, 1000, 5000]);
    expect(allocField?.defaultValue).toBe(100);
  });
});
