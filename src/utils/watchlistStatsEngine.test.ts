import { describe, expect, it } from "vitest";
import type { StrategyKpis } from "../strategies/types";
import {
  aggregateWatchlistStats,
  getAssetVsBuyHoldDelta,
  type WatchlistAssetStatSummary,
} from "./watchlistStatsEngine";

function makeKpis(overrides: Partial<StrategyKpis> = {}): StrategyKpis {
  return {
    totalCohorts: 0,
    openCohorts: 0,
    closedCohorts: 0,
    overlappingCohorts: 0,
    tpExitCount: 0,
    timeStopCount: 0,
    initialSlCount: 0,
    profitableClosedCount: 0,
    winRatePct: 0,
    avgCohortReturnPct: 0,
    medianCohortReturnPct: 0,
    realizedPnlDollars: 0,
    unrealizedPnlDollars: 0,
    totalNetPnlDollars: 0,
    totalFeesDollars: 0,
    grossProfitDollars: 0,
    grossLossDollars: 0,
    profitFactor: 0,
    maxConcurrentCohorts: 0,
    peakCapitalDeployed: 0,
    returnOnPeakCapitalPct: 0,
    exposureDays: 0,
    evaluatedTradingDays: 0,
    exposurePct: 0,
    maxDrawdownDollars: 0,
    maxDrawdownPctOfPeakCapital: 0,
    benchmarkBuyHold: {
      available: false,
      startIsoDate: null,
      endIsoDate: null,
      entryPrice: null,
      exitPrice: null,
      capitalBasisDollars: 0,
      netPnlDollars: null,
      returnPct: null,
      maxDrawdownDollars: null,
      maxDrawdownPct: null,
    },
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
    ...overrides,
  };
}

function makeSummary(
  symbol: string,
  currency: string,
  overrides: Partial<WatchlistAssetStatSummary> = {}
): WatchlistAssetStatSummary {
  return {
    symbol,
    name: `${symbol} Name`,
    currency,
    decimals: 2,
    loading: false,
    error: null,
    insufficientHistory: false,
    closedCandleCount: 300,
    status: {
      strategyId: "norm200_1s",
      code: "flat",
      label: "FLAT",
      lastClosedIsoDate: "2026-01-03",
      latestNorm200: 1.0,
      latestZScore: 0,
      armed: true,
      entryPendingNextOpen: false,
      exitPendingNextOpen: false,
      openCohortCount: 0,
      openUnrealizedPnlDollars: 0,
    },
    kpis: makeKpis(),
    closedCohortReturnsPct: [],
    allCohortReturnsPct: [],
    dailySeries: [],
    ...overrides,
  };
}

describe("watchlistStatsEngine", () => {
  it("pools trades, rates, fees, benchmarks, and computes date-aligned equity drawdown with forward-fill", () => {
    const us500 = makeSummary("US500", "USD", {
      kpis: makeKpis({
        totalCohorts: 3,
        closedCohorts: 2,
        openCohorts: 1,
        tpExitCount: 1,
        timeStopCount: 1,
        initialSlCount: 0,
        profitableClosedCount: 1,
        realizedPnlDollars: 30,
        unrealizedPnlDollars: 10,
        totalNetPnlDollars: 40,
        totalFeesDollars: 2,
        grossProfitDollars: 50,
        grossLossDollars: 20,
        profitFactor: 2.5,
        benchmarkBuyHold: {
          available: true,
          startIsoDate: "2026-01-01",
          endIsoDate: "2026-01-04",
          entryPrice: 100,
          exitPrice: 150,
          capitalBasisDollars: 200,
          netPnlDollars: 100,
          returnPct: 50,
          maxDrawdownDollars: -10,
          maxDrawdownPct: -5,
        },
        benchmarkBuyHoldProfit: {
          available: true,
          startIsoDate: "2026-01-01",
          endIsoDate: "2026-01-04",
          entryCount: 3,
          totalQty: 3,
          avgEntryPrice: 100,
          exitPrice: 130,
          totalInvestedDollars: 300,
          totalEntryFeesDollars: 1.5,
          currentValueDollars: 390,
          netPnlDollars: 88.5,
          returnPct: 29.5,
        },
      }),
      closedCohortReturnsPct: [50, -20],
      allCohortReturnsPct: [50, -20, 10],
      dailySeries: [
        // Trading days (skips weekend 2026-01-03)
        { isoDate: "2026-01-02", time: 1, realizedNetPnl: 50, unrealizedPnl: 0, netPnl: 50, openCostBasis: 100, openCohortCount: 1, totalFeesPaid: 1 },
        { isoDate: "2026-01-04", time: 3, realizedNetPnl: 30, unrealizedPnl: 10, netPnl: 40, openCostBasis: 100, openCohortCount: 1, totalFeesPaid: 2 },
      ],
    });

    const btc = makeSummary("BTCUSDT", "USD", {
      kpis: makeKpis({
        totalCohorts: 2,
        closedCohorts: 2,
        openCohorts: 0,
        tpExitCount: 2,
        profitableClosedCount: 2,
        realizedPnlDollars: 60,
        totalNetPnlDollars: 60,
        totalFeesDollars: 3,
        grossProfitDollars: 60,
        grossLossDollars: 0,
        profitFactor: null,
        benchmarkBuyHold: {
          available: true,
          startIsoDate: "2026-01-01",
          endIsoDate: "2026-01-04",
          entryPrice: 100,
          exitPrice: 120,
          capitalBasisDollars: 100,
          netPnlDollars: 20,
          returnPct: 20,
          maxDrawdownDollars: -5,
          maxDrawdownPct: -5,
        },
        benchmarkBuyHoldProfit: {
          available: true,
          startIsoDate: "2026-01-01",
          endIsoDate: "2026-01-04",
          entryCount: 2,
          totalQty: 2,
          avgEntryPrice: 100,
          exitPrice: 115,
          totalInvestedDollars: 200,
          totalEntryFeesDollars: 1,
          currentValueDollars: 230,
          netPnlDollars: 29,
          returnPct: 14.5,
        },
      }),
      closedCohortReturnsPct: [20, 40],
      allCohortReturnsPct: [20, 40],
      dailySeries: [
        { isoDate: "2026-01-02", time: 1, realizedNetPnl: 20, unrealizedPnl: 0, netPnl: 20, openCostBasis: 100, openCohortCount: 2, totalFeesPaid: 1 },
        // Weekend day: US500 must forward-fill netPnl=50 & openCohortCount=1
        { isoDate: "2026-01-03", time: 2, realizedNetPnl: -10, unrealizedPnl: 0, netPnl: -10, openCostBasis: 0, openCohortCount: 0, totalFeesPaid: 2 },
        { isoDate: "2026-01-04", time: 3, realizedNetPnl: 60, unrealizedPnl: 0, netPnl: 60, openCostBasis: 0, openCohortCount: 0, totalFeesPaid: 3 },
      ],
    });

    const stats = aggregateWatchlistStats([us500, btc], new Set(), 100);

    expect(stats.includedCount).toBe(2);
    expect(stats.isMultiCurrency).toBe(false);
    expect(stats.displayCurrency).toBe("USD");
    expect(stats.totalCohorts).toBe(5);
    expect(stats.closedCohorts).toBe(4);
    expect(stats.openCohorts).toBe(1);
    expect(stats.totalNetPnlDollars).toBe(100);
    expect(stats.totalFeesDollars).toBe(5);
    expect(stats.winRatePct).toBe(75);
    expect(stats.profitFactor).toBeCloseTo(110 / 20, 6);
    // Pooled closed returns: [-20, 20, 40, 50] => avg 22.5, median 30
    expect(stats.avgCohortReturnPct).toBeCloseTo(22.5, 6);
    expect(stats.medianCohortReturnPct).toBeCloseTo(30, 6);
    // Combined equity by date:
    // 2026-01-02: 50 + 20 = 70 (peak 70), openCohorts = 3
    // 2026-01-03: 50 (ffill) + (-10) = 40 (dd -30), openCohorts = 1
    // 2026-01-04: 40 + 60 = 100 (peak 100), openCohorts = 1
    expect(stats.maxDrawdownDollars).toBe(-30);
    expect(stats.maxConcurrentCohorts).toBe(3);
    expect(stats.peakCapitalDeployed).toBe(300);
    expect(stats.returnOnPeakCapitalPct).toBeCloseTo((100 / 300) * 100, 6);
    expect(stats.maxDrawdownPctOfPeakCapital).toBeCloseTo((-30 / 300) * 100, 6);
    expect(stats.exposureDays).toBe(3);
    expect(stats.evaluatedTradingDays).toBe(3);
    expect(stats.exposurePct).toBe(100);
    expect(stats.buyHoldBench.netPnlDollars).toBe(120);
    expect(stats.buyHoldBench.capitalBasisDollars).toBe(300);
    expect(stats.buyHoldBench.returnPct).toBeCloseTo(40, 6);
    expect(stats.buyHoldProfit.netPnlDollars).toBeCloseTo(117.5, 6);
    expect(stats.buyHoldProfit.totalInvestedDollars).toBe(500);
    expect(stats.buyHoldProfit.entryCount).toBe(5);
    expect(stats.buyHoldProfit.returnPct).toBeCloseTo(23.5, 6);
    expect(getAssetVsBuyHoldDelta(us500)).toBe(-60);
    expect(getAssetVsBuyHoldDelta(btc)).toBe(40);
  });

  it("handles profitFactor=null (infinite), excluded symbols, insufficient/error rows, and mixed currencies", () => {
    const eur = makeSummary("DE40", "EUR", {
      kpis: makeKpis({
        totalCohorts: 1,
        closedCohorts: 1,
        tpExitCount: 1,
        profitableClosedCount: 1,
        totalNetPnlDollars: 25,
        grossProfitDollars: 25,
        grossLossDollars: 0,
        profitFactor: null,
      }),
      closedCohortReturnsPct: [25],
      allCohortReturnsPct: [25],
      dailySeries: [
        { isoDate: "2026-01-02", time: 1, realizedNetPnl: 25, unrealizedPnl: 0, netPnl: 25, openCostBasis: 0, openCohortCount: 0, totalFeesPaid: 0 },
      ],
    });
    const usd = makeSummary("US100", "USD", {
      kpis: makeKpis({
        totalCohorts: 1,
        closedCohorts: 1,
        tpExitCount: 1,
        profitableClosedCount: 1,
        totalNetPnlDollars: 35,
        grossProfitDollars: 35,
        grossLossDollars: 0,
        profitFactor: null,
      }),
      closedCohortReturnsPct: [35],
      allCohortReturnsPct: [35],
    });
    const insuff = makeSummary("NEWIPO", "USD", { insufficientHistory: true, kpis: null });
    const errored = makeSummary("BAD", "GBP", { error: "Timeout", kpis: null });

    const stats = aggregateWatchlistStats([eur, usd, insuff, errored], new Set(), 100);
    expect(stats.isMultiCurrency).toBe(true);
    expect(stats.displayCurrency).toBe("NOM");
    expect(stats.distinctCurrencies).toEqual(["EUR", "USD"]);
    expect(stats.profitFactor).toBeNull();
    expect(stats.includedCount).toBe(2);
    expect(stats.insufficientCount).toBe(1);
    expect(stats.errorCount).toBe(1);

    // Excluding USD collapses back to single currency EUR
    const eurOnly = aggregateWatchlistStats([eur, usd, insuff, errored], new Set(["US100"]), 100);
    expect(eurOnly.isMultiCurrency).toBe(false);
    expect(eurOnly.displayCurrency).toBe("EUR");
    expect(eurOnly.excludedCount).toBe(1);
    expect(eurOnly.totalNetPnlDollars).toBe(25);
  });

  it("falls back to open cohort returns when there are 0 closed cohorts", () => {
    const openOnly = makeSummary("XAUUSD", "USD", {
      kpis: makeKpis({ totalCohorts: 2, openCohorts: 2, closedCohorts: 0 }),
      closedCohortReturnsPct: [],
      allCohortReturnsPct: [5, 15],
    });
    const stats = aggregateWatchlistStats([openOnly], new Set(), 100);
    expect(stats.avgCohortReturnPct).toBe(10);
    expect(stats.medianCohortReturnPct).toBe(10);
    expect(stats.winRatePct).toBe(0);
    expect(stats.profitFactor).toBe(0);
  });

  it("computes pooled B&H Profit XIRR when span >= 365d and returns null below 365d", () => {
    const shortSpan = makeSummary("SHORT", "USD", {
      kpis: makeKpis({
        benchmarkBuyHoldProfit: {
          available: true,
          startIsoDate: "2025-06-01",
          endIsoDate: "2026-01-01",
          entryCount: 1,
          totalQty: 10,
          avgEntryPrice: 100,
          exitPrice: 120,
          totalInvestedDollars: 1000,
          totalEntryFeesDollars: 0,
          currentValueDollars: 1200,
          netPnlDollars: 200,
          returnPct: 20,
        },
      }),
      buyHoldProfitCashflows: {
        "2025-06-01": -1000,
        "2026-01-01": 1200,
      },
      buyHoldProfitEndIsoDate: "2026-01-01",
    });

    const shortStats = aggregateWatchlistStats([shortSpan], new Set(), 1000);
    expect(shortStats.buyHoldProfit.capitalSpanDays).toBe(214);
    expect(shortStats.buyHoldProfit.xirrPct).toBeNull();

    const longSpan = makeSummary("LONG", "USD", {
      kpis: makeKpis({
        benchmarkBuyHoldProfit: {
          available: true,
          startIsoDate: "2024-01-01",
          endIsoDate: "2025-01-01",
          entryCount: 1,
          totalQty: 10,
          avgEntryPrice: 100,
          exitPrice: 200,
          totalInvestedDollars: 1000,
          totalEntryFeesDollars: 0,
          currentValueDollars: 2000,
          netPnlDollars: 1000,
          returnPct: 100,
        },
      }),
      buyHoldProfitCashflows: {
        "2024-01-01": -1000,
        "2025-01-01": 2000,
      },
      buyHoldProfitEndIsoDate: "2025-01-01",
    });

    const longStats = aggregateWatchlistStats([longSpan], new Set(), 1000);
    expect(longStats.buyHoldProfit.capitalSpanDays).toBe(366);
    expect(longStats.buyHoldProfit.xirrPct).not.toBeNull();
    expect(longStats.buyHoldProfit.xirrPct!).toBeCloseTo(
      (Math.pow(2, 365.25 / 366) - 1) * 100,
      4
    );
  });
});
