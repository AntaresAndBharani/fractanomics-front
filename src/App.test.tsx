import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import type { Candle, CandlesResponse, Interval, MarketsResponse } from "./types/market";

vi.mock("./hooks/useAuth", () => ({
  useAuth: () => ({
    status: "authenticated",
    user: {
      user_id: "usr_test_frcttrdr",
      username: "frcttrdr",
      email: "fractanomics@gmail.com",
      session_expires_at: "2026-12-29T12:00:00Z",
      remember_me: true,
    },
    error: null,
    sessionExpired: false,
    retryCheck: vi.fn(),
    signIn: vi.fn(),
    signOut: vi.fn().mockResolvedValue(undefined),
    signOutAll: vi.fn().mockResolvedValue(undefined),
    changePassword: vi.fn(),
    clearLocalSession: vi.fn(),
    clearSessionExpired: vi.fn(),
  }),
  clearUserLocalCaches: vi.fn(),
}));

const {
  mockCreateChart,
  mockSeries,
  mockSeriesCalls,
  mockCreatePriceLine,
  mockTimeScale,
  mockRightPriceScale,
  mockSubPanePriceScale,
  mockPanes,
  mockGetPaneScaleMode,
  mockResetPanes,
} = vi.hoisted(() => {
  const seriesCalls: Array<{
    type: unknown;
    options: Record<string, unknown> | undefined;
    paneIndex: number;
    data: unknown[];
    primitives: Array<{
      getOptions?: () => {
        points: unknown[];
        color: string;
        multiSeries: boolean;
      };
    }>;
  }> = [];
  const createPriceLine = vi.fn(() => ({}));
  const removePriceLine = vi.fn();
  const series = {
    setData: vi.fn((data: unknown[]) => {
      const latest = seriesCalls[seriesCalls.length - 1];
      if (latest) {
        latest.data = data;
      }
    }),
    priceScale: vi.fn(() => ({ applyOptions: vi.fn() })),
    createPriceLine,
    removePriceLine,
    priceToCoordinate: vi.fn(() => 100),
  };

  interface MockPaneState {
    series: Set<object>;
    preserveEmpty: boolean;
    scaleMode: number;
    scaleApi: { applyOptions: ReturnType<typeof vi.fn> };
    api: {
      setStretchFactor: ReturnType<typeof vi.fn>;
      setPreserveEmptyPane: (preserve: boolean) => void;
    };
  }

  const rightPriceScale = {
    applyOptions: vi.fn(),
  };
  const subPanePriceScale = {
    applyOptions: vi.fn(),
  };

  function makePane(scaleApi: { applyOptions: ReturnType<typeof vi.fn> }): MockPaneState {
    const pane: MockPaneState = {
      series: new Set<object>(),
      preserveEmpty: false,
      scaleMode: 0,
      scaleApi: {
        applyOptions: vi.fn((opts?: { mode?: number }) => {
          scaleApi.applyOptions(opts);
          if (opts && typeof opts.mode === "number") {
            pane.scaleMode = opts.mode;
          }
        }),
      },
      api: {
        setStretchFactor: vi.fn(),
        setPreserveEmptyPane: (preserve: boolean) => {
          pane.preserveEmpty = preserve;
        },
      },
    };
    return pane;
  }

  let paneList: MockPaneState[] = [makePane(rightPriceScale)];

  const timeScale = {
    fitContent: vi.fn(),
    setVisibleLogicalRange: vi.fn(),
    getVisibleLogicalRange: vi.fn(() => ({ from: 10, to: 120 })),
    timeToCoordinate: vi.fn(() => 200),
    applyOptions: vi.fn(),
  };
  const panes = vi.fn(() => paneList.map((p) => p.api));
  const removePane = vi.fn((idx: number) => {
    if (paneList.length > 1 && idx >= 0 && idx < paneList.length) {
      paneList.splice(idx, 1);
    }
  });
  const resetPanes = () => {
    paneList = [makePane(rightPriceScale)];
    seriesCalls.length = 0;
  };
  const getPaneScaleMode = (paneIndex: number) => paneList[paneIndex]?.scaleMode ?? null;

  const chart = {
    addSeries: vi.fn((type: unknown, options?: Record<string, unknown>, paneIndex = 0) => {
      while (paneList.length <= paneIndex) {
        paneList.push(makePane(subPanePriceScale));
      }
      const entry = {
        type,
        options,
        paneIndex,
        data: [] as unknown[],
        primitives: [] as Array<{
          getOptions?: () => {
            points: unknown[];
            color: string;
            multiSeries: boolean;
          };
        }>,
      };
      seriesCalls.push(entry);
      const instance = {
        setData: (data: unknown[]) => {
          entry.data = data;
          series.setData(data);
        },
        priceScale: series.priceScale,
        createPriceLine: series.createPriceLine,
        removePriceLine: series.removePriceLine,
        priceToCoordinate: series.priceToCoordinate,
        attachPrimitive: vi.fn((primitive: (typeof entry.primitives)[number]) => {
          entry.primitives.push(primitive);
        }),
        detachPrimitive: vi.fn((primitive: (typeof entry.primitives)[number]) => {
          const idx = entry.primitives.indexOf(primitive);
          if (idx >= 0) {
            entry.primitives.splice(idx, 1);
          }
        }),
      };
      paneList[paneIndex].series.add(instance);
      return instance;
    }),
    removeSeries: vi.fn((instance: object) => {
      for (let i = 0; i < paneList.length; i++) {
        const pane = paneList[i];
        if (pane.series.delete(instance)) {
          if (pane.series.size === 0 && !pane.preserveEmpty && paneList.length > 1) {
            paneList.splice(i, 1);
          }
          break;
        }
      }
    }),
    applyOptions: vi.fn(),
    subscribeCrosshairMove: vi.fn(),
    unsubscribeCrosshairMove: vi.fn(),
    subscribeClick: vi.fn(),
    unsubscribeClick: vi.fn(),
    timeScale: vi.fn(() => timeScale),
    priceScale: vi.fn((_id: string, paneIndex = 0) => {
      const target = paneList[paneIndex];
      if (target) {
        return target.scaleApi;
      }
      return paneIndex === 1 ? subPanePriceScale : rightPriceScale;
    }),
    panes,
    removePane,
    remove: vi.fn(),
  };
  return {
    mockCreateChart: vi.fn(() => chart),
    mockSeries: series,
    mockSeriesCalls: seriesCalls,
    mockCreatePriceLine: createPriceLine,
    mockTimeScale: timeScale,
    mockRightPriceScale: rightPriceScale,
    mockSubPanePriceScale: subPanePriceScale,
    mockPanes: panes,
    mockGetPaneScaleMode: getPaneScaleMode,
    mockResetPanes: resetPanes,
  };
});

vi.mock("lightweight-charts", () => ({
  createChart: mockCreateChart,
  CandlestickSeries: "CandlestickSeries",
  LineSeries: "LineSeries",
  HistogramSeries: "HistogramSeries",
  ColorType: { Solid: "solid" },
  CrosshairMode: { Normal: 0 },
  LineStyle: { Solid: 0, Dotted: 1, Dashed: 2, LargeDashed: 3, SparseDotted: 4 },
  MismatchDirection: { NearestLeft: -1, None: 0, NearestRight: 1 },
  PriceScaleMode: { Normal: 0, Logarithmic: 1 },
  TickMarkType: { Year: 0, Month: 1, DayOfMonth: 2, Time: 3, TimeWithSeconds: 4 },
  isBusinessDay: (t: unknown) => typeof t === "object" && t !== null && "year" in t,
}));

const MARKETS_PAYLOAD: MarketsResponse = {
  updated_at: "2026-12-10T19:00:00Z",
  stale: false,
  instruments: [
    {
      symbol: "US500",
      name: "S&P 500 Index",
      category: "Equity Index",
      provider: "yahoo",
      upstream_symbol: "^GSPC",
      decimals: 2,
      price: 6084.5,
      change: 38.75,
      change_percent: 0.64,
      updated_at: "2026-12-10T19:00:00Z",
      stale: false,
    },
    {
      symbol: "US100",
      name: "Nasdaq 100 Index",
      category: "Equity Index",
      provider: "yahoo",
      upstream_symbol: "^NDX",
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

function makeDenseCandles(price: number, count = 300): Candle[] {
  const start = 1796860800 - (count - 1) * 86400;
  return Array.from({ length: count }, (_, idx) => {
    const close = price - (count - 1 - idx) * 0.25;
    return {
      time: idx === 0 ? -1325635200 : start + idx * 86400,
      open: close - 2,
      high: close + 4,
      low: close - 5,
      close,
      volume: 1000 + idx * 10,
    };
  });
}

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
    provider: inst.provider === "binance" ? "yahoo+binance" : inst.provider,
    upstream_symbol: inst.symbol === "BTCUSD" ? "BTC-USD" : inst.upstream_symbol,
    decimals: inst.decimals,
    stale: false,
    warning: null,
    updated_at: "2026-12-10T00:15:00Z",
    candles: [
      { time: -1325635200, open: 17.5, high: 17.8, low: 17.4, close: 17.66, volume: 900 },
      { time: 1796860800, open: inst.price - 2, high: inst.price + 8, low: inst.price - 4, close: inst.price, volume: 1500 },
    ],
    ...overrides,
  };
}

describe("App Trading Terminal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockResetPanes();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("defaults to 1D, renders all 9 timeframes, supports Log scale, All fit, zoom preservation, and theme toggle", async () => {
    const user = userEvent.setup();

    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/v1/markets") {
        return Promise.resolve(new Response(JSON.stringify(MARKETS_PAYLOAD), { status: 200 }));
      }
      if (url.includes("/markets/US500/candles")) {
        const tf = (new URL(url, "http://localhost").searchParams.get("interval") || "1D") as Interval;
        return Promise.resolve(
          new Response(
            JSON.stringify(
              makeCandlesPayload("US500", tf, {
                candles: tf === "1D" ? makeDenseCandles(6084.5, 300) : makeCandlesPayload("US500", tf).candles,
              })
            ),
            { status: 200 }
          )
        );
      }
      if (url.includes("/markets/BTCUSD/candles")) {
        const tf = (new URL(url, "http://localhost").searchParams.get("interval") || "1D") as Interval;
        return Promise.resolve(
          new Response(JSON.stringify(makeCandlesPayload("BTCUSD", tf)), { status: 200 })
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

    // All 9 new timeframes rendered, intraday frames gone
    for (const tf of ["1D", "1W", "2W", "1M", "2M", "3M", "1Y", "2Y", "3Y"]) {
      expect(screen.getByRole("button", { name: tf })).toBeInTheDocument();
    }
    expect(screen.queryByRole("button", { name: "1H" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "4H" })).not.toBeInTheDocument();

    // Initial 1D (> 250 bars) opens zoomed to latest 250 bars and shows 1927-2026 history span
    expect(screen.getByText("1927–2026")).toBeInTheDocument();
    expect(mockSeries.setData).toHaveBeenCalled();
    expect(mockTimeScale.setVisibleLogicalRange).toHaveBeenCalledWith({ from: 50, to: 303 });
    expect(screen.getByRole("button", { name: "1D" })).toHaveAttribute("aria-pressed", "true");

    // Click "All" to fit full inception-to-present history
    await user.click(screen.getByRole("button", { name: "Fit entire asset history" }));
    expect(mockTimeScale.fitContent).toHaveBeenCalled();

    // Toggle Log scale
    await user.click(screen.getByRole("button", { name: "Log" }));
    expect(screen.getByRole("button", { name: "Log" })).toHaveAttribute("aria-pressed", "true");
    expect(mockRightPriceScale.applyOptions).toHaveBeenCalledWith({ mode: 1 });

    // Switch instrument to BTCUSD and timeframe to 3M (auto-fits full higher timeframe)
    await user.click(screen.getByTestId("watchlist-item-BTCUSD"));
    await waitFor(() => {
      expect(screen.getByTestId("active-price")).toHaveTextContent("97,420.00");
    });

    await user.click(screen.getByRole("button", { name: "3M" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/markets/BTCUSD/candles?interval=3M",
        expect.any(Object)
      );
    });

    // Toggle series & overlays (preserves visible logical range)
    await user.click(screen.getByRole("button", { name: "Line" }));
    expect(screen.getByRole("button", { name: "Line" })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "EMA 50" }));
    expect(screen.getByRole("button", { name: "EMA 50" })).toHaveAttribute("aria-pressed", "true");
    expect(mockTimeScale.setVisibleLogicalRange).toHaveBeenCalledWith({ from: 10, to: 120 });

    // Toggle theme dark -> light -> dark
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    await user.click(screen.getByRole("button", { name: "Toggle dark or light theme" }));
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    await user.click(screen.getByRole("button", { name: "Toggle dark or light theme" }));
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("refreshes live watchlist quotes on 60s timer without re-fetching static daily candles", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/v1/markets") {
        return Promise.resolve(new Response(JSON.stringify(MARKETS_PAYLOAD), { status: 200 }));
      }
      return Promise.resolve(new Response(JSON.stringify(makeCandlesPayload("US500", "1D")), { status: 200 }));
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId("market-chart-canvas")).toBeInTheDocument();
    });

    const initialMarketCalls = fetchMock.mock.calls.filter(([u]) => u === "/api/v1/markets").length;
    const initialCandleCalls = fetchMock.mock.calls.filter(([u]) => String(u).includes("/candles")).length;

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });

    const afterMarketCalls = fetchMock.mock.calls.filter(([u]) => u === "/api/v1/markets").length;
    const afterCandleCalls = fetchMock.mock.calls.filter(([u]) => String(u).includes("/candles")).length;

    expect(afterMarketCalls).toBe(initialMarketCalls + 1);
    expect(afterCandleCalls).toBe(initialCandleCalls);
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
              makeCandlesPayload("US500", "1D", {
                stale: staleMode,
                warning: staleMode ? "Daily history snapshot is 40h old" : null,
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
    expect(screen.getByText(/Daily history snapshot is 40h old/i)).toBeInTheDocument();

    staleMode = false;
    await user.click(screen.getByRole("button", { name: "Retry live fetch" }));
    await waitFor(() => {
      expect(screen.queryByTestId("stale-banner")).not.toBeInTheDocument();
    });
  });

  it("renders empty state on non-1D interval and switches to 1D view", async () => {
    const user = userEvent.setup();

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/v1/markets") {
          return Promise.resolve(new Response(JSON.stringify(MARKETS_PAYLOAD), { status: 200 }));
        }
        if (url.includes("interval=3M")) {
          return Promise.resolve(
            new Response(JSON.stringify(makeCandlesPayload("US500", "3M", { candles: [] })), {
              status: 200,
            })
          );
        }
        return Promise.resolve(
          new Response(JSON.stringify(makeCandlesPayload("US500", "1D")), { status: 200 })
        );
      })
    );

    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId("market-chart-canvas")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "3M" }));
    await waitFor(() => {
      expect(screen.getByTestId("chart-empty")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "Switch to 1D view" }));
    await waitFor(() => {
      expect(screen.getByTestId("market-chart-canvas")).toBeInTheDocument();
    });
  });

  it("renders error state on 503 HISTORY_UNAVAILABLE and recovers when Retry Request succeeds", async () => {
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
                  code: "HISTORY_UNAVAILABLE",
                  message: "Daily history snapshot not populated yet",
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
          new Response(JSON.stringify(makeCandlesPayload("US500", "1D")), { status: 200 })
        );
      })
    );

    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId("chart-error")).toBeInTheDocument();
    });
    expect(
      within(screen.getByTestId("chart-error")).getByText(/503 HISTORY_UNAVAILABLE/i)
    ).toBeInTheDocument();

    fail = false;
    await user.click(screen.getByRole("button", { name: "Retry Request" }));
    await waitFor(() => {
      expect(screen.getByTestId("market-chart-canvas")).toBeInTheDocument();
    });
  });

  it("supports Heikin Ashi candles, SMA 200/1000 defaults, and synced linear Index Normalization sub-pane isolated from Log scale", async () => {
    const user = userEvent.setup();
    const bars1050 = makeDenseCandles(6084.5, 1050);

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/v1/markets") {
          return Promise.resolve(new Response(JSON.stringify(MARKETS_PAYLOAD), { status: 200 }));
        }
        return Promise.resolve(
          new Response(JSON.stringify(makeCandlesPayload("US500", "1D", { candles: bars1050 })), {
            status: 200,
          })
        );
      })
    );

    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId("market-chart-canvas")).toBeInTheDocument();
    });

    // Verify default toggle states: Vol, SMA 20, SMA 200 ON; EMA 50, SMA 1000, Idx Norm OFF
    expect(screen.getByRole("button", { name: "Vol" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "SMA 20" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "SMA 200" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "EMA 50" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "SMA 1000" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "Idx Norm" })).toHaveAttribute("aria-pressed", "false");

    const initialLegend = screen.getByTestId("ohlc-legend").textContent ?? "";
    expect(initialLegend).toContain("SMA20:");
    expect(initialLegend).toContain("SMA200:");
    expect(initialLegend).not.toContain("Real C");

    // Switch to Heikin Ashi (HA) and verify HA legend + Real C while SMA values match real OHLC
    mockSeriesCalls.length = 0;
    await user.click(screen.getByRole("button", { name: "HA" }));
    expect(screen.getByRole("button", { name: "HA" })).toHaveAttribute("aria-pressed", "true");

    const haLegend = screen.getByTestId("ohlc-legend");
    expect(haLegend).toHaveTextContent("HA");
    expect(haLegend).toHaveTextContent("Real C 6,084.50");
    // Real SMA20/SMA200 in legend remain identical between Candles and HA
    expect(haLegend.textContent).toContain(
      initialLegend.match(/SMA20:\s*[\d,.]+/)?.[0] ?? "SMA20:"
    );
    expect(haLegend.textContent).toContain(
      initialLegend.match(/SMA200:\s*[\d,.]+/)?.[0] ?? "SMA200:"
    );

    const haCandleSeries = mockSeriesCalls.find((call) => call.type === "CandlestickSeries");
    expect(haCandleSeries).toBeDefined();
    const lastHaBar = haCandleSeries!.data[haCandleSeries!.data.length - 1] as {
      open: number;
      close: number;
    };
    const lastRealBar = bars1050[bars1050.length - 1];
    const expectedHaClose =
      (lastRealBar.open + lastRealBar.high + lastRealBar.low + lastRealBar.close) / 4;
    expect(lastHaBar.close).toBeCloseTo(expectedHaClose, 6);

    // Enable SMA 1000 and Idx Norm (50, 200, 1000)
    await user.click(screen.getByRole("button", { name: "SMA 1000" }));
    expect(screen.getByRole("button", { name: "SMA 1000" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("ohlc-legend")).toHaveTextContent("SMA1000:");

    mockSeriesCalls.length = 0;
    mockCreatePriceLine.mockClear();
    mockSubPanePriceScale.applyOptions.mockClear();

    await user.click(screen.getByRole("button", { name: "Idx Norm" }));
    expect(screen.getByRole("button", { name: "Idx Norm" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "50" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "200" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "1000" })).toHaveAttribute("aria-pressed", "true");

    const normLegend = screen.getByTestId("norm-legend");
    expect(normLegend).toHaveTextContent("Norm50:");
    expect(normLegend).toHaveTextContent("Norm200:");
    expect(normLegend).toHaveTextContent("Norm1000:");

    const pane1Series = mockSeriesCalls.filter((c) => c.paneIndex === 1);
    expect(pane1Series).toHaveLength(3);
    expect(mockCreatePriceLine).toHaveBeenCalledTimes(1);
    expect(mockCreatePriceLine).toHaveBeenCalledWith(
      expect.objectContaining({
        price: 1,
        lineStyle: 2,
        title: "1.000",
      })
    );
    expect(mockSubPanePriceScale.applyOptions).toHaveBeenCalledWith(
      expect.objectContaining({ mode: 0 })
    );

    // Switch Pane 0 to Log scale — Pane 1 MUST stay Linear (mode: 0)
    mockRightPriceScale.applyOptions.mockClear();
    mockSubPanePriceScale.applyOptions.mockClear();
    await user.click(screen.getByRole("button", { name: "Log" }));
    expect(mockRightPriceScale.applyOptions).toHaveBeenCalledWith({ mode: 1 });
    expect(mockSubPanePriceScale.applyOptions).toHaveBeenCalledWith(
      expect.objectContaining({ mode: 0 })
    );
    expect(mockGetPaneScaleMode(0)).toBe(1);
    expect(mockGetPaneScaleMode(1)).toBe(0);

    // Regression: toggling series/overlays/theme while Log + Idx Norm are active MUST NOT reset Pane 0 to Linear
    await user.click(screen.getByRole("button", { name: "Candles" }));
    expect(mockGetPaneScaleMode(0)).toBe(1);
    expect(mockGetPaneScaleMode(1)).toBe(0);

    await user.click(screen.getByRole("button", { name: "Toggle dark or light theme" }));
    expect(mockGetPaneScaleMode(0)).toBe(1);
    expect(mockGetPaneScaleMode(1)).toBe(0);

    // Turning off individual periods and turning off the last one closes Idx Norm cleanly and preserves Pane 0 Log scale
    await user.click(screen.getByRole("button", { name: "50" }));
    expect(mockGetPaneScaleMode(0)).toBe(1);
    await user.click(screen.getByRole("button", { name: "200" }));
    expect(screen.getByRole("button", { name: "Idx Norm" })).toHaveAttribute("aria-pressed", "true");

    await user.click(screen.getByRole("button", { name: "1000" }));
    expect(screen.getByRole("button", { name: "Idx Norm" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByTestId("norm-legend")).not.toBeInTheDocument();
    expect(mockPanes()).toHaveLength(1);
    expect(mockGetPaneScaleMode(0)).toBe(1);

    // Preserved logical range across toggles
    expect(mockTimeScale.setVisibleLogicalRange).toHaveBeenCalledWith({ from: 10, to: 120 });
  });

  it("shows non-blocking insufficient-bars notice on short-history 3Y instead of empty sub-pane", async () => {
    const user = userEvent.setup();
    const bars3Y = makeDenseCandles(6084.5, 34);
    const bars1D = makeDenseCandles(6084.5, 300);

    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/v1/markets") {
        return Promise.resolve(new Response(JSON.stringify(MARKETS_PAYLOAD), { status: 200 }));
      }
      const tf = (new URL(url, "http://localhost").searchParams.get("interval") || "1D") as Interval;
      return Promise.resolve(
        new Response(
          JSON.stringify(
            makeCandlesPayload("US500", tf, {
              candles: tf === "3Y" ? bars3Y : bars1D,
            })
          ),
          { status: 200 }
        )
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId("market-chart-canvas")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "3Y" }));
    await waitFor(() => {
      expect(screen.getByText(/34 bars/i)).toBeInTheDocument();
    });

    mockSeriesCalls.length = 0;
    await user.click(screen.getByRole("button", { name: "Idx Norm" }));

    expect(screen.getByTestId("norm-insufficient-notice")).toHaveTextContent(
      "Index Normalization unavailable on 3Y — 34 bars loaded (needs ≥50 bars)."
    );
    expect(mockSeriesCalls.filter((c) => c.paneIndex === 1)).toHaveLength(0);
    expect(mockPanes()).toHaveLength(1);

    // Quick-switch action returns to 1D and renders sub-pane
    await user.click(screen.getByRole("button", { name: "Switch to 1D" }));
    await waitFor(() => {
      expect(screen.queryByTestId("norm-insufficient-notice")).not.toBeInTheDocument();
    });
    expect(mockSeriesCalls.filter((c) => c.paneIndex === 1).length).toBeGreaterThan(0);
  });

  it("renders default 1.5σ log-space bands + z-scores on Terminal Idx Norm, updates primitives in-place, and opens Info Guide drawer", async () => {
    const user = userEvent.setup();
    const bars1050 = makeDenseCandles(6084.5, 1050);

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/v1/markets") {
          return Promise.resolve(new Response(JSON.stringify(MARKETS_PAYLOAD), { status: 200 }));
        }
        return Promise.resolve(
          new Response(
            JSON.stringify(makeCandlesPayload("US500", "1D", { candles: bars1050 })),
            { status: 200 }
          )
        );
      })
    );

    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId("market-chart-canvas")).toBeInTheDocument();
    });

    // Clicking a σ multiplier while Idx Norm is off turns Idx Norm on and attaches 3 band primitives
    mockSeriesCalls.length = 0;
    await user.click(screen.getByTestId("terminal-sd-2"));
    expect(screen.getByRole("button", { name: "Idx Norm" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("terminal-sd-2")).toHaveAttribute("aria-pressed", "true");

    const pane1Series = mockSeriesCalls.filter((c) => c.paneIndex === 1);
    expect(pane1Series).toHaveLength(3);
    for (const s of pane1Series) {
      expect(s.primitives).toHaveLength(1);
      expect(s.primitives[0].getOptions?.().points.length).toBeGreaterThan(0);
      expect(s.primitives[0].getOptions?.().multiSeries).toBe(true);
    }

    const normLegend = screen.getByTestId("norm-legend");
    expect(normLegend).toHaveTextContent("±2σ log-band");
    expect(screen.getByTestId("norm-z-50")).toHaveTextContent(/σ\)?$/);
    expect(screen.getByTestId("norm-z-200")).toHaveTextContent(/σ\)?$/);
    expect(screen.getByTestId("norm-z-1000")).toHaveTextContent(/σ\)?$/);

    // Switching to Off updates existing primitives in-place (points=[]) WITHOUT recreating Pane 1 series
    mockSeriesCalls.length = 0;
    await user.click(screen.getByTestId("terminal-sd-off"));
    expect(mockSeriesCalls).toHaveLength(0);
    for (const s of pane1Series) {
      expect(s.primitives[0].getOptions?.().points).toEqual([]);
    }
    expect(screen.queryByTestId("norm-z-50")).not.toBeInTheDocument();

    // Switching to 3σ restores bands in-place
    await user.click(screen.getByTestId("terminal-sd-3"));
    expect(mockSeriesCalls).toHaveLength(0);
    for (const s of pane1Series) {
      expect(s.primitives[0].getOptions?.().points.length).toBeGreaterThan(0);
    }
    expect(screen.getByTestId("norm-legend")).toHaveTextContent("±3σ log-band");

    // Contextual '?' opens Info Guide drawer on Normalized Index tab with US500 Live Snapshot
    await user.click(screen.getByTestId("terminal-sd-info"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByTestId("guide-tab-normalized")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("guide-live-snapshot")).toHaveTextContent("Live Snapshot — US500 (1D)");

    // Header Guide button also opens / updates cleanly and Escape dismisses drawer
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.click(screen.getByTestId("header-guide-button"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.click(screen.getByTestId("guide-tab-playbook"));
    expect(screen.getByTestId("guide-tab-playbook")).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  function makeStrategyBars(): Candle[] {
    const startSec = Math.floor(Date.parse("2025-01-01T00:00:00Z") / 1000);
    const closes: number[] = [];
    for (let i = 0; i < 230; i++) {
      if (i >= 195 && i <= 212) {
        closes.push(i % 2 === 0 ? 104 : 96);
      } else {
        closes.push(100 + 0.2 * Math.sin(i * 0.4));
      }
    }
    closes.push(
      95.0,
      96.5,
      98.5,
      99.2,
      102.0,
      105.0,
      107.0,
      108.0,
      108.5,
      109,
      109,
      109,
      109,
      109,
      109,
      109,
      109,
      109,
      109,
      110,
      110,
      110,
      110,
      110,
      110,
      110,
      110,
      110,
      110,
      99.5,
      99.0,
      99.0,
      99.0,
      99.0
    );
    return closes.map((close, i) => ({
      time: startSec + i * 86400,
      open: close + 0.25,
      high: close * 1.005,
      low: close * 0.995,
      close,
      volume: 1000 + i,
    }));
  }

  it("activates Norm200 +/-1 sigma strategy with auto-snap, primitives, drift detection, and Watchlist status", async () => {
    const user = userEvent.setup();
    const strategyBars = makeStrategyBars();

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/v1/markets") {
          return Promise.resolve(new Response(JSON.stringify(MARKETS_PAYLOAD), { status: 200 }));
        }
        if (url.includes("/candles?interval=1D")) {
          if (url.includes("/US500/") || url.includes("/BTCUSD/")) {
            return Promise.resolve(
              new Response(
                JSON.stringify(makeCandlesPayload("US500", "1D", { candles: strategyBars })),
                { status: 200 }
              )
            );
          }
          return Promise.resolve(new Response("Not found", { status: 404 }));
        }
        return Promise.resolve(
          new Response(
            JSON.stringify(
              makeCandlesPayload("US500", "1W", {
                candles: strategyBars.slice(0, 60),
              })
            ),
            { status: 200 }
          )
        );
      })
    );

    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId("market-chart-canvas")).toBeInTheDocument();
    });

    await user.click(screen.getByTestId("strategy-trigger-button"));
    const popover = screen.getByTestId("strategy-config-popover");
    expect(popover.parentElement).toBe(document.body);

    mockSeriesCalls.length = 0;
    await user.click(screen.getByTestId("strategy-option-norm200_1s"));

    // Auto-snaps to 1D • Idx Norm • 1σ and syncs URL
    expect(screen.getByRole("button", { name: "Idx Norm" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("terminal-sd-1")).toHaveAttribute("aria-pressed", "true");
    expect(window.location.search).toContain("strategy=norm200_1s");

    await waitFor(() => {
      expect(screen.getByTestId("strategy-panel")).toBeInTheDocument();
      expect(screen.getByTestId("norm200-regime-badge")).toBeInTheDocument();
    });

    // Latest primary candle series gets StrategyPricePrimitive and Norm200 series gets RollingBand + StrategyNormPrimitive
    const pane0Main = mockSeriesCalls
      .filter((c) => c.paneIndex === 0 && c.type === "CandlestickSeries")
      .slice(-1)[0];
    expect(pane0Main?.primitives.length).toBe(1);
    const pane1Series = mockSeriesCalls.filter((c) => c.paneIndex === 1).slice(-3);
    expect(pane1Series[1]?.primitives.length).toBe(2);

    // Watchlist shows strategy badge for loaded assets and isolated unavailable notice for failed ones
    await waitFor(() => {
      expect(screen.getByTestId("watchlist-strategy-US500")).toBeInTheDocument();
      expect(screen.getByTestId("watchlist-strategy-US100")).toHaveTextContent("1D N/A");
    });

    // Switching chart interval to 1W enters Drift state without discarding 1D simulation in StrategyPanel
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "1W" }));

    await waitFor(() => {
      expect(screen.getByTestId("strategy-drift-banner")).toHaveTextContent("Signals hidden on 1W");
      expect(screen.getByTestId("strategy-panel-drift-note")).toHaveTextContent(
        "Simulated on 1D (viewing 1W)"
      );
    });

    // Switching back via banner Switch to 1D recovers synced state
    await user.click(screen.getByTestId("strategy-drift-switch-1d"));
    await waitFor(() => {
      expect(screen.queryByTestId("strategy-drift-banner")).not.toBeInTheDocument();
    });

    // Switching strategy back to Off cleanly removes strategy panel & restores "/"
    await user.click(screen.getByTestId("strategy-trigger-button"));
    await user.click(screen.getByTestId("strategy-option-off"));
    expect(screen.queryByTestId("strategy-panel")).not.toBeInTheDocument();
    expect(window.location.pathname + window.location.search).toBe("/");
  });

  it("restores strategy URL deep-link, pans chart from Trade Ledger, opens Strategy Rulebook, and preserves Header nav", async () => {
    const user = userEvent.setup();
    const strategyBars = makeStrategyBars();

    window.history.replaceState(null, "", "/?strategy=norm200_1s&alloc=2500&ledger=open");

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/v1/markets") {
          return Promise.resolve(new Response(JSON.stringify(MARKETS_PAYLOAD), { status: 200 }));
        }
        return Promise.resolve(
          new Response(
            JSON.stringify(makeCandlesPayload("US500", "1D", { candles: strategyBars })),
            { status: 200 }
          )
        );
      })
    );

    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId("strategy-ledger")).toBeInTheDocument();
      expect(screen.getByTestId("ledger-row-T1")).toBeInTheDocument();
    });

    expect(screen.getByTestId("quick-alloc-chip")).toHaveTextContent("$2,500");

    // Clicking a cohort row pans the viewport around entry..exit bars
    mockTimeScale.setVisibleLogicalRange.mockClear();
    await user.click(screen.getByTestId("ledger-row-T1"));
    expect(mockTimeScale.setVisibleLogicalRange).toHaveBeenCalled();

    // Expanding legs shows both entry and single-leg mirror exit steps
    await user.click(screen.getByTestId("ledger-expand-T1"));
    const legsRow = screen.getByTestId("ledger-legs-T1");
    expect(legsRow).toHaveTextContent("ENTRY (100%)");
    expect(legsRow).toHaveTextContent("TP EXIT (100%)");

    // Clicking a signal bar pins CohortCrosshairCard, and clicking empty chart space clears it
    const chartInstance = mockCreateChart.mock.results.slice(-1)[0]?.value as
      | { subscribeClick?: { mock?: { calls?: Array<[(param: { time?: string }) => void]> } } }
      | undefined;
    const clickHandler = chartInstance?.subscribeClick?.mock?.calls?.[0]?.[0];
    expect(clickHandler).toBeTypeOf("function");
    const entryIso = screen.getByTestId("ledger-row-T1").textContent?.match(/\d{4}-\d{2}-\d{2}/)?.[0];
    expect(entryIso).toBeTruthy();

    act(() => {
      clickHandler?.({ time: entryIso });
    });
    expect(screen.getByTestId("cohort-crosshair-card")).toHaveTextContent("T1");

    act(() => {
      clickHandler?.({ time: undefined });
    });
    expect(screen.queryByTestId("cohort-crosshair-card")).not.toBeInTheDocument();

    // Header Terminal anchor preserves active strategy URL href
    expect(screen.getByRole("link", { name: "Terminal" })).toHaveAttribute(
      "href",
      "/?strategy=norm200_1s&alloc=2500&ledger=open"
    );

    // Popover Rulebook CTA closes popover and opens InfoGuideDrawer directly onto Strategy Rulebook tab
    await user.click(screen.getByTestId("strategy-trigger-button"));
    await user.click(screen.getByTestId("strategy-open-rulebook"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByTestId("guide-tab-strategy")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("guide-strategy-rulebook")).toBeInTheDocument();
  });

  it("supports MA Speed sub-pane (200 default on toggle, independent 50/200/1000, Log scale isolation, in-place K override, and guide)", async () => {
    const user = userEvent.setup();
    const bars1050 = makeDenseCandles(6084.5, 1050);

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/v1/markets") {
          return Promise.resolve(new Response(JSON.stringify(MARKETS_PAYLOAD), { status: 200 }));
        }
        const tf = (new URL(url, "http://localhost").searchParams.get("interval") || "1D") as Interval;
        return Promise.resolve(
          new Response(
            JSON.stringify(
              makeCandlesPayload("US500", tf, {
                candles: tf === "3Y" ? makeDenseCandles(6084.5, 34) : bars1050,
              })
            ),
            { status: 200 }
          )
        );
      })
    );

    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId("market-chart-canvas")).toBeInTheDocument();
    });

    // MA Speed is off by default and does not pollute URL
    expect(screen.getByTestId("ma-speed-toggle")).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByTestId("ma-speed-legend")).not.toBeInTheDocument();
    expect(mockPanes()).toHaveLength(1);

    // Toggling MA Speed on enables only 200 initially and creates Pane 1 (when Idx Norm is off) with dashed Avg + solid Current + dashed 0 baseline
    mockSeriesCalls.length = 0;
    mockCreatePriceLine.mockClear();
    mockSubPanePriceScale.applyOptions.mockClear();

    await user.click(screen.getByTestId("ma-speed-toggle"));
    expect(screen.getByTestId("ma-speed-toggle")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("ma-speed-period-50")).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByTestId("ma-speed-period-200")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("ma-speed-period-1000")).toHaveAttribute("aria-pressed", "false");
    expect(window.location.pathname + window.location.search).toBe("/");

    const speedLegend = screen.getByTestId("ma-speed-legend");
    expect(speedLegend).toHaveTextContent("Speed200:");
    expect(speedLegend).toHaveTextContent("Avg200:");
    expect(speedLegend).not.toHaveTextContent("Speed50:");

    const pane1SpeedSeries = mockSeriesCalls.filter((c) => c.paneIndex === 1);
    expect(pane1SpeedSeries).toHaveLength(2);
    expect(pane1SpeedSeries[0].options).toEqual(
      expect.objectContaining({ lineStyle: 2, lineWidth: 1, lastValueVisible: false })
    );
    expect(pane1SpeedSeries[1].options).toEqual(
      expect.objectContaining({ lineWidth: 2, lastValueVisible: true })
    );
    expect(mockCreatePriceLine).toHaveBeenCalledWith(
      expect.objectContaining({
        price: 0,
        lineStyle: 2,
        title: "0",
      })
    );
    expect(mockGetPaneScaleMode(1)).toBe(0);

    // Custom K override updates dashed average series in-place WITHOUT rebuilding series or resetting zoom, and invalid K shows error
    mockSeriesCalls.length = 0;
    const avgInput = screen.getByTestId("ma-speed-avg-input");
    await user.type(avgInput, "20");
    expect(mockSeriesCalls).toHaveLength(0);
    expect(pane1SpeedSeries[0].data.length).toBeGreaterThan(0);
    expect(screen.getByTestId("ma-speed-legend")).toHaveTextContent("Avg(20):");

    await user.clear(avgInput);
    await user.type(avgInput, "9999");
    expect(avgInput).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByTestId("ma-speed-avg-error")).toBeInTheDocument();

    // Clicking preset 50 clears validation error and updates average in-place
    await user.click(screen.getByTestId("ma-speed-avg-preset-50"));
    expect(avgInput).toHaveAttribute("aria-invalid", "false");
    expect(screen.queryByTestId("ma-speed-avg-error")).not.toBeInTheDocument();
    expect(screen.getByTestId("ma-speed-legend")).toHaveTextContent("Avg(50):");
    expect(mockSeriesCalls).toHaveLength(0);

    // Clicking Avg: MA resets back to Match MA
    await user.click(screen.getByTestId("ma-speed-avg-match"));
    expect(screen.getByTestId("ma-speed-legend")).toHaveTextContent("Avg200:");
    expect(screen.getByTestId("ma-speed-legend")).toHaveTextContent("Avg: Match MA");
    expect(mockSeriesCalls).toHaveLength(0);

    // Enabling Idx Norm puts Idx Norm on Pane 1 and shifts MA Speed below it onto Pane 2 (both locked to Linear even when Pane 0 is Log)
    mockSeriesCalls.length = 0;
    await user.click(screen.getByRole("button", { name: "Idx Norm" }));
    expect(mockPanes()).toHaveLength(3);
    expect(mockSeriesCalls.filter((c) => c.paneIndex === 1)).toHaveLength(3);
    expect(mockSeriesCalls.filter((c) => c.paneIndex === 2)).toHaveLength(2);

    // Independent multi-select 50 + 200 + 1000 works without colliding with Row 2 "50" / "200" / "1000" queries
    await user.click(screen.getByRole("button", { name: "50" }));
    expect(screen.getByRole("button", { name: "50" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByTestId("ma-speed-period-50")).toHaveAttribute("aria-pressed", "false");
    await user.click(screen.getByRole("button", { name: "MA Speed 50" }));
    expect(screen.getByTestId("ma-speed-period-50")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "50" })).toHaveAttribute("aria-pressed", "false");

    await user.click(screen.getByRole("button", { name: "Log" }));
    expect(mockGetPaneScaleMode(0)).toBe(1);
    expect(mockGetPaneScaleMode(1)).toBe(0);
    expect(mockGetPaneScaleMode(2)).toBe(0);

    await user.click(screen.getByRole("button", { name: "Toggle dark or light theme" }));
    expect(mockGetPaneScaleMode(0)).toBe(1);
    expect(mockGetPaneScaleMode(1)).toBe(0);
    expect(mockGetPaneScaleMode(2)).toBe(0);

    // Contextual '?' opens InfoGuideDrawer directly on MA Speed tab
    await user.click(screen.getByTestId("ma-speed-info"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByTestId("guide-tab-maSpeed")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("guide-live-ma-speed")).toBeInTheDocument();
    await user.keyboard("{Escape}");

    // Short-history 3Y shows non-blocking insufficient-bars notice for MA Speed and switches cleanly to 1D
    await user.click(screen.getByRole("button", { name: "50" }));
    await user.click(screen.getByRole("button", { name: "Idx Norm" }));
    await user.click(screen.getByRole("button", { name: "3Y" }));
    await waitFor(() => {
      expect(screen.getByTestId("ma-speed-insufficient-notice")).toHaveTextContent(
        "MA Speed unavailable on 3Y — 34 bars loaded (needs ≥51 bars)."
      );
    });
    await user.click(screen.getByRole("button", { name: "Switch to 1D" }));
    await waitFor(() => {
      expect(screen.queryByTestId("ma-speed-insufficient-notice")).not.toBeInTheDocument();
    });
  });

  it("keeps Norm200 Regime pill shifted to Pane 1 and preserves strategy primitives when MA Speed is toggled on", async () => {
    const user = userEvent.setup();
    const strategyBars = makeStrategyBars();

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/v1/markets") {
          return Promise.resolve(new Response(JSON.stringify(MARKETS_PAYLOAD), { status: 200 }));
        }
        return Promise.resolve(
          new Response(
            JSON.stringify(makeCandlesPayload("US500", "1D", { candles: strategyBars })),
            { status: 200 }
          )
        );
      })
    );

    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId("market-chart-canvas")).toBeInTheDocument();
    });

    await user.click(screen.getByTestId("strategy-trigger-button"));
    await user.click(screen.getByTestId("strategy-option-norm200_1s"));
    await waitFor(() => {
      expect(screen.getByTestId("norm200-regime-badge")).toHaveAttribute(
        "data-three-panes",
        "false"
      );
    });

    mockSeriesCalls.length = 0;
    await user.click(screen.getByTestId("ma-speed-toggle"));

    expect(mockPanes()).toHaveLength(3);
    const badge = screen.getByTestId("norm200-regime-badge");
    expect(badge).toHaveAttribute("data-three-panes", "true");
    expect(badge).not.toHaveClass("bottom-8");

    const pane0Main = mockSeriesCalls
      .filter((c) => c.paneIndex === 0 && c.type === "CandlestickSeries")
      .slice(-1)[0];
    expect(pane0Main?.primitives.length).toBe(1);
    const pane1Series = mockSeriesCalls.filter((c) => c.paneIndex === 1).slice(-3);
    expect(pane1Series[1]?.primitives.length).toBe(2);
  });

  it("navigates to Portfolio workspace (?view=portfolio), provisions workspace key lazily on add, and supports Alt+P shortcut", async () => {
    const user = userEvent.setup();
    window.localStorage.clear();
    const strategyBars = makeStrategyBars();

    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/v1/markets") {
        return Promise.resolve(new Response(JSON.stringify(MARKETS_PAYLOAD), { status: 200 }));
      }
      if (url === "/api/v1/portfolio" && init?.method === "PUT") {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              version: "1",
              portfolio: JSON.parse(String(init.body)),
            }),
            { status: 200, headers: { ETag: '"1"' } }
          )
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify(makeCandlesPayload("US500", "1D", { candles: strategyBars })),
          { status: 200 }
        )
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId("watchlist-item-US500")).toBeInTheDocument();
    });

    // Authenticated mount loads account-owned portfolio without creating a local pairing key
    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(([u]) => String(u).includes("/api/v1/portfolio"))
      ).toBe(true);
    });
    expect(window.localStorage.getItem("fractanomics.portfolio.key")).toBeNull();

    // Click Portfolio summary card -> ?view=portfolio
    await user.click(screen.getByTestId("portfolio-summary-card"));
    expect(window.location.search).toBe("?view=portfolio");
    expect(screen.getByTestId("portfolio-empty-state")).toBeInTheDocument();

    // Open Add US500 dialog via Watchlist [⋯] menu -> Portfolio position…
    await user.click(screen.getByTestId("row-menu-US500"));
    await user.click(screen.getByTestId("star-popover-portfolio-btn"));
    const dialog = screen.getByTestId("portfolio-membership-dialog");
    expect(dialog).toBeInTheDocument();
    await user.click(
      within(dialog).getByRole("button", { name: /Add US500 to Portfolio/i })
    );

    await waitFor(() => {
      expect(screen.getByTestId("watchlist-portfolio-US500")).toBeInTheDocument();
    });
    expect(screen.getByTestId("portfolio-performance-chart")).toBeInTheDocument();
    expect(window.localStorage.getItem("fractanomics.portfolio.key")).toBeNull();

    // Alt+P switches cleanly back to Asset Chart view
    await user.keyboard("{Alt>}p{/Alt}");
    expect(window.location.search).toBe("");
    expect(screen.queryByTestId("portfolio-workspace-view")).not.toBeInTheDocument();
  });

  it("preserves Core 5 pinned watchlist when remote portfolio loads legacy empty pinned_symbols and custom_instruments", async () => {
    window.localStorage.clear();
    window.localStorage.setItem(
      "fractanomics.portfolio.key",
      "LegacyWorkspaceKey0123456789ABCDEFGH"
    );

    const catalogPayload = {
      count: 6,
      groups: ["indices", "commodities", "etfs", "crypto", "crypto_etfs"],
      instruments: [
        ...MARKETS_PAYLOAD.instruments.map((inst, idx) => ({
          symbol: inst.symbol,
          name: inst.name,
          category: inst.category,
          group: idx < 2 ? "indices" : idx < 4 ? "commodities" : "crypto",
          asset_class:
            idx < 2
              ? "equity_index"
              : idx < 4
                ? "continuous_futures"
                : "crypto_spot",
          currency: "USD",
          decimals: inst.decimals,
          provider: inst.provider,
          upstream_symbol: inst.upstream_symbol,
          curated: true,
        })),
        {
          symbol: "IBEX35",
          name: "IBEX 35 Spain",
          category: "Europe Equities",
          group: "indices",
          asset_class: "equity_index",
          currency: "EUR",
          decimals: 2,
          provider: "yahoo",
          upstream_symbol: "^IBEX",
          curated: true,
        },
      ],
    };

    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/v1/markets/catalog") {
        return Promise.resolve(
          new Response(JSON.stringify(catalogPayload), { status: 200 })
        );
      }
      if (url.startsWith("/api/v1/markets")) {
        return Promise.resolve(
          new Response(JSON.stringify(MARKETS_PAYLOAD), { status: 200 })
        );
      }
      if (url.startsWith("/api/v1/portfolio")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              version: "5",
              portfolio: {
                schema_version: 1,
                updated_at: "2026-12-16T00:00:00Z",
                intervals: [],
                pinned_symbols: [],
                custom_instruments: [],
              },
            }),
            { status: 200, headers: { ETag: '"5"' } }
          )
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify(makeCandlesPayload("US500", "1D")), {
          status: 200,
        })
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<App />);

    await waitFor(() => {
      const selector = screen.getByTestId("watchlist-selector");
      expect(selector).toHaveTextContent("Pinned");
      expect(selector).toHaveTextContent("(5)");
    });
    expect(screen.getByTestId("watchlist-item-US500")).toBeInTheDocument();
    expect(screen.getByTestId("watchlist-item-BTCUSD")).toBeInTheDocument();
  });

  it("restores valid fractanomics.sidebar.state from localStorage and persists tab switches", async () => {
    const user = userEvent.setup();
    window.localStorage.clear();
    window.localStorage.setItem(
      "fractanomics.sidebar.state",
      JSON.stringify({ tab: "indices", stockIndex: "IBEX35" })
    );

    const catalogPayload = {
      count: 6,
      groups: ["indices", "commodities", "etfs", "crypto", "crypto_etfs"],
      instruments: [
        ...MARKETS_PAYLOAD.instruments.map((inst, idx) => ({
          symbol: inst.symbol,
          name: inst.name,
          category: inst.category,
          group: idx < 2 ? "indices" : idx < 4 ? "commodities" : "crypto",
          asset_class:
            idx < 2
              ? "equity_index"
              : idx < 4
                ? "continuous_futures"
                : "crypto_spot",
          currency: "USD",
          decimals: inst.decimals,
          provider: inst.provider,
          upstream_symbol: inst.upstream_symbol,
          curated: true,
        })),
        {
          symbol: "IBEX35",
          name: "IBEX 35 Spain",
          category: "Europe Equities",
          group: "indices",
          asset_class: "equity_index",
          currency: "EUR",
          decimals: 2,
          provider: "yahoo",
          upstream_symbol: "^IBEX",
          curated: true,
        },
      ],
    };

    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/v1/markets/catalog") {
        return Promise.resolve(
          new Response(JSON.stringify(catalogPayload), { status: 200 })
        );
      }
      if (url.startsWith("/api/v1/markets")) {
        return Promise.resolve(
          new Response(JSON.stringify(MARKETS_PAYLOAD), { status: 200 })
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify(makeCandlesPayload("US500", "1D")), {
          status: 200,
        })
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId("quick-chip-tab:indices")).toHaveAttribute(
        "aria-selected",
        "true"
      );
    });
    await user.click(screen.getByTestId("quick-chip-tab:commodities"));
    expect(
      JSON.parse(window.localStorage.getItem("fractanomics.sidebar.state") ?? "{}")
    ).toEqual({ tab: "commodities", stockIndex: "IBEX35" });
    window.localStorage.clear();
  });

  it("reconciles stale stockIndex from localStorage to US500 and disables / shortcut when PortfolioMembershipDialog is open", async () => {
    const user = userEvent.setup();
    window.localStorage.clear();
    window.localStorage.setItem(
      "fractanomics.sidebar.state",
      JSON.stringify({ tab: "stocks", stockIndex: "DELETED_IDX" })
    );

    const catalogPayload = {
      count: 3,
      groups: ["indices", "stocks"],
      instruments: [
        {
          symbol: "US500",
          name: "S&P 500",
          category: "Equity Index",
          group: "indices",
          asset_class: "equity_index",
          currency: "USD",
          decimals: 2,
          provider: "yahoo",
          upstream_symbol: "^GSPC",
          curated: true,
        },
        {
          symbol: "AAPL",
          name: "Apple Inc.",
          category: "United States Equity",
          group: "stocks",
          asset_class: "equity",
          currency: "USD",
          decimals: 2,
          provider: "yahoo",
          upstream_symbol: "AAPL",
          indices: ["US500"],
          curated: true,
        },
      ],
    };

    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/v1/markets/catalog") {
        return Promise.resolve(
          new Response(JSON.stringify(catalogPayload), { status: 200 })
        );
      }
      if (url.includes("/candles")) {
        return Promise.resolve(
          new Response(
            JSON.stringify(
              makeCandlesPayload("US500", "1D", { candles: makeStrategyBars() })
            ),
            { status: 200 }
          )
        );
      }
      if (url.startsWith("/api/v1/markets")) {
        return Promise.resolve(
          new Response(JSON.stringify(MARKETS_PAYLOAD), { status: 200 })
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify(
            makeCandlesPayload("US500", "1D", { candles: makeStrategyBars() })
          ),
          { status: 200 }
        )
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId("market-dir-trigger")).toHaveTextContent("US500 · S&P 500");
    });

    // Open PortfolioMembershipDialog via [⋯] menu -> "/" must not steal focus to sidebar search
    await user.click(screen.getByTestId("row-menu-AAPL"));
    await user.click(screen.getByTestId("star-popover-portfolio-btn"));
    expect(screen.getByTestId("portfolio-membership-dialog")).toBeInTheDocument();
    const searchInput = screen.getByTestId("watchlist-search-input");
    (document.activeElement as HTMLElement | null)?.blur?.();
    await user.keyboard("/");
    expect(searchInput).not.toHaveFocus();
    window.localStorage.clear();
  });

  it("opens Market Strategy Stats from Markets sidebar, live-syncs on market chip click, preserves Watchlist Stats on bare tab switch, and restores URL scope", async () => {
    const user = userEvent.setup();
    window.localStorage.clear();
    window.history.replaceState(null, "", "/");

    const catalogPayload = {
      count: 3,
      groups: ["indices", "crypto", "stocks"],
      instruments: [
        {
          symbol: "US500",
          name: "S&P 500",
          category: "Equity Index",
          group: "indices",
          asset_class: "equity_index",
          currency: "USD",
          decimals: 2,
          provider: "yahoo",
          upstream_symbol: "^GSPC",
          curated: true,
        },
        {
          symbol: "BTCUSD",
          name: "Bitcoin",
          category: "Crypto",
          group: "crypto",
          asset_class: "crypto_spot",
          currency: "USD",
          decimals: 2,
          provider: "binance",
          upstream_symbol: "BTCUSDT",
          curated: true,
        },
        {
          symbol: "AAPL",
          name: "Apple Inc.",
          category: "United States Equity",
          group: "stocks",
          asset_class: "equity",
          currency: "USD",
          decimals: 2,
          provider: "yahoo",
          upstream_symbol: "AAPL",
          indices: ["US500"],
          curated: true,
        },
      ],
    };

    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/v1/markets/catalog") {
        return Promise.resolve(
          new Response(JSON.stringify(catalogPayload), { status: 200 })
        );
      }
      if (url.includes("/candles")) {
        const match = url.match(/\/markets\/([^/]+)\/candles/);
        const sym = match ? decodeURIComponent(match[1]) : "US500";
        return Promise.resolve(
          new Response(
            JSON.stringify(
              makeCandlesPayload(sym, "1D", { candles: makeStrategyBars() })
            ),
            { status: 200 }
          )
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify(MARKETS_PAYLOAD), { status: 200 })
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const { unmount } = render(<App />);

    // Wait for catalog & click Markets tab -> Market Stats button appears
    await user.click(screen.getByTestId("sidebar-scope-markets"));
    await waitFor(() => {
      expect(screen.getByTestId("market-stats-btn")).toBeInTheDocument();
    });

    // Click Market Stats on Indices -> opens Market Strategy Stats with scope=tab:indices
    await user.click(screen.getByTestId("market-stats-btn"));
    expect(
      screen.getByRole("heading", { name: "Market Strategy Stats" })
    ).toBeInTheDocument();
    expect(window.location.search).toContain("view=watchlist-stats");
    expect(window.location.search).toContain("scope=tab%3Aindices");

    // Clicking US500 quick chip live-updates Market Stats to index:US500
    await user.click(screen.getByTestId("quick-chip-index:US500"));
    await waitFor(() => {
      expect(window.location.search).toContain("scope=index%3AUS500");
      expect(screen.getByTestId("watchlist-stats-row-AAPL")).toBeInTheDocument();
    });

    // Reloading at ?view=watchlist-stats&scope=index:US500 restores Market Stats
    unmount();
    render(<App />);
    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Market Strategy Stats" })
      ).toBeInTheDocument();
      expect(screen.getByTestId("watchlist-stats-row-AAPL")).toBeInTheDocument();
    });

    // Switching to Watchlist Stats, then clicking bare Markets tab keeps Watchlist Stats open
    await user.click(screen.getByTestId("watchlist-tab-pinned"));
    await user.click(screen.getByTestId("watchlist-stats-btn"));
    expect(
      screen.getByRole("heading", { name: "Watchlist Strategy Stats" })
    ).toBeInTheDocument();
    await user.click(screen.getByTestId("sidebar-scope-markets"));
    expect(
      screen.getByRole("heading", { name: "Watchlist Strategy Stats" })
    ).toBeInTheDocument();

    window.history.replaceState(null, "", "/");
    window.localStorage.clear();
  });

  it("syncs Stats index dropdown back to sidebar and live-updates Stats when clicking a Live Rule preset", async () => {
    const user = userEvent.setup();
    window.localStorage.clear();
    window.history.replaceState(null, "", "/?view=watchlist-stats&scope=tab%3Aindices");

    const catalogPayload = {
      generated_at: "2026-01-01T00:00:00Z",
      instruments: [
        {
          symbol: "US500",
          name: "S&P 500",
          category: "Equity Index",
          group: "indices",
          asset_class: "equity_index",
          currency: "USD",
          decimals: 2,
          provider: "yahoo",
          upstream_symbol: "^GSPC",
          curated: true,
        },
        {
          symbol: "AAPL",
          name: "Apple Inc.",
          category: "US Equity",
          group: "stocks",
          asset_class: "equity",
          currency: "USD",
          decimals: 2,
          provider: "yahoo",
          upstream_symbol: "AAPL",
          indices: ["US100"],
          market_cap: 3000,
          curated: true,
        },
        {
          symbol: "MSFT",
          name: "Microsoft Corp.",
          category: "US Equity",
          group: "stocks",
          asset_class: "equity",
          currency: "USD",
          decimals: 2,
          provider: "yahoo",
          upstream_symbol: "MSFT",
          indices: ["US100"],
          market_cap: 2500,
          curated: true,
        },
        {
          symbol: "NVDA",
          name: "NVIDIA Corp.",
          category: "US Equity",
          group: "stocks",
          asset_class: "equity",
          currency: "USD",
          decimals: 2,
          provider: "yahoo",
          upstream_symbol: "NVDA",
          indices: ["US100"],
          market_cap: 2000,
          curated: true,
        },
        {
          symbol: "COST",
          name: "Costco Wholesale",
          category: "US Equity",
          group: "stocks",
          asset_class: "equity",
          currency: "USD",
          decimals: 2,
          provider: "yahoo",
          upstream_symbol: "COST",
          indices: ["US100"],
          market_cap: 400,
          curated: true,
        },
      ],
    };

    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/v1/markets/catalog") {
        return Promise.resolve(new Response(JSON.stringify(catalogPayload), { status: 200 }));
      }
      if (url.includes("/api/v1/strategies/buy-hold-horizons/stream")) {
        return Promise.resolve(
          new Response(JSON.stringify({ type: "done", ready_count: 0, total_count: 7 }) + "\n", {
            status: 200,
            headers: { "Content-Type": "application/x-ndjson" },
          })
        );
      }
      if (url.includes("/candles")) {
        const match = url.match(/\/markets\/([^/]+)\/candles/);
        const sym = match ? decodeURIComponent(match[1]) : "US500";
        return Promise.resolve(
          new Response(
            JSON.stringify(makeCandlesPayload(sym, "1D", { candles: makeStrategyBars() })),
            { status: 200 }
          )
        );
      }
      return Promise.resolve(new Response(JSON.stringify(MARKETS_PAYLOAD), { status: 200 }));
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<App />);

    // Select index:US100 from Stats header dropdown -> sidebar syncs and shows Live Rule bar
    await waitFor(() => {
      expect(screen.getByTestId("watchlist-stats-scope-select")).toBeInTheDocument();
      expect(
        screen.getByTestId("watchlist-stats-scope-select").querySelector('option[value="index:US100"]')
      ).not.toBeNull();
    });
    await user.selectOptions(screen.getByTestId("watchlist-stats-scope-select"), "index:US100");

    await waitFor(() => {
      expect(screen.getByRole("group", { name: "Live index watchlist presets" })).toBeInTheDocument();
      expect(screen.getByTestId("watchlist-stats-row-COST")).toBeInTheDocument();
    });

    // Click preset "3" in sidebar -> Market Strategy Stats narrows live to top 3 (excludes COST)
    const presetGroup = screen.getByRole("group", { name: "Live index watchlist presets" });
    await user.click(within(presetGroup).getByRole("button", { name: "3" }));

    await waitFor(() => {
      expect(screen.getByTestId("watchlist-stats-live-rule-pill")).toHaveTextContent(
        "Top 3 (3/4)"
      );
      expect(screen.getByTestId("watchlist-stats-row-AAPL")).toBeInTheDocument();
      expect(screen.getByTestId("watchlist-stats-row-MSFT")).toBeInTheDocument();
      expect(screen.getByTestId("watchlist-stats-row-NVDA")).toBeInTheDocument();
      expect(screen.queryByTestId("watchlist-stats-row-COST")).not.toBeInTheDocument();
    });

    window.history.replaceState(null, "", "/");
    window.localStorage.clear();
  });
});
