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
});
