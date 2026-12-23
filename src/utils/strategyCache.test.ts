import { describe, expect, it, vi } from "vitest";
import { compactCandleTuples, expandCompactCandles } from "../api/client";
import { STRATEGY_CACHE_VERSION } from "../strategies/registry";
import { DEFAULT_NORM200_PARAMS } from "../strategies/types";
import type { CandleBundleResponse, CandlesResponse } from "../types/market";
import {
  buildStrategyParamsKey,
  buildSummaryCacheKey,
  createStrategyCache,
  isCacheTimestampFresh,
  type CachedCandleRecord,
  type CachedSummaryRecord,
  type StrategyCacheStorage,
} from "./strategyCache";
import type { WatchlistAssetStatSummary } from "./watchlistStatsEngine";

function makeMemoryStorage(): StrategyCacheStorage & {
  summaries: Map<string, CachedSummaryRecord>;
  candles: Map<string, CachedCandleRecord>;
} {
  const summaries = new Map<string, CachedSummaryRecord>();
  const candles = new Map<string, CachedCandleRecord>();
  return {
    summaries,
    candles,
    async getSummaries(keys) {
      const out = new Map<string, CachedSummaryRecord>();
      for (const k of keys) {
        const hit = summaries.get(k);
        if (hit) out.set(k, hit);
      }
      return out;
    },
    async putSummaries(records) {
      for (const r of records) summaries.set(r.key, r);
    },
    async getCandles(symbols) {
      const out = new Map<string, CachedCandleRecord>();
      for (const s of symbols) {
        const hit = candles.get(s.trim().toUpperCase());
        if (hit) out.set(s.trim().toUpperCase(), hit);
      }
      return out;
    },
    async putCandles(records) {
      for (const r of records) candles.set(r.symbol.trim().toUpperCase(), r);
    },
    async deleteSymbols(symbols) {
      const set = new Set(symbols.map((s) => s.trim().toUpperCase()));
      for (const sym of set) candles.delete(sym);
      for (const [k, rec] of summaries.entries()) {
        if (set.has(rec.symbol)) summaries.delete(k);
      }
    },
    async clearAll() {
      summaries.clear();
      candles.clear();
    },
  };
}

function makeSummary(symbol: string, overrides?: Partial<WatchlistAssetStatSummary>): WatchlistAssetStatSummary {
  return {
    symbol,
    name: symbol,
    currency: "USD",
    decimals: 2,
    loading: false,
    error: null,
    insufficientHistory: false,
    closedCandleCount: 260,
    status: null,
    kpis: null,
    closedCohortReturnsPct: [],
    allCohortReturnsPct: [],
    dailySeries: [],
    ...overrides,
  };
}

function makeCandles(symbol: string): CandlesResponse {
  return {
    symbol,
    name: `${symbol} Corp`,
    category: "Stock",
    interval: "1D",
    provider: "yahoo",
    upstream_symbol: symbol,
    decimals: 2,
    currency: "USD",
    stale: false,
    updated_at: "2026-12-22T01:00:00Z",
    candles: [
      { time: 1700000000, open: 10, high: 12, low: 9, close: 11, volume: 100 },
      {
        time: 1700086400,
        open: 11,
        high: 13,
        low: 10,
        close: 12,
        volume: 200,
        flags: ["synthetic_ohlc", "roll_suspect"],
      },
    ],
  };
}

describe("strategyCache", () => {
  it("round-trips compact candle tuples including flag bitmasks", () => {
    const original = makeCandles("AAPL").candles;
    const compact = compactCandleTuples(original);
    expect(compact[0]).toHaveLength(6);
    expect(compact[1]).toHaveLength(7);
    expect(compact[1][6]).toBe(3);

    const expanded = expandCompactCandles(compact);
    expect(expanded[0].flags).toBeUndefined();
    expect(expanded[1].flags).toEqual(["synthetic_ohlc", "roll_suspect"]);
    expect(expanded[1].close).toBe(12);
  });

  it("promotes only lightweight statuses (not heavy summaries) when retainSummaries is false", async () => {
    const nowMs = Date.UTC(2026, 11, 22, 8, 0, 0);
    const storage = makeMemoryStorage();
    const cache = createStrategyCache({ storage, now: () => nowMs });
    const paramsKey = buildStrategyParamsKey(DEFAULT_NORM200_PARAMS);
    const key = buildSummaryCacheKey("AAPL", "norm200_1s", paramsKey);
    storage.summaries.set(key, {
      key,
      symbol: "AAPL",
      strategyId: "norm200_1s",
      strategyVersion: STRATEGY_CACHE_VERSION.norm200_1s,
      cachedAt: nowMs,
      accessedAt: nowMs,
      summary: makeSummary("AAPL", {
        status: {
          strategyId: "norm200_1s",
          code: "flat",
          label: "Flat",
          lastClosedIsoDate: null,
          latestNorm200: null,
          latestZScore: null,
          armed: false,
          entryPendingNextOpen: false,
          exitPendingNextOpen: false,
          openCohortCount: 0,
          openUnrealizedPnlDollars: 0,
        },
      }),
    });

    const hits = await cache.getPersistedSummariesBatch(["AAPL"], "norm200_1s", paramsKey, {
      retainSummaries: false,
    });
    expect(hits.size).toBe(1);
    expect(cache.getMemorySummary("AAPL", "norm200_1s", paramsKey)).toBeNull();
    expect(cache.getMemoryStatus("AAPL", "norm200_1s", paramsKey)).not.toBeNull();
  });

  it("enforces UTC sync-window freshness rules matching backend", () => {
    const afterCutoff = Date.UTC(2026, 11, 22, 10, 0, 0);
    expect(isCacheTimestampFresh(Date.UTC(2026, 11, 22, 2, 0, 0), afterCutoff)).toBe(true);
    expect(isCacheTimestampFresh(Date.UTC(2026, 11, 22, 1, 59, 59), afterCutoff)).toBe(false);

    const duringWindow = Date.UTC(2026, 11, 22, 0, 45, 0);
    expect(isCacheTimestampFresh(Date.UTC(2026, 11, 22, 0, 20, 0), duringWindow)).toBe(true);
    expect(isCacheTimestampFresh(Date.UTC(2026, 11, 22, 0, 10, 0), duringWindow)).toBe(false);
  });

  it("persists summaries & candles, skips error summaries, invalidates surgically, and enforces version mismatch", async () => {
    const nowMs = Date.UTC(2026, 11, 22, 8, 0, 0);
    const storage = makeMemoryStorage();
    const cache = createStrategyCache({ storage, memoryMaxEntries: 2, now: () => nowMs });
    const paramsKey = buildStrategyParamsKey(DEFAULT_NORM200_PARAMS);

    cache.putSummaryMemoryAndPersist("AAPL", "norm200_1s", paramsKey, makeSummary("AAPL"));
    cache.putSummaryMemoryAndPersist(
      "BROKEN",
      "norm200_1s",
      paramsKey,
      makeSummary("BROKEN", { error: "504 timeout" })
    );
    await cache.putCandlesBatch([makeCandles("AAPL"), makeCandles("MSFT")]);

    expect(cache.getMemorySummary("AAPL", "norm200_1s", paramsKey)).not.toBeNull();
    expect(cache.getMemorySummary("BROKEN", "norm200_1s", paramsKey)).toBeNull();
    expect(storage.summaries.has(buildSummaryCacheKey("BROKEN", "norm200_1s", paramsKey))).toBe(
      false
    );

    // Surgical invalidation deletes AAPL only, leaving MSFT intact.
    await cache.invalidateSymbols(["AAPL"]);
    expect(cache.getMemorySummary("AAPL", "norm200_1s", paramsKey)).toBeNull();
    expect(storage.candles.has("AAPL")).toBe(false);
    expect(storage.candles.has("MSFT")).toBe(true);

    // Stale strategyVersion is rejected on read.
    const staleKey = buildSummaryCacheKey("MSFT", "norm200_1s", paramsKey);
    storage.summaries.set(staleKey, {
      key: staleKey,
      symbol: "MSFT",
      strategyId: "norm200_1s",
      strategyVersion: 999,
      cachedAt: nowMs,
      accessedAt: nowMs,
      summary: makeSummary("MSFT"),
    });
    const hits = await cache.getPersistedSummariesBatch(["MSFT"], "norm200_1s", paramsKey);
    expect(hits.size).toBe(0);

    // Memory LRU cap (memoryMaxEntries = 2) evicts oldest inserted summary.
    cache.putSummaryMemoryAndPersist("S1", "norm200_1s", paramsKey, makeSummary("S1"));
    cache.putSummaryMemoryAndPersist("S2", "norm200_1s", paramsKey, makeSummary("S2"));
    cache.putSummaryMemoryAndPersist("S3", "norm200_1s", paramsKey, makeSummary("S3"));
    expect(cache.getMemorySummary("S1", "norm200_1s", paramsKey)).toBeNull();
    expect(cache.getMemorySummary("S2", "norm200_1s", paramsKey)).not.toBeNull();
    expect(cache.getMemorySummary("S3", "norm200_1s", paramsKey)).not.toBeNull();

    // Lightweight memoryStatuses are invalidated surgically too.
    cache.putMemoryStatus(
      "NVDA",
      "norm200_1s",
      paramsKey,
      {
        strategyId: "norm200_1s",
        code: "flat",
        label: "Flat",
        lastClosedIsoDate: "2026-12-21",
        latestNorm200: 1,
        latestZScore: 0,
        armed: false,
        entryPendingNextOpen: false,
        exitPendingNextOpen: false,
        openCohortCount: 0,
        openUnrealizedPnlDollars: 0,
      },
      nowMs
    );
    expect(cache.getMemoryStatus("NVDA", "norm200_1s", paramsKey)).not.toBeNull();
    await cache.invalidateSymbols(["NVDA"]);
    expect(cache.getMemoryStatus("NVDA", "norm200_1s", paramsKey)).toBeNull();
  });

  it("coalesces concurrent bundle requests via single-flight", async () => {
    const bundlePayload: CandleBundleResponse = {
      schema_version: 1,
      scope: "index:US500",
      interval: "1D",
      trading_day_utc: "2026-12-22",
      built_at: "2026-12-22T03:00:00Z",
      symbol_count: 1,
      missing_symbols: [],
      assets: {
        AAPL: {
          name: "Apple Inc.",
          category: "Stock",
          provider: "yahoo",
          upstream_symbol: "AAPL",
          decimals: 2,
          currency: "USD",
          updated_at: "2026-12-22T01:00:00Z",
          c: [[1700000000, 100, 101, 99, 100.5, 500]],
        },
      },
    };
    const bundleFetcher = vi.fn(async () => {
      await Promise.resolve();
      return bundlePayload;
    });
    const cache = createStrategyCache({ storage: makeMemoryStorage(), bundleFetcher });

    const [b1, b2] = await Promise.all([
      cache.fetchBundleShared("index:US500"),
      cache.fetchBundleShared("index:US500"),
    ]);
    expect(bundleFetcher).toHaveBeenCalledTimes(1);
    expect(b1.symbol_count).toBe(1);
    expect(b2.scope).toBe("index:US500");
  });

  it("streams all parts for multi-part scope bundles via fetchBundleScopeParts", async () => {
    const bundleFetcher = vi.fn(async (_scope: string, opts?: { part?: number }) => {
      const part = opts?.part ?? 0;
      const sym = `P${part}`;
      return {
        schema_version: 1,
        scope: "index:US500",
        interval: "1D" as const,
        trading_day_utc: "2026-12-22",
        built_at: "2026-12-22T03:00:00Z",
        symbol_count: 1,
        part,
        total_parts: 3,
        total_scope_symbols: 3,
        missing_symbols: [],
        assets: {
          [sym]: {
            name: sym,
            category: "Stock",
            provider: "yahoo",
            upstream_symbol: sym,
            decimals: 2,
            currency: "USD",
            updated_at: "2026-12-22T01:00:00Z",
            c: [[1700000000, 100, 101, 99, 100.5, 500] as const],
          },
        },
      };
    });
    const cache = createStrategyCache({ storage: makeMemoryStorage(), bundleFetcher });
    const received: string[] = [];
    await cache.fetchBundleScopeParts("index:US500", (bundle) => {
      received.push(...Object.keys(bundle.assets));
    });
    expect(bundleFetcher).toHaveBeenCalledTimes(3);
    expect(received.sort()).toEqual(["P0", "P1", "P2"]);
  });

  it("keeps streaming remaining parts when one part fails, then rethrows the failure", async () => {
    const makePart = (part: number): CandleBundleResponse => ({
      schema_version: 1,
      scope: "index:US500",
      interval: "1D",
      trading_day_utc: "2026-12-22",
      built_at: "2026-12-22T03:00:00Z",
      symbol_count: 0,
      part,
      total_parts: 4,
      total_scope_symbols: 4,
      missing_symbols: [],
      assets: {},
    });
    const bundleFetcher = vi.fn(async (_scope: string, opts?: { part?: number }) => {
      const part = opts?.part ?? 0;
      if (part === 1) throw new Error("part 1 failed");
      return makePart(part);
    });
    const cache = createStrategyCache({ storage: makeMemoryStorage(), bundleFetcher });
    const parts: number[] = [];
    await expect(
      cache.fetchBundleScopeParts("index:US500", (bundle) => {
        parts.push(bundle.part ?? 0);
      })
    ).rejects.toThrow("part 1 failed");
    expect(bundleFetcher).toHaveBeenCalledTimes(4);
    expect(parts.sort()).toEqual([0, 2, 3]);
  });
});
