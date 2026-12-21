import { Fragment, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Briefcase,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  KeyRound,
  Plus,
  RefreshCw,
  Settings2,
  Trash2,
} from "lucide-react";
import type { PortfolioConflictState, PortfolioMutationResult } from "../hooks/usePortfolioSync";
import { useIsMobile } from "../hooks/useIsMobile";
import type { CatalogInstrument, InstrumentSummary, ThemeMode } from "../types/market";
import type {
  PortfolioAnalyticsResult,
  PortfolioDocument,
  PortfolioSyncStatus,
} from "../types/portfolio";
import {
  formatAllocationChip,
  formatMoneyInCurrency,
  formatPrice,
  formatSignedChange,
  formatSignedPercent,
} from "../utils/format";
import {
  downloadPortfolioBackupJson,
  downloadPortfolioTabCsv,
  type PortfolioTabKey,
} from "../utils/portfolioCsv";
import { PortfolioPerformanceChart } from "./PortfolioPerformanceChart";

interface PortfolioWorkspaceViewProps {
  theme: ThemeMode;
  instruments: readonly InstrumentSummary[];
  catalog?: readonly CatalogInstrument[];
  document: PortfolioDocument;
  analytics: PortfolioAnalyticsResult;
  version: string;
  syncStatus: PortfolioSyncStatus;
  syncError: string | null;
  conflictState: PortfolioConflictState | null;
  pairNotice: string | null;
  candlesLoading: boolean;
  escapeDisabled?: boolean;
  onBackToChart: () => void;
  onInspectSymbol: (symbol: string) => void;
  onOpenMembershipDialog: (symbol: string) => void;
  onOpenPairModal: () => void;
  onDeleteInterval: (intervalId: string) => Promise<PortfolioMutationResult>;
  onRetrySync: () => Promise<PortfolioMutationResult>;
  onResolveConflictReload: () => Promise<PortfolioMutationResult>;
  onResolveConflictOverwrite: () => Promise<PortfolioMutationResult>;
  onDismissPairNotice: () => void;
}

const DEFAULT_LOTS_WINDOW = 100;

function formatCohortStatusBadge(status: string): {
  label: string;
  className: string;
} {
  switch (status) {
    case "open_pre_tp1":
      return {
        label: "OPEN • PRE-TP1",
        className:
          "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
      };
    case "open_post_tp1":
      return {
        label: "OPEN • POST-TP1",
        className:
          "bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border-cyan-500/30",
      };
    case "closed_full_tp":
      return {
        label: "CLOSED • FULL TP",
        className:
          "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
      };
    case "closed_breakeven":
      return {
        label: "CLOSED • BE STOP",
        className:
          "bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700",
      };
    case "closed_time_stop":
      return {
        label: "CLOSED • TIME STOP",
        className:
          "bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30",
      };
    case "closed_sl":
      return {
        label: "CLOSED • INITIAL SL",
        className:
          "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30",
      };
    case "closed_portfolio_exit":
    default:
      return {
        label: "CLOSED • PORTFOLIO EXIT",
        className:
          "bg-orange-500/15 text-orange-800 dark:text-orange-300 border-orange-500/30",
      };
  }
}

export function PortfolioWorkspaceView({
  theme,
  instruments,
  catalog = [],
  document: portfolioDoc,
  analytics,
  version,
  syncStatus,
  syncError,
  conflictState,
  pairNotice,
  candlesLoading,
  escapeDisabled = false,
  onBackToChart,
  onInspectSymbol,
  onOpenMembershipDialog,
  onOpenPairModal,
  onDeleteInterval,
  onRetrySync,
  onResolveConflictReload,
  onResolveConflictOverwrite,
  onDismissPairNotice,
}: PortfolioWorkspaceViewProps) {
  const [activeTab, setActiveTab] = useState<PortfolioTabKey>("active");
  const isMobile = useIsMobile();
  const [expandedIntervalIds, setExpandedIntervalIds] = useState<Set<string>>(
    () => new Set()
  );
  const [expandedLotKeys, setExpandedLotKeys] = useState<Set<string>>(
    () => new Set()
  );
  const [lotsSymbolFilter, setLotsSymbolFilter] = useState<string>("ALL");
  const [showAllLots, setShowAllLots] = useState(false);
  const [confirmDeleteClosedId, setConfirmDeleteClosedId] = useState<string | null>(
    null
  );

  const instrumentBySymbol = useMemo(() => {
    const map = new Map<string, { currency?: string; decimals: number }>();
    for (const item of catalog) {
      map.set(item.symbol, {
        currency: item.currency,
        decimals: item.decimals,
      });
    }
    for (const inst of instruments) {
      map.set(inst.symbol, inst);
    }
    return map;
  }, [catalog, instruments]);

  const lotSymbols = useMemo(() => {
    const set = new Set<string>();
    for (const lot of analytics.executionLots) {
      set.add(lot.symbol);
    }
    return [...set].sort();
  }, [analytics.executionLots]);

  const filteredLots = useMemo(() => {
    const base =
      lotsSymbolFilter === "ALL"
        ? analytics.executionLots
        : analytics.executionLots.filter((l) => l.symbol === lotsSymbolFilter);
    return showAllLots ? base : base.slice(0, DEFAULT_LOTS_WINDOW);
  }, [analytics.executionLots, lotsSymbolFilter, showAllLots]);

  const totalFilteredLotsCount =
    lotsSymbolFilter === "ALL"
      ? analytics.executionLots.length
      : analytics.executionLots.filter((l) => l.symbol === lotsSymbolFilter).length;

  const toggleIntervalExpand = (intervalId: string) => {
    setExpandedIntervalIds((prev) => {
      const next = new Set(prev);
      if (next.has(intervalId)) next.delete(intervalId);
      else next.add(intervalId);
      return next;
    });
  };

  const toggleLotExpand = (rowKey: string) => {
    setExpandedLotKeys((prev) => {
      const next = new Set(prev);
      if (next.has(rowKey)) next.delete(rowKey);
      else next.add(rowKey);
      return next;
    });
  };

  const { kpis } = analytics;
  const syncPillText =
    syncStatus === "synced"
      ? `Synced v${version}`
      : syncStatus === "local_only"
        ? "Local (Unsaved)"
        : syncStatus === "syncing"
          ? "Syncing..."
          : syncStatus === "loading"
            ? "Loading..."
            : syncStatus === "conflict"
              ? "Conflict"
              : syncStatus === "error"
                ? "Sync Error"
                : "Idle";

  const distinctCurrencies = useMemo(() => {
    const set = new Set<string>();
    for (const iv of portfolioDoc.intervals) {
      set.add(instrumentBySymbol.get(iv.symbol)?.currency ?? "USD");
    }
    return set;
  }, [portfolioDoc.intervals, instrumentBySymbol]);

  const isMultiCurrency = distinctCurrencies.size > 1;
  const summaryCurrency =
    distinctCurrencies.size === 1 ? [...distinctCurrencies][0] : "USD";
  const formatSummaryMoney = (
    val: number,
    options?: { signed?: boolean; decimals?: number }
  ) => {
    const signed = options?.signed ?? false;
    const decimals = options?.decimals ?? 2;
    if (isMultiCurrency) {
      return `${signed ? formatSignedChange(val, decimals) : formatPrice(val, decimals)} nom`;
    }
    return formatMoneyInCurrency(val, summaryCurrency, { signed, decimals });
  };

  const hasAnyIntervals = portfolioDoc.intervals.length > 0;

  return (
    <section
      aria-label="Portfolio Performance Workspace"
      data-testid="portfolio-workspace-view"
      className="lg:col-span-9 min-w-0 space-y-4"
    >
      {/* Top Toolbar */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131b2b] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-600 dark:text-amber-400">
            <Briefcase className="w-4 h-4" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Portfolio Performance
              </h1>
              <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-[10px] font-medium text-slate-600 dark:text-slate-300">
                Norm200 ±1σ • Strategy-Synced
              </span>
              {isMultiCurrency && (
                <span
                  data-testid="portfolio-fx-badge"
                  title="Cross-currency holdings aggregate nominal units without live FX conversion; use TWR % and ROI % for cross-currency comparisons."
                  className="px-2 py-0.5 rounded-full bg-cyan-500/10 border border-cyan-500/40 font-mono text-[10px] font-semibold text-cyan-700 dark:text-cyan-300"
                >
                  NOMINAL • FX-HEDGED
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {kpis.activeAssetCount} active • {analytics.closedRows.length} closed window(s)
              {analytics.latestDateIso ? ` • Through ${analytics.latestDateIso}` : ""}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenPairModal}
            className={`min-h-[36px] px-3 rounded-md border text-xs font-medium flex items-center gap-1.5 transition-colors ${
              syncStatus === "conflict" || syncStatus === "error"
                ? "border-rose-500/50 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                : "border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            }`}
          >
            <KeyRound className="w-3.5 h-3.5 text-amber-500" />
            <span>{syncPillText}</span>
          </button>

          <button
            type="button"
            onClick={() => downloadPortfolioBackupJson(portfolioDoc)}
            className="min-h-[36px] px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Backup JSON</span>
          </button>

          <button
            type="button"
            onClick={onBackToChart}
            className="min-h-[36px] px-3 rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 text-xs font-medium flex items-center gap-1.5"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Asset Chart</span>
          </button>
        </div>
      </div>

      {/* Actionable Banners */}
      {pairNotice && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-emerald-800 dark:text-emerald-200">
          <span>{pairNotice}</span>
          <button
            type="button"
            onClick={onDismissPairNotice}
            className="text-[11px] font-medium underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {conflictState && (
        <div
          role="alert"
          data-testid="portfolio-conflict-banner"
          className="rounded-lg border border-amber-500/60 bg-amber-500/15 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950 dark:text-amber-200"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <div>
              <strong>Sync Version Conflict:</strong> Another browser updated your
              workspace. Choose whether to pull the latest cloud copy or overwrite with
              your pending changes.
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => void onResolveConflictReload()}
              className="flex-1 sm:flex-initial min-h-[44px] sm:min-h-[34px] px-3 rounded border border-amber-600/40 bg-white dark:bg-[#0b0f17] font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Reload Latest Server
            </button>
            <button
              type="button"
              onClick={() => void onResolveConflictOverwrite()}
              className="flex-1 sm:flex-initial min-h-[44px] sm:min-h-[34px] px-3 rounded bg-amber-600 hover:bg-amber-500 text-white font-semibold"
            >
              Overwrite With Mine
            </button>
          </div>
        </div>
      )}

      {syncStatus === "error" && syncError && (
        <div
          role="alert"
          className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-700 dark:text-rose-300"
        >
          <span>{syncError}</span>
          <button
            type="button"
            onClick={() => void onRetrySync()}
            className="min-h-[44px] sm:min-h-[32px] px-3 sm:px-2.5 rounded border border-rose-500/40 hover:bg-rose-500/15 flex items-center gap-1 font-medium"
          >
            <RefreshCw className="w-3 h-3" />
            Retry Sync
          </button>
        </div>
      )}

      {analytics.failedSymbols.length > 0 && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-700 dark:text-rose-300">
          Failed to load 1D history for:{" "}
          {analytics.failedSymbols
            .map((f) => `${f.symbol} (${f.error})`)
            .join(", ")}
          .
        </div>
      )}

      {(analytics.isUsingFallbackCloseCount > 0 ||
        analytics.hasWeekendCarryoverOnLastBar) && (
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0b0f17] px-3.5 py-2 text-[11px] text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-3">
          {analytics.isUsingFallbackCloseCount > 0 && (
            <span>
              • {analytics.isUsingFallbackCloseCount} active open position(s)
              currently mark to latest closed 1D close (live quote unavailable).
            </span>
          )}
          {analytics.hasWeekendCarryoverOnLastBar && (
            <span>
              • TradFi equities/metals carry prior session close across weekend crypto
              trading bars.
            </span>
          )}
        </div>
      )}

      {!hasAnyIntervals ? (
        <div
          data-testid="portfolio-empty-state"
          className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#131b2b] p-6 sm:p-8 text-center space-y-4"
        >
          <div className="w-11 h-11 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
            <Briefcase className="w-5 h-5" />
          </div>
          <div className="max-w-lg mx-auto space-y-1.5">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Build Your Strategy-Synced Portfolio
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Track your live multi-asset performance across Core Markets. Signals run on
              closed 1D bars from each membership start date, and open cohorts mark
              live to real-time quotes. Your workspace key auto-provisions when you add
              your first asset.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {instruments.slice(0, 5).map((inst) => (
              <button
                key={inst.symbol}
                type="button"
                onClick={() => onOpenMembershipDialog(inst.symbol)}
                className="min-h-[38px] px-3 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-xs font-semibold text-amber-800 dark:text-amber-300 flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                {inst.symbol}
              </button>
            ))}
          </div>
          <div className="pt-1">
            <button
              type="button"
              onClick={onOpenPairModal}
              className="text-xs font-medium text-cyan-700 dark:text-cyan-400 hover:underline"
            >
              Already have a workspace key or JSON backup? Restore / Connect Device
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* 5 Quant KPI Cards */}
          <div className="grid grid-cols-2 xl:grid-cols-5 gap-2.5 sm:gap-3">
            <div className="min-w-0 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131b2b] p-3 sm:p-3.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Active Invested
              </div>
              <div className="mt-1 text-base sm:text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 truncate">
                {formatSummaryMoney(kpis.activeInvestedDollars)}
              </div>
              <div className="mt-1 text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                Committed{" "}
                {formatSummaryMoney(kpis.committedCapitalDollars, {
                  decimals: 0,
                })}{" "}
                • {kpis.openCohortsCount} open lots
              </div>
            </div>

            <div className="min-w-0 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131b2b] p-3 sm:p-3.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Portfolio Value
              </div>
              <div className="mt-1 text-base sm:text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 truncate">
                {formatSummaryMoney(kpis.portfolioValueDollars)}
              </div>
              <div className="mt-1 text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                Idle Reserve {formatSummaryMoney(kpis.idleCashDollars, { decimals: 0 })}
              </div>
            </div>

            <div className="min-w-0 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131b2b] p-3 sm:p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 truncate">
                  Unrealized P&L
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-semibold shrink-0 ${
                    analytics.isUsingFallbackCloseCount > 0 || kpis.openCohortsCount === 0
                      ? "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400"
                      : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                  }`}
                >
                  {kpis.openCohortsCount === 0
                    ? "FLAT"
                    : analytics.isUsingFallbackCloseCount > 0
                      ? "1D CLOSE"
                      : "LIVE"}
                </span>
              </div>
              <div
                className={`mt-1 text-base sm:text-lg font-bold font-mono tabular-nums truncate ${
                  kpis.unrealizedPnlDollars >= 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-rose-600 dark:text-rose-400"
                }`}
              >
                {formatSummaryMoney(kpis.unrealizedPnlDollars, { signed: true })}
              </div>
              <div className="mt-1 text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                {formatSignedPercent(kpis.unrealizedPnlPct)} on open cost
              </div>
            </div>

            <div className="min-w-0 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131b2b] p-3 sm:p-3.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Realized P&L
              </div>
              <div
                className={`mt-1 text-base sm:text-lg font-bold font-mono tabular-nums truncate ${
                  kpis.realizedPnlDollars >= 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-rose-600 dark:text-rose-400"
                }`}
              >
                {formatSummaryMoney(kpis.realizedPnlDollars, { signed: true })}
              </div>
              <div className="mt-1 text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                {kpis.closedCohortsCount} closed • Win {kpis.winRatePct.toFixed(0)}%
              </div>
            </div>

            <div className="min-w-0 col-span-2 xl:col-span-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131b2b] p-3 sm:p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Total Net P&L
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold shrink-0 ${
                    kpis.twrPct >= 0
                      ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                      : "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                  }`}
                >
                  TWR {formatSignedPercent(kpis.twrPct)}
                </span>
              </div>
              <div
                className={`mt-1 text-base sm:text-lg font-bold font-mono tabular-nums truncate ${
                  kpis.totalNetPnlDollars >= 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-rose-600 dark:text-rose-400"
                }`}
              >
                {formatSummaryMoney(kpis.totalNetPnlDollars, { signed: true })}
              </div>
              <div className="mt-1 text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                Max DD {kpis.maxDrawdownPct.toFixed(1)}% • Fees{" "}
                {formatSummaryMoney(kpis.totalFeesDollars)}
              </div>
            </div>
          </div>

          {/* 2-Pane Portfolio Performance Chart */}
          <PortfolioPerformanceChart
            dailySeries={analytics.dailySeries}
            markers={analytics.markers}
            theme={theme}
            loading={candlesLoading}
            escapeDisabled={escapeDisabled}
          />

          {/* 3-Tab Analytics Section */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131b2b] overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => setActiveTab("active")}
                  className={`min-h-[34px] px-3 rounded-md text-xs font-medium transition-colors ${
                    activeTab === "active"
                      ? "bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/40"
                      : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                  }`}
                >
                  Active Membership ({analytics.activeRows.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("closed")}
                  className={`min-h-[34px] px-3 rounded-md text-xs font-medium transition-colors ${
                    activeTab === "closed"
                      ? "bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/40"
                      : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                  }`}
                >
                  Closed History ({analytics.closedRows.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("lots")}
                  className={`min-h-[34px] px-3 rounded-md text-xs font-medium transition-colors ${
                    activeTab === "lots"
                      ? "bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/40"
                      : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                  }`}
                >
                  Execution Lots ({analytics.executionLots.length})
                </button>
              </div>

              <div className="flex items-center gap-2">
                {activeTab === "lots" && lotSymbols.length > 1 && (
                  <select
                    aria-label="Filter execution lots by symbol"
                    value={lotsSymbolFilter}
                    onChange={(e) => {
                      setLotsSymbolFilter(e.target.value);
                      setShowAllLots(false);
                    }}
                    className="h-8 px-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b0f17] text-xs text-slate-700 dark:text-slate-200"
                  >
                    <option value="ALL">All Assets</option>
                    {lotSymbols.map((sym) => (
                      <option key={sym} value={sym}>
                        {sym}
                      </option>
                    ))}
                  </select>
                )}

                <button
                  type="button"
                  onClick={() => downloadPortfolioTabCsv(activeTab, analytics)}
                  className="min-h-[34px] px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export CSV
                </button>
              </div>
            </div>

            {/* Tab 1: Active Membership */}
            {activeTab === "active" && (
              <div>
                {analytics.activeRows.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    No active portfolio holdings. Click <strong>+</strong> beside any
                    market in Core Markets or open Closed History to inspect settled windows.
                  </div>
                ) : (
                  <>
                    {/* Desktop Table (>= md) */}
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 bg-slate-50/60 dark:bg-[#0b0f17]/50">
                            <th className="py-2.5 px-3 text-left">Asset</th>
                            <th className="py-2.5 px-3 text-left">Added / Alloc</th>
                            <th className="py-2.5 px-3 text-left">Regime</th>
                            <th className="py-2.5 px-3 text-right">Invested</th>
                            <th className="py-2.5 px-3 text-right">Unrealized</th>
                            <th className="py-2.5 px-3 text-right">Realized</th>
                            <th className="py-2.5 px-3 text-right">Net P&L</th>
                            <th className="py-2.5 px-3 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                          {analytics.activeRows.map((row) => {
                            const expanded = expandedIntervalIds.has(
                              row.interval.intervalId
                            );
                            const meta = instrumentBySymbol.get(row.interval.symbol);
                            const decimals = meta?.decimals ?? 2;
                            const rowCurrency = meta?.currency ?? "USD";
                            return (
                              <Fragment key={row.interval.intervalId}>
                                <tr className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                                  <td className="py-2.5 px-3">
                                    <div className="flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          toggleIntervalExpand(row.interval.intervalId)
                                        }
                                        aria-label={`Toggle open cohorts for ${row.interval.symbol}`}
                                        className="p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                                      >
                                        {expanded ? (
                                          <ChevronDown className="w-3.5 h-3.5" />
                                        ) : (
                                          <ChevronRight className="w-3.5 h-3.5" />
                                        )}
                                      </button>
                                      <div>
                                        <div className="flex items-center gap-1.5">
                                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                                            {row.interval.symbol}
                                          </span>
                                          <span className="px-1 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-[9px] font-mono text-slate-500 dark:text-slate-400">
                                            {rowCurrency}
                                          </span>
                                        </div>
                                        <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                                          {row.openCohorts.length} open • {row.closedCount} closed
                                        </div>
                                      </div>
                                    </div>
                                  </td>
                                  <td className="py-2.5 px-3 font-mono text-slate-600 dark:text-slate-300">
                                    <div>{row.interval.addedAt}</div>
                                    <div className="text-[10px] text-slate-500">
                                      {formatAllocationChip(
                                        row.interval.strategyParams.allocation,
                                        rowCurrency
                                      )}
                                      /sig
                                    </div>
                                  </td>
                                  <td className="py-2.5 px-3 font-mono text-[11px]">
                                    <span className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] text-slate-700 dark:text-slate-200">
                                      {row.simulation?.status.label ??
                                        (row.hasFailedLoad ? "ERROR" : "LOADING")}
                                    </span>
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                                    <div>
                                      {formatMoneyInCurrency(
                                        row.openCostBasisDollars,
                                        rowCurrency
                                      )}
                                    </div>
                                    <div className="text-[10px] text-slate-500">
                                      Live MV{" "}
                                      {formatMoneyInCurrency(
                                        row.marketValueDollars,
                                        rowCurrency
                                      )}
                                    </div>
                                  </td>
                                  <td
                                    className={`py-2.5 px-3 text-right font-mono tabular-nums font-medium ${
                                      row.unrealizedPnlDollars >= 0
                                        ? "text-emerald-600 dark:text-emerald-400"
                                        : "text-rose-600 dark:text-rose-400"
                                    }`}
                                  >
                                    {formatMoneyInCurrency(
                                      row.unrealizedPnlDollars,
                                      rowCurrency,
                                      { signed: true }
                                    )}
                                  </td>
                                  <td
                                    className={`py-2.5 px-3 text-right font-mono tabular-nums ${
                                      row.realizedPnlDollars >= 0
                                        ? "text-emerald-600 dark:text-emerald-400"
                                        : "text-rose-600 dark:text-rose-400"
                                    }`}
                                  >
                                    {formatMoneyInCurrency(
                                      row.realizedPnlDollars,
                                      rowCurrency,
                                      { signed: true }
                                    )}
                                  </td>
                                  <td
                                    className={`py-2.5 px-3 text-right font-mono tabular-nums font-semibold ${
                                      row.totalNetPnlDollars >= 0
                                        ? "text-emerald-600 dark:text-emerald-400"
                                        : "text-rose-600 dark:text-rose-400"
                                    }`}
                                  >
                                    {formatMoneyInCurrency(
                                      row.totalNetPnlDollars,
                                      rowCurrency,
                                      { signed: true }
                                    )}
                                  </td>
                                  <td className="py-2.5 px-3 text-right">
                                    <div className="inline-flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => onInspectSymbol(row.interval.symbol)}
                                        className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1"
                                      >
                                        <ExternalLink className="w-3 h-3" />
                                        Chart
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          onOpenMembershipDialog(row.interval.symbol)
                                        }
                                        className="px-2 py-1 rounded border border-amber-500/40 bg-amber-500/10 text-[11px] font-medium text-amber-800 dark:text-amber-300 hover:bg-amber-500/20 inline-flex items-center gap-1"
                                      >
                                        <Settings2 className="w-3 h-3" />
                                        Manage
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                                {expanded && (
                                  <tr className="bg-slate-50/70 dark:bg-[#0b0f17]/70">
                                    <td colSpan={8} className="px-6 py-3">
                                      {row.openCohorts.length === 0 ? (
                                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                          No open cohorts right now. Monitoring{" "}
                                          {row.interval.symbol} since {row.interval.addedAt}{" "}
                                          (Fees{" "}
                                          {formatMoneyInCurrency(
                                            row.totalFeesDollars,
                                            rowCurrency
                                          )}
                                          ).
                                        </div>
                                      ) : (
                                        <div className="space-y-1.5">
                                          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                            Open Strategy Cohorts (Live Mark-to-Market)
                                          </div>
                                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                            {row.openCohorts.map((oc) => (
                                              <div
                                                key={oc.cohort.id}
                                                className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] p-2.5 flex items-center justify-between gap-2 text-[11px]"
                                              >
                                                <div>
                                                  <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                                                    {oc.cohort.id} • Entry{" "}
                                                    {oc.cohort.entryIsoDate} @{" "}
                                                    {formatPrice(
                                                      oc.cohort.entryPrice,
                                                      decimals
                                                    )}
                                                  </div>
                                                  <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                                                    Rem {oc.cohort.remainingPct}% • SL Phase{" "}
                                                    {oc.cohort.stopPhase.toUpperCase()} (
                                                    {formatPrice(
                                                      oc.cohort.activeStopPrice,
                                                      decimals
                                                    )}
                                                    )
                                                  </div>
                                                </div>
                                                <div className="text-right font-mono tabular-nums">
                                                  <div
                                                    className={
                                                      oc.liveUnrealizedPnlDollars >= 0
                                                        ? "text-emerald-600 dark:text-emerald-400 font-semibold"
                                                        : "text-rose-600 dark:text-rose-400 font-semibold"
                                                    }
                                                  >
                                                    {formatMoneyInCurrency(
                                                      oc.liveUnrealizedPnlDollars,
                                                      rowCurrency,
                                                      { signed: true }
                                                    )}
                                                  </div>
                                                  <div className="text-[10px] text-slate-500">
                                                    Cost{" "}
                                                    {formatMoneyInCurrency(
                                                      oc.openCostBasisDollars,
                                                      rowCurrency,
                                                      { decimals: 0 }
                                                    )}
                                                  </div>
                                                </div>
                                              </div>
                                            ))}
                                          </div>
                                        </div>
                                      )}
                                    </td>
                                  </tr>
                                )}
                              </Fragment>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {/* Mobile Cards (< md) */}
                    <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800">
                      {analytics.activeRows.map((row) => {
                        const rowMeta = instrumentBySymbol.get(row.interval.symbol);
                        const rowCurrency = rowMeta?.currency ?? "USD";
                        const decimals = rowMeta?.decimals ?? 2;
                        const expanded = expandedIntervalIds.has(
                          row.interval.intervalId
                        );
                        return (
                          <div
                            key={row.interval.intervalId}
                            className="p-3.5 space-y-2.5"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                                  {row.interval.symbol} ({rowCurrency})
                                </div>
                                <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                  Since {row.interval.addedAt} •{" "}
                                  {formatAllocationChip(
                                    row.interval.strategyParams.allocation,
                                    rowCurrency
                                  )}
                                  /sig
                                </div>
                              </div>
                              <div className="text-right font-mono tabular-nums shrink-0">
                                <div
                                  className={`text-sm font-bold ${
                                    row.totalNetPnlDollars >= 0
                                      ? "text-emerald-600 dark:text-emerald-400"
                                      : "text-rose-600 dark:text-rose-400"
                                  }`}
                                >
                                  {formatMoneyInCurrency(
                                    row.totalNetPnlDollars,
                                    rowCurrency,
                                    { signed: true }
                                  )}
                                </div>
                                <div className="text-[10px] text-slate-500">
                                  Open {row.openCohorts.length} • Inv{" "}
                                  {formatMoneyInCurrency(
                                    row.openCostBasisDollars,
                                    rowCurrency,
                                    { decimals: 0 }
                                  )}
                                </div>
                              </div>
                            </div>
                            <button
                              type="button"
                              data-testid={`mobile-active-expand-${row.interval.symbol}`}
                              aria-expanded={expanded}
                              onClick={() =>
                                toggleIntervalExpand(row.interval.intervalId)
                              }
                              className="w-full min-h-[44px] px-3 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center justify-between gap-2"
                            >
                              <span>
                                {row.openCohorts.length === 0
                                  ? "Open Cohorts (0)"
                                  : `Open Cohorts (${row.openCohorts.length})`}
                              </span>
                              {expanded ? (
                                <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                              ) : (
                                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                              )}
                            </button>
                            {expanded && (
                              <div
                                data-testid={`mobile-active-cohorts-${row.interval.symbol}`}
                                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#0b0f17]/70 p-2.5 space-y-2"
                              >
                                {row.openCohorts.length === 0 ? (
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                    No open cohorts right now. Monitoring{" "}
                                    {row.interval.symbol} since {row.interval.addedAt}{" "}
                                    (Fees{" "}
                                    {formatMoneyInCurrency(
                                      row.totalFeesDollars,
                                      rowCurrency
                                    )}
                                    ).
                                  </div>
                                ) : (
                                  row.openCohorts.map((oc) => (
                                    <div
                                      key={oc.cohort.id}
                                      className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] p-2.5 flex items-center justify-between gap-2 text-[11px]"
                                    >
                                      <div className="min-w-0">
                                        <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 truncate">
                                          {oc.cohort.id} • {oc.cohort.entryIsoDate}
                                        </div>
                                        <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                                          @ {formatPrice(oc.cohort.entryPrice, decimals)} • Rem{" "}
                                          {oc.cohort.remainingPct}% • SL{" "}
                                          {oc.cohort.stopPhase.toUpperCase()} (
                                          {formatPrice(oc.cohort.activeStopPrice, decimals)})
                                        </div>
                                      </div>
                                      <div className="text-right font-mono tabular-nums shrink-0">
                                        <div
                                          className={
                                            oc.liveUnrealizedPnlDollars >= 0
                                              ? "text-emerald-600 dark:text-emerald-400 font-semibold"
                                              : "text-rose-600 dark:text-rose-400 font-semibold"
                                          }
                                        >
                                          {formatMoneyInCurrency(
                                            oc.liveUnrealizedPnlDollars,
                                            rowCurrency,
                                            { signed: true }
                                          )}
                                        </div>
                                        <div className="text-[10px] text-slate-500">
                                          Cost{" "}
                                          {formatMoneyInCurrency(
                                            oc.openCostBasisDollars,
                                            rowCurrency,
                                            { decimals: 0 }
                                          )}
                                        </div>
                                      </div>
                                    </div>
                                  ))
                                )}
                              </div>
                            )}
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => onInspectSymbol(row.interval.symbol)}
                                className="flex-1 min-h-[44px] rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                                Inspect Chart
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenMembershipDialog(row.interval.symbol)
                                }
                                className="flex-1 min-h-[44px] rounded-md border border-amber-500/40 bg-amber-500/15 text-xs font-semibold text-amber-800 dark:text-amber-300 flex items-center justify-center gap-1.5"
                              >
                                <Settings2 className="w-3.5 h-3.5" />
                                Manage
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Tab 2: Closed History */}
            {activeTab === "closed" && (
              <div>
                {analytics.closedRows.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    No closed membership intervals yet. Removing an active asset closes
                    its membership window cleanly here while preserving permanent Realized P&L.
                  </div>
                ) : (
                  <>
                    {!isMobile ? (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 bg-slate-50/60 dark:bg-[#0b0f17]/50">
                            <th className="py-2.5 px-3 text-left">Asset</th>
                            <th className="py-2.5 px-3 text-left">Membership Window</th>
                            <th className="py-2.5 px-3 text-left">Exit Settlement</th>
                            <th className="py-2.5 px-3 text-right">Trades / Win</th>
                            <th className="py-2.5 px-3 text-right">Realized P&L</th>
                            <th className="py-2.5 px-3 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                          {analytics.closedRows.map((row) => {
                            const iv = row.interval;
                            const rowCurrency =
                              instrumentBySymbol.get(iv.symbol)?.currency ?? "USD";
                            const confirmingDelete = confirmDeleteClosedId === iv.intervalId;
                            return (
                              <tr
                                key={iv.intervalId}
                                className="hover:bg-slate-50 dark:hover:bg-slate-800/40"
                              >
                                <td className="py-2.5 px-3">
                                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                                    {iv.symbol} ({rowCurrency})
                                  </div>
                                  <div className="text-[10px] font-mono text-slate-500">
                                    {formatAllocationChip(
                                      iv.strategyParams.allocation,
                                      rowCurrency
                                    )}
                                    /sig
                                  </div>
                                </td>
                                <td className="py-2.5 px-3 font-mono text-slate-600 dark:text-slate-300">
                                  <div>
                                    {iv.addedAt} → {iv.removedAt}
                                  </div>
                                  <div className="text-[10px] text-slate-500">
                                    {row.durationDays} calendar day(s)
                                  </div>
                                </td>
                                <td className="py-2.5 px-3 font-mono text-[11px]">
                                  {row.liquidationType === "live_override" ? (
                                    <span className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                                      Live Frozen ({iv.exitPriceOverride})
                                    </span>
                                  ) : row.liquidationType === "bar_close" ? (
                                    <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                                      1D Bar Close
                                    </span>
                                  ) : (
                                    <span className="text-slate-500">Naturally Flat</span>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-200">
                                  {row.totalTrades} • {row.winRatePct.toFixed(0)}%
                                </td>
                                <td
                                  className={`py-2.5 px-3 text-right font-mono tabular-nums font-semibold ${
                                    row.realizedPnlDollars >= 0
                                      ? "text-emerald-600 dark:text-emerald-400"
                                      : "text-rose-600 dark:text-rose-400"
                                  }`}
                                >
                                  {formatMoneyInCurrency(
                                    row.realizedPnlDollars,
                                    rowCurrency,
                                    { signed: true }
                                  )}
                                </td>
                                <td className="py-2.5 px-3 text-right">
                                  {confirmingDelete ? (
                                    <div className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          void onDeleteInterval(iv.intervalId);
                                          setConfirmDeleteClosedId(null);
                                        }}
                                        className="px-2 py-1 rounded bg-rose-600 text-white text-[11px] font-semibold"
                                      >
                                        Confirm Delete
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteClosedId(null)}
                                        className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 text-[11px]"
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setConfirmDeleteClosedId(iv.intervalId)
                                      }
                                      aria-label={`Delete closed history for ${iv.symbol}`}
                                      className="px-2 py-1 rounded border border-rose-500/30 text-[11px] text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 inline-flex items-center gap-1"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                      Delete
                                    </button>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    ) : (
                    /* Mobile Closed History Cards (< md) */
                    <div
                      data-testid="mobile-closed-cards"
                      className="divide-y divide-slate-200 dark:divide-slate-800"
                    >
                      {analytics.closedRows.map((row) => {
                        const iv = row.interval;
                        const rowCurrency =
                          instrumentBySymbol.get(iv.symbol)?.currency ?? "USD";
                        const confirmingDelete = confirmDeleteClosedId === iv.intervalId;
                        return (
                          <div key={iv.intervalId} className="p-3.5 space-y-2.5 text-xs">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                                  {iv.symbol} ({rowCurrency})
                                </div>
                                <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                  {iv.addedAt} → {iv.removedAt}
                                </div>
                              </div>
                              <div className="text-right font-mono tabular-nums shrink-0">
                                <div
                                  className={`text-sm font-bold ${
                                    row.realizedPnlDollars >= 0
                                      ? "text-emerald-600 dark:text-emerald-400"
                                      : "text-rose-600 dark:text-rose-400"
                                  }`}
                                >
                                  {formatMoneyInCurrency(
                                    row.realizedPnlDollars,
                                    rowCurrency,
                                    { signed: true }
                                  )}
                                </div>
                                <div className="text-[10px] text-slate-500">
                                  {row.totalTrades} trades • {row.winRatePct.toFixed(0)}% win
                                </div>
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                              <span>
                                {formatAllocationChip(iv.strategyParams.allocation, rowCurrency)}
                                /sig • {row.durationDays}d
                              </span>
                              <span>
                                {row.liquidationType === "live_override"
                                  ? `Live Frozen (${iv.exitPriceOverride})`
                                  : row.liquidationType === "bar_close"
                                    ? "1D Bar Close"
                                    : "Naturally Flat"}
                              </span>
                            </div>
                            {confirmingDelete ? (
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    void onDeleteInterval(iv.intervalId);
                                    setConfirmDeleteClosedId(null);
                                  }}
                                  className="flex-1 min-h-[44px] rounded-md bg-rose-600 text-white text-xs font-semibold"
                                >
                                  Confirm Delete
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteClosedId(null)}
                                  className="flex-1 min-h-[44px] rounded-md border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteClosedId(iv.intervalId)}
                                aria-label={`Delete closed history for ${iv.symbol}`}
                                className="w-full min-h-[44px] rounded-md border border-rose-500/30 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 flex items-center justify-center gap-1.5"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                Delete Closed History
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* Tab 3: Execution Lots */}
            {activeTab === "lots" && (
              <div>
                {filteredLots.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    No executed cohorts fall inside your saved portfolio intervals yet.
                  </div>
                ) : (
                  <>
                    {!isMobile ? (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 bg-slate-50/60 dark:bg-[#0b0f17]/50">
                            <th className="py-2.5 px-3 text-left">Cohort</th>
                            <th className="py-2.5 px-3 text-left">Status</th>
                            <th className="py-2.5 px-3 text-left">Entry</th>
                            <th className="py-2.5 px-3 text-left">Exit</th>
                            <th className="py-2.5 px-3 text-right">Alloc</th>
                            <th className="py-2.5 px-3 text-right">Net P&L</th>
                            <th className="py-2.5 px-3 text-right">ROI</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                          {filteredLots.map((lot) => {
                            const expanded = expandedLotKeys.has(lot.rowKey);
                            const badge = formatCohortStatusBadge(lot.cohortStatus);
                            const meta = instrumentBySymbol.get(lot.symbol);
                            const decimals = meta?.decimals ?? 2;
                            const lotCurrency = meta?.currency ?? "USD";
                            return (
                              <Fragment key={lot.rowKey}>
                                <tr
                                  onClick={() => toggleLotExpand(lot.rowKey)}
                                  className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40"
                                >
                                  <td className="py-2.5 px-3 font-mono">
                                    <div className="flex items-center gap-1.5">
                                      {expanded ? (
                                        <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                                      ) : (
                                        <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                                      )}
                                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                                        {lot.symbol} {lot.cohortId}
                                      </span>
                                    </div>
                                  </td>
                                  <td className="py-2.5 px-3">
                                    <span
                                      className={`px-1.5 py-0.5 rounded border text-[10px] font-mono font-semibold ${badge.className}`}
                                    >
                                      {badge.label}
                                    </span>
                                  </td>
                                  <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700 dark:text-slate-200">
                                    {lot.entryIsoDate} @{" "}
                                    {formatPrice(lot.entryPrice, decimals)}
                                  </td>
                                  <td className="py-2.5 px-3 font-mono text-slate-600 dark:text-slate-300">
                                    {lot.exitIsoDate ?? "Open"}
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-200">
                                    {formatAllocationChip(
                                      lot.allocationDollars,
                                      lotCurrency
                                    )}
                                  </td>
                                  <td
                                    className={`py-2.5 px-3 text-right font-mono tabular-nums font-semibold ${
                                      lot.totalPnlDollars >= 0
                                        ? "text-emerald-600 dark:text-emerald-400"
                                        : "text-rose-600 dark:text-rose-400"
                                    }`}
                                  >
                                    {formatMoneyInCurrency(
                                      lot.totalPnlDollars,
                                      lotCurrency,
                                      { signed: true }
                                    )}
                                  </td>
                                  <td
                                    className={`py-2.5 px-3 text-right font-mono tabular-nums ${
                                      lot.roiPct >= 0
                                        ? "text-emerald-600 dark:text-emerald-400"
                                        : "text-rose-600 dark:text-rose-400"
                                    }`}
                                  >
                                    {formatSignedPercent(lot.roiPct)}
                                  </td>
                                </tr>
                                {expanded && (
                                  <tr className="bg-slate-50/70 dark:bg-[#0b0f17]/70">
                                    <td colSpan={7} className="px-6 py-3">
                                      <div className="space-y-1.5">
                                        {lot.legs.map((leg) => (
                                          <div
                                            key={leg.id}
                                            className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono border-b last:border-b-0 border-slate-200/70 dark:border-slate-800 pb-1 last:pb-0"
                                          >
                                            <div className="flex items-center gap-2">
                                              <span className="font-semibold text-slate-800 dark:text-slate-200">
                                                {leg.label}
                                              </span>
                                              <span className="text-slate-500">
                                                {leg.execIsoDate ?? leg.targetIsoDate}
                                              </span>
                                              <span className="text-slate-500 hidden sm:inline">
                                                {leg.triggerReason}
                                              </span>
                                            </div>
                                            <div className="flex items-center gap-3 tabular-nums">
                                              <span>
                                                {leg.price !== null
                                                  ? formatPrice(leg.price, decimals)
                                                  : "Scheduled"}
                                              </span>
                                              <span className="text-slate-500">
                                                Fee{" "}
                                                {formatMoneyInCurrency(
                                                  leg.feeDollars,
                                                  lotCurrency
                                                )}
                                              </span>
                                              {leg.netPnlDollars !== null && (
                                                <span
                                                  className={
                                                    leg.netPnlDollars >= 0
                                                      ? "text-emerald-600 dark:text-emerald-400 font-semibold"
                                                      : "text-rose-600 dark:text-rose-400 font-semibold"
                                                  }
                                                >
                                                  {formatMoneyInCurrency(
                                                    leg.netPnlDollars,
                                                    lotCurrency,
                                                    { signed: true }
                                                  )}
                                                </span>
                                              )}
                                            </div>
                                          </div>
                                        ))}
                                      </div>
                                    </td>
                                  </tr>
                                )}
                              </Fragment>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    ) : (
                    /* Mobile Execution Lots Cards (< md) */
                    <div
                      data-testid="mobile-lots-cards"
                      className="divide-y divide-slate-200 dark:divide-slate-800"
                    >
                      {filteredLots.map((lot) => {
                        const expanded = expandedLotKeys.has(lot.rowKey);
                        const badge = formatCohortStatusBadge(lot.cohortStatus);
                        const meta = instrumentBySymbol.get(lot.symbol);
                        const decimals = meta?.decimals ?? 2;
                        const lotCurrency = meta?.currency ?? "USD";
                        return (
                          <div key={lot.rowKey} className="p-3.5 space-y-2 text-xs">
                            <button
                              type="button"
                              data-testid={`mobile-lot-toggle-${lot.rowKey}`}
                              aria-expanded={expanded}
                              onClick={() => toggleLotExpand(lot.rowKey)}
                              className="w-full min-h-[44px] text-left flex items-start justify-between gap-2"
                            >
                              <div className="min-w-0 space-y-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                                    {lot.symbol} {lot.cohortId}
                                  </span>
                                  <span
                                    className={`px-1.5 py-0.5 rounded border text-[10px] font-mono font-semibold ${badge.className}`}
                                  >
                                    {badge.label}
                                  </span>
                                </div>
                                <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                  {lot.entryIsoDate} @ {formatPrice(lot.entryPrice, decimals)} →{" "}
                                  {lot.exitIsoDate ?? "Open"}
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <div className="text-right font-mono tabular-nums">
                                  <div
                                    className={`font-semibold ${
                                      lot.totalPnlDollars >= 0
                                        ? "text-emerald-600 dark:text-emerald-400"
                                        : "text-rose-600 dark:text-rose-400"
                                    }`}
                                  >
                                    {formatMoneyInCurrency(lot.totalPnlDollars, lotCurrency, {
                                      signed: true,
                                    })}
                                  </div>
                                  <div
                                    className={`text-[10px] ${
                                      lot.roiPct >= 0
                                        ? "text-emerald-600 dark:text-emerald-400"
                                        : "text-rose-600 dark:text-rose-400"
                                    }`}
                                  >
                                    {formatSignedPercent(lot.roiPct)}
                                  </div>
                                </div>
                                {expanded ? (
                                  <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                                ) : (
                                  <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                                )}
                              </div>
                            </button>

                            {expanded && (
                              <div
                                data-testid={`mobile-lot-legs-${lot.rowKey}`}
                                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#0b0f17]/70 p-2.5 space-y-1.5 text-[11px] font-mono"
                              >
                                <div className="text-slate-500 dark:text-slate-400 pb-1 border-b border-slate-200/70 dark:border-slate-800">
                                  Alloc {formatAllocationChip(lot.allocationDollars, lotCurrency)}
                                </div>
                                {lot.legs.map((leg) => (
                                  <div
                                    key={leg.id}
                                    className="flex flex-wrap items-center justify-between gap-1.5 border-b last:border-b-0 border-slate-200/70 dark:border-slate-800 pb-1 last:pb-0"
                                  >
                                    <div className="min-w-0">
                                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                                        {leg.label}
                                      </span>{" "}
                                      <span className="text-slate-500">
                                        {leg.execIsoDate ?? leg.targetIsoDate}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-2 tabular-nums shrink-0">
                                      <span>
                                        {leg.price !== null
                                          ? formatPrice(leg.price, decimals)
                                          : "Scheduled"}
                                      </span>
                                      <span className="text-slate-500">
                                        Fee {formatMoneyInCurrency(leg.feeDollars, lotCurrency)}
                                      </span>
                                      {leg.netPnlDollars !== null && (
                                        <span
                                          className={
                                            leg.netPnlDollars >= 0
                                              ? "text-emerald-600 dark:text-emerald-400 font-semibold"
                                              : "text-rose-600 dark:text-rose-400 font-semibold"
                                          }
                                        >
                                          {formatMoneyInCurrency(leg.netPnlDollars, lotCurrency, {
                                            signed: true,
                                          })}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                    )}

                    {!showAllLots && totalFilteredLotsCount > DEFAULT_LOTS_WINDOW && (
                      <div className="p-3 text-center border-t border-slate-200 dark:border-slate-800">
                        <button
                          type="button"
                          onClick={() => setShowAllLots(true)}
                          className="min-h-[44px] sm:min-h-0 px-3 text-xs font-medium text-cyan-700 dark:text-cyan-400 hover:underline"
                        >
                          Show All {totalFilteredLotsCount} Execution Lots
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
