import { describe, expect, it } from "vitest";
import type { RecentEntryItem, RecentEntryTradeStatus } from "../types/entries";
import type { CatalogInstrument } from "../types/market";
import { buildIndexRankLookup } from "./marketCap";
import {
  ENTRY_DATE_SIGNAL_VALUE,
  IBKR_FILTER_HELD_VALUE,
  IBKR_FILTER_NOT_HELD_VALUE,
  STRATEGY_CONFLUENCE_OPTION_VALUE,
  buildColumnFilterOptions,
  compareEntriesByIndex,
  computeConfluenceSymbols,
  countActiveColumnFilters,
  createEmptyColumnFilters,
  formatColumnFilterChipSummary,
  matchesAllColumnFilters,
  matchesColumnFilter,
  resolveEntryIndexCell,
} from "./recentEntriesFilters";

const STATUS_LABELS: Record<RecentEntryTradeStatus, string> = {
  signal_pending: "Signal",
  open: "Open",
  closed_tp: "TP",
  closed_sl: "SL",
  closed_time_stop: "Time stop",
};

function makeCatalogItem(
  symbol: string,
  indices: string[],
  marketCap: number | null,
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
    market_cap: marketCap,
  };
}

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

describe("recentEntriesFilters", () => {
  const catalog = [
    makeCatalogItem("AAPL", ["US500", "US100", "US30"], 3_000e9),
    makeCatalogItem("MSFT", ["US500", "US100"], 2_800e9),
    makeCatalogItem("NVDA", ["US500"], 2_500e9),
    makeCatalogItem("SAP.DE", ["DAX40"], 250e9, "EUR"),
  ];
  const lookup = buildIndexRankLookup(catalog);

  it("matches discrete multi-index, asset-class, entry date, strategy, and status filters", () => {
    const aapl = makeEntry({ symbol: "AAPL", indices: ["US500", "US100", "US30"] });
    const btc = makeEntry({
      symbol: "BTCUSD",
      group: "crypto",
      indices: [],
      entry_kind: "signal",
      entry_date: null,
      entry_price: null,
      return_since_entry_pct: null,
      trade_status: "signal_pending",
      strategy_id: "alt_strat",
    });
    const custom = makeEntry({
      symbol: "MYCUST",
      group: null,
      category: null,
      indices: [],
    });

    expect(matchesColumnFilter(aapl, "index", new Set(["US100"]))).toBe(true);
    expect(matchesColumnFilter(aapl, "index", new Set(["DAX40"]))).toBe(false);
    expect(matchesColumnFilter(btc, "index", new Set(["Crypto"]))).toBe(true);
    expect(matchesColumnFilter(custom, "index", new Set(["Other / Custom"]))).toBe(true);

    expect(matchesColumnFilter(btc, "entry_date", new Set([ENTRY_DATE_SIGNAL_VALUE]))).toBe(true);
    expect(matchesColumnFilter(aapl, "entry_date", new Set(["2026-12-27"]))).toBe(true);
    expect(matchesColumnFilter(btc, "strategy", new Set(["alt_strat"]))).toBe(true);
    expect(matchesColumnFilter(btc, "status", new Set(["signal_pending"]))).toBe(true);
  });

  it("matches numeric range bucket boundaries accurately", () => {
    const mega = makeEntry({
      symbol: "MEGA",
      market_cap: 200e9,
      entry_price: 9.99,
      current_price: 10,
      return_since_entry_pct: 5.01,
    });
    const mid = makeEntry({
      symbol: "MID",
      market_cap: 5e9,
      entry_price: 50,
      current_price: 1000,
      return_since_entry_pct: -5,
    });
    const pending = makeEntry({
      symbol: "SIG",
      market_cap: null,
      entry_price: null,
      current_price: 150,
      return_since_entry_pct: null,
    });

    expect(matchesColumnFilter(mega, "market_cap", new Set(["mega"]))).toBe(true);
    expect(matchesColumnFilter(mid, "market_cap", new Set(["mid"]))).toBe(true);
    expect(matchesColumnFilter(pending, "market_cap", new Set(["none"]))).toBe(true);

    expect(matchesColumnFilter(mega, "entry_price", new Set(["lt10"]))).toBe(true);
    expect(matchesColumnFilter(mid, "entry_price", new Set(["50_200"]))).toBe(true);
    expect(matchesColumnFilter(pending, "entry_price", new Set(["pending"]))).toBe(true);

    expect(matchesColumnFilter(mega, "current_price", new Set(["10_50"]))).toBe(true);
    expect(matchesColumnFilter(mid, "current_price", new Set(["gte1000"]))).toBe(true);

    expect(matchesColumnFilter(mega, "return", new Set(["gt_5"]))).toBe(true);
    expect(matchesColumnFilter(mid, "return", new Set(["neg5_0"]))).toBe(true);
    expect(matchesColumnFilter(pending, "return", new Set(["pending"]))).toBe(true);
  });

  it("computes faceted option counts excluding self and preserves selected zero-count values", () => {
    const entries = [
      makeEntry({ symbol: "AAPL", indices: ["US500", "US100"], trade_status: "open" }),
      makeEntry({ symbol: "BTCUSD", group: "crypto", indices: [], trade_status: "closed_tp" }),
    ];

    const filters = createEmptyColumnFilters();
    filters.status = new Set(["open"]);
    filters.index = new Set(["DAX40"]);

    expect(countActiveColumnFilters(filters)).toBe(2);
    expect(matchesAllColumnFilters(entries[0], filters, "index")).toBe(true);
    expect(matchesAllColumnFilters(entries[1], filters, "index")).toBe(false);

    const facetPool = entries.filter((e) => matchesAllColumnFilters(e, filters, "index"));
    const options = buildColumnFilterOptions(
      "index",
      entries,
      facetPool,
      filters.index,
      (id) => id,
      STATUS_LABELS
    );

    expect(options.find((o) => o.value === "US500")?.count).toBe(1);
    expect(options.find((o) => o.value === "Crypto")?.count).toBe(0);
    // Selected DAX40 stays in list with count 0 so user can uncheck it.
    expect(options.find((o) => o.value === "DAX40")?.count).toBe(0);

    expect(
      formatColumnFilterChipSummary(
        "index",
        new Set(["US500", "US100", "DAX40"]),
        (id) => id,
        STATUS_LABELS
      )
    ).toBe("US500, US100 +1");
  });

  it("resolves Index cell ordering with highlighted filters, scope, topPct, and full tooltip", () => {
    const aapl = makeEntry({ symbol: "AAPL", indices: ["US500", "US100", "US30"] });
    const cell = resolveEntryIndexCell(
      aapl,
      "all",
      "all",
      new Set(["US30"]),
      lookup
    );
    expect(cell.kind).toBe("indices");
    if (cell.kind === "indices") {
      expect(cell.badges[0].indexId).toBe("US30");
      expect(cell.badges[0].highlighted).toBe(true);
      expect(cell.badges).toHaveLength(3);
      expect(cell.tooltip).toContain("US30: #1 of 1");
      expect(cell.tooltip).toContain("US500: #1 of 3");
      expect(cell.tooltip).toContain("US100: #1 of 2");
    }

    const cryptoCell = resolveEntryIndexCell(
      makeEntry({ symbol: "BTCUSD", group: "crypto", indices: [] }),
      "all",
      "all",
      new Set(["Crypto"]),
      lookup
    );
    expect(cryptoCell).toEqual({
      kind: "asset_class",
      label: "Crypto",
      highlighted: true,
    });
  });

  it("sorts stock indices before asset classes with rank and symbol tie-breaks", () => {
    const aapl = makeEntry({ symbol: "AAPL", indices: ["US500"] });
    const msft = makeEntry({ symbol: "MSFT", indices: ["US500"] });
    const sap = makeEntry({ symbol: "SAP.DE", indices: ["DAX40"] });
    const btc = makeEntry({ symbol: "BTCUSD", group: "crypto", indices: [] });
    const spy = makeEntry({ symbol: "SPY", group: "etfs", indices: [] });

    const sorted = [btc, msft, spy, aapl, sap].sort((a, b) =>
      compareEntriesByIndex(a, b, lookup)
    );
    expect(sorted.map((e) => e.symbol)).toEqual([
      "SAP.DE",
      "AAPL",
      "MSFT",
      "BTCUSD",
      "SPY",
    ]);
  });

  it("filters, facets, and formats chips for the IBKR Portfolio column", () => {
    const aapl = makeEntry({ symbol: "aapl", trade_status: "open" });
    const msft = makeEntry({ symbol: "MSFT", trade_status: "open" });
    const btc = makeEntry({ symbol: "BTCUSD", group: "crypto", indices: [], trade_status: "closed_tp" });
    const held = new Set(["AAPL"]);

    expect(matchesColumnFilter(aapl, "ibkr", new Set([IBKR_FILTER_HELD_VALUE]), held)).toBe(true);
    expect(matchesColumnFilter(aapl, "ibkr", new Set([IBKR_FILTER_NOT_HELD_VALUE]), held)).toBe(false);
    expect(matchesColumnFilter(msft, "ibkr", new Set([IBKR_FILTER_NOT_HELD_VALUE]), held)).toBe(true);
    expect(
      matchesColumnFilter(
        btc,
        "ibkr",
        new Set([IBKR_FILTER_HELD_VALUE, IBKR_FILTER_NOT_HELD_VALUE]),
        held
      )
    ).toBe(true);

    const filters = createEmptyColumnFilters();
    filters.status = new Set(["open"]);
    const facetPool = [aapl, msft, btc].filter((e) =>
      matchesAllColumnFilters(e, filters, "ibkr", held)
    );
    const options = buildColumnFilterOptions(
      "ibkr",
      [aapl, msft, btc],
      facetPool,
      filters.ibkr,
      (id) => id,
      STATUS_LABELS,
      held
    );
    expect(options).toEqual([
      { value: IBKR_FILTER_HELD_VALUE, label: "In IBKR Portfolio", count: 1 },
      { value: IBKR_FILTER_NOT_HELD_VALUE, label: "Not in IBKR", count: 1 },
    ]);

    expect(
      formatColumnFilterChipSummary(
        "ibkr",
        new Set([IBKR_FILTER_HELD_VALUE]),
        (id) => id,
        STATUS_LABELS
      )
    ).toBe("In IBKR Portfolio");
    expect(
      formatColumnFilterChipSummary(
        "ibkr",
        new Set([IBKR_FILTER_NOT_HELD_VALUE]),
        (id) => id,
        STATUS_LABELS
      )
    ).toBe("Not in IBKR");
  });

  it("supports strategy confluence detection, Both (same asset) filter, and always-visible registered strategies", () => {
    const aaplSigma = makeEntry({ symbol: "AAPL", strategy_id: "norm200_1s" });
    const aaplHaMa = makeEntry({ symbol: "AAPL", strategy_id: "ha_ma_1m" });
    const msftSigma = makeEntry({ symbol: "MSFT", strategy_id: "norm200_1s" });
    const entries = [aaplSigma, aaplHaMa, msftSigma];

    const confluence = computeConfluenceSymbols(entries);
    expect([...confluence]).toEqual(["AAPL"]);

    expect(
      matchesColumnFilter(
        aaplSigma,
        "strategy",
        new Set([STRATEGY_CONFLUENCE_OPTION_VALUE]),
        undefined,
        confluence
      )
    ).toBe(true);
    expect(
      matchesColumnFilter(
        msftSigma,
        "strategy",
        new Set([STRATEGY_CONFLUENCE_OPTION_VALUE]),
        undefined,
        confluence
      )
    ).toBe(false);

    const options = buildColumnFilterOptions(
      "strategy",
      entries,
      entries,
      new Set(),
      (id) => (id === "ha_ma_1m" ? "HA MA 1M" : "Norm200 1σ"),
      STATUS_LABELS,
      undefined,
      confluence,
      ["norm200_1s", "ha_ma_1m"]
    );
    expect(options).toEqual([
      { value: "norm200_1s", label: "Norm200 1σ", count: 2 },
      { value: "ha_ma_1m", label: "HA MA 1M", count: 1 },
      { value: STRATEGY_CONFLUENCE_OPTION_VALUE, label: "Both (same asset)", count: 2 },
    ]);

    expect(
      formatColumnFilterChipSummary(
        "strategy",
        new Set([STRATEGY_CONFLUENCE_OPTION_VALUE]),
        (id) => id,
        STATUS_LABELS
      )
    ).toBe("Both (same asset)");
  });
});
