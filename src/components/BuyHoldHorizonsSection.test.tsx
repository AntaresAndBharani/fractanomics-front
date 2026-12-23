import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BuyHoldHorizonResult } from "../types/market";
import { BuyHoldHorizonsSection } from "./BuyHoldHorizonsSection";

const MOCK_HORIZONS: BuyHoldHorizonResult[] = [
  {
    horizon_id: "ytd",
    horizon_label: "YTD",
    requested_start_date: "2026-01-01",
    effective_start_date: "2026-01-02",
    end_date: "2026-12-22",
    elapsed_years: 0.97,
    capital_span_days: 210,
    status: "ready",
    return_basis: "split_adj_price_only",
    entries_count: 8,
    capital_deployed: 800,
    entry_fees: 0,
    current_value: 920,
    bh_profit: 120,
    total_return_pct: 15,
    xirr_pct: null,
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
    entries_count: 25,
    capital_deployed: 2500,
    entry_fees: 0,
    current_value: 1_502_500,
    bh_profit: 1_500_000,
    total_return_pct: 60,
    xirr_pct: 22.4,
    eligible_count: 8,
    market_total_assets: 10,
    excluded_count: 2,
    excluded_symbols: ["LATEIPO", "NEWCO"],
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
    eligible_count: 0,
    market_total_assets: 10,
    excluded_count: 0,
    excluded_symbols: [],
    missing_data_count: 0,
    error: "Timeout",
  },
];

describe("BuyHoldHorizonsSection", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("renders Tiles with Match badge, N/A (<1y), abbreviated M values, partial Retry, and switches to Table with Excluded modal", () => {
    const onApplyStartDate = vi.fn();
    const onRetryHorizon = vi.fn();
    const onRetryAll = vi.fn();
    const onSelectAllAssets = vi.fn();

    render(
      <BuyHoldHorizonsSection
        horizons={MOCK_HORIZONS}
        loading={false}
        progress={{ loaded: 10, total: 10, stage: "done" }}
        streamError={null}
        readyCount={2}
        totalCount={7}
        strategyId="norm200_1s"
        marketId="index:US500"
        currencyCode="USD"
        isMultiCurrency={false}
        buyPerTrade={100}
        userExcludedCount={1}
        totalScopeAssets={10}
        activeStartDate="2024-01-01"
        activeXirrPct={18.0}
        activeReturnPct={30.0}
        referenceEndDate="2026-12-22"
        onApplyStartDate={onApplyStartDate}
        onRetryHorizon={onRetryHorizon}
        onRetryAll={onRetryAll}
        onSelectAllAssets={onSelectAllAssets}
      />
    );

    // Custom subset pill & partial export button
    expect(screen.getByTestId("bh-horizons-custom-subset-pill")).toHaveTextContent(
      "Custom subset (9/10)"
    );
    expect(screen.getByTestId("bh-horizons-export-csv")).toHaveTextContent(
      "Export CSV (2/7)"
    );

    // YTD shows N/A (<1y)
    expect(screen.getByTestId("bh-horizon-tile-ytd")).toHaveTextContent("N/A (<1y)");
    // Y-2 shows Match badge and abbreviated >=1M value
    expect(screen.getByTestId("bh-horizon-match-y2")).toBeInTheDocument();
    expect(screen.getByTestId("bh-horizon-tile-y2")).toHaveTextContent("+$1.50M");

    // Per-horizon retry button on error tile
    fireEvent.click(screen.getByTestId("bh-horizon-retry-y5"));
    expect(onRetryHorizon).toHaveBeenCalledWith("y5");

    // Methodology popover opens and explains strict gate vs Card 8
    fireEvent.click(screen.getByTestId("bh-horizons-info-btn"));
    expect(screen.getByTestId("bh-horizons-info-popover")).toHaveTextContent(
      "Strict pre-start history gate"
    );

    // Clicking tile switches to Table & highlights row
    fireEvent.click(screen.getByTestId("bh-horizon-tile-ytd"));
    expect(screen.getByTestId("bh-horizons-table")).toBeInTheDocument();

    // Open searchable Excluded Symbols modal
    fireEvent.click(screen.getByTestId("bh-horizon-excl-btn-y2"));
    expect(screen.getByTestId("bh-horizon-excluded-modal")).toBeInTheDocument();
    fireEvent.change(screen.getByTestId("bh-horizon-excluded-search"), {
      target: { value: "LATE" },
    });
    expect(screen.getByText("LATEIPO")).toBeInTheDocument();
    expect(screen.queryByText("NEWCO")).not.toBeInTheDocument();

    // Explicit Apply button fires callback
    fireEvent.click(screen.getByTestId("bh-horizon-apply-ytd"));
    expect(onApplyStartDate).toHaveBeenCalledWith("2026-01-01");
  });

  it("renders empty-selection state with Select all action when all assets excluded", () => {
    const onSelectAllAssets = vi.fn();
    render(
      <BuyHoldHorizonsSection
        horizons={MOCK_HORIZONS}
        loading={false}
        progress={{ loaded: 0, total: 0, stage: "done" }}
        streamError={null}
        readyCount={0}
        totalCount={7}
        strategyId="norm200_1s"
        marketId="index:US500"
        currencyCode="USD"
        isMultiCurrency={false}
        buyPerTrade={100}
        userExcludedCount={10}
        totalScopeAssets={10}
        activeStartDate={null}
        activeXirrPct={null}
        activeReturnPct={null}
        referenceEndDate="2026-12-22"
        onApplyStartDate={vi.fn()}
        onRetryHorizon={vi.fn()}
        onRetryAll={vi.fn()}
        onSelectAllAssets={onSelectAllAssets}
      />
    );
    expect(screen.getByTestId("bh-horizons-empty-selection")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Select all" }));
    expect(onSelectAllAssets).toHaveBeenCalledTimes(1);
  });

  it("renders empty-scope state instead of pulsing skeletons when totalScopeAssets is 0", () => {
    render(
      <BuyHoldHorizonsSection
        horizons={[
          {
            ...MOCK_HORIZONS[0],
            status: "pending",
          },
        ]}
        loading={false}
        progress={{ loaded: 0, total: 0, stage: "idle" }}
        streamError={null}
        readyCount={0}
        totalCount={7}
        strategyId="norm200_1s"
        marketId="index:US100"
        ruleTag="top_3_excl3"
        currencyCode="USD"
        isMultiCurrency={false}
        buyPerTrade={100}
        userExcludedCount={0}
        totalScopeAssets={0}
        activeStartDate={null}
        activeXirrPct={null}
        activeReturnPct={null}
        referenceEndDate={null}
        onApplyStartDate={vi.fn()}
        onRetryHorizon={vi.fn()}
        onRetryAll={vi.fn()}
        onSelectAllAssets={vi.fn()}
      />
    );
    expect(screen.getByTestId("bh-horizons-empty-scope")).toHaveTextContent(
      "No assets in this scope."
    );
    expect(screen.queryByTestId("bh-horizons-tiles")).not.toBeInTheDocument();
  });
});
