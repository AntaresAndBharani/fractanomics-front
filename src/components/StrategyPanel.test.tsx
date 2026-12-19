import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_NORM200_PARAMS,
  type StrategySimulationResult,
  type TradeCohort,
} from "../strategies/types";
import { StrategyPanel } from "./StrategyPanel";

function makeSampleCohort(
  num: number,
  overrides: Partial<TradeCohort> = {}
): TradeCohort {
  return {
    id: `#T${num}`,
    cohortNumber: num,
    status: "closed_full_tp",
    entrySignalTime: 1700000000 + num * 86400,
    entrySignalIsoDate: "2025-01-10",
    entrySignalBarIndex: 210 + num * 5,
    entryTime: 1700086400 + num * 86400,
    entryIsoDate: `2025-01-1${Math.min(9, num)}`,
    entryBarIndex: 211 + num * 5,
    entryPrice: 100,
    entryAllocation: 1000,
    initialQty: 10,
    remainingQty: 0,
    remainingPct: 0,
    initialStopPrice: 50,
    activeStopPrice: 100,
    stopPhase: "closed",
    overlappingCountAtEntry: 1,
    overlapsAnyOther: false,
    tp1Time: 1700300000,
    tp1IsoDate: "2025-01-14",
    tp1BarIndex: 214 + num * 5,
    tp2TargetTime: 1700904800,
    tp2TargetIsoDate: "2025-01-21",
    tp2Time: 1700904800,
    tp2IsoDate: "2025-01-21",
    tp3TargetTime: 1701509600,
    tp3TargetIsoDate: "2025-01-28",
    tp3Time: 1701509600,
    tp3IsoDate: "2025-01-28",
    exitTime: 1701509600,
    exitIsoDate: "2025-01-28",
    exitBarIndex: 224 + num * 5,
    realizedPnlDollars: 150,
    unrealizedPnlDollars: 0,
    totalPnlDollars: 150,
    totalFeesDollars: 0,
    roiPct: 15,
    hasFlaggedBar: false,
    flaggedReasons: [],
    legs: [
      {
        id: `#T${num}-entry`,
        type: "entry",
        status: "executed",
        label: "Entry 100%",
        triggerReason: "Norm200 z crossed above -1.0σ",
        signalTime: 1700000000,
        signalIsoDate: "2025-01-10",
        targetTime: null,
        targetIsoDate: null,
        execTime: 1700086400,
        execIsoDate: "2025-01-11",
        price: 100,
        qty: 10,
        pctOfInitial: 100,
        feeDollars: 0,
        grossPnlDollars: null,
        netPnlDollars: null,
        returnPct: null,
        barFlags: [],
        note: "Filled Next Open",
      },
      {
        id: `#T${num}-tp1`,
        type: "tp1",
        status: "executed",
        label: "TP1 50%",
        triggerReason: "Norm200 z crossed above +1.0σ",
        signalTime: 1700213600,
        signalIsoDate: "2025-01-13",
        targetTime: null,
        targetIsoDate: null,
        execTime: 1700300000,
        execIsoDate: "2025-01-14",
        price: 112,
        qty: 5,
        pctOfInitial: 50,
        feeDollars: 0,
        grossPnlDollars: 60,
        netPnlDollars: 60,
        returnPct: 12,
        barFlags: [],
        note: "SL moved to breakeven",
      },
    ],
    ...overrides,
  };
}

function makeSimulation(
  overrides: Partial<StrategySimulationResult> = {}
): StrategySimulationResult {
  const c1 = makeSampleCohort(1, {
    hasFlaggedBar: true,
    flaggedReasons: ["roll_suspect"],
  });
  const c2 = makeSampleCohort(2, {
    status: "open_post_tp1",
    stopPhase: "breakeven",
    remainingPct: 50,
    remainingQty: 5,
    exitTime: null,
    exitIsoDate: null,
    exitBarIndex: null,
    overlapsAnyOther: true,
    overlappingCountAtEntry: 2,
    totalPnlDollars: 90,
    roiPct: 9,
  });
  return {
    strategyId: "norm200_1s",
    symbol: "US500",
    insufficientHistory: false,
    closedCandleCount: 400,
    droppedUnclosedBars: 0,
    dataCaveats: ["roll_suspect"],
    flaggedCohortCount: 1,
    cohorts: [c1, c2],
    events: [],
    normCrossovers: [],
    scheduledProjections: [],
    kpis: {
      totalCohorts: 2,
      openCohorts: 1,
      closedCohorts: 1,
      overlappingCohorts: 1,
      fullTpCount: 1,
      breakevenStopCount: 0,
      timeStopCount: 0,
      initialSlCount: 0,
      profitableClosedCount: 1,
      winRatePct: 100,
      avgCohortReturnPct: 12,
      medianCohortReturnPct: 12,
      realizedPnlDollars: 240,
      unrealizedPnlDollars: 0,
      totalNetPnlDollars: 240,
      totalFeesDollars: 0,
      grossProfitDollars: 240,
      grossLossDollars: 0,
      profitFactor: null,
      maxConcurrentCohorts: 2,
      peakCapitalDeployed: 2000,
      returnOnPeakCapitalPct: 12,
      exposureDays: 30,
      evaluatedTradingDays: 200,
      exposurePct: 15,
      maxDrawdownDollars: -45,
      maxDrawdownPctOfPeakCapital: -2.25,
      benchmarkBuyHold: {
        available: true,
        startIsoDate: "2025-01-11",
        endIsoDate: "2025-12-10",
        entryPrice: 100,
        exitPrice: 120,
        capitalBasisDollars: 2000,
        netPnlDollars: 400,
        returnPct: 20,
        maxDrawdownDollars: -80,
        maxDrawdownPct: -4,
      },
      benchmarkBuyHoldProfit: {
        available: true,
        startIsoDate: "2025-01-11",
        endIsoDate: "2025-12-10",
        entryCount: 2,
        totalQty: 20,
        avgEntryPrice: 100,
        exitPrice: 120,
        totalInvestedDollars: 2000,
        totalEntryFeesDollars: 0,
        currentValueDollars: 2400,
        netPnlDollars: 400,
        returnPct: 20,
      },
    },
    status: {
      strategyId: "norm200_1s",
      code: "open",
      label: "OPEN ×1 • TP2 2025-01-21",
      lastClosedIsoDate: "2025-12-10",
      latestNorm200: 1.02,
      latestZScore: 0.35,
      armed: true,
      entryPendingNextOpen: false,
      tp1PendingNextOpen: false,
      openCohortCount: 1,
      nextScheduledExitIsoDate: "2025-01-21",
      nextScheduledExitKind: "tp2",
      openUnrealizedPnlDollars: 90,
    },
    ...overrides,
  };
}

describe("StrategyPanel", () => {
  it("renders populated KPIs, Buy & Hold benchmark, inline Alloc edit, filters, expandable legs, and keyboard nav", () => {
    const onToggleLedger = vi.fn();
    const onUpdateAllocation = vi.fn();
    const onFocusCohort = vi.fn();

    render(
      <StrategyPanel
        symbol="US500"
        interval="1W"
        decimals={2}
        params={DEFAULT_NORM200_PARAMS}
        simulation={makeSimulation()}
        loading={false}
        error={null}
        ledgerOpen={true}
        activeCohortId={null}
        onToggleLedger={onToggleLedger}
        onUpdateAllocation={onUpdateAllocation}
        onFocusCohort={onFocusCohort}
        onSwitchToDaily={vi.fn()}
        onClearStartDate={vi.fn()}
        onOpenRulebook={vi.fn()}
      />
    );

    expect(screen.getByTestId("strategy-panel-drift-note")).toHaveTextContent(
      "Simulated on 1D (viewing 1W)"
    );
    const kpis = screen.getByTestId("strategy-kpi-strip");
    expect(kpis).toHaveTextContent("+$240.00");
    expect(kpis).toHaveTextContent("+$400.00");
    expect(kpis).toHaveTextContent("Peak ×2 ($2,000)");
    expect(kpis).toHaveTextContent("∞");

    const ddTile = screen.getByTestId("strategy-kpi-drawdown");
    expect(ddTile).toHaveTextContent("-$45.00");
    expect(ddTile).toHaveTextContent("-2.3% peak");
    expect(ddTile.textContent).not.toContain("--");
    expect(ddTile.textContent).not.toContain("-$-");

    // Inline Quick Alloc edit commits on Enter with new Buy/Trade label
    const quickAllocChip = screen.getByTestId("quick-alloc-chip");
    expect(quickAllocChip).toHaveTextContent("Buy/Trade: $100");
    fireEvent.click(quickAllocChip);
    const allocInput = screen.getByLabelText("Quick edit allocation");
    fireEvent.change(allocInput, { target: { value: "5000" } });
    fireEvent.keyDown(allocInput, { key: "Enter" });
    expect(onUpdateAllocation).toHaveBeenCalledWith(5000);

    // Caveats banner present for roll_suspect
    expect(screen.getByTestId("strategy-data-caveats")).toHaveTextContent("roll_suspect");

    // Pressing Enter inside expand button does not get swallowed by row keydown
    const expandBtn = screen.getByTestId("ledger-expand-#T1");
    fireEvent.keyDown(expandBtn, { key: "Enter" });
    expect(onFocusCohort).not.toHaveBeenCalled();

    // Expand cohort legs sub-row
    fireEvent.click(expandBtn);
    const legsRow = screen.getByTestId("ledger-legs-#T1");
    expect(within(legsRow).getByText("Entry 100%")).toBeInTheDocument();
    expect(within(legsRow).getByText("SL moved to breakeven")).toBeInTheDocument();

    // Row click selects & pans chart
    fireEvent.click(screen.getByTestId("ledger-row-#T2"));
    expect(onFocusCohort).toHaveBeenCalledWith("#T2", true);

    // Keyboard ArrowDown moves highlight without pan & Enter pans
    const row2 = screen.getByTestId("ledger-row-#T2");
    fireEvent.keyDown(row2, { key: "ArrowDown" });
    expect(onFocusCohort).toHaveBeenCalledWith("#T1", false);
    fireEvent.keyDown(row2, { key: "Escape" });
    expect(onFocusCohort).toHaveBeenCalledWith(null);

    // Filter empty state + Show All reset
    fireEvent.click(screen.getByTestId("ledger-filter-sl"));
    expect(screen.getByTestId("strategy-ledger-filter-empty")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Show All (2)"));
    expect(screen.getByTestId("ledger-row-#T1")).toBeInTheDocument();
  });

  it("renders Loading, Insufficient History, Empty 0 Signals, and Error states explicitly", () => {
    const baseProps = {
      symbol: "BTCUSD",
      interval: "1D" as const,
      decimals: 2,
      params: { ...DEFAULT_NORM200_PARAMS, startDate: "2026-01-01" },
      ledgerOpen: true,
      activeCohortId: null,
      onToggleLedger: vi.fn(),
      onUpdateAllocation: vi.fn(),
      onFocusCohort: vi.fn(),
      onSwitchToDaily: vi.fn(),
      onClearStartDate: vi.fn(),
      onOpenRulebook: vi.fn(),
    };

    const { rerender } = render(
      <StrategyPanel {...baseProps} simulation={null} loading={true} error={null} />
    );
    expect(screen.getByTestId("strategy-panel-loading")).toBeInTheDocument();

    rerender(
      <StrategyPanel {...baseProps} simulation={null} loading={false} error="502 Bad Gateway" />
    );
    expect(screen.getByTestId("strategy-panel-error")).toHaveTextContent("502 Bad Gateway");

    rerender(
      <StrategyPanel
        {...baseProps}
        loading={false}
        error={null}
        simulation={makeSimulation({
          symbol: "BTCUSD",
          insufficientHistory: true,
          closedCandleCount: 120,
        })}
      />
    );
    expect(screen.getByTestId("strategy-panel-insufficient")).toHaveTextContent(
      "120 closed bars available"
    );

    const baseStatus = makeSimulation().status;
    const onClearStartDate = vi.fn();
    rerender(
      <StrategyPanel
        {...baseProps}
        onClearStartDate={onClearStartDate}
        loading={false}
        error={null}
        simulation={makeSimulation({
          symbol: "BTCUSD",
          cohorts: [],
          dataCaveats: [],
          flaggedCohortCount: 0,
          status: {
            ...baseStatus,
            code: "awaiting_speed",
            label: "WAIT SPEED200",
            awaitingSpeed: true,
            openCohortCount: 0,
            nextScheduledExitIsoDate: null,
            nextScheduledExitKind: null,
          },
        })}
      />
    );
    expect(screen.getByTestId("strategy-panel")).toHaveTextContent("WAIT SPEED200");
    expect(screen.getByText("WAIT SPEED200").className).toContain("text-violet-800");
    const emptyNotice = screen.getByTestId("strategy-ledger-empty");
    expect(emptyNotice).toHaveTextContent("0 trade cohorts triggered on BTCUSD");
    expect(emptyNotice).toHaveTextContent("MA Speed (200) > 20-bar MA");
    fireEvent.click(screen.getByText("Clear Start Date (2026-01-01)"));
    expect(onClearStartDate).toHaveBeenCalledTimes(1);
  });

  it("renders Buy & Hold Profit KPI card in 2x4 grid with tooltip, negative neutral style, non-USD currency, unavailable state, and 8-tile loading skeleton", () => {
    const baseProps = {
      symbol: "BTCUSD",
      interval: "1D" as const,
      decimals: 2,
      params: { ...DEFAULT_NORM200_PARAMS, startDate: "2026-01-01" },
      loading: false,
      error: null,
      ledgerOpen: false,
      activeCohortId: null,
      onToggleLedger: vi.fn(),
      onUpdateAllocation: vi.fn(),
      onFocusCohort: vi.fn(),
      onSwitchToDaily: vi.fn(),
      onClearStartDate: vi.fn(),
      onOpenRulebook: vi.fn(),
    };
    const baseSim = makeSimulation({ symbol: "BTCUSD" });
    const { rerender } = render(
      <StrategyPanel
        {...baseProps}
        loading={true}
        simulation={null}
      />
    );
    const loadingEl = screen.getByTestId("strategy-panel-loading");
    const skeletonGrid = loadingEl.querySelector("div.grid");
    expect(skeletonGrid?.className).toContain("grid-cols-2");
    expect(skeletonGrid?.className).toContain("md:grid-cols-4");
    expect(skeletonGrid?.className).not.toContain("xl:grid-cols-7");
    expect(skeletonGrid?.children).toHaveLength(8);

    // Populated distinct multi-entry case with entry fees
    rerender(
      <StrategyPanel
        {...baseProps}
        simulation={makeSimulation({
          symbol: "BTCUSD",
          kpis: {
            ...baseSim.kpis,
            benchmarkBuyHoldProfit: {
              available: true,
              startIsoDate: "2024-02-01",
              endIsoDate: "2025-12-10",
              entryCount: 5,
              totalQty: 50.123456,
              avgEntryPrice: 99.75,
              exitPrice: 124.94,
              totalInvestedDollars: 5000,
              totalEntryFeesDollars: 12.5,
              currentValueDollars: 6262.5,
              netPnlDollars: 1250,
              returnPct: 25,
            },
          },
        })}
      />
    );
    const strip = screen.getByTestId("strategy-kpi-strip");
    expect(strip.className).toContain("grid-cols-2");
    expect(strip.className).toContain("md:grid-cols-4");
    expect(strip.className).not.toContain("xl:grid-cols-7");

    const bhCard = screen.getByText("Buy & Hold Bench").parentElement;
    expect(bhCard?.className).not.toContain("col-span-2");

    const bhpCard = screen.getByTestId("strategy-kpi-buy-hold-profit");
    expect(bhpCard.tagName).toBe("BUTTON");
    expect(bhpCard).toHaveAttribute("aria-haspopup", "dialog");
    expect(bhpCard).toHaveTextContent("Buy & Hold Profit");
    expect(bhpCard).toHaveTextContent("+$1,250.00");
    expect(bhpCard).toHaveTextContent("+25.00% • 5 entries • $5,000");
    expect(bhpCard.innerHTML).toContain("text-emerald-");
    expect(bhpCard.innerHTML).not.toContain("text-rose-");
    expect(bhpCard.getAttribute("title")).toContain("2024-02-01 to 2025-12-10");
    expect(bhpCard.getAttribute("title")).toContain("5 confirmed entries");
    expect(bhpCard.getAttribute("title")).toContain("$5,000.00 invested");
    expect(bhpCard.getAttribute("title")).toContain("$12.50 entry fees");
    expect(bhpCard.getAttribute("title")).toContain("50.123456 units");
    expect(bhpCard.getAttribute("title")).toContain("avg 99.75");
    expect(bhpCard.getAttribute("title")).toContain("close 124.94");

    // Clicking opens the Buy & Hold Profit detail modal
    fireEvent.click(bhpCard);
    expect(screen.getByTestId("bhp-detail-modal")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("bhp-detail-modal-close"));
    expect(screen.queryByTestId("bhp-detail-modal")).not.toBeInTheDocument();

    // Negative PnL & singular entry use signed rose styling
    rerender(
      <StrategyPanel
        {...baseProps}
        currency="EUR"
        simulation={makeSimulation({
          symbol: "BTCUSD",
          kpis: {
            ...baseSim.kpis,
            benchmarkBuyHoldProfit: {
              available: true,
              startIsoDate: "2025-05-01",
              endIsoDate: "2025-12-10",
              entryCount: 1,
              totalQty: 10,
              avgEntryPrice: 200,
              exitPrice: 167.95,
              totalInvestedDollars: 2000,
              totalEntryFeesDollars: 0,
              currentValueDollars: 1679.5,
              netPnlDollars: -320.5,
              returnPct: -16.025,
            },
          },
        })}
      />
    );
    const bhpEurCard = screen.getByTestId("strategy-kpi-buy-hold-profit");
    expect(bhpEurCard).toHaveTextContent("-320.50 EUR");
    expect(bhpEurCard).toHaveTextContent("-16.02% • 1 entry • 2,000 EUR");
    expect(bhpEurCard.getAttribute("title")).toContain("1 confirmed entry");
    expect(bhpEurCard.getAttribute("title")).toContain("2,000.00 EUR invested");
    expect(bhpEurCard.innerHTML).toContain("text-rose-");
    expect(bhpEurCard.innerHTML).not.toContain("text-emerald-");

    // Unavailable state stays clickable and opens empty-state explainer modal
    rerender(
      <StrategyPanel
        {...baseProps}
        simulation={makeSimulation({
          symbol: "BTCUSD",
          cohorts: [],
          kpis: {
            ...baseSim.kpis,
            benchmarkBuyHoldProfit: {
              available: false,
              startIsoDate: null,
              endIsoDate: null,
              entryCount: 0,
              totalQty: 0,
              avgEntryPrice: null,
              exitPrice: null,
              totalInvestedDollars: 0,
              totalEntryFeesDollars: 0,
              currentValueDollars: null,
              netPnlDollars: null,
              returnPct: null,
            },
          },
        })}
      />
    );
    const bhpEmptyCard = screen.getByTestId("strategy-kpi-buy-hold-profit");
    expect(bhpEmptyCard).toHaveTextContent("N/A");
    expect(bhpEmptyCard).toHaveTextContent("0 entries • Click to explain");
    expect(bhpEmptyCard.getAttribute("title")).toBe(
      "No confirmed entries executed to compute Buy & Hold Profit"
    );
    fireEvent.click(bhpEmptyCard);
    expect(screen.getByTestId("bhp-modal-empty")).toBeInTheDocument();
  });

  it("displays active date window and supports inline Start Date edit, Escape cancel, and clear back to Full History", () => {
    const onUpdateStartDate = vi.fn();
    const onClearStartDate = vi.fn();
    const candles1D = [
      {
        time: Math.floor(Date.UTC(1980, 11, 12) / 1000),
        open: 0.1,
        high: 0.11,
        low: 0.09,
        close: 0.1,
        volume: 1000,
      },
      {
        time: Math.floor(Date.UTC(2026, 11, 12) / 1000),
        open: 240,
        high: 242,
        low: 238,
        close: 240,
        volume: 1000,
      },
    ];
    const baseProps = {
      symbol: "AAPL",
      interval: "1D" as const,
      decimals: 2,
      candles1D,
      simulation: makeSimulation({
        symbol: "AAPL",
        status: {
          ...makeSimulation().status,
          lastClosedIsoDate: "2026-12-12",
        },
      }),
      loading: false,
      error: null,
      ledgerOpen: false,
      activeCohortId: null,
      onToggleLedger: vi.fn(),
      onUpdateAllocation: vi.fn(),
      onUpdateStartDate,
      onFocusCohort: vi.fn(),
      onSwitchToDaily: vi.fn(),
      onClearStartDate,
      onOpenRulebook: vi.fn(),
    };

    const { rerender } = render(
      <StrategyPanel {...baseProps} params={DEFAULT_NORM200_PARAMS} />
    );

    // Full history displays first candle date through last closed bar
    expect(screen.getByTestId("strategy-date-window")).toHaveTextContent(
      "Window: Full (1980-12-12 → 2026-12-12)"
    );
    expect(screen.queryByTestId("quick-start-date-clear")).not.toBeInTheDocument();

    // Clicking opens inline date input; Escape cancels without updating
    fireEvent.click(screen.getByTestId("quick-start-date-chip"));
    const dateInput = screen.getByLabelText("Quick edit start date");
    fireEvent.change(dateInput, { target: { value: "2020-12-01" } });
    fireEvent.keyDown(dateInput, { key: "Escape" });
    expect(onUpdateStartDate).not.toHaveBeenCalled();

    // Re-open and commit with Enter
    fireEvent.click(screen.getByTestId("quick-start-date-chip"));
    const dateInput2 = screen.getByLabelText("Quick edit start date");
    fireEvent.change(dateInput2, { target: { value: "2020-12-01" } });
    fireEvent.keyDown(dateInput2, { key: "Enter" });
    expect(onUpdateStartDate).toHaveBeenCalledWith("2020-12-01");

    // When custom startDate is active, chip highlights range and offers header clear button
    rerender(
      <StrategyPanel
        {...baseProps}
        params={{ ...DEFAULT_NORM200_PARAMS, startDate: "2020-12-01" }}
      />
    );
    expect(screen.getByTestId("strategy-date-window")).toHaveTextContent(
      "Start: 2020-12-01 → 2026-12-12"
    );
    fireEvent.click(screen.getByTestId("quick-start-date-clear"));
    expect(onUpdateStartDate).toHaveBeenLastCalledWith(null);
  });
});
