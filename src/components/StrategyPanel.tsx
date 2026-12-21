import { Fragment, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDownUp,
  ArrowUpRight,
  Calendar,
  ChevronDown,
  ChevronRight,
  Download,
  Pencil,
  X,
} from "lucide-react";
import {
  NORM200_PARAM_LIMITS,
  type CohortStatus,
  type Norm200StrategyParams,
  type StrategySimulationResult,
  type TradeCohort,
} from "../strategies/types";
import type { AssetClass, Candle, Interval, ThemeMode } from "../types/market";
import {
  epochSecondsToIsoDate,
  formatAllocationChip,
  formatMoneyInCurrency,
  formatPrice,
  formatSignedChange,
  formatSignedPercent,
} from "../utils/format";
import { isValidIsoCalendarDate } from "../utils/portfolioEngine";
import { downloadStrategyCsv } from "../utils/strategyCsv";
import { BuyHoldProfitDetailModal } from "./BuyHoldProfitDetailModal";

type LedgerFilter =
  | "all"
  | "open"
  | "overlapping"
  | "full_tp"
  | "breakeven"
  | "time_stop"
  | "sl"
  | "flagged";

type SortColumn = "cohort" | "entry" | "pnl" | "roi";
type SortDirection = "asc" | "desc";

interface StrategyPanelProps {
  symbol: string;
  currency?: string;
  assetClass?: AssetClass;
  theme?: ThemeMode;
  candles1D?: readonly Candle[];
  escapeDisabled?: boolean;
  interval: Interval;
  decimals: number;
  params: Norm200StrategyParams;
  simulation: StrategySimulationResult | null;
  loading: boolean;
  error: string | null;
  ledgerOpen: boolean;
  activeCohortId: string | null;
  onToggleLedger: () => void;
  onUpdateAllocation: (nextAllocation: number) => void;
  onUpdateStartDate?: (nextStartDate: string | null) => void;
  onFocusCohort: (cohortId: string | null, panToChart?: boolean) => void;
  onSwitchToDaily: () => void;
  onClearStartDate: () => void;
  onOpenRulebook: () => void;
}

const DEFAULT_LEDGER_WINDOW = 100;

function statusMeta(status: CohortStatus): {
  label: string;
  badgeClass: string;
} {
  switch (status) {
    case "open_pre_tp1":
      return {
        label: "Open Pre-TP1",
        badgeClass:
          "bg-cyan-50 dark:bg-cyan-950/60 text-cyan-700 dark:text-cyan-300 border-cyan-500/40",
      };
    case "open_post_tp1":
      return {
        label: "Open (BE)",
        badgeClass:
          "bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border-sky-500/40",
      };
    case "closed_full_tp":
      return {
        label: "Full TP",
        badgeClass:
          "bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-500/40",
      };
    case "closed_breakeven":
      return {
        label: "Breakeven",
        badgeClass:
          "bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border-sky-500/40",
      };
    case "closed_time_stop":
      return {
        label: "Time Stop",
        badgeClass:
          "bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-500/40",
      };
    case "closed_sl":
      return {
        label: "Initial SL",
        badgeClass:
          "bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-500/40",
      };
    case "closed_portfolio_exit":
      return {
        label: "Portfolio Exit",
        badgeClass:
          "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-400/50",
      };
  }
}

function matchesFilter(cohort: TradeCohort, filter: LedgerFilter): boolean {
  switch (filter) {
    case "all":
      return true;
    case "open":
      return cohort.status === "open_pre_tp1" || cohort.status === "open_post_tp1";
    case "overlapping":
      return cohort.overlapsAnyOther;
    case "full_tp":
      return cohort.status === "closed_full_tp";
    case "breakeven":
      return cohort.status === "closed_breakeven";
    case "time_stop":
      return cohort.status === "closed_time_stop";
    case "sl":
      return cohort.status === "closed_sl";
    case "flagged":
      return cohort.hasFlaggedBar;
  }
}

export function StrategyPanel({
  symbol,
  currency = "USD",
  assetClass = "equity_index",
  theme = "dark",
  candles1D = [],
  escapeDisabled = false,
  interval,
  decimals,
  params,
  simulation,
  loading,
  error,
  ledgerOpen,
  activeCohortId,
  onToggleLedger,
  onUpdateAllocation,
  onUpdateStartDate,
  onFocusCohort,
  onSwitchToDaily,
  onClearStartDate,
  onOpenRulebook,
}: StrategyPanelProps) {
  const formatSignedCcy = (val: number) =>
    formatMoneyInCurrency(val, currency, { signed: true });
  const [filter, setFilter] = useState<LedgerFilter>("all");
  const [sortCol, setSortCol] = useState<SortColumn>("cohort");
  const [sortDir, setSortDir] = useState<SortDirection>("desc");
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [showAllRows, setShowAllRows] = useState(false);
  const [activeKpiModal, setActiveKpiModal] = useState<"buy_hold_profit" | null>(null);

  const [editingAlloc, setEditingAlloc] = useState(false);
  const [allocDraft, setAllocDraft] = useState(() => String(params.allocation));
  const [editingStartDate, setEditingStartDate] = useState(false);
  const [startDateDraft, setStartDateDraft] = useState(() => params.startDate ?? "");

  useEffect(() => {
    setAllocDraft(String(params.allocation));
    setEditingAlloc(false);
  }, [params.allocation]);

  useEffect(() => {
    setStartDateDraft(params.startDate ?? "");
    setEditingStartDate(false);
  }, [params.startDate]);

  useEffect(() => {
    setFilter("all");
    setExpandedIds(new Set());
    setShowAllRows(false);
    setActiveKpiModal(null);
  }, [symbol]);

  const toggleExpandCohort = (cohortId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(cohortId)) {
        next.delete(cohortId);
      } else {
        next.add(cohortId);
      }
      return next;
    });
  };

  const handleSort = (col: SortColumn) => {
    if (sortCol === col) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortCol(col);
      setSortDir(col === "pnl" || col === "roi" || col === "cohort" ? "desc" : "asc");
    }
  };

  const validSimulation =
    simulation && simulation.symbol === symbol ? simulation : null;

  const filterCounts = useMemo(() => {
    const cohorts = validSimulation?.cohorts ?? [];
    return {
      all: cohorts.length,
      open: cohorts.filter((c) => matchesFilter(c, "open")).length,
      overlapping: cohorts.filter((c) => matchesFilter(c, "overlapping")).length,
      full_tp: cohorts.filter((c) => matchesFilter(c, "full_tp")).length,
      breakeven: cohorts.filter((c) => matchesFilter(c, "breakeven")).length,
      time_stop: cohorts.filter((c) => matchesFilter(c, "time_stop")).length,
      sl: cohorts.filter((c) => matchesFilter(c, "sl")).length,
      flagged: cohorts.filter((c) => matchesFilter(c, "flagged")).length,
    };
  }, [validSimulation]);

  const sortedFilteredCohorts = useMemo(() => {
    const cohorts = validSimulation?.cohorts ?? [];
    const filtered = cohorts.filter((c) => matchesFilter(c, filter));
    const sorted = [...filtered].sort((a, b) => {
      let cmp = 0;
      switch (sortCol) {
        case "cohort":
          cmp = a.cohortNumber - b.cohortNumber;
          break;
        case "entry":
          cmp = a.entryTime - b.entryTime;
          break;
        case "pnl":
          cmp = a.totalPnlDollars - b.totalPnlDollars;
          break;
        case "roi":
          cmp = a.roiPct - b.roiPct;
          break;
      }
      return sortDir === "asc" ? cmp : -cmp;
    });
    return sorted;
  }, [validSimulation, filter, sortCol, sortDir]);

  const displayedCohorts = useMemo(() => {
    if (showAllRows || sortedFilteredCohorts.length <= DEFAULT_LEDGER_WINDOW) {
      return sortedFilteredCohorts;
    }
    return sortedFilteredCohorts.slice(0, DEFAULT_LEDGER_WINDOW);
  }, [sortedFilteredCohorts, showAllRows]);

  const commitInlineAlloc = () => {
    const num = Number(allocDraft);
    if (
      Number.isFinite(num) &&
      num >= NORM200_PARAM_LIMITS.allocation.min &&
      num <= NORM200_PARAM_LIMITS.allocation.max
    ) {
      onUpdateAllocation(Math.round(num * 100) / 100);
    } else {
      setAllocDraft(String(params.allocation));
    }
    setEditingAlloc(false);
  };

  const commitInlineStartDate = (rawValue?: string) => {
    const trimmed = (rawValue ?? startDateDraft).trim();
    if (trimmed === "") {
      if (params.startDate !== null) {
        if (onUpdateStartDate) {
          onUpdateStartDate(null);
        } else {
          onClearStartDate();
        }
      }
      setStartDateDraft("");
    } else if (isValidIsoCalendarDate(trimmed)) {
      if (trimmed !== params.startDate) {
        onUpdateStartDate?.(trimmed);
      }
      setStartDateDraft(trimmed);
    } else {
      setStartDateDraft(params.startDate ?? "");
    }
    setEditingStartDate(false);
  };

  if (error) {
    return (
      <div
        data-testid="strategy-panel-error"
        className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#101725] text-xs text-slate-600 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2"
      >
        <div className="flex items-center gap-2 text-rose-600 dark:text-rose-400">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>Strategy simulation paused for {symbol}: {error}</span>
        </div>
        <button
          type="button"
          onClick={onOpenRulebook}
          className="text-cyan-700 dark:text-cyan-400 hover:underline font-medium"
        >
          Strategy Rulebook ↗
        </button>
      </div>
    );
  }

  if (loading && !validSimulation) {
    return (
      <div
        data-testid="strategy-panel-loading"
        className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#101725] space-y-2"
      >
        <div className="h-4 w-56 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          {Array.from({ length: 8 }).map((_, i) => (
            <div
              key={i}
              className="h-12 rounded-lg bg-slate-200/70 dark:bg-slate-800/70 animate-pulse"
            />
          ))}
        </div>
      </div>
    );
  }

  if (!validSimulation) {
    return null;
  }

  if (validSimulation.insufficientHistory) {
    return (
      <div
        data-testid="strategy-panel-insufficient"
        className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#101725] flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400"
      >
        <span>
          <strong className="text-slate-900 dark:text-slate-100">
            Norm200 ±1σ ({symbol})
          </strong>{" "}
          — insufficient 1D history ({validSimulation.closedCandleCount} closed bars
          available; needs ≥ 220 closed daily bars for Norm200 &amp; MA Speed(200) warmup).
        </span>
        <button
          type="button"
          onClick={onOpenRulebook}
          className="text-cyan-700 dark:text-cyan-400 hover:underline font-medium"
        >
          Strategy Rulebook ↗
        </button>
      </div>
    );
  }

  const { kpis, status, cohorts } = validSimulation;
  const bh = kpis.benchmarkBuyHold;
  const bhp = kpis.benchmarkBuyHoldProfit;
  const firstCandleIso =
    candles1D.length > 0 ? epochSecondsToIsoDate(candles1D[0].time) : null;
  const endIso = status.lastClosedIsoDate;
  const hasCustomStart = params.startDate !== null;
  const dateWindowLabel = hasCustomStart
    ? endIso
      ? `Start: ${params.startDate} → ${endIso}`
      : `Start: ${params.startDate}`
    : firstCandleIso && endIso
      ? `Window: Full (${firstCandleIso} → ${endIso})`
      : endIso
        ? `Window: Full → ${endIso}`
        : "Window: Full History";
  const formatUnits = (qty: number) =>
    qty.toLocaleString("en-US", { maximumFractionDigits: 6 });
  const pnlColor =
    kpis.totalNetPnlDollars >= 0
      ? "text-emerald-600 dark:text-emerald-400"
      : "text-rose-600 dark:text-rose-400";

  return (
    <section
      data-testid="strategy-panel"
      aria-label="Strategy performance and trade ledger"
      className="border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#101725]"
    >
      {/* Top bar: Status summary, inline Quick Alloc, CSV export & Ledger toggle */}
      <div className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 dark:border-slate-800/80">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
            <span className="w-2 h-2 rounded-full bg-cyan-500" aria-hidden="true" />
            <span>Norm200 ±1σ</span>
          </span>
          <span
            className={`px-2 py-0.5 rounded-full border font-mono text-[11px] ${
              status.code === "awaiting_speed"
                ? "border-violet-500/50 bg-violet-50 dark:bg-violet-950/45 text-violet-800 dark:text-violet-200"
                : "border-cyan-500/40 bg-cyan-50 dark:bg-cyan-950/40 text-cyan-800 dark:text-cyan-200"
            }`}
          >
            {status.label}
          </span>
          {status.nextScheduledExitIsoDate && (
            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
              Scheduled: {status.nextScheduledExitIsoDate}
            </span>
          )}
          {editingStartDate ? (
            <div className="inline-flex items-center gap-1">
              <label htmlFor="quick-start-date-input" className="sr-only">
                Quick edit start date
              </label>
              <input
                id="quick-start-date-input"
                type="date"
                aria-label="Quick edit start date"
                autoFocus
                value={startDateDraft}
                onChange={(e) => setStartDateDraft(e.target.value)}
                onBlur={() => commitInlineStartDate()}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    commitInlineStartDate();
                  } else if (e.key === "Escape") {
                    e.stopPropagation();
                    setStartDateDraft(params.startDate ?? "");
                    setEditingStartDate(false);
                  }
                }}
                className="px-2 py-0.5 rounded border border-cyan-500 bg-white dark:bg-[#0b0f17] font-mono text-base md:text-[11px] tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none"
              />
              {(hasCustomStart || startDateDraft !== "") && (
                <button
                  type="button"
                  data-testid="quick-start-date-full"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => commitInlineStartDate("")}
                  className="px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b0f17] text-[11px] font-medium text-cyan-700 dark:text-cyan-400 hover:border-cyan-500"
                >
                  Full
                </button>
              )}
            </div>
          ) : (
            <div
              data-testid="strategy-date-window"
              className={`inline-flex items-center rounded border text-[11px] font-mono tabular-nums overflow-hidden ${
                hasCustomStart
                  ? "border-cyan-500/50 bg-cyan-50 dark:bg-cyan-950/40 text-cyan-800 dark:text-cyan-200"
                  : "border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b0f17] text-slate-700 dark:text-slate-200 hover:border-cyan-500"
              }`}
            >
              <button
                type="button"
                data-testid="quick-start-date-chip"
                onClick={() => setEditingStartDate(true)}
                title="Click to edit backtest start date (UTC)"
                className="inline-flex items-center gap-1 px-2 py-0.5 hover:opacity-85"
              >
                <Calendar className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>{dateWindowLabel}</span>
                <Pencil className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />
              </button>
              {hasCustomStart && (
                <button
                  type="button"
                  data-testid="quick-start-date-clear"
                  aria-label="Clear start date (Full History)"
                  title="Clear Start Date (Full History)"
                  onClick={() => {
                    if (onUpdateStartDate) {
                      onUpdateStartDate(null);
                    } else {
                      onClearStartDate();
                    }
                  }}
                  className="px-1.5 py-0.5 border-l border-cyan-500/30 text-cyan-700 dark:text-cyan-300 hover:bg-cyan-100 dark:hover:bg-cyan-900/50"
                >
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
            </div>
          )}
          {interval !== "1D" && (
            <span
              data-testid="strategy-panel-drift-note"
              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 border border-amber-500/40 text-[11px] text-amber-800 dark:text-amber-200"
            >
              <span>Simulated on 1D (viewing {interval})</span>
              <button
                type="button"
                onClick={onSwitchToDaily}
                className="underline font-semibold"
              >
                Switch to 1D
              </button>
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Quick inline allocation edit */}
          {editingAlloc ? (
            <div className="inline-flex items-center gap-1">
              <label htmlFor="quick-alloc-input" className="sr-only">
                Quick edit allocation
              </label>
              <input
                id="quick-alloc-input"
                type="number"
                aria-label="Quick edit allocation"
                autoFocus
                min={NORM200_PARAM_LIMITS.allocation.min}
                max={NORM200_PARAM_LIMITS.allocation.max}
                step={NORM200_PARAM_LIMITS.allocation.step}
                value={allocDraft}
                onChange={(e) => setAllocDraft(e.target.value)}
                onBlur={commitInlineAlloc}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    commitInlineAlloc();
                  } else if (e.key === "Escape") {
                    e.stopPropagation();
                    setAllocDraft(String(params.allocation));
                    setEditingAlloc(false);
                  }
                }}
                className="w-24 px-2 py-1 rounded border border-cyan-500 bg-white dark:bg-[#0b0f17] font-mono text-base md:text-xs tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none"
              />
            </div>
          ) : (
            <button
              type="button"
              data-testid="quick-alloc-chip"
              onClick={() => setEditingAlloc(true)}
              title={`Click to edit per-trade buy amount (${currency})`}
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b0f17] text-[11px] font-mono tabular-nums text-slate-700 dark:text-slate-200 hover:border-cyan-500"
            >
              <span>Buy/Trade: {formatAllocationChip(params.allocation, currency)}</span>
              <Pencil className="w-3 h-3 text-slate-400" />
            </button>
          )}

          <button
            type="button"
            data-testid="strategy-export-csv"
            disabled={cohorts.length === 0}
            onClick={() => downloadStrategyCsv(validSimulation, currency)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b0f17] text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:border-slate-400 disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <Download className="w-3 h-3" />
            <span>Export CSV</span>
          </button>

          <button
            type="button"
            data-testid="strategy-ledger-toggle"
            aria-expanded={ledgerOpen}
            onClick={onToggleLedger}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] text-[11px] font-semibold text-slate-800 dark:text-slate-100 hover:border-cyan-500"
          >
            <span>Trade Ledger ({cohorts.length})</span>
            {ledgerOpen ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div
        data-testid="strategy-kpi-strip"
        className="px-4 py-2.5 grid grid-cols-2 md:grid-cols-4 gap-2"
      >
        <div className="p-2 rounded-lg bg-white dark:bg-[#131b2b] border border-slate-200 dark:border-slate-800">
          <div className="text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Total Net PnL
          </div>
          <div className={`text-sm font-mono font-bold tabular-nums ${pnlColor}`}>
            {formatSignedCcy(kpis.totalNetPnlDollars)}
          </div>
          <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {formatSignedPercent(kpis.returnOnPeakCapitalPct)} peak cap
          </div>
        </div>

        <div className="p-2 rounded-lg bg-white dark:bg-[#131b2b] border border-slate-200 dark:border-slate-800">
          <div className="text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Avg / Med Cohort
          </div>
          <div className="text-sm font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {cohorts.length === 0
              ? "—"
              : `${formatSignedPercent(kpis.avgCohortReturnPct)}`}
          </div>
          <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            Med:{" "}
            {cohorts.length === 0
              ? "—"
              : formatSignedPercent(kpis.medianCohortReturnPct)}
          </div>
        </div>

        <div className="p-2 rounded-lg bg-white dark:bg-[#131b2b] border border-slate-200 dark:border-slate-800">
          <div className="text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Win Rate
          </div>
          <div className="text-sm font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {kpis.closedCohorts === 0 ? "—" : `${kpis.winRatePct.toFixed(1)}%`}
          </div>
          <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {kpis.fullTpCount}W • {kpis.breakevenStopCount}BE • {kpis.timeStopCount}TS •{" "}
            {kpis.initialSlCount}SL
          </div>
        </div>

        <div className="p-2 rounded-lg bg-white dark:bg-[#131b2b] border border-slate-200 dark:border-slate-800">
          <div className="text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Profit Factor
          </div>
          <div className="text-sm font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {kpis.totalCohorts === 0
              ? "—"
              : kpis.profitFactor === null
                ? "∞"
                : kpis.profitFactor.toFixed(2)}
          </div>
          <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            Fees: {formatMoneyInCurrency(kpis.totalFeesDollars, currency)}
          </div>
        </div>

        <div
          data-testid="strategy-kpi-drawdown"
          className="p-2 rounded-lg bg-white dark:bg-[#131b2b] border border-slate-200 dark:border-slate-800"
        >
          <div className="text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Max Drawdown
          </div>
          <div className="text-sm font-mono font-semibold tabular-nums text-rose-600 dark:text-rose-400">
            {cohorts.length === 0
              ? "—"
              : kpis.maxDrawdownDollars < 0
                ? formatMoneyInCurrency(kpis.maxDrawdownDollars, currency, {
                    signed: true,
                  })
                : formatMoneyInCurrency(0, currency)}
          </div>
          <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {kpis.maxDrawdownPctOfPeakCapital < 0
              ? `-${Math.abs(kpis.maxDrawdownPctOfPeakCapital).toFixed(1)}%`
              : "0.0%"}{" "}
            peak • Exp {kpis.exposurePct.toFixed(1)}%
          </div>
        </div>

        <div className="p-2 rounded-lg bg-white dark:bg-[#131b2b] border border-slate-200 dark:border-slate-800">
          <div className="text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Cohorts &amp; Peak
          </div>
          <div className="text-sm font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {kpis.totalCohorts} trades
          </div>
          <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            Peak ×{kpis.maxConcurrentCohorts} (
            {formatAllocationChip(kpis.peakCapitalDeployed, currency)}) •{" "}
            {kpis.openCohorts} open
          </div>
        </div>

        <div
          title={
            bh.available
              ? `Buy & Hold ${symbol} from ${bh.startIsoDate} to ${bh.endIsoDate} sized to Peak Capital (${formatAllocationChip(bh.capitalBasisDollars, currency)})`
              : "No triggered cohorts to anchor Buy & Hold window"
          }
          className="p-2 rounded-lg bg-white dark:bg-[#131b2b] border border-slate-200 dark:border-slate-800"
        >
          <div className="text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Buy &amp; Hold Bench
          </div>
          <div className="text-sm font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {bh.available && bh.netPnlDollars !== null
              ? formatSignedCcy(bh.netPnlDollars)
              : "N/A"}
          </div>
          <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {bh.available && bh.returnPct !== null
              ? `${formatSignedPercent(bh.returnPct)} (Peak Basis)`
              : "Same dates & peak cap"}
          </div>
        </div>

        <button
          type="button"
          data-testid="strategy-kpi-buy-hold-profit"
          aria-haspopup="dialog"
          onClick={() => setActiveKpiModal("buy_hold_profit")}
          title={
            bhp.available &&
            bhp.avgEntryPrice !== null &&
            bhp.exitPrice !== null &&
            bhp.currentValueDollars !== null &&
            bhp.netPnlDollars !== null &&
            bhp.returnPct !== null
              ? `Buy & Hold Profit on ${symbol} (${bhp.startIsoDate} to ${bhp.endIsoDate}): ${bhp.entryCount} confirmed ${bhp.entryCount === 1 ? "entry" : "entries"}, ${formatMoneyInCurrency(bhp.totalInvestedDollars, currency)} invested, ${formatMoneyInCurrency(bhp.totalEntryFeesDollars, currency)} entry fees, ${formatUnits(bhp.totalQty)} units @ avg ${formatPrice(bhp.avgEntryPrice, decimals)} -> close ${formatPrice(bhp.exitPrice, decimals)}, value ${formatMoneyInCurrency(bhp.currentValueDollars, currency)}, net ${formatSignedCcy(bhp.netPnlDollars)} (${formatSignedPercent(bhp.returnPct)}) — Click to inspect analytics`
              : "No confirmed entries executed to compute Buy & Hold Profit"
          }
          className="group text-left p-2 rounded-lg bg-white dark:bg-[#131b2b] border border-slate-200 dark:border-slate-800 hover:border-cyan-500 dark:hover:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/60 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400 truncate">
              Buy &amp; Hold Profit
            </span>
            <ArrowUpRight
              className="w-3.5 h-3.5 text-slate-400 group-hover:text-cyan-600 dark:group-hover:text-cyan-400 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform shrink-0"
              aria-hidden="true"
            />
          </div>
          <div
            className={`text-sm font-mono font-bold tabular-nums ${
              !bhp.available || bhp.netPnlDollars === null
                ? "text-slate-900 dark:text-slate-100"
                : bhp.netPnlDollars > 0
                  ? "text-emerald-600 dark:text-emerald-400"
                  : bhp.netPnlDollars < 0
                    ? "text-rose-600 dark:text-rose-400"
                    : "text-slate-900 dark:text-slate-100"
            }`}
          >
            {bhp.available && bhp.netPnlDollars !== null
              ? formatSignedCcy(bhp.netPnlDollars)
              : "N/A"}
          </div>
          <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
            {bhp.available &&
            bhp.returnPct !== null &&
            bhp.currentValueDollars !== null
              ? `${formatSignedPercent(bhp.returnPct)} • ${bhp.entryCount} ${bhp.entryCount === 1 ? "entry" : "entries"} • ${formatAllocationChip(bhp.totalInvestedDollars, currency)}`
              : "0 entries • Click to explain"}
          </div>
        </button>
      </div>

      {/* Collapsible Hierarchical Trade Ledger */}
      {ledgerOpen && (
        <div
          data-testid="strategy-ledger"
          className="border-t border-slate-200 dark:border-slate-800 px-4 py-3 space-y-2.5 bg-white dark:bg-[#131b2b]"
        >
          {validSimulation.dataCaveats.length > 0 && (
            <div
              data-testid="strategy-data-caveats"
              className="px-3 py-1.5 rounded-md border border-amber-500/40 bg-amber-50 dark:bg-amber-950/30 text-[11px] text-amber-800 dark:text-amber-200 flex items-center gap-2"
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-500" />
              <span>
                {validSimulation.flaggedCohortCount} cohort(s) touch bars tagged{" "}
                <span className="font-mono">
                  {validSimulation.dataCaveats.join(", ")}
                </span>{" "}
                on {symbol} (simulation fills unchanged).
              </span>
            </div>
          )}

          {cohorts.length === 0 ? (
            <div
              data-testid="strategy-ledger-empty"
              className="py-6 text-center space-y-2 text-xs text-slate-500 dark:text-slate-400"
            >
              <p className="font-medium text-slate-700 dark:text-slate-200">
                0 trade cohorts triggered on {symbol} (1D) under current parameters.
              </p>
              <p>
                Entries require a closed 1D Norm200 z-score crossing up above -1.0σ (after
                arming below -{params.reArmDepth.toFixed(1)}σ) confirmed by MA Speed (200)
                &gt; 20-bar MA before invalidation.
              </p>
              <div className="flex items-center justify-center gap-3 pt-1">
                {params.startDate !== null && (
                  <button
                    type="button"
                    onClick={onClearStartDate}
                    className="px-2.5 py-1 rounded bg-cyan-600 text-white font-medium hover:bg-cyan-700"
                  >
                    Clear Start Date ({params.startDate})
                  </button>
                )}
                <button
                  type="button"
                  onClick={onOpenRulebook}
                  className="text-cyan-700 dark:text-cyan-400 hover:underline font-medium"
                >
                  View Strategy Rulebook
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Filter pills */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1" role="group" aria-label="Filter cohorts">
                  {(
                    [
                      { id: "all", label: "All" },
                      { id: "open", label: "Open" },
                      { id: "overlapping", label: "Overlapping" },
                      { id: "full_tp", label: "Full TP" },
                      { id: "breakeven", label: "Breakeven" },
                      { id: "time_stop", label: "Time Stop" },
                      { id: "sl", label: "Stopped" },
                      { id: "flagged", label: "Flagged" },
                    ] as const
                  ).map((pill) => (
                    <button
                      key={pill.id}
                      type="button"
                      data-testid={`ledger-filter-${pill.id}`}
                      aria-pressed={filter === pill.id}
                      onClick={() => setFilter(pill.id)}
                      className={`px-2 py-0.5 rounded-full text-[11px] font-medium border transition-colors ${
                        filter === pill.id
                          ? "bg-cyan-600 text-white border-cyan-600"
                          : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-slate-400"
                      }`}
                    >
                      {pill.label} ({filterCounts[pill.id]})
                    </button>
                  ))}
                </div>

                {activeCohortId && (
                  <button
                    type="button"
                    onClick={() => onFocusCohort(null)}
                    className="text-[11px] text-cyan-700 dark:text-cyan-400 hover:underline font-medium"
                  >
                    Clear Focus ({activeCohortId})
                  </button>
                )}
              </div>

              {sortedFilteredCohorts.length === 0 ? (
                <div
                  data-testid="strategy-ledger-filter-empty"
                  className="py-5 text-center text-xs text-slate-500 dark:text-slate-400 space-y-2"
                >
                  <p>No cohorts match the selected filter.</p>
                  <button
                    type="button"
                    onClick={() => setFilter("all")}
                    className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-cyan-500"
                  >
                    Show All ({cohorts.length})
                  </button>
                </div>
              ) : (
                <>
                  {/* Desktop / Tablet Hierarchical Table */}
                  <div className="hidden md:block max-h-[280px] overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-[#101725] border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                        <tr>
                          <th className="w-8 px-2 py-2" aria-label="Expand legs" />
                          <th
                            className="px-2 py-2 font-medium"
                            aria-sort={
                              sortCol === "cohort"
                                ? sortDir === "asc"
                                  ? "ascending"
                                  : "descending"
                                : "none"
                            }
                          >
                            <button
                              type="button"
                              onClick={() => handleSort("cohort")}
                              className="inline-flex items-center gap-1 hover:text-slate-800 dark:hover:text-slate-200"
                            >
                              <span>Cohort</span>
                              <ArrowDownUp className="w-3 h-3" />
                            </button>
                          </th>
                          <th className="px-2 py-2 font-medium">Status</th>
                          <th
                            className="px-2 py-2 font-medium"
                            aria-sort={
                              sortCol === "entry"
                                ? sortDir === "asc"
                                  ? "ascending"
                                  : "descending"
                                : "none"
                            }
                          >
                            <button
                              type="button"
                              onClick={() => handleSort("entry")}
                              className="inline-flex items-center gap-1 hover:text-slate-800 dark:hover:text-slate-200"
                            >
                              <span>Entry</span>
                              <ArrowDownUp className="w-3 h-3" />
                            </button>
                          </th>
                          <th className="px-2 py-2 font-medium">Active SL</th>
                          <th className="px-2 py-2 font-medium text-right">Rem %</th>
                          <th
                            className="px-2 py-2 font-medium text-right"
                            aria-sort={
                              sortCol === "pnl"
                                ? sortDir === "asc"
                                  ? "ascending"
                                  : "descending"
                                : "none"
                            }
                          >
                            <button
                              type="button"
                              onClick={() => handleSort("pnl")}
                              className="inline-flex items-center gap-1 hover:text-slate-800 dark:hover:text-slate-200"
                            >
                              <span>Net PnL</span>
                              <ArrowDownUp className="w-3 h-3" />
                            </button>
                          </th>
                          <th
                            className="px-2 py-2 font-medium text-right"
                            aria-sort={
                              sortCol === "roi"
                                ? sortDir === "asc"
                                  ? "ascending"
                                  : "descending"
                                : "none"
                            }
                          >
                            <button
                              type="button"
                              onClick={() => handleSort("roi")}
                              className="inline-flex items-center gap-1 hover:text-slate-800 dark:hover:text-slate-200"
                            >
                              <span>ROI %</span>
                              <ArrowDownUp className="w-3 h-3" />
                            </button>
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70">
                        {displayedCohorts.map((cohort, rowIdx) => {
                          const isExpanded = expandedIds.has(cohort.id);
                          const isFocused = activeCohortId === cohort.id;
                          const sMeta = statusMeta(cohort.status);
                          const rowPnlClass =
                            cohort.totalPnlDollars >= 0
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-rose-600 dark:text-rose-400";

                          return (
                            <Fragment key={cohort.id}>
                              <tr
                                tabIndex={0}
                                data-testid={`ledger-row-${cohort.id}`}
                                onClick={() => onFocusCohort(cohort.id, true)}
                                onKeyDown={(e) => {
                                  if (
                                    e.target !== e.currentTarget &&
                                    e.key !== "ArrowDown" &&
                                    e.key !== "ArrowUp" &&
                                    e.key !== "Escape"
                                  ) {
                                    return;
                                  }
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    onFocusCohort(cohort.id, true);
                                  } else if (e.key === " " || e.key === "ArrowRight") {
                                    e.preventDefault();
                                    toggleExpandCohort(cohort.id);
                                  } else if (e.key === "ArrowDown") {
                                    e.preventDefault();
                                    const nextCohort = displayedCohorts[rowIdx + 1];
                                    if (nextCohort) {
                                      onFocusCohort(nextCohort.id, false);
                                      document
                                        .querySelector<HTMLElement>(
                                          `[data-testid="ledger-row-${nextCohort.id}"]`
                                        )
                                        ?.focus();
                                    }
                                  } else if (e.key === "ArrowUp") {
                                    e.preventDefault();
                                    const prevCohort = displayedCohorts[rowIdx - 1];
                                    if (prevCohort) {
                                      onFocusCohort(prevCohort.id, false);
                                      document
                                        .querySelector<HTMLElement>(
                                          `[data-testid="ledger-row-${prevCohort.id}"]`
                                        )
                                        ?.focus();
                                    }
                                  } else if (e.key === "Escape") {
                                    e.preventDefault();
                                    onFocusCohort(null);
                                  }
                                }}
                                className={`cursor-pointer transition-colors focus:outline-none focus:ring-1 focus:ring-cyan-500 ${
                                  isFocused
                                    ? "bg-cyan-50/70 dark:bg-cyan-950/35"
                                    : "hover:bg-slate-50 dark:hover:bg-slate-900/50"
                                }`}
                              >
                                <td className="px-2 py-2">
                                  <button
                                    type="button"
                                    aria-expanded={isExpanded}
                                    aria-label={`Toggle execution legs for ${cohort.id}`}
                                    data-testid={`ledger-expand-${cohort.id}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      toggleExpandCohort(cohort.id);
                                    }}
                                    className="p-0.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400"
                                  >
                                    {isExpanded ? (
                                      <ChevronDown className="w-3.5 h-3.5" />
                                    ) : (
                                      <ChevronRight className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                </td>
                                <td className="px-2 py-2 font-mono">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="font-bold text-slate-900 dark:text-slate-100">
                                      {cohort.id}
                                    </span>
                                    {cohort.overlappingCountAtEntry > 1 && (
                                      <span className="px-1 py-0.5 rounded bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 text-[10px]">
                                        OVERLAP ×{cohort.overlappingCountAtEntry}
                                      </span>
                                    )}
                                    {cohort.hasFlaggedBar && (
                                      <span
                                        title={`Flagged bar(s): ${cohort.flaggedReasons.join(", ")}`}
                                        className="inline-flex items-center gap-0.5 px-1 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px]"
                                      >
                                        <AlertTriangle className="w-2.5 h-2.5" />
                                        <span>{cohort.flaggedReasons[0]}</span>
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="px-2 py-2">
                                  <span
                                    className={`inline-flex px-1.5 py-0.5 rounded border text-[10px] font-medium ${sMeta.badgeClass}`}
                                  >
                                    {sMeta.label}
                                  </span>
                                </td>
                                <td className="px-2 py-2 font-mono tabular-nums text-slate-800 dark:text-slate-200">
                                  <div>{cohort.entryIsoDate}</div>
                                  <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                    {formatPrice(cohort.entryPrice, decimals)}
                                  </div>
                                </td>
                                <td className="px-2 py-2 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                                  <div>{formatPrice(cohort.activeStopPrice, decimals)}</div>
                                  <div className="text-[10px] text-slate-500 dark:text-slate-400 capitalize">
                                    {cohort.stopPhase}
                                  </div>
                                </td>
                                <td className="px-2 py-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                                  {cohort.remainingPct.toFixed(0)}%
                                </td>
                                <td
                                  className={`px-2 py-2 text-right font-mono font-semibold tabular-nums ${rowPnlClass}`}
                                >
                                  {formatSignedChange(cohort.totalPnlDollars, 2)}
                                </td>
                                <td
                                  className={`px-2 py-2 text-right font-mono font-semibold tabular-nums ${rowPnlClass}`}
                                >
                                  {formatSignedPercent(cohort.roiPct)}
                                </td>
                              </tr>

                              {isExpanded && (
                                <tr
                                  data-testid={`ledger-legs-${cohort.id}`}
                                  className="bg-slate-50/70 dark:bg-[#0b0f17]/70"
                                >
                                  <td colSpan={8} className="px-4 py-2">
                                    <div className="space-y-1 text-[11px] font-mono">
                                      {cohort.legs.map((leg) => (
                                        <div
                                          key={leg.id}
                                          className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1 rounded border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#131b2b]"
                                        >
                                          <div className="flex flex-wrap items-center gap-2">
                                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                                              {leg.label}
                                            </span>
                                            <span
                                              className={`px-1 py-0.5 rounded text-[10px] uppercase ${
                                                leg.status === "executed"
                                                  ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                                  : leg.status === "scheduled"
                                                    ? "bg-sky-500/15 text-sky-700 dark:text-sky-300"
                                                    : "bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400"
                                              }`}
                                            >
                                              {leg.status}
                                            </span>
                                            <span className="text-slate-500 dark:text-slate-400 font-sans">
                                              {leg.note || leg.triggerReason}
                                            </span>
                                            {leg.barFlags.length > 0 && (
                                              <span className="px-1 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px]">
                                                {leg.barFlags.join(", ")}
                                              </span>
                                            )}
                                          </div>
                                          <div className="flex items-center gap-3 tabular-nums text-slate-700 dark:text-slate-200">
                                            <span>
                                              {leg.execIsoDate ?? leg.targetIsoDate ?? leg.signalIsoDate ?? "—"}
                                            </span>
                                            <span>
                                              {leg.price !== null
                                                ? formatPrice(leg.price, decimals)
                                                : "—"}
                                            </span>
                                            <span>{leg.pctOfInitial}%</span>
                                            <span
                                              className={
                                                leg.netPnlDollars === null
                                                  ? "text-slate-400"
                                                  : leg.netPnlDollars >= 0
                                                    ? "text-emerald-600 dark:text-emerald-400"
                                                    : "text-rose-600 dark:text-rose-400"
                                              }
                                            >
                                              {leg.netPnlDollars !== null
                                                ? formatSignedCcy(leg.netPnlDollars)
                                                : "—"}
                                            </span>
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

                  {/* Mobile Stacked Cohort Cards */}
                  <div className="md:hidden space-y-2 max-h-[340px] overflow-y-auto">
                    {displayedCohorts.map((cohort) => {
                      const isExpanded = expandedIds.has(cohort.id);
                      const sMeta = statusMeta(cohort.status);
                      return (
                        <div
                          key={cohort.id}
                          className={`rounded-lg border p-2.5 space-y-2 ${
                            activeCohortId === cohort.id
                              ? "border-cyan-500 bg-cyan-50/40 dark:bg-cyan-950/30"
                              : "border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0b0f17]"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono font-bold text-xs text-slate-900 dark:text-slate-100">
                                {cohort.id}
                              </span>
                              <span
                                className={`px-1.5 py-0.5 rounded border text-[10px] ${sMeta.badgeClass}`}
                              >
                                {sMeta.label}
                              </span>
                            </div>
                            <span
                              className={`font-mono text-xs font-semibold tabular-nums ${
                                cohort.totalPnlDollars >= 0
                                  ? "text-emerald-600 dark:text-emerald-400"
                                  : "text-rose-600 dark:text-rose-400"
                              }`}
                            >
                              {formatSignedCcy(cohort.totalPnlDollars)} (
                              {formatSignedPercent(cohort.roiPct)})
                            </span>
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 flex items-center justify-between">
                            <span>
                              In {cohort.entryIsoDate} @{" "}
                              {formatPrice(cohort.entryPrice, decimals)}
                            </span>
                            <span>
                              SL {formatPrice(cohort.activeStopPrice, decimals)}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => toggleExpandCohort(cohort.id)}
                              className="flex-1 min-h-[44px] px-2.5 rounded border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200"
                            >
                              {isExpanded ? "Hide Legs" : `Expand Legs (${cohort.legs.length})`}
                            </button>
                            <button
                              type="button"
                              onClick={() => onFocusCohort(cohort.id, true)}
                              className="flex-1 min-h-[44px] px-2.5 rounded bg-cyan-600 text-white text-xs font-medium"
                            >
                              Focus on Chart
                            </button>
                          </div>
                          {isExpanded && (
                            <div className="space-y-1 pt-1 border-t border-slate-200 dark:border-slate-800 text-[11px] font-mono">
                              {cohort.legs.map((leg) => (
                                <div
                                  key={leg.id}
                                  className="flex items-center justify-between gap-2 py-0.5 text-slate-600 dark:text-slate-300"
                                >
                                  <span>
                                    {leg.label} ({leg.status})
                                  </span>
                                  <span>
                                    {leg.execIsoDate ?? leg.targetIsoDate ?? "—"} •{" "}
                                    {leg.price !== null
                                      ? formatPrice(leg.price, decimals)
                                      : "—"}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {sortedFilteredCohorts.length > DEFAULT_LEDGER_WINDOW && !showAllRows && (
                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 pt-1">
                      <span>
                        Showing first {DEFAULT_LEDGER_WINDOW} of{" "}
                        {sortedFilteredCohorts.length} matching cohorts
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowAllRows(true)}
                        className="font-medium text-cyan-700 dark:text-cyan-400 hover:underline"
                      >
                        Show All {sortedFilteredCohorts.length} Rows
                      </button>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>
      )}

      <BuyHoldProfitDetailModal
        open={activeKpiModal === "buy_hold_profit"}
        symbol={symbol}
        currency={currency}
        decimals={decimals}
        assetClass={assetClass}
        theme={theme}
        params={params}
        simulation={validSimulation}
        candles1D={candles1D}
        escapeDisabled={escapeDisabled}
        onClose={() => setActiveKpiModal(null)}
        onFocusLot={(cohortId) => {
          if (interval !== "1D") {
            onSwitchToDaily();
          }
          onFocusCohort(cohortId, true);
        }}
        onClearStartDate={onClearStartDate}
        onOpenRulebook={onOpenRulebook}
      />
    </section>
  );
}
