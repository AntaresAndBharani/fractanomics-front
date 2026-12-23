import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_NORM200_PARAMS } from "../strategies/types";
import type { CandlesResponse } from "../types/market";
import type { PortfolioWatchlist } from "../types/portfolio";
import { strategyCache } from "../utils/strategyCache";
import type { SharedCandleCache } from "../hooks/useCandleCache";
import { WatchlistStrategyStatsView } from "./WatchlistStrategyStatsView";

beforeEach(async () => {
  await strategyCache.clearAll();
});

function makeCandles(symbol: string, currency: string, count = 260, trend = 0): CandlesResponse {
  const start = Math.floor(Date.UTC(2024, 0, 1) / 1000);
  const candles = Array.from({ length: count }, (_, i) => {
    const close = Math.max(10, 100 + i * trend + Math.sin(i / 8) * 18);
    return {
      time: start + i * 86400,
      open: close,
      high: close + 2,
      low: close - 2,
      close,
      volume: 1000,
      flags: [],
    };
  });
  return {
    symbol,
    name: `${symbol} Name`,
    provider: "yahoo",
    upstream_symbol: symbol,
    category: "Index",
    currency,
    interval: "1D",
    decimals: 2,
    stale: false,
    warning: null,
    updated_at: "2026-01-01T00:00:00Z",
    candles,
  };
}

function makeCache(map: Record<string, CandlesResponse | Error>): SharedCandleCache {
  return {
    get: (sym: string) => {
      const entry = map[sym];
      return entry && !(entry instanceof Error) ? entry : null;
    },
    fetch: vi.fn(async (sym: string) => {
      const entry = map[sym];
      if (!entry) throw new Error(`Missing ${sym}`);
      if (entry instanceof Error) throw entry;
      return entry;
    }),
    seed: vi.fn(),
  } as unknown as SharedCandleCache;
}

const WATCHLISTS: PortfolioWatchlist[] = [
  { id: "wl-usd", name: "US Core", symbols: ["US500", "US100"], isDefault: true },
  { id: "wl-mixed", name: "Global Mix", symbols: ["US500", "DE40", "SHORT", "BROKEN"], isDefault: false },
  { id: "wl-empty", name: "Empty List", symbols: [], isDefault: false },
];

describe("WatchlistStrategyStatsView", () => {
  it("renders populated KPIs, toggles asset inclusion, sorts, jumps to chart, and switches to All Watchlists with NOMINAL badge", async () => {
    const user = userEvent.setup();
    const onInspectSymbol = vi.fn();
    const onBackToChart = vi.fn();
    const onSelectWatchlist = vi.fn();
    const onUpdateStrategyParams = vi.fn();

    const cache = makeCache({
      US500: makeCandles("US500", "USD", 260, 0.2),
      US100: makeCandles("US100", "USD", 260, 0.1),
      DE40: makeCandles("DE40", "EUR", 260, 0.15),
      SHORT: makeCandles("SHORT", "USD", 50, 0.1),
      BROKEN: new Error("504 timeout"),
    });

    const metaMap: Record<string, { symbol: string; name: string; currency: string; decimals: number }> = {
      US500: { symbol: "US500", name: "S&P 500", currency: "USD", decimals: 2 },
      US100: { symbol: "US100", name: "Nasdaq 100", currency: "USD", decimals: 2 },
      DE40: { symbol: "DE40", name: "DAX 40", currency: "EUR", decimals: 2 },
      SHORT: { symbol: "SHORT", name: "Short History", currency: "USD", decimals: 2 },
      BROKEN: { symbol: "BROKEN", name: "Broken Feed", currency: "USD", decimals: 2 },
    };

    render(
      <WatchlistStrategyStatsView
        watchlists={WATCHLISTS}
        activeWatchlistId="wl-usd"
        onSelectWatchlist={onSelectWatchlist}
        strategyId="norm200_1s"
        strategyEnabled={true}
        params={DEFAULT_NORM200_PARAMS}
        onUpdateStrategyParams={onUpdateStrategyParams}
        getMeta={(sym) => metaMap[sym] ?? { symbol: sym, name: sym, currency: "USD", decimals: 2 }}
        candleCache={cache}
        refreshTick={0}
        onBackToChart={onBackToChart}
        onInspectSymbol={onInspectSymbol}
      />
    );

    expect(screen.getByTestId("watchlist-stats-kpi-strip")).toBeInTheDocument();
    expect(screen.getByTestId("watchlist-stats-row-US500")).toBeInTheDocument();
    expect(screen.getByTestId("watchlist-stats-row-US100")).toBeInTheDocument();
    expect(screen.queryByTestId("watchlist-stats-fx-badge")).not.toBeInTheDocument();

    const initialPnlText = screen.getByTestId("watchlist-kpi-net-pnl").textContent;

    // Exclude US100 -> global KPI updates and checkbox unchecks
    await user.click(screen.getByTestId("watchlist-stats-toggle-US100"));
    expect(screen.getByTestId("watchlist-stats-toggle-US100")).not.toBeChecked();
    expect(onInspectSymbol).not.toHaveBeenCalled();

    // Deselect all -> shows em-dash placeholder
    await user.click(screen.getByTestId("watchlist-stats-deselect-all"));
    expect(screen.getByTestId("watchlist-kpi-net-pnl")).toHaveTextContent("—");

    // Select all -> restores
    await user.click(screen.getByTestId("watchlist-stats-select-all"));
    expect(screen.getByTestId("watchlist-kpi-net-pnl")).toHaveTextContent(initialPnlText!);

    // Clicking a row jumps to chart
    await user.click(screen.getByTestId("watchlist-stats-row-US500"));
    expect(onInspectSymbol).toHaveBeenCalledWith("US500");

    // Back button works
    await user.click(screen.getByTestId("watchlist-stats-back-btn"));
    expect(onBackToChart).toHaveBeenCalledTimes(1);

    // Sort by Asset ascending
    await user.click(screen.getByTestId("watchlist-stats-sort-symbol"));
    const rows = screen.getAllByTestId(/^watchlist-stats-row-/);
    expect(rows[0]).toHaveAttribute("data-testid", "watchlist-stats-row-US100");
    expect(rows[1]).toHaveAttribute("data-testid", "watchlist-stats-row-US500");

    // Switch to All Watchlists -> deduplicated, NOMINAL badge, error + insufficient banners
    await user.selectOptions(screen.getByTestId("watchlist-stats-scope-select"), "__all__");
    await waitFor(() => {
      expect(screen.getByTestId("watchlist-stats-error-banner")).toBeInTheDocument();
    });
    expect(screen.getByTestId("watchlist-stats-insufficient-banner")).toBeInTheDocument();
    expect(screen.getByTestId("watchlist-stats-fx-badge")).toBeInTheDocument();
    expect(screen.getByTestId("watchlist-kpi-net-pnl").textContent).toContain("nom");
    // US500 appears once even though it's in 2 watchlists
    expect(screen.getAllByTestId("watchlist-stats-row-US500")).toHaveLength(1);

    // Empty watchlist renders empty state
    await user.selectOptions(screen.getByTestId("watchlist-stats-scope-select"), "wl-empty");
    expect(screen.getByTestId("watchlist-stats-empty")).toBeInTheDocument();
  });

  it("updates Buy/Trade allocation via inline edit", async () => {
    const user = userEvent.setup();
    const onUpdateStrategyParams = vi.fn();
    const cache = makeCache({ US500: makeCandles("US500", "USD", 260, 0.2) });

    render(
      <WatchlistStrategyStatsView
        watchlists={[WATCHLISTS[0]]}
        activeWatchlistId="wl-usd"
        onSelectWatchlist={vi.fn()}
        strategyId="norm200_1s"
        strategyEnabled={false}
        params={DEFAULT_NORM200_PARAMS}
        onUpdateStrategyParams={onUpdateStrategyParams}
        getMeta={(sym) => ({ symbol: sym, name: sym, currency: "USD", decimals: 2 })}
        candleCache={cache}
        refreshTick={0}
        onBackToChart={vi.fn()}
        onInspectSymbol={vi.fn()}
      />
    );

    await user.click(screen.getByTestId("watchlist-stats-alloc-btn"));
    const input = screen.getByTestId("watchlist-stats-alloc-input");
    await user.clear(input);
    await user.type(input, "500{Enter}");
    expect(onUpdateStrategyParams).toHaveBeenCalledWith({ allocation: 500 });
  });

  it("updates currency and NOMINAL badge when resolveMeta hydrates late after initial fallback scan", () => {
    const cache = makeCache({
      US500: makeCandles("US500", "USD", 260, 0.2),
      DE40: makeCandles("DE40", "USD", 260, 0.15),
    });

    const { rerender } = render(
      <WatchlistStrategyStatsView
        watchlists={[
          { id: "wl", name: "Mix", symbols: ["US500", "DE40"], isDefault: true },
        ]}
        activeWatchlistId="wl"
        onSelectWatchlist={vi.fn()}
        strategyId="norm200_1s"
        strategyEnabled={true}
        params={DEFAULT_NORM200_PARAMS}
        onUpdateStrategyParams={vi.fn()}
        getMeta={(sym) => ({ symbol: sym, name: sym, currency: "USD", decimals: 2 })}
        resolveMeta={() => null}
        candleCache={cache}
        refreshTick={0}
        onBackToChart={vi.fn()}
        onInspectSymbol={vi.fn()}
      />
    );

    expect(screen.queryByTestId("watchlist-stats-fx-badge")).not.toBeInTheDocument();

    rerender(
      <WatchlistStrategyStatsView
        watchlists={[
          { id: "wl", name: "Mix", symbols: ["US500", "DE40"], isDefault: true },
        ]}
        activeWatchlistId="wl"
        onSelectWatchlist={vi.fn()}
        strategyId="norm200_1s"
        strategyEnabled={true}
        params={DEFAULT_NORM200_PARAMS}
        onUpdateStrategyParams={vi.fn()}
        getMeta={(sym) => ({ symbol: sym, name: sym, currency: "USD", decimals: 2 })}
        resolveMeta={(sym) =>
          sym === "DE40"
            ? { symbol: "DE40", name: "DAX 40 Index", currency: "EUR", decimals: 2 }
            : { symbol: "US500", name: "S&P 500", currency: "USD", decimals: 2 }
        }
        candleCache={cache}
        refreshTick={0}
        onBackToChart={vi.fn()}
        onInspectSymbol={vi.fn()}
      />
    );

    expect(screen.getByTestId("watchlist-stats-fx-badge")).toBeInTheDocument();
    expect(screen.getByTestId("watchlist-stats-row-DE40")).toHaveTextContent("DAX 40 Index");
    expect(screen.getByTestId("watchlist-stats-row-DE40")).toHaveTextContent("EUR");
  });

  it("sorts multiple infinite profitFactor rows deterministically by symbol", async () => {
    const user = userEvent.setup();
    // Both series oscillate cleanly with strong uptrend -> likely infinite PF (0 losses)
    const cache = makeCache({
      ZZZ: makeCandles("ZZZ", "USD", 260, 0.5),
      AAA: makeCandles("AAA", "USD", 260, 0.5),
    });

    render(
      <WatchlistStrategyStatsView
        watchlists={[
          { id: "wl", name: "Tie", symbols: ["ZZZ", "AAA"], isDefault: true },
        ]}
        activeWatchlistId="wl"
        onSelectWatchlist={vi.fn()}
        strategyId="norm200_1s"
        strategyEnabled={true}
        params={DEFAULT_NORM200_PARAMS}
        onUpdateStrategyParams={vi.fn()}
        getMeta={(sym) => ({ symbol: sym, name: sym, currency: "USD", decimals: 2 })}
        candleCache={cache}
        refreshTick={0}
        onBackToChart={vi.fn()}
        onInspectSymbol={vi.fn()}
      />
    );

    await user.click(screen.getByTestId("watchlist-stats-sort-profitFactor"));
    const rows = screen.getAllByTestId(/^watchlist-stats-row-/);
    expect(rows[0]).toHaveAttribute("data-testid", "watchlist-stats-row-AAA");
    expect(rows[1]).toHaveAttribute("data-testid", "watchlist-stats-row-ZZZ");
  });

  it("toggles inclusion with Space on a focused row checkbox without jumping to the chart (desktop)", async () => {
    const user = userEvent.setup();
    const onInspectSymbol = vi.fn();

    const cache = makeCache({
      US500: makeCandles("US500", "USD", 260, 0.2),
      US100: makeCandles("US100", "USD", 260, 0.1),
    });

    render(
      <WatchlistStrategyStatsView
        watchlists={WATCHLISTS}
        activeWatchlistId="wl-usd"
        onSelectWatchlist={vi.fn()}
        strategyId="norm200_1s"
        strategyEnabled={true}
        params={DEFAULT_NORM200_PARAMS}
        onUpdateStrategyParams={vi.fn()}
        getMeta={(sym) => ({ symbol: sym, name: sym, currency: "USD", decimals: 2 })}
        candleCache={cache}
        refreshTick={0}
        onBackToChart={vi.fn()}
        onInspectSymbol={onInspectSymbol}
      />
    );

    const toggle = screen.getByTestId("watchlist-stats-toggle-US500");
    expect(toggle).toBeChecked();
    toggle.focus();
    await user.keyboard(" ");
    expect(toggle).not.toBeChecked();
    expect(onInspectSymbol).not.toHaveBeenCalled();

    // Keyboard activation on the row itself still jumps to the chart
    const row = screen.getByTestId("watchlist-stats-row-US500");
    row.focus();
    await user.keyboard("{Enter}");
    expect(onInspectSymbol).toHaveBeenCalledWith("US500");
  });

  it("renders grouped Watchlist + Market scope options, resolves market symbols, and updates title/empty copy", async () => {
    const user = userEvent.setup();
    const onSelectStatsScope = vi.fn();
    const onSelectWatchlist = vi.fn();
    const cache = makeCache({
      AAPL: makeCandles("AAPL", "USD", 260, 0.25),
      MSFT: makeCandles("MSFT", "USD", 260, 0.2),
      US500: makeCandles("US500", "USD", 260, 0.15),
    });

    const marketDirectoryItems = [
      {
        id: "tab:indices",
        section: "asset_classes" as const,
        shortCode: "Indices",
        label: "Global Indices",
        fullLabel: "Indices · Global Benchmarks",
        count: 1,
      },
      {
        id: "index:US500",
        section: "stocks_by_index" as const,
        shortCode: "US500",
        label: "S&P 500",
        fullLabel: "US500 · S&P 500",
        count: 2,
        country: "United States",
        indexSymbol: "US500",
      },
      {
        id: "tab:etfs",
        section: "asset_classes" as const,
        shortCode: "ETFs",
        label: "ETFs",
        fullLabel: "ETFs · Index & Sector",
        count: 0,
      },
    ];

    const resolveMarketSymbols = (id: string) => {
      if (id === "index:US500") return ["AAPL", "MSFT"];
      if (id === "tab:indices") return ["US500"];
      return [];
    };

    render(
      <WatchlistStrategyStatsView
        watchlists={[WATCHLISTS[0]]}
        activeWatchlistId="wl-usd"
        onSelectWatchlist={onSelectWatchlist}
        marketDirectoryItems={marketDirectoryItems}
        resolveMarketSymbols={resolveMarketSymbols}
        activeStatsScope="index:US500"
        onSelectStatsScope={onSelectStatsScope}
        strategyId="norm200_1s"
        strategyEnabled={false}
        params={DEFAULT_NORM200_PARAMS}
        onUpdateStrategyParams={vi.fn()}
        getMeta={(sym) => ({ symbol: sym, name: sym, currency: "USD", decimals: 2 })}
        candleCache={cache}
        refreshTick={0}
        onBackToChart={vi.fn()}
        onInspectSymbol={vi.fn()}
      />
    );

    expect(screen.getByRole("heading", { name: "Market Strategy Stats" })).toBeInTheDocument();
    expect(screen.getByTestId("watchlist-stats-row-AAPL")).toBeInTheDocument();
    expect(screen.getByTestId("watchlist-stats-row-MSFT")).toBeInTheDocument();
    expect(screen.getByTestId("watchlist-stats-cache-pill")).toHaveTextContent(/Cached · \d{4}-\d{2}-\d{2}/);
    expect(screen.getByTestId("watchlist-stats-refresh-btn")).toBeInTheDocument();
    expect(onSelectWatchlist).not.toHaveBeenCalled();

    const scopeSelect = screen.getByTestId("watchlist-stats-scope-select");
    expect(scopeSelect.querySelectorAll("optgroup")).toHaveLength(3);

    // Switch to empty market -> shows market-specific empty copy and hides cache pill
    await user.selectOptions(scopeSelect, "tab:etfs");
    expect(onSelectStatsScope).toHaveBeenCalledWith("tab:etfs");
    expect(screen.getByTestId("watchlist-stats-empty")).toHaveTextContent(
      "No assets in this market"
    );
    expect(screen.queryByTestId("watchlist-stats-cache-pill")).not.toBeInTheDocument();

    // Switch back to watchlist -> updates heading to Watchlist Strategy Stats
    await user.selectOptions(scopeSelect, "wl-usd");
    expect(onSelectStatsScope).toHaveBeenCalledWith("wl-usd");
    expect(onSelectWatchlist).toHaveBeenCalledWith("wl-usd");
    expect(screen.getByRole("heading", { name: "Watchlist Strategy Stats" })).toBeInTheDocument();
  });

  it("narrows index stats by active Watchlist Live Rule, honors exclusions, avoids backfill, toggles Full Index, resets on rule/index/watchlist changes, and handles 0-match empty state", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/v1/strategies/buy-hold-horizons/stream")) {
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        return new Response(
          JSON.stringify({
            type: "done",
            ready_count: 0,
            total_count: 7,
            symbols_count: body.symbols?.length ?? 0,
          }) + "\n",
          { status: 200, headers: { "Content-Type": "application/x-ndjson" } }
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      const catalog = [
        {
          symbol: "AAPL",
          name: "Apple Inc.",
          category: "US Equity",
          group: "stocks" as const,
          asset_class: "equity" as const,
          currency: "USD",
          decimals: 2,
          provider: "yahoo" as const,
          upstream_symbol: "AAPL",
          indices: ["US100"],
          market_cap: 3000,
        },
        {
          symbol: "SHORT",
          name: "Short Corp",
          category: "US Equity",
          group: "stocks" as const,
          asset_class: "equity" as const,
          currency: "USD",
          decimals: 2,
          provider: "yahoo" as const,
          upstream_symbol: "SHORT",
          indices: ["US100"],
          market_cap: 2500,
        },
        {
          symbol: "MSFT",
          name: "Microsoft Corp.",
          category: "US Equity",
          group: "stocks" as const,
          asset_class: "equity" as const,
          currency: "USD",
          decimals: 2,
          provider: "yahoo" as const,
          upstream_symbol: "MSFT",
          indices: ["US100"],
          market_cap: 2000,
        },
        {
          symbol: "NVDA",
          name: "NVIDIA Corp.",
          category: "US Equity",
          group: "stocks" as const,
          asset_class: "equity" as const,
          currency: "USD",
          decimals: 2,
          provider: "yahoo" as const,
          upstream_symbol: "NVDA",
          indices: ["US100"],
          market_cap: 1500,
        },
      ];

      const cache = makeCache({
        AAPL: makeCandles("AAPL", "USD", 260, 0.2),
        SHORT: makeCandles("SHORT", "USD", 50, 0.1),
        MSFT: makeCandles("MSFT", "USD", 260, 0.15),
        NVDA: makeCandles("NVDA", "USD", 260, 0.25),
      });

      const marketDirectoryItems = [
        {
          id: "index:US100",
          section: "stocks_by_index" as const,
          shortCode: "US100",
          label: "Nasdaq 100",
          fullLabel: "US100 · Nasdaq 100",
          count: 4,
          country: "United States",
          indexSymbol: "US100",
        },
      ];

      const baseWatchlists: PortfolioWatchlist[] = [
        {
          id: "wl-global",
          name: "Global",
          symbols: [],
          rules: [{ indexId: "US100", mode: "top_n", value: 2, excludedSymbols: [] }],
          isDefault: true,
        },
        {
          id: "wl-alt",
          name: "Alt",
          symbols: [],
          rules: [{ indexId: "US100", mode: "top_n", value: 3, excludedSymbols: ["MSFT"] }],
          isDefault: false,
        },
      ];

      const { rerender } = render(
        <WatchlistStrategyStatsView
          watchlists={baseWatchlists}
          activeWatchlistId="wl-global"
          onSelectWatchlist={vi.fn()}
          catalog={catalog}
          marketDirectoryItems={marketDirectoryItems}
          resolveMarketSymbols={(id) =>
            id === "index:US100" ? ["AAPL", "SHORT", "MSFT", "NVDA"] : []
          }
          activeStatsScope="index:US100"
          onSelectStatsScope={vi.fn()}
          strategyId="norm200_1s"
          strategyEnabled={true}
          params={DEFAULT_NORM200_PARAMS}
          onUpdateStrategyParams={vi.fn()}
          getMeta={(sym) => ({ symbol: sym, name: sym, currency: "USD", decimals: 2 })}
          candleCache={cache}
          refreshTick={0}
          onBackToChart={vi.fn()}
          onInspectSymbol={vi.fn()}
        />
      );

      // Top 2 = AAPL + SHORT (SHORT lacks 1D warmup -> NOT backfilled with MSFT!)
      expect(screen.getByTestId("watchlist-stats-live-rule-pill")).toHaveTextContent(
        "Top 2 (2/4) · Global"
      );
      expect(screen.getByTestId("watchlist-stats-row-AAPL")).toBeInTheDocument();
      expect(screen.getByTestId("watchlist-stats-row-SHORT")).toBeInTheDocument();
      expect(screen.queryByTestId("watchlist-stats-row-MSFT")).not.toBeInTheDocument();
      expect(screen.queryByTestId("watchlist-stats-row-NVDA")).not.toBeInTheDocument();
      expect(screen.getByTestId("watchlist-stats-insufficient-banner")).toHaveTextContent(
        "1 asset excluded from global metrics due to insufficient 1D history."
      );
      expect(screen.getByText(/1 of 1 eligible assets · Top 2 of 4/)).toBeInTheDocument();

      // Small slice (< 20 symbols) skips the bundle endpoint completely
      const bundleCalls = fetchMock.mock.calls.filter((c) =>
        String(c[0]).includes("/candles/bundle")
      );
      expect(bundleCalls).toHaveLength(0);

      // Wait for Multi-Horizon request and assert narrowed symbols payload
      await waitFor(() => {
        const horizonCall = fetchMock.mock.calls.find((c) =>
          String(c[0]).includes("/api/v1/strategies/buy-hold-horizons/stream")
        );
        expect(horizonCall).toBeDefined();
        const body = JSON.parse(String(horizonCall![1]?.body));
        expect(body.symbols).toEqual(["AAPL", "SHORT"]);
      });

      // Manual checkbox uncheck resets when switching target watchlist
      await user.click(screen.getByTestId("watchlist-stats-toggle-AAPL"));
      expect(screen.getByTestId("watchlist-stats-toggle-AAPL")).not.toBeChecked();

      // Toggle Full Index preview -> shows all 4 assets without removing the rule
      await user.click(screen.getByTestId("watchlist-stats-full-index-toggle"));
      expect(screen.getByTestId("watchlist-stats-row-MSFT")).toBeInTheDocument();
      expect(screen.getByTestId("watchlist-stats-row-NVDA")).toBeInTheDocument();
      expect(screen.getByTestId("watchlist-stats-live-rule-pill")).toHaveTextContent(
        "Full Index (4) · Global"
      );

      // Switching target watchlist resets Full Index preview & manual exclusions
      rerender(
        <WatchlistStrategyStatsView
          watchlists={baseWatchlists}
          activeWatchlistId="wl-alt"
          onSelectWatchlist={vi.fn()}
          catalog={catalog}
          marketDirectoryItems={marketDirectoryItems}
          resolveMarketSymbols={(id) =>
            id === "index:US100" ? ["AAPL", "SHORT", "MSFT", "NVDA"] : []
          }
          activeStatsScope="index:US100"
          onSelectStatsScope={vi.fn()}
          strategyId="norm200_1s"
          strategyEnabled={true}
          params={DEFAULT_NORM200_PARAMS}
          onUpdateStrategyParams={vi.fn()}
          getMeta={(sym) => ({ symbol: sym, name: sym, currency: "USD", decimals: 2 })}
          candleCache={cache}
          refreshTick={0}
          onBackToChart={vi.fn()}
          onInspectSymbol={vi.fn()}
        />
      );

      expect(screen.getByTestId("watchlist-stats-live-rule-pill")).toHaveTextContent(
        "Top 3 (2/4) · Alt(-1)"
      );
      expect(screen.getByTestId("watchlist-stats-toggle-AAPL")).toBeChecked();
      expect(screen.queryByTestId("watchlist-stats-row-MSFT")).not.toBeInTheDocument();
      expect(screen.queryByTestId("watchlist-stats-row-NVDA")).not.toBeInTheDocument();

      // 0-match Live Rule (all matched excluded) -> empty state + zero new Multi-Horizon calls
      const horizonCallsBeforeEmpty = fetchMock.mock.calls.filter((c) =>
        String(c[0]).includes("/api/v1/strategies/buy-hold-horizons/stream")
      ).length;

      rerender(
        <WatchlistStrategyStatsView
          watchlists={[
            {
              id: "wl-empty-rule",
              name: "EmptyRule",
              symbols: [],
              rules: [{ indexId: "US100", mode: "top_n", value: 2, excludedSymbols: ["AAPL", "SHORT"] }],
              isDefault: true,
            },
          ]}
          activeWatchlistId="wl-empty-rule"
          onSelectWatchlist={vi.fn()}
          catalog={catalog}
          marketDirectoryItems={marketDirectoryItems}
          resolveMarketSymbols={(id) =>
            id === "index:US100" ? ["AAPL", "SHORT", "MSFT", "NVDA"] : []
          }
          activeStatsScope="index:US100"
          onSelectStatsScope={vi.fn()}
          strategyId="norm200_1s"
          strategyEnabled={true}
          params={DEFAULT_NORM200_PARAMS}
          onUpdateStrategyParams={vi.fn()}
          getMeta={(sym) => ({ symbol: sym, name: sym, currency: "USD", decimals: 2 })}
          candleCache={cache}
          refreshTick={0}
          onBackToChart={vi.fn()}
          onInspectSymbol={vi.fn()}
        />
      );

      expect(screen.getByTestId("watchlist-stats-rule-empty-state")).toHaveTextContent(
        "0 assets matched by Live Rule (Top 2 · EmptyRule)"
      );
      const horizonCallsAfterEmpty = fetchMock.mock.calls.filter((c) =>
        String(c[0]).includes("/api/v1/strategies/buy-hold-horizons/stream")
      ).length;
      expect(horizonCallsAfterEmpty).toBe(horizonCallsBeforeEmpty);

      // Recovery button previews Full Index
      await user.click(screen.getByTestId("watchlist-stats-rule-empty-preview-btn"));
      expect(screen.getByTestId("watchlist-stats-row-AAPL")).toBeInTheDocument();
      expect(screen.getByTestId("watchlist-stats-row-NVDA")).toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
