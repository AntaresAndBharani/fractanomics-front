import { describe, expect, it } from "vitest";
import type { BuyHoldHorizonResult } from "../types/market";
import {
  BUY_HOLD_HORIZONS_CSV_HEADERS,
  buildBuyHoldHorizonsCsv,
  buildBuyHoldHorizonsCsvFilename,
  computeHorizonDeltas,
} from "./buyHoldHorizonsCsv";

const SAMPLE_HORIZONS: BuyHoldHorizonResult[] = [
  {
    horizon_id: "ytd",
    horizon_label: "YTD",
    requested_start_date: "2026-01-01",
    effective_start_date: "2026-01-02",
    end_date: "2026-12-22",
    elapsed_years: 0.97,
    capital_span_days: 220,
    status: "ready",
    return_basis: "split_adj_price_only",
    entries_count: 10,
    capital_deployed: 1000,
    entry_fees: 0,
    current_value: 1120,
    bh_profit: 120,
    total_return_pct: 12,
    xirr_pct: null,
    start_year_end_date: "2026-12-22",
    start_year_entries_count: 10,
    start_year_capital_deployed: 1000,
    start_year_entry_fees: 0,
    start_year_current_value: 1120,
    start_year_bh_profit: 120,
    start_year_return_pct: 12,
    eligible_count: 50,
    market_total_assets: 50,
    excluded_count: 0,
    excluded_symbols: [],
    missing_data_count: 0,
    error: null,
  },
  {
    horizon_id: "y2",
    horizon_label: "Y-2",
    requested_start_date: "2024-01-01",
    effective_start_date: "2024-01-02",
    end_date: "2026-12-22",
    elapsed_years: 2.97,
    capital_span_days: 900,
    status: "ready",
    return_basis: "split_adj_price_only",
    entries_count: 40,
    capital_deployed: 4000,
    entry_fees: 4,
    current_value: 5600,
    bh_profit: 1596,
    total_return_pct: 39.9,
    xirr_pct: 18.5,
    start_year_end_date: "2024-12-31",
    start_year_entries_count: 12,
    start_year_capital_deployed: 1200,
    start_year_entry_fees: 1.2,
    start_year_current_value: 1441.2,
    start_year_bh_profit: 240,
    start_year_return_pct: 20,
    eligible_count: 48,
    market_total_assets: 50,
    excluded_count: 2,
    excluded_symbols: ["NEW1", "NEW2"],
    missing_data_count: 0,
    error: null,
  },
  {
    horizon_id: "y20",
    horizon_label: "Y-20",
    requested_start_date: "2006-01-01",
    effective_start_date: null,
    end_date: null,
    elapsed_years: null,
    capital_span_days: null,
    status: "pending",
    return_basis: "split_adj_price_only",
    entries_count: 0,
    capital_deployed: 0,
    entry_fees: 0,
    current_value: 0,
    bh_profit: 0,
    total_return_pct: null,
    xirr_pct: null,
    start_year_end_date: null,
    start_year_entries_count: 0,
    start_year_capital_deployed: 0,
    start_year_entry_fees: 0,
    start_year_current_value: 0,
    start_year_bh_profit: 0,
    start_year_return_pct: null,
    eligible_count: 0,
    market_total_assets: 50,
    excluded_count: 0,
    excluded_symbols: [],
    missing_data_count: 0,
    error: null,
  },
];

describe("buyHoldHorizonsCsv", () => {
  it("emits exact 29-column UTF-8 CSV without BOM and skips pending rows", () => {
    const csv = buildBuyHoldHorizonsCsv({
      horizons: SAMPLE_HORIZONS,
      strategyId: "norm200_1s",
      marketId: "index:US500",
      currencyCode: "USD",
      buyPerTrade: 100,
      selectionMode: "all",
      activeXirrPct: 15.0,
      activeReturnPct: 10.0,
      asOfEndDate: "2026-12-22",
    });

    expect(csv.charCodeAt(0)).not.toBe(0xfeff);
    const lines = csv.split("\n");
    expect(lines.length).toBe(3); // header + ytd + y2 (pending y20 skipped)
    const headerCols = lines[0].split(",");
    expect(headerCols).toEqual([...BUY_HOLD_HORIZONS_CSV_HEADERS]);
    expect(headerCols.length).toBe(29);
    expect(lines[2]).toContain("3.5"); // delta XIRR = 18.5 - 15.0
    expect(lines[2]).toContain("29.9"); // delta return = 39.9 - 10.0
    expect(lines[2].endsWith("2024-12-31,12,1200,240,20")).toBe(true);
    expect(lines[1].endsWith("2026-12-22,10,1000,120,12")).toBe(true);
  });

  it("builds spec-compliant filename", () => {
    const name = buildBuyHoldHorizonsCsvFilename({
      marketId: "index:IBEX35",
      strategyId: "norm200_1s",
      buyPerTrade: 250,
      currencyCode: "EUR",
      asOfEndDate: "2026-12-22",
    });
    expect(name).toBe(
      "bh_profit_horizons_index_ibex35_norm200_1s_250eur_asof_2026-12-22.csv"
    );
  });

  it("computes null deltas for non-ready horizons", () => {
    const d = computeHorizonDeltas(SAMPLE_HORIZONS[2], 15, 10);
    expect(d.deltaXirrPp).toBeNull();
    expect(d.deltaReturnPp).toBeNull();
  });

  it("tags filename and market_id when ruleTag is provided while preserving 29 columns", () => {
    const name = buildBuyHoldHorizonsCsvFilename({
      marketId: "index:US100",
      ruleTag: "top_25pct_excl1",
      strategyId: "norm200_1s",
      buyPerTrade: 100,
      currencyCode: "USD",
      asOfEndDate: "2026-12-22",
    });
    expect(name).toBe(
      "bh_profit_horizons_index_us100_top_25pct_excl1_norm200_1s_100usd_asof_2026-12-22.csv"
    );

    const csv = buildBuyHoldHorizonsCsv({
      horizons: SAMPLE_HORIZONS,
      strategyId: "norm200_1s",
      marketId: "index:US100",
      ruleTag: "top_25pct_excl1",
      currencyCode: "USD",
      buyPerTrade: 100,
      selectionMode: "all",
      activeXirrPct: null,
      activeReturnPct: null,
      asOfEndDate: "2026-12-22",
    });
    const lines = csv.split("\n");
    const headerCols = lines[0].split(",");
    expect(headerCols).toEqual([...BUY_HOLD_HORIZONS_CSV_HEADERS]);
    expect(headerCols.length).toBe(29);
    expect(lines[1]).toContain("index:US100|top_25pct_excl1");
  });
});
