import { ArrowRight, Briefcase } from "lucide-react";
import type { PortfolioAnalyticsResult } from "../../types/portfolio";
import {
  formatMoneyInCurrency,
  formatSignedChange,
  formatSignedPercent,
} from "../../utils/format";

interface SidebarPortfolioStripProps {
  activePortfolioCount: number;
  isMultiCurrencyPortfolio: boolean;
  portfolioCurrencies: ReadonlySet<string>;
  portfolioAnalytics?: PortfolioAnalyticsResult;
  portfolioViewActive: boolean;
  onTogglePortfolioView: () => void;
}

export function SidebarPortfolioStrip({
  activePortfolioCount,
  isMultiCurrencyPortfolio,
  portfolioCurrencies,
  portfolioAnalytics,
  portfolioViewActive,
  onTogglePortfolioView,
}: SidebarPortfolioStripProps) {
  const netPnl = portfolioAnalytics?.kpis.totalNetPnlDollars ?? 0;
  const twrPct = portfolioAnalytics?.kpis.twrPct ?? 0;
  const hasHistory =
    Boolean(portfolioAnalytics) &&
    (activePortfolioCount > 0 ||
      (portfolioAnalytics?.closedRows.length ?? 0) > 0);
  const singleCurrency = [...portfolioCurrencies][0] ?? "USD";

  return (
    <button
      type="button"
      data-testid="portfolio-summary-card"
      aria-pressed={portfolioViewActive}
      aria-label="Open Portfolio workspace"
      onClick={onTogglePortfolioView}
      className={`w-full px-3 py-2 flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 text-left transition-colors ${
        portfolioViewActive
          ? "bg-amber-500/15 dark:bg-amber-500/15 ring-1 ring-inset ring-amber-500/60"
          : "bg-amber-500/[0.04] dark:bg-amber-500/[0.06] hover:bg-amber-500/[0.09] dark:hover:bg-amber-500/[0.11]"
      }`}
    >
      <div className="flex items-center gap-2 min-w-0">
        <span
          className="w-6 h-6 rounded-md bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0"
          aria-hidden="true"
        >
          <Briefcase className="w-3.5 h-3.5" />
        </span>
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
            Portfolio
          </span>
          {isMultiCurrencyPortfolio && (
            <span className="px-1 rounded bg-slate-200 dark:bg-slate-800 text-[9px] font-mono text-slate-600 dark:text-slate-300 shrink-0">
              NOMINAL
            </span>
          )}
          <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
            · {activePortfolioCount} active
          </span>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0 font-mono tabular-nums">
        {hasHistory && (
          <span
            title={`TWR ${formatSignedPercent(twrPct)}`}
            className={`text-[11px] font-semibold ${
              netPnl >= 0
                ? "text-emerald-600 dark:text-emerald-400"
                : "text-rose-600 dark:text-rose-400"
            }`}
          >
            {isMultiCurrencyPortfolio
              ? `${formatSignedChange(netPnl, 2)} nom`
              : formatMoneyInCurrency(netPnl, singleCurrency, {
                  signed: true,
                  decimals: 0,
                })}
          </span>
        )}
        <span className="inline-flex items-center gap-0.5 text-[11px] font-sans font-medium text-amber-700 dark:text-amber-300">
          Workspace
          <ArrowRight className="w-3 h-3" />
        </span>
      </div>
    </button>
  );
}
