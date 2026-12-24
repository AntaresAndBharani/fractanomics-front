import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import type { BuyHoldHorizonResult } from "../types/market";
import type { HorizonChartMetric, HorizonChartScale } from "../utils/buyHoldHorizonsChart";
import { BuyHoldHorizonsChartView } from "./BuyHoldHorizonsChartView";

const SAMPLE_HORIZONS: BuyHoldHorizonResult[] = [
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
    entries_count: 19,
    capital_deployed: 1900,
    entry_fees: 0,
    current_value: 2001.04,
    bh_profit: 101.04,
    total_return_pct: 5.32,
    xirr_pct: null,
    start_year_end_date: "2026-12-22",
    start_year_entries_count: 19,
    start_year_capital_deployed: 1900,
    start_year_entry_fees: 0,
    start_year_current_value: 2001.04,
    start_year_bh_profit: 101.04,
    start_year_return_pct: 5.32,
    eligible_count: 9,
    market_total_assets: 10,
    excluded_count: 1,
    excluded_symbols: ["PLTR"],
    missing_data_count: 0,
    error: null,
  },
  {
    horizon_id: "y1",
    horizon_label: "Y-1",
    requested_start_date: "2025-01-01",
    effective_start_date: "2025-01-02",
    end_date: "2026-12-22",
    elapsed_years: 1.97,
    capital_span_days: 690,
    status: "ready",
    return_basis: "split_adj_price_only",
    entries_count: 32,
    capital_deployed: 3200,
    entry_fees: 0,
    current_value: 2745.6,
    bh_profit: -454.4,
    total_return_pct: -14.2,
    xirr_pct: -9.85,
    start_year_end_date: "2025-12-31",
    start_year_entries_count: 20,
    start_year_capital_deployed: 2000,
    start_year_entry_fees: 0,
    start_year_current_value: 1760,
    start_year_bh_profit: -240,
    start_year_return_pct: -12,
    eligible_count: 9,
    market_total_assets: 10,
    excluded_count: 1,
    excluded_symbols: ["PLTR"],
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
  {
    horizon_id: "y20",
    horizon_label: "Y-20",
    requested_start_date: "2006-01-01",
    effective_start_date: "2006-01-03",
    end_date: "2026-12-22",
    elapsed_years: 20.97,
    capital_span_days: 7630,
    status: "ready",
    return_basis: "split_adj_price_only",
    entries_count: 190,
    capital_deployed: 19000,
    entry_fees: 0,
    current_value: 898331,
    bh_profit: 879331,
    total_return_pct: 4628.06,
    xirr_pct: 30.67,
    start_year_end_date: "2006-12-29",
    start_year_entries_count: 14,
    start_year_capital_deployed: 1400,
    start_year_entry_fees: 0,
    start_year_current_value: 1618.34,
    start_year_bh_profit: 218.34,
    start_year_return_pct: 15.6,
    eligible_count: 6,
    market_total_assets: 10,
    excluded_count: 4,
    excluded_symbols: ["TSLA", "META", "AVGO", "PLTR"],
    missing_data_count: 0,
    error: null,
  },
];

function StatefulChartWrapper(props: {
  horizons?: readonly BuyHoldHorizonResult[];
  isMobile?: boolean;
  currencyCode?: string;
  isMultiCurrency?: boolean;
  activeStartDate?: string | null;
  onApplyStartDate?: (iso: string) => void;
  onOpenExcluded?: (h: BuyHoldHorizonResult) => void;
  onViewInTable?: (id: BuyHoldHorizonResult["horizon_id"]) => void;
  onOpenSheet?: (id: BuyHoldHorizonResult["horizon_id"]) => void;
  onRetryHorizon?: (id: BuyHoldHorizonResult["horizon_id"]) => void;
  onSwitchToTiles?: () => void;
}) {
  const [metric, setMetric] = useState<HorizonChartMetric>("profit");
  const [scale, setScale] = useState<HorizonChartScale>("linear");
  return (
    <BuyHoldHorizonsChartView
      horizons={props.horizons ?? SAMPLE_HORIZONS}
      loading={false}
      currencyCode={props.currencyCode ?? "USD"}
      isMultiCurrency={props.isMultiCurrency ?? false}
      activeStartDate={props.activeStartDate ?? "2006-01-01"}
      activeXirrPct={30.67}
      activeReturnPct={4628.06}
      isMobile={props.isMobile ?? false}
      metric={metric}
      scale={scale}
      onMetricChange={setMetric}
      onScaleChange={setScale}
      onApplyStartDate={props.onApplyStartDate ?? vi.fn()}
      onOpenExcluded={props.onOpenExcluded ?? vi.fn()}
      onViewInTable={props.onViewInTable ?? vi.fn()}
      onOpenSheet={props.onOpenSheet ?? vi.fn()}
      onRetryHorizon={props.onRetryHorizon ?? vi.fn()}
      onSwitchToTiles={props.onSwitchToTiles ?? vi.fn()}
    />
  );
}

describe("BuyHoldHorizonsChartView", () => {
  it("renders default matched readout, Cost Basis markers in Profit+Log, disables Log on XIRR while remembering scale, and renders mixed-eligibility notice", () => {
    render(<StatefulChartWrapper />);

    // Matched Y-20 selected by default
    expect(screen.getByTestId("bh-chart-readout")).toHaveTextContent("Y-20");
    expect(screen.getByTestId("bh-chart-readout-primary")).toHaveTextContent("+$879,331.00");
    expect(screen.getByTestId("bh-chart-readout-sy")).toHaveTextContent("2006: +$218.34 (+15.6%)");
    expect(screen.getByTestId("bh-chart-apply-btn")).toBeDisabled();
    expect(screen.getByTestId("bh-chart-mixed-eligibility-notice")).toBeInTheDocument();

    // Profit + Log shows Market Value legend and Cost Basis tick markers
    fireEvent.click(screen.getByTestId("bh-chart-scale-log"));
    expect(screen.getByTestId("bh-chart-log-legend")).toHaveTextContent("Log: Market Value");
    expect(screen.getByTestId("bh-chart-basis-marker-y20")).toBeInTheDocument();
    expect(screen.getByTestId("bh-chart-basis-marker-ytd")).toBeInTheDocument();

    // Switch to XIRR -> Log is disabled, YTD bar renders <1y
    fireEvent.click(screen.getByTestId("bh-chart-metric-xirr_pct"));
    expect(screen.getByTestId("bh-chart-scale-log")).toBeDisabled();
    expect(screen.getByTestId("bh-chart-bar-ytd")).toHaveTextContent("<1y");

    // Return to % Return -> remembered Log scale re-activates as Growth Multiple
    fireEvent.click(screen.getByTestId("bh-chart-metric-return_pct"));
    expect(screen.getByTestId("bh-chart-scale-log")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("bh-chart-log-legend")).toHaveTextContent("Growth Multiple");
  });

  it("supports keyboard stepping with aria-live, desktop View in Table, Excluded modal, Apply Start Date, and Retry on error horizon", () => {
    const onApplyStartDate = vi.fn();
    const onOpenExcluded = vi.fn();
    const onViewInTable = vi.fn();
    const onRetryHorizon = vi.fn();

    render(
      <StatefulChartWrapper
        activeStartDate="2006-01-01"
        onApplyStartDate={onApplyStartDate}
        onOpenExcluded={onOpenExcluded}
        onViewInTable={onViewInTable}
        onRetryHorizon={onRetryHorizon}
      />
    );

    const svg = screen.getByTestId("bh-chart-svg");
    fireEvent.keyDown(svg, { key: "Home" });
    expect(screen.getByTestId("bh-chart-readout")).toHaveTextContent("YTD");
    expect(screen.getByTestId("bh-chart-readout-sy")).toHaveTextContent("Current year (YTD)");
    expect(screen.getByTestId("bh-chart-live-region")).toHaveTextContent("YTD (Since 2026)");

    fireEvent.click(screen.getByTestId("bh-chart-apply-btn"));
    expect(onApplyStartDate).toHaveBeenCalledWith("2026-01-01");

    fireEvent.click(screen.getByTestId("bh-chart-excl-btn"));
    expect(onOpenExcluded).toHaveBeenCalledWith(expect.objectContaining({ horizon_id: "ytd" }));

    fireEvent.click(screen.getByTestId("bh-chart-view-table-btn"));
    expect(onViewInTable).toHaveBeenCalledWith("ytd");

    // Step to error horizon Y-5 (index 2)
    fireEvent.keyDown(svg, { key: "ArrowRight" });
    fireEvent.keyDown(svg, { key: "ArrowRight" });
    expect(screen.getByTestId("bh-chart-readout")).toHaveTextContent("Y-5");
    fireEvent.click(screen.getByTestId("bh-chart-retry-btn"));
    expect(onRetryHorizon).toHaveBeenCalledWith("y5");

    // Escape clears pin back to default matched Y-20
    fireEvent.keyDown(svg, { key: "Escape" });
    expect(screen.queryByTestId("bh-chart-unpin")).not.toBeInTheDocument();
    expect(screen.getByTestId("bh-chart-readout")).toHaveTextContent("Y-20");
  });

  it("renders mobile Details button with >=44px touch targets calling onOpenSheet and sr-only table parity", () => {
    const onOpenSheet = vi.fn();
    render(<StatefulChartWrapper isMobile onOpenSheet={onOpenSheet} />);

    expect(screen.queryByTestId("bh-chart-view-table-btn")).not.toBeInTheDocument();
    expect(screen.getByTestId("bh-chart-metric-profit").className).toContain("min-h-[44px]");
    expect(screen.getByTestId("bh-chart-scale-log").className).toContain("min-h-[44px]");
    expect(screen.getByTestId("bh-chart-apply-btn").className).toContain("min-h-[44px]");
    expect(screen.getByTestId("bh-chart-excl-btn").className).toContain("min-h-[44px]");
    const detailsBtn = screen.getByTestId("bh-chart-details-btn");
    expect(detailsBtn.className).toContain("min-h-[44px]");
    fireEvent.click(detailsBtn);
    expect(onOpenSheet).toHaveBeenCalledWith("y20");

    const srTable = screen.getByTestId("bh-chart-sr-table");
    expect(srTable).toHaveTextContent("YTD");
    expect(srTable).toHaveTextContent("Y-20");
    expect(srTable).toHaveTextContent("+$879,331.00");
    expect(srTable).toHaveTextContent("$898,331.00");
    expect(srTable).not.toHaveTextContent("+$898,331.00");
  });

  it("renders empty card with Switch to Tiles CTA when no horizon has history", () => {
    const onSwitchToTiles = vi.fn();
    const emptyHorizons: BuyHoldHorizonResult[] = [
      { ...SAMPLE_HORIZONS[0], status: "zero_entries" },
      { ...SAMPLE_HORIZONS[3], status: "no_eligible_assets", eligible_count: 0 },
    ];
    render(
      <StatefulChartWrapper
        horizons={emptyHorizons}
        isMobile
        onSwitchToTiles={onSwitchToTiles}
      />
    );
    expect(screen.getByTestId("bh-chart-empty")).toBeInTheDocument();
    const switchBtn = screen.getByTestId("bh-chart-switch-tiles-btn");
    expect(switchBtn.className).toContain("min-h-[44px]");
    fireEvent.click(switchBtn);
    expect(onSwitchToTiles).toHaveBeenCalledTimes(1);
  });

  it("safely renders legacy payloads missing start_year_* fields and multi-currency nom labels", () => {
    const legacy = {
      ...SAMPLE_HORIZONS[3],
      start_year_entries_count: undefined,
      start_year_bh_profit: undefined,
      start_year_return_pct: undefined,
    } as unknown as BuyHoldHorizonResult;
    render(
      <StatefulChartWrapper
        horizons={[legacy]}
        currencyCode="NOM"
        isMultiCurrency
        activeStartDate={null}
      />
    );
    expect(screen.getByTestId("bh-chart-metric-profit")).toHaveTextContent("Profit");
    expect(screen.getByTestId("bh-chart-metric-profit")).not.toHaveTextContent("$");
    expect(screen.getByTestId("bh-chart-readout-primary")).toHaveTextContent("nom");
    expect(screen.getByTestId("bh-chart-readout-sy")).toHaveTextContent("—");
  });

  it("displays fallback notice when Profit + Log encounters zero/negative Market Value", () => {
    const { rerender } = render(<StatefulChartWrapper />);
    // Activate Log scale while all ready horizons have positive Market Value
    fireEvent.click(screen.getByTestId("bh-chart-scale-log"));
    expect(screen.getByTestId("bh-chart-log-legend")).toHaveTextContent("Log: Market Value");

    // Now switch horizons to include a zero Market Value while Log remains requested
    const zeroVal = [{ ...SAMPLE_HORIZONS[1], current_value: 0, bh_profit: -3200 }];
    rerender(<StatefulChartWrapper horizons={zeroVal} />);

    expect(screen.getByTestId("bh-chart-scale-log")).toBeDisabled();
    expect(screen.getByTestId("bh-chart-fallback-notice")).toHaveTextContent(
      "Log Market Value requires positive Market Value"
    );
  });
});
