import { describe, expect, it } from "vitest";
import type { CatalogInstrument } from "../types/market";
import {
  buildIndexRankLookup,
  formatCompactMarketCap,
  formatMarketCapDisplay,
  getIndexTopCutoff,
  matchesIndexTopPct,
  matchesMarketCapTier,
  resolveEntryIndexRank,
  toUsdMarketCap,
} from "./marketCap";

function makeStock(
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

describe("marketCap utilities", () => {
  it("converts native currencies to USD equivalent and handles invalid/unknown inputs", () => {
    expect(toUsdMarketCap(5e12, "USD")).toBe(5e12);
    expect(toUsdMarketCap(41_921_640_660_992, "JPY")).toBeCloseTo(
      41_921_640_660_992 * 0.0065,
      0
    );
    expect(toUsdMarketCap(100e9, " eur ")).toBeCloseTo(108e9, 0);
    expect(toUsdMarketCap(100e9, "XYZ")).toBeNull();
    expect(toUsdMarketCap(null, "USD")).toBeNull();
    expect(toUsdMarketCap(undefined, "USD")).toBeNull();
    expect(toUsdMarketCap(0, "USD")).toBeNull();
    expect(toUsdMarketCap(-5, "USD")).toBeNull();
    expect(toUsdMarketCap(Number.NaN, "USD")).toBeNull();
  });

  it("formats compact market cap values with appropriate precision and currency labels", () => {
    expect(formatCompactMarketCap(5_003_139_350_528, "USD")).toBe("$5.00T");
    expect(formatCompactMarketCap(41.9e9, "USD")).toBe("$41.9B");
    expect(formatCompactMarketCap(273e9, "USD")).toBe("$273B");
    expect(formatCompactMarketCap(850e6, "USD")).toBe("$850M");
    expect(formatCompactMarketCap(4_500, "USD")).toBe("$4.50K");
    expect(formatCompactMarketCap(500, "USD")).toBe("$500");
    expect(formatCompactMarketCap(41.9e12, "JPY")).toBe("41.9T JPY");
    expect(formatCompactMarketCap(184e9, "EUR")).toBe("184B EUR");
    expect(formatCompactMarketCap(null, "USD")).toBe("—");
    expect(formatCompactMarketCap(0, "USD")).toBe("—");
  });

  it("builds USD-equivalent display with native tooltip for non-USD stocks", () => {
    const usd = formatMarketCapDisplay(3_264_000_000_000, "USD");
    expect(usd.text).toBe("$3.26T");
    expect(usd.tooltip).toBeNull();
    expect(usd.usdValue).toBe(3_264_000_000_000);

    const jpy = formatMarketCapDisplay(41_921_640_660_992, "JPY");
    expect(jpy.text).toBe("~$272B");
    expect(jpy.tooltip).toBe("Native: 41.9T JPY (approx. USD)");
    expect(jpy.usdValue).toBeCloseTo(41_921_640_660_992 * 0.0065, 0);

    const unknown = formatMarketCapDisplay(50e9, "ZZZ");
    expect(unknown.text).toBe("50.0B ZZZ");
    expect(unknown.tooltip).toBe("Native currency (USD rate unavailable)");
    expect(unknown.usdValue).toBeNull();

    const missing = formatMarketCapDisplay(null, "USD");
    expect(missing).toEqual({ text: "—", tooltip: null, usdValue: null });
  });

  it("evaluates market cap tier and minimum threshold filters", () => {
    expect(matchesMarketCapTier(null, "all")).toBe(true);
    expect(matchesMarketCapTier(null, "mega")).toBe(false);
    expect(matchesMarketCapTier(0, "small")).toBe(false);

    expect(matchesMarketCapTier(250e9, "mega")).toBe(true);
    expect(matchesMarketCapTier(250e9, "large")).toBe(false);
    expect(matchesMarketCapTier(150e9, "large")).toBe(true);
    expect(matchesMarketCapTier(10e9, "large")).toBe(true);
    expect(matchesMarketCapTier(9.9e9, "mid")).toBe(true);
    expect(matchesMarketCapTier(2e9, "mid")).toBe(true);
    expect(matchesMarketCapTier(1.9e9, "small")).toBe(true);

    expect(matchesMarketCapTier(100e9, "gte_100b")).toBe(true);
    expect(matchesMarketCapTier(99e9, "gte_100b")).toBe(false);
    expect(matchesMarketCapTier(50e9, "gte_50b")).toBe(true);
    expect(matchesMarketCapTier(49e9, "gte_50b")).toBe(false);
    expect(matchesMarketCapTier(10e9, "gte_10b")).toBe(true);
    expect(matchesMarketCapTier(9e9, "gte_10b")).toBe(false);
  });

  it("ranks index constituents accurately and matches top percentages across multi-index stocks", () => {
    const us500Stocks = Array.from({ length: 100 }, (_, i) =>
      makeStock(`S${i + 1}`, i < 20 ? ["US500", "US100"] : ["US500"], (100 - i) * 1e9)
    );
    const ibexStocks = [
      makeStock("ITX.MC", ["IBEX35"], 184e9, "EUR"),
      makeStock("SAN.MC", ["IBEX35"], 152e9, "EUR"),
      makeStock("IBE.MC", ["IBEX35"], 90e9, "EUR"),
    ];
    const lookup = buildIndexRankLookup([...us500Stocks, ...ibexStocks]);

    expect(lookup.hasAnyMarketCapData).toBe(true);
    expect(getIndexTopCutoff(503, 1)).toBe(6);
    expect(getIndexTopCutoff(503, 3)).toBe(16);
    expect(getIndexTopCutoff(503, 5)).toBe(26);
    expect(getIndexTopCutoff(503, 10)).toBe(51);
    expect(getIndexTopCutoff(503, 25)).toBe(126);
    expect(getIndexTopCutoff(503, "all")).toBe(503);
    expect(getIndexTopCutoff(0, 5)).toBe(0);

    // S1 is #1 of 100 in US500 and #1 of 20 in US100
    expect(matchesIndexTopPct("S1", ["US500", "US100"], 1, "all", lookup)).toBe(true);
    // S2 is #2 of 100 in US500 (fails Top 1% of 100=1) and #2 of 20 in US100 (fails Top 1% of 20=1)
    expect(matchesIndexTopPct("S2", ["US500", "US100"], 1, "all", lookup)).toBe(false);
    // S2 passes Top 10% (10 in US500, 2 in US100)
    expect(matchesIndexTopPct("S2", ["US500", "US100"], 10, "index:US100", lookup)).toBe(true);
    // S3 is #3 of 20 in US100 (fails Top 10% of 20=2), but #3 of 100 in US500 (passes Top 10% of 100=10)
    expect(matchesIndexTopPct("S3", ["US500", "US100"], 10, "index:US100", lookup)).toBe(false);
    expect(matchesIndexTopPct("S3", ["US500", "US100"], 10, "all", lookup)).toBe(true);
    // Non-index assets pass through Top % unless scoped to a specific stock index
    expect(matchesIndexTopPct("BTCUSD", [], 25, "all", lookup)).toBe(true);
    expect(matchesIndexTopPct("BTCUSD", [], 25, "class:crypto", lookup)).toBe(true);
    expect(matchesIndexTopPct("BTCUSD", [], 25, "index:US500", lookup)).toBe(false);
    expect(matchesIndexTopPct("BTCUSD", [], "all", "all", lookup)).toBe(true);

    const badgeAll = resolveEntryIndexRank("S3", ["US100", "US500"], "all", 10, lookup);
    expect(badgeAll).toEqual({
      indexId: "US500",
      rank: 3,
      totalCount: 100,
      tooltip: "US100: #3 of 20 · US500: #3 of 100",
    });

    const badgeScoped = resolveEntryIndexRank(
      "S3",
      ["US500", "US100"],
      "index:US100",
      "all",
      lookup
    );
    expect(badgeScoped?.indexId).toBe("US100");
    expect(badgeScoped?.rank).toBe(3);
    expect(badgeScoped?.totalCount).toBe(20);
    expect(resolveEntryIndexRank("BTCUSD", [], "all", "all", lookup)).toBeNull();
  });

  it("handles empty or missing-market-cap catalogs safely", () => {
    const emptyLookup = buildIndexRankLookup([]);
    expect(emptyLookup.hasAnyMarketCapData).toBe(false);
    expect(emptyLookup.indices).toHaveLength(0);
    expect(matchesIndexTopPct("AAPL", ["US500"], 5, "all", emptyLookup)).toBe(false);

    const noMcLookup = buildIndexRankLookup([makeStock("AAA", ["IBEX35"], null, "EUR")]);
    expect(noMcLookup.hasAnyMarketCapData).toBe(false);
    expect(matchesIndexTopPct("AAA", ["IBEX35"], 25, "all", noMcLookup)).toBe(false);
    expect(resolveEntryIndexRank("AAA", ["IBEX35"], "all", "all", noMcLookup)).toBeNull();
  });
});
