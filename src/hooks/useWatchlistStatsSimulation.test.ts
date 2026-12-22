import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_NORM200_PARAMS } from "../strategies/types";
import type { CandleBundleResponse, CandlesResponse } from "../types/market";

vi.mock("../api/client", async () => {
  const actual = await vi.importActual<typeof import("../api/client")>("../api/client");
  return {
    ...actual,
    fetchCandles: vi.fn(),
  };
});

import { compactCandleTuples, fetchCandles } from "../api/client";
import {
  buildStrategyParamsKey,
  createStrategyCache,
  type CachedCandleRecord,
  type CachedSummaryRecord,
  type StrategyCacheStorage,
} from "../utils/strategyCache";
import type { SharedCandleCache } from "./useCandleCache";
import { useWatchlistStatsSimulation } from "./useWatchlistStatsSimulation";

function makeCandlesResponse(symbol: string, count = 260): CandlesResponse {
  const start = Math.floor(Date.UTC(2024, 0, 1) / 1000);
  const candles = Array.from({ length: count }, (_, i) => {
    const close = 100 + Math.sin(i / 10) * 15;
    return {
      time: start + i * 86400,
      open: close,
      high: close + 2,
      low: close - 2,
      close,
      volume: 1000,
      flags: [],
    };
  });
  return {
    symbol,
    name: symbol,
    provider: "yahoo",
    upstream_symbol: symbol,
    category: "Index",
    currency: "USD",
    interval: "1D",
    decimals: 2,
    stale: false,
    warning: null,
    updated_at: "2026-01-01T00:00:00Z",
    candles,
  };
}

function makeMockCache(
  fetchImpl: SharedCandleCache["fetch"],
  getImpl: SharedCandleCache["get"] = () => null
): SharedCandleCache {
  return {
    get: getImpl,
    fetch: fetchImpl,
    seed: vi.fn(),
  } as unknown as SharedCandleCache;
}

function makeMemoryStorage(): StrategyCacheStorage & {
  candles: Map<string, CachedCandleRecord>;
} {
  const summaries = new Map<string, CachedSummaryRecord>();
  const candles = new Map<string, CachedCandleRecord>();
  return {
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

describe("useWatchlistStatsSimulation", () => {
  it("deduplicates symbols, respects concurrency cap <= 6, disables cache writes for >40 symbols, and supports retryFailed", async () => {
    let active = 0;
    let maxActive = 0;
    const storeFlags: boolean[] = [];
    let failOnce = true;

    const fetchMock = vi.fn<SharedCandleCache["fetch"]>(
      async (sym, _interval, _tick, _signal, opts) => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        storeFlags.push(Boolean(opts?.storeInCache));
        await Promise.resolve();
        active -= 1;
        if (sym === "SYM0" && failOnce) {
          failOnce = false;
          throw new Error("Transient timeout");
        }
        return makeCandlesResponse(sym, 260);
      }
    );

    const symbols = [
      ...Array.from({ length: 42 }, (_, i) => `SYM${i}`),
      "SYM0", // duplicate should be deduplicated
    ];
    const cache = makeMockCache(fetchMock);
    const localStrategyCache = createStrategyCache({ storage: makeMemoryStorage() });

    const { result } = renderHook(() =>
      useWatchlistStatsSimulation({
        enabled: true,
        strategyId: "norm200_1s",
        params: DEFAULT_NORM200_PARAMS,
        symbols,
        getMeta: (sym) => ({ symbol: sym, name: sym, currency: "USD", decimals: 2 }),
        refreshTick: 0,
        candleCache: cache,
        strategyCache: localStrategyCache,
      })
    );

    await waitFor(() => {
      expect(result.current.progress.scanning).toBe(false);
      expect(result.current.progress.scanned).toBe(42);
    });

    expect(fetchMock).toHaveBeenCalledTimes(42);
    expect(maxActive).toBeLessThanOrEqual(6);
    expect(storeFlags.every((f) => f === false)).toBe(true);
    expect(result.current.progress.errors).toBe(1);
    expect(result.current.summariesBySymbol.SYM0.error).toContain("Transient timeout");

    // Retry recovers SYM0
    act(() => {
      result.current.retryFailed();
    });

    await waitFor(() => {
      expect(result.current.progress.scanning).toBe(false);
      expect(result.current.progress.errors).toBe(0);
    });
    // Retry must only re-fetch SYM0 (42 initial + 1 failed retry = 43, not 84).
    expect(fetchMock).toHaveBeenCalledTimes(43);
    expect(result.current.summariesBySymbol.SYM0.error).toBeNull();
    expect(result.current.summariesBySymbol.SYM0.kpis).not.toBeNull();
  });

  it("hydrates currency and name from CandlesResponse when getMeta falls back to USD/symbol", async () => {
    const fetchMock = vi.fn<SharedCandleCache["fetch"]>(async (sym) => ({
      ...makeCandlesResponse(sym, 260),
      name: "DAX 40 Index",
      currency: "EUR",
      decimals: 2,
    }));
    const cache = makeMockCache(fetchMock);
    const localStrategyCache = createStrategyCache({ storage: makeMemoryStorage() });

    const { result } = renderHook(() =>
      useWatchlistStatsSimulation({
        enabled: true,
        strategyId: "norm200_1s",
        params: DEFAULT_NORM200_PARAMS,
        symbols: ["DE40"],
        getMeta: (sym) => ({ symbol: sym, name: sym, currency: "USD", decimals: 2 }),
        refreshTick: 0,
        candleCache: cache,
        strategyCache: localStrategyCache,
      })
    );

    await waitFor(() => {
      expect(result.current.progress.scanning).toBe(false);
    });
    expect(result.current.summariesBySymbol.DE40.currency).toBe("EUR");
    expect(result.current.summariesBySymbol.DE40.name).toBe("DAX 40 Index");
  });

  it("uses cached 1D candles immediately without calling fetch", () => {
    const fetchMock = vi.fn<SharedCandleCache["fetch"]>();
    const cache = makeMockCache(fetchMock, (sym) => makeCandlesResponse(sym, 260));
    const storage = makeMemoryStorage();
    const localStrategyCache = createStrategyCache({ storage });

    const { result } = renderHook(() =>
      useWatchlistStatsSimulation({
        enabled: true,
        strategyId: "norm200_1s",
        params: DEFAULT_NORM200_PARAMS,
        symbols: ["US500", "US100"],
        getMeta: (sym) => ({ symbol: sym, name: sym, currency: "USD", decimals: 2 }),
        refreshTick: 0,
        candleCache: cache,
        strategyCache: localStrategyCache,
      })
    );

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.current.progress).toEqual({
      scanned: 2,
      total: 2,
      scanning: false,
      errors: 0,
    });
    expect(result.current.orderedSummaries).toHaveLength(2);
    expect(result.current.orderedSummaries[0].dailySeries.length).toBeGreaterThan(0);
 
    // candleCache has no wall-clock TTL, so RAM hits must never be stamped fresh in strategyCache.
    const paramsKey = buildStrategyParamsKey(DEFAULT_NORM200_PARAMS);
    expect(localStrategyCache.getMemorySummary("US500", "norm200_1s", paramsKey)).toBeNull();
    expect(storage.candles.size).toBe(0);
  });

  it("downloads a curated bundle once, recomputes on param tweak with 0 fetches, and supports surgical refreshScope", async () => {
    const symbols = ["A0", "A1", "A2", "A3", "A4", "A5"];
    const bundlePayload: CandleBundleResponse = {
      schema_version: 1,
      scope: "index:TEST6",
      interval: "1D",
      trading_day_utc: "2026-12-22",
      built_at: new Date().toISOString(),
      symbol_count: symbols.length,
      missing_symbols: [],
      assets: Object.fromEntries(
        symbols.map((s) => {
          const resp = makeCandlesResponse(s, 260);
          return [
            s,
            {
              name: resp.name,
              category: resp.category,
              provider: resp.provider,
              upstream_symbol: resp.upstream_symbol,
              decimals: resp.decimals,
              currency: resp.currency,
              updated_at: resp.updated_at,
              c: compactCandleTuples(resp.candles),
            },
          ];
        })
      ),
    };
    const bundleFetcher = vi.fn(async () => bundlePayload);
    const fetchMock = vi.fn<SharedCandleCache["fetch"]>();
    const cache = makeMockCache(fetchMock);
    const localStrategyCache = createStrategyCache({
      storage: makeMemoryStorage(),
      bundleFetcher,
    });

    const { result, rerender, unmount } = renderHook(
      ({ allocation }: { allocation: number }) =>
        useWatchlistStatsSimulation({
          enabled: true,
          strategyId: "norm200_1s",
          params: { ...DEFAULT_NORM200_PARAMS, allocation },
          symbols,
          getMeta: (sym) => ({ symbol: sym, name: sym, currency: "USD", decimals: 2 }),
          refreshTick: 0,
          candleCache: cache,
          bundleScopes: ["index:TEST6"],
          strategyCache: localStrategyCache,
        }),
      { initialProps: { allocation: 100 } }
    );

    await waitFor(() => {
      expect(result.current.progress.scanning).toBe(false);
      expect(result.current.progress.scanned).toBe(6);
    });
    expect(bundleFetcher).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();

    // Changing allocation recomputes locally from stored 1D candles (0 extra network calls).
    rerender({ allocation: 500 });
    await waitFor(() => {
      expect(result.current.progress.scanning).toBe(false);
      expect(result.current.progress.scanned).toBe(6);
    });
    expect(bundleFetcher).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();

    // Unmount & remount hits Tier 1 memory summary instantaneously.
    unmount();
    const secondMount = renderHook(() =>
      useWatchlistStatsSimulation({
        enabled: true,
        strategyId: "norm200_1s",
        params: { ...DEFAULT_NORM200_PARAMS, allocation: 500 },
        symbols,
        getMeta: (sym) => ({ symbol: sym, name: sym, currency: "USD", decimals: 2 }),
        refreshTick: 0,
        candleCache: cache,
        bundleScopes: ["index:TEST6"],
        strategyCache: localStrategyCache,
      })
    );
    expect(secondMount.result.current.progress.scanning).toBe(false);
    expect(secondMount.result.current.cacheMeta.source).toBe("memory");
    expect(bundleFetcher).toHaveBeenCalledTimes(1);

    // Surgical refreshScope re-downloads the bundle with refresh: true.
    act(() => {
      secondMount.result.current.refreshScope();
    });
    await waitFor(() => {
      expect(bundleFetcher).toHaveBeenCalledTimes(2);
      expect(secondMount.result.current.progress.scanning).toBe(false);
    });
    expect(bundleFetcher).toHaveBeenLastCalledWith("index:TEST6", {
      refresh: true,
      signal: expect.any(AbortSignal),
    });
  });

  it("falls back to per-symbol /candles cleanly when bundle endpoint fails", async () => {
    const symbols = ["F0", "F1", "F2", "F3", "F4"];
    const bundleFetcher = vi.fn(async () => {
      throw new Error("404 bundle not deployed yet");
    });
    const fetchMock = vi.fn<SharedCandleCache["fetch"]>(async (sym) =>
      makeCandlesResponse(sym, 260)
    );
    const cache = makeMockCache(fetchMock);
    const localStrategyCache = createStrategyCache({
      storage: makeMemoryStorage(),
      bundleFetcher,
    });

    const { result } = renderHook(() =>
      useWatchlistStatsSimulation({
        enabled: true,
        strategyId: "norm200_1s",
        params: DEFAULT_NORM200_PARAMS,
        symbols,
        getMeta: (sym) => ({ symbol: sym, name: sym, currency: "USD", decimals: 2 }),
        refreshTick: 0,
        candleCache: cache,
        bundleScopes: ["index:OLD"],
        strategyCache: localStrategyCache,
      })
    );

    await waitFor(() => {
      expect(result.current.progress.scanning).toBe(false);
      expect(result.current.progress.scanned).toBe(5);
    });
    expect(bundleFetcher).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(result.current.cacheMeta.bundleFallback).toBe(true);
    expect(result.current.progress.errors).toBe(0);
  });

  it("bypasses stale candleCache on surgical refreshScope and calls fetchCandles directly (B1+B2)", async () => {
    const mockedFetchCandles = vi.mocked(fetchCandles);
    mockedFetchCandles.mockReset();
    mockedFetchCandles.mockImplementation(async (sym) => ({
      ...makeCandlesResponse(sym, 265),
      name: `${sym} Fresh`,
    }));

    const candleFetchMock = vi.fn<SharedCandleCache["fetch"]>();
    const cache = makeMockCache(candleFetchMock, (sym) => ({
      ...makeCandlesResponse(sym, 260),
      name: `${sym} Stale`,
    }));
    const localStrategyCache = createStrategyCache({ storage: makeMemoryStorage() });

    const { result } = renderHook(() =>
      useWatchlistStatsSimulation({
        enabled: true,
        strategyId: "norm200_1s",
        params: DEFAULT_NORM200_PARAMS,
        symbols: ["AAPL", "MSFT"],
        getMeta: (sym) => ({ symbol: sym, name: sym, currency: "USD", decimals: 2 }),
        refreshTick: 0,
        candleCache: cache,
        strategyCache: localStrategyCache,
      })
    );

    expect(result.current.summariesBySymbol.AAPL.name).toBe("AAPL Stale");
    expect(mockedFetchCandles).not.toHaveBeenCalled();

    act(() => {
      result.current.refreshScope();
    });

    await waitFor(() => {
      expect(result.current.progress.scanning).toBe(false);
      expect(result.current.summariesBySymbol.AAPL.name).toBe("AAPL Fresh");
      expect(result.current.summariesBySymbol.MSFT.name).toBe("MSFT Fresh");
    });
    expect(mockedFetchCandles).toHaveBeenCalledTimes(2);
    expect(candleFetchMock).not.toHaveBeenCalled();
  });
});
