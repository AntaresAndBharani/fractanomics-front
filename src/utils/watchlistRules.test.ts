import { describe, expect, it } from "vitest";
import type { CatalogInstrument } from "../types/market";
import type { PortfolioWatchlist } from "../types/portfolio";
import {
  computePresetCount,
  formatWatchlistRuleFilenameTag,
  formatWatchlistRuleShortLabel,
  normalizeWatchlistRule,
  normalizeWatchlistRules,
  rankIndexConstituents,
  resolveRuleSymbols,
  resolveWatchlistMembership,
} from "./watchlistRules";

function makeStock(
  symbol: string,
  indices: string[],
  market_cap: number | null
): CatalogInstrument {
  return {
    symbol,
    name: `${symbol} Corp`,
    category: "US Equity",
    group: "stocks",
    asset_class: "equity",
    currency: "USD",
    decimals: 2,
    provider: "yahoo",
    upstream_symbol: symbol,
    indices,
    market_cap,
  };
}

describe("watchlistRules", () => {
  it("computes preset counts with Math.ceil rounding", () => {
    expect(computePresetCount(503, "all", null)).toBe(503);
    expect(computePresetCount(503, "top_n", 10)).toBe(10);
    expect(computePresetCount(35, "top_n", 100)).toBe(35);
    expect(computePresetCount(503, "top_pct", 25)).toBe(126);
    expect(computePresetCount(503, "top_pct", 50)).toBe(252);
    expect(computePresetCount(35, "top_pct", 50)).toBe(18);
    expect(computePresetCount(35, "top_pct", 25)).toBe(9);
    expect(computePresetCount(0, "top_pct", 25)).toBe(0);
  });

  it("formats short rule labels and CSV-safe filename tags", () => {
    expect(formatWatchlistRuleShortLabel({ mode: "all", value: null })).toBe("All");
    expect(formatWatchlistRuleShortLabel({ mode: "top_n", value: 5 })).toBe("Top 5");
    expect(formatWatchlistRuleShortLabel({ mode: "top_pct", value: 25 })).toBe("Top 25%");

    expect(
      formatWatchlistRuleFilenameTag({ mode: "all", value: null, excludedSymbols: [] })
    ).toBe("all");
    expect(
      formatWatchlistRuleFilenameTag({ mode: "top_n", value: 5, excludedSymbols: [] })
    ).toBe("top_5");
    expect(
      formatWatchlistRuleFilenameTag({ mode: "top_pct", value: 25, excludedSymbols: ["MSFT"] })
    ).toBe("top_25pct_excl1");
  });

  it("validates and deduplicates rules per indexId", () => {
    expect(
      normalizeWatchlistRule({ indexId: "us500", mode: "all", value: 10, excludedSymbols: [] })
    ).toEqual({ indexId: "US500", mode: "all", value: null, excludedSymbols: [] });
    expect(
      normalizeWatchlistRule({ indexId: "US500", mode: "top_pct", value: 101, excludedSymbols: [] })
    ).toBeNull();
    expect(
      normalizeWatchlistRule({ indexId: "US500", mode: "top_n", value: 0, excludedSymbols: [] })
    ).toBeNull();
    expect(
      normalizeWatchlistRules([
        { indexId: "us500", mode: "top_n", value: 5, excludedSymbols: ["tsla", "TSLA", "../bad"] },
        { indexId: "US500", mode: "top_n", value: 10, excludedSymbols: [] },
        { indexId: "ibex35", mode: "all", value: null, excludedSymbols: [] },
      ])
    ).toEqual([
      { indexId: "US500", mode: "top_n", value: 5, excludedSymbols: ["TSLA"] },
      { indexId: "IBEX35", mode: "all", value: null, excludedSymbols: [] },
    ]);
  });

  it("ranks index constituents by market_cap desc with nulls last and dual-class entries preserved", () => {
    const catalog = [
      makeStock("ZETA", ["US500"], null),
      makeStock("ALPHA", ["US500"], null),
      makeStock("GOOG", ["US500"], 200),
      makeStock("GOOGL", ["US500"], 210),
      makeStock("AAPL", ["US500", "US100"], 300),
      makeStock("ITX.MC", ["IBEX35"], 150),
    ];
    const ranked = rankIndexConstituents(catalog, "US500");
    expect(ranked.hasMarketCapData).toBe(true);
    expect(ranked.totalCount).toBe(5);
    expect(ranked.ranked.map((r) => `${r.rank}:${r.instrument.symbol}`)).toEqual([
      "1:AAPL",
      "2:GOOGL",
      "3:GOOG",
      "4:ALPHA",
      "5:ZETA",
    ]);
  });

  it("resolves manual + rule symbols with exclusions and provenance", () => {
    const catalog = [
      makeStock("AAPL", ["US500"], 300),
      makeStock("MSFT", ["US500"], 280),
      makeStock("NVDA", ["US500"], 260),
      makeStock("ITX.MC", ["IBEX35"], 150),
    ];
    const wl: PortfolioWatchlist = {
      id: "global",
      name: "Global",
      symbols: ["BTCUSD", "AAPL"],
      rules: [
        { indexId: "US500", mode: "top_n", value: 3, excludedSymbols: ["MSFT"] },
        { indexId: "IBEX35", mode: "all", value: null, excludedSymbols: [] },
      ],
      isDefault: false,
    };
    const res = resolveWatchlistMembership(wl, catalog);
    expect(res.resolvedSymbols).toEqual(["BTCUSD", "AAPL", "NVDA", "ITX.MC"]);
    expect(res.manualSet.has("BTCUSD")).toBe(true);
    expect(res.manualSet.has("AAPL")).toBe(true);
    expect(res.ruleSourceBySymbol.get("NVDA")?.indexId).toBe("US500");
    expect(res.ruleSourceBySymbol.get("MSFT")).toBeUndefined();
    expect(res.ruleResolvedCounts.get("US500")).toBe(2);
    expect(res.ruleResolvedCounts.get("IBEX35")).toBe(1);
    expect(
      resolveRuleSymbols(
        { indexId: "US500", mode: "top_n", value: 2, excludedSymbols: [] },
        catalog
      )
    ).toEqual(["AAPL", "MSFT"]);
  });

  it("only resolves 'all' when index lacks market_cap data", () => {
    const catalog = [
      makeStock("AAA", ["MYIDX"], null),
      makeStock("BBB", ["MYIDX"], null),
    ];
    const wl: PortfolioWatchlist = {
      id: "test",
      name: "Test",
      symbols: [],
      rules: [{ indexId: "MYIDX", mode: "top_n", value: 1, excludedSymbols: [] }],
      isDefault: false,
    };
    const res = resolveWatchlistMembership(wl, catalog);
    expect(res.resolvedSymbols).toEqual([]);

    const allWl: PortfolioWatchlist = {
      ...wl,
      rules: [{ indexId: "MYIDX", mode: "all", value: null, excludedSymbols: [] }],
    };
    expect(resolveWatchlistMembership(allWl, catalog).resolvedSymbols).toEqual(["AAA", "BBB"]);
  });
});
