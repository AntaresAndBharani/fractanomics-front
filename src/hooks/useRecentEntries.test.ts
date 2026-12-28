import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RecentEntriesPayload, RecentEntriesStreamFrame } from "../types/entries";
import {
  clearRecentEntriesMemoryCache,
  useRecentEntries,
} from "./useRecentEntries";

const mockStreamRecentEntries = vi.fn<
  (
    req: { extra_symbols?: string[]; refresh?: boolean },
    onFrame: (frame: RecentEntriesStreamFrame) => void,
    signal?: AbortSignal
  ) => Promise<void>
>();

vi.mock("../api/client", () => ({
  ApiError: class ApiError extends Error {
    status: number;
    constructor(message: string, status = 500) {
      super(message);
      this.status = status;
    }
  },
  streamRecentEntries: (...args: Parameters<typeof mockStreamRecentEntries>) =>
    mockStreamRecentEntries(...args),
}));

function makePayload(overrides: Partial<RecentEntriesPayload> = {}): RecentEntriesPayload {
  return {
    as_of_date: "2026-12-27",
    built_at: "2026-12-28T10:00:00Z",
    cached: false,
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
    mockStreamRecentEntries.mockReset();
  });

  afterEach(() => {
    clearRecentEntriesMemoryCache();
  });

  it("does not fetch when disabled", () => {
    const { result } = renderHook(() =>
      useRecentEntries({ enabled: false, extraSymbols: [] })
    );
    expect(mockStreamRecentEntries).not.toHaveBeenCalled();
    expect(result.current.data).toBeNull();
    expect(result.current.loading).toBe(false);
  });

  it("streams progress and result frames and serves subsequent mounts from session cache", async () => {
    const payload = makePayload({ scanned_count: 1200 });
    mockStreamRecentEntries.mockImplementationOnce(async (_req, onFrame) => {
      onFrame({ type: "progress", loaded: 600, total: 1200, stage: "scanning" });
      onFrame({ type: "result", payload });
      onFrame({ type: "done", cached: false, duration_ms: 420 });
    });

    const { result, unmount } = renderHook(() =>
      useRecentEntries({ enabled: true, extraSymbols: ["tsla", "AAPL", "tsla"] })
    );

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data).toEqual(payload);
    expect(result.current.error).toBeNull();
    expect(mockStreamRecentEntries).toHaveBeenCalledTimes(1);
    expect(mockStreamRecentEntries.mock.calls[0]?.[0]).toEqual({
      extra_symbols: ["AAPL", "TSLA"],
      refresh: false,
    });

    unmount();

    const remount = renderHook(() =>
      useRecentEntries({ enabled: true, extraSymbols: ["AAPL", "TSLA"] })
    );
    await waitFor(() => expect(remount.result.current.data).toEqual(payload));
    expect(mockStreamRecentEntries).toHaveBeenCalledTimes(1);
  });

  it("bypasses cache with refresh: true when refresh() is called", async () => {
    const first = makePayload({ scanned_count: 100 });
    const second = makePayload({ scanned_count: 200, cached: false });
    mockStreamRecentEntries
      .mockImplementationOnce(async (_req, onFrame) => {
        onFrame({ type: "result", payload: first });
        onFrame({ type: "done", cached: true, duration_ms: 10 });
      })
      .mockImplementationOnce(async (_req, onFrame) => {
        onFrame({ type: "result", payload: second });
        onFrame({ type: "done", cached: false, duration_ms: 500 });
      });

    const { result } = renderHook(() =>
      useRecentEntries({ enabled: true, extraSymbols: [] })
    );

    await waitFor(() => expect(result.current.data).toEqual(first));

    act(() => {
      result.current.refresh();
    });

    await waitFor(() => expect(result.current.data).toEqual(second));
    expect(mockStreamRecentEntries).toHaveBeenCalledTimes(2);
    expect(mockStreamRecentEntries.mock.calls[1]?.[0]).toEqual({
      extra_symbols: [],
      refresh: true,
    });
  });

  it("surfaces error frames and rejected promises and recovers on retry()", async () => {
    const recovered = makePayload({ scanned_count: 1500 });
    mockStreamRecentEntries
      .mockImplementationOnce(async (_req, onFrame) => {
        onFrame({
          type: "error",
          code: "RECENT_ENTRIES_FAILED",
          message: "Scan failed",
        });
      })
      .mockRejectedValueOnce(new Error("Network down"))
      .mockImplementationOnce(async (_req, onFrame) => {
        onFrame({ type: "result", payload: recovered });
        onFrame({ type: "done", cached: false, duration_ms: 50 });
      });

    const { result } = renderHook(() =>
      useRecentEntries({ enabled: true, extraSymbols: [] })
    );

    await waitFor(() => {
      expect(result.current.error).toBe("Scan failed");
      expect(result.current.loading).toBe(false);
    });

    act(() => {
      result.current.retry();
    });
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

  it("aborts the active stream on unmount", () => {
    let capturedSignal: AbortSignal | undefined;
    mockStreamRecentEntries.mockImplementationOnce(async (_req, _onFrame, signal) => {
      capturedSignal = signal;
      await new Promise(() => {
        // intentionally pending
      });
    });

    const { unmount } = renderHook(() =>
      useRecentEntries({ enabled: true, extraSymbols: [] })
    );

    expect(capturedSignal).toBeDefined();
    expect(capturedSignal?.aborted).toBe(false);
    unmount();
    expect(capturedSignal?.aborted).toBe(true);
  });

  it("caps extra_symbols at 200 unique sorted tickers", async () => {
    const payload = makePayload();
    mockStreamRecentEntries.mockImplementationOnce(async (_req, onFrame) => {
      onFrame({ type: "result", payload });
      onFrame({ type: "done", cached: false, duration_ms: 20 });
    });

    const overLimit = Array.from({ length: 225 }, (_, i) => `SYM${String(i).padStart(3, "0")}`);
    const { result } = renderHook(() =>
      useRecentEntries({ enabled: true, extraSymbols: overLimit })
    );

    await waitFor(() => expect(result.current.loading).toBe(false));
    const sent = mockStreamRecentEntries.mock.calls[0]?.[0]?.extra_symbols ?? [];
    expect(sent).toHaveLength(200);
    expect(sent[0]).toBe("SYM000");
    expect(sent[199]).toBe("SYM199");
  });
});
