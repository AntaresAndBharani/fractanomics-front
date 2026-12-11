import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, fetchCandles, fetchMarkets } from "./client";

describe("API client", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("fetches markets summary payload", async () => {
    const payload = {
      updated_at: "2026-12-10T19:00:00Z",
      stale: false,
      instruments: [],
    };
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(payload), { status: 200 })
    );
    vi.stubGlobal("fetch", fetchMock);

    const res = await fetchMarkets();
    expect(res).toEqual(payload);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/markets",
      expect.objectContaining({ method: "GET" })
    );
  });

  it("fetches candles payload for higher timeframes", async () => {
    const payload = {
      symbol: "US500",
      name: "S&P 500 Index",
      category: "Equity Index",
      interval: "3M",
      provider: "yahoo",
      upstream_symbol: "^GSPC",
      decimals: 2,
      stale: false,
      warning: null,
      updated_at: "2026-12-10T00:15:00Z",
      candles: [],
    };
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(payload), { status: 200 })
    );
    vi.stubGlobal("fetch", fetchMock);

    const res = await fetchCandles("US500", "3M");
    expect(res).toEqual(payload);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/markets/US500/candles?interval=3M",
      expect.objectContaining({ method: "GET" })
    );
  });

  it("extracts structured FastAPI detail errors into ApiError", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          detail: {
            code: "HISTORY_UNAVAILABLE",
            message: "Snapshot not synced yet",
          },
        }),
        { status: 503 }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchCandles("US500", "1D")).rejects.toMatchObject({
      name: "ApiError",
      status: 503,
      code: "HISTORY_UNAVAILABLE",
      message: "Snapshot not synced yet",
    });

    try {
      await fetchCandles("US500", "1D");
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
    }
  });
});
