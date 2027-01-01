import { describe, expect, it } from "vitest";
import type { IbkrPositionViewRow } from "../types/ibkr";
import { buildIbkrTabCsv } from "./ibkrCsv";

function makePositionRow(
  overrides: Partial<IbkrPositionViewRow> = {}
): IbkrPositionViewRow {
  return {
    account_id: "U10924821",
    ibkr_symbol: "LMT",
    portal_symbol: "LMT",
    mapped: true,
    description: "LOCKHEED MARTIN CORP",
    asset_category: "STK",
    listing_exchange: "NYSE",
    isin: "US5398301094",
    conid: "9049",
    currency: "USD",
    quantity: 1,
    multiplier: 1,
    avg_cost: 500,
    eod_price: 600,
    position_value_native: 600,
    position_value_base: 596.97,
    cost_basis_base: 500,
    unrealized_pnl_base: 96.97,
    unrealized_pnl_pct: 19.394,
    fx_rate_to_base: 1,
    report_date: "2026-12-29",
    markPrice: 600,
    usingLive: true,
    liveSkippedReason: null,
    liveQuoteCurrency: null,
    costBasisAvailable: true,
    displayValueBase: 596.97,
    displayUnrealizedBase: 96.97,
    displayUnrealizedPct: 19.394,
    intradayDeltaBase: 0,
    weightNavPct: 5.2699,
    ...overrides,
  };
}

describe("buildIbkrTabCsv", () => {
  it("exports Weight (% NAV) column for positions with 2-decimal precision and empty cell when null", () => {
    const csv = buildIbkrTabCsv("positions", "U***4821", "USD", {
      positions: [
        makePositionRow({ portal_symbol: "LMT", weightNavPct: 5.2699 }),
        makePositionRow({
          portal_symbol: "NVDA",
          ibkr_symbol: "NVDA",
          usingLive: false,
          weightNavPct: null,
        }),
      ],
      trades: [],
      cashBalances: [],
      cashFlows: [],
    });

    const lines = csv.trim().split("\n");
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe(
      "Account,Symbol,IBKR Symbol,Asset Class,Currency,Quantity,Avg Cost,Mark Price,Price Source,Value (USD),Weight (% NAV),Unrealized P&L (USD),Unrealized %"
    );
    expect(lines[1]).toBe(
      "U***4821,LMT,LMT,STK,USD,1,500.0000,600.0000,LIVE,596.97,5.27,96.97,19.39"
    );
    expect(lines[2]).toBe(
      "U***4821,NVDA,NVDA,STK,USD,1,500.0000,600.0000,EOD,596.97,,96.97,19.39"
    );
  });

  it("exports blank Avg Cost and Unrealized P&L cells when cost basis is unavailable", () => {
    const csv = buildIbkrTabCsv("positions", "U***4821", "EUR", {
      positions: [
        makePositionRow({
          portal_symbol: "IGLN.DE",
          ibkr_symbol: "IGLN",
          currency: "EUR",
          avg_cost: 0,
          costBasisAvailable: false,
          displayUnrealizedBase: null,
          displayUnrealizedPct: null,
          displayValueBase: 4430.56,
          weightNavPct: 39.1,
        }),
      ],
      trades: [],
      cashBalances: [],
      cashFlows: [],
    });
    const lines = csv.trim().split("\n");
    expect(lines[1]).toBe(
      "U***4821,IGLN.DE,IGLN,STK,EUR,1,,600.0000,LIVE,4430.56,39.10,,"
    );
  });
});
