import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MOBILE_MEDIA_QUERY } from "../hooks/useIsMobile";
import type { RecentEntriesPayload, RecentEntryItem } from "../types/entries";
import type { CatalogInstrument } from "../types/market";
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

  function makeCatalogItem(
    symbol: string,
    indices: string[],
    market_cap: number | null,
    currency = "USD"
  ): CatalogInstrument {
    return {
      symbol,
      name: symbol,
      category: "Stocks",
      group: "stocks",
      asset_class: "equity",
      currency,
      decimals: 2,
      provider: "yahoo",
      upstream_symbol: symbol,
      default_pinned: false,
      curated: true,
      indices,
      market_cap,
    };
  }

  function buildMarketCapFixtures() {
    const us500Filler = Array.from({ length: 98 }, (_, i) =>
      makeCatalogItem(`US${i + 3}`, ["US500"], (98 - i) * 1e9, "USD")
    );
    const catalog: CatalogInstrument[] = [
      makeCatalogItem("AAPL", ["US500", "US100"], 5_000_000_000_000, "USD"),
      makeCatalogItem("MIDCO", ["US500"], 5_000_000_000, "USD"),
      ...us500Filler,
      makeCatalogItem("7203.T", ["NIKKEI225"], 41_921_640_660_992, "JPY"),
      makeCatalogItem("SMALLJP.T", ["NIKKEI225"], 200_000_000_000, "JPY"),
      makeCatalogItem("ITX.MC", ["IBEX35"], 184_000_000_000, "EUR"),
      makeCatalogItem("SAP.DE", ["DAX40"], 274_000_000_000, "EUR"),
    ];
    const entries: RecentEntryItem[] = [
      makeEntry({
        symbol: "7203.T",
        name: "Toyota Motor Corp.",
        indices: ["NIKKEI225"],
        currency: "JPY",
        market_cap: 41_921_640_660_992, // ~$272B
        windows: ["today", "3d", "1w", "2w"],
      }),
      makeEntry({
        symbol: "BTCUSD",
        name: "Bitcoin",
        group: "crypto",
        indices: [],
        currency: "USD",
        market_cap: null,
        windows: ["1w", "2w"],
      }),
      makeEntry({
        symbol: "AAPL",
        name: "Apple Inc.",
        indices: ["US500", "US100"],
        currency: "USD",
        market_cap: 5_000_000_000_000,
        windows: ["today", "3d", "1w", "2w"],
      }),
      makeEntry({
        symbol: "ITX.MC",
        name: "Inditex S.A.",
        indices: ["IBEX35"],
        currency: "EUR",
        market_cap: 184_000_000_000, // ~$199B
        windows: ["3d", "1w", "2w"],
      }),
      makeEntry({
        symbol: "MIDCO",
        name: "Mid Corp.",
        indices: ["US500"],
        currency: "USD",
        market_cap: 5_000_000_000,
        windows: ["2w"],
      }),
      makeEntry({
        symbol: "SMALLJP.T",
        name: "Small JP Corp.",
        indices: ["NIKKEI225"],
        currency: "JPY",
        market_cap: 200_000_000_000, // ~$1.3B
        windows: ["2w"],
      }),
    ];
    return { catalog, entries };
  }

  it("displays USD-equivalent Market Cap with native tooltip, index rank pill, and sorts cross-currency with nulls last", () => {
    const { catalog, entries } = buildMarketCapFixtures();
    render(
      <RecentEntriesView
        data={makePayload(entries)}
        catalog={catalog}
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

    const toyotaCapCell = screen.getByText("~$272B");
    expect(toyotaCapCell).toHaveAttribute(
      "title",
      "Native: 41.9T JPY (approx. USD)"
    );
    expect(screen.getByText("$5.00T")).toBeInTheDocument();
    expect(screen.getByText("US500 · #1")).toHaveAttribute(
      "title",
      "US500: #1 of 100 · US100: #1 of 1"
    );

    const sortBtn = screen.getByRole("button", { name: "Sort by Market Cap" });

    // Desc: AAPL ($5T) > Toyota (~$272B) > ITX.MC (~$199B) > MIDCO ($5B) > SMALLJP.T (~$1.3B) > BTCUSD (null last)
    fireEvent.click(sortBtn);
    let bodyRows = within(screen.getByTestId("entries-table")).getAllByRole("row").slice(1);
    expect(bodyRows.map((r) => r.textContent?.split(" ")[0])).toHaveLength(6);
    expect(bodyRows[0]).toHaveTextContent("AAPL");
    expect(bodyRows[1]).toHaveTextContent("7203.T");
    expect(bodyRows[2]).toHaveTextContent("ITX.MC");
    expect(bodyRows[5]).toHaveTextContent("BTCUSD");

    // Asc: SMALLJP.T (~$1.3B) first, AAPL ($5T) before BTCUSD (null STILL last)
    fireEvent.click(sortBtn);
    bodyRows = within(screen.getByTestId("entries-table")).getAllByRole("row").slice(1);
    expect(bodyRows[0]).toHaveTextContent("SMALLJP.T");
    expect(bodyRows[4]).toHaveTextContent("AAPL");
    expect(bodyRows[5]).toHaveTextContent("BTCUSD");

    // Cleared: back to original payload order (7203.T first)
    fireEvent.click(sortBtn);
    bodyRows = within(screen.getByTestId("entries-table")).getAllByRole("row").slice(1);
    expect(bodyRows[0]).toHaveTextContent("7203.T");
  });

  it("filters by Market Cap tier dropdown and updates KPI counts with Reset filters", () => {
    const { catalog, entries } = buildMarketCapFixtures();
    render(
      <RecentEntriesView
        data={makePayload(entries)}
        catalog={catalog}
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

    const mcapSelect = screen.getByLabelText("Market Cap");

    fireEvent.change(mcapSelect, { target: { value: "mega" } });
    expect(screen.getByTestId("entries-kpi-2w")).toHaveTextContent("2");
    expect(screen.getByText("AAPL")).toBeInTheDocument();
    expect(screen.getByText("7203.T")).toBeInTheDocument();
    expect(screen.queryByText("BTCUSD")).not.toBeInTheDocument();

    fireEvent.change(mcapSelect, { target: { value: "large" } });
    expect(screen.getByTestId("entries-kpi-2w")).toHaveTextContent("1");
    expect(screen.getByText("ITX.MC")).toBeInTheDocument();

    fireEvent.change(mcapSelect, { target: { value: "mid" } });
    expect(screen.getByText("MIDCO")).toBeInTheDocument();

    fireEvent.change(mcapSelect, { target: { value: "small" } });
    expect(screen.getByText("SMALLJP.T")).toBeInTheDocument();

    fireEvent.change(mcapSelect, { target: { value: "gte_100b" } });
    expect(screen.getByTestId("entries-kpi-2w")).toHaveTextContent("3");

    fireEvent.change(mcapSelect, { target: { value: "all" } });
    expect(screen.getByTestId("entries-kpi-2w")).toHaveTextContent("6");
  });

  it("filters by Top 1%, 3%, 5%, 10%, and 25% of indices and disables buttons without catalog", () => {
    const { catalog, entries } = buildMarketCapFixtures();
    const { rerender } = render(
      <RecentEntriesView
        data={makePayload(entries)}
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
    expect(screen.getByRole("button", { name: "Top 1%" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Top 25%" })).toBeDisabled();

    rerender(
      <RecentEntriesView
        data={makePayload(entries)}
        catalog={catalog}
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

    expect(screen.getByRole("button", { name: "Top 1%" })).not.toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Top 1%" }));
    // AAPL (#1/100 US500, #1/1 US100), 7203.T (#1/2 NIKKEI225), ITX.MC (#1/1 IBEX35), and BTCUSD (asset class passthrough)
    expect(screen.getByTestId("entries-kpi-2w")).toHaveTextContent("4");
    expect(screen.getByText("BTCUSD")).toBeInTheDocument();
    expect(screen.queryByText("MIDCO")).not.toBeInTheDocument();
    expect(screen.queryByText("SMALLJP.T")).not.toBeInTheDocument();

    // Scoped to US500 with Top 5% (cutoff 5 of 100): only AAPL passes
    fireEvent.change(screen.getByLabelText("Scope"), {
      target: { value: "index:US500" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Top 5%" }));
    expect(screen.getByTestId("entries-kpi-2w")).toHaveTextContent("1");
    expect(screen.getByText("AAPL")).toBeInTheDocument();
    expect(screen.queryByText("BTCUSD")).not.toBeInTheDocument();
  });

  it("renders collapsible By Index view with multi-index membership, asset classes, tier badge, empty toggle, and safe row actions", () => {
    const { catalog, entries } = buildMarketCapFixtures();
    const onInspectEntry = vi.fn();
    const onToggleWatchlist = vi.fn();

    render(
      <RecentEntriesView
        data={makePayload(entries)}
        catalog={catalog}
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

    fireEvent.click(screen.getByRole("button", { name: "By Index" }));
    expect(screen.getByTestId("entries-by-index")).toBeInTheDocument();

    // Active stock indices and asset class sections appear; empty DAX40 hidden behind toggle
    expect(screen.getByTestId("index-section-US500")).toBeInTheDocument();
    expect(screen.getByTestId("index-section-US100")).toBeInTheDocument();
    expect(screen.getByTestId("index-section-class-crypto")).toBeInTheDocument();
    expect(
      within(screen.getByTestId("index-section-class-crypto")).getByText("BTCUSD")
    ).toBeInTheDocument();
    expect(screen.queryByTestId("index-section-DAX40")).not.toBeInTheDocument();

    // Multi-index AAPL appears in BOTH US500 and US100
    expect(within(screen.getByTestId("index-section-US500")).getByText("AAPL")).toBeInTheDocument();
    expect(within(screen.getByTestId("index-section-US100")).getByText("AAPL")).toBeInTheDocument();

    // Apply Top 5% and verify tier badge updates while Crypto stays visible
    fireEvent.click(screen.getByRole("button", { name: "Top 5%" }));
    expect(screen.getByTestId("index-section-US500")).toHaveTextContent(
      "Top 5% · top 5 of 100"
    );
    expect(screen.getByTestId("index-section-class-crypto")).toBeInTheDocument();

    // Toggle collapse on US500
    const us500Toggle = within(screen.getByTestId("index-section-US500")).getByRole(
      "button",
      { name: /US500/ }
    );
    expect(us500Toggle).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(us500Toggle);
    expect(us500Toggle).toHaveAttribute("aria-expanded", "false");
    expect(within(screen.getByTestId("index-section-US500")).queryByText("AAPL")).not.toBeInTheDocument();

    // Reveal empty group (DAX40)
    fireEvent.click(screen.getByTestId("toggle-empty-indices"));
    expect(screen.getByTestId("index-section-DAX40")).toBeInTheDocument();
    expect(screen.getByTestId("toggle-empty-indices")).toHaveTextContent(/Hide empty groups/);

    // Watchlist button inside By Index does not trigger inspect
    const us100Section = screen.getByTestId("index-section-US100");
    fireEvent.click(
      within(us100Section).getByRole("button", { name: "Remove AAPL from watchlist" })
    );
    expect(onToggleWatchlist).toHaveBeenCalledWith("AAPL");
    expect(onInspectEntry).not.toHaveBeenCalled();

    // Row click triggers inspect
    const us100Rows = within(us100Section).getAllByRole("row").slice(1);
    fireEvent.click(us100Rows[0]);
    expect(onInspectEntry).toHaveBeenCalledWith("AAPL", "norm200_1s");

    // Empty state + Reset filters in By Index mode
    fireEvent.change(screen.getByLabelText("Search entries"), {
      target: { value: "zzzz-no-match" },
    });
    expect(screen.getByText(/No matching entries in this window/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reset filters" }));
    expect(screen.getByTestId("index-section-US500")).toBeInTheDocument();
  });

  it("shows all 5 Asset Classes with subtitles, catalog counts, count sorting, scope filtering, and custom fallback in By Index", () => {
    const makeAsset = (
      symbol: string,
      group: CatalogInstrument["group"],
      asset_class: CatalogInstrument["asset_class"]
    ): CatalogInstrument => ({
      symbol,
      name: symbol,
      category: group,
      group,
      asset_class,
      currency: "USD",
      decimals: 2,
      provider: "yahoo",
      upstream_symbol: symbol,
      default_pinned: false,
      curated: true,
      indices: [],
      market_cap: null,
    });

    const catalog: CatalogInstrument[] = [
      makeCatalogItem("AAPL", ["US500"], 5_000_000_000_000, "USD"),
      makeCatalogItem("MSFT", ["US500"], 4_000_000_000_000, "USD"),
      makeCatalogItem("NVDA", ["US500"], 3_000_000_000_000, "USD"),
      makeAsset("BTCUSD", "crypto", "crypto_spot"),
      makeAsset("ETHUSD", "crypto", "crypto_spot"),
      makeAsset("SOLUSD", "crypto", "crypto_spot"),
      makeAsset("QQQ", "etfs", "etf"),
      makeAsset("SPY", "etfs", "etf"),
      makeAsset("IBIT", "crypto_etfs", "etf"),
      makeAsset("XAUUSD", "commodities", "continuous_futures"),
      makeAsset("^GSPC", "indices", "equity_index"),
    ];

    const entries: RecentEntryItem[] = [
      makeEntry({
        symbol: "BTCUSD",
        name: "Bitcoin Spot",
        group: "crypto",
        indices: [],
        market_cap: null,
        windows: ["2w"],
      }),
      makeEntry({
        symbol: "ETHUSD",
        name: "Ethereum Spot",
        group: "crypto",
        indices: [],
        market_cap: null,
        windows: ["2w"],
      }),
      makeEntry({
        symbol: "SOLUSD",
        name: "Solana Spot",
        group: "crypto",
        indices: [],
        market_cap: null,
        windows: ["2w"],
      }),
      makeEntry({
        symbol: "QQQ",
        name: "Invesco QQQ",
        group: "etfs",
        indices: [],
        market_cap: null,
        windows: ["2w"],
      }),
      makeEntry({
        symbol: "AAPL",
        name: "Apple Inc.",
        group: "stocks",
        indices: ["US500"],
        market_cap: 5_000_000_000_000,
        windows: ["2w"],
      }),
      makeEntry({
        symbol: "MYCUSTOM",
        name: "Custom Symbol",
        group: null,
        indices: [],
        market_cap: null,
        curated: false,
        windows: ["2w"],
      }),
    ];

    render(
      <RecentEntriesView
        data={makePayload(entries)}
        catalog={catalog}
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

    // Crypto ETFs stays selectable in Scope dropdown even with 0 entries in window
    const scopeSelect = screen.getByLabelText("Scope");
    expect(within(scopeSelect).getByRole("option", { name: "Crypto ETFs" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "By Index" }));

    // Unified list sorted by matching entry count desc: Crypto (3) before US500 (1)
    const sectionTestIds = Array.from(
      screen.getByTestId("entries-by-index").querySelectorAll("[data-testid^='index-section-']")
    ).map((el) => el.getAttribute("data-testid"));
    expect(sectionTestIds[0]).toBe("index-section-class-crypto");
    expect(sectionTestIds).toContain("index-section-class-etfs");
    expect(sectionTestIds).toContain("index-section-US500");
    expect(sectionTestIds).toContain("index-section-custom");

    const cryptoSection = screen.getByTestId("index-section-class-crypto");
    expect(cryptoSection).toHaveTextContent("Crypto");
    expect(cryptoSection).toHaveTextContent("Spot Pairs");
    expect(cryptoSection).toHaveTextContent("All · 3");
    expect(cryptoSection).toHaveTextContent("3 entries");
    // Unranked asset class rows display em dash in Rank column
    const cryptoFirstRow = within(cryptoSection).getAllByRole("row")[1];
    expect(within(cryptoFirstRow).getAllByRole("cell")[0]).toHaveTextContent("—");

    // Empty Asset Classes (Global Indices, Commodities, Crypto ETFs) revealed behind toggle
    expect(screen.getByTestId("toggle-empty-indices")).toHaveTextContent("Show empty groups (3)");
    fireEvent.click(screen.getByTestId("toggle-empty-indices"));
    expect(screen.getByTestId("index-section-class-indices")).toHaveTextContent("Global Benchmarks");
    expect(screen.getByTestId("index-section-class-commodities")).toHaveTextContent("Futures");
    expect(screen.getByTestId("index-section-class-crypto_etfs")).toHaveTextContent("Spot ETPs");

    // Scope = class:crypto shows only Crypto
    fireEvent.change(scopeSelect, { target: { value: "class:crypto" } });
    expect(screen.getByTestId("index-section-class-crypto")).toBeInTheDocument();
    expect(screen.queryByTestId("index-section-US500")).not.toBeInTheDocument();
    expect(screen.queryByTestId("index-section-class-etfs")).not.toBeInTheDocument();
    expect(screen.queryByTestId("index-section-custom")).not.toBeInTheDocument();

    // Scope = class:crypto with no matches shows only Crypto in empty toggle (not stock indices)
    fireEvent.change(screen.getByLabelText("Search entries"), {
      target: { value: "no-match-xyz" },
    });
    expect(screen.getByTestId("toggle-empty-indices")).toHaveTextContent("Hide empty groups (1)");
    fireEvent.change(screen.getByLabelText("Search entries"), { target: { value: "" } });

    // Scope = class:crypto_etfs (0 entries) shows empty Crypto ETFs only
    fireEvent.change(scopeSelect, { target: { value: "class:crypto_etfs" } });
    expect(screen.getByText(/No matching entries in this window/)).toBeInTheDocument();
    expect(screen.getByTestId("index-section-class-crypto_etfs")).toBeInTheDocument();

    // Scope = class:stocks shows only Stock Indices
    fireEvent.change(scopeSelect, { target: { value: "class:stocks" } });
    expect(screen.getByTestId("index-section-US500")).toBeInTheDocument();
    expect(screen.queryByTestId("index-section-class-crypto")).not.toBeInTheDocument();

    // Scope = index:US500 shows only US500
    fireEvent.change(scopeSelect, { target: { value: "index:US500" } });
    expect(screen.getByTestId("index-section-US500")).toBeInTheDocument();
    expect(screen.queryByTestId("index-section-class-crypto")).not.toBeInTheDocument();
  });

  it("supports mobile sort selector and Market Cap display on cards and By Index view", () => {
    const { catalog, entries } = buildMarketCapFixtures();
    mockMobileViewport();
    render(
      <RecentEntriesView
        data={makePayload(entries)}
        catalog={catalog}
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

    const sortSelect = screen.getByLabelText("Sort entries");
    fireEvent.change(sortSelect, { target: { value: "market_cap:desc" } });
    let items = within(screen.getByTestId("entries-cards")).getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("AAPL");
    expect(items[0]).toHaveTextContent("$5.00T");
    expect(items[5]).toHaveTextContent("BTCUSD");

    fireEvent.change(sortSelect, { target: { value: "market_cap:asc" } });
    items = within(screen.getByTestId("entries-cards")).getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("SMALLJP.T");
    expect(items[5]).toHaveTextContent("BTCUSD");

    // Mobile By Index cards: Stock Index shows #1, Asset Class omits #rank prefix
    fireEvent.click(screen.getByRole("button", { name: "By Index" }));
    expect(screen.getByTestId("entries-by-index")).toBeInTheDocument();
    expect(within(screen.getByTestId("index-section-US500")).getByText("#1")).toBeInTheDocument();
    const mobileCrypto = screen.getByTestId("index-section-class-crypto");
    expect(within(mobileCrypto).getByText("BTCUSD")).toBeInTheDocument();
    expect(within(mobileCrypto).queryByText(/^#\d+$/)).not.toBeInTheDocument();
  });
});
