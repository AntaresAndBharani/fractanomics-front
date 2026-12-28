import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";

vi.mock("../hooks/useAuth", () => ({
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
import type { Candle, CandlesResponse, Interval, MarketsResponse } from "../types/market";

interface MockSeriesRecord {
  type: unknown;
  options: Record<string, unknown> | undefined;
  data: unknown[];
  priceLines: unknown[];
  primitives: Array<{
    getOptions?: () => {
      points: unknown[];
      color: string;
      multiSeries: boolean;
    };
  }>;
}

interface MockChartRecord {
  container: HTMLElement;
  periodTestId: string;
  seriesList: MockSeriesRecord[];
  rightPriceScaleApplyOptions: ReturnType<typeof vi.fn>;
  applyOptions: ReturnType<typeof vi.fn>;
  setVisibleRange: ReturnType<typeof vi.fn>;
  getVisibleRange: ReturnType<typeof vi.fn>;
  fitContent: ReturnType<typeof vi.fn>;
  timeScaleApplyOptions: ReturnType<typeof vi.fn>;
  setCrosshairPosition: ReturnType<typeof vi.fn>;
  clearCrosshairPosition: ReturnType<typeof vi.fn>;
  emitTimeRangeChange: (range: { from: string; to: string } | null) => void;
  emitCrosshairMove: (param: { time?: string }) => void;
}

const { mockCreateChart, mockChartRecords, resetMockCharts } = vi.hoisted(() => {
  const records: MockChartRecord[] = [];

  const createChartMock = vi.fn((container: HTMLElement) => {
    const seriesList: MockSeriesRecord[] = [];
    const timeRangeHandlers = new Set<(r: { from: string; to: string } | null) => void>();
    const crosshairHandlers = new Set<(p: { time?: string }) => void>();
    const paneSeries = new Set<object>();
    let currentVisibleRange: { from: string; to: string } | null = null;

    const rightPriceScaleApplyOptions = vi.fn();
    const applyOptions = vi.fn();
    const timeScaleApplyOptions = vi.fn();
    const fitContent = vi.fn(() => {
      currentVisibleRange = { from: "2020-01-01", to: "2026-12-10" };
    });
    const setVisibleRange = vi.fn((range: { from: string; to: string }) => {
      currentVisibleRange = range;
    });
    const getVisibleRange = vi.fn(() => currentVisibleRange);
    const setCrosshairPosition = vi.fn();
    const clearCrosshairPosition = vi.fn();

    const record: MockChartRecord = {
      container,
      periodTestId: container.getAttribute("data-testid") ?? "",
      seriesList,
      rightPriceScaleApplyOptions,
      applyOptions,
      setVisibleRange,
      getVisibleRange,
      fitContent,
      timeScaleApplyOptions,
      setCrosshairPosition,
      clearCrosshairPosition,
      emitTimeRangeChange: (range) => {
        currentVisibleRange = range;
        for (const cb of timeRangeHandlers) {
          cb(range);
        }
      },
      emitCrosshairMove: (param) => {
        for (const cb of crosshairHandlers) {
          cb(param);
        }
      },
    };
    records.push(record);

    const timeScaleApi = {
      fitContent,
      setVisibleRange,
      getVisibleRange,
      setVisibleLogicalRange: vi.fn(),
      getVisibleLogicalRange: vi.fn(() => ({ from: 0, to: 100 })),
      applyOptions: timeScaleApplyOptions,
      subscribeVisibleTimeRangeChange: vi.fn(
        (cb: (r: { from: string; to: string } | null) => void) => {
          timeRangeHandlers.add(cb);
        }
      ),
      unsubscribeVisibleTimeRangeChange: vi.fn(
        (cb: (r: { from: string; to: string } | null) => void) => {
          timeRangeHandlers.delete(cb);
        }
      ),
    };

    const rightPriceScale = {
      applyOptions: rightPriceScaleApplyOptions,
    };

    const chartApi = {
      addSeries: vi.fn((type: unknown, options?: Record<string, unknown>) => {
        const entry: MockSeriesRecord = {
          type,
          options,
          data: [],
          priceLines: [],
          primitives: [],
        };
        seriesList.push(entry);
        const seriesObj = {
          setData: vi.fn((data: unknown[]) => {
            entry.data = data;
          }),
          priceScale: vi.fn(() => ({ applyOptions: vi.fn() })),
          createPriceLine: vi.fn((lineOpts: unknown) => {
            entry.priceLines.push(lineOpts);
            return lineOpts;
          }),
          removePriceLine: vi.fn(),
          attachPrimitive: vi.fn((primitive: MockSeriesRecord["primitives"][number]) => {
            entry.primitives.push(primitive);
          }),
          detachPrimitive: vi.fn((primitive: MockSeriesRecord["primitives"][number]) => {
            const idx = entry.primitives.indexOf(primitive);
            if (idx >= 0) {
              entry.primitives.splice(idx, 1);
            }
          }),
        };
        paneSeries.add(seriesObj);
        return seriesObj;
      }),
      removeSeries: vi.fn((instance: object) => {
        paneSeries.delete(instance);
      }),
      applyOptions,
      subscribeCrosshairMove: vi.fn((cb: (p: { time?: string }) => void) => {
        crosshairHandlers.add(cb);
      }),
      unsubscribeCrosshairMove: vi.fn((cb: (p: { time?: string }) => void) => {
        crosshairHandlers.delete(cb);
      }),
      setCrosshairPosition,
      clearCrosshairPosition,
      timeScale: vi.fn(() => timeScaleApi),
      priceScale: vi.fn(() => rightPriceScale),
      panes: vi.fn(() => [
        {
          setStretchFactor: vi.fn(),
          setPreserveEmptyPane: vi.fn(),
        },
      ]),
      removePane: vi.fn(),
      remove: vi.fn(() => {
        timeRangeHandlers.clear();
        crosshairHandlers.clear();
      }),
    };

    return chartApi;
  });

  return {
    mockCreateChart: createChartMock,
    mockChartRecords: records,
    resetMockCharts: () => {
      records.length = 0;
    },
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

function makeSeriesCandles(count: number, scaleOffset: number, stepSeconds = 86400): Candle[] {
  const endEpoch = 1796860800; // 2026-12-10T00:00:00Z
  const start = endEpoch - (count - 1) * stepSeconds;
  return Array.from({ length: count }, (_, idx) => {
    const val = 100 + idx * 0.25 + Math.sin(idx / (12 + scaleOffset)) * (4 + scaleOffset);
    return {
      time: start + idx * stepSeconds,
      open: val - 1,
      high: val + 2,
      low: val - 2,
      close: val + 1,
      volume: 1000 + idx,
    };
  });
}

function makeCandlesPayload(
  symbol: string,
  interval: Interval,
  candles: Candle[],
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
    candles,
    ...overrides,
  };
}

function getChartRecord(period: 50 | 200 | 1000): MockChartRecord {
  const found = mockChartRecords.find(
    (r) => r.periodTestId === `comparator-canvas-${period}`
  );
  if (!found) {
    throw new Error(`Chart record not found for period ${period}`);
  }
  return found;
}

describe("Asset Comparator View", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockCharts();
    window.history.replaceState(null, "", "/");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("lazily fetches all assets on tab switch, caches Base swaps, supports chip toggles/Clear/All, and updates URL", async () => {
    const user = userEvent.setup();
    const bars1D = {
      US500: makeSeriesCandles(1150, 1),
      US100: makeSeriesCandles(1150, 2),
      XAUUSD: makeSeriesCandles(1150, 3),
      XAGUSD: makeSeriesCandles(1150, 4),
      BTCUSD: makeSeriesCandles(1100, 5),
    };

    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/v1/markets") {
        return Promise.resolve(new Response(JSON.stringify(MARKETS_PAYLOAD), { status: 200 }));
      }
      const match = url.match(/\/markets\/([^/]+)\/candles\?interval=([^&]+)/);
      if (match) {
        const sym = decodeURIComponent(match[1]) as keyof typeof bars1D;
        const tf = decodeURIComponent(match[2]) as Interval;
        return Promise.resolve(
          new Response(JSON.stringify(makeCandlesPayload(sym, tf, bars1D[sym])), {
            status: 200,
          })
        );
      }
      return Promise.resolve(new Response("Not found", { status: 404 }));
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<App />);

    // Terminal loads US500 only (no eager comparator fetches on '/')
    await waitFor(() => {
      expect(screen.getByTestId("market-chart-canvas")).toBeInTheDocument();
    });
    expect(fetchMock.mock.calls.filter(([u]) => String(u).includes("/candles"))).toHaveLength(1);

    // Navigate to Comparator tab via Header nav
    await user.click(screen.getByRole("link", { name: "Comparator" }));
    expect(window.location.pathname).toBe("/comparator");

    await waitFor(() => {
      expect(screen.getByTestId("comparator-card-50")).toBeInTheDocument();
      expect(screen.getByTestId("comparator-card-200")).toBeInTheDocument();
      expect(screen.getByTestId("comparator-card-1000")).toBeInTheDocument();
    });

    // Wait for all 3 charts to populate legends
    await waitFor(() => {
      expect(screen.getByTestId("comparator-legend-1000")).toHaveTextContent("BTCUSD");
    });

    // All 5 symbols fetched once for Comparator
    const candleUrls = fetchMock.mock.calls
      .map(([u]) => String(u))
      .filter((u) => u.includes("/candles"));
    for (const sym of ["US100", "XAUUSD", "XAGUSD", "BTCUSD"]) {
      expect(candleUrls.some((u) => u.includes(`/markets/${sym}/candles?interval=1D`))).toBe(true);
    }

    // Verify all 3 charts created with dashed 1.000 baseline + 5 series (1 whitespace anchor + 4 assets)
    for (const p of [50, 200, 1000] as const) {
      const rec = getChartRecord(p);
      expect(rec.seriesList.length).toBeGreaterThanOrEqual(5);
      const lastFive = rec.seriesList.slice(-5);
      expect(lastFive[1].priceLines).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ price: 1, title: "1.000", lineStyle: 2 }),
        ])
      );
      expect(screen.getByTestId(`comparator-legend-${p}`)).toHaveTextContent("US500 1.000");
    }

    // Swap Base US500 -> BTCUSD: moves US500 into compared chips with ZERO extra network fetches!
    const callsBeforeSwap = fetchMock.mock.calls.length;
    await user.selectOptions(screen.getByLabelText("Base asset"), "BTCUSD");

    await waitFor(() => {
      expect(screen.getByTestId("comparator-chip-US500")).toHaveAttribute("aria-pressed", "true");
    });
    expect(screen.queryByTestId("comparator-chip-BTCUSD")).not.toBeInTheDocument();
    expect(window.location.search).toContain("base=BTCUSD");
    expect(fetchMock.mock.calls.length).toBe(callsBeforeSwap);
    expect(screen.getByTestId("comparator-legend-50")).toHaveTextContent("BTCUSD 1.000");

    // Toggle US100 off -> URL records subset; Clear -> assets=none + empty CTA -> Select All restores
    await user.click(screen.getByTestId("comparator-chip-US100"));
    expect(screen.getByTestId("comparator-chip-US100")).toHaveAttribute("aria-pressed", "false");
    expect(window.location.search).toContain("assets=US500%2CXAUUSD%2CXAGUSD");

    await user.click(screen.getByRole("button", { name: "Clear compared assets" }));
    expect(window.location.search).toContain("assets=none");
    expect(screen.getByTestId("comparator-empty-50")).toHaveTextContent("No compared assets selected");

    await user.click(within(screen.getByTestId("comparator-empty-50")).getByRole("button", { name: "Select All Assets" }));
    expect(screen.queryByTestId("comparator-empty-50")).not.toBeInTheDocument();
    expect(window.location.search).not.toContain("assets=");
  });

  it("synchronizes time range & crosshair when Sync is ON, isolates when OFF, supports Lin/Log, presets, and Maximize/Esc", async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, "", "/comparator?base=US500&interval=1D&scale=linear&sync=1");

    const bars = makeSeriesCandles(1100, 2);
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/v1/markets") {
          return Promise.resolve(new Response(JSON.stringify(MARKETS_PAYLOAD), { status: 200 }));
        }
        const match = url.match(/\/markets\/([^/]+)\/candles/);
        const sym = match ? decodeURIComponent(match[1]) : "US500";
        return Promise.resolve(
          new Response(
            JSON.stringify(
              makeCandlesPayload(
                sym,
                "1D",
                makeSeriesCandles(1100, sym.length)
              )
            ),
            { status: 200 }
          )
        );
      })
    );

    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId("comparator-legend-1000")).toHaveTextContent("BTCUSD");
    });

    const chart50 = getChartRecord(50);
    const chart200 = getChartRecord(200);
    const chart1000 = getChartRecord(1000);

    chart200.setVisibleRange.mockClear();
    chart1000.setVisibleRange.mockClear();

    // Sync ON: zoom/pan on 50 propagates to 200 & 1000
    act(() => {
      chart50.emitTimeRangeChange({ from: "2024-06-01", to: "2026-12-01" });
    });
    expect(chart200.setVisibleRange).toHaveBeenCalledWith({
      from: "2024-06-01",
      to: "2026-12-01",
    });
    expect(chart1000.setVisibleRange).toHaveBeenCalledWith({
      from: "2024-06-01",
      to: "2026-12-01",
    });

    // Sync ON: crosshair hover on 50 moves crosshairs & legends on 200 & 1000
    const hoverEpoch = bars[bars.length - 10].time;
    const hoverIso = new Date(hoverEpoch * 1000).toISOString().slice(0, 10);
    chart200.setCrosshairPosition.mockClear();
    chart1000.setCrosshairPosition.mockClear();

    act(() => {
      chart50.emitCrosshairMove({ time: hoverIso });
    });
    expect(chart200.setCrosshairPosition).toHaveBeenCalledWith(
      expect.any(Number),
      hoverIso,
      expect.any(Object)
    );
    expect(chart1000.setCrosshairPosition).toHaveBeenCalledWith(
      expect.any(Number),
      hoverIso,
      expect.any(Object)
    );

    // Toggle Sync OFF -> updates URL sync=0 & stops propagation
    await user.click(screen.getByRole("button", { name: "Synchronize charts" }));
    expect(window.location.search).toContain("sync=0");

    chart200.setVisibleRange.mockClear();
    chart1000.setVisibleRange.mockClear();
    chart200.setCrosshairPosition.mockClear();

    act(() => {
      chart50.emitTimeRangeChange({ from: "2025-01-01", to: "2026-10-01" });
      chart50.emitCrosshairMove({ time: "2026-12-10" });
    });
    expect(chart200.setVisibleRange).not.toHaveBeenCalled();
    expect(chart1000.setVisibleRange).not.toHaveBeenCalled();
    expect(chart200.setCrosshairPosition).not.toHaveBeenCalled();

    // Lin / Log toggle updates all 3 charts
    await user.click(screen.getByRole("button", { name: "Log" }));
    expect(window.location.search).toContain("scale=log");
    expect(chart50.rightPriceScaleApplyOptions).toHaveBeenCalledWith({ mode: 1 });
    expect(chart200.rightPriceScaleApplyOptions).toHaveBeenCalledWith({ mode: 1 });
    expect(chart1000.rightPriceScaleApplyOptions).toHaveBeenCalledWith({ mode: 1 });

    // Quick zoom presets
    chart50.setVisibleRange.mockClear();
    await user.click(screen.getByRole("button", { name: "Zoom 1Y" }));
    expect(chart50.setVisibleRange).toHaveBeenCalled();

    chart50.fitContent.mockClear();
    await user.click(screen.getByRole("button", { name: "Zoom All" }));
    expect(chart50.fitContent).toHaveBeenCalled();

    // Maximize Norm 50 -> fullscreen -> Escape exits
    const maxBtn = screen.getByRole("button", { name: "Maximize Norm 50 chart" });
    await user.click(maxBtn);
    expect(screen.getByRole("button", { name: "Minimize Norm 50 chart" })).toHaveAttribute(
      "aria-expanded",
      "true"
    );
    expect(screen.getByTestId("comparator-card-50").className).toContain("fixed");

    await user.keyboard("{Escape}");
    expect(screen.getByRole("button", { name: "Maximize Norm 50 chart" })).toHaveAttribute(
      "aria-expanded",
      "false"
    );
    expect(screen.getByTestId("comparator-card-50").className).not.toContain("fixed");
  });

  it("handles 1W partial insufficient bars, 3Y Base insufficient bars, Partial Error, Global Error, and popstate navigation", async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, "", "/comparator?base=US500&interval=1W&scale=linear&sync=1");

    let xagFail = true;
    let baseFail = false;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/v1/markets") {
          return Promise.resolve(new Response(JSON.stringify(MARKETS_PAYLOAD), { status: 200 }));
        }
        const match = url.match(/\/markets\/([^/]+)\/candles\?interval=([^&]+)/);
        const sym = match ? decodeURIComponent(match[1]) : "US500";
        const tf = (match ? decodeURIComponent(match[2]) : "1W") as Interval;

        if (sym === "US500" && baseFail) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                detail: { code: "HISTORY_UNAVAILABLE", message: "Base history missing" },
              }),
              { status: 503 }
            )
          );
        }
        if (sym === "XAGUSD" && xagFail) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                detail: { code: "HISTORY_UNAVAILABLE", message: "Silver snapshot missing" },
              }),
              { status: 503 }
            )
          );
        }

        const count =
          tf === "3Y"
            ? 34
            : tf === "1W"
              ? sym === "BTCUSD"
                ? 620
                : 1200
              : 1100;
        const step = tf === "1W" ? 86400 * 7 : 86400;
        return Promise.resolve(
          new Response(
            JSON.stringify(makeCandlesPayload(sym, tf, makeSeriesCandles(count, 2, step))),
            { status: 200 }
          )
        );
      })
    );

    render(<App />);

    // 1W + XAGUSD failing: Partial Error banner + Norm 1000 skips BTCUSD (620 bars) while plotting US100 & XAUUSD
    await waitFor(() => {
      expect(screen.getByTestId("comparator-partial-error")).toBeInTheDocument();
    });
    expect(screen.getByTestId("comparator-partial-error")).toHaveTextContent("XAGUSD");
    expect(screen.getByTestId("comparator-insufficient-notice-1000")).toHaveTextContent(
      "Skipped on 1W (needs ≥1000 bars): BTCUSD (620 bars)"
    );
    expect(screen.getByTestId("comparator-legend-1000")).toHaveTextContent("US100");

    // Retry failed XAGUSD recovers cleanly
    xagFail = false;
    await user.click(screen.getByRole("button", { name: "Retry failed symbols" }));
    await waitFor(() => {
      expect(screen.queryByTestId("comparator-partial-error")).not.toBeInTheDocument();
    });
    expect(screen.getByTestId("comparator-legend-1000")).toHaveTextContent("XAGUSD");

    // Switch to 3Y -> all 3 charts show Base insufficient bars empty state -> Switch to 1D recovers
    await user.click(
      within(screen.getByRole("group", { name: "Comparator timeframe" })).getByRole(
        "button",
        { name: "3Y" }
      )
    );
    await waitFor(() => {
      expect(screen.getByTestId("comparator-empty-50")).toHaveTextContent(
        "Norm 50 unavailable on 3Y"
      );
      expect(screen.getByTestId("comparator-empty-1000")).toHaveTextContent(
        "Base asset US500 has 34 bars on 3Y"
      );
    });

    await user.click(
      within(screen.getByTestId("comparator-empty-50")).getByRole("button", {
        name: "Switch to 1D",
      })
    );
    await waitFor(() => {
      expect(screen.queryByTestId("comparator-empty-50")).not.toBeInTheDocument();
    });
    expect(window.location.search).toContain("interval=1D");

    // Global Base failure on fresh interval (2Y) shows comparator-error + Retry Request recovers
    baseFail = true;
    await user.click(screen.getByRole("button", { name: "2Y" }));
    await waitFor(() => {
      expect(screen.getByTestId("comparator-error")).toBeInTheDocument();
    });
    expect(screen.getByTestId("comparator-error")).toHaveTextContent("503 HISTORY_UNAVAILABLE");

    baseFail = false;
    await user.click(screen.getByRole("button", { name: "Retry Request" }));
    await waitFor(() => {
      expect(screen.queryByTestId("comparator-error")).not.toBeInTheDocument();
    });

    // Browser popstate back to Terminal '/' switches cleanly
    act(() => {
      window.history.pushState(null, "", "/");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await waitFor(() => {
      expect(screen.getByTestId("market-chart-canvas")).toBeInTheDocument();
    });
  });

  it("attaches ±kσ band primitives, updates ?sd= URL in-place, displays z-scores, and prioritizes drawer Escape over Maximize", async () => {
    const user = userEvent.setup();
    window.history.replaceState(
      null,
      "",
      "/comparator?base=US500&interval=1D&scale=linear&sync=1"
    );

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/v1/markets") {
          return Promise.resolve(new Response(JSON.stringify(MARKETS_PAYLOAD), { status: 200 }));
        }
        const match = url.match(/\/markets\/([^/]+)\/candles\?interval=([^&]+)/);
        const sym = match ? decodeURIComponent(match[1]) : "US500";
        const offset = sym === "US500" ? 1 : sym === "US100" ? 3 : sym === "BTCUSD" ? 6 : 2;
        return Promise.resolve(
          new Response(
            JSON.stringify(
              makeCandlesPayload(sym, "1D", makeSeriesCandles(1100, offset))
            ),
            { status: 200 }
          )
        );
      })
    );

    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId("comparator-legend-1000")).toHaveTextContent("US100");
    });

    // Default sd = 1.5σ active, persisted on URL change, and attached to all plotted asset series
    expect(screen.getByTestId("comparator-sd-1.5")).toHaveAttribute("aria-pressed", "true");
    const chart50 = mockChartRecords.find((r) => r.periodTestId === "comparator-canvas-50")!;
    const lastFive = chart50.seriesList.slice(-5);
    const assetSeriesCountBefore = chart50.seriesList.length;
    expect(lastFive[1].primitives).toHaveLength(1);
    expect(lastFive[1].primitives[0].getOptions?.().points.length).toBeGreaterThan(0);
    expect(screen.getByTestId("comparator-z-50-US100")).toHaveTextContent(/σ$/);

    // Switching Std Dev to 2.5σ updates URL (?sd=2.5) and primitives in-place WITHOUT rebuilding series
    await user.click(screen.getByTestId("comparator-sd-2.5"));
    expect(window.location.search).toContain("sd=2.5");
    expect(chart50.seriesList).toHaveLength(assetSeriesCountBefore);

    // Switching to Off clears band points in-place and hides z-score readouts
    await user.click(screen.getByTestId("comparator-sd-off"));
    expect(window.location.search).toContain("sd=off");
    expect(chart50.seriesList).toHaveLength(assetSeriesCountBefore);
    expect(lastFive[1].primitives[0].getOptions?.().points).toEqual([]);
    expect(screen.queryByTestId("comparator-z-50-US100")).not.toBeInTheDocument();

    // Switching to 2σ restores bands and z-score readouts
    await user.click(screen.getByTestId("comparator-sd-2"));
    expect(window.location.search).toContain("sd=2");
    expect(lastFive[1].primitives[0].getOptions?.().points.length).toBeGreaterThan(0);
    expect(screen.getByTestId("comparator-z-50-US100")).toHaveTextContent(/σ$/);

    // Maximize Norm 50 -> open Info Guide drawer via contextual '?' -> first Esc closes drawer ONLY -> second Esc exits Maximize
    await user.click(screen.getByRole("button", { name: "Maximize Norm 50 chart" }));
    expect(screen.getByTestId("comparator-card-50").className).toContain("fixed");
    expect(document.body.style.overflow).toBe("hidden");

    await user.click(screen.getByTestId("comparator-sd-info"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByTestId("guide-tab-comparator")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("guide-live-snapshot")).toHaveTextContent("Live Snapshot — vs US500 (1D)");

    // First Escape: drawer closes, Maximize stays active, body scroll lock stays active
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByTestId("comparator-card-50").className).toContain("fixed");
    expect(document.body.style.overflow).toBe("hidden");

    // Second Escape: Maximize exits and body scroll lock cleanly releases
    await user.keyboard("{Escape}");
    expect(screen.getByTestId("comparator-card-50").className).not.toContain("fixed");
    expect(document.body.style.overflow).toBe("");

    // Formula strip contextual button opens directly on Trading Playbook tab
    await user.click(screen.getByTestId("comparator-formula-guide"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByTestId("guide-tab-playbook")).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(document.body.style.overflow).toBe("");
  });

  it("exposes non-empty custom watchlists as one-click presets preserving baseSymbol and capping at 8", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(
      "fractanomics.watchlists",
      JSON.stringify([
        { id: "default", name: "Pinned", symbols: ["US500", "US100"], isDefault: true },
        {
          id: "big-wl",
          name: "Big List",
          symbols: [
            "US500",
            "US100",
            "XAUUSD",
            "XAGUSD",
            "BTCUSD",
            "ETHUSD",
            "IBEX35",
            "NATGAS",
            "BRENT",
            "EURUSD",
          ],
          isDefault: false,
        },
        { id: "empty-wl", name: "Empty List", symbols: [], isDefault: false },
      ])
    );
    window.history.replaceState(null, "", "/comparator?base=US500&assets=US100");

    const syms = [
      "US500",
      "US100",
      "XAUUSD",
      "XAGUSD",
      "BTCUSD",
      "ETHUSD",
      "IBEX35",
      "NATGAS",
      "BRENT",
      "EURUSD",
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn((input: string | URL | Request) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        if (url.includes("/api/v1/markets/catalog")) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                count: syms.length,
                instruments: syms.map((s) => ({
                  symbol: s,
                  name: s,
                  category: "Test",
                  group: "indices",
                  asset_class: "index",
                  currency: "USD",
                  decimals: 2,
                  provider: "yahoo",
                  upstream_symbol: s,
                })),
              }),
              { status: 200 }
            )
          );
        }
        if (url.includes("/candles")) {
          const match = url.match(/\/markets\/([^/]+)\/candles/);
          const sym = match ? decodeURIComponent(match[1]) : "US500";
          const candles = Array.from({ length: 120 }, (_, i) => ({
            time: 1700000000 + i * 86400,
            open: 100,
            high: 101,
            low: 99,
            close: 100 + i * 0.1,
            volume: 1000,
          }));
          return Promise.resolve(
            new Response(
              JSON.stringify({
                symbol: sym,
                interval: "1D",
                provider: "yahoo",
                upstream_symbol: sym,
                category: "Test",
                count: candles.length,
                candles,
              }),
              { status: 200 }
            )
          );
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({
              updated_at: "2026-12-20T00:00:00Z",
              stale: false,
              warning: null,
              instruments: [],
            }),
            { status: 200 }
          )
        );
      })
    );

    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId("comparator-watchlist-preset-big-wl")).toBeInTheDocument();
    });
    expect(screen.queryByTestId("comparator-watchlist-preset-empty-wl")).not.toBeInTheDocument();

    await user.click(screen.getByTestId("comparator-watchlist-preset-big-wl"));
    const params = new URLSearchParams(window.location.search);
    expect(params.get("base")).toBe("US500");
    const assets = (params.get("assets") ?? "").split(",").filter(Boolean);
    expect(assets).not.toContain("US500");
    expect(assets.length).toBeLessThanOrEqual(8);
    expect(assets).toHaveLength(8);

    window.localStorage.clear();
  });
});
