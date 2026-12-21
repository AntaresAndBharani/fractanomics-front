import { describe, expect, it } from "vitest";
import {
  DEFAULT_NORM200_PARAMS,
  type StrategySimulationResult,
  type TradeCohort,
} from "../strategies/types";
import type { Candle } from "../types/market";
import { isoDateToEpochSeconds } from "./format";
import {
  computeBuyHoldProfitAnalytics,
  computeMeanDrawdownPct,
  solveXirrPct,
} from "./buyHoldProfitAnalytics";

function makeDailyCandles(
  startIso: string,
  closes: readonly number[]
): Candle[] {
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

function makeCohort(overrides: Partial<TradeCohort> & {
  id: string;
  cohortNumber: number;
  entryIsoDate: string;
  entryPrice: number;
  entryAllocation: number;
}): TradeCohort {
  const entryTime = isoDateToEpochSeconds(overrides.entryIsoDate);
  const initialQty = overrides.entryAllocation / overrides.entryPrice;
  return {
    entrySignalTime: entryTime - 86_400,
    entrySignalIsoDate: new Date((entryTime - 86_400) * 1000).toISOString().slice(0, 10),
    entrySignalBarIndex: 0,
    entryBarIndex: 0,
    entryTime,
    initialQty,
    remainingQty: initialQty,
    remainingPct: 100,
    initialStopPrice: overrides.entryPrice * 0.5,
    activeStopPrice: overrides.entryPrice * 0.5,
    stopPhase: "initial",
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
    status: "open_pre_tp1",
    realizedPnlDollars: 0,
    unrealizedPnlDollars: 0,
    totalPnlDollars: 0,
    totalFeesDollars: 0,
    roiPct: 0,
    hasFlaggedBar: false,
    flaggedReasons: [],
    legs: [],
    ...overrides,
  };
}

function makeSimulation(
  cohorts: TradeCohort[],
  candles: Candle[],
  feePct = 0,
  symbol = "BTCUSD"
): StrategySimulationResult {
  const feeRate = feePct / 100;
  const exitPrice = candles.length > 0 ? candles[candles.length - 1].close : 0;
  const endIsoDate =
    candles.length > 0
      ? new Date(candles[candles.length - 1].time * 1000).toISOString().slice(0, 10)
      : null;
  const startIsoDate = cohorts.length > 0 ? cohorts[0].entryIsoDate : null;
  const totalInvested = cohorts.reduce((s, c) => s + c.entryAllocation, 0);
  const totalEntryFees = cohorts.reduce((s, c) => s + c.entryAllocation * feeRate, 0);
  const totalQty = cohorts.reduce((s, c) => s + c.initialQty, 0);
  const currentValue = totalQty * exitPrice;
  const netPnl = currentValue - totalInvested - totalEntryFees;
  const returnPct = totalInvested > 0 ? (netPnl / totalInvested) * 100 : 0;
  const stratNet = cohorts.reduce((s, c) => s + c.totalPnlDollars, 0);

  return {
    strategyId: "norm200_1s",
    symbol,
    insufficientHistory: false,
    closedCandleCount: candles.length,
    droppedUnclosedBars: 0,
    dataCaveats: [],
    flaggedCohortCount: 0,
    cohorts,
    events: [],
    normCrossovers: [],
    scheduledProjections: [],
    kpis: {
      totalCohorts: cohorts.length,
      openCohorts: cohorts.length,
      closedCohorts: 0,
      overlappingCohorts: 0,
      fullTpCount: 0,
      breakevenStopCount: 0,
      timeStopCount: 0,
      initialSlCount: 0,
      profitableClosedCount: 0,
      winRatePct: 0,
      avgCohortReturnPct: 0,
      medianCohortReturnPct: 0,
      realizedPnlDollars: 0,
      unrealizedPnlDollars: stratNet,
      totalNetPnlDollars: stratNet,
      totalFeesDollars: 0,
      grossProfitDollars: 0,
      grossLossDollars: 0,
      profitFactor: 0,
      maxConcurrentCohorts: cohorts.length,
      peakCapitalDeployed: totalInvested,
      returnOnPeakCapitalPct: totalInvested > 0 ? (stratNet / totalInvested) * 100 : 0,
      exposureDays: candles.length,
      evaluatedTradingDays: candles.length,
      exposurePct: 100,
      maxDrawdownDollars: -100,
      maxDrawdownPctOfPeakCapital: -10,
      benchmarkBuyHold: {
        available: cohorts.length > 0 && exitPrice > 0,
        startIsoDate,
        endIsoDate,
        entryPrice: cohorts[0]?.entryPrice ?? null,
        exitPrice: exitPrice > 0 ? exitPrice : null,
        capitalBasisDollars: totalInvested,
        netPnlDollars:
          cohorts.length > 0 && exitPrice > 0
            ? totalInvested * (exitPrice / cohorts[0].entryPrice - 1)
            : null,
        returnPct:
          cohorts.length > 0 && exitPrice > 0
            ? (exitPrice / cohorts[0].entryPrice - 1) * 100
            : null,
        maxDrawdownDollars: -50,
        maxDrawdownPct: -5,
      },
      benchmarkBuyHoldProfit: {
        available: cohorts.length > 0 && exitPrice > 0,
        startIsoDate,
        endIsoDate,
        entryCount: cohorts.length,
        totalQty,
        avgEntryPrice: totalQty > 0 ? totalInvested / totalQty : null,
        exitPrice: exitPrice > 0 ? exitPrice : null,
        totalInvestedDollars: totalInvested,
        totalEntryFeesDollars: totalEntryFees,
        currentValueDollars: cohorts.length > 0 && exitPrice > 0 ? currentValue : null,
        netPnlDollars: cohorts.length > 0 && exitPrice > 0 ? netPnl : null,
        returnPct: cohorts.length > 0 && exitPrice > 0 ? returnPct : null,
      },
    },
    status: {
      strategyId: "norm200_1s",
      code: cohorts.length > 0 ? "open" : "flat",
      label: cohorts.length > 0 ? `OPEN ×${cohorts.length}` : "FLAT",
      lastClosedIsoDate: endIsoDate,
      latestNorm200: 1.0,
      latestZScore: 0.1,
      armed: true,
      entryPendingNextOpen: false,
      tp1PendingNextOpen: false,
      openCohortCount: cohorts.length,
      nextScheduledExitIsoDate: null,
      nextScheduledExitKind: null,
      openUnrealizedPnlDollars: stratNet,
    },
  };
}

describe("buyHoldProfitAnalytics", () => {
  it("matches single-entry zero-fee exact identity (twrPct === returnPct, avgEntry === breakEven)", () => {
    const closes = Array.from({ length: 60 }, (_, i) => 100 + i);
    const candles = makeDailyCandles("2025-01-01", closes);
    const c1 = makeCohort({
      id: "T1",
      cohortNumber: 1,
      entryIsoDate: "2025-01-01",
      entryPrice: 100,
      entryAllocation: 1000,
      totalPnlDollars: 400,
      roiPct: 40,
    });
    const sim = makeSimulation([c1], candles, 0, "BTCUSD");
    const res = computeBuyHoldProfitAnalytics({
      simulation: sim,
      params: { ...DEFAULT_NORM200_PARAMS, feePct: 0 },
      candles1D: candles,
      assetClass: "crypto_spot",
    });

    expect(res.available).toBe(true);
    expect(res.annualizationBarsPerYear).toBe(365);
    expect(res.avgEntryPrice).toBeCloseTo(100, 8);
    expect(res.breakEvenPrice).toBeCloseTo(100, 8);
    expect(res.exitFeeEstimate).toBeNull();
    expect(res.twrPct!).toBeCloseTo(res.returnPct!, 8);
    expect(res.returnPct!).toBeCloseTo(59, 8);
    expect(res.winningLots).toBe(1);
    expect(res.losingLots).toBe(0);
    expect(res.topLotProfitSharePct).toBeCloseTo(100, 8);
    expect(res.holdVsStrategyTotalDelta).toBeCloseTo(190, 8);
    expect(res.xirrPct).not.toBeNull();
    expect(res.sharpeRatio).not.toBeNull();
  });

  it("reconciles multi-entry staggered buys with entry fees and exit-fee estimate", () => {
    const closes = Array.from({ length: 120 }, (_, i) =>
      100 + Math.sin(i * 0.25) * 12 + i * 0.4
    );
    const candles = makeDailyCandles("2025-01-01", closes);
    const c1 = makeCohort({
      id: "T1",
      cohortNumber: 1,
      entryIsoDate: "2025-01-01",
      entryPrice: closes[0],
      entryAllocation: 1000,
      totalPnlDollars: 180,
      roiPct: 18,
    });
    const day40Iso = new Date(candles[40].time * 1000).toISOString().slice(0, 10);
    const c2 = makeCohort({
      id: "T2",
      cohortNumber: 2,
      entryIsoDate: day40Iso,
      entryPrice: closes[40],
      entryAllocation: 1500,
      totalPnlDollars: 90,
      roiPct: 6,
      hasFlaggedBar: true,
      flaggedReasons: ["roll_suspect"],
    });

    const sim = makeSimulation([c1, c2], candles, 0.2, "US500");
    const res = computeBuyHoldProfitAnalytics({
      simulation: sim,
      params: { ...DEFAULT_NORM200_PARAMS, feePct: 0.2 },
      candles1D: candles,
      assetClass: "equity_index",
    });

    expect(res.available).toBe(true);
    expect(res.annualizationBarsPerYear).toBe(252);
    expect(res.entryCount).toBe(2);
    expect(res.totalInvestedDollars).toBeCloseTo(2500, 8);
    expect(res.totalEntryFeesDollars).toBeCloseTo(5, 8);
    expect(res.feeDragPct).toBeCloseTo(0.2, 8);
    expect(res.breakEvenPrice!).toBeGreaterThan(res.avgEntryPrice!);

    // Sum of per-lot PnL and value must reconcile exactly to benchmarkBuyHoldProfit
    const sumLotNet = res.lots.reduce((s, l) => s + l.netUnrealizedPnlDollars, 0);
    const sumLotVal = res.lots.reduce((s, l) => s + l.currentValueDollars, 0);
    expect(sumLotNet).toBeCloseTo(sim.kpis.benchmarkBuyHoldProfit.netPnlDollars!, 8);
    expect(sumLotVal).toBeCloseTo(sim.kpis.benchmarkBuyHoldProfit.currentValueDollars!, 8);

    // Hypothetical liquidation estimate present when feePct > 0
    expect(res.exitFeeEstimate).not.toBeNull();
    expect(res.exitFeeEstimate!.estExitFeeDollars).toBeCloseTo(sumLotVal * 0.002, 8);
    expect(res.exitFeeEstimate!.netIfLiquidatedTodayDollars).toBeCloseTo(
      sumLotNet - sumLotVal * 0.002,
      8
    );

    // Entry markers emitted for both entries
    expect(res.entryMarkers).toHaveLength(2);
    expect(res.headToHead).toHaveLength(3);

    const strategyRow = res.headToHead.find((r) => r.id === "strategy")!;
    const bhpRow = res.headToHead.find((r) => r.id === "buy_hold_profit")!;
    const benchRow = res.headToHead.find((r) => r.id === "buy_hold_bench")!;
    expect(strategyRow.currentValueDollars).toBeCloseTo(
      sim.kpis.peakCapitalDeployed + sim.kpis.totalNetPnlDollars,
      8
    );
    expect(bhpRow.currentValueDollars).toBeCloseTo(
      sim.kpis.benchmarkBuyHoldProfit.currentValueDollars!,
      8
    );
    expect(bhpRow.currentValueDollars!).toBeCloseTo(
      bhpRow.capitalBasisDollars + bhpRow.netPnlDollars! + res.totalEntryFeesDollars,
      8
    );
    expect(benchRow.currentValueDollars).toBeCloseTo(
      sim.kpis.benchmarkBuyHold.capitalBasisDollars + sim.kpis.benchmarkBuyHold.netPnlDollars!,
      8
    );
  });

  it("guards annualized metrics (< 30d) and risk ratios (< 20 bars) to null", () => {
    const closes = Array.from({ length: 15 }, (_, i) => 100 + i * 2);
    const candles = makeDailyCandles("2026-01-01", closes);
    const c1 = makeCohort({
      id: "T1",
      cohortNumber: 1,
      entryIsoDate: "2026-01-01",
      entryPrice: 100,
      entryAllocation: 1000,
    });
    const sim = makeSimulation([c1], candles, 0, "BTCUSD");
    const res = computeBuyHoldProfitAnalytics({
      simulation: sim,
      params: DEFAULT_NORM200_PARAMS,
      candles1D: candles,
      assetClass: "crypto_spot",
    });

    expect(res.available).toBe(true);
    expect(res.holdingCalendarDays).toBe(14);
    expect(res.xirrPct).toBeNull();
    expect(res.twrCagrPct).toBeNull();
    expect(res.timingAlphaPct).toBeNull();
    expect(res.annualizedVolatilityPct).toBeNull();
    expect(res.sharpeRatio).toBeNull();
    expect(res.sortinoRatio).toBeNull();
    expect(res.calmarRatio).toBeNull();
  });

  it("handles pre-1970 timestamps and empty/unavailable simulations cleanly", () => {
    const closes = Array.from({ length: 45 }, (_, i) => 20 + i * 0.5);
    const candles = makeDailyCandles("1950-01-03", closes);
    const c1 = makeCohort({
      id: "T1",
      cohortNumber: 1,
      entryIsoDate: "1950-01-03",
      entryPrice: 20,
      entryAllocation: 1000,
    });
    const sim = makeSimulation([c1], candles, 0, "US500");
    const res = computeBuyHoldProfitAnalytics({
      simulation: sim,
      params: DEFAULT_NORM200_PARAMS,
      candles1D: candles,
      assetClass: "equity_index",
    });
    expect(res.available).toBe(true);
    expect(res.startIsoDate).toBe("1950-01-03");
    expect(res.dailySeries[0].isoDate).toBe("1950-01-03");
    expect(res.xirrPct).not.toBeNull();

    const emptySim = makeSimulation([], [], 0, "ETHUSD");
    const emptyRes = computeBuyHoldProfitAnalytics({
      simulation: emptySim,
      params: DEFAULT_NORM200_PARAMS,
      candles1D: [],
      assetClass: "crypto_spot",
    });
    expect(emptyRes.available).toBe(false);
    expect(emptyRes.lots).toHaveLength(0);
    expect(emptyRes.dailySeries).toHaveLength(0);
  });

  it("solves XIRR roots accurately (NPV(r) ≈ 0)", () => {
    const pct = solveXirrPct([
      { years: 0, amount: -1000 },
      { years: 1, amount: 1210 },
    ]);
    expect(pct).not.toBeNull();
    expect(pct!).toBeCloseTo(21, 4);

    // Extreme negative / invalid cashflow set
    expect(solveXirrPct([{ years: 0, amount: -1000 }])).toBeNull();
    expect(
      solveXirrPct([
        { years: 0, amount: -1000 },
        { years: 1, amount: -500 },
      ])
    ).toBeNull();
  });

  it("telescopes TWR exactly without double-counting entry fees when feePct > 0", () => {
    // Entry: $1,000 invested + 10% fee ($100) => $1,100 outlay. Day 0 close = 100 (MV=$1,000), Day 1 close = 120 (MV=$1,200).
    const candles = makeDailyCandles("2025-01-01", [100, 120, 120]);
    const c1 = makeCohort({
      id: "T1",
      cohortNumber: 1,
      entryIsoDate: "2025-01-01",
      entryPrice: 100,
      entryAllocation: 1000,
    });
    const sim = makeSimulation([c1], candles, 10, "BTCUSD");
    const res = computeBuyHoldProfitAnalytics({
      simulation: sim,
      params: { ...DEFAULT_NORM200_PARAMS, feePct: 10 },
      candles1D: candles,
      assetClass: "crypto_spot",
    });

    expect(res.dailySeries[0].dailyReturn).toBeCloseTo(-100 / 1100, 10);
    expect(res.dailySeries[1].dailyReturn).toBeCloseTo(0.2, 10);
    expect(res.dailySeries[2].twrIndex).toBeCloseTo(1200 / 1100, 10);
    expect(res.twrPct!).toBeCloseTo((1200 / 1100 - 1) * 100, 8);
  });

  it("computes headToHead currentValueDollars cleanly for 0% fee, unavailable bench, and negative equity", () => {
    const candles = makeDailyCandles("2025-01-01", [100, 110, 150]);
    const c1 = makeCohort({
      id: "T1",
      cohortNumber: 1,
      entryIsoDate: "2025-01-01",
      entryPrice: 100,
      entryAllocation: 1000,
      totalPnlDollars: -1200,
      roiPct: -120,
    });

    // 0% fee: all 3 rows satisfy currentValueDollars = capitalBasisDollars + netPnlDollars
    const simZeroFee = makeSimulation([c1], candles, 0, "BTCUSD");
    const resZeroFee = computeBuyHoldProfitAnalytics({
      simulation: simZeroFee,
      params: { ...DEFAULT_NORM200_PARAMS, feePct: 0 },
      candles1D: candles,
      assetClass: "crypto_spot",
    });
    for (const row of resZeroFee.headToHead) {
      expect(row.currentValueDollars).toBeCloseTo(
        row.capitalBasisDollars + row.netPnlDollars!,
        8
      );
    }
    const negStrat = resZeroFee.headToHead.find((r) => r.id === "strategy")!;
    expect(negStrat.currentValueDollars).toBeCloseTo(-200, 8);

    // Unavailable lump-sum benchmark: currentValueDollars and deltaVsStrategyDollars are null
    const simNoBench: StrategySimulationResult = {
      ...simZeroFee,
      kpis: {
        ...simZeroFee.kpis,
        benchmarkBuyHold: {
          ...simZeroFee.kpis.benchmarkBuyHold,
          available: false,
          netPnlDollars: null,
          returnPct: null,
          maxDrawdownDollars: null,
          maxDrawdownPct: null,
        },
      },
    };
    const resNoBench = computeBuyHoldProfitAnalytics({
      simulation: simNoBench,
      params: { ...DEFAULT_NORM200_PARAMS, feePct: 0 },
      candles1D: candles,
      assetClass: "crypto_spot",
    });
    const benchRow = resNoBench.headToHead.find((r) => r.id === "buy_hold_bench")!;
    expect(benchRow.currentValueDollars).toBeNull();
    expect(benchRow.deltaVsStrategyDollars).toBeNull();
  });

  it("computes mean drawdown including 0% peak bars", () => {
    expect(computeMeanDrawdownPct([])).toBeNull();
    expect(
      computeMeanDrawdownPct([
        { drawdownPct: 0 },
        { drawdownPct: -10 },
        { drawdownPct: -20 },
        { drawdownPct: 0 },
      ])
    ).toBeCloseTo(-7.5, 8);
    expect(
      computeMeanDrawdownPct([
        { drawdownPct: Number.NaN },
        { drawdownPct: -6 },
        { drawdownPct: 0 },
      ])
    ).toBeCloseTo(-3, 8);
    expect(computeMeanDrawdownPct([{ drawdownPct: Number.NaN }])).toBeNull();
  });

  it("computes historicalAvgDrawdownPct over full pre-entry candle history", () => {
    // Asset history starts BEFORE first entry (2025-01-01):
    // 2025-01-01: 200 (dd 0%)
    // 2025-01-02: 100 (dd -50%)
    // 2025-01-03: 150 (dd -25%)  <-- first entry here!
    // 2025-01-04: 150 (dd -25%)
    const candles = makeDailyCandles("2025-01-01", [200, 100, 150, 150]);
    const c1 = makeCohort({
      id: "T1",
      cohortNumber: 1,
      entryIsoDate: "2025-01-03",
      entryPrice: 150,
      entryAllocation: 1000,
    });
    const sim = makeSimulation([c1], candles.slice(2), 0, "BTCUSD");
    const res = computeBuyHoldProfitAnalytics({
      simulation: sim,
      params: { ...DEFAULT_NORM200_PARAMS, feePct: 0 },
      candles1D: candles,
      assetClass: "crypto_spot",
    });

    // Window DD starts at entry: [0%, 0%] => mean 0%
    expect(computeMeanDrawdownPct(res.dailySeries)).toBeCloseTo(0, 8);
    // Full asset history DD: [0%, -50%, -25%, -25%] => mean -25%
    expect(res.historicalStartIsoDate).toBe("2025-01-01");
    expect(res.historicalDrawdownBars).toBe(4);
    expect(res.historicalAvgDrawdownPct).toBeCloseTo(-25, 8);
  });

  it("returns 0 historicalAvgDrawdownPct for strictly rising closes", () => {
    const candles = makeDailyCandles("2025-01-01", [100, 110, 120, 130]);
    const c1 = makeCohort({
      id: "T1",
      cohortNumber: 1,
      entryIsoDate: "2025-01-01",
      entryPrice: 100,
      entryAllocation: 1000,
    });
    const sim = makeSimulation([c1], candles, 0, "BTCUSD");
    const res = computeBuyHoldProfitAnalytics({
      simulation: sim,
      params: { ...DEFAULT_NORM200_PARAMS, feePct: 0 },
      candles1D: candles,
      assetClass: "crypto_spot",
    });
    expect(res.historicalAvgDrawdownPct).toBe(0);
    expect(res.historicalDrawdownBars).toBe(4);
  });

  it("filters invalid closes, duplicates, and unclosed bars after endIsoDate for historical drawdown", () => {
    const t0 = isoDateToEpochSeconds("2025-01-01");
    const baseCandles: Candle[] = [
      // Duplicate invalid close on day 0 should be skipped in favor of valid close 100
      { time: t0, open: 0, high: 0, low: 0, close: 0, volume: 0 },
      { time: t0 + 1, open: 100, high: 100, low: 100, close: 100, volume: 10 },
      // Duplicate valid close on day 1 keeps first (80)
      { time: t0 + 86_400, open: 80, high: 80, low: 80, close: 80, volume: 10 },
      { time: t0 + 86_400 + 10, open: 50, high: 50, low: 50, close: 50, volume: 10 },
      // NaN close ignored
      { time: t0 + 2 * 86_400, open: 90, high: 90, low: 90, close: Number.NaN, volume: 10 },
      // Valid bar on endIsoDate (2025-01-04) — will use exitPrice 100
      { time: t0 + 3 * 86_400, open: 90, high: 90, low: 90, close: 90, volume: 10 },
    ];
    // Unclosed bar after endIsoDate (2025-01-05) with huge crash must be ignored
    const candlesWithUnclosed: Candle[] = [
      ...baseCandles,
      { time: t0 + 4 * 86_400, open: 10, high: 10, low: 10, close: 10, volume: 1 },
    ];
    const closedWindow = [
      { time: t0 + 86_400, open: 80, high: 80, low: 80, close: 80, volume: 10 },
      { time: t0 + 3 * 86_400, open: 100, high: 100, low: 100, close: 100, volume: 10 },
    ];
    const c1 = makeCohort({
      id: "T1",
      cohortNumber: 1,
      entryIsoDate: "2025-01-02",
      entryPrice: 80,
      entryAllocation: 800,
    });
    const sim = makeSimulation([c1], closedWindow, 0, "BTCUSD");
    const res = computeBuyHoldProfitAnalytics({
      simulation: sim,
      params: { ...DEFAULT_NORM200_PARAMS, feePct: 0 },
      candles1D: candlesWithUnclosed,
      assetClass: "crypto_spot",
    });

    // Valid deduped bars <= 2025-01-04: [100 (0%), 80 (-20%), exitPrice=100 (0%)] => mean -6.6667%
    expect(res.historicalStartIsoDate).toBe("2025-01-01");
    expect(res.historicalDrawdownBars).toBe(3);
    expect(res.historicalAvgDrawdownPct).toBeCloseTo(-20 / 3, 6);
  });

  it("returns null historicalAvgDrawdownPct when fewer than 2 valid historical candles exist", () => {
    const candles = makeDailyCandles("2025-01-01", [100]);
    const c1 = makeCohort({
      id: "T1",
      cohortNumber: 1,
      entryIsoDate: "2025-01-01",
      entryPrice: 100,
      entryAllocation: 1000,
    });
    const sim = makeSimulation([c1], candles, 0, "BTCUSD");
    const res = computeBuyHoldProfitAnalytics({
      simulation: sim,
      params: { ...DEFAULT_NORM200_PARAMS, feePct: 0 },
      candles1D: candles,
      assetClass: "crypto_spot",
    });
    expect(res.historicalAvgDrawdownPct).toBeNull();
    expect(res.historicalDrawdownBars).toBe(1);
    expect(res.historicalStartIsoDate).toBe("2025-01-01");
  });
});
