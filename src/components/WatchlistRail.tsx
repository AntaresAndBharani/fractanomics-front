import { useMemo, useState } from "react";
import { Briefcase, Check, Plus } from "lucide-react";
import type { WatchlistStrategyEntry } from "../hooks/useWatchlistStrategy";
import type { AssetStrategyStatusCode } from "../strategies/types";
import type { InstrumentSummary } from "../types/market";
import type {
  PortfolioActiveIntervalRow,
  PortfolioAnalyticsResult,
} from "../types/portfolio";
import {
  formatPrice,
  formatSignedChange,
  formatSignedPercent,
} from "../utils/format";

interface WatchlistRailProps {
  instruments: InstrumentSummary[];
  activeSymbol: string;
  loading: boolean;
  error: string | null;
  onSelectSymbol: (symbol: string) => void;
  strategyEnabled?: boolean;
  strategyEntries?: Record<string, WatchlistStrategyEntry>;
  portfolioAnalytics?: PortfolioAnalyticsResult;
  portfolioViewActive?: boolean;
  onTogglePortfolioView?: () => void;
  onOpenMembershipDialog?: (symbol: string) => void;
}

function statusPillClasses(code: AssetStrategyStatusCode): string {
  switch (code) {
    case "entry_signal":
      return "bg-cyan-50 dark:bg-cyan-950/60 border-cyan-500 text-cyan-700 dark:text-cyan-300";
    case "awaiting_speed":
      return "bg-violet-50 dark:bg-violet-950/45 border-violet-500/60 text-violet-700 dark:text-violet-300";
    case "open":
      return "bg-emerald-50 dark:bg-emerald-950/50 border-emerald-500/70 text-emerald-700 dark:text-emerald-300";
    case "primed":
      return "bg-sky-50 dark:bg-sky-950/40 border-sky-500/60 text-sky-700 dark:text-sky-300";
    case "rearm_pending":
      return "bg-amber-50 dark:bg-amber-950/40 border-amber-500/60 text-amber-700 dark:text-amber-300";
    case "insufficient":
    case "flat":
    default:
      return "bg-slate-50 dark:bg-[#0b0f17] border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400";
  }
}

export function WatchlistRail({
  instruments,
  activeSymbol,
  loading,
  error,
  onSelectSymbol,
  strategyEnabled = false,
  strategyEntries,
  portfolioAnalytics,
  portfolioViewActive = false,
  onTogglePortfolioView,
  onOpenMembershipDialog,
}: WatchlistRailProps) {
  const [filterMode, setFilterMode] = useState<"all" | "portfolio">("all");

  const activePortfolioBySymbol = useMemo(() => {
    const map = new Map<string, PortfolioActiveIntervalRow>();
    if (!portfolioAnalytics) return map;
    for (const row of portfolioAnalytics.activeRows) {
      map.set(row.interval.symbol, row);
    }
    return map;
  }, [portfolioAnalytics]);

  const activePortfolioCount = activePortfolioBySymbol.size;
  const visibleInstruments = useMemo(() => {
    if (filterMode !== "portfolio") return instruments;
    return instruments.filter((inst) => activePortfolioBySymbol.has(inst.symbol));
  }, [activePortfolioBySymbol, filterMode, instruments]);

  const showPortfolioControls = Boolean(
    onTogglePortfolioView && onOpenMembershipDialog
  );
  const netPnl = portfolioAnalytics?.kpis.totalNetPnlDollars ?? 0;
  const twrPct = portfolioAnalytics?.kpis.twrPct ?? 0;

  return (
    <aside className="lg:col-span-3 bg-white dark:bg-[#131b2b] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden min-w-0">
      {/* Pinned Portfolio Summary Card */}
      {showPortfolioControls && (
        <div className="p-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0b0f17]/50">
          <button
            type="button"
            data-testid="portfolio-summary-card"
            aria-pressed={portfolioViewActive}
            onClick={onTogglePortfolioView}
            className={`w-full text-left rounded-lg border px-3 py-2.5 transition-colors ${
              portfolioViewActive
                ? "border-amber-500 bg-amber-500/15 dark:bg-amber-500/15 ring-1 ring-amber-500/40"
                : "border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] hover:border-amber-500/60"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-6 h-6 rounded-md bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <Briefcase className="w-3.5 h-3.5" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                    My Portfolio
                  </div>
                  <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                    {activePortfolioCount} active asset
                    {activePortfolioCount === 1 ? "" : "s"}
                  </div>
                </div>
              </div>
              <div className="text-right font-mono tabular-nums shrink-0">
                {portfolioAnalytics &&
                (activePortfolioCount > 0 ||
                  portfolioAnalytics.closedRows.length > 0) ? (
                  <>
                    <div
                      className={`text-xs font-bold ${
                        netPnl >= 0
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-rose-600 dark:text-rose-400"
                      }`}
                    >
                      ${formatSignedChange(netPnl, 2)}
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                      TWR {formatSignedPercent(twrPct)}
                    </div>
                  </>
                ) : (
                  <span className="text-[10px] font-medium text-amber-700 dark:text-amber-300">
                    Open →
                  </span>
                )}
              </div>
            </div>
          </button>
        </div>
      )}

      <div className="px-3.5 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          Core Markets ({instruments.length || 5})
        </h2>
        {showPortfolioControls ? (
          <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 bg-slate-100/70 dark:bg-[#0b0f17] p-0.5 text-[10px]">
            <button
              type="button"
              onClick={() => setFilterMode("all")}
              className={`px-1.5 py-0.5 rounded font-medium ${
                filterMode === "all"
                  ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs"
                  : "text-slate-500 dark:text-slate-400"
              }`}
            >
              All ({instruments.length || 5})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode("portfolio")}
              className={`px-1.5 py-0.5 rounded font-medium ${
                filterMode === "portfolio"
                  ? "bg-white dark:bg-slate-800 text-amber-700 dark:text-amber-300 shadow-xs"
                  : "text-slate-500 dark:text-slate-400"
              }`}
            >
              Portfolio ({activePortfolioCount})
            </button>
          </div>
        ) : (
          <span className="text-xs text-slate-400 dark:text-slate-500 font-mono">
            {strategyEnabled ? "1D Strategy" : "24h/Session"}
          </span>
        )}
      </div>

      {loading && instruments.length === 0 ? (
        <div
          data-testid="watchlist-loading"
          className="flex lg:flex-col overflow-x-auto lg:overflow-x-visible divide-x lg:divide-x-0 lg:divide-y divide-slate-200 dark:divide-slate-800"
        >
          {Array.from({ length: 5 }).map((_, idx) => (
            <div
              key={idx}
              className="p-3.5 min-w-[165px] lg:min-w-0 flex items-center justify-between gap-2 animate-pulse"
            >
              <div className="space-y-2 flex-1">
                <div className="h-3.5 w-16 rounded bg-slate-200 dark:bg-slate-800" />
                <div className="h-3 w-24 rounded bg-slate-200 dark:bg-slate-800" />
              </div>
              <div className="space-y-2 text-right">
                <div className="h-3.5 w-16 rounded bg-slate-200 dark:bg-slate-800 ml-auto" />
                <div className="h-3 w-12 rounded bg-slate-200 dark:bg-slate-800 ml-auto" />
              </div>
            </div>
          ))}
        </div>
      ) : error && instruments.length === 0 ? (
        <div className="p-4 text-xs text-slate-500 dark:text-slate-400">
          <p className="text-rose-600 dark:text-rose-400 font-medium mb-1">Watchlist unavailable</p>
          <p>{error}</p>
        </div>
      ) : visibleInstruments.length === 0 && filterMode === "portfolio" ? (
        <div className="p-4 text-xs text-center text-slate-500 dark:text-slate-400 space-y-2">
          <p>No active holdings in portfolio yet.</p>
          <button
            type="button"
            onClick={() => setFilterMode("all")}
            className="text-cyan-700 dark:text-cyan-400 font-medium hover:underline"
          >
            Show All Markets
          </button>
        </div>
      ) : (
        <div className="flex lg:flex-col overflow-x-auto lg:overflow-x-visible divide-x lg:divide-x-0 lg:divide-y divide-slate-200 dark:divide-slate-800">
          {visibleInstruments.map((inst) => {
            const isActive = !portfolioViewActive && inst.symbol === activeSymbol;
            const isPositive = inst.change_percent >= 0;
            const changeColor = isPositive
              ? "text-emerald-600 dark:text-emerald-400"
              : "text-rose-600 dark:text-rose-400";
            const portfolioRow = activePortfolioBySymbol.get(inst.symbol);
            const inPortfolio = Boolean(portfolioRow);

            const rowAccentClasses = isActive
              ? "bg-slate-100 dark:bg-slate-800/80 border-b-2 lg:border-b-0 lg:border-l-2 border-blue-600"
              : inPortfolio
                ? "bg-amber-500/[0.04] dark:bg-amber-500/[0.06] border-b-2 lg:border-b-0 lg:border-l-2 border-amber-500 hover:bg-amber-500/[0.09]"
                : "hover:bg-slate-50 dark:hover:bg-slate-800/40";
            const stratEntry = strategyEnabled ? strategyEntries?.[inst.symbol] : undefined;

            return (
              <div
                key={inst.symbol}
                className={`flex items-stretch transition-colors ${
                  strategyEnabled ? "min-w-[215px]" : "min-w-[195px]"
                } lg:min-w-0 lg:w-full ${rowAccentClasses}`}
              >
                <button
                  type="button"
                  data-testid={`watchlist-item-${inst.symbol}`}
                  aria-current={isActive ? "true" : undefined}
                  onClick={() => onSelectSymbol(inst.symbol)}
                  className="flex-1 min-w-0 text-left p-3.5 flex flex-col gap-1.5"
                >
                  <div className="w-full flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                          {inst.symbol}
                        </span>
                        <span className="text-xs text-slate-400 dark:text-slate-500 font-mono">
                          {inst.upstream_symbol}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {inst.name}
                      </div>
                    </div>

                    <div className="text-right font-mono tabular-nums shrink-0">
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {formatPrice(inst.price, inst.decimals)}
                      </div>
                      <div className={`text-xs font-medium ${changeColor}`}>
                        {formatSignedPercent(inst.change_percent)}
                      </div>
                    </div>
                  </div>

                  {portfolioRow && (
                    <div
                      data-testid={`watchlist-portfolio-${inst.symbol}`}
                      className="w-full flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-900 dark:text-amber-200 border border-amber-500/25"
                    >
                      <span>
                        Inv ${formatPrice(portfolioRow.openCostBasisDollars, 0)}
                      </span>
                      <span
                        className={
                          portfolioRow.totalNetPnlDollars >= 0
                            ? "text-emerald-700 dark:text-emerald-300 font-semibold"
                            : "text-rose-700 dark:text-rose-300 font-semibold"
                        }
                      >
                        ${formatSignedChange(portfolioRow.totalNetPnlDollars, 2)}
                      </span>
                    </div>
                  )}

                  {strategyEnabled && (
                    <div data-testid={`watchlist-strategy-${inst.symbol}`} className="w-full">
                      {stratEntry?.loading ? (
                        <div
                          data-testid={`watchlist-strategy-loading-${inst.symbol}`}
                          className="h-5 w-32 rounded bg-slate-200 dark:bg-slate-800 animate-pulse"
                        />
                      ) : stratEntry?.error ? (
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700 text-xs font-mono text-slate-400 dark:text-slate-500">
                          1D UNAVAILABLE
                        </span>
                      ) : stratEntry?.status ? (
                        <span
                          className={`inline-flex items-center px-1.5 py-0.5 rounded border text-xs font-mono font-semibold ${statusPillClasses(
                            stratEntry.status.code
                          )}`}
                        >
                          {stratEntry.status.label}
                        </span>
                      ) : null}
                    </div>
                  )}
                </button>

                {onOpenMembershipDialog && (
                  <div className="pr-2 flex items-center shrink-0">
                    <button
                      type="button"
                      data-testid={`portfolio-toggle-${inst.symbol}`}
                      aria-label={
                        inPortfolio
                          ? `Manage ${inst.symbol} portfolio membership`
                          : `Add ${inst.symbol} to portfolio`
                      }
                      title={
                        inPortfolio
                          ? `Manage ${inst.symbol} in portfolio`
                          : `Add ${inst.symbol} to portfolio`
                      }
                      onClick={() => onOpenMembershipDialog(inst.symbol)}
                      className={`w-8 h-8 rounded-md border flex items-center justify-center transition-colors ${
                        inPortfolio
                          ? "border-amber-500/60 bg-amber-500/15 text-amber-700 dark:text-amber-300 hover:bg-amber-500/25"
                          : "border-slate-200 dark:border-slate-700 text-slate-400 dark:text-slate-500 hover:text-amber-600 dark:hover:text-amber-300 hover:border-amber-500/50"
                      }`}
                    >
                      {inPortfolio ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Plus className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </aside>
  );
}
