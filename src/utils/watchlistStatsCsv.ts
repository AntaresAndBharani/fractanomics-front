import type { Norm200StrategyParams, StrategyId } from "../strategies/types";
import { rowToCsv } from "./strategyCsv";
import {
  getAssetVsBuyHoldDelta,
  isEligibleSummary,
  type WatchlistAssetStatSummary,
  type WatchlistGlobalStats,
} from "./watchlistStatsEngine";

export interface WatchlistStatsCsvRuleMeta {
  label: string;
  tag: string;
  watchlistName: string;
  excludedCount: number;
}

export interface WatchlistStatsCsvInput {
  scopeLabel: string;
  scopeKind?: "watchlist" | "market";
  activeRuleMeta?: WatchlistStatsCsvRuleMeta | null;
  strategyId: StrategyId;
  strategyLabel: string;
  params: Norm200StrategyParams;
  globalStats: WatchlistGlobalStats;
  rows: readonly WatchlistAssetStatSummary[];
  excludedSymbols: ReadonlySet<string>;
}

const ASSET_HEADERS = [
  "record_type",
  "symbol",
  "name",
  "currency",
  "included_in_global",
  "eligibility",
  "net_pnl",
  "return_on_peak_cap_pct",
  "win_rate_pct",
  "profit_factor",
  "max_drawdown",
  "max_drawdown_pct",
  "total_trades",
  "closed_trades",
  "open_trades",
  "open_status",
  "buy_hold_bench_pnl",
  "vs_buy_hold_delta",
  "buy_hold_profit_pnl",
  "fees",
  "exposure_pct",
  "note",
] as const;

export function buildWatchlistStatsCsvFilename(
  scopeLabel: string,
  scopeKind: "watchlist" | "market" = "watchlist",
  ruleTag?: string | null
): string {
  const prefix =
    scopeKind === "market" ? "market_strategy_stats" : "watchlist_strategy_stats";
  const fallback = scopeKind === "market" ? "market" : "watchlist";
  const safeScope =
    scopeLabel
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "_")
      .replace(/^_+|_+$/g, "") || fallback;
  const safeRule = ruleTag
    ? ruleTag
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, "_")
        .replace(/^_+|_+$/g, "")
    : "";
  return safeRule ? `${prefix}_${safeScope}_${safeRule}.csv` : `${prefix}_${safeScope}.csv`;
}

export function buildWatchlistStatsCsv({
  scopeLabel,
  activeRuleMeta,
  strategyId,
  strategyLabel,
  params,
  globalStats,
  rows,
  excludedSymbols,
}: WatchlistStatsCsvInput): string {
  const lines: string[] = [];

  lines.push(rowToCsv(["section", "metric", "value", "extra"]));
  lines.push(rowToCsv(["META", "scope", scopeLabel, ""]));
  if (activeRuleMeta) {
    const extra =
      activeRuleMeta.excludedCount > 0
        ? `${activeRuleMeta.watchlistName} · -${activeRuleMeta.excludedCount} excl.`
        : activeRuleMeta.watchlistName;
    lines.push(rowToCsv(["META", "live_rule", activeRuleMeta.label, extra]));
  }
  lines.push(rowToCsv(["META", "strategy", strategyLabel, strategyId]));
  lines.push(rowToCsv(["META", "start_date", params.startDate ?? "full_history", ""]));
  lines.push(rowToCsv(["META", "allocation_per_trade", params.allocation, globalStats.displayCurrency]));
  lines.push(rowToCsv(["META", "fee_pct", params.feePct, ""]));
  lines.push(rowToCsv(["META", "sl_pct", params.slPct, ""]));
  lines.push(rowToCsv(["META", "time_stop_bars", params.timeStopBars, ""]));
  lines.push(rowToCsv(["META", "re_arm_depth", params.reArmDepth, ""]));
  lines.push(
    rowToCsv([
      "GLOBAL",
      "included_assets",
      globalStats.includedCount,
      `${globalStats.eligibleCount} eligible / ${globalStats.excludedCount} excluded / ${globalStats.insufficientCount} insufficient / ${globalStats.errorCount} error`,
    ])
  );
  lines.push(
    rowToCsv([
      "GLOBAL",
      "currency_basis",
      globalStats.isMultiCurrency ? "NOMINAL_FX_HEDGED" : globalStats.displayCurrency,
      globalStats.distinctCurrencies.join("|"),
    ])
  );
  lines.push(
    rowToCsv([
      "GLOBAL",
      "total_net_pnl",
      globalStats.totalNetPnlDollars,
      `${globalStats.returnOnPeakCapitalPct.toFixed(2)}% peak cap`,
    ])
  );
  lines.push(
    rowToCsv([
      "GLOBAL",
      "avg_cohort_return_pct",
      globalStats.avgCohortReturnPct,
      `median ${globalStats.medianCohortReturnPct.toFixed(2)}%`,
    ])
  );
  lines.push(
    rowToCsv([
      "GLOBAL",
      "win_rate_pct",
      globalStats.winRatePct,
      `${globalStats.tpExitCount}TP ${globalStats.timeStopCount}TS ${globalStats.initialSlCount}SL`,
    ])
  );
  lines.push(
    rowToCsv([
      "GLOBAL",
      "profit_factor",
      globalStats.profitFactor === null ? "INF" : globalStats.profitFactor,
      `fees ${globalStats.totalFeesDollars}`,
    ])
  );
  lines.push(
    rowToCsv([
      "GLOBAL",
      "max_drawdown",
      globalStats.maxDrawdownDollars,
      `${globalStats.maxDrawdownPctOfPeakCapital.toFixed(2)}% peak / exp ${globalStats.exposurePct.toFixed(1)}%`,
    ])
  );
  lines.push(
    rowToCsv([
      "GLOBAL",
      "cohorts_and_peak",
      globalStats.totalCohorts,
      `peak x${globalStats.maxConcurrentCohorts} (${globalStats.peakCapitalDeployed}) / ${globalStats.openCohorts} open`,
    ])
  );
  lines.push(
    rowToCsv([
      "GLOBAL",
      "buy_hold_bench_pnl",
      globalStats.buyHoldBench.available ? globalStats.buyHoldBench.netPnlDollars : "N/A",
      globalStats.buyHoldBench.available
        ? `${globalStats.buyHoldBench.returnPct.toFixed(2)}%`
        : "",
    ])
  );
  lines.push(
    rowToCsv([
      "GLOBAL",
      "buy_hold_profit_pnl",
      globalStats.buyHoldProfit.available ? globalStats.buyHoldProfit.netPnlDollars : "N/A",
      globalStats.buyHoldProfit.available
        ? `${globalStats.buyHoldProfit.returnPct.toFixed(2)}% / ${globalStats.buyHoldProfit.entryCount} entries`
        : "",
    ])
  );

  lines.push("");
  lines.push(rowToCsv([...ASSET_HEADERS]));

  for (const row of rows) {
    const eligible = isEligibleSummary(row);
    const included = eligible && !excludedSymbols.has(row.symbol);
    const eligibility = row.loading
      ? "loading"
      : row.error
        ? "error"
        : row.insufficientHistory
          ? "insufficient_history"
          : "eligible";
    const k = row.kpis;
    const vsBh = getAssetVsBuyHoldDelta(row);
    lines.push(
      rowToCsv([
        "ASSET",
        row.symbol,
        row.name,
        row.currency,
        included,
        eligibility,
        eligible && k ? k.totalNetPnlDollars : "",
        eligible && k ? k.returnOnPeakCapitalPct : "",
        eligible && k && k.closedCohorts > 0 ? k.winRatePct : "",
        eligible && k && k.closedCohorts > 0
          ? k.profitFactor === null
            ? "INF"
            : k.profitFactor
          : "",
        eligible && k ? k.maxDrawdownDollars : "",
        eligible && k ? k.maxDrawdownPctOfPeakCapital : "",
        eligible && k ? k.totalCohorts : "",
        eligible && k ? k.closedCohorts : "",
        eligible && k ? k.openCohorts : "",
        row.status?.label ?? (row.error ? "ERROR" : row.insufficientHistory ? "INSUFFICIENT" : ""),
        eligible && k && k.benchmarkBuyHold.available ? k.benchmarkBuyHold.netPnlDollars : "",
        eligible && vsBh !== null ? vsBh : "",
        eligible && k && k.benchmarkBuyHoldProfit.available ? k.benchmarkBuyHoldProfit.netPnlDollars : "",
        eligible && k ? k.totalFeesDollars : "",
        eligible && k ? k.exposurePct : "",
        row.error ?? (row.insufficientHistory ? `Only ${row.closedCandleCount} closed 1D bars` : ""),
      ])
    );
  }

  return `${lines.join("\n")}\n`;
}

export function downloadWatchlistStatsCsv(input: WatchlistStatsCsvInput): void {
  if (typeof document === "undefined" || typeof URL === "undefined") {
    return;
  }
  const csv = buildWatchlistStatsCsv(input);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = buildWatchlistStatsCsvFilename(
    input.scopeLabel,
    input.scopeKind,
    input.activeRuleMeta?.tag
  );
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(objectUrl);
}
