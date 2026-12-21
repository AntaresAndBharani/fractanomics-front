import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import {
  ChevronLeft,
  ChevronRight,
  Search,
  X,
} from "lucide-react";
import { WatchlistStarPopover } from "./WatchlistStarPopover";
import { SidebarAssetRow } from "./sidebar/SidebarAssetRow";
import { SidebarConstituentsHeader } from "./sidebar/SidebarConstituentsHeader";
import { SidebarPortfolioStrip } from "./sidebar/SidebarPortfolioStrip";
import { SidebarScopeHeader } from "./sidebar/SidebarScopeHeader";
import { SidebarSearchResults } from "./sidebar/SidebarSearchResults";
import { SidebarSignalFilterBar } from "./sidebar/SidebarSignalFilterBar";
import {
  MAX_SEARCH_CURATED_ROWS,
  tabToScope,
  type StockSignalFilter,
  type WatchlistDisplayRow,
  type WatchlistTab,
} from "./sidebar/types";
import { searchMarkets } from "../api/client";
import type {
  WatchlistStrategyEntry,
  WatchlistStrategyProgress,
} from "../hooks/useWatchlistStrategy";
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
  STOCK_PAGE_SIZE,
  buildConstituentsByIndex,
  buildIndexSelectGroups,
} from "../utils/stockIndices";

export type { WatchlistTab, StockSignalFilter };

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
  onStarSearchResult?: (item: SearchResultItem) => void;
  onAddSearchResultToPortfolio?: (item: SearchResultItem) => void;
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
  variant?: "sidebar" | "sheet";
}

const MARKET_TAB_LABELS: Partial<Record<WatchlistTab, string>> = {
  indices: "Indices",
  stocks: "Stocks",
  commodities: "Commodities",
  etfs: "ETFs",
  crypto: "Crypto",
  crypto_etfs: "Crypto ETFs",
};

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === "AbortError";
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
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
  onStarSearchResult,
  onAddSearchResultToPortfolio,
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
  variant = "sidebar",
}: WatchlistRailProps) {
  const isSheet = variant === "sheet";
  const [internalTab, setInternalTab] = useState<WatchlistTab>("pinned");
  const [lastMarketTab, setLastMarketTab] = useState<WatchlistTab>("indices");
  const [internalStockIndex, setInternalStockIndex] = useState("US500");
  const [internalStockPage, setInternalStockPage] = useState(0);
  const [internalSignalFilter, setInternalSignalFilter] =
    useState<StockSignalFilter>("all");
  const [filterText, setFilterText] = useState("");
  const [liveResults, setLiveResults] = useState<SearchResultItem[]>([]);
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [liveRetryNonce, setLiveRetryNonce] = useState(0);
  const [focusedSymbol, setFocusedSymbol] = useState<string | null>(null);
  const [drillDownOrigin, setDrillDownOrigin] = useState<{
    tab: WatchlistTab;
    label: string;
  } | null>(null);
  const [starPopover, setStarPopover] = useState<{
    symbol: string;
    anchorEl: HTMLElement;
  } | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const registerRowEl = useCallback((symbol: string, el: HTMLDivElement | null) => {
    if (el) {
      rowRefs.current.set(symbol, el);
    } else {
      rowRefs.current.delete(symbol);
    }
  }, []);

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
  const setActiveTab = useCallback(
    (tab: WatchlistTab) => {
      if (tabToScope(tab) === "markets") {
        setLastMarketTab(tab);
      }
      setFocusedSymbol(null);
      if (tab !== "stocks") {
        setDrillDownOrigin(null);
      }
      if (onTabChange) {
        onTabChange(tab);
      } else {
        setInternalTab(tab);
      }
      if (onStockSignalFilterChange) {
        onStockSignalFilterChange("all");
      } else {
        setInternalSignalFilter("all");
      }
    },
    [onTabChange, onStockSignalFilterChange]
  );

  // Sync lastMarketTab if parent switches directly into a market category
  useEffect(() => {
    if (tabToScope(activeTab) === "markets") {
      setLastMarketTab(activeTab);
    }
  }, [activeTab]);

  // Clear a stale drill-down breadcrumb when the parent moves off Stocks directly
  // (e.g. selecting a search result switches to "pinned"), so re-entering Stocks
  // later does not show an outdated "Back to <Origin>" header.
  useEffect(() => {
    if (activeTab !== "stocks") {
      setDrillDownOrigin(null);
    }
  }, [activeTab]);

  const selectedStockIndex = controlledStockIndex ?? internalStockIndex;
  const setSelectedStockIndex = (idxSym: string) => {
    setFocusedSymbol(null);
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
    setFocusedSymbol(null);
    if (onStockPageChange) {
      onStockPageChange(nextPage);
    } else {
      setInternalStockPage(nextPage);
    }
  };

  const stockSignalFilter = controlledSignalFilter ?? internalSignalFilter;
  const setStockSignalFilter = (nextFilter: StockSignalFilter) => {
    setFocusedSymbol(null);
    if (onStockSignalFilterChange) {
      onStockSignalFilterChange(nextFilter);
    } else {
      setInternalSignalFilter(nextFilter);
      setInternalStockPage(0);
    }
  };

  const handleViewIndexStocksClick = useCallback(
    (indexSymbol: string) => {
      const originLabel =
        activeTab === "pinned"
          ? activeWatchlist?.name ?? "Pinned"
          : activeTab === "portfolio"
            ? "Positions"
            : MARKET_TAB_LABELS[activeTab] ?? "Markets";
      setDrillDownOrigin({ tab: activeTab, label: originLabel });
      setFilterText("");
      setFocusedSymbol(null);
      onViewIndexStocks?.(indexSymbol);
    },
    [activeTab, activeWatchlist?.name, onViewIndexStocks]
  );

  const handleDrillDownBack = useCallback(() => {
    if (!drillDownOrigin) return;
    const targetTab = drillDownOrigin.tab;
    setDrillDownOrigin(null);
    setActiveTab(targetTab);
  }, [drillDownOrigin, setActiveTab]);

  // Global "/" shortcut to focus search & Escape to clear search
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (escapeDisabled) return;
      if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (isEditableTarget(e.target)) return;
        if (searchInputRef.current) {
          e.preventDefault();
          searchInputRef.current.focus();
        }
      }
    };
    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, [escapeDisabled]);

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
      setLiveError(null);
      return undefined;
    }
    const controller = new AbortController();
    setLiveLoading(true);
    setLiveError(null);
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const res = await searchMarkets(q, 15, controller.signal);
          if (controller.signal.aborted) return;
          setLiveResults(res.results);
          setLiveError(null);
        } catch (err) {
          if (isAbortError(err) || controller.signal.aborted) return;
          setLiveResults([]);
          setLiveError("Live search unavailable");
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
  }, [filterText, hasLiveSearch, liveRetryNonce]);

  // Base un-filtered rows for the active scope (drives universal signal counts & scoped search)
  const scopeRows = useMemo(() => {
    if (activeTab === "portfolio") {
      return allCatalogRows.filter((r) => activePortfolioBySymbol.has(r.symbol));
    }
    if (activeTab === "pinned") {
      if (pinnedSet) {
        const ordered: WatchlistDisplayRow[] = [];
        for (const sym of effectivePinnedSymbols ?? []) {
          const r = rowBySymbol.get(sym);
          if (r) ordered.push(r);
        }
        return ordered;
      }
      return allCatalogRows;
    }
    if (activeTab === "stocks") {
      const members =
        constituentsByIndex.get(selectedStockIndex.toUpperCase()) ?? [];
      if (members.length > 0) {
        return members
          .map((m) => rowBySymbol.get(m.symbol))
          .filter((r): r is WatchlistDisplayRow => Boolean(r));
      }
      return allCatalogRows.filter((r) => r.group === "stocks");
    }
    return allCatalogRows.filter((r) => r.group === activeTab);
  }, [
    activeTab,
    allCatalogRows,
    activePortfolioBySymbol,
    pinnedSet,
    effectivePinnedSymbols,
    rowBySymbol,
    constituentsByIndex,
    selectedStockIndex,
  ]);

  // Universal signal counts across EVERY scope (strategyEntries is already computed per active tab)
  const signalCounts = useMemo(() => {
    const counts: Record<string, number> = { all: scopeRows.length };
    if (!strategyEnabled || !strategyEntries) return counts;
    for (const row of scopeRows) {
      const code = strategyEntries[row.symbol]?.status?.code;
      if (code) {
        counts[code] = (counts[code] ?? 0) + 1;
      }
    }
    return counts;
  }, [scopeRows, strategyEnabled, strategyEntries]);

  const trimmedQuery = filterText.trim();
  const isSearching = trimmedQuery.length > 0;

  const matchesQuery = useCallback(
    (r: WatchlistDisplayRow, q: string) =>
      r.symbol.toLowerCase().includes(q) ||
      r.name.toLowerCase().includes(q) ||
      r.upstreamSymbol.toLowerCase().includes(q) ||
      r.category.toLowerCase().includes(q) ||
      (r.indices ?? []).some((idx) => idx.toLowerCase().includes(q)),
    []
  );

  // Scoped + Everywhere search partition
  const {
    inScopeSearchRows,
    everywhereSearchRows,
    everywhereTotalCount,
    everywhereTruncated,
  } = useMemo(() => {
    if (!isSearching) {
      return {
        inScopeSearchRows: [] as WatchlistDisplayRow[],
        everywhereSearchRows: [] as WatchlistDisplayRow[],
        everywhereTotalCount: 0,
        everywhereTruncated: false,
      };
    }
    const q = trimmedQuery.toLowerCase();
    const inScope = scopeRows.filter((r) => matchesQuery(r, q));
    const inScopeSet = new Set(inScope.map((r) => r.symbol));
    const everywhereAll = allCatalogRows.filter(
      (r) => !inScopeSet.has(r.symbol) && matchesQuery(r, q)
    );
    const truncated = everywhereAll.length > MAX_SEARCH_CURATED_ROWS;
    return {
      inScopeSearchRows: inScope,
      everywhereSearchRows: truncated
        ? everywhereAll.slice(0, MAX_SEARCH_CURATED_ROWS)
        : everywhereAll,
      everywhereTotalCount: everywhereAll.length,
      everywhereTruncated: truncated,
    };
  }, [isSearching, trimmedQuery, scopeRows, allCatalogRows, matchesQuery]);

  // Browse-mode rows with universal signal filter & stocks pagination
  const { visibleRows, totalUnpagedCount } = useMemo(() => {
    const filtered =
      strategyEnabled && stockSignalFilter !== "all"
        ? scopeRows.filter(
            (r) => strategyEntries?.[r.symbol]?.status?.code === stockSignalFilter
          )
        : scopeRows;

    if (activeTab === "stocks") {
      const total = filtered.length;
      const totalPages = Math.max(1, Math.ceil(total / STOCK_PAGE_SIZE));
      const clampedPage = Math.max(0, Math.min(stockPage, totalPages - 1));
      const start = clampedPage * STOCK_PAGE_SIZE;
      return {
        visibleRows: filtered.slice(start, start + STOCK_PAGE_SIZE),
        totalUnpagedCount: total,
      };
    }

    return {
      visibleRows: filtered,
      totalUnpagedCount: filtered.length,
    };
  }, [
    scopeRows,
    strategyEnabled,
    stockSignalFilter,
    strategyEntries,
    activeTab,
    stockPage,
  ]);

  const navigableSymbols = useMemo(() => {
    if (isSearching) {
      return [
        ...inScopeSearchRows.map((r) => r.symbol),
        ...everywhereSearchRows.map((r) => r.symbol),
      ];
    }
    return visibleRows.map((r) => r.symbol);
  }, [isSearching, inScopeSearchRows, everywhereSearchRows, visibleRows]);

  useEffect(() => {
    if (focusedSymbol && !navigableSymbols.includes(focusedSymbol)) {
      setFocusedSymbol(null);
    }
  }, [focusedSymbol, navigableSymbols]);

  const handleRailKeyDown = (e: ReactKeyboardEvent<HTMLElement>) => {
    if (escapeDisabled || starPopover) return;
    if (e.target instanceof Node && !e.currentTarget.contains(e.target)) {
      return;
    }

    if (e.key === "Escape") {
      if (filterText && e.target === searchInputRef.current) {
        e.preventDefault();
        setFilterText("");
        setFocusedSymbol(null);
      } else if (focusedSymbol) {
        e.preventDefault();
        setFocusedSymbol(null);
      }
      return;
    }

    if (navigableSymbols.length === 0) return;

    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const target = e.target as HTMLElement | null;
      if (target && target.tagName === "SELECT") return;
      if (isEditableTarget(target) && target !== searchInputRef.current) return;
      e.preventDefault();
      const idx = focusedSymbol ? navigableSymbols.indexOf(focusedSymbol) : -1;
      const nextIdx =
        e.key === "ArrowDown"
          ? idx < 0
            ? 0
            : Math.min(idx + 1, navigableSymbols.length - 1)
          : idx <= 0
            ? 0
            : idx - 1;
      const nextSym = navigableSymbols[nextIdx];
      setFocusedSymbol(nextSym);
      const el = rowRefs.current.get(nextSym);
      if (el && typeof el.scrollIntoView === "function") {
        el.scrollIntoView({ block: "nearest" });
      }
    } else if (e.key === "Enter" && focusedSymbol) {
      const target = e.target as HTMLElement | null;
      if (target && target.tagName === "BUTTON") return;
      if (isEditableTarget(target) && target !== searchInputRef.current) return;
      if (!navigableSymbols.includes(focusedSymbol)) return;
      e.preventDefault();
      onSelectSymbol(focusedSymbol);
    }
  };

  const stockTotalPages = Math.max(1, Math.ceil(totalUnpagedCount / STOCK_PAGE_SIZE));
  const clampedStockPage = Math.max(0, Math.min(stockPage, stockTotalPages - 1));
  const stockRangeStart =
    totalUnpagedCount === 0 ? 0 : clampedStockPage * STOCK_PAGE_SIZE + 1;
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
  const isDrilledDown = activeTab === "stocks" && drillDownOrigin !== null;

  const activeScopeLabel =
    activeTab === "pinned"
      ? activeWatchlist?.name ?? "Pinned"
      : activeTab === "portfolio"
        ? "Positions"
        : MARKET_TAB_LABELS[activeTab] ?? "Markets";

  const selectedIndexMeta = useMemo(() => {
    const upper = selectedStockIndex.toUpperCase();
    const row = rowBySymbol.get(upper);
    const count = constituentsByIndex.get(upper)?.length ?? scopeRows.length;
    return {
      name: row?.name ?? upper,
      count,
    };
  }, [selectedStockIndex, rowBySymbol, constituentsByIndex, scopeRows.length]);

  const showSignalBar =
    strategyEnabled &&
    !isSearching &&
    (hasExpandedCatalog || scopeRows.length > 0);

  const renderAssetRow = (row: WatchlistDisplayRow) => {
    const memberLists = membershipsBySymbol.get(row.symbol) ?? [];
    const useSmartPopover =
      Boolean(watchlists && watchlists.length >= 2) &&
      Boolean(onToggleSymbolInWatchlist);

    return (
      <SidebarAssetRow
        key={row.symbol}
        row={row}
        isActive={!portfolioViewActive && row.symbol === activeSymbol}
        isFocused={focusedSymbol === row.symbol}
        strategyEnabled={strategyEnabled}
        stratEntry={strategyEnabled ? strategyEntries?.[row.symbol] : undefined}
        portfolioRow={activePortfolioBySymbol.get(row.symbol)}
        constituentCount={constituentsByIndex.get(row.symbol)?.length ?? 0}
        isPinned={pinnedSet?.has(row.symbol) ?? false}
        memberLists={memberLists}
        useSmartPopover={useSmartPopover}
        hasPinAction={Boolean(onTogglePin || onToggleSymbolInWatchlist)}
        hasPortfolioAction={Boolean(onOpenMembershipDialog)}
        hasViewStocksAction={Boolean(onViewIndexStocks)}
        onSelectSymbol={onSelectSymbol}
        onViewIndexStocks={handleViewIndexStocksClick}
        onTogglePin={onTogglePin}
        onOpenStarPopover={(sym, anchorEl) => {
          setStarPopover((prev) =>
            prev?.symbol === sym ? null : { symbol: sym, anchorEl }
          );
        }}
        onOpenMembershipDialog={onOpenMembershipDialog}
        registerRowEl={registerRowEl}
        isSheet={isSheet}
      />
    );
  };

  return (
    <aside
      onKeyDown={handleRailKeyDown}
      className={
        isSheet
          ? "flex-1 min-h-0 bg-white dark:bg-[#131b2b] overflow-hidden min-w-0 flex flex-col"
          : "lg:col-span-3 bg-white dark:bg-[#131b2b] border border-slate-200 dark:border-slate-800 rounded-xl overflow-visible min-w-0 flex flex-col"
      }
    >
      {/* STICKY HEADER */}
      <div
        className={
          isSheet
            ? "shrink-0 z-10 bg-white dark:bg-[#131b2b] border-b border-slate-200 dark:border-slate-800"
            : "sticky top-0 z-10 bg-white dark:bg-[#131b2b] rounded-t-xl border-b border-slate-200 dark:border-slate-800"
        }
      >
        {/* Zone A: Compact Portfolio Workspace Strip */}
        {showPortfolioControls && onTogglePortfolioView && (
          <div className={isSheet ? "overflow-hidden" : "rounded-t-xl overflow-hidden"}>
            <SidebarPortfolioStrip
              activePortfolioCount={activePortfolioCount}
              isMultiCurrencyPortfolio={isMultiCurrencyPortfolio}
              portfolioCurrencies={portfolioCurrencies}
              portfolioAnalytics={portfolioAnalytics}
              portfolioViewActive={portfolioViewActive}
              onTogglePortfolioView={onTogglePortfolioView}
            />
          </div>
        )}

        {/* Zone B & C: Scope Header, Sub-bar, Search & Universal Signal Filter */}
        <div className="px-2.5 py-2 space-y-1.5">
          {hasExpandedCatalog ? (
            <>
              <SidebarScopeHeader
                activeTab={activeTab}
                onTabChange={setActiveTab}
                tabCounts={tabCounts}
                showPortfolioControls={showPortfolioControls}
                hasMultiWatchlists={hasMultiWatchlists}
                watchlists={watchlists}
                activeWatchlist={activeWatchlist}
                onSelectWatchlist={onSelectWatchlist}
                onOpenWatchlistManager={onOpenWatchlistManager}
                watchlistStatsActive={watchlistStatsActive}
                onOpenWatchlistStats={onOpenWatchlistStats}
                lastMarketTab={lastMarketTab}
                escapeDisabled={escapeDisabled}
                isDrilledDown={isDrilledDown}
                isSheet={isSheet}
              />

              {isDrilledDown && drillDownOrigin && (
                <SidebarConstituentsHeader
                  originLabel={drillDownOrigin.label}
                  indexName={selectedIndexMeta.name}
                  count={selectedIndexMeta.count}
                  onBack={handleDrillDownBack}
                />
              )}

              {/* Zone C: Universal Search Input */}
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="text"
                  aria-label="Filter or search markets"
                  data-testid="watchlist-search-input"
                  value={filterText}
                  maxLength={64}
                  onChange={(e) => {
                    setFilterText(e.target.value);
                    setFocusedSymbol(null);
                  }}
                  placeholder="Filter or search Yahoo / Binance..."
                  className={`w-full ${
                    isSheet ? "h-11 text-base pr-11" : "h-8 text-xs pr-7"
                  } pl-8 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-cyan-500`}
                />
                {filterText ? (
                  <button
                    type="button"
                    aria-label="Clear market filter"
                    onClick={() => {
                      setFilterText("");
                      setFocusedSymbol(null);
                    }}
                    className={`absolute right-1 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 flex items-center justify-center ${
                      isSheet ? "min-w-[40px] min-h-[40px]" : "p-1"
                    }`}
                  >
                    <X className={isSheet ? "w-4 h-4" : "w-3.5 h-3.5"} />
                  </button>
                ) : (
                  !isSheet && (
                    <kbd
                      aria-hidden="true"
                      className="hidden sm:inline-block absolute right-2 top-1/2 -translate-y-1/2 px-1 rounded border border-slate-200 dark:border-slate-700 text-[10px] font-mono text-slate-400 dark:text-slate-500 leading-tight pointer-events-none"
                    >
                      /
                    </kbd>
                  )
                )}
              </div>

              {/* Stocks Index Selector */}
              {activeTab === "stocks" && !isSearching && indexSelectGroups.length > 0 && (
                <select
                  aria-label="Select stock index"
                  data-testid="stocks-index-select"
                  value={selectedStockIndex}
                  onChange={(e) => setSelectedStockIndex(e.target.value)}
                  className={`w-full ${
                    isSheet ? "h-11 text-base" : "h-8 text-xs"
                  } rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] px-2 font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:border-cyan-500`}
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

              {/* Universal 1D Strategy Signal Filter Chips */}
              {showSignalBar && (
                <SidebarSignalFilterBar
                  signalCounts={signalCounts}
                  activeFilter={stockSignalFilter}
                  onFilterChange={setStockSignalFilter}
                  strategyProgress={strategyProgress}
                  scanUnitLabel={activeTab === "stocks" ? "stocks" : "assets"}
                />
              )}
            </>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Core Markets ({instruments.length || 5})
              </h2>
              {showPortfolioControls ? (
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
                    Positions ({activePortfolioCount})
                  </button>
                </div>
              ) : (
                <span className="text-[10px] text-slate-400 dark:text-slate-500 font-mono">
                  {strategyEnabled ? "1D Strategy" : "24h/Session"}
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* SCROLLABLE BODY */}
      {loading && allCatalogRows.length === 0 ? (
        <div
          data-testid="watchlist-loading"
          className={
            isSheet
              ? "flex-1 min-h-0 flex flex-col overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800"
              : "flex lg:flex-col overflow-x-auto lg:overflow-x-visible divide-x lg:divide-x-0 lg:divide-y divide-slate-200 dark:divide-slate-800"
          }
        >
          {Array.from({ length: 5 }).map((_, idx) => (
            <div
              key={idx}
              className={`p-3 ${
                isSheet ? "w-full" : "min-w-[165px] lg:min-w-0"
              } flex items-center justify-between gap-2 animate-pulse`}
            >
              <div className="space-y-1.5 flex-1">
                <div className="h-3.5 w-16 rounded bg-slate-200 dark:bg-slate-800" />
                <div className="h-3 w-24 rounded bg-slate-200 dark:bg-slate-800" />
              </div>
              <div className="space-y-1.5 text-right">
                <div className="h-3.5 w-16 rounded bg-slate-200 dark:bg-slate-800 ml-auto" />
                <div className="h-3 w-12 rounded bg-slate-200 dark:bg-slate-800 ml-auto" />
              </div>
            </div>
          ))}
        </div>
      ) : error && allCatalogRows.length === 0 ? (
        <div className="p-4 text-xs text-slate-500 dark:text-slate-400">
          <p className="text-rose-600 dark:text-rose-400 font-medium mb-1">
            Watchlist unavailable
          </p>
          <p>{error}</p>
        </div>
      ) : isSearching ? (
        <div
          className={
            isSheet
              ? "flex-1 min-h-0 overflow-y-auto thin-scrollbar"
              : "lg:max-h-[calc(100vh-14rem)] lg:overflow-y-auto thin-scrollbar rounded-b-xl overflow-hidden"
          }
        >
          <SidebarSearchResults
            query={trimmedQuery}
            scopeLabel={activeScopeLabel}
            inScopeRows={inScopeSearchRows}
            everywhereRows={everywhereSearchRows}
            everywhereTotalCount={everywhereTotalCount}
            everywhereTruncated={everywhereTruncated}
            liveExtraResults={liveExtraResults}
            liveLoading={liveLoading}
            liveError={liveError}
            hasLiveSearch={hasLiveSearch}
            onRetryLiveSearch={() => setLiveRetryNonce((n) => n + 1)}
            onSelectSearchResult={
              onSelectSearchResult
                ? (item) => {
                    onSelectSearchResult(item);
                    setFilterText("");
                  }
                : undefined
            }
            onStarSearchResult={
              onStarSearchResult
                ? (item) => {
                    onStarSearchResult(item);
                  }
                : undefined
            }
            onAddSearchResultToPortfolio={
              onAddSearchResultToPortfolio
                ? (item) => {
                    onAddSearchResultToPortfolio(item);
                  }
                : undefined
            }
            renderRow={renderAssetRow}
            isSheet={isSheet}
          />
        </div>
      ) : visibleRows.length === 0 &&
        stockSignalFilter !== "all" &&
        scopeRows.length > 0 ? (
        <div className="p-5 text-xs text-center text-slate-500 dark:text-slate-400 space-y-2">
          <p>No assets match the selected 1D strategy signal filter.</p>
          <button
            type="button"
            onClick={() => setStockSignalFilter("all")}
            className="px-2.5 py-1 rounded border border-cyan-500/50 text-cyan-700 dark:text-cyan-300 font-medium hover:bg-cyan-500/10"
          >
            Reset filter
          </button>
        </div>
      ) : visibleRows.length === 0 && activeTab === "portfolio" ? (
        <div className="p-5 text-xs text-center text-slate-500 dark:text-slate-400 space-y-2">
          <p className="font-medium text-slate-700 dark:text-slate-300">
            No active positions yet
          </p>
          <p>Hover any asset and click the amber briefcase to add a position rule.</p>
          <button
            type="button"
            onClick={() => setActiveTab("pinned")}
            className="text-cyan-700 dark:text-cyan-400 font-medium hover:underline"
          >
            Browse Watchlists
          </button>
        </div>
      ) : visibleRows.length === 0 && activeTab === "pinned" ? (
        <div
          data-testid="watchlist-empty-state"
          className="p-5 text-xs text-center text-slate-500 dark:text-slate-400 space-y-2.5"
        >
          {activeWatchlist && !activeWatchlist.isDefault ? (
            <>
              <p>
                <strong className="text-slate-700 dark:text-slate-200">
                  {activeWatchlist.name}
                </strong>{" "}
                is empty. Star markets from any category or search to add symbols.
              </p>
              {hasExpandedCatalog && (
                <button
                  type="button"
                  onClick={() => searchInputRef.current?.focus()}
                  className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-medium transition-colors"
                >
                  Search assets to add
                </button>
              )}
            </>
          ) : (
            <>
              <p>
                No pinned assets yet. Star markets from any category or restore Core 5.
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
      ) : visibleRows.length === 0 && activeTab === "stocks" ? (
        <div className="p-5 text-xs text-center text-slate-500 dark:text-slate-400 space-y-2">
          <p>No curated constituent stocks available for this index.</p>
        </div>
      ) : (
        <div
          className={
            isSheet
              ? "flex-1 min-h-0 flex flex-col overflow-y-auto thin-scrollbar divide-y divide-slate-200 dark:divide-slate-800"
              : `flex lg:flex-col overflow-x-auto lg:overflow-x-visible lg:max-h-[calc(100vh-14rem)] lg:overflow-y-auto thin-scrollbar divide-x lg:divide-x-0 lg:divide-y divide-slate-200 dark:divide-slate-800 ${
                  activeTab === "stocks" && !isSearching && totalUnpagedCount > STOCK_PAGE_SIZE
                    ? ""
                    : "rounded-b-xl"
                }`
          }
        >
          {visibleRows.map((row) => renderAssetRow(row))}
        </div>
      )}

      {/* Stocks Pagination Footer */}
      {activeTab === "stocks" && !isSearching && totalUnpagedCount > STOCK_PAGE_SIZE && (
        <div
          data-testid="stocks-pagination"
          className={`shrink-0 px-3 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#101725] ${
            isSheet ? "" : "rounded-b-xl"
          } flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums`}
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
              className={`${
                isSheet ? "min-h-[40px] px-3" : "px-2 py-0.5"
              } rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-cyan-500 disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-0.5`}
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
              className={`${
                isSheet ? "min-h-[40px] px-3" : "px-2 py-0.5"
              } rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-cyan-500 disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-0.5`}
            >
              Next
              <ChevronRight className="w-3 h-3" />
            </button>
          </div>
        </div>
      )}

      {starPopover &&
        watchlists &&
        onToggleSymbolInWatchlist &&
        onQuickCreateWatchlistWithSymbol && (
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
