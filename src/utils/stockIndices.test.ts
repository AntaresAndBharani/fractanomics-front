import { describe, expect, it } from "vitest";
import type { CatalogInstrument, InstrumentSummary } from "../types/market";
import {
  buildConstituentsByIndex,
  buildMarketDirectoryItems,
  countMarketGroups,
  getActiveMarketScopeId,
  isMarketScopeId,
  resolveMarketScopeSymbols,
} from "./stockIndices";

const SAMPLE_CATALOG: CatalogInstrument[] = [
  {
    symbol: "US500",
    name: "S&P 500",
    category: "US Equities",
    group: "indices",
    asset_class: "equity_index",
    currency: "USD",
    decimals: 2,
    provider: "yahoo",
    upstream_symbol: "^GSPC",
  },
  {
    symbol: "BTCUSD",
    name: "Bitcoin",
    category: "Crypto",
    group: "crypto",
    asset_class: "crypto_spot",
    currency: "USD",
    decimals: 2,
    provider: "binance",
    upstream_symbol: "BTCUSDT",
  },
  {
    symbol: "MSFT",
    name: "Microsoft",
    category: "US Stock",
    group: "stocks",
    asset_class: "equity",
    currency: "USD",
    decimals: 2,
    provider: "yahoo",
    upstream_symbol: "MSFT",
    indices: ["US500", "US100"],
    market_cap: 3_000_000_000_000,
  },
  {
    symbol: "AAPL",
    name: "Apple",
    category: "US Stock",
    group: "stocks",
    asset_class: "equity",
    currency: "USD",
    decimals: 2,
    provider: "yahoo",
    upstream_symbol: "AAPL",
    indices: ["US500", "US100"],
    market_cap: 3_400_000_000_000,
  },
  {
    symbol: "SMALL",
    name: "Small Cap",
    category: "US Stock",
    group: "stocks",
    asset_class: "equity",
    currency: "USD",
    decimals: 2,
    provider: "yahoo",
    upstream_symbol: "SMALL",
    indices: ["US500"],
  },
];

const EXTRA_INSTRUMENTS: InstrumentSummary[] = [
  {
    symbol: "XAUUSD",
    name: "Gold",
    category: "Commodities",
    group: "commodities",
    asset_class: "continuous_futures",
    currency: "USD",
    decimals: 2,
    provider: "yahoo",
    upstream_symbol: "GC=F",
    price: 2650,
    change: 5,
    change_percent: 0.19,
    updated_at: "2026-12-21T00:00:00Z",
    stale: false,
  },
];

describe("stockIndices market directory helpers", () => {
  it("counts groups deduplicated across catalog and fallback instruments and builds directory items", () => {
    const constituents = buildConstituentsByIndex(SAMPLE_CATALOG);
    const counts = countMarketGroups(SAMPLE_CATALOG, EXTRA_INSTRUMENTS);

    expect(counts).toEqual({
      indices: 1,
      stocks: 3,
      commodities: 1,
      etfs: 0,
      crypto: 1,
      crypto_etfs: 0,
    });

    const items = buildMarketDirectoryItems(constituents, counts);
    expect(items.find((i) => i.id === "index:US500")?.count).toBe(3);
    expect(items.find((i) => i.id === "index:US100")?.count).toBe(2);
    expect(items.find((i) => i.id === "tab:indices")?.count).toBe(1);
    expect(items.find((i) => i.id === "tab:commodities")?.count).toBe(1);
    expect(items.find((i) => i.id === "tab:crypto")?.count).toBe(1);
  });

  it("identifies market scope IDs and maps active sidebar tab + index to market scope", () => {
    expect(isMarketScopeId("tab:indices")).toBe(true);
    expect(isMarketScopeId("index:US500")).toBe(true);
    expect(isMarketScopeId("__all__")).toBe(false);
    expect(isMarketScopeId("wl-1")).toBe(false);
    expect(isMarketScopeId(null)).toBe(false);

    expect(getActiveMarketScopeId("pinned", "US500")).toBeNull();
    expect(getActiveMarketScopeId("portfolio", "US500")).toBeNull();
    expect(getActiveMarketScopeId("indices", "US500")).toBe("tab:indices");
    expect(getActiveMarketScopeId("crypto_etfs", "US500")).toBe("tab:crypto_etfs");
    expect(getActiveMarketScopeId("stocks", "ibex35")).toBe("index:IBEX35");
  });

  it("resolves market scope symbols for asset-class tabs and market-cap-sorted stock indices", () => {
    const constituents = buildConstituentsByIndex(SAMPLE_CATALOG);

    expect(
      resolveMarketScopeSymbols("index:US500", SAMPLE_CATALOG, constituents)
    ).toEqual(["AAPL", "MSFT", "SMALL"]);

    expect(
      resolveMarketScopeSymbols(
        "tab:commodities",
        SAMPLE_CATALOG,
        constituents,
        EXTRA_INSTRUMENTS
      )
    ).toEqual(["XAUUSD"]);

    expect(
      resolveMarketScopeSymbols("tab:crypto", SAMPLE_CATALOG, constituents)
    ).toEqual(["BTCUSD"]);

    expect(
      resolveMarketScopeSymbols("tab:unknown", SAMPLE_CATALOG, constituents)
    ).toEqual([]);
  });
});
