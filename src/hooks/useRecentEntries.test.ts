import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RecentEntriesPayload, RecentEntriesStreamFrame } from "../types/entries";
import type { CachedRecentEntriesRecord } from "../utils/recentEntriesCache";
import {
  clearRecentEntriesMemoryCache,
  useRecentEntries,
} from "./useRecentEntries";

const { MockApiError } = vi.hoisted(() => ({
  MockApiError: class MockApiError extends Error {
    status: number;
    code?: string;
    constructor(message: string, status = 500, code?: string) {
      super(message);
      this.status = status;
      this.code = code;
    }
  },
}));

const mockFetchRecentEntries = vi.fn<
  (
    req?: { strategy_ids?: string[]; extra_symbols?: string[]; refresh?: boolean },
    signal?: AbortSignal
  ) => Promise<RecentEntriesPayload>
>();

const mockStreamRecentEntries = vi.fn<
  (
    req: { extra_symbols?: string[]; refresh?: boolean },
    onFrame: (frame: RecentEntriesStreamFrame) => void,
    signal?: AbortSignal
  ) => Promise<void>
>();

const mockReadRecentEntriesCache = vi.fn<
  (key: string) => Promise<CachedRecentEntriesRecord | null>
>();
const mockWriteRecentEntriesCache = vi.fn<
  (record: CachedRecentEntriesRecord) => Promise<void>
>();

vi.mock("../api/client", () => ({
  ApiError: MockApiError,
  fetchRecentEntries: (...args: Parameters<typeof mockFetchRecentEntries>) =>
    mockFetchRecentEntries(...args),
  streamRecentEntries: (...args: Parameters<typeof mockStreamRecentEntries>) =>
    mockStreamRecentEntries(...args),
}));

vi.mock("../utils/recentEntriesCache", () => ({
  readRecentEntriesCache: (...args: Parameters<typeof mockReadRecentEntriesCache>) =>
    mockReadRecentEntriesCache(...args),
  writeRecentEntriesCache: (...args: Parameters<typeof mockWriteRecentEntriesCache>) =>
    mockWriteRecentEntriesCache(...args),
}));

function getDataDayKey(now = new Date()): string {
  const shifted = new Date(now.getTime() - 2 * 3600 * 1000);
  return shifted.toISOString().slice(0, 10);
}

function makePayload(overrides: Partial<RecentEntriesPayload> = {}): RecentEntriesPayload {
  return {
    as_of_date: "2026-12-27",
    built_at: "2026-12-28T02:10:00Z",
    cached: true,
    scanned_count: 1648,
    missing_data_count: 0,
    total_universe_count: 1648,
    strategies: [
      {
        strategy_id: "norm200_1s",
        name: "Norm200 ±1σ Mean Reversion",
        short_name: "Norm200 1σ",
      },
    ],
    counts: {
      by_window: { today: 1, "3d": 1, "1w": 1, "2w": 1 },
      by_strategy: { norm200_1s: 1 },
      total_entries: 1,
      unique_assets: 1,
    },
    entries: [],
    ...overrides,
  };
}

describe("useRecentEntries", () => {
  beforeEach(() => {
    clearRecentEntriesMemoryCache();
    mockFetchRecentEntries.mockReset();
    mockStreamRecentEntries.mockReset();
    mockReadRecentEntriesCache.mockReset();
    mockWriteRecentEntriesCache.mockReset();
    mockReadRecentEntriesCache.mockResolvedValue(null);
    mockWriteRecentEntriesCache.mockResolvedValue(undefined);
  });

  afterEach(() => {
    clearRecentEntriesMemoryCache();
  });

  it("does not fetch when disabled", () => {
    const { result } = renderHook(() =>
      useRecentEntries({ enabled: false, extraSymbols: [] })
    );
    expect(mockFetchRecentEntries).not.toHaveBeenCalled();
    expect(mockStreamRecentEntries).not.toHaveBeenCalled();
    expect(result.current.data).toBeNull();
    expect(result.current.loading).toBe(false);
  });

  it("fetches precomputed snapshot via GET and serves subsequent mounts from memory cache", async () => {
    const payload = makePayload({ scanned_count: 1200 });
    mockFetchRecentEntries.mockResolvedValueOnce(payload);

    const { result, unmount } = renderHook(() =>
      useRecentEntries({ enabled: true, extraSymbols: ["tsla", "AAPL", "tsla"] })
    );

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data).toEqual(payload);
    expect(result.current.cacheSource).toBe("network");
    expect(result.current.error).toBeNull();
    expect(mockFetchRecentEntries).toHaveBeenCalledTimes(1);
    expect(mockFetchRecentEntries.mock.calls[0]?.[0]).toEqual({
      extra_symbols: ["AAPL", "TSLA"],
      refresh: false,
    });
    expect(mockWriteRecentEntriesCache).toHaveBeenCalledTimes(1);
    expect(mockStreamRecentEntries).not.toHaveBeenCalled();

    unmount();

    const remount = renderHook(() =>
      useRecentEntries({ enabled: true, extraSymbols: ["AAPL", "TSLA"] })
    );
    await waitFor(() => expect(remount.result.current.data).toEqual(payload));
    expect(remount.result.current.cacheSource).toBe("memory");
    expect(mockFetchRecentEntries).toHaveBeenCalledTimes(1);
  });

  it("serves fresh IndexedDB cache without network fetch", async () => {
    const payload = makePayload({ scanned_count: 1648 });
    mockReadRecentEntriesCache.mockResolvedValueOnce({
      key: "",
      dataDay: getDataDayKey(),
      cachedAt: Date.now(),
      payload,
    });

    const { result } = renderHook(() =>
      useRecentEntries({ enabled: true, extraSymbols: [] })
    );

    await waitFor(() => expect(result.current.data).toEqual(payload));
    expect(result.current.cacheSource).toBe("indexeddb");
    expect(result.current.loading).toBe(false);
    expect(result.current.refreshing).toBe(false);
    expect(mockFetchRecentEntries).not.toHaveBeenCalled();
  });

  it("shows stale IndexedDB snapshot immediately while revalidating from the server", async () => {
    const stale = makePayload({ as_of_date: "2026-12-26", scanned_count: 1500 });
    const fresh = makePayload({ as_of_date: "2026-12-27", scanned_count: 1648 });
    mockReadRecentEntriesCache.mockResolvedValueOnce({
      key: "",
      dataDay: "2000-01-01",
      cachedAt: 1,
      payload: stale,
    });
    let resolveFetch!: (val: RecentEntriesPayload) => void;
    mockFetchRecentEntries.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        })
    );

    const { result } = renderHook(() =>
      useRecentEntries({ enabled: true, extraSymbols: [] })
    );

    await waitFor(() => expect(result.current.data).toEqual(stale));
    expect(result.current.loading).toBe(false);
    expect(result.current.refreshing).toBe(true);
    expect(result.current.cacheSource).toBe("indexeddb");

    act(() => {
      resolveFetch(fresh);
    });

    await waitFor(() => expect(result.current.data).toEqual(fresh));
    expect(result.current.refreshing).toBe(false);
    expect(result.current.cacheSource).toBe("network");
  });

  it("keeps visible data and sets refreshing while refresh() calls GET with refresh: true", async () => {
    const first = makePayload({ scanned_count: 100 });
    const second = makePayload({ scanned_count: 200, cached: true });
    let resolveSecond!: (val: RecentEntriesPayload) => void;
    mockFetchRecentEntries.mockResolvedValueOnce(first).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSecond = resolve;
        })
    );

    const { result } = renderHook(() =>
      useRecentEntries({ enabled: true, extraSymbols: [] })
    );

    await waitFor(() => expect(result.current.data).toEqual(first));

    act(() => {
      result.current.refresh();
    });

    await waitFor(() => expect(result.current.refreshing).toBe(true));
    expect(result.current.loading).toBe(false);
    expect(result.current.data).toEqual(first);

    act(() => {
      resolveSecond(second);
    });

    await waitFor(() => expect(result.current.data).toEqual(second));
    expect(result.current.refreshing).toBe(false);
    expect(mockFetchRecentEntries).toHaveBeenCalledTimes(2);
    expect(mockFetchRecentEntries.mock.calls[1]?.[0]).toEqual({
      extra_symbols: [],
      refresh: true,
    });
  });

  it("falls back to streamRecentEntries on 404 snapshot missing", async () => {
    const streamed = makePayload({ scanned_count: 1600, cached: false });
    mockFetchRecentEntries.mockRejectedValueOnce(
      new MockApiError("Missing snapshot", 404, "RECENT_ENTRIES_SNAPSHOT_MISSING")
    );
    mockStreamRecentEntries.mockImplementationOnce(async (_req, onFrame) => {
      onFrame({ type: "progress", loaded: 800, total: 1600, stage: "scanning" });
      onFrame({ type: "result", payload: streamed });
      onFrame({ type: "done", cached: false, duration_ms: 420 });
    });

    const { result } = renderHook(() =>
      useRecentEntries({ enabled: true, extraSymbols: [] })
    );

    await waitFor(() => expect(result.current.data).toEqual(streamed));
    expect(result.current.cacheSource).toBe("live_fallback");
    expect(result.current.loading).toBe(false);
    expect(result.current.progress).toBeNull();
    expect(mockStreamRecentEntries).toHaveBeenCalledTimes(1);
    expect(mockWriteRecentEntriesCache).toHaveBeenCalledTimes(1);
  });

  it("surfaces errors and recovers on retry()", async () => {
    const recovered = makePayload({ scanned_count: 1500 });
    mockFetchRecentEntries
      .mockRejectedValueOnce(new Error("Network down"))
      .mockResolvedValueOnce(recovered);

    const { result } = renderHook(() =>
      useRecentEntries({ enabled: true, extraSymbols: [] })
    );

    await waitFor(() => {
      expect(result.current.error).toBe("Network down");
      expect(result.current.loading).toBe(false);
    });

    act(() => {
      result.current.retry();
    });
    await waitFor(() => {
      expect(result.current.data).toEqual(recovered);
      expect(result.current.loading).toBe(false);
    });
    expect(result.current.error).toBeNull();
  });

  it("aborts the active GET request on unmount", async () => {
    let capturedSignal: AbortSignal | undefined;
    mockFetchRecentEntries.mockImplementationOnce(async (_req, signal) => {
      capturedSignal = signal;
      await new Promise(() => {
        // intentionally pending
      });
      return makePayload();
    });

    const { unmount } = renderHook(() =>
      useRecentEntries({ enabled: true, extraSymbols: [] })
    );

    await waitFor(() => expect(capturedSignal).toBeDefined());
    expect(capturedSignal?.aborted).toBe(false);
    unmount();
    expect(capturedSignal?.aborted).toBe(true);
  });

  it("caps extra_symbols at 200 unique sorted tickers", async () => {
    const payload = makePayload();
    mockFetchRecentEntries.mockResolvedValueOnce(payload);

    const overLimit = Array.from({ length: 225 }, (_, i) => `SYM${String(i).padStart(3, "0")}`);
    const { result } = renderHook(() =>
      useRecentEntries({ enabled: true, extraSymbols: overLimit })
    );

    await waitFor(() => expect(result.current.loading).toBe(false));
    const sent = mockFetchRecentEntries.mock.calls[0]?.[0]?.extra_symbols ?? [];
    expect(sent).toHaveLength(200);
    expect(sent[0]).toBe("SYM000");
    expect(sent[199]).toBe("SYM199");
  });
});
