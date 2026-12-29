import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  PORTFOLIO_KEY_STORAGE_KEY,
  usePortfolioSync,
} from "./usePortfolioSync";
import { DEFAULT_NORM200_PARAMS } from "../strategies/types";

function makeWireEnvelope(version: string, symbol = "US500") {
  return {
    version,
    portfolio: {
      schema_version: 1,
      updated_at: "2026-12-28T12:00:00Z",
      intervals: [
        {
          interval_id: `iv-${symbol.toLowerCase()}-1`,
          symbol,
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
      pinned_symbols: [],
      custom_instruments: [],
      watchlists: [],
    },
  };
}

describe("usePortfolioSync (account-owned)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.history.replaceState(null, "", "/");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("loads account portfolio automatically and saves mutations with If-Match", async () => {
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url === "/api/v1/portfolio" && (!init?.method || init.method === "GET")) {
        return Promise.resolve(
          new Response(JSON.stringify({ detail: { code: "PORTFOLIO_NOT_FOUND", message: "none" } }), {
            status: 404,
          })
        );
      }
      if (url === "/api/v1/portfolio" && init?.method === "PUT") {
        expect((init.headers as Record<string, string>)["If-Match"]).toBe('"0"');
        return Promise.resolve(
          new Response(JSON.stringify(makeWireEnvelope("1", "BTCUSD")), {
            status: 200,
            headers: { ETag: '"1"' },
          })
        );
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });
    vi.stubGlobal("fetch", fetchMock);

    const { result } = renderHook(() =>
      usePortfolioSync({ accountUsername: "testuser" })
    );

    await waitFor(() => expect(result.current.syncStatus).toBe("synced"));
    expect(result.current.version).toBe("0");

    await act(async () => {
      const res = await result.current.addInterval({
        symbol: "BTCUSD",
        addedAt: "2026-01-02",
        strategyParams: DEFAULT_NORM200_PARAMS,
      });
      expect(res.ok).toBe(true);
    });

    expect(result.current.version).toBe("1");
    expect(result.current.document.intervals[0].symbol).toBe("BTCUSD");
  });

  it("auto-imports a legacy localStorage key once when account portfolio is empty", async () => {
    const legacyKey = "LegacyKey_1234567890_ABCDEFGH_1234";
    window.localStorage.setItem(PORTFOLIO_KEY_STORAGE_KEY, legacyKey);

    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url === "/api/v1/portfolio") {
        return Promise.resolve(
          new Response(JSON.stringify({ detail: { code: "PORTFOLIO_NOT_FOUND", message: "none" } }), {
            status: 404,
          })
        );
      }
      if (url === "/api/v1/portfolio/import-legacy" && init?.method === "POST") {
        expect((init.headers as Record<string, string>)["X-Portfolio-Key"]).toBe(legacyKey);
        const env = makeWireEnvelope("5", "US500");
        return Promise.resolve(
          new Response(
            JSON.stringify({
              imported: true,
              already_exists: false,
              message: "ok",
              version: "5",
              portfolio: env.portfolio,
            }),
            { status: 200, headers: { ETag: '"5"' } }
          )
        );
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });
    vi.stubGlobal("fetch", fetchMock);

    const { result } = renderHook(() =>
      usePortfolioSync({ accountUsername: "testuser" })
    );

    await waitFor(() => expect(result.current.version).toBe("5"));
    expect(result.current.pairNotice).toContain("testuser");
    expect(window.localStorage.getItem(PORTFOLIO_KEY_STORAGE_KEY)).toBeNull();
  });

  it("clears stale legacy key without clobbering when account already has a portfolio", async () => {
    const legacyKey = "LegacyKey_1234567890_ABCDEFGH_1234";
    window.localStorage.setItem(PORTFOLIO_KEY_STORAGE_KEY, legacyKey);

    const fetchMock = vi.fn((url: string) => {
      if (url === "/api/v1/portfolio") {
        return Promise.resolve(
          new Response(JSON.stringify(makeWireEnvelope("9", "IBEX35")), {
            status: 200,
            headers: { ETag: '"9"' },
          })
        );
      }
      return Promise.reject(new Error(`Should not call ${url}`));
    });
    vi.stubGlobal("fetch", fetchMock);

    const { result } = renderHook(() =>
      usePortfolioSync({ accountUsername: "testuser" })
    );

    await waitFor(() => expect(result.current.version).toBe("9"));
    expect(result.current.document.intervals[0].symbol).toBe("IBEX35");
    expect(window.localStorage.getItem(PORTFOLIO_KEY_STORAGE_KEY)).toBeNull();
  });
});
