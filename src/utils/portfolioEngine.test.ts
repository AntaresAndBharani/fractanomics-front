import { describe, expect, it } from "vitest";
import type { Candle } from "../types/market";
import type { PortfolioDocument } from "../types/portfolio";
import { isoDateToEpochSeconds } from "./format";
import {
  computePortfolioAnalytics,
  getMinAllowedStartDate,
  normalizePortfolioStrategyParams,
  parsePortfolioDocumentWire,
  toPortfolioDocumentWire,
  validatePortfolioIntervalsInvariant,
} from "./portfolioEngine";

const DAY_SEC = 86_400;

function makeCandles(
  closes: readonly number[],
  options: { startIso: string; skipWeekends?: boolean }
): Candle[] {
  let cursor = isoDateToEpochSeconds(options.startIso);
  const out: Candle[] = [];
  for (const c of closes) {
    if (options.skipWeekends) {
      while (true) {
        const day = new Date(cursor * 1000).getUTCDay();
        if (day !== 0 && day !== 6) break;
        cursor += DAY_SEC;
      }
    }
    out.push({
      time: cursor,
      open: c,
      high: c * 1.004,
      low: c * 0.996,
      close: c,
      volume: 5000,
    });
    cursor += DAY_SEC;
  }
  return out;
}

function steadyWarmup(count = 230): number[] {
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

describe("portfolioEngine", () => {
  it("computes minAllowedStartDate as closed.removedAt + 1 day and rejects overlapping intervals", () => {
    const doc: PortfolioDocument = {
      schemaVersion: 1,
      updatedAt: "2026-12-16T00:00:00Z",
      intervals: [
        {
          intervalId: "iv-btc-1",
          symbol: "BTCUSD",
          strategyId: "norm200_1s",
          strategyParams: {
            allocation: 1000,
            feePct: 0.1,
            slPct: 50,
            timeStopBars: 252,
            reArmDepth: 1.5,
          },
          addedAt: "2025-01-01",
          removedAt: "2025-06-30",
          status: "CLOSED",
          exitPriceOverride: null,
          createdAt: "2025-01-01T00:00:00Z",
          updatedAt: "2025-06-30T00:00:00Z",
        },
      ],
    };

    expect(getMinAllowedStartDate(doc.intervals, "BTCUSD")).toBe("2025-07-01");
    expect(getMinAllowedStartDate(doc.intervals, "US500")).toBeNull();

    const overlappingError = validatePortfolioIntervalsInvariant([
      ...doc.intervals,
      {
        ...doc.intervals[0],
        intervalId: "iv-btc-2",
        addedAt: "2025-06-30",
        removedAt: null,
        status: "ACTIVE",
      },
    ]);
    expect(overlappingError).toMatch(/overlaps/i);

    const wireRoundTrip = parsePortfolioDocumentWire(toPortfolioDocumentWire(doc));
    expect(wireRoundTrip).toEqual(doc);
  });

  it("aggregates hybrid live valuation, weekend forward-fill, and cash-flow-adjusted TWR across BTC and US500", () => {
    // BTCUSD runs 7 days/wk; US500 skips weekends
    const btcCloses = [...steadyWarmup(230), 95.0, 100.8, 100.8, 102.0, 103.5, 105.0, 106.0];
    const btcCandles = makeCandles(btcCloses, { startIso: "2025-01-01" });

    const spCloses = [...steadyWarmup(230), 95.0, 100.8, 100.8, 101.5, 102.5];
    const spCandles = makeCandles(spCloses, {
      startIso: "2024-09-01",
      skipWeekends: true,
    });

    const btcStartIso = new Date(btcCandles[231].time * 1000).toISOString().slice(0, 10);
    const spStartIso = new Date(spCandles[231].time * 1000).toISOString().slice(0, 10);

    const lastBtcBarTime = btcCandles[btcCandles.length - 1].time;
    const nowEpoch = lastBtcBarTime + DAY_SEC;

    const doc: PortfolioDocument = {
      schemaVersion: 1,
      updatedAt: "2026-12-16T00:00:00Z",
      intervals: [
        {
          intervalId: "iv-btc",
          symbol: "BTCUSD",
          strategyId: "norm200_1s",
          strategyParams: {
            allocation: 1000,
            feePct: 0,
            slPct: 50,
            timeStopBars: 252,
            reArmDepth: 1.5,
          },
          addedAt: btcStartIso,
          removedAt: null,
          status: "ACTIVE",
          exitPriceOverride: null,
          createdAt: "2025-01-01T00:00:00Z",
          updatedAt: "2025-01-01T00:00:00Z",
        },
        {
          intervalId: "iv-sp",
          symbol: "US500",
          strategyId: "norm200_1s",
          strategyParams: {
            allocation: 2000,
            feePct: 0,
            slPct: 50,
            timeStopBars: 252,
            reArmDepth: 1.5,
          },
          addedAt: spStartIso,
          removedAt: null,
          status: "ACTIVE",
          exitPriceOverride: null,
          createdAt: "2025-01-01T00:00:00Z",
          updatedAt: "2025-01-01T00:00:00Z",
        },
      ],
    };

    const result = computePortfolioAnalytics({
      document: doc,
      candlesBySymbol: new Map([
        ["BTCUSD", btcCandles],
        ["US500", spCandles],
      ]),
      livePricesBySymbol: new Map([
        ["BTCUSD", 112.0],
        ["US500", 104.0],
      ]),
      nowEpochSeconds: nowEpoch,
    });

    expect(result.activeRows).toHaveLength(2);
    expect(result.kpis.activeInvestedDollars).toBeGreaterThan(2000);
    expect(result.kpis.unrealizedPnlDollars).toBeGreaterThan(0);
    expect(result.kpis.twrPct).toBeGreaterThan(0);
    expect(result.dailySeries.some((p) => p.isSyntheticWeekend)).toBe(true);
    expect(result.dailySeries.at(-1)?.netPnlDollars).toBeCloseTo(
      result.kpis.totalNetPnlDollars,
      6
    );
    expect(result.dailySeries.at(-1)?.twrPct).toBeCloseTo(result.kpis.twrPct, 6);
  });

  it("handles empty portfolio and candle fetch errors without throwing", () => {
    const empty = computePortfolioAnalytics({
      document: {
        schemaVersion: 1,
        updatedAt: "2026-12-16T00:00:00Z",
        intervals: [],
      },
      candlesBySymbol: new Map(),
      livePricesBySymbol: new Map(),
    });
    expect(empty.kpis.totalNetPnlDollars).toBe(0);
    expect(empty.dailySeries).toEqual([]);

    const errored = computePortfolioAnalytics({
      document: {
        schemaVersion: 1,
        updatedAt: "2026-12-16T00:00:00Z",
        intervals: [
          {
            intervalId: "iv-err",
            symbol: "BTCUSD",
            strategyId: "norm200_1s",
            strategyParams: {
              allocation: 1000,
              feePct: 0,
              slPct: 50,
              timeStopBars: 252,
              reArmDepth: 1.5,
            },
            addedAt: "2025-01-01",
            removedAt: null,
            status: "ACTIVE",
            exitPriceOverride: null,
            createdAt: "2025-01-01T00:00:00Z",
            updatedAt: "2025-01-01T00:00:00Z",
          },
        ],
      },
      candlesBySymbol: new Map(),
      candleErrorsBySymbol: new Map([["BTCUSD", "Upstream timeout"]]),
      livePricesBySymbol: new Map(),
    });
    expect(errored.failedSymbols).toEqual([
      { symbol: "BTCUSD", error: "Upstream timeout" },
    ]);
    expect(errored.activeRows[0].hasFailedLoad).toBe(true);
  });

  it("roundtrips optional pinnedSymbols and customInstruments workspace preferences", () => {
    const doc: PortfolioDocument = {
      schemaVersion: 1,
      updatedAt: "2026-12-16T12:00:00Z",
      intervals: [],
      pinnedSymbols: ["US500", "IBEX35", "SOL-EUR"],
      customInstruments: [
        {
          symbol: "SOL-EUR",
          name: "Solana EUR",
          category: "Cryptocurrency",
          group: "crypto",
          assetClass: "crypto_spot",
          currency: "EUR",
          decimals: 2,
          provider: "yahoo",
          upstreamSymbol: "SOL-EUR",
        },
      ],
    };

    const wire = toPortfolioDocumentWire(doc);
    expect(wire.pinned_symbols).toEqual(["US500", "IBEX35", "SOL-EUR"]);
    expect(wire.custom_instruments?.[0]).toEqual({
      symbol: "SOL-EUR",
      name: "Solana EUR",
      category: "Cryptocurrency",
      group: "crypto",
      asset_class: "crypto_spot",
      currency: "EUR",
      decimals: 2,
      provider: "yahoo",
      upstream_symbol: "SOL-EUR",
    });
    expect(parsePortfolioDocumentWire(wire)).toEqual(doc);
  });

  it("defaults normalizePortfolioStrategyParams allocation to 100 while preserving explicit saved values", () => {
    expect(normalizePortfolioStrategyParams().allocation).toBe(100);
    expect(normalizePortfolioStrategyParams({ allocation: 1000 }).allocation).toBe(1000);
  });

  it("roundtrips watchlists on the wire and tolerates legacy documents without watchlists", () => {
    const doc: PortfolioDocument = {
      schemaVersion: 1,
      updatedAt: "2026-12-20T00:00:00Z",
      intervals: [],
      watchlists: [
        { id: "default", name: "Pinned", symbols: ["US500"], isDefault: true },
        { id: "metals", name: "Metals", symbols: ["XAUUSD", "XAGUSD"], isDefault: false },
      ],
    };
    const wire = toPortfolioDocumentWire(doc);
    expect(wire.watchlists).toEqual([
      { id: "default", name: "Pinned", symbols: ["US500"], is_default: true },
      { id: "metals", name: "Metals", symbols: ["XAUUSD", "XAGUSD"], is_default: false },
    ]);
    expect(parsePortfolioDocumentWire(wire).watchlists).toEqual(doc.watchlists);

    const legacyWire = {
      schema_version: 1 as const,
      updated_at: "2026-12-16T00:00:00Z",
      intervals: [],
    };
    expect(parsePortfolioDocumentWire(legacyWire).watchlists).toBeUndefined();
  });
});
