import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MOBILE_MEDIA_QUERY } from "../hooks/useIsMobile";
import type { RecentEntriesPayload, RecentEntryItem } from "../types/entries";
import { RecentEntriesView } from "./RecentEntriesView";

function makeEntry(overrides: Partial<RecentEntryItem>): RecentEntryItem {
  return {
    symbol: "AAPL",
    name: "Apple Inc.",
    group: "stocks",
    category: "Stocks",
    indices: ["US500"],
    currency: "USD",
    decimals: 2,
    market_cap: 3_000_000_000_000,
    curated: true,
    strategy_id: "norm200_1s",
    entry_kind: "executed",
    signal_date: "2026-12-26",
    entry_date: "2026-12-27",
    entry_price: 200,
    current_price: 210,
    return_since_entry_pct: 5,
    trade_status: "open",
    exit_date: null,
    exit_price: null,
    z_score: -1.1,
    norm_value: 0.94,
    last_closed_date: "2026-12-27",
    age_calendar_days: 0,
    windows: ["today", "3d", "1w", "2w"],
    earliest_window: "today",
    ...overrides,
  };
}

function makePayload(entries: RecentEntryItem[], extra: Partial<RecentEntriesPayload> = {}): RecentEntriesPayload {
  return {
    as_of_date: "2026-12-27",
    built_at: "2026-12-28T10:00:00Z",
    cached: false,
    scanned_count: 1648,
    missing_data_count: 0,
    total_universe_count: 1648,
    strategies: [
      {
        strategy_id: "norm200_1s",
        name: "Norm200 ±1σ Mean Reversion",
        short_name: "Norm200 1σ",
      },
      {
        strategy_id: "other_strat",
        name: "Other Strategy",
        short_name: "Other",
      },
    ],
    counts: {
      by_window: { today: 1, "3d": 2, "1w": 3, "2w": 4 },
      by_strategy: { norm200_1s: 3, other_strat: 1 },
      total_entries: entries.length,
      unique_assets: entries.length,
    },
    entries,
    ...extra,
  };
}

const SAMPLE_ENTRIES: RecentEntryItem[] = [
  makeEntry({
    symbol: "AAPL",
    name: "Apple Inc.",
    entry_kind: "signal",
    trade_status: "signal_pending",
    entry_date: null,
    entry_price: null,
    return_since_entry_pct: null,
    windows: ["today", "3d", "1w", "2w"],
    earliest_window: "today",
  }),
  makeEntry({
    symbol: "MSFT",
    name: "Microsoft Corp.",
    group: "stocks",
    indices: ["US500", "US100"],
    entry_date: "2026-12-25",
    entry_price: 400,
    current_price: 420,
    return_since_entry_pct: 5,
    trade_status: "open",
    windows: ["3d", "1w", "2w"],
    earliest_window: "3d",
  }),
  makeEntry({
    symbol: "BTCUSD",
    name: "Bitcoin",
    group: "crypto",
    indices: [],
    entry_date: "2026-12-21",
    entry_price: 90000,
    current_price: 95400,
    return_since_entry_pct: 6,
    trade_status: "closed_tp",
    strategy_id: "other_strat",
    windows: ["1w", "2w"],
    earliest_window: "1w",
  }),
  makeEntry({
    symbol: "SAN.MC",
    name: "Banco Santander",
    group: "stocks",
    indices: ["IBEX35"],
    entry_date: "2026-12-16",
    entry_price: 5,
    current_price: 4.5,
    return_since_entry_pct: -10,
    trade_status: "closed_sl",
    windows: ["2w"],
    earliest_window: "2w",
  }),
];

describe("RecentEntriesView", () => {
  const originalMatchMedia = window.matchMedia;

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
    vi.restoreAllMocks();
  });

  function mockMobileViewport() {
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query === MOBILE_MEDIA_QUERY,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
  }

  it("renders loading skeleton and progress bar when loading without data", () => {
    render(
      <RecentEntriesView
        data={null}
        loading={true}
        progress={{ loaded: 500, total: 1000 }}
        error={null}
        onRefresh={vi.fn()}
        onRetry={vi.fn()}
        watchlists={[]}
        defaultWatchlistSymbols={new Set()}
        onToggleWatchlist={vi.fn()}
        onInspectEntry={vi.fn()}
      />
    );

    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "50");
    expect(screen.getByTestId("entries-skeleton")).toBeInTheDocument();
  });

  it("hides progress bar during fast snapshot load when progress is null", () => {
    render(
      <RecentEntriesView
        data={null}
        loading={true}
        progress={null}
        error={null}
        onRefresh={vi.fn()}
        onRetry={vi.fn()}
        watchlists={[]}
        defaultWatchlistSymbols={new Set()}
        onToggleWatchlist={vi.fn()}
        onInspectEntry={vi.fn()}
      />
    );

    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(screen.getByTestId("entries-skeleton")).toBeInTheDocument();
  });

  it("shows freshness pill and keeps rows visible while refreshing", () => {
    const payload = makePayload(SAMPLE_ENTRIES);
    render(
      <RecentEntriesView
        data={payload}
        loading={false}
        refreshing={true}
        cacheSource="indexeddb"
        progress={null}
        error={null}
        onRefresh={vi.fn()}
        onRetry={vi.fn()}
        watchlists={[]}
        defaultWatchlistSymbols={new Set()}
        onToggleWatchlist={vi.fn()}
        onInspectEntry={vi.fn()}
      />
    );

    expect(screen.getByTestId("entries-freshness-pill")).toHaveTextContent(
      "As of 2026-12-27 · Updated 10:00 UTC"
    );
    expect(screen.getByTestId("entries-table")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh" })).toBeDisabled();
  });

  it("filters by KPI window, strategy, scope, type, and search, and supports reset", () => {
    render(
      <RecentEntriesView
        data={makePayload(SAMPLE_ENTRIES)}
        loading={false}
        progress={null}
        error={null}
        onRefresh={vi.fn()}
        onRetry={vi.fn()}
        watchlists={[{ id: "wl1", name: "Core Tech", symbols: ["AAPL", "MSFT"] }]}
        defaultWatchlistSymbols={new Set(["AAPL"])}
        onToggleWatchlist={vi.fn()}
        onInspectEntry={vi.fn()}
      />
    );

    expect(screen.getByTestId("entries-kpi-today")).toHaveTextContent("1");
    expect(screen.getByTestId("entries-kpi-3d")).toHaveTextContent("2");
    expect(screen.getByTestId("entries-kpi-1w")).toHaveTextContent("3");
    expect(screen.getByTestId("entries-kpi-2w")).toHaveTextContent("4");

    fireEvent.click(screen.getByTestId("entries-kpi-today"));
    expect(within(screen.getByTestId("entries-table")).getAllByRole("row")).toHaveLength(2);
    expect(screen.getByText("Entry signal")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("entries-kpi-2w"));

    // Scope filter: My Watchlists
    fireEvent.change(screen.getByLabelText("Scope"), { target: { value: "wl:wl1" } });
    expect(within(screen.getByTestId("entries-table")).getAllByRole("row")).toHaveLength(3);

    // Scope filter: Asset Classes
    fireEvent.change(screen.getByLabelText("Scope"), { target: { value: "class:crypto" } });
    expect(within(screen.getByTestId("entries-table")).getAllByRole("row")).toHaveLength(2);

    // Scope filter: Stock Indices
    fireEvent.change(screen.getByLabelText("Scope"), { target: { value: "index:IBEX35" } });
    expect(screen.getByText("SAN.MC")).toBeInTheDocument();

    // Reset scope and filter by Strategy
    fireEvent.change(screen.getByLabelText("Scope"), { target: { value: "all" } });
    fireEvent.click(screen.getByRole("button", { name: "Other" }));
    expect(screen.getByText("BTCUSD")).toBeInTheDocument();
    expect(screen.queryByText("AAPL")).not.toBeInTheDocument();

    // Type filter -> Closed
    fireEvent.click(screen.getByRole("button", { name: "Closed" }));
    expect(screen.getByText("BTCUSD")).toBeInTheDocument();

    // Search -> empty state & Reset filters
    fireEvent.change(screen.getByLabelText("Search entries"), {
      target: { value: "zzzz" },
    });
    expect(screen.getByText(/No entries in this window/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reset filters" }));
    expect(within(screen.getByTestId("entries-table")).getAllByRole("row")).toHaveLength(5);
  });

  it("sorts columns (desc -> asc -> cleared), inspects rows, and stops propagation on watchlist toggle", () => {
    const onInspectEntry = vi.fn();
    const onToggleWatchlist = vi.fn();

    render(
      <RecentEntriesView
        data={makePayload(SAMPLE_ENTRIES)}
        loading={false}
        progress={null}
        error={null}
        onRefresh={vi.fn()}
        onRetry={vi.fn()}
        watchlists={[]}
        defaultWatchlistSymbols={new Set(["AAPL"])}
        onToggleWatchlist={onToggleWatchlist}
        onInspectEntry={onInspectEntry}
      />
    );

    const sortBtn = screen.getByRole("button", { name: "Sort by % Since Entry" });
    fireEvent.click(sortBtn); // desc: BTCUSD (+6%) first
    let rows = within(screen.getByTestId("entries-table")).getAllByRole("row").slice(1);
    expect(rows[0]).toHaveTextContent("BTCUSD");

    fireEvent.click(sortBtn); // asc: AAPL (null -> -Infinity) first
    rows = within(screen.getByTestId("entries-table")).getAllByRole("row").slice(1);
    expect(rows[0]).toHaveTextContent("AAPL");

    fireEvent.click(sortBtn); // cleared: back to input order
    rows = within(screen.getByTestId("entries-table")).getAllByRole("row").slice(1);
    expect(rows[0]).toHaveTextContent("AAPL");

    // Watchlist button must NOT trigger row inspect
    fireEvent.click(screen.getByRole("button", { name: "Remove AAPL from watchlist" }));
    expect(onToggleWatchlist).toHaveBeenCalledWith("AAPL");
    expect(onInspectEntry).not.toHaveBeenCalled();

    // Row click triggers inspect with symbol and strategy_id
    fireEvent.click(rows[1]);
    expect(onInspectEntry).toHaveBeenCalledWith("MSFT", "norm200_1s");
    onInspectEntry.mockClear();

    // Enter keydown bubbling from the nested watchlist button must not inspect the row
    fireEvent.keyDown(screen.getByRole("button", { name: "Remove AAPL from watchlist" }), {
      key: "Enter",
    });
    expect(onInspectEntry).not.toHaveBeenCalled();

    // Enter on the row itself still inspects
    fireEvent.keyDown(rows[1], { key: "Enter" });
    expect(onInspectEntry).toHaveBeenCalledWith("MSFT", "norm200_1s");
  });

  it("renders error panel on initial failure and inline alert banner on refresh failure", () => {
    const onRetry = vi.fn();
    const { rerender } = render(
      <RecentEntriesView
        data={null}
        loading={false}
        progress={null}
        error="Initial scan failed"
        onRefresh={vi.fn()}
        onRetry={onRetry}
        watchlists={[]}
        defaultWatchlistSymbols={new Set()}
        onToggleWatchlist={vi.fn()}
        onInspectEntry={vi.fn()}
      />
    );

    expect(screen.getByRole("alert")).toHaveTextContent("Initial scan failed");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledTimes(1);

    rerender(
      <RecentEntriesView
        data={makePayload(SAMPLE_ENTRIES)}
        loading={false}
        progress={null}
        error="Refresh failed"
        onRefresh={vi.fn()}
        onRetry={onRetry}
        watchlists={[]}
        defaultWatchlistSymbols={new Set()}
        onToggleWatchlist={vi.fn()}
        onInspectEntry={vi.fn()}
      />
    );

    expect(screen.getByRole("alert")).toHaveTextContent("Refresh failed");
    expect(screen.getByTestId("entries-table")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledTimes(2);
  });

  it("renders mobile cards, paginates >50 rows, exports CSV, and shows missing data notice", () => {
    const createObjectURL = vi.fn(() => "blob:mock-url");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL,
      revokeObjectURL,
    });
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    const many = Array.from({ length: 55 }, (_, i) =>
      makeEntry({
        symbol: `SYM${i}`,
        name: `Asset ${i}`,
        signal_date: "2026-12-26",
      })
    );

    mockMobileViewport();
    render(
      <RecentEntriesView
        data={makePayload(many, { missing_data_count: 3 })}
        loading={false}
        progress={null}
        error={null}
        onRefresh={vi.fn()}
        onRetry={vi.fn()}
        watchlists={[]}
        defaultWatchlistSymbols={new Set()}
        onToggleWatchlist={vi.fn()}
        onInspectEntry={vi.fn()}
      />
    );

    const cards = screen.getByTestId("entries-cards");
    expect(within(cards).getAllByRole("listitem")).toHaveLength(50);
    expect(screen.getByText(/3 assets had no stored daily history/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Show more (5 remaining)" }));
    expect(within(cards).getAllByRole("listitem")).toHaveLength(55);

    fireEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock-url");
  });
});
