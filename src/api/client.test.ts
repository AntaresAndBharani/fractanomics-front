import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  fetchCandles,
  fetchCatalog,
  fetchMarkets,
  fetchPortfolio,
  savePortfolio,
  searchMarkets,
} from "./client";
import type { PortfolioDocument } from "../types/portfolio";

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

  it("extracts structured FastAPI detail errors and validation arrays into ApiError", async () => {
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

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            detail: [{ msg: "Value error, overlapping intervals" }],
          }),
          { status: 422 }
        )
      )
    );

    await expect(fetchCandles("US500", "1D")).rejects.toMatchObject({
      status: 422,
      code: "VALIDATION_ERROR",
      message: "Value error, overlapping intervals",
    });
  });

  it("loads and saves portfolio envelopes with X-Portfolio-Key and If-Match CAS headers", async () => {
    const wireDoc = {
      schema_version: 1,
      updated_at: "2026-12-16T00:00:00Z",
      intervals: [
        {
          interval_id: "iv-us500-1",
          symbol: "US500",
          strategy_id: "norm200_1s",
          strategy_params: {
            allocation: 1000,
            fee_pct: 0.05,
            sl_pct: 50,
            time_stop_bars: 252,
            re_arm_depth: 1.5,
          },
          added_at: "2026-01-02",
          removed_at: null,
          status: "ACTIVE",
          exit_price_override: null,
          created_at: "2026-01-02T00:00:00Z",
          updated_at: "2026-01-02T00:00:00Z",
        },
      ],
    };

    const getMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ version: "12", portfolio: wireDoc }), {
        status: 200,
        headers: { ETag: '"12"' },
      })
    );
    vi.stubGlobal("fetch", getMock);

    const key = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789";
    const loaded = await fetchPortfolio(key);
    expect(loaded.version).toBe("12");
    expect(loaded.portfolio.intervals[0].intervalId).toBe("iv-us500-1");
    expect(getMock).toHaveBeenCalledWith(
      "/api/v1/portfolio",
      expect.objectContaining({
        method: "GET",
        headers: expect.objectContaining({ "X-Portfolio-Key": key }),
      })
    );

    const putMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ version: "13", portfolio: wireDoc }), {
        status: 200,
        headers: { ETag: '"13"' },
      })
    );
    vi.stubGlobal("fetch", putMock);

    const domainDoc: PortfolioDocument = loaded.portfolio;
    const saved = await savePortfolio(key, domainDoc, "12");
    expect(saved.version).toBe("13");
    expect(putMock).toHaveBeenCalledWith(
      "/api/v1/portfolio",
      expect.objectContaining({
        method: "PUT",
        headers: expect.objectContaining({
          "X-Portfolio-Key": key,
          "If-Match": '"12"',
        }),
      })
    );
  });

  it("fetches curated catalog, live search results, and scoped ?symbols= quotes", async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes("/markets/catalog")) {
        return Promise.resolve(
          new Response(JSON.stringify({ count: 1, instruments: [] }), { status: 200 })
        );
      }
      if (url.includes("/markets/search")) {
        return Promise.resolve(
          new Response(JSON.stringify({ query: "IBEX", results: [] }), { status: 200 })
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({ updated_at: "2026-12-16T00:00:00Z", stale: false, instruments: [] }),
          { status: 200 }
        )
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    await fetchCatalog();
    await searchMarkets("IBEX", 15);
    await fetchMarkets({ symbols: ["US500", "IBEX35", "NATGAS"] });

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/v1/markets/catalog",
      expect.objectContaining({ method: "GET" })
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/v1/markets/search?q=IBEX&limit=15",
      expect.objectContaining({ method: "GET" })
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      "/api/v1/markets?symbols=US500%2CIBEX35%2CNATGAS",
      expect.objectContaining({ method: "GET" })
    );
  });
});
