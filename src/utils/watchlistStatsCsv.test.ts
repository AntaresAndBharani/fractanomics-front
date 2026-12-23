import { describe, expect, it } from "vitest";
import { DEFAULT_NORM200_PARAMS } from "../strategies/types";
import {
  buildWatchlistStatsCsv,
  buildWatchlistStatsCsvFilename,
} from "./watchlistStatsCsv";
import {
  aggregateWatchlistStats,
  type WatchlistAssetStatSummary,
} from "./watchlistStatsEngine";

describe("watchlistStatsCsv", () => {
  it("builds sanitized filenames for watchlists and markets", () => {
    expect(buildWatchlistStatsCsvFilename("Global (5)")).toBe(
      "watchlist_strategy_stats_global_5.csv"
    );
    expect(buildWatchlistStatsCsvFilename("!!!")).toBe(
      "watchlist_strategy_stats_watchlist.csv"
    );
    expect(buildWatchlistStatsCsvFilename("US500 · S&P 500 (503)", "market")).toBe(
      "market_strategy_stats_us500_s_p_500_503.csv"
    );
    expect(buildWatchlistStatsCsvFilename("!!!", "market")).toBe(
      "market_strategy_stats_market.csv"
    );
    expect(buildWatchlistStatsCsvFilename("US100 · Nasdaq 100 (26/101)", "market", "top_25pct")).toBe(
      "market_strategy_stats_us100_nasdaq_100_26_101_top_25pct.csv"
    );
  });

  it("exports global summary, sorted asset rows, and guards against formula injection", () => {
    const row: WatchlistAssetStatSummary = {
      symbol: "US500",
      name: "=HYPERLINK(\"http://evil\")",
      currency: "USD",
      decimals: 2,
      loading: false,
      error: null,
      insufficientHistory: false,
      closedCandleCount: 500,
      status: {
        strategyId: "norm200_1s",
        code: "open",
        label: "OPEN ×1",
        lastClosedIsoDate: "2026-01-02",
        latestNorm200: 0.98,
        latestZScore: -1.1,
        armed: false,
        entryPendingNextOpen: false,
        exitPendingNextOpen: false,
        openCohortCount: 1,
        openUnrealizedPnlDollars: 10,
      },
      kpis: {
        totalCohorts: 2,
        openCohorts: 1,
        closedCohorts: 1,
        overlappingCohorts: 0,
        tpExitCount: 1,
        timeStopCount: 0,
        initialSlCount: 0,
        profitableClosedCount: 1,
        winRatePct: 100,
        avgCohortReturnPct: 15,
        medianCohortReturnPct: 15,
        realizedPnlDollars: 15,
        unrealizedPnlDollars: 10,
        totalNetPnlDollars: 25,
        totalFeesDollars: 0,
        grossProfitDollars: 15,
        grossLossDollars: 0,
        profitFactor: null,
        maxConcurrentCohorts: 1,
        peakCapitalDeployed: 100,
        returnOnPeakCapitalPct: 25,
        exposureDays: 10,
        evaluatedTradingDays: 20,
        exposurePct: 50,
        maxDrawdownDollars: -5,
        maxDrawdownPctOfPeakCapital: -5,
        benchmarkBuyHold: {
          available: true,
          startIsoDate: "2026-01-01",
          endIsoDate: "2026-01-20",
          entryPrice: 100,
          exitPrice: 110,
          capitalBasisDollars: 100,
          netPnlDollars: 10,
          returnPct: 10,
          maxDrawdownDollars: -2,
          maxDrawdownPct: -2,
        },
        benchmarkBuyHoldProfit: {
          available: true,
          startIsoDate: "2026-01-01",
          endIsoDate: "2026-01-20",
          entryCount: 1,
          totalQty: 1,
          avgEntryPrice: 100,
          exitPrice: 110,
          totalInvestedDollars: 100,
          totalEntryFeesDollars: 0,
          currentValueDollars: 110,
          netPnlDollars: 10,
          returnPct: 10,
        },
      },
      closedCohortReturnsPct: [15],
      allCohortReturnsPct: [15, 10],
      dailySeries: [
        {
          isoDate: "2026-01-02",
          time: 1,
          realizedNetPnl: 15,
          unrealizedPnl: 10,
          netPnl: 25,
          openCostBasis: 100,
          openCohortCount: 1,
          totalFeesPaid: 0,
        },
      ],
    };

    const globalStats = aggregateWatchlistStats([row], new Set(), 100);
    const csv = buildWatchlistStatsCsv({
      scopeLabel: "Global (1)",
      strategyId: "norm200_1s",
      strategyLabel: "Norm200 ±1σ",
      params: DEFAULT_NORM200_PARAMS,
      globalStats,
      rows: [row],
      excludedSymbols: new Set(),
    });

    expect(csv).toContain("GLOBAL,total_net_pnl,25");
    expect(csv).toContain("GLOBAL,win_rate_pct,100,1TP 0TS 0SL");
    expect(csv).toContain("GLOBAL,profit_factor,INF");
    expect(csv).toContain("ASSET,US500,\"'=HYPERLINK(\"\"http://evil\"\")\"");
    expect(csv).toContain("OPEN ×1");
    expect(csv).not.toContain("META,live_rule");

    const ruledCsv = buildWatchlistStatsCsv({
      scopeLabel: "US100 · Nasdaq 100 · Top 25% (25/101)",
      scopeKind: "market",
      activeRuleMeta: {
        label: "Top 25%",
        tag: "top_25pct_excl1",
        watchlistName: "Global",
        excludedCount: 1,
      },
      strategyId: "norm200_1s",
      strategyLabel: "Norm200 ±1σ",
      params: DEFAULT_NORM200_PARAMS,
      globalStats,
      rows: [row],
      excludedSymbols: new Set(),
    });
    expect(ruledCsv).toContain("META,live_rule,Top 25%,Global · -1 excl.");
  });
});
