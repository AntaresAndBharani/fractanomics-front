import { describe, expect, it } from "vitest";
import type { RecentEntryItem } from "../types/entries";
import { buildRecentEntriesCsv, csvEscape } from "./recentEntriesCsv";

const SAMPLE_SIGNAL: RecentEntryItem = {
  symbol: "AAPL",
  name: 'Apple, "Inc."',
  group: "stocks",
  category: "Stocks",
  indices: ["US500", "US100"],
  currency: "USD",
  decimals: 2,
  market_cap: 3_000_000_000_000,
  curated: true,
  strategy_id: "norm200_1s",
  entry_kind: "signal",
  signal_date: "2026-12-27",
  entry_date: null,
  entry_price: null,
  current_price: 245.5,
  return_since_entry_pct: null,
  trade_status: "signal_pending",
  exit_date: null,
  exit_price: null,
  z_score: -1.42,
  norm_value: 0.91,
  last_closed_date: "2026-12-27",
  age_calendar_days: 0,
  windows: ["today", "3d", "1w", "2w"],
  earliest_window: "today",
};

const SAMPLE_EXECUTED: RecentEntryItem = {
  ...SAMPLE_SIGNAL,
  symbol: "BTCUSD",
  name: "Bitcoin",
  group: "crypto",
  category: "Crypto",
  indices: [],
  entry_kind: "executed",
  signal_date: "2026-12-20",
  entry_date: "2026-12-21",
  entry_price: 92000,
  current_price: 95450.25,
  return_since_entry_pct: 3.7503,
  trade_status: "open",
  age_calendar_days: 6,
  windows: ["1w", "2w"],
  earliest_window: "1w",
};

describe("recentEntriesCsv", () => {
  it("escapes RFC 4180 special characters and nullish values", () => {
    expect(csvEscape(null)).toBe("");
    expect(csvEscape(undefined)).toBe("");
    expect(csvEscape("plain")).toBe("plain");
    expect(csvEscape(42)).toBe("42");
    expect(csvEscape("a,b")).toBe('"a,b"');
    expect(csvEscape('say "hi"')).toBe('"say ""hi"""');
    expect(csvEscape("line1\nline2")).toBe('"line1\nline2"');
    expect(csvEscape("line1\rline2")).toBe('"line1\rline2"');
  });

  it("builds CRLF CSV with exact headers, strategy labels, market cap columns, and market fallback", () => {
    const jpyItem: RecentEntryItem = {
      ...SAMPLE_EXECUTED,
      symbol: "7203.T",
      name: "Toyota Motor Corp.",
      group: "stocks",
      indices: ["NIKKEI225"],
      currency: "JPY",
      market_cap: 41_921_640_660_992,
    };
    const nullCapItem: RecentEntryItem = {
      ...SAMPLE_EXECUTED,
      market_cap: null,
    };
    const csv = buildRecentEntriesCsv([SAMPLE_SIGNAL, jpyItem, nullCapItem], (id) =>
      id === "norm200_1s" ? "Norm200 1σ" : id
    );

    expect(csv.endsWith("\r\n")).toBe(true);
    const lines = csv.split("\r\n").filter((l) => l.length > 0);
    expect(lines).toHaveLength(4);
    expect(lines[0]).toBe(
      "Symbol,Name,Market,Strategy,Kind,Status,Signal Date,Entry Date,Entry Price,Current Price,Return Since Entry %,Exit Date,Exit Price,Currency,Market Cap (USD),Market Cap (Native),In IBKR Portfolio,IBKR Value,IBKR Currency,IBKR Weight (% NAV),Confluence"
    );
    expect(lines[1]).toBe(
      'AAPL,"Apple, ""Inc.""",US500|US100,Norm200 1σ,signal,signal_pending,2026-12-27,,,245.5,,,,USD,3000000000000,3000000000000,No,,,,No'
    );
    expect(lines[2]).toBe(
      `7203.T,Toyota Motor Corp.,NIKKEI225,Norm200 1σ,executed,open,2026-12-20,2026-12-21,92000,95450.25,3.75,,,JPY,${Math.round(
        41_921_640_660_992 * 0.0065
      )},41921640660992,No,,,,No`
    );
    expect(lines[3]).toBe(
      "BTCUSD,Bitcoin,crypto,Norm200 1σ,executed,open,2026-12-20,2026-12-21,92000,95450.25,3.75,,,USD,,,No,,,,No"
    );
  });

  it("exports IBKR portfolio membership, value, base currency, and weight when holdings are provided", () => {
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
    ]);

    const csv = buildRecentEntriesCsv(
      [SAMPLE_SIGNAL, SAMPLE_EXECUTED],
      (id) => (id === "norm200_1s" ? "Norm200 1σ" : id),
      holdings,
      new Set(["AAPL"]),
      new Set(["AAPL"])
    );
    const lines = csv.split("\r\n").filter((l) => l.length > 0);
    expect(lines[1].endsWith(",Yes,14820.50,EUR,14.82,Yes")).toBe(true);
    expect(lines[2].endsWith(",No,,,,No")).toBe(true);
  });
});
