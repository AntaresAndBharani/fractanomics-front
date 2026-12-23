import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { BuyHoldHorizonResult } from "../types/market";
import { BuyHoldHorizonSheet } from "./BuyHoldHorizonSheet";

const SHEET_HORIZONS: BuyHoldHorizonResult[] = [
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
    entries_count: 8,
    capital_deployed: 800,
    entry_fees: 0,
    current_value: 920,
    bh_profit: 120,
    total_return_pct: 15,
    xirr_pct: null,
    start_year_end_date: "2026-12-22",
    start_year_entries_count: 8,
    start_year_capital_deployed: 800,
    start_year_entry_fees: 0,
    start_year_current_value: 920,
    start_year_bh_profit: 120,
    start_year_return_pct: 15,
    eligible_count: 10,
    market_total_assets: 10,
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
    entries_count: 20,
    capital_deployed: 2000,
    entry_fees: 0,
    current_value: 2800,
    bh_profit: 800,
    total_return_pct: 40,
    xirr_pct: 18.2,
    start_year_end_date: "2024-12-31",
    start_year_entries_count: 5,
    start_year_capital_deployed: 500,
    start_year_entry_fees: 0,
    start_year_current_value: 610,
    start_year_bh_profit: 110,
    start_year_return_pct: 22,
    eligible_count: 9,
    market_total_assets: 10,
    excluded_count: 1,
    excluded_symbols: ["NEWCO"],
    missing_data_count: 0,
    error: null,
  },
  {
    horizon_id: "y3",
    horizon_label: "Y-3",
    requested_start_date: "2023-01-01",
    effective_start_date: "2023-01-03",
    end_date: "2026-12-22",
    elapsed_years: 3.97,
    capital_span_days: 1050,
    status: "ready",
    return_basis: "split_adj_price_only",
    entries_count: 12,
    capital_deployed: 1200,
    entry_fees: 0,
    current_value: 1560,
    bh_profit: 360,
    total_return_pct: 30,
    xirr_pct: 11.5,
    start_year_end_date: "2023-12-29",
    start_year_entries_count: 0,
    start_year_capital_deployed: 0,
    start_year_entry_fees: 0,
    start_year_current_value: 0,
    start_year_bh_profit: 0,
    start_year_return_pct: null,
    eligible_count: 9,
    market_total_assets: 10,
    excluded_count: 1,
    excluded_symbols: ["NEWCO"],
    missing_data_count: 0,
    error: null,
  },
  {
    horizon_id: "y5",
    horizon_label: "Y-5",
    requested_start_date: "2021-01-01",
    effective_start_date: null,
    end_date: null,
    elapsed_years: null,
    capital_span_days: null,
    status: "error",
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
    market_total_assets: 10,
    excluded_count: 0,
    excluded_symbols: [],
    missing_data_count: 0,
    error: "Upstream timeout",
  },
];

describe("BuyHoldHorizonSheet", () => {
  it("renders Since YYYY subtitle, cumulative card label, and standalone start-year card for populated horizon", () => {
    render(
      <BuyHoldHorizonSheet
        open
        horizons={SHEET_HORIZONS}
        selectedHorizonId="y2"
        onSelectHorizon={vi.fn()}
        onClose={vi.fn()}
        onApplyStartDate={vi.fn()}
        onRetryHorizon={vi.fn()}
        onOpenExcluded={vi.fn()}
        activeStartDate={null}
        activeXirrPct={15}
        activeReturnPct={20}
        currencyCode="USD"
        isMultiCurrency={false}
      />
    );

    const sheet = screen.getByTestId("bh-horizon-sheet");
    expect(sheet).toHaveTextContent("Since 2024-01-01 → 2026-12-22");
    expect(sheet).toHaveTextContent("B&H Profit (Since 2024)");
    const syCard = screen.getByTestId("bh-horizon-sheet-start-year");
    expect(syCard).toHaveTextContent("2024 Only (Standalone B&H)");
    expect(syCard).toHaveTextContent("2024-01-01 → 2024-12-31");
    expect(syCard).toHaveTextContent("+$110.00");
    expect(syCard).toHaveTextContent("+22.00% · 5 entries");
  });

  it("renders YTD note, 0-entry start-year state, and error retry cleanly", () => {
    const onRetryHorizon = vi.fn();
    const { rerender } = render(
      <BuyHoldHorizonSheet
        open
        horizons={SHEET_HORIZONS}
        selectedHorizonId="ytd"
        onSelectHorizon={vi.fn()}
        onClose={vi.fn()}
        onApplyStartDate={vi.fn()}
        onRetryHorizon={onRetryHorizon}
        onOpenExcluded={vi.fn()}
        activeStartDate={null}
        activeXirrPct={null}
        activeReturnPct={null}
        currencyCode="USD"
        isMultiCurrency={false}
      />
    );

    expect(screen.getByTestId("bh-horizon-sheet-start-year")).toHaveTextContent(
      "matches YTD cumulative profit above"
    );

    rerender(
      <BuyHoldHorizonSheet
        open
        horizons={SHEET_HORIZONS}
        selectedHorizonId="y3"
        onSelectHorizon={vi.fn()}
        onClose={vi.fn()}
        onApplyStartDate={vi.fn()}
        onRetryHorizon={onRetryHorizon}
        onOpenExcluded={vi.fn()}
        activeStartDate={null}
        activeXirrPct={null}
        activeReturnPct={null}
        currencyCode="USD"
        isMultiCurrency={false}
      />
    );
    expect(screen.getByTestId("bh-horizon-sheet-start-year")).toHaveTextContent(
      "0 entries in 2023"
    );

    rerender(
      <BuyHoldHorizonSheet
        open
        horizons={SHEET_HORIZONS}
        selectedHorizonId="y5"
        onSelectHorizon={vi.fn()}
        onClose={vi.fn()}
        onApplyStartDate={vi.fn()}
        onRetryHorizon={onRetryHorizon}
        onOpenExcluded={vi.fn()}
        activeStartDate={null}
        activeXirrPct={null}
        activeReturnPct={null}
        currencyCode="USD"
        isMultiCurrency={false}
      />
    );
    expect(screen.queryByTestId("bh-horizon-sheet-start-year")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetryHorizon).toHaveBeenCalledWith("y5");
  });

  it("renders em-dash safely on legacy payloads missing start_year_* fields", () => {
    const legacy = {
      ...SHEET_HORIZONS[1],
      start_year_end_date: undefined,
      start_year_entries_count: undefined,
      start_year_bh_profit: undefined,
      start_year_return_pct: undefined,
    } as unknown as BuyHoldHorizonResult;
    render(
      <BuyHoldHorizonSheet
        open
        horizons={[legacy]}
        selectedHorizonId="y2"
        onSelectHorizon={vi.fn()}
        onClose={vi.fn()}
        onApplyStartDate={vi.fn()}
        onRetryHorizon={vi.fn()}
        onOpenExcluded={vi.fn()}
        activeStartDate={null}
        activeXirrPct={null}
        activeReturnPct={null}
        currencyCode="USD"
        isMultiCurrency={false}
      />
    );
    const syCard = screen.getByTestId("bh-horizon-sheet-start-year");
    expect(syCard).toHaveTextContent("—");
    expect(syCard).not.toHaveTextContent("0 entries");
  });
});
