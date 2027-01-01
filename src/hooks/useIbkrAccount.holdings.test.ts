import { describe, expect, it } from "vitest";
import type { IbkrPosition, IbkrSnapshotDocument } from "../types/ibkr";
import type { InstrumentSummary } from "../types/market";
import { buildIbkrHoldingsBySymbol } from "./useIbkrAccount";

function makePosition(overrides: Partial<IbkrPosition> = {}): IbkrPosition {
  return {
    account_id: "U111111",
    ibkr_symbol: "AAPL",
    portal_symbol: "AAPL",
    mapped: true,
    description: "Apple Inc.",
    asset_category: "STK",
    listing_exchange: "NASDAQ",
    isin: "US0378331005",
    conid: "265598",
    currency: "USD",
    quantity: 10,
    multiplier: 1,
    avg_cost: 200,
    eod_price: 220,
    position_value_native: 2200,
    position_value_base: 2000,
    cost_basis_base: 1800,
    unrealized_pnl_base: 200,
    unrealized_pnl_pct: 11.11,
    fx_rate_to_base: 0.9,
    report_date: "2026-12-29",
    ...overrides,
  };
}

function makeSnapshot(accounts: IbkrSnapshotDocument["accounts"]): IbkrSnapshotDocument {
  return {
    schema_version: 1,
    synced_at: "2026-12-29T12:00:00Z",
    source: "flex_api",
    statement_from: "2026-12-01",
    statement_to: "2026-12-29",
    accounts,
    resolved_instruments: [],
  };
}

function makeAccount(
  accountId: string,
  baseCurrency: string,
  positions: IbkrPosition[]
): IbkrSnapshotDocument["accounts"][number] {
  return {
    summary: {
      account_id: accountId,
      account_alias: accountId,
      base_currency: baseCurrency,
      report_date: "2026-12-29",
      nav_base: 10000,
      invested_base: 2000,
      cash_base: 8000,
      unrealized_pnl_base: 200,
      unrealized_pnl_pct: 11.11,
      realized_pnl_base: 0,
      mapped_positions_count: positions.length,
      unmapped_positions_count: 0,
    },
    positions,
    trades: [],
    cash_balances: [],
    cash_flows: [],
    nav_history: [],
  };
}

function makeQuote(
  symbol: string,
  price: number,
  currency = "USD"
): InstrumentSummary {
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
    price,
    change: 0,
    change_percent: 0,
    updated_at: "2026-12-29T12:00:00Z",
    stale: false,
  };
}

describe("buildIbkrHoldingsBySymbol", () => {
  it("returns an empty map for null or empty snapshots", () => {
    expect(buildIbkrHoldingsBySymbol(null, true).size).toBe(0);
    expect(buildIbkrHoldingsBySymbol(makeSnapshot([]), true).size).toBe(0);
  });

  it("preserves official IBKR EOD unrealized P&L, skips null portal_symbol, and normalizes symbol keys", () => {
    const snap = makeSnapshot([
      makeAccount("U1", "eur", [
        makePosition({
          portal_symbol: " aapl ",
          position_value_base: 2500,
          cost_basis_base: 2000,
          unrealized_pnl_base: 480,
          unrealized_pnl_pct: 24,
        }),
        makePosition({ portal_symbol: null, ibkr_symbol: "UNMAPPED" }),
      ]),
    ]);

    const map = buildIbkrHoldingsBySymbol(snap, false);
    expect(map.size).toBe(1);
    const aapl = map.get("AAPL");
    expect(aapl).toEqual({
      symbol: "AAPL",
      valueBase: 2500,
      baseCurrency: "EUR",
      quantity: 10,
      avgCost: 200,
      costBasisAvailable: true,
      nativeCurrency: "USD",
      unrealizedPnlBase: 480,
      unrealizedPnlPct: 24,
      usingLive: false,
      accountCount: 1,
      weightNavPct: 25,
    });
  });

  it("applies delta-based live quote overlay when enabled, mapped, and currency matches", () => {
    const snap = makeSnapshot([
      makeAccount("U1", "EUR", [
        makePosition({
          portal_symbol: "AAPL",
          mapped: true,
          currency: "USD",
          quantity: 10,
          multiplier: 1,
          eod_price: 220,
          fx_rate_to_base: 0.9,
          cost_basis_base: 1800,
          position_value_base: 1980,
          unrealized_pnl_base: 180,
          unrealized_pnl_pct: 10,
        }),
      ]),
    ]);

    const map = buildIbkrHoldingsBySymbol(snap, true, { AAPL: makeQuote("AAPL", 250, "USD") });
    const aapl = map.get("AAPL");
    expect(aapl?.usingLive).toBe(true);
    expect(aapl?.valueBase).toBeCloseTo(2250, 6);
    expect(aapl?.unrealizedPnlBase).toBeCloseTo(450, 6);
    expect(aapl?.unrealizedPnlPct).toBeCloseTo(25, 6);
    // Live delta = 10 * (250 - 220) * 0.9 = 270 -> adjusted NAV = 10270
    expect(aapl?.weightNavPct).toBeCloseTo((2250 / 10270) * 100, 6);
  });

  it("skips live quote overlay when quote currency mismatches holding currency (incl. GBp vs GBP)", () => {
    const snap = makeSnapshot([
      makeAccount("U1", "EUR", [
        makePosition({
          portal_symbol: "RACE.MI",
          mapped: true,
          currency: "USD",
          eod_price: 400,
          position_value_base: 380,
          cost_basis_base: 350,
          unrealized_pnl_base: 30,
          fx_rate_to_base: 0.95,
        }),
        makePosition({
          portal_symbol: "AZN.L",
          mapped: true,
          currency: "GBP",
          eod_price: 100,
          position_value_base: 1150,
          cost_basis_base: 1000,
          unrealized_pnl_base: 150,
          fx_rate_to_base: 1.15,
        }),
      ]),
    ]);

    const map = buildIbkrHoldingsBySymbol(snap, true, {
      "RACE.MI": makeQuote("RACE.MI", 388, "EUR"),
      "AZN.L": makeQuote("AZN.L", 10050, "GBp"),
    });
    expect(map.get("RACE.MI")?.usingLive).toBe(false);
    expect(map.get("RACE.MI")?.valueBase).toBe(380);
    expect(map.get("AZN.L")?.usingLive).toBe(false);
    expect(map.get("AZN.L")?.valueBase).toBe(1150);
  });

  it("returns null avgCost and unrealized P&L when cost basis is missing (flag or legacy zeros)", () => {
    const snap = makeSnapshot([
      makeAccount("U1", "EUR", [
        makePosition({
          portal_symbol: "NEWFLAG",
          cost_basis_available: false,
          avg_cost: 0,
          cost_basis_base: 0,
          position_value_base: 4430.56,
          unrealized_pnl_base: 0,
        }),
        makePosition({
          portal_symbol: "LEGACY",
          avg_cost: 0,
          cost_basis_base: 0,
          position_value_base: 591.85,
          unrealized_pnl_base: 591.85,
        }),
      ]),
    ]);

    const map = buildIbkrHoldingsBySymbol(snap, false);
    for (const sym of ["NEWFLAG", "LEGACY"]) {
      const h = map.get(sym);
      expect(h?.costBasisAvailable).toBe(false);
      expect(h?.avgCost).toBeNull();
      expect(h?.unrealizedPnlBase).toBeNull();
      expect(h?.unrealizedPnlPct).toBeNull();
    }
  });

  it("aggregates matching base currencies across multiple accounts and ignores incompatible ones", () => {
    const snap = makeSnapshot([
      makeAccount("U_USD", "USD", [
        makePosition({
          account_id: "U_USD",
          portal_symbol: "AAPL",
          quantity: 5,
          avg_cost: 150,
          position_value_base: 1000,
          cost_basis_base: 750,
          unrealized_pnl_base: 250,
        }),
      ]),
      makeAccount("U_EUR_1", "EUR", [
        makePosition({
          account_id: "U_EUR_1",
          portal_symbol: "AAPL",
          quantity: 10,
          avg_cost: 180,
          position_value_base: 2000,
          cost_basis_base: 1600,
          unrealized_pnl_base: 400,
        }),
      ]),
      makeAccount("U_EUR_2", "EUR", [
        makePosition({
          account_id: "U_EUR_2",
          portal_symbol: "AAPL",
          quantity: 20,
          avg_cost: 210,
          position_value_base: 4000,
          cost_basis_base: 3400,
          unrealized_pnl_base: 600,
        }),
      ]),
    ]);

    // Prefer U_EUR_1 so EUR accounts aggregate and U_USD is not summed into EUR.
    const map = buildIbkrHoldingsBySymbol(snap, false, undefined, "U_EUR_1");
    const aapl = map.get("AAPL");
    expect(aapl).toBeDefined();
    expect(aapl?.baseCurrency).toBe("EUR");
    expect(aapl?.quantity).toBe(30);
    expect(aapl?.valueBase).toBe(6000);
    expect(aapl?.avgCost).toBe(200);
    expect(aapl?.costBasisAvailable).toBe(true);
    expect(aapl?.unrealizedPnlBase).toBe(1000);
    expect(aapl?.unrealizedPnlPct).toBeCloseTo(20, 6);
    expect(aapl?.accountCount).toBe(2);
    // Combined EUR NAV = 10000 + 10000 = 20000 (USD account NAV excluded)
    expect(aapl?.weightNavPct).toBeCloseTo(30, 6);
  });

  it("returns null weightNavPct when account NAV is zero or negative", () => {
    const acct = makeAccount("U1", "USD", [
      makePosition({ portal_symbol: "AAPL", position_value_base: 500 }),
    ]);
    acct.summary.nav_base = 0;

    const map = buildIbkrHoldingsBySymbol(makeSnapshot([acct]), false);
    expect(map.get("AAPL")?.weightNavPct).toBeNull();
  });
});
