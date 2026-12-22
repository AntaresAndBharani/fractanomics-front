import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_NORM200_PARAMS } from "../strategies/types";
import type { CandlesResponse } from "../types/market";

vi.mock("../api/client", async () => {
  const actual = await vi.importActual<typeof import("../api/client")>("../api/client");
  return {
    ...actual,
    fetchCandles: vi.fn(),
    fetchCandlesBundle: vi.fn(),
  };
});

import { fetchCandles } from "../api/client";
import { strategyCache } from "../utils/strategyCache";
import { useCandleCache } from "./useCandleCache";
import { useWatchlistStrategy } from "./useWatchlistStrategy";

beforeEach(async () => {
  await strategyCache.clearAll();
});

function makeSeries(symbol: string, count = 260): CandlesResponse {
  const start = 1700000000;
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
    candles: Array.from({ length: count }, (_, idx) => {
      const price = 100 + idx * 0.25;
      return {
        time: start + idx * 86400,
        open: price,
        high: price + 1,
        low: price - 1,
        close: price,
        volume: 1000,
      };
    }),
  };
}

describe("useWatchlistStrategy", () => {
  it("reports scan progress and evicts raw candles for non-active rows", async () => {
    vi.mocked(fetchCandles).mockImplementation(async (sym) => makeSeries(sym));

    const { result } = renderHook(() => {
      const cache = useCandleCache(10);
      return useWatchlistStrategy({
        enabled: true,
        strategyId: "norm200_1s",
        params: DEFAULT_NORM200_PARAMS,
        symbols: ["AAPL", "MSFT", "NVDA"],
        activeSymbol: "AAPL",
        refreshTick: 0,
        candleCache: cache,
      });
    });

    await waitFor(() => {
      expect(result.current.progress.scanning).toBe(false);
      expect(result.current.progress.scanned).toBe(3);
      expect(result.current.progress.total).toBe(3);
    });

    // Active symbol keeps full simulation & candlesData for chart/panel overlays
    expect(result.current.bySymbol.AAPL?.status).not.toBeNull();
    expect(result.current.bySymbol.AAPL?.simulation).not.toBeNull();
    expect(result.current.bySymbol.AAPL?.candlesData?.candles.length).toBe(260);

    // Non-active rows keep only lightweight status to bound browser RAM on large scans
    expect(result.current.bySymbol.MSFT?.status).not.toBeNull();
    expect(result.current.bySymbol.MSFT?.simulation).toBeNull();
    expect(result.current.bySymbol.MSFT?.candlesData).toBeNull();
    expect(result.current.bySymbol.NVDA?.status).not.toBeNull();
    expect(result.current.bySymbol.NVDA?.candlesData).toBeNull();
  });

  it("does not wipe statuses or refetch non-active symbols when activeSymbol changes on a large scan", async () => {
    const fetchMock = vi.mocked(fetchCandles);
    fetchMock.mockClear();
    fetchMock.mockImplementation(async (sym) => makeSeries(sym));

    const symbols = Array.from({ length: 45 }, (_, i) => `STK${i}`);
    const { result, rerender } = renderHook(
      ({ active }: { active: string }) => {
        const cache = useCandleCache(10);
        return useWatchlistStrategy({
          enabled: true,
          strategyId: "norm200_1s",
          params: DEFAULT_NORM200_PARAMS,
          symbols,
          activeSymbol: active,
          refreshTick: 0,
          candleCache: cache,
        });
      },
      { initialProps: { active: "STK0" } }
    );

    await waitFor(() => {
      expect(result.current.progress.scanning).toBe(false);
      expect(result.current.progress.scanned).toBe(45);
    });

    const callsAfterInitialScan = fetchMock.mock.calls.length;
    expect(result.current.bySymbol.STK10?.status).not.toBeNull();

    // Switching activeSymbol fetches ONLY STK1 (1 extra call), NOT all 45 stocks
    rerender({ active: "STK1" });
    await waitFor(() => {
      expect(result.current.bySymbol.STK1?.simulation?.symbol).toBe("STK1");
    });

    expect(fetchMock.mock.calls.length - callsAfterInitialScan).toBeLessThanOrEqual(1);
    expect(result.current.bySymbol.STK10?.status).not.toBeNull();
  });

  it("re-simulates active and watchlist symbols immediately when startDate changes or clears", async () => {
    const fetchMock = vi.mocked(fetchCandles);
    fetchMock.mockClear();
    fetchMock.mockImplementation(async (sym) => makeSeries(sym));

    const { result, rerender } = renderHook(
      ({ startDate }: { startDate: string | null }) => {
        const cache = useCandleCache(10);
        return useWatchlistStrategy({
          enabled: true,
          strategyId: "norm200_1s",
          params: { ...DEFAULT_NORM200_PARAMS, startDate },
          symbols: ["AAPL", "MSFT"],
          activeSymbol: "AAPL",
          refreshTick: 0,
          candleCache: cache,
        });
      },
      { initialProps: { startDate: null as string | null } }
    );

    await waitFor(() => {
      expect(result.current.progress.scanning).toBe(false);
      expect(result.current.bySymbol.AAPL?.simulation?.kpis.evaluatedTradingDays).toBe(260);
    });

    const fullHistoryDays =
      result.current.bySymbol.AAPL!.simulation!.kpis.evaluatedTradingDays;
    expect(fullHistoryDays).toBe(260);

    // Setting a startDate inside the series must trigger re-simulation with fewer evaluated days
    rerender({ startDate: "2024-06-01" });
    await waitFor(() => {
      expect(result.current.bySymbol.AAPL?.simulation?.kpis.evaluatedTradingDays).toBeLessThan(
        fullHistoryDays
      );
    });
    const filteredDays =
      result.current.bySymbol.AAPL!.simulation!.kpis.evaluatedTradingDays;
    expect(filteredDays).toBeGreaterThan(0);

    // Clearing startDate back to null must re-simulate back to full history
    rerender({ startDate: null });
    await waitFor(() => {
      expect(result.current.bySymbol.AAPL?.simulation?.kpis.evaluatedTradingDays).toBe(
        fullHistoryDays
      );
    });
  });

  it("refetches activeSymbol on global refreshTick (B3) and keeps memorySummaries free of sidebar dailySeries (B4)", async () => {
    const fetchMock = vi.mocked(fetchCandles);
    fetchMock.mockClear();
    let version = 1;
    fetchMock.mockImplementation(async (sym) => ({
      ...makeSeries(sym, 260),
      name: `${sym} v${version}`,
    }));

    const { result, rerender } = renderHook(
      ({ refreshTick }: { refreshTick: number }) => {
        const cache = useCandleCache(10);
        return useWatchlistStrategy({
          enabled: true,
          strategyId: "norm200_1s",
          params: DEFAULT_NORM200_PARAMS,
          symbols: ["MSFT"],
          activeSymbol: "OUTSIDE",
          refreshTick,
          candleCache: cache,
        });
      },
      { initialProps: { refreshTick: 0 } }
    );

    await waitFor(() => {
      expect(result.current.progress.scanning).toBe(false);
      expect(result.current.bySymbol.OUTSIDE?.candlesData?.name).toBe("OUTSIDE v1");
    });

    // B4: sidebar scanner must never populate heavy dailySeries summaries in RAM LRU
    const paramsKey = `${DEFAULT_NORM200_PARAMS.allocation}:${DEFAULT_NORM200_PARAMS.feePct}:${DEFAULT_NORM200_PARAMS.slPct}:${DEFAULT_NORM200_PARAMS.timeStopBars}:${DEFAULT_NORM200_PARAMS.reArmDepth}:`;
    expect(strategyCache.getMemorySummary("MSFT", "norm200_1s", paramsKey)).toBeNull();
    expect(strategyCache.getMemoryStatus("MSFT", "norm200_1s", paramsKey)).not.toBeNull();

    // B3: bumping refreshTick must bypass stale candles_1d for activeSymbol OUTSIDE
    version = 2;
    rerender({ refreshTick: 1 });
    await waitFor(() => {
      expect(result.current.bySymbol.OUTSIDE?.candlesData?.name).toBe("OUTSIDE v2");
    });
  });
});
