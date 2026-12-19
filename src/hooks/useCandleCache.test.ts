import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { CandlesResponse } from "../types/market";

vi.mock("../api/client", () => ({
  fetchCandles: vi.fn(),
}));

import { fetchCandles } from "../api/client";
import { useCandleCache } from "./useCandleCache";

function mockCandles(symbol: string): CandlesResponse {
  return {
    symbol,
    name: symbol,
    category: "Stock",
    interval: "1D",
    provider: "yahoo",
    upstream_symbol: symbol,
    decimals: 2,
    currency: "USD",
    stale: false,
    updated_at: "2026-12-19T00:00:00Z",
    candles: [{ time: 1700000000, open: 10, high: 11, low: 9, close: 10.5, volume: 100 }],
  };
}

describe("useCandleCache", () => {
  it("evicts least-recently-used entries when maxEntries is exceeded", async () => {
    const mockedFetch = vi.mocked(fetchCandles);
    mockedFetch.mockImplementation(async (sym) => mockCandles(sym));

    const { result } = renderHook(() => useCandleCache(2));
    await result.current.fetch("AAPL", "1D", 0);
    await result.current.fetch("MSFT", "1D", 0);
    expect(result.current.size()).toBe(2);

    // Touch AAPL so MSFT becomes least recently used
    expect(result.current.get("AAPL", "1D", 0)?.symbol).toBe("AAPL");

    await result.current.fetch("NVDA", "1D", 0);
    expect(result.current.size()).toBe(2);
    expect(result.current.get("MSFT", "1D", 0)).toBeNull();
    expect(result.current.get("AAPL", "1D", 0)?.symbol).toBe("AAPL");
    expect(result.current.get("NVDA", "1D", 0)?.symbol).toBe("NVDA");
  });

  it("supports storeInCache: false without retaining response in cache", async () => {
    const mockedFetch = vi.mocked(fetchCandles);
    mockedFetch.mockClear();
    mockedFetch.mockImplementation(async (sym) => mockCandles(sym));

    const { result } = renderHook(() => useCandleCache(4));
    const [a, b] = await Promise.all([
      result.current.fetch("TSLA", "1D", 0, undefined, { storeInCache: false }),
      result.current.fetch("TSLA", "1D", 0, undefined, { storeInCache: false }),
    ]);

    expect(a.symbol).toBe("TSLA");
    expect(b.symbol).toBe("TSLA");
    expect(mockedFetch).toHaveBeenCalledTimes(1);
    expect(result.current.get("TSLA", "1D", 0)).toBeNull();
    expect(result.current.size()).toBe(0);
  });
});
