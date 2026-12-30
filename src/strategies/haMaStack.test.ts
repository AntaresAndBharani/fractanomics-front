import { describe, expect, it } from "vitest";
import golden from "./__fixtures__/ha_ma_golden.json";
import { HA_MA_STACK_STRATEGY, resampleDailyToMonthly, simulateHaMaStack } from "./haMaStack";
import { STRATEGIES, getStrategyById } from "./registry";
import type { Candle } from "../types/market";

describe("Monthly HA + MA Stack (ha_ma_1m)", () => {
  it("is registered in STRATEGIES alongside norm200_1s", () => {
    expect(STRATEGIES.map((s) => s.id)).toEqual(["norm200_1s", "ha_ma_1m"]);
    const def = getStrategyById("ha_ma_1m");
    expect(def?.name).toBe("Monthly HA + MA Stack");
    expect(def?.shortName).toBe("HA MA 1M");
    expect(def?.paramFields.some((f) => f.key === "reArmDepth")).toBe(false);
    expect(HA_MA_STACK_STRATEGY.id).toBe("ha_ma_1m");
  });

  it("matches Python backend golden fixture bit-for-bit on signal/entry/exit", () => {
    const bars: Candle[] = golden.bars.map((b) => ({
      ...b,
      volume: 0,
    }));
    const sim = simulateHaMaStack(
      bars,
      {
        allocation: golden.params.allocation,
        feePct: golden.params.fee_pct,
        slPct: golden.params.sl_pct,
        timeStopBars: golden.params.time_stop_bars,
      },
      {
        symbol: "GOLDEN",
        nowEpochSeconds: golden.now_epoch_seconds,
        includeDailySeries: true,
      }
    );

    expect(sim.insufficientHistory).toBe(false);
    expect(sim.maStackOverlay?.sma21.length).toBeGreaterThan(0);
    expect(sim.maStackOverlay?.sma200.length).toBeGreaterThan(0);
    expect(sim.dailySeries?.length).toBe(bars.length);

    const actual = sim.cohorts.map((c) => ({
      strategy_id: "ha_ma_1m",
      entry_kind: "executed",
      signal_date: c.entrySignalIsoDate,
      entry_date: c.entryIsoDate,
      entry_price: Number(c.entryPrice.toFixed(6)),
      trade_status: c.status,
      exit_date: c.exitIsoDate,
      exit_price:
        c.legs.find((l) => l.type !== "entry")?.price != null
          ? Number(c.legs.find((l) => l.type !== "entry")!.price!.toFixed(6))
          : null,
    }));

    expect(actual).toEqual(golden.expected_entries);
  });

  it("treats exact-float doji monthly HA candles as neutral", () => {
    const flatBars: Candle[] = [];
    const start = Date.UTC(2024, 0, 2) / 1000;
    for (let i = 0; i < 300; i++) {
      const t = start + i * 86_400;
      flatBars.push({ time: t, open: 100, high: 100, low: 100, close: 100, volume: 0 });
    }
    const { monthlyHa } = resampleDailyToMonthly(flatBars);
    expect(monthlyHa.length).toBeGreaterThan(5);
    expect(monthlyHa.every((m) => m.color === "neutral")).toBe(true);
    const sim = simulateHaMaStack(flatBars, undefined, { nowEpochSeconds: start + 350 * 86_400 });
    expect(sim.cohorts).toHaveLength(0);
  });

  it("does not trigger on an in-progress current month (zero lookahead)", () => {
    const bars: Candle[] = [];
    const start = Date.UTC(2024, 0, 2);
    const end = Date.UTC(2025, 5, 15);
    for (let ms = start; ms <= end; ms += 86_400_000) {
      const dt = new Date(ms);
      if (dt.getUTCDay() === 0 || dt.getUTCDay() === 6) continue;
      let close = 100;
      if (ms >= Date.UTC(2025, 0, 1) && ms < Date.UTC(2025, 5, 1)) {
        close = Math.max(60, 100 - ((ms - Date.UTC(2025, 0, 1)) / 86_400_000) * 0.25);
      } else if (ms >= Date.UTC(2025, 5, 1)) {
        close = 140 + ((ms - Date.UTC(2025, 5, 1)) / 86_400_000) * 2.0;
      }
      bars.push({
        time: Math.floor(ms / 1000),
        open: close * 0.995,
        high: close * 1.005,
        low: close * 0.995,
        close,
        volume: 0,
      });
    }
    const sim = simulateHaMaStack(bars, undefined, {
      nowEpochSeconds: Math.floor(Date.UTC(2025, 5, 16) / 1000),
    });
    expect(sim.cohorts).toHaveLength(0);
    expect(sim.status.entryPendingNextOpen).toBe(false);
  });
});
