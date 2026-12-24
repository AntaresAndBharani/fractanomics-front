import { describe, expect, it } from "vitest";
import type { BuyHoldHorizonResult } from "../types/market";
import {
  formatCompactAxisMoney,
  formatCompactAxisPercent,
  getCompactProfitMetricLabel,
  getProfitMetricLabel,
} from "./buyHoldHorizonFormat";
import {
  evaluateChartModel,
  resolveDefaultSelectedHorizonId,
} from "./buyHoldHorizonsChart";

function makeHorizon(overrides: Partial<BuyHoldHorizonResult> = {}): BuyHoldHorizonResult {
  return {
    horizon_id: "y1",
    horizon_label: "Y-1",
    requested_start_date: "2025-01-01",
    effective_start_date: "2025-01-02",
    end_date: "2026-12-22",
    elapsed_years: 1.97,
    capital_span_days: 690,
    status: "ready",
    return_basis: "split_adj_price_only",
    entries_count: 10,
    capital_deployed: 1000,
    entry_fees: 0,
    current_value: 1200,
    bh_profit: 200,
    total_return_pct: 20,
    xirr_pct: 15,
    start_year_end_date: "2025-12-31",
    start_year_entries_count: 5,
    start_year_capital_deployed: 500,
    start_year_entry_fees: 0,
    start_year_current_value: 560,
    start_year_bh_profit: 60,
    start_year_return_pct: 12,
    eligible_count: 9,
    market_total_assets: 10,
    excluded_count: 1,
    excluded_symbols: ["NEWCO"],
    missing_data_count: 0,
    error: null,
    ...overrides,
  };
}

const BULL_HORIZONS: BuyHoldHorizonResult[] = [
  makeHorizon({
    horizon_id: "ytd",
    horizon_label: "YTD",
    requested_start_date: "2026-01-01",
    capital_span_days: 200,
    capital_deployed: 1900,
    current_value: 2001.04,
    bh_profit: 101.04,
    total_return_pct: 5.32,
    xirr_pct: null,
  }),
  makeHorizon({
    horizon_id: "y1",
    horizon_label: "Y-1",
    requested_start_date: "2025-01-01",
    capital_span_days: 680,
    capital_deployed: 3200,
    current_value: 3921.96,
    bh_profit: 721.96,
    total_return_pct: 22.56,
    xirr_pct: 20.07,
  }),
  makeHorizon({
    horizon_id: "y20",
    horizon_label: "Y-20",
    requested_start_date: "2006-01-01",
    capital_span_days: 7600,
    capital_deployed: 19000,
    current_value: 898331,
    bh_profit: 879331,
    total_return_pct: 4628.06,
    xirr_pct: 30.67,
    eligible_count: 6,
    excluded_count: 4,
    excluded_symbols: ["TSLA", "META", "AVGO", "PLTR"],
  }),
];

describe("buyHoldHorizonFormat axis & metric helpers", () => {
  it("formats compact axis money across currencies and multi-currency nominal mode", () => {
    expect(formatCompactAxisMoney(0, "USD", false)).toBe("$0");
    expect(formatCompactAxisMoney(12500, "USD", false, { signed: true })).toBe("+$12.5k");
    expect(formatCompactAxisMoney(-1_500_000, "EUR", false, { signed: true })).toBe("-€1.5M");
    expect(formatCompactAxisMoney(250_000, "GBP", false)).toBe("£250k");
    expect(formatCompactAxisMoney(50_000, "HKD", false)).toBe("50k HKD");
    expect(formatCompactAxisMoney(10_000, "NOM", true, { signed: true })).toBe("+10k nom");
    expect(formatCompactAxisMoney(Number.NaN, "USD", false)).toBe("—");
  });

  it("formats compact axis percents and profit labels", () => {
    expect(formatCompactAxisPercent(0)).toBe("0%");
    expect(formatCompactAxisPercent(-50)).toBe("-50%");
    expect(formatCompactAxisPercent(1000)).toBe("+1,000%");
    expect(formatCompactAxisPercent(22.4, { suffix: "%/yr" })).toBe("+22%/yr");
    expect(formatCompactAxisPercent(2.5)).toBe("+2.5%");

    expect(getProfitMetricLabel("USD", false)).toBe("$ Profit");
    expect(getProfitMetricLabel("EUR", false)).toBe("€ Profit");
    expect(getProfitMetricLabel("GBP", false)).toBe("£ Profit");
    expect(getProfitMetricLabel("HKD", false)).toBe("Profit");
    expect(getProfitMetricLabel("NOM", true)).toBe("Profit");
    expect(getCompactProfitMetricLabel("EUR", false)).toBe("€");
    expect(getCompactProfitMetricLabel("NOM", true)).toBe("Profit");
  });
});

describe("resolveDefaultSelectedHorizonId", () => {
  it("prioritizes matched start date, then longest ready, then last horizon", () => {
    expect(resolveDefaultSelectedHorizonId(BULL_HORIZONS, "2025-01-01")).toBe("y1");
    expect(resolveDefaultSelectedHorizonId(BULL_HORIZONS, "1999-01-01")).toBe("y20");
    const nonReady = [
      makeHorizon({ horizon_id: "ytd", status: "zero_entries" }),
      makeHorizon({ horizon_id: "y1", status: "no_eligible_assets" }),
    ];
    expect(resolveDefaultSelectedHorizonId(nonReady, null)).toBe("y1");
    expect(resolveDefaultSelectedHorizonId([], null)).toBe("ytd");
  });
});

describe("evaluateChartModel", () => {
  it("computes Linear Profit with 0 baseline and detects mixed eligibility", () => {
    const model = evaluateChartModel({
      horizons: BULL_HORIZONS,
      metric: "profit",
      requestedScale: "linear",
      currencyCode: "USD",
      isMultiCurrency: false,
      activeStartDate: "2006-01-01",
      loading: false,
      isMobile: false,
    });

    expect(model.effectiveScale).toBe("linear");
    expect(model.logDisabled).toBe(false);
    expect(model.isAllEmpty).toBe(false);
    expect(model.hasMixedEligibility).toBe(true);
    expect(model.ticks.some((t) => t.isBaseline && t.value === 0)).toBe(true);
    expect(model.bars[2].isMatched).toBe(true);
    expect(model.bars[0].isPartialYtd).toBe(true);
    expect(model.bars[2].barHeight).toBeGreaterThan(model.bars[0].barHeight);
  });

  it("computes Log Market Value bars with Cost Basis markers ordered above baseline", () => {
    const model = evaluateChartModel({
      horizons: BULL_HORIZONS,
      metric: "profit",
      requestedScale: "log",
      currencyCode: "USD",
      isMultiCurrency: false,
      activeStartDate: null,
      loading: false,
      isMobile: false,
    });

    expect(model.effectiveScale).toBe("log");
    expect(model.logDisabled).toBe(false);
    expect(model.bars[0].costBasisY).not.toBeNull();
    expect(model.bars[2].costBasisY).not.toBeNull();
    // Positive profit means market value (yTop) sits visually above cost basis (smaller SVG y)
    expect(model.bars[2].yTop).toBeLessThan(model.bars[2].costBasisY as number);
    // Log avoids wasting a decade at $10M above $898k and makes YTD cleanly visible vs Y-20
    expect(model.ticks.every((t) => t.value <= 1_000_000)).toBe(true);
    expect(model.bars[0].barHeight).toBeGreaterThan(model.bars[2].barHeight * 0.08);
  });

  it("falls back to Linear with notice when Profit + Log encounters non-positive current_value", () => {
    const bad = [
      makeHorizon({ horizon_id: "y1", current_value: 0, bh_profit: -1000 }),
      makeHorizon({ horizon_id: "y2", current_value: 1500, bh_profit: 500 }),
    ];
    const model = evaluateChartModel({
      horizons: bad,
      metric: "profit",
      requestedScale: "log",
      currencyCode: "USD",
      isMultiCurrency: false,
      activeStartDate: null,
      loading: false,
      isMobile: false,
    });

    expect(model.logDisabled).toBe(true);
    expect(model.logFallbackToLinear).toBe(true);
    expect(model.effectiveScale).toBe("linear");
    expect(model.fallbackNotice).toContain("Log Market Value requires positive Market Value");
  });

  it("computes Log Growth Multiple with 0% baseline and negative bars growing downward", () => {
    const mixed = [
      makeHorizon({
        horizon_id: "y1",
        total_return_pct: -50,
        bh_profit: -500,
        current_value: 500,
      }),
      makeHorizon({
        horizon_id: "y5",
        total_return_pct: 400,
        bh_profit: 4000,
        current_value: 5000,
      }),
    ];
    const model = evaluateChartModel({
      horizons: mixed,
      metric: "return_pct",
      requestedScale: "log",
      currencyCode: "EUR",
      isMultiCurrency: false,
      activeStartDate: null,
      loading: false,
      isMobile: false,
    });

    expect(model.effectiveScale).toBe("log");
    expect(model.ticks.some((t) => t.isBaseline && t.label === "0%")).toBe(true);
    // Negative bar starts at baseline and grows downward
    expect(model.bars[0].isPositive).toBe(false);
    expect(model.bars[0].yTop).toBeCloseTo(model.baselineY, 4);
    // Positive bar ends at baseline and grows upward
    expect(model.bars[1].isPositive).toBe(true);
    expect(model.bars[1].yTop + model.bars[1].barHeight).toBeCloseTo(model.baselineY, 4);
  });

  it("falls back to Linear with notice when Return + Log encounters <= -100% return", () => {
    const wipeout = [makeHorizon({ total_return_pct: -100, bh_profit: -1000, current_value: 0 })];
    const model = evaluateChartModel({
      horizons: wipeout,
      metric: "return_pct",
      requestedScale: "log",
      currencyCode: "USD",
      isMultiCurrency: false,
      activeStartDate: null,
      loading: false,
      isMobile: false,
    });

    expect(model.logDisabled).toBe(true);
    expect(model.effectiveScale).toBe("linear");
    expect(model.fallbackNotice).toContain("returns above -100%");
  });

  it("disables Log for XIRR and marks sub-1y YTD as xirr_sub_1y without plotting 0%", () => {
    const model = evaluateChartModel({
      horizons: BULL_HORIZONS,
      metric: "xirr_pct",
      requestedScale: "log",
      currencyCode: "USD",
      isMultiCurrency: false,
      activeStartDate: null,
      loading: false,
      isMobile: false,
    });

    expect(model.logDisabled).toBe(true);
    expect(model.effectiveScale).toBe("linear");
    expect(model.bars[0].slotState).toBe("xirr_sub_1y");
    expect(model.bars[0].slotLabel).toBe("<1y");
    expect(model.bars[0].value).toBeNull();
    expect(model.bars[1].slotState).toBe("ready");
    expect(model.bars[1].value).toBeCloseTo(20.07, 4);
  });

  it("detects all-empty state only when not loading, not pending, not error, and 0 ready", () => {
    const emptyHorizons = [
      makeHorizon({ horizon_id: "ytd", status: "zero_entries" }),
      makeHorizon({ horizon_id: "y1", status: "no_eligible_assets" }),
    ];
    expect(
      evaluateChartModel({
        horizons: emptyHorizons,
        metric: "profit",
        requestedScale: "linear",
        currencyCode: "USD",
        isMultiCurrency: false,
        activeStartDate: null,
        loading: false,
        isMobile: false,
      }).isAllEmpty
    ).toBe(true);

    expect(
      evaluateChartModel({
        horizons: [makeHorizon({ horizon_id: "ytd", status: "pending" })],
        metric: "profit",
        requestedScale: "linear",
        currencyCode: "USD",
        isMultiCurrency: false,
        activeStartDate: null,
        loading: true,
        isMobile: false,
      }).isAllEmpty
    ).toBe(false);
  });

  it("handles all-zero ready profits safely without NaN coordinates", () => {
    const zeros = [makeHorizon({ bh_profit: 0, current_value: 1000, total_return_pct: 0, xirr_pct: 0 })];
    const model = evaluateChartModel({
      horizons: zeros,
      metric: "profit",
      requestedScale: "linear",
      currencyCode: "USD",
      isMultiCurrency: false,
      activeStartDate: null,
      loading: false,
      isMobile: false,
    });
    expect(Number.isFinite(model.baselineY)).toBe(true);
    expect(Number.isFinite(model.bars[0].yTop)).toBe(true);
    expect(Number.isFinite(model.bars[0].barHeight)).toBe(true);
  });
});
