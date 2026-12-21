import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_NORM200_PARAMS,
  type StrategySimulationResult,
  type TradeCohort,
} from "../strategies/types";
import type { Candle } from "../types/market";
import { isoDateToEpochSeconds } from "../utils/format";
import { BuyHoldProfitDetailModal } from "./BuyHoldProfitDetailModal";

const mockFitContent = vi.fn();
const mockSetVisibleRange = vi.fn();
const mockSetData = vi.fn();
const mockApplyOptions = vi.fn();

vi.mock("lightweight-charts", () => ({
  createChart: vi.fn(() => ({
    addSeries: vi.fn(() => ({
      setData: mockSetData,
      applyOptions: mockApplyOptions,
      createPriceLine: vi.fn(() => ({})),
      removePriceLine: vi.fn(),
      attachPrimitive: vi.fn(),
      detachPrimitive: vi.fn(),
    })),
    subscribeCrosshairMove: vi.fn(),
    applyOptions: vi.fn(),
    timeScale: () => ({
      fitContent: mockFitContent,
      setVisibleRange: mockSetVisibleRange,
    }),
    remove: vi.fn(),
  })),
  LineSeries: "LineSeries",
  HistogramSeries: "HistogramSeries",
  ColorType: { Solid: "solid" },
  CrosshairMode: { Normal: 0 },
  LineStyle: { Solid: 0, Dotted: 1, Dashed: 2, LargeDashed: 3, SparseDotted: 4 },
  PriceScaleMode: { Normal: 0, Logarithmic: 1 },
  TickMarkType: { Year: 0, Month: 1, DayOfMonth: 2, Time: 3, TimeWithSeconds: 4 },
  isBusinessDay: (t: unknown) => typeof t === "object" && t !== null && "year" in t,
}));

function makeDailyCandles(startIso: string, closes: readonly number[]): Candle[] {
  const startEpoch = isoDateToEpochSeconds(startIso);
  return closes.map((close, idx) => ({
    time: startEpoch + idx * 86_400,
    open: close,
    high: close * 1.01,
    low: close * 0.99,
    close,
    volume: 1000,
  }));
}

function makeCohort(
  id: string,
  cohortNumber: number,
  entryIsoDate: string,
  entryPrice: number,
  allocation: number,
  totalPnlDollars: number,
  hasFlaggedBar = false
): TradeCohort {
  const entryTime = isoDateToEpochSeconds(entryIsoDate);
  const initialQty = allocation / entryPrice;
  return {
    id,
    cohortNumber,
    status: "closed_full_tp",
    entrySignalTime: entryTime - 86_400,
    entrySignalIsoDate: new Date((entryTime - 86_400) * 1000).toISOString().slice(0, 10),
    entrySignalBarIndex: 0,
    entryTime,
    entryIsoDate,
    entryBarIndex: 1,
    entryPrice,
    entryAllocation: allocation,
    initialQty,
    remainingQty: 0,
    remainingPct: 0,
    initialStopPrice: entryPrice * 0.5,
    activeStopPrice: entryPrice,
    stopPhase: "closed",
    overlappingCountAtEntry: 1,
    overlapsAnyOther: false,
    tp1Time: null,
    tp1IsoDate: null,
    tp1BarIndex: null,
    tp2TargetTime: null,
    tp2TargetIsoDate: null,
    tp2Time: null,
    tp2IsoDate: null,
    tp3TargetTime: null,
    tp3TargetIsoDate: null,
    tp3Time: null,
    tp3IsoDate: null,
    exitTime: null,
    exitIsoDate: null,
    exitBarIndex: null,
    realizedPnlDollars: totalPnlDollars,
    unrealizedPnlDollars: 0,
    totalPnlDollars,
    totalFeesDollars: 0,
    roiPct: (totalPnlDollars / allocation) * 100,
    hasFlaggedBar,
    flaggedReasons: hasFlaggedBar ? ["roll_suspect"] : [],
    legs: [],
  };
}

function makeSim(cohorts: TradeCohort[], candles: Candle[], feePct = 0): StrategySimulationResult {
  const feeRate = feePct / 100;
  const exitPrice = candles.length > 0 ? candles[candles.length - 1].close : 0;
  const endIsoDate =
    candles.length > 0
      ? new Date(candles[candles.length - 1].time * 1000).toISOString().slice(0, 10)
      : null;
  const startIsoDate = cohorts.length > 0 ? cohorts[0].entryIsoDate : null;
  const totalInv = cohorts.reduce((s, c) => s + c.entryAllocation, 0);
  const totalFees = cohorts.reduce((s, c) => s + c.entryAllocation * feeRate, 0);
  const totalQty = cohorts.reduce((s, c) => s + c.initialQty, 0);
  const curVal = totalQty * exitPrice;
  const netPnl = curVal - totalInv - totalFees;
  const retPct = totalInv > 0 ? (netPnl / totalInv) * 100 : 0;
  const stratNet = cohorts.reduce((s, c) => s + c.totalPnlDollars, 0);
  return {
    strategyId: "norm200_1s",
    symbol: "BTCUSD",
    insufficientHistory: false,
    closedCandleCount: candles.length,
    droppedUnclosedBars: 0,
    dataCaveats: [],
    flaggedCohortCount: cohorts.filter((c) => c.hasFlaggedBar).length,
    cohorts,
    events: [],
    normCrossovers: [],
    scheduledProjections: [],
    kpis: {
      totalCohorts: cohorts.length,
      openCohorts: 0,
      closedCohorts: cohorts.length,
      overlappingCohorts: 0,
      fullTpCount: cohorts.length,
      breakevenStopCount: 0,
      timeStopCount: 0,
      initialSlCount: 0,
      profitableClosedCount: cohorts.length,
      winRatePct: 100,
      avgCohortReturnPct: 20,
      medianCohortReturnPct: 20,
      realizedPnlDollars: stratNet,
      unrealizedPnlDollars: 0,
      totalNetPnlDollars: stratNet,
      totalFeesDollars: 0,
      grossProfitDollars: Math.max(0, stratNet),
      grossLossDollars: 0,
      profitFactor: null,
      maxConcurrentCohorts: cohorts.length,
      peakCapitalDeployed: totalInv,
      returnOnPeakCapitalPct: totalInv > 0 ? (stratNet / totalInv) * 100 : 0,
      exposureDays: candles.length,
      evaluatedTradingDays: candles.length,
      exposurePct: 100,
      maxDrawdownDollars: -100,
      maxDrawdownPctOfPeakCapital: -5,
      benchmarkBuyHold: {
        available: cohorts.length > 0,
        startIsoDate,
        endIsoDate,
        entryPrice: cohorts[0]?.entryPrice ?? null,
        exitPrice: exitPrice > 0 ? exitPrice : null,
        capitalBasisDollars: totalInv,
        netPnlDollars: cohorts.length > 0 ? totalInv * (exitPrice / cohorts[0].entryPrice - 1) : null,
        returnPct: cohorts.length > 0 ? (exitPrice / cohorts[0].entryPrice - 1) * 100 : null,
        maxDrawdownDollars: -80,
        maxDrawdownPct: -4,
      },
      benchmarkBuyHoldProfit: {
        available: cohorts.length > 0 && exitPrice > 0,
        startIsoDate,
        endIsoDate,
        entryCount: cohorts.length,
        totalQty,
        avgEntryPrice: totalQty > 0 ? totalInv / totalQty : null,
        exitPrice: exitPrice > 0 ? exitPrice : null,
        totalInvestedDollars: totalInv,
        totalEntryFeesDollars: totalFees,
        currentValueDollars: cohorts.length > 0 ? curVal : null,
        netPnlDollars: cohorts.length > 0 ? netPnl : null,
        returnPct: cohorts.length > 0 ? retPct : null,
      },
    },
    status: {
      strategyId: "norm200_1s",
      code: "flat",
      label: "FLAT",
      lastClosedIsoDate: endIsoDate,
      latestNorm200: 1.0,
      latestZScore: 0,
      armed: true,
      entryPendingNextOpen: false,
      tp1PendingNextOpen: false,
      openCohortCount: 0,
      nextScheduledExitIsoDate: null,
      nextScheduledExitKind: null,
      openUnrealizedPnlDollars: 0,
    },
  };
}

describe("BuyHoldProfitDetailModal", () => {
  it("renders populated KPIs, fee note when feePct > 0, chart modes, lot filters, sorting, focus, CSV, and Escape guards", () => {
    const closes = Array.from({ length: 60 }, (_, i) => 100 + i * 2);
    const candles = makeDailyCandles("2025-01-01", closes);
    const c1 = makeCohort("T1", 1, "2025-01-01", 100, 1000, 300, false);
    const c2 = makeCohort("T2", 2, "2025-02-01", 162, 1000, 500, true);
    const sim = makeSim([c1, c2], candles, 0.15);

    const onClose = vi.fn();
    const onFocusLot = vi.fn();
    const onOpenRulebook = vi.fn();

    const { rerender } = render(
      <BuyHoldProfitDetailModal
        open={true}
        symbol="BTCUSD"
        currency="USD"
        decimals={2}
        assetClass="crypto_spot"
        theme="dark"
        params={{ ...DEFAULT_NORM200_PARAMS, feePct: 0.15 }}
        simulation={sim}
        candles1D={candles}
        escapeDisabled={false}
        onClose={onClose}
        onFocusLot={onFocusLot}
        onClearStartDate={vi.fn()}
        onOpenRulebook={onOpenRulebook}
      />
    );

    expect(screen.getByTestId("bhp-detail-modal")).toBeInTheDocument();
    expect(screen.getByTestId("bhp-detail-modal")).toHaveTextContent("365d Crypto");
    expect(screen.getByTestId("bhp-detail-modal")).toHaveTextContent("Rf = 0%");
    expect(screen.getByTestId("bhp-modal-exit-fee-note")).toBeInTheDocument();
    const h2hTable = screen.getByTestId("bhp-head-to-head-table");
    expect(h2hTable).toHaveTextContent("Buy & Hold Profit (Signal Accumulate)");
    const headers = Array.from(h2hTable.querySelectorAll("thead th")).map((th) =>
      th.textContent?.trim()
    );
    expect(headers).toEqual([
      "Model",
      "Capital Basis",
      "Current Value",
      "Net PnL",
      "Return %",
      "Max DD %",
      "PnL Δ vs. Active",
    ]);
    expect(h2hTable).not.toHaveTextContent("Δ vs. Active Strategy");
    const cvTooltip = h2hTable.querySelector(
      '[aria-label*="Current Value:"][title*="Gross Market Value"]'
    );
    expect(cvTooltip).not.toBeNull();
    // Row 1 (strategy): peak $2,000 + net $800 = $2,800.00; Row 2 (bhp): gross MV (10 + 1000/162) * 218; Row 3 (bench): 2000 * 218/100
    const bodyRows = Array.from(h2hTable.querySelectorAll("tbody tr"));
    expect(bodyRows).toHaveLength(3);
    expect(bodyRows[0].querySelectorAll("td")[2]).toHaveTextContent("$2,800.00");
    expect(bodyRows[0].querySelectorAll("td")[6]).toHaveTextContent("Baseline");
    expect(bodyRows[1].querySelectorAll("td")[2]).toHaveTextContent("$3,525.68");
    expect(bodyRows[2].querySelectorAll("td")[2]).toHaveTextContent("$4,360.00");
    expect(screen.getByTestId("bhp-lots-footer")).toHaveTextContent("Total / Weighted Avg (2 Lots)");

    // Chart mode toggle
    fireEvent.click(screen.getByTestId("bhp-chart-mode-drawdown_pct"));
    expect(screen.getByTestId("bhp-chart-mode-drawdown_pct")).toHaveAttribute("aria-pressed", "true");

    // Lot filtering
    fireEvent.click(screen.getByTestId("bhp-lot-filter-flagged"));
    expect(screen.queryByTestId("bhp-lot-row-T1")).not.toBeInTheDocument();
    expect(screen.getByTestId("bhp-lot-row-T2")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("bhp-lot-filter-all"));
    fireEvent.click(screen.getByTestId("bhp-sort-pnl"));

    // Focus closes modal and calls onFocusLot
    fireEvent.click(screen.getByTestId("bhp-focus-lot-T1"));
    expect(onFocusLot).toHaveBeenCalledWith("T1");
    expect(onClose).toHaveBeenCalledTimes(1);

    // Escape disabled prevents close when InfoGuideDrawer is open on top
    onClose.mockClear();
    rerender(
      <BuyHoldProfitDetailModal
        open={true}
        symbol="BTCUSD"
        currency="USD"
        decimals={2}
        assetClass="crypto_spot"
        theme="dark"
        params={{ ...DEFAULT_NORM200_PARAMS, feePct: 0 }}
        simulation={makeSim([c1, c2], candles, 0)}
        candles1D={candles}
        escapeDisabled={true}
        onClose={onClose}
        onFocusLot={onFocusLot}
        onClearStartDate={vi.fn()}
        onOpenRulebook={onOpenRulebook}
      />
    );
    expect(screen.queryByTestId("bhp-modal-exit-fee-note")).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();

    // Backdrop click closes modal
    fireEvent.mouseDown(screen.getByTestId("bhp-detail-modal-backdrop"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("renders educational empty state when 0 confirmed entries exist", () => {
    const onClearStartDate = vi.fn();
    const onOpenRulebook = vi.fn();
    render(
      <BuyHoldProfitDetailModal
        open={true}
        symbol="ETHUSD"
        currency="USD"
        decimals={2}
        assetClass="crypto_spot"
        theme="dark"
        params={{ ...DEFAULT_NORM200_PARAMS, startDate: "2026-06-01" }}
        simulation={makeSim([], [], 0)}
        candles1D={[]}
        onClose={vi.fn()}
        onFocusLot={vi.fn()}
        onClearStartDate={onClearStartDate}
        onOpenRulebook={onOpenRulebook}
      />
    );

    expect(screen.getByTestId("bhp-modal-empty")).toHaveTextContent(
      "No confirmed entries executed yet"
    );
    fireEvent.click(screen.getByTestId("bhp-modal-clear-start"));
    expect(onClearStartDate).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("bhp-modal-open-rulebook"));
    expect(onOpenRulebook).toHaveBeenCalledTimes(1);
  });

  it("formats non-USD currency, unavailable bench N/A cells, and negative strategy equity in Head-to-Head table", () => {
    const closes = Array.from({ length: 40 }, (_, i) => 100 + i);
    const candles = makeDailyCandles("2025-01-01", closes);
    const c1 = makeCohort("T1", 1, "2025-01-01", 100, 1000, -1200, false);
    const baseSim = makeSim([c1], candles, 0);
    const simNoBench = {
      ...baseSim,
      kpis: {
        ...baseSim.kpis,
        benchmarkBuyHold: {
          ...baseSim.kpis.benchmarkBuyHold,
          available: false,
          netPnlDollars: null,
          returnPct: null,
          maxDrawdownDollars: null,
          maxDrawdownPct: null,
        },
      },
    };

    render(
      <BuyHoldProfitDetailModal
        open={true}
        symbol="SAP.DE"
        currency="EUR"
        decimals={2}
        assetClass="equity"
        theme="light"
        params={{ ...DEFAULT_NORM200_PARAMS, feePct: 0 }}
        simulation={simNoBench}
        candles1D={candles}
        onClose={vi.fn()}
        onFocusLot={vi.fn()}
        onClearStartDate={vi.fn()}
        onOpenRulebook={vi.fn()}
      />
    );

    const rows = Array.from(
      screen.getByTestId("bhp-head-to-head-table").querySelectorAll("tbody tr")
    );
    expect(rows).toHaveLength(3);
    // Strategy: 1000 + (-1200) = -200.00 EUR, delta stays Baseline
    expect(rows[0].querySelectorAll("td")[2]).toHaveTextContent("-200.00 EUR");
    expect(rows[0].querySelectorAll("td")[6]).toHaveTextContent("Baseline");
    // Buy & Hold Profit: 10 * 139 = 1,390.00 EUR
    expect(rows[1].querySelectorAll("td")[2]).toHaveTextContent("1,390.00 EUR");
    // Unavailable Buy & Hold Bench: N/A in Current Value and PnL Δ vs. Active
    expect(rows[2].querySelectorAll("td")[2]).toHaveTextContent("N/A");
    expect(rows[2].querySelectorAll("td")[6]).toHaveTextContent("N/A");
  });

  it("renders readable date subtitle, singular/plural wording, and tap/keyboard bars info toggle that resets on close", () => {
    const closes = [100, 105];
    const candles = makeDailyCandles("2025-01-01", closes);
    const c1 = makeCohort("T1", 1, "2025-01-01", 100, 1000, 50, false);
    const sim = makeSim([c1], candles, 0);

    const { rerender } = render(
      <BuyHoldProfitDetailModal
        open={true}
        symbol="AAPL"
        currency="USD"
        decimals={2}
        assetClass="equity"
        theme="dark"
        params={{ ...DEFAULT_NORM200_PARAMS, feePct: 0 }}
        simulation={sim}
        candles1D={candles}
        onClose={vi.fn()}
        onFocusLot={vi.fn()}
        onClearStartDate={vi.fn()}
        onOpenRulebook={vi.fn()}
      />
    );

    const modal = screen.getByTestId("bhp-detail-modal");
    expect(modal).toHaveTextContent("Jan 1, 2025 → Jan 2, 2025");
    expect(modal).toHaveTextContent("1 day");
    expect(modal).not.toHaveTextContent("1 days");
    expect(modal).toHaveTextContent("1 entry");
    expect(modal).not.toHaveTextContent("1 entries");
    expect(modal).not.toHaveTextContent("closed 1D bars");
    expect(screen.queryByTestId("bhp-modal-bars-info-note")).not.toBeInTheDocument();

    const toggle = screen.getByTestId("bhp-modal-bars-info-toggle");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveAttribute("title", "2 closed daily bars evaluated");

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByTestId("bhp-modal-bars-info-note")).toHaveTextContent(
      "2 closed daily bars evaluated"
    );

    // Close and reopen should reset bars info toggle back to collapsed
    rerender(
      <BuyHoldProfitDetailModal
        open={false}
        symbol="AAPL"
        currency="USD"
        decimals={2}
        assetClass="equity"
        theme="dark"
        params={{ ...DEFAULT_NORM200_PARAMS, feePct: 0 }}
        simulation={sim}
        candles1D={candles}
        onClose={vi.fn()}
        onFocusLot={vi.fn()}
        onClearStartDate={vi.fn()}
        onOpenRulebook={vi.fn()}
      />
    );
    rerender(
      <BuyHoldProfitDetailModal
        open={true}
        symbol="AAPL"
        currency="USD"
        decimals={2}
        assetClass="equity"
        theme="dark"
        params={{ ...DEFAULT_NORM200_PARAMS, feePct: 0 }}
        simulation={sim}
        candles1D={candles}
        onClose={vi.fn()}
        onFocusLot={vi.fn()}
        onClearStartDate={vi.fn()}
        onOpenRulebook={vi.fn()}
      />
    );
    expect(screen.getByTestId("bhp-modal-bars-info-toggle")).toHaveAttribute(
      "aria-expanded",
      "false"
    );
    expect(screen.queryByTestId("bhp-modal-bars-info-note")).not.toBeInTheDocument();

    // Collapse via second click after re-expanding
    fireEvent.click(screen.getByTestId("bhp-modal-bars-info-toggle"));
    expect(screen.getByTestId("bhp-modal-bars-info-note")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("bhp-modal-bars-info-toggle"));
    expect(screen.queryByTestId("bhp-modal-bars-info-note")).not.toBeInTheDocument();
  });

  it("renders readable start date in empty-state subtitle", () => {
    render(
      <BuyHoldProfitDetailModal
        open={true}
        symbol="ETHUSD"
        currency="USD"
        decimals={2}
        assetClass="crypto_spot"
        theme="dark"
        params={{ ...DEFAULT_NORM200_PARAMS, startDate: "2026-06-01" }}
        simulation={makeSim([], [], 0)}
        candles1D={[]}
        onClose={vi.fn()}
        onFocusLot={vi.fn()}
        onClearStartDate={vi.fn()}
        onOpenRulebook={vi.fn()}
      />
    );

    expect(screen.getByTestId("bhp-detail-modal")).toHaveTextContent(
      "Closed 1D real OHLC simulation · Start date: Jun 1, 2026"
    );
  });
});
