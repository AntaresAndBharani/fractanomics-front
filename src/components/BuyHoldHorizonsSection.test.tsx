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
    entries_count: 25,
    capital_deployed: 2500,
    entry_fees: 0,
    current_value: 1_502_500,
    bh_profit: 1_500_000,
    total_return_pct: 60,
    xirr_pct: 22.4,
    start_year_end_date: "2024-12-31",
    start_year_entries_count: 6,
    start_year_capital_deployed: 600,
    start_year_entry_fees: 0,
    start_year_current_value: 720,
    start_year_bh_profit: 120,
    start_year_return_pct: 20,
    eligible_count: 8,
    market_total_assets: 10,
    excluded_count: 2,
    excluded_symbols: ["LATEIPO", "NEWCO"],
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
    entries_count: 10,
    capital_deployed: 1000,
    entry_fees: 0,
    current_value: 1300,
    bh_profit: 300,
    total_return_pct: 30,
    xirr_pct: 12.1,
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
    error: "Timeout",
  },
];

describe("BuyHoldHorizonsSection", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("renders Tiles with Since YYYY, Match badge, standalone start-year row, partial Retry, and switches to Table with Excluded modal", () => {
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
        readyCount={3}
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
      "Export CSV (3/7)"
    );

    // YTD shows N/A (<1y), Since 2026, and omits redundant start-year profit
    expect(screen.getByTestId("bh-horizon-tile-ytd")).toHaveTextContent("N/A (<1y)");
    expect(screen.getByTestId("bh-horizon-tile-ytd")).toHaveTextContent("Since 2026");
    expect(screen.getByTestId("bh-horizon-sy-ytd")).toHaveTextContent("Current year (YTD)");

    // Y-2 keeps Since 2024 visible alongside Match badge, shows abbreviated >=1M value & start-year row
    expect(screen.getByTestId("bh-horizon-match-y2")).toBeInTheDocument();
    expect(screen.getByTestId("bh-horizon-tile-y2")).toHaveTextContent("Since 2024");
    expect(screen.getByTestId("bh-horizon-tile-y2")).toHaveTextContent("+$1.50M");
    expect(screen.getByTestId("bh-horizon-sy-y2")).toHaveTextContent("2024:+$120.00+20.0%");
    expect(screen.getByTestId("bh-horizon-tile-y2").getAttribute("title")).toContain(
      "2024 only (2024-01-01 → 2024-12-31): +$120.00 (+20.00%, 6 entries)"
    );

    // Y-3 renders 0 entries cleanly in start-year row
    expect(screen.getByTestId("bh-horizon-sy-y3")).toHaveTextContent("2023:0 entries");

    // Per-horizon retry button on error tile
    expect(screen.getByTestId("bh-horizon-tile-y5")).toHaveTextContent("Since 2021");
    fireEvent.click(screen.getByTestId("bh-horizon-retry-y5"));
    expect(onRetryHorizon).toHaveBeenCalledWith("y5");

    // Methodology popover opens and explains cumulative, Start Year Only, and strict gate
    fireEvent.click(screen.getByTestId("bh-horizons-info-btn"));
    const popover = screen.getByTestId("bh-horizons-info-popover");
    expect(popover).toHaveTextContent("Strict pre-start history gate");
    expect(popover).toHaveTextContent("Start Year Only");

    // Clicking tile switches to Table & highlights row
    fireEvent.click(screen.getByTestId("bh-horizon-tile-ytd"));
    expect(screen.getByTestId("bh-horizons-table")).toBeInTheDocument();
    expect(screen.getByTestId("bh-horizon-row-sy-ytd")).toHaveTextContent("Same as YTD");
    expect(screen.getByTestId("bh-horizon-row-sy-y2")).toHaveTextContent("+$120.00");
    expect(screen.getByTestId("bh-horizon-row-sy-y2")).toHaveTextContent("2024 · +20.00% · 6 ent.");
    expect(screen.getByTestId("bh-horizon-row-sy-y3")).toHaveTextContent("2023 · 0 entries");

    // Sorting by Start Year Only puts y2 (non-null) before ytd and y3
    fireEvent.click(screen.getByRole("button", { name: "Start Year Only" }));
    const firstBodyRow = screen.getByTestId("bh-horizons-table").querySelector("tbody tr");
    expect(firstBodyRow).toHaveAttribute("data-testid", "bh-horizon-row-y2");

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

  it("safely renders legacy payloads missing start_year_* fields without crashing or faking 0 entries", () => {
    const legacyHorizon = {
      ...MOCK_HORIZONS[1],
      start_year_end_date: undefined,
      start_year_entries_count: undefined,
      start_year_capital_deployed: undefined,
      start_year_entry_fees: undefined,
      start_year_current_value: undefined,
      start_year_bh_profit: undefined,
      start_year_return_pct: undefined,
    } as unknown as BuyHoldHorizonResult;

    const partialReturnMissing = {
      ...MOCK_HORIZONS[2],
      start_year_entries_count: 2,
      start_year_bh_profit: -50.25,
      start_year_return_pct: undefined,
    } as unknown as BuyHoldHorizonResult;

    render(
      <BuyHoldHorizonsSection
        horizons={[legacyHorizon, partialReturnMissing]}
        loading={false}
        progress={{ loaded: 2, total: 2, stage: "done" }}
        streamError={null}
        readyCount={2}
        totalCount={2}
        strategyId="norm200_1s"
        marketId="index:US500"
        currencyCode="USD"
        isMultiCurrency={false}
        buyPerTrade={100}
        userExcludedCount={0}
        totalScopeAssets={10}
        activeStartDate={null}
        activeXirrPct={null}
        activeReturnPct={null}
        referenceEndDate="2026-12-22"
        onApplyStartDate={vi.fn()}
        onRetryHorizon={vi.fn()}
        onRetryAll={vi.fn()}
        onSelectAllAssets={vi.fn()}
      />
    );

    expect(screen.getByTestId("bh-horizon-sy-y2")).toHaveTextContent("2024:—");
    expect(screen.getByTestId("bh-horizon-sy-y2")).not.toHaveTextContent("0 entries");
    expect(screen.getByTestId("bh-horizon-sy-y3")).toHaveTextContent("2023:-$50.25");

    fireEvent.click(screen.getByTestId("bh-horizon-tile-y2"));
    expect(screen.getByTestId("bh-horizon-row-sy-y2")).toHaveTextContent("—");
    expect(screen.getByTestId("bh-horizon-row-sy-y3")).toHaveTextContent("-$50.25");
    expect(screen.getByTestId("bh-horizon-row-sy-y3")).toHaveTextContent("2023 · — · 2 ent.");
  });

  it("switches to Chart mode, persists 'chart' in localStorage, retains metric/scale across tab switches, and falls back on invalid storage values", () => {
    const { unmount } = render(
      <BuyHoldHorizonsSection
        horizons={MOCK_HORIZONS}
        loading={false}
        progress={{ loaded: 10, total: 10, stage: "done" }}
        streamError={null}
        readyCount={3}
        totalCount={7}
        strategyId="norm200_1s"
        marketId="index:US500"
        currencyCode="USD"
        isMultiCurrency={false}
        buyPerTrade={100}
        userExcludedCount={0}
        totalScopeAssets={10}
        activeStartDate="2024-01-01"
        activeXirrPct={18.0}
        activeReturnPct={30.0}
        referenceEndDate="2026-12-22"
        onApplyStartDate={vi.fn()}
        onRetryHorizon={vi.fn()}
        onRetryAll={vi.fn()}
        onSelectAllAssets={vi.fn()}
      />
    );

    // Switch to Chart tab and verify persistence
    fireEvent.click(screen.getByTestId("bh-horizons-view-chart"));
    expect(screen.getByTestId("bh-horizons-chart-view")).toBeInTheDocument();
    expect(screen.getByTestId("bh-horizons-view-chart")).toHaveAttribute("aria-pressed", "true");
    expect(window.localStorage.getItem("fractanomics.horizons.viewMode")).toBe("chart");

    // Pick % Return + Log, switch to Tiles, then back to Chart -> state retained
    fireEvent.click(screen.getByTestId("bh-chart-metric-return_pct"));
    fireEvent.click(screen.getByTestId("bh-chart-scale-log"));
    fireEvent.click(screen.getByTestId("bh-horizons-view-tiles"));
    expect(screen.getByTestId("bh-horizons-tiles")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("bh-horizons-view-chart"));
    expect(screen.getByTestId("bh-chart-metric-return_pct")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("bh-chart-scale-log")).toHaveAttribute("aria-pressed", "true");

    // Desktop View in Table switches back to Table and highlights the row
    fireEvent.click(screen.getByTestId("bh-chart-view-table-btn"));
    expect(screen.getByTestId("bh-horizons-table")).toBeInTheDocument();
    expect(screen.getByTestId("bh-horizon-row-y2").className).toContain("bg-cyan-50/70");

    unmount();

    // Persisted "chart" restores cleanly on remount
    window.localStorage.setItem("fractanomics.horizons.viewMode", "chart");
    const r2 = render(
      <BuyHoldHorizonsSection
        horizons={MOCK_HORIZONS}
        loading={false}
        progress={{ loaded: 10, total: 10, stage: "done" }}
        streamError={null}
        readyCount={3}
        totalCount={7}
        strategyId="norm200_1s"
        marketId="index:US500"
        currencyCode="USD"
        isMultiCurrency={false}
        buyPerTrade={100}
        userExcludedCount={0}
        totalScopeAssets={10}
        activeStartDate="2024-01-01"
        activeXirrPct={18.0}
        activeReturnPct={30.0}
        referenceEndDate="2026-12-22"
        onApplyStartDate={vi.fn()}
        onRetryHorizon={vi.fn()}
        onRetryAll={vi.fn()}
        onSelectAllAssets={vi.fn()}
      />
    );
    expect(screen.getByTestId("bh-horizons-chart-view")).toBeInTheDocument();
    r2.unmount();

    // Invalid stored value falls back safely to "tiles"
    window.localStorage.setItem("fractanomics.horizons.viewMode", "bogus");
    render(
      <BuyHoldHorizonsSection
        horizons={MOCK_HORIZONS}
        loading={false}
        progress={{ loaded: 10, total: 10, stage: "done" }}
        streamError={null}
        readyCount={3}
        totalCount={7}
        strategyId="norm200_1s"
        marketId="index:US500"
        currencyCode="USD"
        isMultiCurrency={false}
        buyPerTrade={100}
        userExcludedCount={0}
        totalScopeAssets={10}
        activeStartDate="2024-01-01"
        activeXirrPct={18.0}
        activeReturnPct={30.0}
        referenceEndDate="2026-12-22"
        onApplyStartDate={vi.fn()}
        onRetryHorizon={vi.fn()}
        onRetryAll={vi.fn()}
        onSelectAllAssets={vi.fn()}
      />
    );
    expect(screen.getByTestId("bh-horizons-tiles")).toBeInTheDocument();
  });
});
