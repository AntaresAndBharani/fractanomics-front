import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_NORM200_PARAMS } from "../strategies/types";
import type { CandlesResponse } from "../types/market";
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

    const { result } = renderHook(() =>
      useWatchlistStatsSimulation({
        enabled: true,
        strategyId: "norm200_1s",
        params: DEFAULT_NORM200_PARAMS,
        symbols,
        getMeta: (sym) => ({ symbol: sym, name: sym, currency: "USD", decimals: 2 }),
        refreshTick: 0,
        candleCache: cache,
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

    const { result } = renderHook(() =>
      useWatchlistStatsSimulation({
        enabled: true,
        strategyId: "norm200_1s",
        params: DEFAULT_NORM200_PARAMS,
        symbols: ["DE40"],
        getMeta: (sym) => ({ symbol: sym, name: sym, currency: "USD", decimals: 2 }),
        refreshTick: 0,
        candleCache: cache,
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

    const { result } = renderHook(() =>
      useWatchlistStatsSimulation({
        enabled: true,
        strategyId: "norm200_1s",
        params: DEFAULT_NORM200_PARAMS,
        symbols: ["US500", "US100"],
        getMeta: (sym) => ({ symbol: sym, name: sym, currency: "USD", decimals: 2 }),
        refreshTick: 0,
        candleCache: cache,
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
  });
});
