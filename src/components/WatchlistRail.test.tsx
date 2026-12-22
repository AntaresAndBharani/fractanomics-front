import { useState } from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import type { Candle, Interval } from "../types/market";
import { isoDateToEpochSeconds } from "../utils/format";
import { WatchlistRail } from "./WatchlistRail";

vi.mock("lightweight-charts", () => {
  const noop = () => {};
  const scale = { applyOptions: noop, setVisibleRange: noop };
  const series = {
    setData: noop,
    priceScale: () => scale,
    createPriceLine: () => ({}),
    attachPrimitive: noop,
    detachPrimitive: noop,
  };
  return {
    ColorType: { Solid: "solid" },
    CrosshairMode: { Normal: 0 },
    LineStyle: { Dashed: 2, Dotted: 3 },
    MismatchDirection: { NearestRight: 1, NearestLeft: -1 },
    PriceScaleMode: { Normal: 0, Logarithmic: 1 },
    TickMarkType: { Year: 0, Month: 1, DayOfMonth: 2 },
    CandlestickSeries: "CandlestickSeries",
    LineSeries: "LineSeries",
    HistogramSeries: "HistogramSeries",
    isBusinessDay: () => false,
    createChart: () => ({
      addSeries: () => series,
      removeSeries: noop,
      applyOptions: noop,
      subscribeCrosshairMove: noop,
      unsubscribeCrosshairMove: noop,
      subscribeClick: noop,
      unsubscribeClick: noop,
      timeScale: () => ({
        fitContent: noop,
        setVisibleLogicalRange: noop,
        getVisibleLogicalRange: () => ({ from: 0, to: 100 }),
        applyOptions: noop,
        getVisibleRange: () => null,
        timeToCoordinate: () => null,
      }),
      priceScale: () => scale,
      panes: () => [{ setPreserveEmptyPane: noop, setStretchFactor: noop }],
      removePane: noop,
      remove: noop,
    }),
  };
});

function makeOscillatingCandles(count: number, extraLastPrice?: number): Candle[] {
  const start = isoDateToEpochSeconds("2025-01-01");
  const out: Candle[] = [];
  for (let i = 0; i < count; i++) {
    // Early bars (195..212) create rolling log-variance while bars >=213 stay tight near 100 (|z| < 0.3)
    const base =
      i >= 195 && i <= 212
        ? i % 2 === 0
          ? 104
          : 96
        : 100 + 0.25 * Math.sin(i * 0.4);
    out.push({
      time: start + i * 86_400,
      open: base,
      high: base * 1.005,
      low: base * 0.995,
      close: base,
      volume: 1000,
    });
  }
  if (extraLastPrice !== undefined) {
    out[out.length - 1].open = extraLastPrice;
    out[out.length - 1].close = extraLastPrice;
  }
  return out;
}

const MARKETS = {
  updated_at: "2026-12-12T00:15:00Z",
  stale: false,
  warning: null,
  instruments: [
    { symbol: "US500", name: "S&P 500", category: "Equity", provider: "yahoo", upstream_symbol: "^GSPC", decimals: 2, price: 6000, change: 10, change_percent: 0.2, updated_at: "2026-12-12T00:15:00Z", stale: false },
    { symbol: "US100", name: "Nasdaq 100", category: "Equity", provider: "yahoo", upstream_symbol: "^NDX", decimals: 2, price: 21000, change: 50, change_percent: 0.3, updated_at: "2026-12-12T00:15:00Z", stale: false },
    { symbol: "XAUUSD", name: "Gold", category: "Metals", provider: "yahoo", upstream_symbol: "GC=F", decimals: 2, price: 2700, change: 5, change_percent: 0.2, updated_at: "2026-12-12T00:15:00Z", stale: false },
    { symbol: "XAGUSD", name: "Silver", category: "Metals", provider: "yahoo", upstream_symbol: "SI=F", decimals: 3, price: 31, change: -0.1, change_percent: -0.3, updated_at: "2026-12-12T00:15:00Z", stale: false },
    { symbol: "BTCUSD", name: "Bitcoin", category: "Crypto", provider: "binance", upstream_symbol: "BTCUSDT", decimals: 2, price: 97000, change: 500, change_percent: 0.5, updated_at: "2026-12-12T00:15:00Z", stale: false },
  ],
};

describe("Watchlist strategy status & deduplicated 1D cache", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("populates Watchlist status badges when ?strategy=norm200_1s, deduplicates active US500 1D fetch, and isolates per-symbol errors", async () => {
    window.history.replaceState(null, "", "/?strategy=norm200_1s");

    const primedCandles = makeOscillatingCandles(240, 82);
    const waitingSpeedCandles = makeOscillatingCandles(240);
    waitingSpeedCandles[238].open = 95;
    waitingSpeedCandles[238].high = 95.4;
    waitingSpeedCandles[238].low = 94.6;
    waitingSpeedCandles[238].close = 95;
    waitingSpeedCandles[239].open = 99;
    waitingSpeedCandles[239].high = 99.4;
    waitingSpeedCandles[239].low = 98.6;
    waitingSpeedCandles[239].close = 99;
    const flatCandles = makeOscillatingCandles(240, 100);
    const shortCandles = makeOscillatingCandles(120);

    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/v1/markets") {
        return Promise.resolve(new Response(JSON.stringify(MARKETS), { status: 200 }));
      }
      if (url.includes("/markets/US500/candles")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              symbol: "US500", name: "S&P 500", category: "Equity", interval: "1D" as Interval,
              provider: "yahoo", upstream_symbol: "^GSPC", decimals: 2, stale: false, warning: null,
              updated_at: "2026-12-12T00:15:00Z", candles: primedCandles,
            }),
            { status: 200 }
          )
        );
      }
      if (url.includes("/markets/US100/candles")) {
        return Promise.resolve(new Response("Not found", { status: 404 }));
      }
      if (url.includes("/markets/XAUUSD/candles")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              symbol: "XAUUSD", name: "Gold", category: "Metals", interval: "1D" as Interval,
              provider: "yahoo", upstream_symbol: "GC=F", decimals: 2, stale: false, warning: null,
              updated_at: "2026-12-12T00:15:00Z", candles: shortCandles,
            }),
            { status: 200 }
          )
        );
      }
      if (url.includes("/markets/XAGUSD/candles")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              symbol: "XAGUSD", name: "Silver", category: "Metals", interval: "1D" as Interval,
              provider: "yahoo", upstream_symbol: "SI=F", decimals: 3, stale: false, warning: null,
              updated_at: "2026-12-12T00:15:00Z", candles: waitingSpeedCandles,
            }),
            { status: 200 }
          )
        );
      }
      const sym = url.match(/markets\/([^/]+)\/candles/)?.[1] ?? "BTCUSD";
      return Promise.resolve(
        new Response(
          JSON.stringify({
            symbol: sym, name: sym, category: "Other", interval: "1D" as Interval,
            provider: "yahoo", upstream_symbol: sym, decimals: 2, stale: false, warning: null,
            updated_at: "2026-12-12T00:15:00Z", candles: flatCandles,
          }),
          { status: 200 }
        )
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<App />);

    await waitFor(() => {
      const us500 = screen.getByTestId("watchlist-strategy-US500");
      expect(us500).toHaveTextContent("PRIMED");
      expect(within(us500).getByTitle("PRIMED (< -1σ)")).toBeInTheDocument();
    });
    await waitFor(() => {
      expect(screen.getByTestId("watchlist-strategy-US100")).toHaveTextContent("1D N/A");
    });
    const xau = screen.getByTestId("watchlist-strategy-XAUUSD");
    expect(xau).toHaveTextContent("< 200D");
    expect(within(xau).getByTitle("NEEDS 200+ BARS")).toBeInTheDocument();
    const waitingContainer = screen.getByTestId("watchlist-strategy-XAGUSD");
    const waitingPill = within(waitingContainer).getByText("WAIT SPD");
    expect(waitingPill).toHaveAttribute("title", "WAIT SPEED200");
    expect(waitingPill.className).toContain("text-violet-700");
    expect(screen.getByTestId("watchlist-strategy-BTCUSD")).toHaveTextContent("FLAT");

    // Global chart remains completely healthy despite US100 404 error
    expect(screen.getByTestId("market-chart-canvas")).toBeInTheDocument();
    expect(screen.queryByTestId("chart-error")).not.toBeInTheDocument();
    expect(within(screen.getByTestId("watchlist-item-US500")).getByTestId("watchlist-strategy-US500")).toBeInTheDocument();

    // Shared 1D cache deduplicated US500:1D into exactly 1 network call
    const us500Calls = fetchMock.mock.calls.filter(([u]) => String(u).includes("/markets/US500/candles"));
    expect(us500Calls).toHaveLength(1);

    // Non-nested action buttons sit beside watchlist-item and Portfolio summary card swaps view
    expect(screen.getByTestId("portfolio-summary-card")).toBeInTheDocument();
    expect(screen.getByTestId("row-menu-US500")).toBeInTheDocument();
    expect(
      within(screen.getByTestId("watchlist-item-US500")).queryByTestId("row-menu-US500")
    ).not.toBeInTheDocument();
  });

  it("supports categorized tabs, currency badges, and sibling Star/Pin toggles across 108-asset catalog", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const onTogglePin = vi.fn();

    const catalog = [
      {
        symbol: "US500",
        name: "S&P 500",
        category: "US Equities",
        group: "indices" as const,
        asset_class: "equity_index" as const,
        currency: "USD",
        decimals: 2,
        provider: "yahoo",
        upstream_symbol: "^GSPC",
      },
      {
        symbol: "IBEX35",
        name: "IBEX 35 Spain",
        category: "Europe Equities",
        group: "indices" as const,
        asset_class: "equity_index" as const,
        currency: "EUR",
        decimals: 2,
        provider: "yahoo",
        upstream_symbol: "^IBEX",
      },
      {
        symbol: "NATGAS",
        name: "Natural Gas Futures",
        category: "Energy",
        group: "commodities" as const,
        asset_class: "continuous_futures" as const,
        currency: "USD",
        decimals: 3,
        provider: "yahoo",
        upstream_symbol: "NG=F",
      },
    ];

    render(
      <WatchlistRail
        instruments={[
          {
            symbol: "US500",
            name: "S&P 500",
            category: "US Equities",
            provider: "yahoo",
            upstream_symbol: "^GSPC",
            decimals: 2,
            currency: "USD",
            price: 6050,
            change: 15,
            change_percent: 0.25,
            updated_at: "2026-12-16T00:00:00Z",
            stale: false,
          },
        ]}
        catalog={catalog}
        pinnedSymbols={["US500"]}
        activeSymbol="US500"
        loading={false}
        error={null}
        onSelectSymbol={onSelect}
        onTogglePin={onTogglePin}
      />
    );

    expect(screen.getByTestId("watchlist-tab-pinned")).toHaveTextContent("Pinned (1)");

    // Open Markets scope -> reveals MarketDirectoryCombobox & untruncated Quick Chips
    await user.click(screen.getByTestId("sidebar-scope-markets"));
    await user.click(screen.getByTestId("market-dir-trigger"));
    expect(screen.getByTestId("market-dir-option-tab:indices")).toHaveTextContent("Indices · Global Benchmarks");
    expect(screen.getByTestId("market-dir-option-tab:commodities")).toHaveTextContent("Commodities · Futures");

    // Select Indices -> reveals IBEX35 with EUR badge and sibling 1-click toggle button
    await user.click(screen.getByTestId("market-dir-option-tab:indices"));
    expect(screen.getByTestId("watchlist-currency-IBEX35")).toHaveTextContent("EUR");

    await user.click(screen.getByTestId("pin-toggle-IBEX35"));
    expect(onTogglePin).toHaveBeenCalledWith("IBEX35");
  });

  it("does not re-fetch /api/v1/markets/search when parent rerenders with new onSelectSearchResult identity and caps input length", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            query: "IBEX",
            count: 1,
            results: [
              {
                symbol: "LYXIB.MC",
                name: "Lyxor IBEX 35 ETF",
                category: "ETF",
                group: "etfs",
                asset_class: "etf",
                currency: "EUR",
                decimals: 2,
                provider: "yahoo",
                upstream_symbol: "LYXIB.MC",
                curated: false,
              },
            ],
          }),
          { status: 200 }
        )
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const catalog = [
      {
        symbol: "US500",
        name: "S&P 500",
        category: "US Equities",
        group: "indices" as const,
        asset_class: "equity_index" as const,
        currency: "USD",
        decimals: 2,
        provider: "yahoo",
        upstream_symbol: "^GSPC",
      },
      {
        symbol: "IBEX35",
        name: "IBEX 35 Spain",
        category: "Europe Equities",
        group: "indices" as const,
        asset_class: "equity_index" as const,
        currency: "EUR",
        decimals: 2,
        provider: "yahoo",
        upstream_symbol: "^IBEX",
      },
    ];

    const { rerender } = render(
      <WatchlistRail
        instruments={[]}
        catalog={catalog}
        pinnedSymbols={["US500"]}
        activeSymbol="US500"
        loading={false}
        error={null}
        onSelectSymbol={vi.fn()}
        onSelectSearchResult={() => {}}
      />
    );

    const input = screen.getByTestId("watchlist-search-input");
    expect(input).toHaveAttribute("maxLength", "64");

    await user.type(input, "LYX");
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    // Parent ticks (e.g. countdown) creating a fresh inline callback -> must NOT re-fetch
    rerender(
      <WatchlistRail
        instruments={[]}
        catalog={catalog}
        pinnedSymbols={["US500"]}
        activeSymbol="US500"
        loading={false}
        error={null}
        onSelectSymbol={vi.fn()}
        onSelectSearchResult={() => {}}
      />
    );

    await new Promise((r) => setTimeout(r, 320));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it("renders Stocks tab with country-grouped index selector, pagination, signal filters, and sibling View Stocks button", async () => {
    const user = userEvent.setup();
    const onViewIndexStocks = vi.fn();

    const indexCatalog = [
      {
        symbol: "US500",
        name: "S&P 500",
        category: "Equity Index",
        group: "indices" as const,
        asset_class: "equity_index" as const,
        currency: "USD",
        decimals: 2,
        provider: "yahoo",
        upstream_symbol: "^GSPC",
      },
      {
        symbol: "IBEX35",
        name: "IBEX 35",
        category: "Equity Index",
        group: "indices" as const,
        asset_class: "equity_index" as const,
        currency: "EUR",
        decimals: 2,
        provider: "yahoo",
        upstream_symbol: "^IBEX",
      },
    ];
    const stockCatalog = [
      ...Array.from({ length: 45 }, (_, i) => ({
        symbol: `USSTK${i}`,
        name: `US Stock ${i}`,
        category: "United States Equity",
        group: "stocks" as const,
        asset_class: "equity" as const,
        currency: "USD",
        decimals: 2,
        provider: "yahoo",
        upstream_symbol: `USSTK${i}`,
        indices: ["US500"],
      })),
      {
        symbol: "SAN.MC",
        name: "Banco Santander",
        category: "Spain Equity",
        group: "stocks" as const,
        asset_class: "equity" as const,
        currency: "EUR",
        decimals: 2,
        provider: "yahoo",
        upstream_symbol: "SAN.MC",
        indices: ["IBEX35"],
      },
    ];

    render(
      <WatchlistRail
        instruments={[]}
        catalog={[...indexCatalog, ...stockCatalog]}
        pinnedSymbols={["US500"]}
        activeSymbol="US500"
        loading={false}
        error={null}
        onSelectSymbol={vi.fn()}
        onViewIndexStocks={onViewIndexStocks}
        strategyEnabled={true}
        strategyProgress={{ scanned: 20, total: 45, scanning: true, errors: 0 }}
        strategyEntries={{
          USSTK0: {
            loading: false,
            error: null,
            status: {
              strategyId: "norm200_1s",
              code: "entry_signal",
              label: "ENTRY SIGNAL",
              lastClosedIsoDate: "2026-12-18",
              latestNorm200: 0.94,
              latestZScore: -1.4,
              armed: true,
              entryPendingNextOpen: true,
              exitPendingNextOpen: false,
              openCohortCount: 0,
              openUnrealizedPnlDollars: 0,
            },
            simulation: null,
            candlesData: null,
          },
        }}
      />
    );

    // Sibling View Stocks button sits outside watchlist-item-US500
    const viewBtn = screen.getByTestId("view-stocks-US500");
    expect(
      within(screen.getByTestId("watchlist-item-US500")).queryByTestId("view-stocks-US500")
    ).not.toBeInTheDocument();
    await user.click(viewBtn);
    expect(onViewIndexStocks).toHaveBeenCalledWith("US500");

    // Switch to Markets -> US500 index via Quick Chip
    await user.click(screen.getByTestId("sidebar-scope-markets"));
    await user.click(screen.getByTestId("quick-chip-index:US500"));
    expect(screen.getByTestId("market-dir-trigger")).toHaveTextContent("US500 · S&P 500");
    expect(screen.getByTestId("strategy-scan-progress")).toHaveTextContent("Scanning 20/45...");
    expect(screen.getByTestId("stocks-pagination")).toHaveTextContent("1–40 of 45");

    // Next page shows items 41-45 (alphabetical tie-break when market_cap is absent: USSTK5..USSTK9)
    await user.click(screen.getByRole("button", { name: "Next stocks page" }));
    expect(screen.getByTestId("stocks-pagination")).toHaveTextContent("41–45 of 45");
    expect(screen.getByTestId("watchlist-item-USSTK9")).toBeInTheDocument();

    // Signal filter narrows to matching stock across full index
    await user.click(screen.getByTestId("signal-filter-entry_signal"));
    expect(screen.getByTestId("watchlist-item-USSTK0")).toBeInTheDocument();
    expect(screen.queryByTestId("watchlist-item-USSTK9")).not.toBeInTheDocument();

    // Changing index via Market Directory Combobox resets signal filter and shows IBEX35 constituent
    await user.click(screen.getByTestId("market-dir-trigger"));
    await user.click(screen.getByTestId("market-dir-option-index:IBEX35"));
    expect(screen.getByTestId("watchlist-item-SAN.MC")).toBeInTheDocument();
  });

  it("renders switcher bar, multi-list badge, Smart Star popover, and custom empty state when 2+ watchlists exist", async () => {
    const user = userEvent.setup();
    const onSelectWatchlist = vi.fn();
    const onToggleSymbolInWatchlist = vi.fn(() => ({ ok: true }));
    const onOpenWatchlistManager = vi.fn();
    const onOpenWatchlistStats = vi.fn();

    const catalog = [
      {
        symbol: "US500",
        name: "S&P 500",
        category: "US Equities",
        group: "indices" as const,
        asset_class: "equity_index" as const,
        currency: "USD",
        decimals: 2,
        provider: "yahoo",
        upstream_symbol: "^GSPC",
      },
      {
        symbol: "XAUUSD",
        name: "Gold",
        category: "Precious Metals",
        group: "commodities" as const,
        asset_class: "continuous_futures" as const,
        currency: "USD",
        decimals: 2,
        provider: "yahoo",
        upstream_symbol: "GC=F",
      },
    ];

    const watchlists = [
      { id: "default", name: "Pinned", symbols: ["US500", "XAUUSD"], isDefault: true },
      { id: "metals", name: "Metals", symbols: ["XAUUSD"], isDefault: false },
      { id: "empty-wl", name: "Ideas", symbols: [], isDefault: false },
    ];

    const { rerender } = render(
      <WatchlistRail
        instruments={[
          {
            symbol: "US500",
            name: "S&P 500",
            category: "US Equities",
            provider: "yahoo",
            upstream_symbol: "^GSPC",
            decimals: 2,
            currency: "USD",
            price: 6050,
            change: 15,
            change_percent: 0.25,
            updated_at: "2026-12-16T00:00:00Z",
            stale: false,
          },
          {
            symbol: "XAUUSD",
            name: "Gold",
            category: "Precious Metals",
            provider: "yahoo",
            upstream_symbol: "GC=F",
            decimals: 2,
            currency: "USD",
            price: 2650,
            change: 5,
            change_percent: 0.19,
            updated_at: "2026-12-16T00:00:00Z",
            stale: false,
          },
        ]}
        catalog={catalog}
        watchlists={watchlists}
        activeWatchlistId="default"
        onSelectWatchlist={onSelectWatchlist}
        onToggleSymbolInWatchlist={onToggleSymbolInWatchlist}
        onQuickCreateWatchlistWithSymbol={vi.fn(() => ({ ok: true }))}
        onOpenWatchlistManager={onOpenWatchlistManager}
        onOpenWatchlistStats={onOpenWatchlistStats}
        activeSymbol="US500"
        loading={false}
        error={null}
        onSelectSymbol={vi.fn()}
      />
    );

    // Switcher bar and active watchlist label
    expect(screen.getByTestId("watchlist-switcher-bar")).toBeInTheDocument();
    expect(screen.getByTestId("watchlist-selector")).toHaveTextContent("Pinned");
    expect(screen.getByTestId("watchlist-selector")).toHaveTextContent("(2)");

    // XAUUSD belongs to 2 watchlists -> displays numeric badge
    expect(screen.getByTestId("pin-count-XAUUSD")).toHaveTextContent("2");

    // Clicking star opens Smart Star popover instead of 1-click toggle
    // First focus a row via keyboard so focusedSymbol is set
    const onSelectSymbolMock = vi.fn();
    expect(screen.getByTestId("row-actions-XAUUSD").className).toContain("shrink-0");
    expect(screen.getByTestId("row-actions-XAUUSD").className).not.toMatch(/(^|\s)absolute(\s|$)/);

    const onQuickCreateMock = vi.fn(() => ({ ok: true }));
    rerender(
      <WatchlistRail
        instruments={[
          {
            symbol: "US500",
            name: "S&P 500",
            category: "US Equities",
            provider: "yahoo",
            upstream_symbol: "^GSPC",
            decimals: 2,
            currency: "USD",
            price: 6050,
            change: 15,
            change_percent: 0.25,
            updated_at: "2026-12-16T00:00:00Z",
            stale: false,
          },
          {
            symbol: "XAUUSD",
            name: "Gold",
            category: "Precious Metals",
            provider: "yahoo",
            upstream_symbol: "GC=F",
            decimals: 2,
            currency: "USD",
            price: 2650,
            change: 5,
            change_percent: 0.19,
            updated_at: "2026-12-16T00:00:00Z",
            stale: false,
          },
        ]}
        catalog={catalog}
        watchlists={watchlists}
        activeWatchlistId="default"
        onSelectWatchlist={onSelectWatchlist}
        onToggleSymbolInWatchlist={onToggleSymbolInWatchlist}
        onQuickCreateWatchlistWithSymbol={onQuickCreateMock}
        onOpenWatchlistManager={onOpenWatchlistManager}
        onOpenWatchlistStats={onOpenWatchlistStats}
        activeSymbol="US500"
        loading={false}
        error={null}
        onSelectSymbol={onSelectSymbolMock}
      />
    );
    await user.keyboard("/");
    await user.keyboard("{ArrowDown}");
    await user.click(screen.getByTestId("row-menu-XAUUSD"));
    expect(screen.getByRole("dialog", { name: /Assign XAUUSD to watchlists/i })).toBeInTheDocument();
    await user.type(screen.getByTestId("star-popover-new-input"), "Swing{Enter}");
    expect(onQuickCreateMock).toHaveBeenCalledWith("Swing", "XAUUSD");
    expect(onSelectSymbolMock).not.toHaveBeenCalled();

    await user.click(screen.getByTestId("star-popover-item-metals"));
    expect(onToggleSymbolInWatchlist).toHaveBeenCalledWith("metals", "XAUUSD");
    await user.keyboard("{Escape}");

    // Switcher popover selects another watchlist
    await user.click(screen.getByTestId("watchlist-selector"));
    await user.click(screen.getByTestId("watchlist-option-empty-wl"));
    expect(onSelectWatchlist).toHaveBeenCalledWith("empty-wl");

    // Manage button inside popover opens manager modal
    await user.click(screen.getByTestId("watchlist-selector"));
    await user.click(screen.getByTestId("watchlist-manage-btn"));
    expect(onOpenWatchlistManager).toHaveBeenCalledWith("manage");

    // Stats button remains visible in Watchlists header and opens Watchlist Strategy Stats view
    await user.click(screen.getByTestId("watchlist-stats-btn"));
    expect(onOpenWatchlistStats).toHaveBeenCalledTimes(1);

    // Empty custom watchlist displays custom empty state with Search CTA and without Restore Core 5
    rerender(
      <WatchlistRail
        instruments={[]}
        catalog={catalog}
        watchlists={watchlists}
        activeWatchlistId="empty-wl"
        onSelectWatchlist={onSelectWatchlist}
        onToggleSymbolInWatchlist={onToggleSymbolInWatchlist}
        onOpenWatchlistManager={onOpenWatchlistManager}
        activeSymbol="US500"
        loading={false}
        error={null}
        onSelectSymbol={vi.fn()}
      />
    );
    expect(screen.getByTestId("watchlist-selector")).toHaveTextContent("Ideas");
    expect(screen.getByTestId("watchlist-selector")).toHaveTextContent("(0)");
    expect(screen.getByTestId("watchlist-empty-state")).toHaveTextContent("Ideas is empty");
    expect(screen.getByRole("button", { name: /Search assets to add/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Restore Core 5/i })).not.toBeInTheDocument();
  });

  it("supports universal signal filter on Watchlists, keyboard nav without eager fetch, Scoped + Everywhere search with Retry and remote actions, and constituent drill-down", async () => {
    const user = userEvent.setup();
    const onSelectSymbol = vi.fn();
    const onStarSearchResult = vi.fn();
    const onAddSearchResultToPortfolio = vi.fn();
    const onSelectSearchResult = vi.fn();

    let searchAttempts = 0;
    const fetchMock = vi.fn(() => {
      searchAttempts += 1;
      if (searchAttempts === 1) {
        return Promise.resolve(new Response("Upstream error", { status: 502 }));
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            query: "TSLA",
            count: 1,
            results: [
              {
                symbol: "TSLA",
                name: "Tesla Inc.",
                category: "Equity",
                group: "stocks",
                asset_class: "equity",
                currency: "USD",
                decimals: 2,
                provider: "yahoo",
                upstream_symbol: "TSLA",
                curated: false,
              },
            ],
          }),
          { status: 200 }
        )
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const catalog = [
      {
        symbol: "US500",
        name: "S&P 500",
        category: "US Equities",
        group: "indices" as const,
        asset_class: "equity_index" as const,
        currency: "USD",
        decimals: 2,
        provider: "yahoo",
        upstream_symbol: "^GSPC",
      },
      {
        symbol: "BTCUSD",
        name: "Bitcoin",
        category: "Crypto",
        group: "crypto" as const,
        asset_class: "crypto_spot" as const,
        currency: "USD",
        decimals: 2,
        provider: "binance",
        upstream_symbol: "BTCUSDT",
      },
      {
        symbol: "AAPL",
        name: "Apple Inc.",
        category: "United States Equity",
        group: "stocks" as const,
        asset_class: "equity" as const,
        currency: "USD",
        decimals: 2,
        provider: "yahoo",
        upstream_symbol: "AAPL",
        indices: ["US500"],
      },
    ];

    function DrillDownWrapper() {
      const [tab, setTab] = useState<"pinned" | "stocks" | "portfolio" | "indices" | "commodities" | "etfs" | "crypto" | "crypto_etfs">("pinned");
      const [idx, setIdx] = useState("US500");
      return (
        <WatchlistRail
          instruments={[]}
          catalog={catalog}
          pinnedSymbols={["US500", "BTCUSD"]}
          activeTab={tab}
          onTabChange={setTab}
          selectedStockIndex={idx}
          onSelectStockIndex={setIdx}
          onViewIndexStocks={(s) => {
            setIdx(s);
            setTab("stocks");
          }}
          activeSymbol="US500"
          loading={false}
          error={null}
          onSelectSymbol={onSelectSymbol}
          onSelectSearchResult={onSelectSearchResult}
          onStarSearchResult={onStarSearchResult}
          onAddSearchResultToPortfolio={onAddSearchResultToPortfolio}
          strategyEnabled={true}
          strategyEntries={{
            US500: {
              loading: false,
              error: null,
              status: {
                strategyId: "norm200_1s",
                code: "primed",
                label: "PRIMED (< -1σ)",
                lastClosedIsoDate: "2026-12-18",
                latestNorm200: 0.95,
                latestZScore: -1.2,
                armed: true,
                entryPendingNextOpen: false,
                exitPendingNextOpen: false,
                openCohortCount: 0,
                openUnrealizedPnlDollars: 0,
              },
              simulation: null,
              candlesData: null,
            },
            BTCUSD: {
              loading: false,
              error: null,
              status: {
                strategyId: "norm200_1s",
                code: "flat",
                label: "FLAT",
                lastClosedIsoDate: "2026-12-18",
                latestNorm200: 1.0,
                latestZScore: 0.1,
                armed: true,
                entryPendingNextOpen: false,
                exitPendingNextOpen: false,
                openCohortCount: 0,
                openUnrealizedPnlDollars: 0,
              },
              simulation: null,
              candlesData: null,
            },
          }}
        />
      );
    }

    render(<DrillDownWrapper />);

    // Universal signal filter works on Watchlists scope
    expect(screen.getByTestId("watchlist-item-US500")).toBeInTheDocument();
    expect(screen.getByTestId("watchlist-item-BTCUSD")).toBeInTheDocument();
    await user.click(screen.getByTestId("signal-filter-primed"));
    expect(screen.getByTestId("watchlist-item-US500")).toBeInTheDocument();
    expect(screen.queryByTestId("watchlist-item-BTCUSD")).not.toBeInTheDocument();
    await user.click(screen.getByTestId("signal-filter-all"));

    // "/" focuses search; ArrowDown moves focus without calling onSelectSymbol; Enter loads chart
    await user.keyboard("/");
    expect(screen.getByTestId("watchlist-search-input")).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(onSelectSymbol).not.toHaveBeenCalled();
    await user.keyboard("{Enter}");
    expect(onSelectSymbol).toHaveBeenCalledWith("US500");

    // In-sidebar drill-down from Watchlists -> US500 constituents -> Back to Pinned
    await user.click(screen.getByTestId("view-stocks-US500"));
    expect(screen.getByTestId("constituents-drilldown-header")).toHaveTextContent("Back to Pinned");
    expect(screen.getByTestId("watchlist-item-AAPL")).toBeInTheDocument();
    await user.click(screen.getByTestId("drilldown-back-btn"));
    expect(screen.getByTestId("watchlist-item-BTCUSD")).toBeInTheDocument();

    // Scoped + Everywhere search with remote error + inline Retry + quick actions
    const input = screen.getByTestId("watchlist-search-input");
    await user.type(input, "TSLA");
    expect(screen.getByTestId("search-section-in-scope")).toHaveTextContent("In Pinned (0)");
    await waitFor(() => {
      expect(screen.getByTestId("live-search-error")).toBeInTheDocument();
    });

    await user.click(screen.getByTestId("live-search-retry-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("live-search-item-TSLA")).toBeInTheDocument();
    });

    await user.click(screen.getByTestId("live-search-star-TSLA"));
    expect(onStarSearchResult).toHaveBeenCalledWith(expect.objectContaining({ symbol: "TSLA" }));
    await user.click(screen.getByTestId("live-search-portfolio-TSLA"));
    expect(onAddSearchResultToPortfolio).toHaveBeenCalledWith(expect.objectContaining({ symbol: "TSLA" }));
  });

  it("renders Market Stats and Drilled-Down Constituents Stats buttons, isolates active aria-pressed state, and emits onMarketSelectionChange", async () => {
    const user = userEvent.setup();
    const onOpenWatchlistStats = vi.fn();
    const onOpenMarketStats = vi.fn();
    const onMarketSelectionChange = vi.fn();

    const catalog = [
      {
        symbol: "US500",
        name: "S&P 500",
        category: "US Equities",
        group: "indices" as const,
        asset_class: "equity_index" as const,
        currency: "USD",
        decimals: 2,
        provider: "yahoo",
        upstream_symbol: "^GSPC",
      },
      {
        symbol: "BTCUSD",
        name: "Bitcoin",
        category: "Crypto",
        group: "crypto" as const,
        asset_class: "crypto_spot" as const,
        currency: "USD",
        decimals: 2,
        provider: "binance",
        upstream_symbol: "BTCUSDT",
      },
      {
        symbol: "AAPL",
        name: "Apple Inc.",
        category: "United States Equity",
        group: "stocks" as const,
        asset_class: "equity" as const,
        currency: "USD",
        decimals: 2,
        provider: "yahoo",
        upstream_symbol: "AAPL",
        indices: ["US500"],
      },
    ];

    function Wrapper({
      statsActive = false,
      statsScope = null,
    }: {
      statsActive?: boolean;
      statsScope?: string | null;
    }) {
      const [tab, setTab] = useState<
        "pinned" | "stocks" | "portfolio" | "indices" | "commodities" | "etfs" | "crypto" | "crypto_etfs"
      >("indices");
      const [idx, setIdx] = useState("US500");
      return (
        <WatchlistRail
          instruments={[]}
          catalog={catalog}
          watchlists={[{ id: "wl-1", name: "Global", symbols: ["US500"], isDefault: true }]}
          activeWatchlistId="wl-1"
          activeTab={tab}
          onTabChange={setTab}
          selectedStockIndex={idx}
          onSelectStockIndex={setIdx}
          onViewIndexStocks={(s) => {
            setIdx(s);
            setTab("stocks");
          }}
          watchlistStatsActive={statsActive}
          activeStatsScope={statsScope}
          onOpenWatchlistStats={onOpenWatchlistStats}
          onOpenMarketStats={onOpenMarketStats}
          onMarketSelectionChange={onMarketSelectionChange}
          activeSymbol="US500"
          loading={false}
          error={null}
          onSelectSymbol={vi.fn()}
        />
      );
    }

    const { rerender } = render(<Wrapper statsActive={true} statsScope="tab:indices" />);

    const marketBtn = screen.getByTestId("market-stats-btn");
    expect(marketBtn).toHaveAttribute("aria-pressed", "true");
    await user.click(marketBtn);
    expect(onOpenMarketStats).toHaveBeenCalledWith("tab:indices");

    // Switching quick market chip updates market and emits onMarketSelectionChange
    await user.click(screen.getByTestId("quick-chip-tab:crypto"));
    expect(onMarketSelectionChange).toHaveBeenCalledWith("tab:crypto");

    rerender(<Wrapper statsActive={true} statsScope="tab:crypto" />);
    expect(screen.getByTestId("market-stats-btn")).toHaveAttribute("aria-pressed", "true");

    // Switching to Watchlists tab: watchlist-stats-btn must NOT be pressed when activeStatsScope is a market scope
    await user.click(screen.getByTestId("watchlist-tab-pinned"));
    expect(screen.getByTestId("watchlist-stats-btn")).toHaveAttribute("aria-pressed", "false");

    // Drill down into US500 -> constituents-stats-btn appears and triggers index:US500
    await user.click(screen.getByTestId("view-stocks-US500"));
    const constituentsBtn = screen.getByTestId("constituents-stats-btn");
    await user.click(constituentsBtn);
    expect(onOpenMarketStats).toHaveBeenCalledWith("index:US500");
  });
});
