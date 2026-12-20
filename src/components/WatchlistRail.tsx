import { useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  Briefcase,
  Check,
  ChevronLeft,
  ChevronRight,
  Layers,
  Loader2,
  Plus,
  Search,
  Settings2,
  Sparkles,
  Star,
  X,
} from "lucide-react";
import { WatchlistStarPopover } from "./WatchlistStarPopover";
import { searchMarkets } from "../api/client";
import type {
  WatchlistStrategyEntry,
  WatchlistStrategyProgress,
} from "../hooks/useWatchlistStrategy";
import type { AssetStrategyStatusCode } from "../strategies/types";
import type {
  CatalogInstrument,
  InstrumentSummary,
  SearchResultItem,
} from "../types/market";
import type {
  PortfolioActiveIntervalRow,
  PortfolioAnalyticsResult,
  PortfolioWatchlist,
} from "../types/portfolio";
import {
  formatMoneyInCurrency,
  formatPrice,
  formatSignedChange,
  formatSignedPercent,
} from "../utils/format";
import {
  STOCK_PAGE_SIZE,
  buildConstituentsByIndex,
  buildIndexSelectGroups,
} from "../utils/stockIndices";

export type WatchlistTab =
  | "pinned"
  | "portfolio"
  | "indices"
  | "stocks"
  | "commodities"
  | "etfs"
  | "crypto"
  | "crypto_etfs";

export type StockSignalFilter = "all" | AssetStrategyStatusCode;

interface WatchlistRailProps {
  instruments: InstrumentSummary[];
  catalog?: readonly CatalogInstrument[];
  quotesBySymbol?: Readonly<Record<string, InstrumentSummary>>;
  pinnedSymbols?: readonly string[];
  watchlists?: readonly PortfolioWatchlist[];
  activeWatchlistId?: string;
  onSelectWatchlist?: (id: string) => void;
  onToggleSymbolInWatchlist?: (
    watchlistId: string,
    symbol: string
  ) => { ok: boolean; error?: string };
  onQuickCreateWatchlistWithSymbol?: (
    name: string,
    symbol: string
  ) => { ok: boolean; error?: string };
  onOpenWatchlistManager?: (initialMode?: "manage" | "create") => void;
  watchlistStatsActive?: boolean;
  onOpenWatchlistStats?: () => void;
  escapeDisabled?: boolean;
  activeTab?: WatchlistTab;
  onTabChange?: (tab: WatchlistTab) => void;
  onTogglePin?: (symbol: string) => void;
  onSelectSearchResult?: (item: SearchResultItem) => void;
  onRestoreCore5?: () => void;
  activeSymbol: string;
  loading: boolean;
  error: string | null;
  onSelectSymbol: (symbol: string) => void;
  strategyEnabled?: boolean;
  strategyEntries?: Record<string, WatchlistStrategyEntry>;
  strategyProgress?: WatchlistStrategyProgress;
  portfolioAnalytics?: PortfolioAnalyticsResult;
  portfolioViewActive?: boolean;
  onTogglePortfolioView?: () => void;
  onOpenMembershipDialog?: (symbol: string) => void;
  selectedStockIndex?: string;
  onSelectStockIndex?: (indexSymbol: string) => void;
  stockPage?: number;
  onStockPageChange?: (page: number) => void;
  stockSignalFilter?: StockSignalFilter;
  onStockSignalFilterChange?: (filter: StockSignalFilter) => void;
  onViewIndexStocks?: (indexSymbol: string) => void;
}

interface WatchlistDisplayRow {
  symbol: string;
  name: string;
  upstreamSymbol: string;
  category: string;
  currency: string;
  decimals: number;
  group: CatalogInstrument["group"];
  indices?: string[];
  quote: InstrumentSummary | null;
}

const TAB_DEFS: ReadonlyArray<{ id: WatchlistTab; label: string }> = [
  { id: "pinned", label: "Pinned" },
  { id: "portfolio", label: "Portfolio" },
  { id: "indices", label: "Indices" },
  { id: "stocks", label: "Stocks" },
  { id: "commodities", label: "Commodities" },
  { id: "etfs", label: "ETFs" },
  { id: "crypto", label: "Crypto" },
  { id: "crypto_etfs", label: "Crypto ETFs" },
];

const SIGNAL_FILTER_DEFS: ReadonlyArray<{ id: StockSignalFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "entry_signal", label: "Entry" },
  { id: "awaiting_speed", label: "Wait Spd" },
  { id: "primed", label: "Primed" },
  { id: "open", label: "Open" },
  { id: "rearm_pending", label: "Re-Arm" },
];

const MAX_SEARCH_CURATED_ROWS = 50;

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === "AbortError";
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
  catalog = [],
  quotesBySymbol,
  pinnedSymbols,
  watchlists,
  activeWatchlistId,
  onSelectWatchlist,
  onToggleSymbolInWatchlist,
  onQuickCreateWatchlistWithSymbol,
  onOpenWatchlistManager,
  watchlistStatsActive = false,
  onOpenWatchlistStats,
  escapeDisabled = false,
  activeTab: controlledTab,
  onTabChange,
  onTogglePin,
  onSelectSearchResult,
  onRestoreCore5,
  activeSymbol,
  loading,
  error,
  onSelectSymbol,
  strategyEnabled = false,
  strategyEntries,
  strategyProgress,
  portfolioAnalytics,
  portfolioViewActive = false,
  onTogglePortfolioView,
  onOpenMembershipDialog,
  selectedStockIndex: controlledStockIndex,
  onSelectStockIndex,
  stockPage: controlledStockPage,
  onStockPageChange,
  stockSignalFilter: controlledSignalFilter,
  onStockSignalFilterChange,
  onViewIndexStocks,
}: WatchlistRailProps) {
  const [internalTab, setInternalTab] = useState<WatchlistTab>("pinned");
  const [internalStockIndex, setInternalStockIndex] = useState("US500");
  const [internalStockPage, setInternalStockPage] = useState(0);
  const [internalSignalFilter, setInternalSignalFilter] =
    useState<StockSignalFilter>("all");
  const [filterText, setFilterText] = useState("");
  const [liveResults, setLiveResults] = useState<SearchResultItem[]>([]);
  const [liveLoading, setLiveLoading] = useState(false);
  const [starPopover, setStarPopover] = useState<{
    symbol: string;
    anchorEl: HTMLElement;
  } | null>(null);

  const hasMultiWatchlists = Boolean(watchlists && watchlists.length > 0);
  const activeWatchlist = useMemo(() => {
    if (!watchlists || watchlists.length === 0) return null;
    return (
      watchlists.find((w) => w.id === activeWatchlistId) ??
      watchlists.find((w) => w.isDefault) ??
      watchlists[0]
    );
  }, [watchlists, activeWatchlistId]);

  const effectivePinnedSymbols = activeWatchlist
    ? activeWatchlist.symbols
    : pinnedSymbols;

  const membershipsBySymbol = useMemo(() => {
    const map = new Map<string, PortfolioWatchlist[]>();
    if (!watchlists) return map;
    for (const wl of watchlists) {
      for (const sym of wl.symbols) {
        const list = map.get(sym);
        if (list) list.push(wl);
        else map.set(sym, [wl]);
      }
    }
    return map;
  }, [watchlists]);

  const activeTab = controlledTab ?? internalTab;
  const setActiveTab = (tab: WatchlistTab) => {
    if (onTabChange) {
      onTabChange(tab);
    } else {
      setInternalTab(tab);
    }
  };

  const selectedStockIndex = controlledStockIndex ?? internalStockIndex;
  const setSelectedStockIndex = (idxSym: string) => {
    if (onSelectStockIndex) {
      onSelectStockIndex(idxSym);
    } else {
      setInternalStockIndex(idxSym);
      setInternalStockPage(0);
      setInternalSignalFilter("all");
    }
  };

  const stockPage = controlledStockPage ?? internalStockPage;
  const setStockPage = (nextPage: number) => {
    if (onStockPageChange) {
      onStockPageChange(nextPage);
    } else {
      setInternalStockPage(nextPage);
    }
  };

  const stockSignalFilter = controlledSignalFilter ?? internalSignalFilter;
  const setStockSignalFilter = (nextFilter: StockSignalFilter) => {
    if (onStockSignalFilterChange) {
      onStockSignalFilterChange(nextFilter);
    } else {
      setInternalSignalFilter(nextFilter);
      setInternalStockPage(0);
    }
  };

  const quoteLookup = useMemo(() => {
    const map = new Map<string, InstrumentSummary>();
    for (const inst of instruments) {
      map.set(inst.symbol, inst);
    }
    if (quotesBySymbol) {
      for (const [sym, q] of Object.entries(quotesBySymbol)) {
        map.set(sym, q);
      }
    }
    return map;
  }, [instruments, quotesBySymbol]);

  const allCatalogRows = useMemo<WatchlistDisplayRow[]>(() => {
    const rows: WatchlistDisplayRow[] = [];
    const seen = new Set<string>();
    for (const item of catalog) {
      const quote = quoteLookup.get(item.symbol) ?? null;
      seen.add(item.symbol);
      rows.push({
        symbol: item.symbol,
        name: quote?.name ?? item.name,
        upstreamSymbol: quote?.upstream_symbol ?? item.upstream_symbol,
        category: quote?.category ?? item.category,
        currency: quote?.currency ?? item.currency,
        decimals: quote?.decimals ?? item.decimals,
        group: item.group,
        indices: item.indices,
        quote,
      });
    }
    for (const inst of instruments) {
      if (seen.has(inst.symbol)) continue;
      seen.add(inst.symbol);
      rows.push({
        symbol: inst.symbol,
        name: inst.name,
        upstreamSymbol: inst.upstream_symbol,
        category: inst.category,
        currency: inst.currency ?? "USD",
        decimals: inst.decimals,
        group: inst.group ?? "indices",
        quote: inst,
      });
    }
    return rows;
  }, [catalog, instruments, quoteLookup]);

  const constituentsByIndex = useMemo(
    () => buildConstituentsByIndex(catalog),
    [catalog]
  );

  const indexSelectGroups = useMemo(
    () => buildIndexSelectGroups(constituentsByIndex),
    [constituentsByIndex]
  );

  const rowBySymbol = useMemo(
    () => new Map(allCatalogRows.map((row) => [row.symbol, row])),
    [allCatalogRows]
  );

  const activePortfolioBySymbol = useMemo(() => {
    const map = new Map<string, PortfolioActiveIntervalRow>();
    if (!portfolioAnalytics) return map;
    for (const row of portfolioAnalytics.activeRows) {
      map.set(row.interval.symbol, row);
    }
    return map;
  }, [portfolioAnalytics]);

  const pinnedSet = useMemo(
    () => (effectivePinnedSymbols ? new Set(effectivePinnedSymbols) : null),
    [effectivePinnedSymbols]
  );

  const tabCounts = useMemo(() => {
    const counts: Record<WatchlistTab, number> = {
      pinned: pinnedSet ? pinnedSet.size : allCatalogRows.length,
      portfolio: activePortfolioBySymbol.size,
      indices: 0,
      stocks: 0,
      commodities: 0,
      etfs: 0,
      crypto: 0,
      crypto_etfs: 0,
    };
    for (const row of allCatalogRows) {
      counts[row.group] = (counts[row.group] ?? 0) + 1;
    }
    return counts;
  }, [allCatalogRows, pinnedSet, activePortfolioBySymbol.size]);

  const hasExpandedCatalog =
    allCatalogRows.length > 6 || Boolean(effectivePinnedSymbols);

  const hasLiveSearch = Boolean(onSelectSearchResult);

  // Debounced live Yahoo/Binance search when 2+ characters entered
  useEffect(() => {
    const q = filterText.trim();
    if (q.length < 2 || typeof searchMarkets !== "function" || !hasLiveSearch) {
      setLiveResults([]);
      setLiveLoading(false);
      return undefined;
    }
    const controller = new AbortController();
    setLiveLoading(true);
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const res = await searchMarkets(q, 15, controller.signal);
          if (controller.signal.aborted) return;
          setLiveResults(res.results);
        } catch (err) {
          if (isAbortError(err) || controller.signal.aborted) return;
          setLiveResults([]);
        } finally {
          if (!controller.signal.aborted) {
            setLiveLoading(false);
          }
        }
      })();
    }, 250);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [filterText, hasLiveSearch]);

  const stockIndexRows = useMemo(() => {
    if (activeTab !== "stocks") return [];
    const members = constituentsByIndex.get(selectedStockIndex.toUpperCase()) ?? [];
    if (members.length > 0) {
      return members
        .map((m) => rowBySymbol.get(m.symbol))
        .filter((r): r is WatchlistDisplayRow => Boolean(r));
    }
    return allCatalogRows.filter((r) => r.group === "stocks");
  }, [activeTab, constituentsByIndex, selectedStockIndex, rowBySymbol, allCatalogRows]);

  const signalCounts = useMemo(() => {
    const counts: Record<string, number> = { all: stockIndexRows.length };
    if (!strategyEnabled || !strategyEntries) return counts;
    for (const row of stockIndexRows) {
      const code = strategyEntries[row.symbol]?.status?.code;
      if (code) {
        counts[code] = (counts[code] ?? 0) + 1;
      }
    }
    return counts;
  }, [stockIndexRows, strategyEnabled, strategyEntries]);

  const { visibleRows, totalUnpagedCount, curatedSearchTruncated } = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    let base: WatchlistDisplayRow[];
    if (q) {
      // Searching filters across the full loaded catalog so users immediately locate any asset
      base = allCatalogRows.filter(
        (r) =>
          r.symbol.toLowerCase().includes(q) ||
          r.name.toLowerCase().includes(q) ||
          r.upstreamSymbol.toLowerCase().includes(q) ||
          r.category.toLowerCase().includes(q) ||
          (r.indices ?? []).some((idx) => idx.toLowerCase().includes(q))
      );
      const truncated = base.length > MAX_SEARCH_CURATED_ROWS;
      return {
        visibleRows: truncated ? base.slice(0, MAX_SEARCH_CURATED_ROWS) : base,
        totalUnpagedCount: base.length,
        curatedSearchTruncated: truncated,
      };
    }

    if (activeTab === "portfolio") {
      base = allCatalogRows.filter((r) => activePortfolioBySymbol.has(r.symbol));
    } else if (activeTab === "pinned") {
      if (pinnedSet) {
        const ordered: WatchlistDisplayRow[] = [];
        for (const sym of effectivePinnedSymbols ?? []) {
          const r = rowBySymbol.get(sym);
          if (r) ordered.push(r);
        }
        base = ordered;
      } else {
        base = allCatalogRows;
      }
    } else if (activeTab === "stocks") {
      base =
        strategyEnabled && stockSignalFilter !== "all"
          ? stockIndexRows.filter(
              (r) => strategyEntries?.[r.symbol]?.status?.code === stockSignalFilter
            )
          : stockIndexRows;
      const total = base.length;
      const totalPages = Math.max(1, Math.ceil(total / STOCK_PAGE_SIZE));
      const clampedPage = Math.max(0, Math.min(stockPage, totalPages - 1));
      const start = clampedPage * STOCK_PAGE_SIZE;
      return {
        visibleRows: base.slice(start, start + STOCK_PAGE_SIZE),
        totalUnpagedCount: total,
        curatedSearchTruncated: false,
      };
    } else {
      base = allCatalogRows.filter((r) => r.group === activeTab);
    }

    return {
      visibleRows: base,
      totalUnpagedCount: base.length,
      curatedSearchTruncated: false,
    };
  }, [
    activePortfolioBySymbol,
    activeTab,
    allCatalogRows,
    filterText,
    pinnedSet,
    effectivePinnedSymbols,
    rowBySymbol,
    stockIndexRows,
    stockPage,
    stockSignalFilter,
    strategyEnabled,
    strategyEntries,
  ]);

  const stockTotalPages = Math.max(1, Math.ceil(totalUnpagedCount / STOCK_PAGE_SIZE));
  const clampedStockPage = Math.max(0, Math.min(stockPage, stockTotalPages - 1));
  const stockRangeStart = totalUnpagedCount === 0 ? 0 : clampedStockPage * STOCK_PAGE_SIZE + 1;
  const stockRangeEnd = Math.min(
    totalUnpagedCount,
    (clampedStockPage + 1) * STOCK_PAGE_SIZE
  );

  const liveExtraResults = useMemo(
    () => liveResults.filter((item) => !rowBySymbol.has(item.symbol)),
    [liveResults, rowBySymbol]
  );

  const portfolioCurrencies = useMemo(() => {
    const set = new Set<string>();
    for (const sym of activePortfolioBySymbol.keys()) {
      set.add(rowBySymbol.get(sym)?.currency ?? "USD");
    }
    return set;
  }, [activePortfolioBySymbol, rowBySymbol]);

  const isMultiCurrencyPortfolio = portfolioCurrencies.size > 1;
  const activePortfolioCount = activePortfolioBySymbol.size;
  const showPortfolioControls = Boolean(
    onTogglePortfolioView && onOpenMembershipDialog
  );
  const netPnl = portfolioAnalytics?.kpis.totalNetPnlDollars ?? 0;
  const twrPct = portfolioAnalytics?.kpis.twrPct ?? 0;

  return (
    <aside className="lg:col-span-3 bg-white dark:bg-[#131b2b] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden min-w-0 flex flex-col">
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
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      My Portfolio
                    </span>
                    {isMultiCurrencyPortfolio && (
                      <span className="px-1 py-0.2 rounded bg-slate-200 dark:bg-slate-800 text-[9px] font-mono text-slate-600 dark:text-slate-300">
                        NOMINAL
                      </span>
                    )}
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
                      {isMultiCurrencyPortfolio
                        ? `${formatSignedChange(netPnl, 2)} nom`
                        : formatMoneyInCurrency(
                            netPnl,
                            [...portfolioCurrencies][0] ?? "USD",
                            { signed: true }
                          )}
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

      {/* Header + Category Tabs + Filter/Live Search */}
      <div className="px-3.5 py-2 border-b border-slate-200 dark:border-slate-800 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {hasExpandedCatalog
              ? `Markets (${allCatalogRows.length})`
              : `Core Markets (${instruments.length || 5})`}
          </h2>
          {!showPortfolioControls || !hasExpandedCatalog ? (
            showPortfolioControls ? (
              <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 bg-slate-100/70 dark:bg-[#0b0f17] p-0.5 text-[10px]">
                <button
                  type="button"
                  onClick={() => setActiveTab("pinned")}
                  className={`px-1.5 py-0.5 rounded font-medium ${
                    activeTab === "pinned"
                      ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs"
                      : "text-slate-500 dark:text-slate-400"
                  }`}
                >
                  All ({allCatalogRows.length || 5})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("portfolio")}
                  className={`px-1.5 py-0.5 rounded font-medium ${
                    activeTab === "portfolio"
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
            )
          ) : (
            <span className="text-[10px] text-slate-400 dark:text-slate-500 font-mono">
              {strategyEnabled ? "1D Strategy" : "Live Quotes"}
            </span>
          )}
        </div>

        {hasExpandedCatalog && (
          <>
            <div
              role="tablist"
              aria-label="Watchlist categories"
              className="flex items-center gap-1 overflow-x-auto pb-0.5"
            >
              {TAB_DEFS.map((tab) => {
                if (tab.id === "portfolio" && !showPortfolioControls) return null;
                const selected = activeTab === tab.id;
                const count = tabCounts[tab.id] ?? 0;
                const label =
                  tab.id === "pinned" && activeWatchlist
                    ? activeWatchlist.name
                    : tab.label;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    data-testid={`watchlist-tab-${tab.id}`}
                    aria-selected={selected}
                    onClick={() => setActiveTab(tab.id)}
                    className={`shrink-0 px-2 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                      selected
                        ? tab.id === "portfolio"
                          ? "border-amber-500/50 bg-amber-500/15 text-amber-800 dark:text-amber-200"
                          : "border-cyan-500/60 bg-cyan-50 dark:bg-cyan-950/40 text-cyan-800 dark:text-cyan-200"
                        : "border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                    }`}
                  >
                    {label} ({count})
                  </button>
                );
              })}
            </div>

            {activeTab === "pinned" && hasMultiWatchlists && activeWatchlist && (
              <div
                data-testid="watchlist-switcher-bar"
                className="flex flex-col gap-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0b0f17]/80 p-1"
              >
                <select
                  data-testid="watchlist-selector"
                  aria-label="Select watchlist"
                  value={activeWatchlist.id}
                  onChange={(e) => onSelectWatchlist?.(e.target.value)}
                  className="w-full min-w-0 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] text-[11px] font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:border-cyan-500"
                >
                  {watchlists!.map((wl) => (
                    <option key={wl.id} value={wl.id}>
                      {wl.name} ({wl.symbols.length})
                    </option>
                  ))}
                </select>
                {(onOpenWatchlistManager || onOpenWatchlistStats) && (
                  <div className="flex items-center gap-1">
                    {onOpenWatchlistManager && (
                      <>
                        <button
                          type="button"
                          data-testid="watchlist-new-btn"
                          onClick={() => onOpenWatchlistManager("create")}
                          className="flex-1 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:border-cyan-500 inline-flex items-center justify-center gap-0.5"
                        >
                          <Plus className="w-3 h-3" />
                          <span>New</span>
                        </button>
                        <button
                          type="button"
                          data-testid="watchlist-manage-btn"
                          onClick={() => onOpenWatchlistManager("manage")}
                          title="Manage watchlists"
                          aria-label="Manage watchlists"
                          className="flex-1 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] text-[11px] font-medium text-cyan-700 dark:text-cyan-400 hover:border-cyan-500 inline-flex items-center justify-center gap-1"
                        >
                          <Settings2 className="w-3 h-3" />
                          <span>Manage</span>
                        </button>
                      </>
                    )}
                    {onOpenWatchlistStats && (
                      <button
                        type="button"
                        data-testid="watchlist-stats-btn"
                        aria-pressed={watchlistStatsActive}
                        onClick={onOpenWatchlistStats}
                        title="Watchlist strategy stats"
                        aria-label="Watchlist strategy stats"
                        className={`flex-1 px-2 py-1 rounded border text-[11px] font-medium inline-flex items-center justify-center gap-1 transition-colors ${
                          watchlistStatsActive
                            ? "border-cyan-500 bg-cyan-600 text-white dark:bg-cyan-500 dark:text-slate-950 font-semibold"
                            : "border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] text-cyan-700 dark:text-cyan-400 hover:border-cyan-500"
                        }`}
                      >
                        <BarChart3 className="w-3 h-3" />
                        <span>Stats</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                aria-label="Filter or search markets"
                data-testid="watchlist-search-input"
                value={filterText}
                maxLength={64}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder="Filter or search Yahoo / Binance..."
                className="w-full pl-8 pr-7 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-cyan-500"
              />
              {filterText && (
                <button
                  type="button"
                  aria-label="Clear market filter"
                  onClick={() => setFilterText("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {activeTab === "stocks" && !filterText.trim() && (
              <div className="space-y-2 pt-0.5">
                {indexSelectGroups.length > 0 && (
                  <select
                    aria-label="Select stock index"
                    data-testid="stocks-index-select"
                    value={selectedStockIndex}
                    onChange={(e) => setSelectedStockIndex(e.target.value)}
                    className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] px-2.5 py-1.5 text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:border-cyan-500"
                  >
                    {indexSelectGroups.map((grp) => (
                      <optgroup key={grp.country} label={grp.country}>
                        {grp.options.map((opt) => (
                          <option key={opt.symbol} value={opt.symbol}>
                            {opt.label} ({opt.count})
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                )}

                {strategyEnabled && strategyProgress && strategyProgress.total > 0 && (
                  <div
                    data-testid="strategy-scan-progress"
                    className="space-y-1"
                  >
                    <div className="flex items-center justify-between text-[10px] font-mono text-slate-500 dark:text-slate-400">
                      <span>
                        {strategyProgress.scanning
                          ? `Scanning ${strategyProgress.scanned}/${strategyProgress.total}...`
                          : `Scanned ${strategyProgress.total} stocks`}
                      </span>
                      {strategyProgress.errors > 0 && (
                        <span className="text-amber-600 dark:text-amber-400">
                          {strategyProgress.errors} unavailable
                        </span>
                      )}
                    </div>
                    {strategyProgress.scanning && (
                      <div className="h-1 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-cyan-500 transition-all duration-150"
                          style={{
                            width: `${Math.min(
                              100,
                              Math.round(
                                (strategyProgress.scanned / strategyProgress.total) * 100
                              )
                            )}%`,
                          }}
                        />
                      </div>
                    )}
                  </div>
                )}

                {strategyEnabled && (
                  <div className="flex flex-wrap items-center gap-1">
                    {SIGNAL_FILTER_DEFS.map((def) => {
                      const active = stockSignalFilter === def.id;
                      const cnt = signalCounts[def.id] ?? 0;
                      return (
                        <button
                          key={def.id}
                          type="button"
                          data-testid={`signal-filter-${def.id}`}
                          aria-pressed={active}
                          onClick={() => setStockSignalFilter(def.id)}
                          className={`px-1.5 py-0.5 rounded-full border text-[10px] font-mono transition-colors ${
                            active
                              ? "border-cyan-500 bg-cyan-50 dark:bg-cyan-950/50 text-cyan-700 dark:text-cyan-300 font-semibold"
                              : "border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                          }`}
                        >
                          {def.label} ({cnt})
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {loading && allCatalogRows.length === 0 ? (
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
      ) : error && allCatalogRows.length === 0 ? (
        <div className="p-4 text-xs text-slate-500 dark:text-slate-400">
          <p className="text-rose-600 dark:text-rose-400 font-medium mb-1">Watchlist unavailable</p>
          <p>{error}</p>
        </div>
      ) : visibleRows.length === 0 && !filterText.trim() && activeTab === "portfolio" ? (
        <div className="p-4 text-xs text-center text-slate-500 dark:text-slate-400 space-y-2">
          <p>No active holdings in portfolio yet.</p>
          <button
            type="button"
            onClick={() => setActiveTab("pinned")}
            className="text-cyan-700 dark:text-cyan-400 font-medium hover:underline"
          >
            Show All Markets
          </button>
        </div>
      ) : visibleRows.length === 0 && !filterText.trim() && activeTab === "pinned" ? (
        <div
          data-testid="watchlist-empty-state"
          className="p-4 text-xs text-center text-slate-500 dark:text-slate-400 space-y-2"
        >
          {activeWatchlist && !activeWatchlist.isDefault ? (
            <p>
              <strong className="text-slate-700 dark:text-slate-200">
                {activeWatchlist.name}
              </strong>{" "}
              is empty. Search above or star markets from any category tab to add
              symbols.
            </p>
          ) : (
            <>
              <p>
                No pinned assets yet. Star markets from any category tab or restore
                Core 5.
              </p>
              {onRestoreCore5 && (
                <button
                  type="button"
                  onClick={onRestoreCore5}
                  className="px-2.5 py-1 rounded border border-cyan-500/50 text-cyan-700 dark:text-cyan-300 font-medium hover:bg-cyan-500/10"
                >
                  Restore Core 5
                </button>
              )}
            </>
          )}
        </div>
      ) : visibleRows.length === 0 && !filterText.trim() && activeTab === "stocks" ? (
        <div className="p-4 text-xs text-center text-slate-500 dark:text-slate-400 space-y-2">
          <p>
            {stockSignalFilter !== "all"
              ? "No stocks match the selected 1D strategy signal filter."
              : "No curated constituent stocks available for this index."}
          </p>
          {stockSignalFilter !== "all" && (
            <button
              type="button"
              onClick={() => setStockSignalFilter("all")}
              className="px-2.5 py-1 rounded border border-cyan-500/50 text-cyan-700 dark:text-cyan-300 font-medium hover:bg-cyan-500/10"
            >
              Show all stocks
            </button>
          )}
        </div>
      ) : (
        <div className="flex lg:flex-col overflow-x-auto lg:overflow-x-visible lg:max-h-[calc(100vh-14rem)] lg:overflow-y-auto divide-x lg:divide-x-0 lg:divide-y divide-slate-200 dark:divide-slate-800">
          {visibleRows.map((row) => {
            const isActive = !portfolioViewActive && row.symbol === activeSymbol;
            const quote = row.quote;
            const isPositive = (quote?.change_percent ?? 0) >= 0;
            const changeColor = isPositive
              ? "text-emerald-600 dark:text-emerald-400"
              : "text-rose-600 dark:text-rose-400";
            const portfolioRow = activePortfolioBySymbol.get(row.symbol);
            const inPortfolio = Boolean(portfolioRow);
            const isPinned = pinnedSet?.has(row.symbol) ?? false;

            const rowAccentClasses = isActive
              ? "bg-slate-100 dark:bg-slate-800/80 border-b-2 lg:border-b-0 lg:border-l-2 border-blue-600"
              : inPortfolio
                ? "bg-amber-500/[0.04] dark:bg-amber-500/[0.06] border-b-2 lg:border-b-0 lg:border-l-2 border-amber-500 hover:bg-amber-500/[0.09]"
                : "hover:bg-slate-50 dark:hover:bg-slate-800/40";
            const stratEntry = strategyEnabled ? strategyEntries?.[row.symbol] : undefined;

            return (
              <div
                key={row.symbol}
                className={`flex items-stretch transition-colors ${
                  strategyEnabled ? "min-w-[225px]" : "min-w-[205px]"
                } lg:min-w-0 lg:w-full ${rowAccentClasses}`}
              >
                <button
                  type="button"
                  data-testid={`watchlist-item-${row.symbol}`}
                  aria-current={isActive ? "true" : undefined}
                  onClick={() => onSelectSymbol(row.symbol)}
                  className="flex-1 min-w-0 text-left p-3 flex flex-col gap-1.5"
                >
                  <div className="w-full flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                          {row.symbol}
                        </span>
                        <span className="text-[11px] text-slate-400 dark:text-slate-500 font-mono truncate max-w-[72px]">
                          {row.upstreamSymbol}
                        </span>
                        <span
                          data-testid={`watchlist-currency-${row.symbol}`}
                          className="px-1 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-[9px] font-mono text-slate-500 dark:text-slate-400"
                        >
                          {row.currency}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {row.name}
                      </div>
                    </div>

                    <div className="text-right font-mono tabular-nums shrink-0">
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {quote ? formatPrice(quote.price, row.decimals) : "—"}
                      </div>
                      <div className={`text-xs font-medium ${quote ? changeColor : "text-slate-400"}`}>
                        {quote ? formatSignedPercent(quote.change_percent) : "—"}
                      </div>
                    </div>
                  </div>

                  {portfolioRow && (
                    <div
                      data-testid={`watchlist-portfolio-${row.symbol}`}
                      className="w-full flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-900 dark:text-amber-200 border border-amber-500/25"
                    >
                      <span>
                        Inv {formatMoneyInCurrency(portfolioRow.openCostBasisDollars, row.currency, { decimals: 0 })}
                      </span>
                      <span
                        className={
                          portfolioRow.totalNetPnlDollars >= 0
                            ? "text-emerald-700 dark:text-emerald-300 font-semibold"
                            : "text-rose-700 dark:text-rose-300 font-semibold"
                        }
                      >
                        {formatMoneyInCurrency(portfolioRow.totalNetPnlDollars, row.currency, { signed: true })}
                      </span>
                    </div>
                  )}

                  {strategyEnabled && (
                    <div data-testid={`watchlist-strategy-${row.symbol}`} className="w-full">
                      {stratEntry?.loading ? (
                        <div
                          data-testid={`watchlist-strategy-loading-${row.symbol}`}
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

                {(onTogglePin || onToggleSymbolInWatchlist || onOpenMembershipDialog || (onViewIndexStocks && (constituentsByIndex.get(row.symbol)?.length ?? 0) > 0)) && (
                  <div className="pr-2 flex items-center gap-1 shrink-0">
                    {onViewIndexStocks &&
                      (constituentsByIndex.get(row.symbol)?.length ?? 0) > 0 && (
                        <button
                          type="button"
                          data-testid={`view-stocks-${row.symbol}`}
                          aria-label={`View ${constituentsByIndex.get(row.symbol)!.length} stocks in ${row.symbol}`}
                          title={`View ${constituentsByIndex.get(row.symbol)!.length} constituent stocks`}
                          onClick={() => onViewIndexStocks(row.symbol)}
                          className="h-7 px-1.5 rounded-md border border-cyan-500/40 bg-cyan-50/70 dark:bg-cyan-950/30 text-cyan-700 dark:text-cyan-300 hover:bg-cyan-100 dark:hover:bg-cyan-900/50 inline-flex items-center gap-1 text-[10px] font-mono transition-colors"
                        >
                          <Layers className="w-3 h-3" />
                          <span>{constituentsByIndex.get(row.symbol)!.length}</span>
                        </button>
                      )}
                    {(onTogglePin || onToggleSymbolInWatchlist) && (() => {
                      const memberLists = membershipsBySymbol.get(row.symbol) ?? [];
                      const useSmartPopover =
                        Boolean(watchlists && watchlists.length >= 2) &&
                        Boolean(onToggleSymbolInWatchlist);
                      const starFilled = useSmartPopover
                        ? memberLists.length > 0
                        : isPinned;
                      const starTitle = useSmartPopover
                        ? memberLists.length > 0
                          ? `In: ${memberLists.map((w) => w.name).join(", ")}`
                          : `Add ${row.symbol} to watchlists`
                        : isPinned
                          ? `Unpin ${row.symbol}`
                          : `Pin ${row.symbol}`;
                      return (
                        <button
                          type="button"
                          data-testid={`pin-toggle-${row.symbol}`}
                          aria-label={starTitle}
                          aria-pressed={starFilled}
                          aria-haspopup={useSmartPopover ? "dialog" : undefined}
                          title={starTitle}
                          onClick={(e) => {
                            if (useSmartPopover) {
                              const anchorEl = e.currentTarget;
                              setStarPopover((prev) =>
                                prev?.symbol === row.symbol
                                  ? null
                                  : { symbol: row.symbol, anchorEl }
                              );
                            } else {
                              onTogglePin?.(row.symbol);
                            }
                          }}
                          className={`relative w-7 h-7 rounded-md border flex items-center justify-center transition-colors ${
                            starFilled
                              ? "border-cyan-500/60 bg-cyan-500/10 text-cyan-600 dark:text-cyan-300 hover:bg-cyan-500/20"
                              : "border-slate-200 dark:border-slate-700 text-slate-400 dark:text-slate-500 hover:text-cyan-600 dark:hover:text-cyan-300 hover:border-cyan-500/50"
                          }`}
                        >
                          <Star
                            className="w-3.5 h-3.5"
                            fill={starFilled ? "currentColor" : "none"}
                          />
                          {useSmartPopover && memberLists.length > 1 && (
                            <span
                              data-testid={`pin-count-${row.symbol}`}
                              className="absolute -top-1.5 -right-1.5 min-w-[14px] h-[14px] px-0.5 rounded-full bg-white dark:bg-[#131b2b] border border-cyan-500/60 text-[9px] font-mono font-bold text-cyan-700 dark:text-cyan-300 flex items-center justify-center leading-none"
                            >
                              {memberLists.length}
                            </span>
                          )}
                        </button>
                      );
                    })()}

                    {onOpenMembershipDialog && (
                      <button
                        type="button"
                        data-testid={`portfolio-toggle-${row.symbol}`}
                        aria-label={
                          inPortfolio
                            ? `Manage ${row.symbol} portfolio membership`
                            : `Add ${row.symbol} to portfolio`
                        }
                        title={
                          inPortfolio
                            ? `Manage ${row.symbol} in portfolio`
                            : `Add ${row.symbol} to portfolio`
                        }
                        onClick={() => onOpenMembershipDialog(row.symbol)}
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
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {curatedSearchTruncated && (
            <div className="px-3 py-2 text-[10px] text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-[#0b0f17]/50">
              Showing first {visibleRows.length} of {totalUnpagedCount} matches — type more to narrow.
            </div>
          )}

          {filterText.trim().length >= 2 && onSelectSearchResult && (
            <div className="p-2.5 space-y-1.5 bg-slate-50/70 dark:bg-[#0b0f17]/60 min-w-[220px] lg:min-w-0">
              <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <Sparkles className="w-3 h-3 text-cyan-500" />
                  Live Search
                </span>
                {liveLoading && <Loader2 className="w-3 h-3 animate-spin text-cyan-500" />}
              </div>

              {!liveLoading && liveExtraResults.length === 0 && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  No additional indices, stocks, ETFs, futures, or crypto matches.
                </p>
              )}

              {liveExtraResults.map((item) => (
                <button
                  key={item.symbol}
                  type="button"
                  data-testid={`live-search-item-${item.symbol}`}
                  onClick={() => {
                    onSelectSearchResult(item);
                    setFilterText("");
                  }}
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] hover:border-cyan-500 text-left flex items-center justify-between gap-2 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono font-semibold text-xs text-slate-900 dark:text-slate-100">
                        {item.symbol}
                      </span>
                      <span className="px-1 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-[9px] font-mono text-slate-500">
                        {item.currency}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {item.name}
                    </div>
                  </div>
                  <span className="shrink-0 px-1.5 py-0.5 rounded bg-cyan-600 text-white text-[10px] font-medium">
                    + Pin &amp; Open
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === "stocks" && !filterText.trim() && totalUnpagedCount > STOCK_PAGE_SIZE && (
        <div
          data-testid="stocks-pagination"
          className="px-3 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0b0f17]/50 flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums"
        >
          <span className="text-slate-500 dark:text-slate-400">
            {stockRangeStart}&ndash;{stockRangeEnd} of {totalUnpagedCount}
          </span>
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              disabled={clampedStockPage <= 0}
              onClick={() => setStockPage(Math.max(0, clampedStockPage - 1))}
              aria-label="Previous stocks page"
              className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-cyan-500 disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-0.5"
            >
              <ChevronLeft className="w-3 h-3" />
              Prev
            </button>
            <button
              type="button"
              disabled={clampedStockPage >= stockTotalPages - 1}
              onClick={() =>
                setStockPage(Math.min(stockTotalPages - 1, clampedStockPage + 1))
              }
              aria-label="Next stocks page"
              className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-cyan-500 disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-0.5"
            >
              Next
              <ChevronRight className="w-3 h-3" />
            </button>
          </div>
        </div>
      )}

      {starPopover && watchlists && onToggleSymbolInWatchlist && onQuickCreateWatchlistWithSymbol && (
        <WatchlistStarPopover
          open={true}
          symbol={starPopover.symbol}
          anchorEl={starPopover.anchorEl}
          watchlists={watchlists}
          escapeDisabled={escapeDisabled}
          onClose={() => setStarPopover(null)}
          onToggleSymbol={onToggleSymbolInWatchlist}
          onQuickCreate={onQuickCreateWatchlistWithSymbol}
          onOpenManager={() => onOpenWatchlistManager?.("manage")}
        />
      )}
    </aside>
  );
}

