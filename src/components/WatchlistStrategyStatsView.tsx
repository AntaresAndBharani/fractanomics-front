import { useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownUp,
  ArrowLeft,
  BarChart3,
  Calendar,
  Download,
  Loader2,
  RefreshCw,
  Search,
  X,
  Zap,
} from "lucide-react";
import { useIsMobile } from "../hooks/useIsMobile";
import { STRATEGIES, getStrategyById } from "../strategies/registry";
import {
  NORM200_PARAM_LIMITS,
  type AssetStrategyStatusCode,
  type Norm200StrategyParams,
  type StrategyId,
} from "../strategies/types";
import type { CatalogInstrument } from "../types/market";
import type { PortfolioWatchlist } from "../types/portfolio";
import type { SharedCandleCache } from "../hooks/useCandleCache";
import { useWatchlistStatsSimulation } from "../hooks/useWatchlistStatsSimulation";
import { useBuyHoldHorizons } from "../hooks/useBuyHoldHorizons";
import { BuyHoldHorizonsSection } from "./BuyHoldHorizonsSection";
import {
  formatAllocationChip,
  formatMoneyInCurrency,
  formatPrice,
  formatSignedChange,
  formatSignedPercent,
} from "../utils/format";
import { downloadWatchlistStatsCsv } from "../utils/watchlistStatsCsv";
import { isValidIsoCalendarDate } from "../utils/portfolioEngine";
import {
  formatIndexDisplayLabel,
  isMarketScopeId,
  type MarketDirectoryItem,
} from "../utils/stockIndices";
import {
  formatWatchlistRuleFilenameTag,
  formatWatchlistRuleShortLabel,
  rankIndexConstituents,
  resolveRuleSymbols,
} from "../utils/watchlistRules";
import {
  aggregateWatchlistStats,
  getAssetVsBuyHoldDelta,
  isEligibleSummary,
  type WatchlistAssetMeta,
  type WatchlistAssetStatSummary,
} from "../utils/watchlistStatsEngine";

const ALL_WATCHLISTS_SCOPE = "__all__";
const STATS_VIRTUALIZE_THRESHOLD = 50;
const MOBILE_CARDS_PAGE_SIZE = 50;
const BUNDLE_RULE_MIN_SYMBOLS = 20;

export type WatchlistStatsSortKey =
  | "symbol"
  | "netPnl"
  | "pnlPct"
  | "winRate"
  | "profitFactor"
  | "maxDd"
  | "trades"
  | "status"
  | "vsBh";

const SORT_OPTIONS: readonly { key: WatchlistStatsSortKey; label: string }[] = [
  { key: "symbol", label: "Asset" },
  { key: "netPnl", label: "Net PnL" },
  { key: "pnlPct", label: "PnL %" },
  { key: "winRate", label: "Win Rate" },
  { key: "profitFactor", label: "Profit Factor" },
  { key: "maxDd", label: "Max DD" },
  { key: "trades", label: "Trades" },
  { key: "status", label: "Open Status" },
  { key: "vsBh", label: "vs B&H" },
];

export interface WatchlistStrategyStatsViewProps {
  watchlists: readonly PortfolioWatchlist[];
  resolvedSymbolsByWatchlistId?: ReadonlyMap<string, readonly string[]>;
  activeWatchlistId: string;
  onSelectWatchlist: (id: string) => void;
  catalog?: readonly CatalogInstrument[];
  marketDirectoryItems?: readonly MarketDirectoryItem[];
  resolveMarketSymbols?: (marketScopeId: string) => readonly string[];
  activeStatsScope?: string | null;
  onSelectStatsScope?: (scopeId: string) => void;
  isMobile?: boolean;
  onOpenMobileRuleIndex?: (indexId: string) => void;
  strategyId: StrategyId;
  strategyEnabled: boolean;
  onSelectStrategy?: (id: StrategyId) => void;
  params: Norm200StrategyParams;
  onUpdateStrategyParams: (patch: Partial<Norm200StrategyParams>) => void;
  getMeta: (symbol: string) => WatchlistAssetMeta;
  /** Optional authoritative lookup returning null before catalog/quote metadata hydrates. */
  resolveMeta?: (symbol: string) => WatchlistAssetMeta | null;
  candleCache: SharedCandleCache;
  refreshTick: number;
  onBackToChart: () => void;
  onInspectSymbol: (symbol: string) => void;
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

function getSortValue(
  row: WatchlistAssetStatSummary,
  key: WatchlistStatsSortKey
): string | number | null {
  if (key === "symbol") return row.symbol;
  if (key === "status") {
    if (row.loading) return "0_loading";
    if (row.error) return "1_error";
    if (row.insufficientHistory) return "2_insufficient";
    return `3_${row.status?.label ?? ""}`;
  }
  if (!isEligibleSummary(row) || !row.kpis) {
    return null;
  }
  const k = row.kpis;
  switch (key) {
    case "netPnl":
      return k.totalNetPnlDollars;
    case "pnlPct":
      return k.returnOnPeakCapitalPct;
    case "winRate":
      return k.closedCohorts > 0 ? k.winRatePct : null;
    case "profitFactor":
      if (k.closedCohorts === 0) return null;
      return k.profitFactor === null ? Number.POSITIVE_INFINITY : k.profitFactor;
    case "maxDd":
      return k.maxDrawdownDollars;
    case "trades":
      return k.totalCohorts;
    case "vsBh":
      return getAssetVsBuyHoldDelta(row);
  }
}

const SKELETON_CARD_LABELS = [
  "Total Net PnL",
  "Avg / Med Cohort",
  "Win Rate",
  "Profit Factor",
  "Max Drawdown",
  "Cohorts & Peak",
  "Buy & Hold Bench",
  "Buy & Hold Profit",
] as const;

export function WatchlistStrategyStatsView({
  watchlists,
  resolvedSymbolsByWatchlistId,
  activeWatchlistId,
  onSelectWatchlist,
  catalog,
  marketDirectoryItems,
  resolveMarketSymbols,
  activeStatsScope = null,
  onSelectStatsScope,
  isMobile: isMobileProp,
  onOpenMobileRuleIndex,
  strategyId,
  strategyEnabled,
  onSelectStrategy,
  params,
  onUpdateStrategyParams,
  getMeta,
  resolveMeta,
  candleCache,
  refreshTick,
  onBackToChart,
  onInspectSymbol,
}: WatchlistStrategyStatsViewProps) {
  const hookIsMobile = useIsMobile();
  const isMobile = isMobileProp ?? hookIsMobile;
  const tableScrollRef = useRef<HTMLDivElement | null>(null);
  const [scopeId, setScopeId] = useState<string>(
    activeStatsScope ?? activeWatchlistId
  );
  const prevActiveStatsScopeRef = useRef<string | null | undefined>(activeStatsScope);
  const [previewFullIndex, setPreviewFullIndex] = useState(false);
  const [excludedSymbols, setExcludedSymbols] = useState<Set<string>>(
    () => new Set()
  );
  const [sortKey, setSortKey] = useState<WatchlistStatsSortKey>("netPnl");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [filterText, setFilterText] = useState("");
  const [mobileVisibleCount, setMobileVisibleCount] = useState(
    MOBILE_CARDS_PAGE_SIZE
  );
  const [editingStartDate, setEditingStartDate] = useState(false);
  const [startDateDraft, setStartDateDraft] = useState(params.startDate ?? "");
  const [editingAlloc, setEditingAlloc] = useState(false);
  const [allocDraft, setAllocDraft] = useState(String(params.allocation));

  useEffect(() => {
    const hadExplicitScope =
      prevActiveStatsScopeRef.current !== null &&
      prevActiveStatsScopeRef.current !== undefined;
    prevActiveStatsScopeRef.current = activeStatsScope;
    if (activeStatsScope) {
      setScopeId(activeStatsScope);
      return;
    }
    if (hadExplicitScope) {
      setScopeId(activeWatchlistId);
      return;
    }
    setScopeId((prev) =>
      prev === ALL_WATCHLISTS_SCOPE || isMarketScopeId(prev)
        ? prev
        : activeWatchlistId
    );
  }, [activeStatsScope, activeWatchlistId]);

  useEffect(() => {
    setStartDateDraft(params.startDate ?? "");
  }, [params.startDate]);

  useEffect(() => {
    setAllocDraft(String(params.allocation));
  }, [params.allocation]);

  const allUniqueSymbols = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const wl of watchlists) {
      const syms = resolvedSymbolsByWatchlistId?.get(wl.id) ?? wl.symbols;
      for (const raw of syms) {
        const sym = raw.trim().toUpperCase();
        if (sym && !seen.has(sym)) {
          seen.add(sym);
          out.push(sym);
        }
      }
    }
    return out;
  }, [watchlists, resolvedSymbolsByWatchlistId]);

  const isMarketScope = isMarketScopeId(scopeId);
  const isIndexScope = scopeId.startsWith("index:");
  const activeIndexId = isIndexScope ? scopeId.slice(6).trim().toUpperCase() : null;

  const activeTargetWatchlist = useMemo(
    () =>
      watchlists.find((wl) => wl.id === activeWatchlistId) ??
      watchlists.find((wl) => wl.isDefault) ??
      watchlists[0] ??
      null,
    [watchlists, activeWatchlistId]
  );

  const activeIndexRule = useMemo(() => {
    if (!isIndexScope || !activeIndexId || !activeTargetWatchlist) return null;
    return (
      activeTargetWatchlist.rules?.find(
        (r) => r.indexId.trim().toUpperCase() === activeIndexId
      ) ?? null
    );
  }, [isIndexScope, activeIndexId, activeTargetWatchlist]);

  const activeRuleSignature = activeIndexRule
    ? `${activeTargetWatchlist?.id ?? ""}|${activeIndexRule.indexId.trim().toUpperCase()}|${activeIndexRule.mode}|${activeIndexRule.value ?? ""}|${activeIndexRule.excludedSymbols
        .map((s) => s.trim().toUpperCase())
        .sort()
        .join(",")}`
    : "";

  useEffect(() => {
    setPreviewFullIndex(false);
  }, [scopeId, activeWatchlistId, activeRuleSignature]);

  useEffect(() => {
    setExcludedSymbols(new Set());
  }, [scopeId, activeRuleSignature, previewFullIndex]);

  useEffect(() => {
    setMobileVisibleCount(MOBILE_CARDS_PAGE_SIZE);
  }, [scopeId, activeRuleSignature, previewFullIndex, filterText, sortKey, sortDir]);

  const assetClassOptions = useMemo(
    () =>
      (marketDirectoryItems ?? []).filter((m) => m.section === "asset_classes"),
    [marketDirectoryItems]
  );

  const stockIndexOptions = useMemo(
    () =>
      (marketDirectoryItems ?? []).filter((m) => m.section === "stocks_by_index"),
    [marketDirectoryItems]
  );

  const matchedMarketItem = useMemo(
    () =>
      isMarketScope
        ? (marketDirectoryItems ?? []).find((m) => m.id === scopeId) ?? null
        : null,
    [isMarketScope, marketDirectoryItems, scopeId]
  );

  const resolvedWatchlist = useMemo(() => {
    if (scopeId === ALL_WATCHLISTS_SCOPE || isMarketScope) return null;
    return (
      watchlists.find((wl) => wl.id === scopeId) ??
      watchlists.find((wl) => wl.id === activeWatchlistId) ??
      watchlists[0] ??
      null
    );
  }, [scopeId, isMarketScope, watchlists, activeWatchlistId]);

  const fullIndexSymbols = useMemo(() => {
    if (!isMarketScope) return [];
    return [...(resolveMarketSymbols?.(scopeId) ?? [])];
  }, [isMarketScope, resolveMarketSymbols, scopeId]);

  const hasCatalog = (catalog?.length ?? 0) > 0;
  const ruleResolution = useMemo(() => {
    if (!isIndexScope || !activeIndexRule || !hasCatalog || !catalog) return null;
    const ranked = rankIndexConstituents(catalog, activeIndexRule.indexId);
    const symbols = resolveRuleSymbols(activeIndexRule, catalog);
    return {
      symbols,
      hasMarketCapData: ranked.hasMarketCapData,
      totalCount: ranked.totalCount,
    };
  }, [isIndexScope, activeIndexRule, hasCatalog, catalog]);

  const isRuleApplied = Boolean(
    isIndexScope && activeIndexRule && !previewFullIndex && ruleResolution !== null
  );
  const isRuleEmpty = Boolean(
    isRuleApplied && fullIndexSymbols.length > 0 && ruleResolution!.symbols.length === 0
  );
  const ruleEmptyReason: "missing_mcap" | "all_excluded" | null = !isRuleEmpty
    ? null
    : !ruleResolution!.hasMarketCapData && activeIndexRule!.mode !== "all"
      ? "missing_mcap"
      : "all_excluded";

  const ruleShortLabel = activeIndexRule
    ? formatWatchlistRuleShortLabel(activeIndexRule)
    : "";
  const ruleFilenameTag =
    isRuleApplied && activeIndexRule
      ? formatWatchlistRuleFilenameTag(activeIndexRule)
      : null;
  const activeRuleMeta =
    isRuleApplied && activeIndexRule && ruleFilenameTag
      ? {
          label: ruleShortLabel,
          tag: ruleFilenameTag,
          watchlistName: activeTargetWatchlist?.name ?? "Watchlist",
          excludedCount: activeIndexRule.excludedSymbols.length,
        }
      : null;

  const scopeSymbols = useMemo(() => {
    if (isMarketScope) {
      if (isRuleApplied && ruleResolution) {
        return ruleResolution.symbols;
      }
      return fullIndexSymbols;
    }
    if (scopeId === ALL_WATCHLISTS_SCOPE) return allUniqueSymbols;
    if (!resolvedWatchlist) return [];
    const syms =
      resolvedSymbolsByWatchlistId?.get(resolvedWatchlist.id) ??
      resolvedWatchlist.symbols;
    return [...syms];
  }, [
    isMarketScope,
    isRuleApplied,
    ruleResolution,
    fullIndexSymbols,
    scopeId,
    allUniqueSymbols,
    resolvedWatchlist,
    resolvedSymbolsByWatchlistId,
  ]);

  const fallbackMarketLabel = useMemo(() => {
    if (!isMarketScope) return "";
    if (scopeId.startsWith("index:")) {
      return formatIndexDisplayLabel(scopeId.slice(6));
    }
    return scopeId.slice(4).replace(/_/g, " ").toUpperCase();
  }, [isMarketScope, scopeId]);

  const scopeLabel = useMemo(() => {
    if (isMarketScope) {
      const name = matchedMarketItem?.fullLabel ?? fallbackMarketLabel;
      if (isRuleApplied) {
        return `${name} · ${ruleShortLabel} (${scopeSymbols.length}/${fullIndexSymbols.length})`;
      }
      return `${name} (${scopeSymbols.length})`;
    }
    if (scopeId === ALL_WATCHLISTS_SCOPE) {
      return `All Watchlists (${allUniqueSymbols.length} unique)`;
    }
    return resolvedWatchlist
      ? `${resolvedWatchlist.name} (${scopeSymbols.length})`
      : "Watchlist (0)";
  }, [
    isMarketScope,
    isRuleApplied,
    ruleShortLabel,
    matchedMarketItem,
    fallbackMarketLabel,
    scopeSymbols.length,
    fullIndexSymbols.length,
    scopeId,
    allUniqueSymbols.length,
    resolvedWatchlist,
  ]);

  const bundleScopes = useMemo<string[]>(() => {
    if (isMarketScope) {
      if (isRuleApplied && scopeSymbols.length < BUNDLE_RULE_MIN_SYMBOLS) {
        return [];
      }
      return [scopeId];
    }
    const seen = new Set<string>();
    const out: string[] = [];
    const targetWatchlists =
      scopeId === ALL_WATCHLISTS_SCOPE
        ? watchlists
        : resolvedWatchlist
          ? [resolvedWatchlist]
          : [];
    for (const wl of targetWatchlists) {
      for (const rule of wl.rules ?? []) {
        const cleanIdx = rule.indexId.trim().toUpperCase();
        if (!cleanIdx) continue;
        const scope = `index:${cleanIdx}`;
        if (!seen.has(scope)) {
          seen.add(scope);
          out.push(scope);
        }
      }
    }
    return out;
  }, [isMarketScope, isRuleApplied, scopeSymbols.length, scopeId, watchlists, resolvedWatchlist]);

  const strategyDef = getStrategyById(strategyId);
  const strategyLabel = strategyDef?.shortName ?? "Norm200 ±1σ";

  const {
    orderedSummaries,
    progress,
    scanStage,
    cacheMeta,
    retryFailed,
    refreshScope,
  } = useWatchlistStatsSimulation({
    enabled: true,
    strategyId,
    params,
    symbols: scopeSymbols,
    getMeta,
    refreshTick,
    candleCache,
    bundleScopes,
  });

  const hydratedSummaries = useMemo(() => {
    if (!resolveMeta) return orderedSummaries;
    return orderedSummaries.map((s) => {
      const live = resolveMeta(s.symbol);
      if (!live) return s;
      const liveCcy = (live.currency || "USD").trim().toUpperCase() || "USD";
      const liveName = live.name || s.name;
      const liveDecimals = live.decimals ?? s.decimals;
      if (
        liveCcy === s.currency &&
        liveName === s.name &&
        liveDecimals === s.decimals
      ) {
        return s;
      }
      return {
        ...s,
        name: liveName,
        currency: liveCcy,
        decimals: liveDecimals,
      };
    });
  }, [orderedSummaries, resolveMeta]);

  const globalStats = useMemo(
    () =>
      aggregateWatchlistStats(
        hydratedSummaries,
        excludedSymbols,
        params.allocation
      ),
    [hydratedSummaries, excludedSymbols, params.allocation]
  );

  const horizonsState = useBuyHoldHorizons({
    enabled: scopeSymbols.length > 0 && !isRuleEmpty,
    strategyId,
    scopeKind: isMarketScope ? "market" : "watchlist",
    scopeId,
    symbols: scopeSymbols,
    excludedSymbols,
    params,
    refreshTick,
    referenceEndDate: globalStats.latestDateIso,
  });

  const universeExcludedCount = useMemo(() => {
    let count = 0;
    for (const sym of scopeSymbols) {
      if (excludedSymbols.has(sym)) count += 1;
    }
    return count;
  }, [scopeSymbols, excludedSymbols]);

  const filteredAndSortedRows = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    const filtered = q
      ? hydratedSummaries.filter(
          (r) =>
            r.symbol.toLowerCase().includes(q) ||
            r.name.toLowerCase().includes(q)
        )
      : hydratedSummaries;

    return [...filtered].sort((a, b) => {
      const av = getSortValue(a, sortKey);
      const bv = getSortValue(b, sortKey);
      if (av === null && bv === null) return a.symbol.localeCompare(b.symbol);
      if (av === null) return 1;
      if (bv === null) return -1;
      if (typeof av === "string" && typeof bv === "string") {
        return sortDir === "asc" ? av.localeCompare(bv) : bv.localeCompare(av);
      }
      if (av === bv) return a.symbol.localeCompare(b.symbol);
      const diff = (av as number) - (bv as number);
      return sortDir === "asc" ? diff : -diff;
    });
  }, [hydratedSummaries, filterText, sortKey, sortDir]);

  const isMultiCurrency = globalStats.isMultiCurrency;
  const summaryCurrency = isMultiCurrency ? "NOM" : globalStats.displayCurrency;
  const formatGlobalMoney = (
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
  const formatGlobalChip = (val: number) =>
    isMultiCurrency
      ? `${val.toLocaleString("en-US")} nom`
      : formatAllocationChip(val, summaryCurrency);

  const shouldVirtualize = !isMobile && filteredAndSortedRows.length > STATS_VIRTUALIZE_THRESHOLD;
  const rowVirtualizer = useVirtualizer({
    count: shouldVirtualize ? filteredAndSortedRows.length : 0,
    getScrollElement: () => tableScrollRef.current,
    estimateSize: () => 48,
    overscan: 10,
  });

  const handleSort = (key: WatchlistStatsSortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === "desc" ? "asc" : "desc"));
    } else {
      setSortKey(key);
      setSortDir(key === "symbol" || key === "status" ? "asc" : "desc");
    }
  };

  const handleScopeChange = (nextId: string) => {
    setScopeId(nextId);
    onSelectStatsScope?.(nextId);
    if (nextId !== ALL_WATCHLISTS_SCOPE && !isMarketScopeId(nextId)) {
      onSelectWatchlist(nextId);
    }
  };

  const toggleSymbol = (symbol: string) => {
    setExcludedSymbols((prev) => {
      const next = new Set(prev);
      if (next.has(symbol)) next.delete(symbol);
      else next.add(symbol);
      return next;
    });
  };

  const handleSelectAll = () => setExcludedSymbols(new Set());
  const handleDeselectAll = () => {
    const next = new Set<string>();
    // Keep the exact scope symbol casing: row checkboxes and universeExcludedCount
    // look symbols up verbatim; useBuyHoldHorizons normalizes case for the API itself.
    for (const sym of scopeSymbols) {
      if (sym.trim()) next.add(sym);
    }
    setExcludedSymbols(next);
  };

  const commitStartDate = () => {
    const trimmed = startDateDraft.trim();
    if (!trimmed) {
      onUpdateStrategyParams({ startDate: null });
    } else if (isValidIsoCalendarDate(trimmed)) {
      onUpdateStrategyParams({ startDate: trimmed });
    } else {
      setStartDateDraft(params.startDate ?? "");
    }
    setEditingStartDate(false);
  };

  const commitAlloc = () => {
    const num = Number(allocDraft);
    if (Number.isFinite(num)) {
      const clamped = Math.min(
        NORM200_PARAM_LIMITS.allocation.max,
        Math.max(NORM200_PARAM_LIMITS.allocation.min, num)
      );
      onUpdateStrategyParams({ allocation: clamped });
      setAllocDraft(String(clamped));
    } else {
      setAllocDraft(String(params.allocation));
    }
    setEditingAlloc(false);
  };

  const handleExportCsv = () => {
    downloadWatchlistStatsCsv({
      scopeLabel,
      scopeKind: isMarketScope ? "market" : "watchlist",
      activeRuleMeta,
      strategyId,
      strategyLabel,
      params,
      globalStats,
      rows: filteredAndSortedRows,
      excludedSymbols,
    });
  };

  const pctProgress =
    progress.total > 0
      ? Math.min(100, Math.round((progress.scanned / progress.total) * 100))
      : 0;
  const showInitialSkeleton =
    progress.scanning && globalStats.eligibleCount === 0 && scopeSymbols.length > 0;
  const hasAnySymbols = scopeSymbols.length > 0;
  const hasGlobalTrades = globalStats.totalCohorts > 0;
  const globalPnlTone =
    globalStats.totalNetPnlDollars > 0
      ? "text-emerald-600 dark:text-emerald-400"
      : globalStats.totalNetPnlDollars < 0
        ? "text-rose-600 dark:text-rose-400"
        : "text-slate-900 dark:text-slate-100";

  const renderSortButton = (
    key: WatchlistStatsSortKey,
    label: string,
    alignRight = false
  ) => {
    const active = sortKey === key;
    return (
      <button
        type="button"
        onClick={() => handleSort(key)}
        data-testid={`watchlist-stats-sort-${key}`}
        className={`inline-flex items-center gap-1 font-semibold uppercase tracking-wide text-[10px] hover:text-slate-900 dark:hover:text-slate-100 transition-colors ${
          alignRight ? "ml-auto" : ""
        } ${
          active
            ? "text-cyan-700 dark:text-cyan-400"
            : "text-slate-500 dark:text-slate-400"
        }`}
      >
        <span>{label}</span>
        <ArrowDownUp className="w-3 h-3 shrink-0" aria-hidden="true" />
      </button>
    );
  };

  const hasMarketDirectory = (marketDirectoryItems?.length ?? 0) > 0;
  const selectValue = isMarketScope
    ? scopeId
    : scopeId === ALL_WATCHLISTS_SCOPE
      ? ALL_WATCHLISTS_SCOPE
      : (resolvedWatchlist?.id ?? "");

  return (
    <section
      aria-label={isMarketScope ? "Market Strategy Stats" : "Watchlist Strategy Stats"}
      data-testid="watchlist-stats-view"
      className="min-w-0 space-y-4"
    >
      {/* Header & Strategy Controls */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131b2b] px-3 md:px-4 py-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <button
              type="button"
              data-testid="watchlist-stats-back-btn"
              onClick={onBackToChart}
              className="min-h-[44px] md:min-h-[36px] px-3 md:px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#101725] text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-cyan-500 inline-flex items-center gap-1 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Chart</span>
            </button>
            <div className="w-8 h-8 rounded-lg bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-600 dark:text-cyan-400 shrink-0">
              <BarChart3 className="w-4 h-4" aria-hidden="true" />
            </div>
            <h1 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {isMarketScope ? "Market Strategy Stats" : "Watchlist Strategy Stats"}
            </h1>
            <select
              data-testid="watchlist-stats-scope-select"
              aria-label={
                hasMarketDirectory
                  ? "Select watchlist or market scope"
                  : "Select watchlist scope"
              }
              value={selectValue}
              onChange={(e) => handleScopeChange(e.target.value)}
              className="min-h-[44px] md:min-h-[36px] max-w-full min-w-0 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#101725] text-base md:text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:border-cyan-500"
            >
              {hasMarketDirectory ? (
                <>
                  <optgroup label="Watchlists">
                    {watchlists.map((wl) => {
                      const count =
                        resolvedSymbolsByWatchlistId?.get(wl.id)?.length ??
                        wl.symbols.length;
                      return (
                        <option key={wl.id} value={wl.id}>
                          {wl.name} ({count})
                        </option>
                      );
                    })}
                    {watchlists.length > 0 && (
                      <option value={ALL_WATCHLISTS_SCOPE}>
                        All Watchlists ({allUniqueSymbols.length} unique)
                      </option>
                    )}
                  </optgroup>
                  {assetClassOptions.length > 0 && (
                    <optgroup label="Asset Classes">
                      {assetClassOptions.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.fullLabel} ({item.count})
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {stockIndexOptions.length > 0 && (
                    <optgroup label="Stocks by Index">
                      {stockIndexOptions.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.id === scopeId && isRuleApplied
                            ? `${item.fullLabel} (${scopeSymbols.length}/${item.count})`
                            : `${item.fullLabel} (${item.count})`}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {isMarketScope && !matchedMarketItem && (
                    <option value={scopeId}>
                      {fallbackMarketLabel} ({scopeSymbols.length})
                    </option>
                  )}
                </>
              ) : (
                <>
                  {watchlists.map((wl) => {
                    const count =
                      resolvedSymbolsByWatchlistId?.get(wl.id)?.length ??
                      wl.symbols.length;
                    return (
                      <option key={wl.id} value={wl.id}>
                        {wl.name} ({count})
                      </option>
                    );
                  })}
                  {watchlists.length > 0 && (
                    <option value={ALL_WATCHLISTS_SCOPE}>
                      All Watchlists ({allUniqueSymbols.length} unique)
                    </option>
                  )}
                  {isMarketScope && (
                    <option value={scopeId}>
                      {fallbackMarketLabel} ({scopeSymbols.length})
                    </option>
                  )}
                </>
              )}
            </select>
            {isIndexScope && activeIndexRule && activeIndexId && (
              <div
                data-testid="watchlist-stats-live-rule-pill"
                className={`inline-flex flex-wrap items-center rounded-lg border text-xs overflow-hidden max-w-full ${
                  previewFullIndex
                    ? "border-amber-400/70 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300"
                    : "border-cyan-500/60 bg-cyan-50 dark:bg-cyan-950/35 text-cyan-700 dark:text-cyan-300"
                }`}
              >
                {isMobile && onOpenMobileRuleIndex ? (
                  <button
                    type="button"
                    data-testid="watchlist-stats-live-rule-edit-btn"
                    onClick={() => onOpenMobileRuleIndex(activeIndexId)}
                    aria-label={`Edit ${activeIndexId} live rule in Markets sheet`}
                    title={`Tap to adjust ${activeIndexId} live rule in ${activeTargetWatchlist?.name ?? "Watchlist"}`}
                    className="min-h-[44px] md:min-h-[32px] px-2.5 py-1 inline-flex items-center gap-1.5 font-medium hover:opacity-85 transition-opacity min-w-0"
                  >
                    <Zap className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span className="truncate">
                      {previewFullIndex
                        ? `Full Index (${fullIndexSymbols.length})`
                        : `${ruleShortLabel} (${scopeSymbols.length}/${fullIndexSymbols.length})`}
                      {" · "}
                      {activeTargetWatchlist?.name ?? "Watchlist"}
                    </span>
                    {!previewFullIndex && activeIndexRule.excludedSymbols.length > 0 && (
                      <span className="font-mono text-[10px] opacity-80 shrink-0">
                        (-{activeIndexRule.excludedSymbols.length})
                      </span>
                    )}
                  </button>
                ) : (
                  <span
                    title={
                      previewFullIndex
                        ? `Temporarily previewing Full Index. ${activeTargetWatchlist?.name ?? "Watchlist"} Live Rule (${ruleShortLabel}) is unchanged.`
                        : `Driven by ${activeTargetWatchlist?.name ?? "Watchlist"} Live Rule (${ruleShortLabel}) in the left sidebar`
                    }
                    className="min-h-[32px] px-2.5 py-1 inline-flex items-center gap-1.5 font-medium min-w-0"
                  >
                    <Zap className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span className="truncate">
                      {previewFullIndex
                        ? `Full Index (${fullIndexSymbols.length})`
                        : `${ruleShortLabel} (${scopeSymbols.length}/${fullIndexSymbols.length})`}
                      {" · "}
                      {activeTargetWatchlist?.name ?? "Watchlist"}
                    </span>
                    {!previewFullIndex && activeIndexRule.excludedSymbols.length > 0 && (
                      <span className="font-mono text-[10px] opacity-80 shrink-0">
                        (-{activeIndexRule.excludedSymbols.length})
                      </span>
                    )}
                  </span>
                )}
                <button
                  type="button"
                  data-testid="watchlist-stats-full-index-toggle"
                  aria-pressed={previewFullIndex}
                  onClick={() => setPreviewFullIndex((prev) => !prev)}
                  className={`min-h-[44px] md:min-h-[32px] px-2.5 py-1 border-l font-semibold whitespace-nowrap transition-opacity hover:opacity-85 ${
                    previewFullIndex
                      ? "border-amber-400/50 dark:border-amber-700/70"
                      : "border-cyan-500/40 dark:border-cyan-700/70"
                  }`}
                >
                  {previewFullIndex ? `Apply ${ruleShortLabel}` : "Full Index"}
                </button>
              </div>
            )}
            {isMultiCurrency && (
              <span
                data-testid="watchlist-stats-fx-badge"
                title="Cross-currency watchlists aggregate nominal units without live FX conversion; use return % and win rate for cross-currency comparisons."
                className="px-2 py-0.5 rounded-full bg-cyan-500/10 border border-cyan-500/40 font-mono text-[10px] font-semibold text-cyan-700 dark:text-cyan-300"
              >
                NOMINAL • FX-HEDGED
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 min-w-0 max-w-full">
            {onSelectStrategy ? (
              <div
                role="group"
                aria-label="Stats strategy selector"
                data-testid="watchlist-stats-strategy-switcher"
                className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100/80 dark:bg-[#0b0f17] p-0.5"
              >
                {STRATEGIES.map((s) => {
                  const active = s.id === strategyId;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onSelectStrategy(s.id)}
                      className={`min-h-[28px] px-2.5 py-0.5 rounded-md text-xs font-medium transition-colors ${
                        active
                          ? "bg-blue-600 text-white shadow-sm"
                          : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                      }`}
                    >
                      {s.shortName}
                    </button>
                  );
                })}
              </div>
            ) : (
              <span
                title={
                  strategyEnabled
                    ? `Active Terminal strategy: ${strategyLabel}`
                    : `Evaluating ${strategyLabel} for watchlist stats without turning on chart overlays`
                }
                className="min-h-[32px] px-2.5 py-1 rounded-lg border border-cyan-500/60 bg-cyan-50 dark:bg-cyan-950/40 text-xs font-medium text-cyan-700 dark:text-cyan-300 inline-flex items-center gap-1.5"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-cyan-500" aria-hidden="true" />
                <span>{strategyLabel}</span>
              </span>
            )}

            {/* Editable Start Date */}
            {editingStartDate ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  commitStartDate();
                }}
                className="inline-flex items-center gap-1"
              >
                <input
                  type="date"
                  aria-label="Start date"
                  data-testid="watchlist-stats-start-input"
                  value={startDateDraft}
                  onChange={(e) => setStartDateDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      e.preventDefault();
                      setStartDateDraft(params.startDate ?? "");
                      setEditingStartDate(false);
                    }
                  }}
                  onBlur={commitStartDate}
                  autoFocus
                  className="min-h-[44px] md:min-h-0 px-2 py-1 rounded-lg border border-cyan-500 bg-white dark:bg-[#0b0f17] font-mono text-base md:text-xs text-slate-900 dark:text-slate-100"
                />
              </form>
            ) : (
              <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#101725] max-w-full">
                <button
                  type="button"
                  data-testid="watchlist-stats-start-btn"
                  onClick={() => setEditingStartDate(true)}
                  className="min-h-[44px] md:min-h-[32px] px-2.5 py-1 text-xs font-mono text-slate-700 dark:text-slate-200 hover:text-cyan-700 dark:hover:text-cyan-300 inline-flex items-center gap-1 min-w-0"
                >
                  <Calendar className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />
                  <span className="truncate">
                    Start: {params.startDate ?? "All history"}
                    {globalStats.latestDateIso ? ` → ${globalStats.latestDateIso}` : ""}
                  </span>
                </button>
                {params.startDate && (
                  <button
                    type="button"
                    aria-label="Clear start date"
                    data-testid="watchlist-stats-start-clear"
                    onClick={() => onUpdateStrategyParams({ startDate: null })}
                    className="min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0 px-1.5 py-1 flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 border-l border-slate-200 dark:border-slate-700 shrink-0"
                  >
                    <X className="w-3 h-3" aria-hidden="true" />
                  </button>
                )}
              </div>
            )}

            {/* Editable Buy/Trade Allocation */}
            {editingAlloc ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  commitAlloc();
                }}
                className="inline-flex items-center"
              >
                <input
                  type="number"
                  aria-label="Buy per trade"
                  data-testid="watchlist-stats-alloc-input"
                  min={NORM200_PARAM_LIMITS.allocation.min}
                  max={NORM200_PARAM_LIMITS.allocation.max}
                  step={NORM200_PARAM_LIMITS.allocation.step}
                  value={allocDraft}
                  onChange={(e) => setAllocDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      e.preventDefault();
                      setAllocDraft(String(params.allocation));
                      setEditingAlloc(false);
                    }
                  }}
                  onBlur={commitAlloc}
                  autoFocus
                  className="w-28 md:w-24 min-h-[44px] md:min-h-0 px-2 py-1 rounded-lg border border-cyan-500 bg-white dark:bg-[#0b0f17] font-mono text-base md:text-xs text-slate-900 dark:text-slate-100"
                />
              </form>
            ) : (
              <button
                type="button"
                data-testid="watchlist-stats-alloc-btn"
                onClick={() => setEditingAlloc(true)}
                className="min-h-[44px] md:min-h-[32px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#101725] text-xs font-mono text-slate-700 dark:text-slate-200 hover:border-cyan-500 transition-colors"
              >
                Buy/Trade: {formatGlobalChip(params.allocation)}
              </button>
            )}

            <button
              type="button"
              data-testid="watchlist-stats-export-csv"
              disabled={orderedSummaries.length === 0}
              onClick={handleExportCsv}
              className="min-h-[44px] md:min-h-[32px] px-3 md:px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#101725] text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-cyan-500 disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-1 transition-colors"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Export CSV</span>
            </button>

            {scopeSymbols.length > 0 && !progress.scanning && (
              <div
                data-testid="watchlist-stats-cache-pill"
                className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#101725] text-xs font-mono"
              >
                {cacheMeta.source !== "none" && cacheMeta.asOfUtcDate && (
                  <span
                    title={
                      cacheMeta.bundleFallback
                        ? "Loaded via per-symbol fallback because the market bundle endpoint was unavailable."
                        : cacheMeta.source === "memory"
                          ? "Instant hit from session memory cache (auto-refreshes after daily 02:00 UTC sync)."
                          : cacheMeta.source === "indexeddb"
                            ? "Loaded from browser IndexedDB cache (persists across reloads until 02:00 UTC sync)."
                            : "Freshly downloaded and cached locally for instant repeat visits."
                    }
                    className={`px-2 py-1 inline-flex items-center gap-1.5 ${
                      cacheMeta.bundleFallback
                        ? "text-amber-700 dark:text-amber-300"
                        : cacheMeta.source === "memory" || cacheMeta.source === "indexeddb"
                          ? "text-emerald-700 dark:text-emerald-300"
                          : "text-slate-600 dark:text-slate-300"
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        cacheMeta.bundleFallback
                          ? "bg-amber-500"
                          : cacheMeta.source === "memory" || cacheMeta.source === "indexeddb"
                            ? "bg-emerald-500"
                            : "bg-cyan-500"
                      }`}
                      aria-hidden="true"
                    />
                    <span>
                      {cacheMeta.source === "memory" || cacheMeta.source === "indexeddb"
                        ? `Cached · ${cacheMeta.asOfUtcDate}`
                        : `Synced · ${cacheMeta.asOfUtcDate}`}
                    </span>
                  </span>
                )}
                <button
                  type="button"
                  data-testid="watchlist-stats-refresh-btn"
                  aria-label="Refresh active market stats"
                  title="Clear cache and recalculate only this active market/watchlist (other cached markets are preserved)"
                  onClick={refreshScope}
                  className={`min-h-[44px] md:min-h-[32px] px-2.5 py-1 text-slate-700 dark:text-slate-200 hover:text-cyan-700 dark:hover:text-cyan-300 inline-flex items-center gap-1 transition-colors ${
                    cacheMeta.source !== "none" && cacheMeta.asOfUtcDate
                      ? "border-l border-slate-200 dark:border-slate-700"
                      : ""
                  }`}
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline font-sans font-medium">Refresh</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Progress Banner */}
      {progress.scanning && (
        <div
          data-testid="watchlist-stats-progress"
          className="rounded-xl border border-cyan-500/40 bg-cyan-50/70 dark:bg-cyan-950/30 p-3 space-y-2"
        >
          <div className="flex flex-wrap items-center justify-between text-xs gap-x-2 gap-y-1 min-w-0">
            <span className="inline-flex items-center gap-1.5 font-medium text-cyan-800 dark:text-cyan-300 min-w-0">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
              <span>
                {scanStage === "downloading_bundle"
                  ? "Downloading market candle bundle…"
                  : scanStage === "recomputing"
                    ? "Recomputing stats from cached candles…"
                    : isMarketScope
                      ? "Scanning market strategy history…"
                      : "Scanning watchlist strategy history…"}
              </span>
            </span>
            <span className="font-mono tabular-nums text-cyan-700 dark:text-cyan-300 shrink-0">
              {progress.scanned} / {progress.total} assets ({pctProgress}%)
            </span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-cyan-200/70 dark:bg-cyan-950 overflow-hidden">
            <div
              className="h-full bg-cyan-500 transition-all duration-150"
              style={{ width: `${pctProgress}%` }}
            />
          </div>
        </div>
      )}

      {/* Error Banner */}
      {globalStats.errorCount > 0 && (
        <div
          role="alert"
          data-testid="watchlist-stats-error-banner"
          className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
        >
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <AlertCircle
              className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div className="min-w-0">
              <div className="font-semibold text-rose-700 dark:text-rose-300">
                Failed to load strategy history for {globalStats.errorCount} of{" "}
                {orderedSummaries.length} assets
              </div>
              <div className="text-rose-600/90 dark:text-rose-400/90">
                Showing pooled results for the remaining eligible assets.
              </div>
            </div>
          </div>
          <button
            type="button"
            data-testid="watchlist-stats-retry-btn"
            onClick={retryFailed}
            className="min-h-[44px] md:min-h-[32px] px-3 md:px-2.5 py-1 rounded-lg border border-rose-400 dark:border-rose-700 bg-white dark:bg-[#131b2b] text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/50 inline-flex items-center gap-1 transition-colors shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Retry failed ({globalStats.errorCount})</span>
          </button>
        </div>
      )}

      {isRuleEmpty ? (
        <div
          data-testid="watchlist-stats-rule-empty-state"
          className="rounded-xl border border-dashed border-amber-400/70 dark:border-amber-700/70 bg-white dark:bg-[#131b2b] p-6 md:p-8 text-center space-y-3"
        >
          <div className="inline-flex items-center justify-center w-10 h-10 rounded-full border border-amber-400/70 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 mx-auto">
            <Zap className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              0 assets matched by Live Rule ({ruleShortLabel} · {activeTargetWatchlist?.name ?? "Watchlist"})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {ruleEmptyReason === "missing_mcap"
                ? `${activeIndexId ?? "This index"} has no Market Cap data available to evaluate ${ruleShortLabel}. Switch the rule to All or preview the full index.`
                : `All constituents in ${activeIndexId ?? "this index"} ${ruleShortLabel} are excluded from the rule (${activeIndexRule?.excludedSymbols.length ?? 0} excluded). Multi-Horizon requests are skipped.`}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              data-testid="watchlist-stats-rule-empty-preview-btn"
              onClick={() => setPreviewFullIndex(true)}
              className="min-h-[44px] md:min-h-[36px] px-4 rounded-lg border border-cyan-500/60 bg-cyan-50 dark:bg-cyan-950/40 text-xs font-semibold text-cyan-700 dark:text-cyan-300 hover:bg-cyan-100 dark:hover:bg-cyan-950/70 transition-colors"
            >
              Preview Full Index ({fullIndexSymbols.length} assets)
            </button>
            {isMobile && onOpenMobileRuleIndex && activeIndexId && (
              <button
                type="button"
                data-testid="watchlist-stats-rule-empty-edit-btn"
                onClick={() => onOpenMobileRuleIndex(activeIndexId)}
                className="min-h-[44px] px-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#101725] text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-cyan-500 transition-colors"
              >
                Edit Live Rule
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Insufficient History Banner */}
          {globalStats.insufficientCount > 0 && (
            <div
              data-testid="watchlist-stats-insufficient-banner"
              className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 px-3.5 py-2 flex items-center gap-2 text-xs text-amber-800 dark:text-amber-300"
            >
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                {globalStats.insufficientCount}{" "}
                {globalStats.insufficientCount === 1 ? "asset" : "assets"} excluded
                from global metrics due to insufficient 1D history.
              </span>
            </div>
          )}

          {/* Global Summary 8 KPI Cards */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#101725] p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                Global Pooled Performance{" "}
                <span className="font-mono font-normal normal-case text-slate-500 dark:text-slate-400">
                  ({globalStats.includedCount} of {globalStats.eligibleCount} eligible assets
                  {isRuleApplied ? ` · ${ruleShortLabel} of ${fullIndexSymbols.length}` : ""})
                </span>
              </h2>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Pooled trades • Date-aligned equity curve
          </span>
        </div>

        <div
          data-testid="watchlist-stats-kpi-strip"
          className="grid grid-cols-2 md:grid-cols-4 gap-2"
        >
          {showInitialSkeleton ? (
            SKELETON_CARD_LABELS.map((label) => (
              <div
                key={label}
                className="p-2 min-w-0 rounded-lg bg-white dark:bg-[#131b2b] border border-slate-200 dark:border-slate-800 space-y-1.5"
              >
                <div className="text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  {label}
                </div>
                <div className="h-4 w-20 rounded bg-slate-200 dark:bg-slate-700 animate-pulse" />
                <div className="h-3 w-28 max-w-full rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
              </div>
            ))
          ) : (
            <>
              <div className="p-2 min-w-0 rounded-lg bg-white dark:bg-[#131b2b] border border-slate-200 dark:border-slate-800">
                <div className="text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Total Net PnL
                </div>
                <div
                  data-testid="watchlist-kpi-net-pnl"
                  className={`text-sm font-mono font-bold tabular-nums break-words ${
                    globalStats.includedCount === 0
                      ? "text-slate-400 dark:text-slate-500"
                      : globalPnlTone
                  }`}
                >
                  {globalStats.includedCount === 0
                    ? "—"
                    : formatGlobalMoney(globalStats.totalNetPnlDollars, {
                        signed: true,
                      })}
                </div>
                <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400 break-words">
                  {globalStats.includedCount === 0
                    ? "No assets included"
                    : `${formatSignedPercent(globalStats.returnOnPeakCapitalPct)} peak cap`}
                </div>
              </div>

              <div className="p-2 min-w-0 rounded-lg bg-white dark:bg-[#131b2b] border border-slate-200 dark:border-slate-800">
                <div className="text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Avg / Med Cohort
                </div>
                <div className="text-sm font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 break-words">
                  {!hasGlobalTrades
                    ? "—"
                    : formatSignedPercent(globalStats.avgCohortReturnPct)}
                </div>
                <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400 break-words">
                  Med:{" "}
                  {!hasGlobalTrades
                    ? "—"
                    : formatSignedPercent(globalStats.medianCohortReturnPct)}
                </div>
              </div>

              <div className="p-2 min-w-0 rounded-lg bg-white dark:bg-[#131b2b] border border-slate-200 dark:border-slate-800">
                <div className="text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Win Rate
                </div>
                <div className="text-sm font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {globalStats.closedCohorts === 0
                    ? "—"
                    : `${globalStats.winRatePct.toFixed(1)}%`}
                </div>
                <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400 break-words">
                  {globalStats.tpExitCount}TP • {globalStats.timeStopCount}TS •{" "}
                  {globalStats.initialSlCount}SL
                </div>
              </div>

              <div className="p-2 min-w-0 rounded-lg bg-white dark:bg-[#131b2b] border border-slate-200 dark:border-slate-800">
                <div className="text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Profit Factor
                </div>
                <div className="text-sm font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {globalStats.closedCohorts === 0
                    ? "—"
                    : globalStats.profitFactor === null
                      ? "∞"
                      : globalStats.profitFactor.toFixed(2)}
                </div>
                <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400 break-words">
                  Fees: {formatGlobalMoney(globalStats.totalFeesDollars)}
                </div>
              </div>

              <div className="p-2 min-w-0 rounded-lg bg-white dark:bg-[#131b2b] border border-slate-200 dark:border-slate-800">
                <div className="text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Max Drawdown
                </div>
                <div className="text-sm font-mono font-semibold tabular-nums text-rose-600 dark:text-rose-400 break-words">
                  {!hasGlobalTrades
                    ? "—"
                    : globalStats.maxDrawdownDollars < 0
                      ? formatGlobalMoney(globalStats.maxDrawdownDollars, {
                          signed: true,
                        })
                      : formatGlobalMoney(0)}
                </div>
                <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400 break-words">
                  {globalStats.maxDrawdownPctOfPeakCapital < 0
                    ? `-${Math.abs(globalStats.maxDrawdownPctOfPeakCapital).toFixed(1)}%`
                    : "0.0%"}{" "}
                  peak • Exp {globalStats.exposurePct.toFixed(1)}%
                </div>
              </div>

              <div className="p-2 min-w-0 rounded-lg bg-white dark:bg-[#131b2b] border border-slate-200 dark:border-slate-800">
                <div className="text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Cohorts &amp; Peak
                </div>
                <div className="text-sm font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {globalStats.totalCohorts} trades
                </div>
                <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400 break-words">
                  Peak ×{globalStats.maxConcurrentCohorts} (
                  {formatGlobalChip(globalStats.peakCapitalDeployed)}) •{" "}
                  {globalStats.openCohorts} open
                </div>
              </div>

              <div className="p-2 min-w-0 rounded-lg bg-white dark:bg-[#131b2b] border border-slate-200 dark:border-slate-800">
                <div className="text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Buy &amp; Hold Bench
                </div>
                <div className="text-sm font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 break-words">
                  {globalStats.buyHoldBench.available
                    ? formatGlobalMoney(globalStats.buyHoldBench.netPnlDollars, {
                        signed: true,
                      })
                    : "N/A"}
                </div>
                <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400 break-words">
                  {globalStats.buyHoldBench.available
                    ? `${formatSignedPercent(globalStats.buyHoldBench.returnPct)} (Peak Basis)`
                    : "Same dates & peak cap"}
                </div>
              </div>

              <div className="p-2 min-w-0 rounded-lg bg-white dark:bg-[#131b2b] border border-slate-200 dark:border-slate-800">
                <div className="text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Buy &amp; Hold Profit
                </div>
                <div
                  className={`text-sm font-mono font-bold tabular-nums break-words ${
                    !globalStats.buyHoldProfit.available
                      ? "text-slate-900 dark:text-slate-100"
                      : globalStats.buyHoldProfit.netPnlDollars > 0
                        ? "text-emerald-600 dark:text-emerald-400"
                        : globalStats.buyHoldProfit.netPnlDollars < 0
                          ? "text-rose-600 dark:text-rose-400"
                          : "text-slate-900 dark:text-slate-100"
                  }`}
                >
                  {globalStats.buyHoldProfit.available
                    ? formatGlobalMoney(globalStats.buyHoldProfit.netPnlDollars, {
                        signed: true,
                      })
                    : "N/A"}
                </div>
                <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400 break-words sm:truncate">
                  {globalStats.buyHoldProfit.available
                    ? `${formatSignedPercent(globalStats.buyHoldProfit.returnPct)} • ${globalStats.buyHoldProfit.entryCount} ${globalStats.buyHoldProfit.entryCount === 1 ? "entry" : "entries"} • ${formatGlobalChip(globalStats.buyHoldProfit.totalInvestedDollars)}`
                    : "0 entries"}
                </div>
              </div>
            </>
          )}
        </div>

        <BuyHoldHorizonsSection
          horizons={horizonsState.horizons}
          loading={horizonsState.loading}
          progress={horizonsState.progress}
          streamError={horizonsState.streamError}
          readyCount={horizonsState.readyCount}
          totalCount={horizonsState.totalCount}
          strategyId={strategyId}
          marketId={scopeId}
          ruleTag={ruleFilenameTag}
          currencyCode={
            horizonsState.meta?.currency_code ?? summaryCurrency
          }
          isMultiCurrency={
            horizonsState.meta?.is_multi_currency ?? isMultiCurrency
          }
          buyPerTrade={params.allocation}
          userExcludedCount={universeExcludedCount}
          totalScopeAssets={scopeSymbols.length}
          activeStartDate={params.startDate}
          activeXirrPct={globalStats.buyHoldProfit.xirrPct}
          activeReturnPct={
            globalStats.buyHoldProfit.available
              ? globalStats.buyHoldProfit.returnPct
              : null
          }
          referenceEndDate={
            horizonsState.meta?.reference_end_date ?? globalStats.latestDateIso
          }
          onApplyStartDate={(isoDate) =>
            onUpdateStrategyParams({ startDate: isoDate })
          }
          onRetryHorizon={horizonsState.retryHorizon}
          onRetryAll={horizonsState.retryAll}
          onSelectAllAssets={handleSelectAll}
        />
      </div>

      {/* Empty State or Sortable Table */}
      {!hasAnySymbols ? (
        <div
          data-testid="watchlist-stats-empty"
          className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#131b2b] p-8 text-center space-y-2"
        >
          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {isMarketScope ? "No assets in this market" : "No assets in this watchlist"}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            {isMarketScope ? (
              "Select another market or watchlist from the scope selector above, or return to the chart."
            ) : (
              <>
                Add symbols to your watchlist from the Markets rail or switch to{" "}
                <span className="font-medium text-slate-800 dark:text-slate-200">
                  All Watchlists
                </span>{" "}
                to inspect pooled strategy performance.
              </>
            )}
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131b2b] overflow-hidden">
          <div className="px-3 md:px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70 dark:bg-[#101725]">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <h2 className="text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                Per-Asset Breakdown
              </h2>
              <button
                type="button"
                data-testid="watchlist-stats-select-all"
                onClick={handleSelectAll}
                className="min-h-[44px] md:min-h-0 px-1 md:px-0 inline-flex items-center text-cyan-700 dark:text-cyan-400 hover:underline font-medium"
              >
                Select all
              </button>
              <span className="text-slate-300 dark:text-slate-700">·</span>
              <button
                type="button"
                data-testid="watchlist-stats-deselect-all"
                onClick={handleDeselectAll}
                className="min-h-[44px] md:min-h-0 px-1 md:px-0 inline-flex items-center text-cyan-700 dark:text-cyan-400 hover:underline font-medium"
              >
                Deselect all
              </button>
            </div>
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 w-full sm:w-auto min-w-0">
              <div className="relative w-full sm:w-auto min-w-0">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  aria-label="Filter assets in stats table"
                  data-testid="watchlist-stats-filter-input"
                  value={filterText}
                  onChange={(e) => setFilterText(e.target.value)}
                  placeholder="Filter symbol…"
                  className="pl-8 pr-2.5 py-1 w-full sm:w-44 min-h-[44px] md:min-h-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b0f17] text-base md:text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-cyan-500"
                />
              </div>
              {isMobile && (
                <div className="flex items-center gap-1.5 w-full min-w-0">
                  <label htmlFor="watchlist-stats-sort-select" className="text-xs text-slate-500 dark:text-slate-400 shrink-0">
                    Sort
                  </label>
                  <select
                    id="watchlist-stats-sort-select"
                    aria-label="Sort assets by"
                    data-testid="watchlist-stats-sort-select"
                    value={sortKey}
                    onChange={(e) => {
                      const nextKey = e.target.value as WatchlistStatsSortKey;
                      setSortKey(nextKey);
                      setSortDir(nextKey === "symbol" || nextKey === "status" ? "asc" : "desc");
                    }}
                    className="flex-1 min-w-0 min-h-[44px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b0f17] text-base text-slate-900 dark:text-slate-100 focus:outline-none focus:border-cyan-500"
                  >
                    {SORT_OPTIONS.map((opt) => (
                      <option key={opt.key} value={opt.key}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    data-testid="watchlist-stats-sort-dir"
                    aria-label={sortDir === "desc" ? "Sort ascending" : "Sort descending"}
                    onClick={() => setSortDir((prev) => (prev === "desc" ? "asc" : "desc"))}
                    className="min-w-[44px] min-h-[44px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b0f17] text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0"
                  >
                    <ArrowDownUp className="w-4 h-4" aria-hidden="true" />
                    <span className="sr-only">{sortDir === "desc" ? "Descending" : "Ascending"}</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {!isMobile ? (
            <div
              ref={tableScrollRef}
              className={`overflow-x-auto ${shouldVirtualize ? "max-h-[65vh] overflow-y-auto thin-scrollbar overscroll-y-contain" : ""}`}
            >
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-[#0b0f17] border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="p-2 w-8 text-center">
                      <span className="sr-only">Include in global stats</span>
                    </th>
                    <th className="p-2">{renderSortButton("symbol", "Asset")}</th>
                    <th className="p-2 text-right">{renderSortButton("netPnl", "Net PnL", true)}</th>
                    <th className="p-2 text-right">{renderSortButton("pnlPct", "PnL %", true)}</th>
                    <th className="p-2 text-right">{renderSortButton("winRate", "Win Rate", true)}</th>
                    <th className="p-2 text-right">{renderSortButton("profitFactor", "Profit Factor", true)}</th>
                    <th className="p-2 text-right">{renderSortButton("maxDd", "Max DD", true)}</th>
                    <th className="p-2 text-right">{renderSortButton("trades", "Trades", true)}</th>
                    <th className="p-2">{renderSortButton("status", "Open Status")}</th>
                    <th className="p-2 text-right">{renderSortButton("vsBh", "vs B&H", true)}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {(() => {
                    const vItems = shouldVirtualize ? rowVirtualizer.getVirtualItems() : null;
                    const topPad = vItems && vItems.length > 0 ? vItems[0].start : 0;
                    const bottomPad =
                      vItems && vItems.length > 0
                        ? rowVirtualizer.getTotalSize() - vItems[vItems.length - 1].end
                        : 0;
                    const renderRows = vItems
                      ? vItems
                          .map((vi) => filteredAndSortedRows[vi.index])
                          .filter((r): r is WatchlistAssetStatSummary => Boolean(r))
                      : filteredAndSortedRows;
                    return (
                      <>
                        {topPad > 0 && (
                          <tr aria-hidden="true">
                            <td colSpan={10} style={{ height: `${topPad}px`, padding: 0 }} />
                          </tr>
                        )}
                        {renderRows.map((row) => {
                    const eligible = isEligibleSummary(row);
                    const checked = eligible && !excludedSymbols.has(row.symbol);
                    const k = row.kpis;
                    const vsBh = getAssetVsBuyHoldDelta(row);

                    const rowActionProps = {
                      onClick: () => onInspectSymbol(row.symbol),
                      onKeyDown: (e: React.KeyboardEvent<HTMLTableRowElement>) => {
                        if (e.target !== e.currentTarget) return;
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onInspectSymbol(row.symbol);
                        }
                      },
                      tabIndex: 0,
                    };

                    if (!eligible || !k) {
                      return (
                        <tr
                          key={row.symbol}
                          data-testid={`watchlist-stats-row-${row.symbol}`}
                          {...rowActionProps}
                          className="opacity-75 hover:bg-slate-50 dark:hover:bg-[#101725] cursor-pointer focus:outline-none focus:bg-slate-50 dark:focus:bg-[#101725]"
                        >
                          <td
                            className="p-2 text-center"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="checkbox"
                              disabled
                              aria-label={`Include ${row.symbol} (unavailable)`}
                              className="accent-cyan-600"
                            />
                          </td>
                          <td className="p-2 whitespace-nowrap">
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              {row.symbol}{" "}
                              <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                                {row.currency}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[180px]">
                              {row.name}
                            </div>
                          </td>
                          <td
                            colSpan={6}
                            className="p-2 text-center font-mono text-[11px] text-slate-500 dark:text-slate-400"
                          >
                            {row.loading ? (
                              <span className="inline-flex items-center gap-1.5">
                                <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                                Loading 1D history…
                              </span>
                            ) : row.error ? (
                              <span className="text-rose-600 dark:text-rose-400">
                                {row.error}
                              </span>
                            ) : (
                              `Insufficient 1D history (${row.closedCandleCount} closed bars)`
                            )}
                          </td>
                          <td className="p-2 whitespace-nowrap">
                            {row.loading ? (
                              <span className="px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700 font-mono text-[10px] text-slate-500">
                                SCANNING
                              </span>
                            ) : row.error ? (
                              <span className="px-1.5 py-0.5 rounded border border-rose-400 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/40 font-mono text-[10px] text-rose-700 dark:text-rose-300">
                                FETCH ERROR
                              </span>
                            ) : (
                              <span className="px-1.5 py-0.5 rounded border border-amber-400 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 font-mono text-[10px] text-amber-700 dark:text-amber-300">
                                {row.status?.label ?? "INSUFFICIENT"}
                              </span>
                            )}
                          </td>
                          <td className="p-2 text-right font-mono text-slate-400">
                            —
                          </td>
                        </tr>
                      );
                    }

                    const netTone =
                      k.totalNetPnlDollars > 0
                        ? "text-emerald-600 dark:text-emerald-400"
                        : k.totalNetPnlDollars < 0
                          ? "text-rose-600 dark:text-rose-400"
                          : "text-slate-900 dark:text-slate-100";
                    const pctTone =
                      k.returnOnPeakCapitalPct > 0
                        ? "text-emerald-600 dark:text-emerald-400"
                        : k.returnOnPeakCapitalPct < 0
                          ? "text-rose-600 dark:text-rose-400"
                          : "text-slate-700 dark:text-slate-300";
                    const vsTone =
                      vsBh === null
                        ? "text-slate-400"
                        : vsBh > 0
                          ? "text-emerald-600 dark:text-emerald-400"
                          : vsBh < 0
                            ? "text-rose-600 dark:text-rose-400"
                            : "text-slate-700 dark:text-slate-300";

                    return (
                      <tr
                        key={row.symbol}
                        data-testid={`watchlist-stats-row-${row.symbol}`}
                        {...rowActionProps}
                        className={`${
                          checked ? "" : "opacity-50"
                        } hover:bg-slate-50 dark:hover:bg-[#101725] cursor-pointer transition-colors focus:outline-none focus:bg-slate-50 dark:focus:bg-[#101725]`}
                      >
                        <td
                          className="p-2 text-center"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSymbol(row.symbol)}
                            data-testid={`watchlist-stats-toggle-${row.symbol}`}
                            aria-label={`Include ${row.symbol} in global stats`}
                            className="accent-cyan-600 cursor-pointer"
                          />
                        </td>
                        <td className="p-2 whitespace-nowrap">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {row.symbol}{" "}
                            <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                              {row.currency}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[180px]">
                            {row.name}
                          </div>
                        </td>
                        <td className={`p-2 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${netTone}`}>
                          {formatMoneyInCurrency(k.totalNetPnlDollars, row.currency, {
                            signed: true,
                          })}
                        </td>
                        <td className={`p-2 text-right font-mono tabular-nums whitespace-nowrap ${pctTone}`}>
                          {formatSignedPercent(k.returnOnPeakCapitalPct)}
                        </td>
                        <td className="p-2 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {k.closedCohorts === 0 ? "—" : `${k.winRatePct.toFixed(1)}%`}
                        </td>
                        <td className="p-2 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {k.closedCohorts === 0
                            ? "—"
                            : k.profitFactor === null
                              ? "∞"
                              : k.profitFactor.toFixed(2)}
                        </td>
                        <td className="p-2 text-right font-mono tabular-nums text-rose-600 dark:text-rose-400 whitespace-nowrap">
                          {k.totalCohorts === 0
                            ? "—"
                            : k.maxDrawdownDollars < 0
                              ? formatMoneyInCurrency(
                                  k.maxDrawdownDollars,
                                  row.currency,
                                  { signed: true }
                                )
                              : formatMoneyInCurrency(0, row.currency)}
                        </td>
                        <td className="p-2 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {k.totalCohorts}{" "}
                          <span className="text-slate-500 dark:text-slate-400">
                            ({k.openCohorts} open)
                          </span>
                        </td>
                        <td className="p-2 whitespace-nowrap">
                          {row.status ? (
                            <span
                              className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-medium whitespace-nowrap ${statusPillClasses(row.status.code)}`}
                            >
                              {row.status.label}
                            </span>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className={`p-2 text-right font-mono tabular-nums whitespace-nowrap ${vsTone}`}>
                          {vsBh === null
                            ? "N/A"
                            : formatMoneyInCurrency(vsBh, row.currency, {
                                signed: true,
                              })}
                        </td>
                      </tr>
                    );
                  })}
                        {bottomPad > 0 && (
                          <tr aria-hidden="true">
                            <td colSpan={10} style={{ height: `${bottomPad}px`, padding: 0 }} />
                          </tr>
                        )}
                      </>
                    );
                  })()}
                  {filteredAndSortedRows.length === 0 && (
                    <tr>
                      <td
                        colSpan={10}
                        className="p-6 text-center text-xs text-slate-500 dark:text-slate-400"
                      >
                        No assets match “{filterText}”.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          ) : (
            <div
              data-testid="watchlist-stats-mobile-cards"
              className="divide-y divide-slate-200 dark:divide-slate-800"
            >
              {(() => {
                const visibleMobileRows = filteredAndSortedRows.slice(
                  0,
                  mobileVisibleCount
                );
                const remainingMobileRows =
                  filteredAndSortedRows.length - visibleMobileRows.length;
                return (
                  <>
                    {visibleMobileRows.map((row) => {
                const eligible = isEligibleSummary(row);
                const checked = eligible && !excludedSymbols.has(row.symbol);
                const k = row.kpis;
                const vsBh = getAssetVsBuyHoldDelta(row);

                const cardActionProps = {
                  onClick: () => onInspectSymbol(row.symbol),
                  onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => {
                    if (e.target !== e.currentTarget) return;
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onInspectSymbol(row.symbol);
                    }
                  },
                  tabIndex: 0,
                };

                if (!eligible || !k) {
                  return (
                    <div
                      key={row.symbol}
                      data-testid={`watchlist-stats-row-${row.symbol}`}
                      {...cardActionProps}
                      className="p-3 opacity-80 space-y-2 cursor-pointer focus:outline-none focus:bg-slate-50 dark:focus:bg-[#101725]"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <label
                          className="min-w-[44px] min-h-[44px] -ml-2 flex items-center justify-center shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            disabled
                            aria-label={`Include ${row.symbol} (unavailable)`}
                            className="w-4 h-4 accent-cyan-600"
                          />
                        </label>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {row.symbol}{" "}
                            <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                              {row.currency}
                            </span>
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            {row.name}
                          </div>
                        </div>
                        <div className="shrink-0">
                          {row.loading ? (
                            <span className="px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700 font-mono text-[10px] text-slate-500">
                              SCANNING
                            </span>
                          ) : row.error ? (
                            <span className="px-1.5 py-0.5 rounded border border-rose-400 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/40 font-mono text-[10px] text-rose-700 dark:text-rose-300">
                              FETCH ERROR
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded border border-amber-400 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 font-mono text-[10px] text-amber-700 dark:text-amber-300">
                              {row.status?.label ?? "INSUFFICIENT"}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="text-xs font-mono text-slate-500 dark:text-slate-400 pl-9 break-words">
                        {row.loading ? (
                          <span className="inline-flex items-center gap-1.5">
                            <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                            Loading 1D history…
                          </span>
                        ) : row.error ? (
                          <span className="text-rose-600 dark:text-rose-400">
                            {row.error}
                          </span>
                        ) : (
                          `Insufficient 1D history (${row.closedCandleCount} closed bars)`
                        )}
                      </div>
                    </div>
                  );
                }

                const netTone =
                  k.totalNetPnlDollars > 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : k.totalNetPnlDollars < 0
                      ? "text-rose-600 dark:text-rose-400"
                      : "text-slate-900 dark:text-slate-100";
                const pctTone =
                  k.returnOnPeakCapitalPct > 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : k.returnOnPeakCapitalPct < 0
                      ? "text-rose-600 dark:text-rose-400"
                      : "text-slate-700 dark:text-slate-300";
                const vsTone =
                  vsBh === null
                    ? "text-slate-400"
                    : vsBh > 0
                      ? "text-emerald-600 dark:text-emerald-400"
                      : vsBh < 0
                        ? "text-rose-600 dark:text-rose-400"
                        : "text-slate-700 dark:text-slate-300";

                return (
                  <div
                    key={row.symbol}
                    data-testid={`watchlist-stats-row-${row.symbol}`}
                    {...cardActionProps}
                    className={`p-3 space-y-2.5 cursor-pointer active:bg-slate-50 dark:active:bg-[#101725] focus:outline-none focus:bg-slate-50 dark:focus:bg-[#101725] ${
                      checked ? "" : "opacity-50"
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <label
                        className="min-w-[44px] min-h-[44px] -ml-2 flex items-center justify-center shrink-0 cursor-pointer"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSymbol(row.symbol)}
                          data-testid={`watchlist-stats-toggle-${row.symbol}`}
                          aria-label={`Include ${row.symbol} in global stats`}
                          className="w-4 h-4 accent-cyan-600 cursor-pointer"
                        />
                      </label>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {row.symbol}{" "}
                          <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                            {row.currency}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {row.name}
                        </div>
                      </div>
                      {row.status && (
                        <span
                          className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-medium whitespace-nowrap shrink-0 ${statusPillClasses(row.status.code)}`}
                        >
                          {row.status.label}
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-xs font-mono tabular-nums">
                      <div className="min-w-0">
                        <div className="text-[10px] font-sans uppercase text-slate-500 dark:text-slate-400">
                          Net PnL
                        </div>
                        <div className={`font-semibold break-words ${netTone}`}>
                          {formatMoneyInCurrency(k.totalNetPnlDollars, row.currency, {
                            signed: true,
                          })}
                        </div>
                      </div>
                      <div className="min-w-0">
                        <div className="text-[10px] font-sans uppercase text-slate-500 dark:text-slate-400">
                          PnL %
                        </div>
                        <div className={pctTone}>
                          {formatSignedPercent(k.returnOnPeakCapitalPct)}
                        </div>
                      </div>
                      <div className="min-w-0">
                        <div className="text-[10px] font-sans uppercase text-slate-500 dark:text-slate-400">
                          vs B&amp;H
                        </div>
                        <div className={`break-words ${vsTone}`}>
                          {vsBh === null
                            ? "N/A"
                            : formatMoneyInCurrency(vsBh, row.currency, {
                                signed: true,
                              })}
                        </div>
                      </div>
                      <div className="min-w-0">
                        <div className="text-[10px] font-sans uppercase text-slate-500 dark:text-slate-400">
                          Win Rate
                        </div>
                        <div className="text-slate-900 dark:text-slate-100">
                          {k.closedCohorts === 0 ? "—" : `${k.winRatePct.toFixed(1)}%`}
                        </div>
                      </div>
                      <div className="min-w-0">
                        <div className="text-[10px] font-sans uppercase text-slate-500 dark:text-slate-400">
                          Profit Factor
                        </div>
                        <div className="text-slate-900 dark:text-slate-100">
                          {k.closedCohorts === 0
                            ? "—"
                            : k.profitFactor === null
                              ? "∞"
                              : k.profitFactor.toFixed(2)}
                        </div>
                      </div>
                      <div className="min-w-0">
                        <div className="text-[10px] font-sans uppercase text-slate-500 dark:text-slate-400">
                          Max DD
                        </div>
                        <div className="text-rose-600 dark:text-rose-400 break-words">
                          {k.totalCohorts === 0
                            ? "—"
                            : k.maxDrawdownDollars < 0
                              ? formatMoneyInCurrency(
                                  k.maxDrawdownDollars,
                                  row.currency,
                                  { signed: true }
                                )
                              : formatMoneyInCurrency(0, row.currency)}
                        </div>
                      </div>
                    </div>

                    <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {k.totalCohorts} trades ({k.openCohorts} open)
                    </div>
                  </div>
                );
              })}
                    {remainingMobileRows > 0 && (
                      <div
                        data-testid="watchlist-stats-mobile-pagination"
                        className="p-3 bg-slate-50/70 dark:bg-[#101725] flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <span className="font-mono text-slate-500 dark:text-slate-400">
                          Showing {visibleMobileRows.length} of{" "}
                          {filteredAndSortedRows.length} assets
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            data-testid="watchlist-stats-mobile-show-more"
                            onClick={() =>
                              setMobileVisibleCount((c) => c + MOBILE_CARDS_PAGE_SIZE)
                            }
                            className="min-h-[44px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] font-medium text-cyan-700 dark:text-cyan-400 hover:border-cyan-500 transition-colors"
                          >
                            Show{" "}
                            {Math.min(MOBILE_CARDS_PAGE_SIZE, remainingMobileRows)}{" "}
                            more
                          </button>
                          <button
                            type="button"
                            data-testid="watchlist-stats-mobile-show-all"
                            onClick={() =>
                              setMobileVisibleCount(filteredAndSortedRows.length)
                            }
                            className="min-h-[44px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] font-medium text-slate-700 dark:text-slate-200 hover:border-cyan-500 transition-colors"
                          >
                            Show all ({filteredAndSortedRows.length})
                          </button>
                        </div>
                      </div>
                    )}
                    {filteredAndSortedRows.length === 0 && (
                      <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                        No assets match “{filterText}”.
                      </div>
                    )}
                  </>
                );
              })()}
            </div>
          )}

          <div className="px-3 md:px-4 py-2 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
            {isMobile
              ? "Tap any card to jump directly to its Terminal chart. Use the checkbox to exclude from pooled global stats."
              : "Click any asset row to jump directly to its Terminal chart. Uncheck assets to exclude them from pooled global stats."}
          </div>
        </div>
      )}
        </>
      )}
    </section>
  );
}
