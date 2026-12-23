import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_NORM200_PARAMS } from "../strategies/types";
import type { CandlesResponse } from "../types/market";
import type { PortfolioWatchlist } from "../types/portfolio";
import type { SharedCandleCache } from "../hooks/useCandleCache";
import { WatchlistStrategyStatsView } from "./WatchlistStrategyStatsView";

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
  { id: "wl-mixed", name: "Global Mix", symbols: ["US500", "US100", "SHORT", "BROKEN"], isDefault: true },
];

describe("WatchlistStrategyStatsView mobile redesign (Phase 2 PR B)", () => {
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query === "(max-width: 767px)",
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
  });

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
  });

  it("renders unique mobile cards instead of desktop table, supports sort select + isolated 44px toggle, and uses text-base 44px inputs", async () => {
    const user = userEvent.setup();
    const onInspectSymbol = vi.fn();

    const cache = makeCache({
      US500: makeCandles("US500", "USD", 260, 0.2),
      US100: makeCandles("US100", "USD", 260, 0.1),
      SHORT: makeCandles("SHORT", "USD", 50, 0.1),
      BROKEN: new Error("504 timeout"),
    });

    render(
      <WatchlistStrategyStatsView
        watchlists={WATCHLISTS}
        activeWatchlistId="wl-mixed"
        onSelectWatchlist={vi.fn()}
        strategyId="norm200_1s"
        strategyEnabled={true}
        params={DEFAULT_NORM200_PARAMS}
        onUpdateStrategyParams={vi.fn()}
        getMeta={(sym) => ({ symbol: sym, name: `${sym} Asset`, currency: "USD", decimals: 2 })}
        candleCache={cache}
        refreshTick={0}
        onBackToChart={vi.fn()}
        onInspectSymbol={onInspectSymbol}
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId("watchlist-stats-row-US500")).toBeTruthy();
      expect(screen.getByTestId("watchlist-stats-row-US100")).toBeTruthy();
      expect(screen.getByTestId("watchlist-stats-row-SHORT")).toBeTruthy();
      expect(screen.getByTestId("watchlist-stats-row-BROKEN")).toBeTruthy();
    });

    // Mobile cards rendered; desktop table NOT mounted (no duplicate data-testids)
    expect(screen.getByTestId("watchlist-stats-mobile-cards")).toBeTruthy();
    expect(screen.queryByRole("columnheader", { name: /Net PnL/i })).toBeNull();
    expect(screen.getAllByTestId("watchlist-stats-row-US500")).toHaveLength(1);
    expect(screen.getAllByTestId("watchlist-stats-toggle-US500")).toHaveLength(1);

    // Header / input ergonomics (no iOS zoom + 44px touch targets)
    const backBtn = screen.getByTestId("watchlist-stats-back-btn");
    expect(backBtn.className).toContain("min-h-[44px]");

    const scopeSelect = screen.getByTestId("watchlist-stats-scope-select");
    expect(scopeSelect.className).toContain("text-base");
    expect(scopeSelect.className).toContain("min-h-[44px]");

    const filterInput = screen.getByTestId("watchlist-stats-filter-input");
    expect(filterInput.className).toContain("text-base");
    expect(filterInput.className).toContain("min-h-[44px]");

    const exportBtn = screen.getByTestId("watchlist-stats-export-csv");
    expect(exportBtn.className).toContain("min-h-[44px]");

    const retryBtn = screen.getByTestId("watchlist-stats-retry-btn");
    expect(retryBtn.className).toContain("min-h-[44px]");

    // Isolated 44px checkbox toggle does NOT trigger onInspectSymbol (mouse or keyboard)
    const toggle = screen.getByTestId("watchlist-stats-toggle-US500") as HTMLInputElement;
    expect(toggle.parentElement?.className).toContain("min-w-[44px]");
    expect(toggle.parentElement?.className).toContain("min-h-[44px]");
    expect(toggle.checked).toBe(true);
    await user.click(toggle);
    expect(toggle.checked).toBe(false);
    expect(onInspectSymbol).not.toHaveBeenCalled();

    toggle.focus();
    await user.keyboard(" ");
    expect(toggle.checked).toBe(true);
    expect(onInspectSymbol).not.toHaveBeenCalled();

    // Tapping the card itself DOES trigger onInspectSymbol
    await user.click(screen.getByTestId("watchlist-stats-row-US500"));
    expect(onInspectSymbol).toHaveBeenCalledWith("US500");

    // Mobile sort select + direction toggle
    const sortSelect = screen.getByTestId("watchlist-stats-sort-select") as HTMLSelectElement;
    expect(sortSelect.className).toContain("text-base");
    expect(sortSelect.className).toContain("min-h-[44px]");
    fireEvent.change(sortSelect, { target: { value: "symbol" } });
    expect(sortSelect.value).toBe("symbol");

    const sortDirBtn = screen.getByTestId("watchlist-stats-sort-dir");
    expect(sortDirBtn.className).toContain("min-w-[44px]");
    expect(sortDirBtn.className).toContain("min-h-[44px]");
    const prevRows = screen.getAllByTestId(/^watchlist-stats-row-/).map((el) => el.getAttribute("data-testid"));
    await user.click(sortDirBtn);
    const nextRows = screen.getAllByTestId(/^watchlist-stats-row-/).map((el) => el.getAttribute("data-testid"));
    expect(nextRows).toEqual([...prevRows].reverse());
  });

  it("paginates mobile cards by 50 items for large markets and expands on Show more / Show all", async () => {
    const user = userEvent.setup();
    const symbols = Array.from({ length: 120 }, (_, i) => `SYM${String(i + 1).padStart(3, "0")}`);
    const candleMap: Record<string, CandlesResponse> = {};
    for (const sym of symbols) {
      candleMap[sym] = makeCandles(sym, "USD", 260, 0.1);
    }
    const cache = makeCache(candleMap);

    render(
      <WatchlistStrategyStatsView
        watchlists={[{ id: "wl-1", name: "Default", symbols: ["US500"], isDefault: true }]}
        activeWatchlistId="wl-1"
        onSelectWatchlist={vi.fn()}
        marketDirectoryItems={[
          {
            id: "index:US500",
            section: "stocks_by_index",
            shortCode: "US500",
            label: "S&P 500",
            fullLabel: "US500 · S&P 500",
            count: symbols.length,
            indexSymbol: "US500",
          },
        ]}
        resolveMarketSymbols={() => symbols}
        activeStatsScope="index:US500"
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

    await waitFor(() => {
      expect(screen.getByTestId("watchlist-stats-mobile-pagination")).toBeInTheDocument();
    });

    expect(screen.getAllByTestId(/^watchlist-stats-row-/)).toHaveLength(50);
    expect(screen.getByTestId("watchlist-stats-mobile-pagination")).toHaveTextContent(
      "Showing 50 of 120 assets"
    );

    await user.click(screen.getByTestId("watchlist-stats-mobile-show-more"));
    expect(screen.getAllByTestId(/^watchlist-stats-row-/)).toHaveLength(100);

    await user.click(screen.getByTestId("watchlist-stats-mobile-show-all"));
    expect(screen.getAllByTestId(/^watchlist-stats-row-/)).toHaveLength(120);
    expect(screen.queryByTestId("watchlist-stats-mobile-pagination")).not.toBeInTheDocument();
  });

  it("renders 44px mobile Live Rule pill and opens Markets sheet for that index when tapped", async () => {
    const user = userEvent.setup();
    const onOpenMobileRuleIndex = vi.fn();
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
        market_cap: 2500,
      },
    ];
    const cache = makeCache({
      AAPL: makeCandles("AAPL", "USD", 260, 0.2),
      MSFT: makeCandles("MSFT", "USD", 260, 0.15),
    });

    render(
      <WatchlistStrategyStatsView
        watchlists={[
          {
            id: "wl-global",
            name: "Global",
            symbols: [],
            rules: [{ indexId: "US100", mode: "top_n", value: 1, excludedSymbols: [] }],
            isDefault: true,
          },
        ]}
        activeWatchlistId="wl-global"
        onSelectWatchlist={vi.fn()}
        catalog={catalog}
        marketDirectoryItems={[
          {
            id: "index:US100",
            section: "stocks_by_index",
            shortCode: "US100",
            label: "Nasdaq 100",
            fullLabel: "US100 · Nasdaq 100",
            count: 2,
            indexSymbol: "US100",
          },
        ]}
        resolveMarketSymbols={() => ["AAPL", "MSFT"]}
        activeStatsScope="index:US100"
        isMobile={true}
        onOpenMobileRuleIndex={onOpenMobileRuleIndex}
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

    const editBtn = screen.getByTestId("watchlist-stats-live-rule-edit-btn");
    const toggleBtn = screen.getByTestId("watchlist-stats-full-index-toggle");
    expect(editBtn.className).toContain("min-h-[44px]");
    expect(toggleBtn.className).toContain("min-h-[44px]");
    expect(editBtn).toHaveTextContent("Top 1 (1/2) · Global");

    await user.click(editBtn);
    expect(onOpenMobileRuleIndex).toHaveBeenCalledWith("US100");
  });
});
