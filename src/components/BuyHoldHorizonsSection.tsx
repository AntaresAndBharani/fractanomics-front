import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowDownUp,
  BarChart3,
  CalendarCheck2,
  Download,
  Info,
  LayoutGrid,
  Loader2,
  RefreshCw,
  Search,
  Table2,
  X,
} from "lucide-react";
import { useIsMobile } from "../hooks/useIsMobile";
import type { BuyHoldHorizonResult, HorizonId } from "../types/market";
import {
  formatAbbreviatedMoney,
  formatCompactSignedPercent,
  formatFullMoney,
  formatXirrCell,
} from "../utils/buyHoldHorizonFormat";
import type {
  HorizonChartMetric,
  HorizonChartScale,
} from "../utils/buyHoldHorizonsChart";
import {
  computeHorizonDeltas,
  downloadBuyHoldHorizonsCsv,
} from "../utils/buyHoldHorizonsCsv";
import { formatSignedPercent } from "../utils/format";
import { acquireBodyScrollLock } from "../utils/scrollLock";
import { BuyHoldHorizonsChartView } from "./BuyHoldHorizonsChartView";
import { BuyHoldHorizonSheet } from "./BuyHoldHorizonSheet";

const VIEW_MODE_STORAGE_KEY = "fractanomics.horizons.viewMode";

type ViewMode = "tiles" | "table" | "chart";
type HorizonSortKey =
  | "horizon"
  | "start"
  | "profit"
  | "returnPct"
  | "xirrPct"
  | "startYearProfit"
  | "delta"
  | "excluded";

export interface BuyHoldHorizonsSectionProps {
  horizons: readonly BuyHoldHorizonResult[];
  loading: boolean;
  progress: { loaded: number; total: number; stage: string };
  streamError: string | null;
  readyCount: number;
  totalCount: number;
  strategyId: string;
  marketId: string;
  ruleTag?: string | null;
  currencyCode: string;
  isMultiCurrency: boolean;
  buyPerTrade: number;
  userExcludedCount: number;
  totalScopeAssets: number;
  activeStartDate: string | null;
  activeXirrPct: number | null;
  activeReturnPct: number | null;
  referenceEndDate: string | null;
  onApplyStartDate: (isoDate: string) => void;
  onRetryHorizon: (id: HorizonId) => void;
  onRetryAll: () => void;
  onSelectAllAssets: () => void;
}

function readStoredViewMode(): ViewMode {
  try {
    const raw = window.localStorage.getItem(VIEW_MODE_STORAGE_KEY);
    if (raw === "table" || raw === "chart") return raw;
    return "tiles";
  } catch {
    return "tiles";
  }
}

function writeStoredViewMode(mode: ViewMode): void {
  try {
    window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode);
  } catch {
    // ignore storage errors
  }
}

export function BuyHoldHorizonsSection({
  horizons,
  loading,
  progress,
  streamError,
  readyCount,
  totalCount,
  strategyId,
  marketId,
  ruleTag,
  currencyCode,
  isMultiCurrency,
  buyPerTrade,
  userExcludedCount,
  totalScopeAssets,
  activeStartDate,
  activeXirrPct,
  activeReturnPct,
  referenceEndDate,
  onApplyStartDate,
  onRetryHorizon,
  onRetryAll,
  onSelectAllAssets,
}: BuyHoldHorizonsSectionProps) {
  const isMobile = useIsMobile();
  const [viewMode, setViewMode] = useState<ViewMode>(() => readStoredViewMode());
  const [chartMetric, setChartMetric] = useState<HorizonChartMetric>("profit");
  const [chartScale, setChartScale] = useState<HorizonChartScale>("linear");
  const [highlightedId, setHighlightedId] = useState<HorizonId | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetHorizonId, setSheetHorizonId] = useState<HorizonId>("ytd");
  const [infoOpen, setInfoOpen] = useState(false);
  const [excludedModalHorizon, setExcludedModalHorizon] =
    useState<BuyHoldHorizonResult | null>(null);
  const [excludedSearch, setExcludedSearch] = useState("");
  const [sortKey, setSortKey] = useState<HorizonSortKey>("horizon");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [focusedTileIndex, setFocusedTileIndex] = useState(0);
  const tileRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const tableRowRefs = useRef<Map<HorizonId, HTMLTableRowElement | null>>(new Map());

  useEffect(() => {
    writeStoredViewMode(viewMode);
  }, [viewMode]);

  const excludedModalOpen = excludedModalHorizon !== null;
  useEffect(() => {
    if (!excludedModalOpen) return;
    return acquireBodyScrollLock();
  }, [excludedModalOpen]);

  useEffect(() => {
    if (!infoOpen && !excludedModalOpen) return;
    // Capture phase + preventDefault so the topmost layer (modal/popover) closes first
    // and the mobile sheet's Escape handler skips this keystroke.
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        e.preventDefault();
        if (excludedModalOpen) {
          setExcludedModalHorizon(null);
        } else {
          setInfoOpen(false);
        }
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [infoOpen, excludedModalOpen]);

  const noScopeAssets = totalScopeAssets <= 0;
  const allUserExcluded = totalScopeAssets > 0 && userExcludedCount >= totalScopeAssets;
  const isCustomSubset = userExcludedCount > 0;
  const selectionMode: "all" | "custom_subset" = isCustomSubset ? "custom_subset" : "all";

  const sortedHorizons = useMemo(() => {
    const orderIdx = new Map<HorizonId, number>(
      horizons.map((h, idx) => [h.horizon_id, idx])
    );
    const list = [...horizons];
    if (sortKey === "horizon") {
      list.sort((a, b) => {
        const diff = (orderIdx.get(a.horizon_id) ?? 0) - (orderIdx.get(b.horizon_id) ?? 0);
        return sortDir === "asc" ? diff : -diff;
      });
      return list;
    }
    list.sort((a, b) => {
      const valueOf = (h: BuyHoldHorizonResult): number | string | null => {
        switch (sortKey) {
          case "start":
            return h.effective_start_date ?? h.requested_start_date;
          case "profit":
            return h.status === "ready" ? h.bh_profit : null;
          case "returnPct":
            return h.status === "ready" ? h.total_return_pct : null;
          case "xirrPct":
            return h.status === "ready" ? h.xirr_pct : null;
          case "startYearProfit":
            return h.status === "ready" &&
              h.horizon_id !== "ytd" &&
              typeof h.start_year_entries_count === "number" &&
              h.start_year_entries_count > 0 &&
              Number.isFinite(h.start_year_bh_profit)
              ? h.start_year_bh_profit
              : null;
          case "delta": {
            const d = computeHorizonDeltas(h, activeXirrPct, activeReturnPct);
            return d.deltaXirrPp ?? d.deltaReturnPp;
          }
          case "excluded":
            return h.excluded_count;
        }
      };
      const av = valueOf(a);
      const bv = valueOf(b);
      if (av === null && bv === null) return 0;
      if (av === null) return 1;
      if (bv === null) return -1;
      if (typeof av === "string" && typeof bv === "string") {
        return sortDir === "asc" ? av.localeCompare(bv) : bv.localeCompare(av);
      }
      const diff = (av as number) - (bv as number);
      return sortDir === "asc" ? diff : -diff;
    });
    return list;
  }, [horizons, sortKey, sortDir, activeXirrPct, activeReturnPct]);

  const filteredExcludedSymbols = useMemo(() => {
    if (!excludedModalHorizon) return [];
    const q = excludedSearch.trim().toLowerCase();
    const syms = excludedModalHorizon.excluded_symbols;
    if (!q) return syms;
    return syms.filter((s) => s.toLowerCase().includes(q));
  }, [excludedModalHorizon, excludedSearch]);

  const handleSort = (key: HorizonSortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir(key === "horizon" || key === "start" ? "asc" : "desc");
    }
  };

  const handleOpenSheet = (horizonId: HorizonId) => {
    setSheetHorizonId(horizonId);
    setSheetOpen(true);
  };

  const handleViewInTable = (horizonId: HorizonId) => {
    setHighlightedId(horizonId);
    setViewMode("table");
    window.setTimeout(() => {
      tableRowRefs.current.get(horizonId)?.scrollIntoView?.({
        block: "nearest",
        behavior: "smooth",
      });
    }, 30);
  };

  const handleTileClick = (h: BuyHoldHorizonResult) => {
    if (isMobile) {
      handleOpenSheet(h.horizon_id);
      return;
    }
    handleViewInTable(h.horizon_id);
  };

  const handleTileKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (horizons.length === 0) return;
    if (e.key === "ArrowRight") {
      e.preventDefault();
      const next = (idx + 1) % horizons.length;
      setFocusedTileIndex(next);
      tileRefs.current[next]?.focus();
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      const prev = (idx - 1 + horizons.length) % horizons.length;
      setFocusedTileIndex(prev);
      tileRefs.current[prev]?.focus();
    }
  };

  const handleExportCsv = () => {
    downloadBuyHoldHorizonsCsv({
      horizons,
      strategyId,
      marketId,
      ruleTag,
      currencyCode,
      buyPerTrade,
      selectionMode,
      activeXirrPct,
      activeReturnPct,
      asOfEndDate: referenceEndDate,
    });
  };

  const exportLabel =
    readyCount > 0 && readyCount < totalCount
      ? `Export CSV (${readyCount}/${totalCount})`
      : "Export Horizons CSV";

  const pct =
    progress.total > 0 ? Math.min(100, Math.round((progress.loaded / progress.total) * 100)) : 0;

  return (
    <div
      className="pt-2.5 mt-2 border-t border-slate-200 dark:border-slate-800 space-y-2.5 pooled-perf-container"
      data-testid="bh-horizons-section"
    >
      {/* Sub-header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-200">
            Multi-Horizon Buy &amp; Hold Profit
          </h3>
          <span className="px-2 py-0.5 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] text-[10px] font-medium text-slate-600 dark:text-slate-300">
            Ignores date filter
          </span>
          {isCustomSubset && (
            <span
              data-testid="bh-horizons-custom-subset-pill"
              className="px-2 py-0.5 rounded-full border border-amber-400/70 bg-amber-50 dark:bg-amber-950/40 text-[10px] font-semibold text-amber-800 dark:text-amber-300"
            >
              Custom subset ({Math.max(0, totalScopeAssets - userExcludedCount)}/{totalScopeAssets})
            </span>
          )}
          <div className="relative">
            <button
              type="button"
              data-testid="bh-horizons-info-btn"
              onClick={() => setInfoOpen((o) => !o)}
              className="px-1.5 py-0.5 rounded text-[10px] text-slate-500 dark:text-slate-400 hover:text-cyan-700 dark:hover:text-cyan-300 inline-flex items-center gap-1"
              aria-expanded={infoOpen}
            >
              <span>Split-adj. price only</span>
              <Info className="w-3 h-3" aria-hidden="true" />
            </button>
            {infoOpen && (
              <div
                role="dialog"
                aria-label="Multi-Horizon methodology"
                data-testid="bh-horizons-info-popover"
                className="absolute left-0 top-full mt-1.5 z-40 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] p-3 shadow-xl text-[11px] text-slate-600 dark:text-slate-300 space-y-1.5"
              >
                <div className="flex items-center justify-between font-semibold text-slate-900 dark:text-slate-100">
                  <span>Methodology &amp; Cohort Rules</span>
                  <button
                    type="button"
                    onClick={() => setInfoOpen(false)}
                    aria-label="Close methodology popover"
                    className="p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
                <p>
                  <strong>Cumulative (&ldquo;Since YYYY&rdquo;):</strong> Evaluates cumulative Buy
                  &amp; Hold Profit across fixed Jan-1 start years (YTD, Y-1, Y-2, Y-3, Y-5, Y-10,
                  Y-20) to the latest closed daily bar, independent of the top Start Date filter.
                </p>
                <p>
                  <strong>Start Year Only:</strong> Standalone calendar-year Buy &amp; Hold profit
                  strictly from Jan 1 to Dec 31 of that horizon&rsquo;s start year, marked to each
                  asset&rsquo;s last trading day close of that year (same eligible cohort). Omitted
                  on YTD since it matches cumulative YTD profit.
                </p>
                <p>
                  <strong>Strict pre-start history gate:</strong> an asset is eligible for a
                  horizon only when{" "}
                  {strategyId === "ha_ma_1m"
                    ? "daily SMA 21/50/100/200 and ≥ 2 closed monthly HA candles"
                    : "Norm200 ±1σ and MA Speed200 Avg20"}{" "}
                  are warmed up on or before the first bar ≥ Jan 1. This can differ slightly
                  from Card 8 above, which admits late IPOs once warmed up inside the window.
                </p>
                <p>
                  <strong>XIRR:</strong> date-bucketed money-weighted annualized return
                  (Brent solver, 365.25d basis), shown only when capital span ≥ 365 days.
                </p>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {loading && (
            <span className="inline-flex items-center gap-1 text-[11px] font-mono text-cyan-700 dark:text-cyan-300">
              <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
              <span>
                {readyCount}/{totalCount}
                {progress.total > 0 ? ` (${pct}%)` : ""}
              </span>
            </span>
          )}
          <div
            role="group"
            aria-label="Horizons view mode"
            className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] p-0.5"
          >
            <button
              type="button"
              data-testid="bh-horizons-view-tiles"
              aria-pressed={viewMode === "tiles"}
              onClick={() => setViewMode("tiles")}
              className={`min-h-[30px] px-2 rounded-md text-[11px] font-medium inline-flex items-center gap-1 transition-colors ${
                viewMode === "tiles"
                  ? "bg-cyan-500/15 text-cyan-700 dark:text-cyan-300"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
              }`}
            >
              <LayoutGrid className="w-3 h-3" aria-hidden="true" />
              <span>Tiles</span>
            </button>
            <button
              type="button"
              data-testid="bh-horizons-view-table"
              aria-pressed={viewMode === "table"}
              onClick={() => setViewMode("table")}
              className={`min-h-[30px] px-2 rounded-md text-[11px] font-medium inline-flex items-center gap-1 transition-colors ${
                viewMode === "table"
                  ? "bg-cyan-500/15 text-cyan-700 dark:text-cyan-300"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
              }`}
            >
              <Table2 className="w-3 h-3" aria-hidden="true" />
              <span>Table</span>
            </button>
            <button
              type="button"
              data-testid="bh-horizons-view-chart"
              aria-pressed={viewMode === "chart"}
              onClick={() => setViewMode("chart")}
              className={`min-h-[30px] px-2 rounded-md text-[11px] font-medium inline-flex items-center gap-1 transition-colors ${
                viewMode === "chart"
                  ? "bg-cyan-500/15 text-cyan-700 dark:text-cyan-300"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
              }`}
            >
              <BarChart3 className="w-3 h-3" aria-hidden="true" />
              <span>Chart</span>
            </button>
          </div>
          <button
            type="button"
            data-testid="bh-horizons-export-csv"
            disabled={readyCount === 0}
            onClick={handleExportCsv}
            className="min-h-[32px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:border-cyan-500 disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-1 transition-colors"
          >
            <Download className="w-3 h-3" aria-hidden="true" />
            <span>{exportLabel}</span>
          </button>
        </div>
      </div>

      {/* Stream Error Banner */}
      {streamError && (
        <div
          role="alert"
          data-testid="bh-horizons-error-banner"
          className="rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
        >
          <span className="text-rose-700 dark:text-rose-300">
            Backend horizon stream failed: {streamError}
          </span>
          <button
            type="button"
            onClick={onRetryAll}
            className="min-h-[32px] px-2.5 rounded-md border border-rose-400 dark:border-rose-700 bg-white dark:bg-[#131b2b] text-rose-700 dark:text-rose-300 font-medium inline-flex items-center gap-1"
          >
            <RefreshCw className="w-3 h-3" aria-hidden="true" />
            <span>Retry all</span>
          </button>
        </div>
      )}

      {/* Empty: No assets in scope or all excluded by user */}
      {noScopeAssets ? (
        <div
          data-testid="bh-horizons-empty-scope"
          className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#131b2b] p-4 text-center text-xs text-slate-500 dark:text-slate-400"
        >
          No assets in this scope.
        </div>
      ) : allUserExcluded ? (
        <div
          data-testid="bh-horizons-empty-selection"
          className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#131b2b] p-4 text-center space-y-2 text-xs"
        >
          <div className="text-slate-600 dark:text-slate-300">
            No assets selected in this scope.
          </div>
          <button
            type="button"
            onClick={onSelectAllAssets}
            className="min-h-[36px] px-3 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-medium"
          >
            Select all
          </button>
        </div>
      ) : viewMode === "tiles" ? (
        <div className="horizons-tile-grid" data-testid="bh-horizons-tiles">
          {horizons.map((h, idx) => {
            const isMatched = activeStartDate === h.requested_start_date;
            const startYear = h.requested_start_date.slice(0, 4);
            const { deltaXirrPp, deltaReturnPp } = computeHorizonDeltas(
              h,
              activeXirrPct,
              activeReturnPct
            );
            const profitColor =
              h.status !== "ready"
                ? "text-slate-400 dark:text-slate-500"
                : h.bh_profit > 0
                  ? "text-emerald-600 dark:text-emerald-400"
                  : h.bh_profit < 0
                    ? "text-rose-600 dark:text-rose-400"
                    : "text-slate-900 dark:text-slate-100";
            const startYearProfitColor =
              h.start_year_bh_profit > 0
                ? "text-emerald-600 dark:text-emerald-400"
                : h.start_year_bh_profit < 0
                  ? "text-rose-600 dark:text-rose-400"
                  : "text-slate-700 dark:text-slate-300";

            if (h.status === "error") {
              return (
                <div
                  key={h.horizon_id}
                  data-testid={`bh-horizon-tile-${h.horizon_id}`}
                  className="rounded-lg border border-rose-300/80 dark:border-rose-800/80 bg-white dark:bg-[#131b2b] p-2.5 flex flex-col justify-between gap-1.5 min-w-0"
                >
                  <div className="flex items-center justify-between gap-1 min-w-0">
                    <div className="flex items-center gap-1 min-w-0">
                      <span className="text-[11px] font-mono font-semibold text-slate-800 dark:text-slate-200 shrink-0">
                        {h.horizon_label}
                      </span>
                      {isMatched && (
                        <span
                          data-testid={`bh-horizon-match-${h.horizon_id}`}
                          className="px-1 py-0.2 rounded bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 text-[9px] font-semibold uppercase shrink-0"
                        >
                          Match
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] font-mono text-slate-400 truncate">
                      Since {startYear}
                    </span>
                  </div>
                  <div className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">
                    Unavailable
                  </div>
                  <button
                    type="button"
                    data-testid={`bh-horizon-retry-${h.horizon_id}`}
                    onClick={() => onRetryHorizon(h.horizon_id)}
                    className="min-h-[30px] px-2 rounded border border-rose-400/70 dark:border-rose-700 text-[11px] text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 inline-flex items-center justify-center gap-1"
                  >
                    <RefreshCw className="w-3 h-3" aria-hidden="true" />
                    <span>Retry</span>
                  </button>
                </div>
              );
            }

            const hasStartYearData = typeof h.start_year_entries_count === "number";
            const startYearRange = h.start_year_end_date
              ? `${h.requested_start_date} → ${h.start_year_end_date}`
              : h.requested_start_date;
            const startYearTooltip =
              h.horizon_id === "ytd" || !hasStartYearData
                ? ""
                : h.start_year_entries_count > 0
                  ? ` | ${startYear} only (${startYearRange}): ${Number.isFinite(h.start_year_bh_profit) ? formatFullMoney(h.start_year_bh_profit, currencyCode, isMultiCurrency) : "—"} (${h.start_year_return_pct != null && Number.isFinite(h.start_year_return_pct) ? formatSignedPercent(h.start_year_return_pct) : "—"}, ${h.start_year_entries_count} entries)`
                  : ` | ${startYear} only (${startYearRange}): 0 entries`;

            return (
              <button
                key={h.horizon_id}
                ref={(el) => {
                  tileRefs.current[idx] = el;
                }}
                type="button"
                tabIndex={focusedTileIndex === idx ? 0 : -1}
                onFocus={() => setFocusedTileIndex(idx)}
                onKeyDown={(e) => handleTileKeyDown(e, idx)}
                onClick={() => handleTileClick(h)}
                data-testid={`bh-horizon-tile-${h.horizon_id}`}
                title={
                  h.status === "ready"
                    ? `${h.horizon_label} (Since ${h.requested_start_date}${h.end_date ? ` → ${h.end_date}` : ""}): ${formatFullMoney(h.bh_profit, currencyCode, isMultiCurrency)} · ${h.entries_count} entries · ${h.eligible_count}/${h.market_total_assets} eligible${startYearTooltip}`
                    : `${h.horizon_label} (Since ${h.requested_start_date})`
                }
                className={`text-left rounded-lg border p-2.5 min-w-0 bg-white dark:bg-[#131b2b] hover:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/50 transition-colors space-y-1 ${
                  isMatched
                    ? "border-cyan-500 ring-1 ring-cyan-500/30"
                    : "border-slate-200 dark:border-slate-800"
                }`}
              >
                <div className="flex items-center justify-between gap-1 min-w-0">
                  <div className="flex items-center gap-1 min-w-0">
                    <span className="text-[11px] font-mono font-semibold text-slate-800 dark:text-slate-100 shrink-0">
                      {h.horizon_label}
                    </span>
                    {isMatched && (
                      <span
                        data-testid={`bh-horizon-match-${h.horizon_id}`}
                        className="px-1 py-0.2 rounded bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 text-[9px] font-semibold uppercase shrink-0"
                      >
                        Match
                      </span>
                    )}
                  </div>
                  <span className="text-[10px] font-mono text-slate-400 truncate">
                    Since {startYear}
                  </span>
                </div>

                {h.status === "pending" ? (
                  <div className="space-y-1.5 py-1">
                    <div className="h-4 w-20 rounded bg-slate-200 dark:bg-slate-700 animate-pulse" />
                    <div className="h-3 w-16 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
                    <div className="h-3 w-full rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
                  </div>
                ) : h.status === "no_eligible_assets" ? (
                  <div className="space-y-0.5 py-0.5">
                    <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      No history
                    </div>
                    <div className="text-[10px] font-mono text-slate-400">
                      0/{h.market_total_assets} eligible
                    </div>
                  </div>
                ) : h.status === "zero_entries" ? (
                  <div className="space-y-0.5 py-0.5">
                    <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      0 entries
                    </div>
                    <div className="text-[10px] font-mono text-slate-400">
                      {h.eligible_count}/{h.market_total_assets} eligible
                    </div>
                  </div>
                ) : (
                  <>
                    <div
                      className={`text-sm font-mono font-bold tabular-nums truncate ${profitColor}`}
                    >
                      {formatAbbreviatedMoney(h.bh_profit, currencyCode, isMultiCurrency)}
                    </div>
                    <div className="flex items-center justify-between gap-1 text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400 min-w-0">
                      <span className="shrink-0">
                        {h.total_return_pct !== null
                          ? formatSignedPercent(h.total_return_pct)
                          : "—"}
                      </span>
                      <span className="truncate">{formatXirrCell(h)}</span>
                    </div>
                    <div
                      data-testid={`bh-horizon-sy-${h.horizon_id}`}
                      className="pt-1 mt-0.5 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-1 text-[10px] font-mono tabular-nums min-w-0"
                    >
                      {h.horizon_id === "ytd" ? (
                        <span className="text-slate-400 dark:text-slate-500 italic truncate">
                          Current year (YTD)
                        </span>
                      ) : !hasStartYearData ? (
                        <>
                          <span className="text-slate-400 dark:text-slate-500 shrink-0">
                            {startYear}:
                          </span>
                          <span className="text-slate-400 dark:text-slate-500 truncate">—</span>
                        </>
                      ) : h.start_year_entries_count > 0 ? (
                        <>
                          <div className="flex items-center gap-0.5 min-w-0">
                            <span className="text-slate-400 dark:text-slate-500 shrink-0">
                              {startYear}:
                            </span>
                            <span className={`font-semibold truncate ${startYearProfitColor}`}>
                              {Number.isFinite(h.start_year_bh_profit)
                                ? formatAbbreviatedMoney(
                                    h.start_year_bh_profit,
                                    currencyCode,
                                    isMultiCurrency
                                  )
                                : "—"}
                            </span>
                          </div>
                          {h.start_year_return_pct != null &&
                            Number.isFinite(h.start_year_return_pct) && (
                              <span className="text-slate-400 dark:text-slate-500 shrink-0">
                                {formatCompactSignedPercent(h.start_year_return_pct)}
                              </span>
                            )}
                        </>
                      ) : (
                        <>
                          <span className="text-slate-400 dark:text-slate-500 shrink-0">
                            {startYear}:
                          </span>
                          <span className="text-slate-400 dark:text-slate-500 truncate">
                            0 entries
                          </span>
                        </>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-1 text-[10px] font-mono tabular-nums text-slate-400 dark:text-slate-500 min-w-0">
                      <span className="truncate">
                        {deltaXirrPp !== null
                          ? `Δ ${deltaXirrPp >= 0 ? "+" : ""}${deltaXirrPp.toFixed(1)} pp`
                          : deltaReturnPp !== null
                            ? `Δ ${deltaReturnPp >= 0 ? "+" : ""}${deltaReturnPp.toFixed(1)} pp`
                            : `${h.eligible_count}/${h.market_total_assets} el.`}
                      </span>
                      {h.excluded_count > 0 && (
                        <span className="shrink-0">{h.excluded_count} excl.</span>
                      )}
                    </div>
                  </>
                )}
              </button>
            );
          })}
        </div>
      ) : viewMode === "chart" ? (
        <BuyHoldHorizonsChartView
          horizons={horizons}
          loading={loading}
          currencyCode={currencyCode}
          isMultiCurrency={isMultiCurrency}
          activeStartDate={activeStartDate}
          activeXirrPct={activeXirrPct}
          activeReturnPct={activeReturnPct}
          isMobile={isMobile}
          metric={chartMetric}
          scale={chartScale}
          onMetricChange={setChartMetric}
          onScaleChange={setChartScale}
          onApplyStartDate={onApplyStartDate}
          onOpenExcluded={(h) => {
            setExcludedSearch("");
            setExcludedModalHorizon(h);
          }}
          onViewInTable={handleViewInTable}
          onOpenSheet={handleOpenSheet}
          onRetryHorizon={onRetryHorizon}
          onSwitchToTiles={() => setViewMode("tiles")}
        />
      ) : (
        <div
          className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131b2b]"
          data-testid="bh-horizons-table-wrap"
        >
          <table className="w-full text-xs border-collapse" data-testid="bh-horizons-table">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#101725] text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
                <th className="py-2 px-2.5 text-left">
                  <button
                    type="button"
                    onClick={() => handleSort("horizon")}
                    className="inline-flex items-center gap-1 font-semibold hover:text-slate-900 dark:hover:text-slate-100"
                  >
                    <span>Horizon</span>
                    <ArrowDownUp className="w-2.5 h-2.5" aria-hidden="true" />
                  </button>
                </th>
                <th className="py-2 px-2.5 text-left">
                  <button
                    type="button"
                    onClick={() => handleSort("start")}
                    className="inline-flex items-center gap-1 font-semibold hover:text-slate-900 dark:hover:text-slate-100"
                  >
                    <span>Start</span>
                    <ArrowDownUp className="w-2.5 h-2.5" aria-hidden="true" />
                  </button>
                </th>
                <th className="py-2 px-2.5 text-right">
                  <button
                    type="button"
                    onClick={() => handleSort("profit")}
                    className="inline-flex items-center gap-1 font-semibold hover:text-slate-900 dark:hover:text-slate-100 ml-auto"
                  >
                    <span>B&amp;H Profit (Since)</span>
                    <ArrowDownUp className="w-2.5 h-2.5" aria-hidden="true" />
                  </button>
                </th>
                <th className="py-2 px-2.5 text-right">
                  <button
                    type="button"
                    onClick={() => handleSort("returnPct")}
                    className="inline-flex items-center gap-1 font-semibold hover:text-slate-900 dark:hover:text-slate-100 ml-auto"
                  >
                    <span>Return</span>
                    <ArrowDownUp className="w-2.5 h-2.5" aria-hidden="true" />
                  </button>
                </th>
                <th className="py-2 px-2.5 text-right">
                  <button
                    type="button"
                    onClick={() => handleSort("xirrPct")}
                    className="inline-flex items-center gap-1 font-semibold hover:text-slate-900 dark:hover:text-slate-100 ml-auto"
                  >
                    <span>XIRR</span>
                    <ArrowDownUp className="w-2.5 h-2.5" aria-hidden="true" />
                  </button>
                </th>
                <th className="py-2 px-2.5 text-right">
                  <button
                    type="button"
                    onClick={() => handleSort("startYearProfit")}
                    className="inline-flex items-center gap-1 font-semibold hover:text-slate-900 dark:hover:text-slate-100 ml-auto"
                  >
                    <span>Start Year Only</span>
                    <ArrowDownUp className="w-2.5 h-2.5" aria-hidden="true" />
                  </button>
                </th>
                <th className="py-2 px-2.5 text-right">
                  <button
                    type="button"
                    onClick={() => handleSort("delta")}
                    className="inline-flex items-center gap-1 font-semibold hover:text-slate-900 dark:hover:text-slate-100 ml-auto"
                  >
                    <span>Δ vs Active</span>
                    <ArrowDownUp className="w-2.5 h-2.5" aria-hidden="true" />
                  </button>
                </th>
                <th className="py-2 px-2.5 text-right">
                  <button
                    type="button"
                    onClick={() => handleSort("excluded")}
                    className="inline-flex items-center gap-1 font-semibold hover:text-slate-900 dark:hover:text-slate-100 ml-auto"
                  >
                    <span>Cohort / Apply</span>
                    <ArrowDownUp className="w-2.5 h-2.5" aria-hidden="true" />
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              {sortedHorizons.map((h) => {
                const isMatched = activeStartDate === h.requested_start_date;
                const isHighlighted = highlightedId === h.horizon_id;
                const startYear = h.requested_start_date.slice(0, 4);
                const { deltaXirrPp, deltaReturnPp } = computeHorizonDeltas(
                  h,
                  activeXirrPct,
                  activeReturnPct
                );
                return (
                  <tr
                    key={h.horizon_id}
                    ref={(el) => {
                      tableRowRefs.current.set(h.horizon_id, el);
                    }}
                    data-testid={`bh-horizon-row-${h.horizon_id}`}
                    className={`border-b last:border-b-0 border-slate-100 dark:border-slate-800/80 transition-colors ${
                      isHighlighted
                        ? "bg-cyan-50/70 dark:bg-cyan-950/30"
                        : "hover:bg-slate-50/70 dark:hover:bg-slate-900/40"
                    }`}
                  >
                    <td className="py-2 px-2.5 font-mono font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5">
                        <span>{h.horizon_label}</span>
                        {isMatched && (
                          <span className="px-1.5 py-0.2 rounded bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 text-[9px] uppercase">
                            Match
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="py-2 px-2.5 font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      Since {h.effective_start_date ?? h.requested_start_date}
                    </td>
                    <td
                      className={`py-2 px-2.5 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                        h.status !== "ready"
                          ? "text-slate-400"
                          : h.bh_profit > 0
                            ? "text-emerald-600 dark:text-emerald-400"
                            : h.bh_profit < 0
                              ? "text-rose-600 dark:text-rose-400"
                              : "text-slate-900 dark:text-slate-100"
                      }`}
                    >
                      {h.status === "ready" ? (
                        formatFullMoney(h.bh_profit, currencyCode, isMultiCurrency)
                      ) : h.status === "error" ? (
                        <button
                          type="button"
                          onClick={() => onRetryHorizon(h.horizon_id)}
                          className="text-rose-600 dark:text-rose-400 underline inline-flex items-center gap-1"
                        >
                          <RefreshCw className="w-3 h-3" aria-hidden="true" />
                          <span>Retry</span>
                        </button>
                      ) : h.status === "pending" ? (
                        "Loading…"
                      ) : h.status === "zero_entries" ? (
                        "0 entries"
                      ) : (
                        "No history"
                      )}
                    </td>
                    <td className="py-2 px-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {h.total_return_pct !== null
                        ? formatSignedPercent(h.total_return_pct)
                        : "—"}
                    </td>
                    <td className="py-2 px-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {formatXirrCell(h)}
                    </td>
                    <td
                      data-testid={`bh-horizon-row-sy-${h.horizon_id}`}
                      className="py-2 px-2.5 text-right font-mono tabular-nums whitespace-nowrap"
                    >
                      {h.status !== "ready" ? (
                        <span className="text-slate-400">—</span>
                      ) : h.horizon_id === "ytd" ? (
                        <span className="text-slate-400 dark:text-slate-500 italic">
                          Same as YTD
                        </span>
                      ) : typeof h.start_year_entries_count !== "number" ? (
                        <span className="text-slate-400">—</span>
                      ) : h.start_year_entries_count > 0 ? (
                        <div className="leading-tight">
                          <div
                            className={`font-semibold ${
                              h.start_year_bh_profit > 0
                                ? "text-emerald-600 dark:text-emerald-400"
                                : h.start_year_bh_profit < 0
                                  ? "text-rose-600 dark:text-rose-400"
                                  : "text-slate-900 dark:text-slate-100"
                            }`}
                          >
                            {Number.isFinite(h.start_year_bh_profit)
                              ? formatFullMoney(h.start_year_bh_profit, currencyCode, isMultiCurrency)
                              : "—"}
                          </div>
                          <div className="text-[10px] text-slate-400 dark:text-slate-500">
                            {startYear} ·{" "}
                            {h.start_year_return_pct != null &&
                            Number.isFinite(h.start_year_return_pct)
                              ? formatSignedPercent(h.start_year_return_pct)
                              : "—"}{" "}
                            · {h.start_year_entries_count} ent.
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-400 dark:text-slate-500">
                          {startYear} · 0 entries
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                      {deltaXirrPp !== null ? (
                        <div className="leading-tight">
                          <div
                            className={
                              deltaXirrPp > 0
                                ? "text-emerald-600 dark:text-emerald-400"
                                : deltaXirrPp < 0
                                  ? "text-rose-600 dark:text-rose-400"
                                  : "text-slate-500"
                            }
                          >
                            {deltaXirrPp >= 0 ? "+" : ""}
                            {deltaXirrPp.toFixed(1)} pp/yr
                          </div>
                          {deltaReturnPp !== null && (
                            <div className="text-[10px] text-slate-400 dark:text-slate-500">
                              {deltaReturnPp >= 0 ? "+" : ""}
                              {deltaReturnPp.toFixed(1)} pp cum
                            </div>
                          )}
                        </div>
                      ) : deltaReturnPp !== null ? (
                        <span className="text-slate-500 dark:text-slate-400">
                          {deltaReturnPp >= 0 ? "+" : ""}
                          {deltaReturnPp.toFixed(1)} pp
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-2 px-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2 justify-end">
                        {h.excluded_symbols.length > 0 ? (
                          <button
                            type="button"
                            data-testid={`bh-horizon-excl-btn-${h.horizon_id}`}
                            onClick={() => {
                              setExcludedSearch("");
                              setExcludedModalHorizon(h);
                            }}
                            className="font-mono text-[11px] text-amber-700 dark:text-amber-300 hover:underline"
                          >
                            {h.excluded_count} excl.
                          </button>
                        ) : (
                          <span className="font-mono text-[11px] text-slate-400">
                            {h.eligible_count}/{h.market_total_assets}
                          </span>
                        )}
                        <button
                          type="button"
                          disabled={isMatched}
                          data-testid={`bh-horizon-apply-${h.horizon_id}`}
                          onClick={() => onApplyStartDate(h.requested_start_date)}
                          className="min-h-[28px] px-2 rounded border border-cyan-500/60 bg-cyan-50 dark:bg-cyan-950/40 text-cyan-700 dark:text-cyan-300 disabled:opacity-40 disabled:cursor-not-allowed text-[11px] font-medium inline-flex items-center gap-1"
                        >
                          <CalendarCheck2 className="w-3 h-3" aria-hidden="true" />
                          <span>{isMatched ? "Active" : "Apply"}</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Mobile Bottom Sheet */}
      <BuyHoldHorizonSheet
        open={sheetOpen}
        horizons={horizons}
        selectedHorizonId={sheetHorizonId}
        onSelectHorizon={setSheetHorizonId}
        onClose={() => setSheetOpen(false)}
        onApplyStartDate={onApplyStartDate}
        onRetryHorizon={onRetryHorizon}
        onOpenExcluded={(h) => {
          setExcludedSearch("");
          setExcludedModalHorizon(h);
        }}
        activeStartDate={activeStartDate}
        activeXirrPct={activeXirrPct}
        activeReturnPct={activeReturnPct}
        currencyCode={currencyCode}
        isMultiCurrency={isMultiCurrency}
      />

      {/* Searchable Excluded Symbols Modal */}
      {excludedModalHorizon &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
            role="dialog"
            aria-modal="true"
            aria-label={`Excluded symbols for ${excludedModalHorizon.horizon_label}`}
            data-testid="bh-horizon-excluded-modal"
            onClick={() => setExcludedModalHorizon(null)}
          >
            <div
              className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] p-4 space-y-3 shadow-2xl max-h-[80vh] flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Excluded for {excludedModalHorizon.horizon_label}
                  </h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {excludedModalHorizon.excluded_symbols.length} symbol(s) lacked pre-start
                    indicator warmup before {excludedModalHorizon.requested_start_date}.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setExcludedModalHorizon(null)}
                  aria-label="Close excluded symbols modal"
                  className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              <div className="relative">
                <Search
                  className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={excludedSearch}
                  onChange={(e) => setExcludedSearch(e.target.value)}
                  placeholder="Filter excluded symbols…"
                  data-testid="bh-horizon-excluded-search"
                  className="w-full min-h-[36px] pl-8 pr-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="flex-1 overflow-y-auto thin-scrollbar grid grid-cols-3 gap-1.5 content-start">
                {filteredExcludedSymbols.length === 0 ? (
                  <div className="col-span-3 text-center text-xs text-slate-400 py-4">
                    No matching symbols.
                  </div>
                ) : (
                  filteredExcludedSymbols.map((sym) => (
                    <span
                      key={sym}
                      className="px-2 py-1 rounded bg-slate-100 dark:bg-[#101725] border border-slate-200 dark:border-slate-800 font-mono text-[11px] text-slate-700 dark:text-slate-300 truncate text-center"
                    >
                      {sym}
                    </span>
                  ))
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
