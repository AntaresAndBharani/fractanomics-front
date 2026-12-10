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

  it("extracts structured FastAPI detail errors into ApiError", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          detail: {
            code: "UPSTREAM_UNAVAILABLE",
            message: "Primary and fallback failed",
          },
        }),
        { status: 503 }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchCandles("US500", "1H")).rejects.toMatchObject({
      name: "ApiError",
      status: 503,
      code: "UPSTREAM_UNAVAILABLE",
      message: "Primary and fallback failed",
    });

    try {
      await fetchCandles("US500", "1H");
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
    }
  });
});
