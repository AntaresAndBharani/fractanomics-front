import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import type { CandlesResponse, Interval, MarketsResponse } from "./types/market";

const { mockCreateChart, mockSeries } = vi.hoisted(() => {
  const series = {
    setData: vi.fn(),
    priceScale: vi.fn(() => ({ applyOptions: vi.fn() })),
  };
  const chart = {
    addSeries: vi.fn(() => series),
    removeSeries: vi.fn(),
    applyOptions: vi.fn(),
    subscribeCrosshairMove: vi.fn(),
    timeScale: vi.fn(() => ({ fitContent: vi.fn() })),
    remove: vi.fn(),
  };
  return {
    mockCreateChart: vi.fn(() => chart),
    mockSeries: series,
  };
});

vi.mock("lightweight-charts", () => ({
  createChart: mockCreateChart,
  CandlestickSeries: "CandlestickSeries",
  LineSeries: "LineSeries",
  HistogramSeries: "HistogramSeries",
  ColorType: { Solid: "solid" },
  CrosshairMode: { Normal: 0 },
}));

const MARKETS_PAYLOAD: MarketsResponse = {
  updated_at: "2026-12-10T19:00:00Z",
  stale: false,
  instruments: [
    {
      symbol: "US500",
      name: "S&P 500 E-Mini",
      category: "Index Futures",
      provider: "yahoo",
      upstream_symbol: "ES=F",
      decimals: 2,
      price: 6084.5,
      change: 38.75,
      change_percent: 0.64,
      updated_at: "2026-12-10T19:00:00Z",
      stale: false,
    },
    {
      symbol: "US100",
      name: "Nasdaq 100 E-Mini",
      category: "Index Futures",
      provider: "yahoo",
      upstream_symbol: "NQ=F",
      decimals: 2,
      price: 21542.25,
      change: 238.5,
      change_percent: 1.12,
      updated_at: "2026-12-10T19:00:00Z",
      stale: false,
    },
    {
      symbol: "XAUUSD",
      name: "Gold Futures",
      category: "Precious Metals",
      provider: "yahoo",
      upstream_symbol: "GC=F",
      decimals: 2,
      price: 2714.8,
      change: 11.1,
      change_percent: 0.41,
      updated_at: "2026-12-10T19:00:00Z",
      stale: false,
    },
    {
      symbol: "XAGUSD",
      name: "Silver Futures",
      category: "Precious Metals",
      provider: "yahoo",
      upstream_symbol: "SI=F",
      decimals: 3,
      price: 31.845,
      change: -0.266,
      change_percent: -0.83,
      updated_at: "2026-12-10T19:00:00Z",
      stale: false,
    },
    {
      symbol: "BTCUSD",
      name: "Bitcoin Spot",
      category: "Crypto 24/7",
      provider: "binance",
      upstream_symbol: "BTCUSDT",
      decimals: 2,
      price: 97420.0,
      change: 2264.5,
      change_percent: 2.38,
      updated_at: "2026-12-10T19:00:00Z",
      stale: false,
    },
  ],
};

function makeCandlesPayload(
  symbol: string,
  interval: Interval,
  overrides: Partial<CandlesResponse> = {}
): CandlesResponse {
  const inst = MARKETS_PAYLOAD.instruments.find((i) => i.symbol === symbol) ?? MARKETS_PAYLOAD.instruments[0];
  return {
    symbol: inst.symbol,
    name: inst.name,
    category: inst.category,
    interval,
    provider: inst.provider,
    upstream_symbol: inst.upstream_symbol,
    decimals: inst.decimals,
    stale: false,
    warning: null,
    updated_at: "2026-12-10T19:00:00Z",
    candles: [
      { time: 1796860800, open: inst.price - 10, high: inst.price + 5, low: inst.price - 15, close: inst.price - 2, volume: 1200 },
      { time: 1796864400, open: inst.price - 2, high: inst.price + 8, low: inst.price - 4, close: inst.price, volume: 1500 },
    ],
    ...overrides,
  };
}

describe("App Trading Terminal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders loading skeleton then populates all 5 core markets and handles symbol/timeframe/theme switches", async () => {
    const user = userEvent.setup();

    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/v1/markets") {
        return Promise.resolve(new Response(JSON.stringify(MARKETS_PAYLOAD), { status: 200 }));
      }
      if (url.includes("/markets/BTCUSD/candles")) {
        const tf = (new URL(url, "http://localhost").searchParams.get("interval") || "1H") as Interval;
        return Promise.resolve(
          new Response(JSON.stringify(makeCandlesPayload("BTCUSD", tf)), { status: 200 })
        );
      }
      if (url.includes("/markets/US500/candles")) {
        const tf = (new URL(url, "http://localhost").searchParams.get("interval") || "1H") as Interval;
        return Promise.resolve(
          new Response(JSON.stringify(makeCandlesPayload("US500", tf)), { status: 200 })
        );
      }
      return Promise.resolve(new Response("Not found", { status: 404 }));
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<App />);

    expect(screen.getByTestId("chart-loading")).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByTestId("market-chart-canvas")).toBeInTheDocument();
    });

    for (const sym of ["US500", "US100", "XAUUSD", "XAGUSD", "BTCUSD"]) {
      expect(screen.getByTestId(`watchlist-item-${sym}`)).toBeInTheDocument();
    }
    expect(screen.getByTestId("active-price")).toHaveTextContent("6,084.50");
    expect(mockCreateChart).toHaveBeenCalledTimes(1);
    expect(mockSeries.setData).toHaveBeenCalled();

    // Switch instrument to BTCUSD
    await user.click(screen.getByTestId("watchlist-item-BTCUSD"));
    await waitFor(() => {
      expect(screen.getByTestId("active-price")).toHaveTextContent("97,420.00");
    });

    // Switch timeframe to 4H
    await user.click(screen.getByRole("button", { name: "4H" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/markets/BTCUSD/candles?interval=4H",
        expect.any(Object)
      );
    });

    // Toggle series & overlays
    await user.click(screen.getByRole("button", { name: "Line" }));
    expect(screen.getByRole("button", { name: "Line" })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "EMA 50" }));
    expect(screen.getByRole("button", { name: "EMA 50" })).toHaveAttribute("aria-pressed", "true");

    // Toggle theme dark -> light -> dark
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    await user.click(screen.getByRole("button", { name: "Toggle dark or light theme" }));
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    await user.click(screen.getByRole("button", { name: "Toggle dark or light theme" }));
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("displays non-blocking stale cache banner and recovers on retry", async () => {
    const user = userEvent.setup();
    let staleMode = true;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/v1/markets") {
          return Promise.resolve(new Response(JSON.stringify(MARKETS_PAYLOAD), { status: 200 }));
        }
        return Promise.resolve(
          new Response(
            JSON.stringify(
              makeCandlesPayload("US500", "1H", {
                stale: staleMode,
                warning: staleMode ? "Serving cached data (120s old)" : null,
              })
            ),
            { status: 200 }
          )
        );
      })
    );

    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId("stale-banner")).toBeInTheDocument();
    });
    expect(screen.getByText(/Serving cached data/i)).toBeInTheDocument();

    staleMode = false;
    await user.click(screen.getByRole("button", { name: "Retry live fetch" }));
    await waitFor(() => {
      expect(screen.queryByTestId("stale-banner")).not.toBeInTheDocument();
    });
  });

  it("renders empty state and switches to 1D view", async () => {
    const user = userEvent.setup();

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/v1/markets") {
          return Promise.resolve(new Response(JSON.stringify(MARKETS_PAYLOAD), { status: 200 }));
        }
        if (url.includes("interval=1D")) {
          return Promise.resolve(
            new Response(JSON.stringify(makeCandlesPayload("US500", "1D")), { status: 200 })
          );
        }
        return Promise.resolve(
          new Response(JSON.stringify(makeCandlesPayload("US500", "1H", { candles: [] })), {
            status: 200,
          })
        );
      })
    );

    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId("chart-empty")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "Switch to 1D view" }));
    await waitFor(() => {
      expect(screen.getByTestId("market-chart-canvas")).toBeInTheDocument();
    });
  });

  it("renders error state on 503 and recovers when Retry Request succeeds", async () => {
    const user = userEvent.setup();
    let fail = true;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (fail) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                detail: {
                  code: "UPSTREAM_UNAVAILABLE",
                  message: "Providers unavailable",
                },
              }),
              { status: 503 }
            )
          );
        }
        if (url === "/api/v1/markets") {
          return Promise.resolve(new Response(JSON.stringify(MARKETS_PAYLOAD), { status: 200 }));
        }
        return Promise.resolve(
          new Response(JSON.stringify(makeCandlesPayload("US500", "1H")), { status: 200 })
        );
      })
    );

    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId("chart-error")).toBeInTheDocument();
    });
    expect(
      within(screen.getByTestId("chart-error")).getByText(/503 UPSTREAM_UNAVAILABLE/i)
    ).toBeInTheDocument();

    fail = false;
    await user.click(screen.getByRole("button", { name: "Retry Request" }));
    await waitFor(() => {
      expect(screen.getByTestId("market-chart-canvas")).toBeInTheDocument();
    });
  });
});
