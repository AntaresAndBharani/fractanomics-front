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

    // Reset scope and filter by Strategy via column filter popover (top switch removed)
    fireEvent.change(screen.getByLabelText("Scope"), { target: { value: "all" } });
    fireEvent.click(screen.getByTestId("col-filter-strategy"));
    fireEvent.click(within(screen.getByRole("dialog")).getByText("Other"));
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

  it("omits the Table/By Index toggle and renders a unified table with a dedicated Index column, overflow tooltip, and Index sorting", () => {
    const { catalog, entries } = buildMarketCapFixtures();
    const extraCatalog: CatalogInstrument[] = [
      ...catalog,
      makeCatalogItem("AAPL", ["US30"], 5_000_000_000_000, "USD"),
      {
        symbol: "IBIT",
        name: "iShares Bitcoin Trust",
        category: "crypto_etfs",
        group: "crypto_etfs",
        asset_class: "etf",
        currency: "USD",
        decimals: 2,
        provider: "yahoo",
        upstream_symbol: "IBIT",
        default_pinned: false,
        curated: true,
        indices: [],
        market_cap: null,
      },
    ];
    const updatedEntries = entries.map((e) =>
      e.symbol === "AAPL" ? { ...e, indices: ["US500", "US100", "US30"] } : e
    );

    render(
      <RecentEntriesView
        data={makePayload(updatedEntries)}
        catalog={extraCatalog}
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

    expect(screen.queryByRole("button", { name: "By Index" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Table" })).not.toBeInTheDocument();

    const table = screen.getByTestId("entries-table");
    const headers = within(table).getAllByRole("columnheader");
    expect(headers[0]).toHaveTextContent("Index");
    expect(headers[1]).toHaveTextContent("Asset");

    // Multi-index AAPL renders 2 inline badges + "+1" overflow badge with full tooltip
    expect(within(table).getByText("+1")).toHaveAttribute(
      "title",
      expect.stringContaining("US30:")
    );
    // Asset class row renders canonical badge in Index column
    expect(within(table).getByText("Crypto")).toBeInTheDocument();
    // Scope dropdown still includes Crypto ETFs option
    expect(
      within(screen.getByLabelText("Scope")).getByRole("option", { name: "Crypto ETFs" })
    ).toBeInTheDocument();

    // Sort by Index: desc (asset class first), asc (stock index first), cleared
    const sortIndexBtn = screen.getByRole("button", { name: "Sort by Index" });
    fireEvent.click(sortIndexBtn);
    let bodyRows = within(table).getAllByRole("row").slice(1);
    expect(bodyRows[0]).toHaveTextContent("BTCUSD");

    fireEvent.click(sortIndexBtn);
    bodyRows = within(table).getAllByRole("row").slice(1);
    expect(bodyRows[0]).toHaveTextContent("ITX.MC"); // IBEX35 comes before NIKKEI225/US500
    expect(bodyRows[bodyRows.length - 1]).toHaveTextContent("BTCUSD");
  });

  it("supports collapsible Level-2 multichoice column filters (discrete checklists, numeric buckets, KPI sync, chips, and reset)", () => {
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

    // Level-2 bar starts expanded and can collapse/re-expand
    expect(screen.getByTestId("entries-column-filters")).toBeInTheDocument();
    const toggleBtn = screen.getByTestId("toggle-column-filters");
    expect(toggleBtn).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(toggleBtn);
    expect(screen.queryByTestId("entries-column-filters")).not.toBeInTheDocument();
    fireEvent.click(toggleBtn);
    expect(screen.getByTestId("entries-column-filters")).toBeInTheDocument();

    // Discrete multichoice Index filter: select US100 + Crypto -> AAPL and BTCUSD (2 rows)
    fireEvent.click(screen.getByTestId("col-filter-index"));
    const indexPopover = screen.getByTestId("col-filter-popover-index");
    fireEvent.click(within(indexPopover).getByRole("button", { name: /US100/ }));
    fireEvent.click(within(indexPopover).getByRole("button", { name: /Crypto/ }));
    expect(screen.getByTestId("entries-kpi-2w")).toHaveTextContent("2");
    expect(within(screen.getByTestId("entries-table")).getByText("AAPL")).toBeInTheDocument();
    expect(within(screen.getByTestId("entries-table")).getByText("BTCUSD")).toBeInTheDocument();
    expect(within(screen.getByTestId("entries-table")).queryByText("ITX.MC")).not.toBeInTheDocument();

    // Escape closes popover
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("col-filter-popover-index")).not.toBeInTheDocument();

    // Active chip strip appears and clears Index column filter
    const chipStrip = screen.getByTestId("entries-active-column-chips");
    expect(chipStrip).toHaveTextContent("Index:");
    fireEvent.click(within(chipStrip).getByRole("button", { name: "Clear Index filter" }));
    expect(screen.getByTestId("entries-kpi-2w")).toHaveTextContent("6");

    // Discrete searchable Asset filter + Select matching
    fireEvent.click(screen.getByTestId("col-filter-asset"));
    const assetPopover = screen.getByTestId("col-filter-popover-asset");
    fireEvent.change(within(assetPopover).getByLabelText("Search Asset values"), {
      target: { value: "7203" },
    });
    fireEvent.click(within(assetPopover).getByRole("button", { name: "Select matching" }));
    expect(screen.getByTestId("entries-kpi-2w")).toHaveTextContent("1");
    expect(within(screen.getByTestId("entries-table")).getByText("7203.T")).toBeInTheDocument();
    fireEvent.click(within(assetPopover).getByRole("button", { name: "Clear" }));
    expect(screen.getByTestId("entries-kpi-2w")).toHaveTextContent("6");

    // Close asset popover, then test numeric bucket filter on Market Cap (Mega + No cap)
    fireEvent.click(within(assetPopover).getByRole("button", { name: "Close Asset filter" }));
    fireEvent.click(screen.getByTestId("col-filter-market_cap"));
    const mcapPopover = screen.getByTestId("col-filter-popover-market_cap");
    fireEvent.click(within(mcapPopover).getByRole("button", { name: /Mega/ }));
    fireEvent.click(within(mcapPopover).getByRole("button", { name: /No cap/ }));
    expect(screen.getByTestId("entries-kpi-2w")).toHaveTextContent("3"); // AAPL, 7203.T, BTCUSD

    // Combine with % Since Entry bucket filter that yields 0 matches -> empty state + Reset filters
    fireEvent.click(within(mcapPopover).getByRole("button", { name: "Close Market Cap filter" }));
    fireEvent.click(screen.getByTestId("col-filter-return"));
    const returnPopover = screen.getByTestId("col-filter-popover-return");
    fireEvent.click(within(returnPopover).getByRole("button", { name: /< -5%/ }));
    expect(screen.getByText(/No entries in this window for the current filters/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reset filters" }));
    expect(screen.getByTestId("entries-kpi-2w")).toHaveTextContent("6");
    expect(screen.queryByTestId("entries-active-column-chips")).not.toBeInTheDocument();
  });

  it("supports mobile sort selector (including Index), Market Cap display, Index badges on cards, and bottom-sheet column filter", () => {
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
    expect(items[0]).toHaveTextContent("US500 · #1");
    expect(items[5]).toHaveTextContent("BTCUSD");
    expect(items[5]).toHaveTextContent("Crypto");

    fireEvent.change(sortSelect, { target: { value: "market_cap:asc" } });
    items = within(screen.getByTestId("entries-cards")).getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("SMALLJP.T");
    expect(items[5]).toHaveTextContent("BTCUSD");

    fireEvent.change(sortSelect, { target: { value: "index:asc" } });
    items = within(screen.getByTestId("entries-cards")).getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("ITX.MC");
    expect(items[5]).toHaveTextContent("BTCUSD");

    // Mobile bottom-sheet popover opens, filters, and closes via Apply
    fireEvent.click(screen.getByTestId("col-filter-index"));
    const mobileSheet = screen.getByTestId("col-filter-popover-index");
    fireEvent.click(within(mobileSheet).getByRole("button", { name: /Crypto/ }));
    fireEvent.click(within(mobileSheet).getByRole("button", { name: "Apply" }));
    expect(screen.queryByTestId("col-filter-popover-index")).not.toBeInTheDocument();
    expect(screen.getByTestId("entries-kpi-2w")).toHaveTextContent("1");
    expect(within(screen.getByTestId("entries-cards")).getByText("BTCUSD")).toBeInTheDocument();
  });

  it("renders IBKR Value column with tooltips, sorts unheld last, and filters via IBKR Portfolio column filter", () => {
    const { catalog, entries } = buildMarketCapFixtures();
    const holdings = new Map([
      [
        "AAPL",
        {
          symbol: "AAPL",
          valueBase: 14820.5,
          baseCurrency: "EUR",
          quantity: 70,
          avgCost: 218.4,
          costBasisAvailable: true,
          nativeCurrency: "USD",
          unrealizedPnlBase: 645.2,
          unrealizedPnlPct: 4.55,
          usingLive: true,
          accountCount: 1,
          weightNavPct: 14.8205,
        },
      ],
      [
        "ITX.MC",
        {
          symbol: "ITX.MC",
          valueBase: 7248,
          baseCurrency: "EUR",
          quantity: 30,
          avgCost: 232.1,
          costBasisAvailable: true,
          nativeCurrency: "EUR",
          unrealizedPnlBase: 285,
          unrealizedPnlPct: 4.09,
          usingLive: false,
          accountCount: 2,
          weightNavPct: null,
        },
      ],
    ]);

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
        ibkrHoldingsBySymbol={holdings}
        ibkrHasSnapshot={true}
        onToggleWatchlist={vi.fn()}
        onInspectEntry={vi.fn()}
      />
    );

    const aaplVal = screen.getByTestId("entries-ibkr-value-AAPL");
    expect(aaplVal).toHaveTextContent("14,820.50 EUR");
    expect(screen.getByTestId("entries-ibkr-weight-AAPL")).toHaveTextContent("14.8%");
    expect(aaplVal).toHaveAttribute("title", expect.stringContaining("LIVE"));
    expect(aaplVal).toHaveAttribute("title", expect.stringContaining("70 @ $218.40"));
    expect(aaplVal).toHaveAttribute("title", expect.stringContaining("14.82% of NAV"));
    expect(aaplVal).toHaveAttribute("title", expect.stringContaining("+645.20 EUR (+4.55%)"));

    const itxVal = screen.getByTestId("entries-ibkr-value-ITX.MC");
    expect(itxVal).toHaveTextContent("7,248.00 EUR");
    expect(screen.queryByTestId("entries-ibkr-weight-ITX.MC")).not.toBeInTheDocument();
    expect(itxVal).toHaveAttribute("title", expect.stringContaining("EOD"));
    expect(itxVal).toHaveAttribute("title", expect.stringContaining("2 accounts"));

    // Sort by IBKR Value desc -> AAPL, ITX.MC, then unheld rows strictly last
    const sortBtn = screen.getByRole("button", { name: "Sort by IBKR Value" });
    fireEvent.click(sortBtn);
    let rows = within(screen.getByTestId("entries-table")).getAllByRole("row").slice(1);
    expect(rows[0]).toHaveTextContent("AAPL");
    expect(rows[1]).toHaveTextContent("ITX.MC");
    expect(rows[2]).toHaveTextContent("—");

    // Sort asc -> ITX.MC, AAPL, unheld rows still last
    fireEvent.click(sortBtn);
    rows = within(screen.getByTestId("entries-table")).getAllByRole("row").slice(1);
    expect(rows[0]).toHaveTextContent("ITX.MC");
    expect(rows[1]).toHaveTextContent("AAPL");
    expect(rows[2]).toHaveTextContent("—");

    // Filter columns -> IBKR Portfolio (no search input, fixed 2 options with counts)
    fireEvent.click(screen.getByTestId("col-filter-ibkr"));
    const popover = screen.getByTestId("col-filter-popover-ibkr");
    expect(within(popover).queryByRole("searchbox")).not.toBeInTheDocument();
    expect(within(popover).queryByTestId("ibkr-filter-disconnected-note")).not.toBeInTheDocument();

    fireEvent.click(within(popover).getByRole("button", { name: /In IBKR Portfolio/ }));
    expect(screen.getByTestId("entries-kpi-2w")).toHaveTextContent("2");
    expect(screen.getByTestId("entries-active-column-chips")).toHaveTextContent(
      "IBKR Portfolio:In IBKR Portfolio"
    );
    rows = within(screen.getByTestId("entries-table")).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(2);

    // Switch to Not in IBKR only
    fireEvent.click(within(popover).getByRole("button", { name: /In IBKR Portfolio/ }));
    fireEvent.click(within(popover).getByRole("button", { name: /Not in IBKR/ }));
    expect(screen.getByTestId("entries-kpi-2w")).toHaveTextContent("4");
  });

  it("keeps IBKR Value column and filter visible with hint when IBKR is disconnected", () => {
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
        ibkrHasSnapshot={false}
        onToggleWatchlist={vi.fn()}
        onInspectEntry={vi.fn()}
      />
    );

    expect(screen.getByRole("button", { name: "Sort by IBKR Value" })).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("col-filter-ibkr"));
    const popover = screen.getByTestId("col-filter-popover-ibkr");
    expect(within(popover).getByTestId("ibkr-filter-disconnected-note")).toHaveTextContent(
      "Connect or sync your IBKR account on the IBKR tab to match held positions."
    );
    expect(within(popover).getByRole("button", { name: /In IBKR Portfolio/ })).toHaveTextContent("0");
    expect(within(popover).getByRole("button", { name: /Not in IBKR/ })).toHaveTextContent("6");
  });

  it("shows IBKR value and supports IBKR Value sorting on mobile cards", () => {
    const { catalog, entries } = buildMarketCapFixtures();
    mockMobileViewport();
    const holdings = new Map([
      [
        "ITX.MC",
        {
          symbol: "ITX.MC",
          valueBase: 7248,
          baseCurrency: "EUR",
          quantity: 30,
          avgCost: 232.1,
          costBasisAvailable: true,
          nativeCurrency: "EUR",
          unrealizedPnlBase: 285,
          unrealizedPnlPct: 4.09,
          usingLive: false,
          accountCount: 1,
          weightNavPct: 7.248,
        },
      ],
    ]);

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
        ibkrHoldingsBySymbol={holdings}
        ibkrHasSnapshot={true}
        onToggleWatchlist={vi.fn()}
        onInspectEntry={vi.fn()}
      />
    );

    const sortSelect = screen.getByLabelText("Sort entries");
    fireEvent.change(sortSelect, { target: { value: "ibkr:desc" } });
    const items = within(screen.getByTestId("entries-cards")).getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("ITX.MC");
    expect(within(items[0]).getByTestId("entries-ibkr-value-ITX.MC")).toHaveTextContent(
      "7,248.00 EUR"
    );
    expect(within(items[0]).getByTestId("entries-ibkr-weight-ITX.MC")).toHaveTextContent(
      "7.2%"
    );
  });

  it("shows Cost basis unavailable tooltip when IBKR holding lacks cost basis", () => {
    const { catalog, entries } = buildMarketCapFixtures();
    const holdings = new Map([
      [
        "AAPL",
        {
          symbol: "AAPL",
          valueBase: 4430.56,
          baseCurrency: "EUR",
          quantity: 64.4445,
          avgCost: null,
          costBasisAvailable: false,
          nativeCurrency: "EUR",
          unrealizedPnlBase: null,
          unrealizedPnlPct: null,
          usingLive: false,
          accountCount: 1,
          weightNavPct: 39.1,
        },
      ],
    ]);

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
        ibkrHoldingsBySymbol={holdings}
        ibkrHasSnapshot={true}
        onToggleWatchlist={vi.fn()}
        onInspectEntry={vi.fn()}
      />
    );

    const badges = screen.getAllByTitle(/Cost basis unavailable/i);
    expect(badges.length).toBeGreaterThanOrEqual(1);
    expect(badges[0]).toHaveAttribute(
      "title",
      expect.stringContaining("39.10% of NAV")
    );
  });
});
