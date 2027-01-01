import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Search,
  X,
} from "lucide-react";
import { WatchlistStarPopover } from "./WatchlistStarPopover";
import { ActiveRulesStrip } from "./sidebar/ActiveRulesStrip";
import { ActiveTargetBar } from "./sidebar/ActiveTargetBar";
import { LivePresetBar, type StockSortMode } from "./sidebar/LivePresetBar";
import { MarketDirectoryCombobox } from "./sidebar/MarketDirectoryCombobox";
import { QuickMarketChipStrip } from "./sidebar/QuickMarketChipStrip";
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
import { hasPositionCostBasis } from "../hooks/useIbkrAccount";
import { isReadOnlyWatchlistId, type IbkrPosition } from "../types/ibkr";
import { formatMoneyInCurrency } from "../utils/format";
import type {
  CatalogInstrument,
  InstrumentSummary,
  SearchResultItem,
} from "../types/market";
import type {
  PortfolioActiveIntervalRow,
  PortfolioAnalyticsResult,
  PortfolioWatchlist,
  WatchlistIndexRule,
  WatchlistRuleMode,
} from "../types/portfolio";
import {
  STOCK_PAGE_SIZE,
  buildConstituentsByIndex,
  buildMarketDirectoryItems,
  formatIndexDisplayLabel,
  getActiveMarketScopeId,
  isMarketScopeId,
  type MarketDirectoryItem,
} from "../utils/stockIndices";
import {
  rankIndexConstituents,
  resolveAllWatchlists,
  type ResolvedWatchlistMembership,
} from "../utils/watchlistRules";

export type { WatchlistTab, StockSignalFilter };

const RAIL_VIRTUALIZE_THRESHOLD = 50;

interface WatchlistRailProps {
  instruments: InstrumentSummary[];
  catalog?: readonly CatalogInstrument[];
  quotesBySymbol?: Readonly<Record<string, InstrumentSummary>>;
  pinnedSymbols?: readonly string[];
  watchlists?: readonly PortfolioWatchlist[];
  resolvedMembershipsById?: ReadonlyMap<string, ResolvedWatchlistMembership>;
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
  onCreateWatchlist?: (
    name: string
  ) => { ok: boolean; error?: string; watchlist?: PortfolioWatchlist };
  onUpsertIndexRule?: (
    watchlistId: string,
    input: { indexId: string; mode: WatchlistRuleMode; value: number | null; preserveExclusions?: boolean }
  ) => { ok: boolean; error?: string };
  onRemoveIndexRule?: (watchlistId: string, indexId: string) => void;
  onConvertRuleToStatic?: (watchlistId: string, indexId: string) => void;
  onExcludeSymbolFromRule?: (watchlistId: string, indexId: string, symbol: string) => void;
  onRestoreAllExcludedForRule?: (watchlistId: string, indexId: string) => void;
  onNotifyToast?: (message: string, onUndo?: () => void) => void;
  onVisibleSymbolsChange?: (symbols: string[]) => void;
  onOpenWatchlistManager?: (initialMode?: "manage" | "create") => void;
  watchlistStatsActive?: boolean;
  activeStatsScope?: string | null;
  onOpenWatchlistStats?: () => void;
  onOpenMarketStats?: (marketScopeId: string) => void;
  onMarketSelectionChange?: (marketScopeId: string) => void;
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
  ibkrHeldBySymbol?: ReadonlyMap<string, IbkrPosition>;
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
  resolvedMembershipsById: parentResolvedMemberships,
  activeWatchlistId,
  onSelectWatchlist,
  onToggleSymbolInWatchlist,
  onQuickCreateWatchlistWithSymbol,
  onCreateWatchlist,
  onUpsertIndexRule,
  onRemoveIndexRule,
  onConvertRuleToStatic,
  onExcludeSymbolFromRule,
  onRestoreAllExcludedForRule,
  onNotifyToast,
  onVisibleSymbolsChange,
  onOpenWatchlistManager,
  ibkrHeldBySymbol,
  watchlistStatsActive = false,
  activeStatsScope = null,
  onOpenWatchlistStats,
  onOpenMarketStats,
  onMarketSelectionChange,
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
  const [stockSortMode, setStockSortMode] = useState<StockSortMode>("market_cap");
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
  const listScrollRef = useRef<HTMLDivElement | null>(null);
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

  // Mutation target for star / quick-toggle actions. The virtual IBKR Holdings list
  // is read-only, so fall back to an editable list while it is the viewed list.
  const targetWatchlist = useMemo(() => {
    if (!activeWatchlist) return null;
    if (!isReadOnlyWatchlistId(activeWatchlist.id)) return activeWatchlist;
    const editable = (watchlists ?? []).filter((w) => !isReadOnlyWatchlistId(w.id));
    return editable.find((w) => w.isDefault) ?? editable[0] ?? null;
  }, [activeWatchlist, watchlists]);

  const resolvedMemberships = useMemo(() => {
    if (parentResolvedMemberships) return parentResolvedMemberships;
    if (!watchlists || watchlists.length === 0) return new Map<string, ResolvedWatchlistMembership>();
    return resolveAllWatchlists(watchlists, catalog);
  }, [parentResolvedMemberships, watchlists, catalog]);

  const resolvedCountById = useMemo(() => {
    const map = new Map<string, number>();
    for (const [id, m] of resolvedMemberships.entries()) {
      map.set(id, m.resolvedSymbols.length);
    }
    return map;
  }, [resolvedMemberships]);

  const activeMembership = activeWatchlist
    ? resolvedMemberships.get(activeWatchlist.id)
    : undefined;

  const targetMembership = targetWatchlist
    ? resolvedMemberships.get(targetWatchlist.id)
    : undefined;

  const effectivePinnedSymbols = activeWatchlist
    ? activeMembership?.resolvedSymbols ?? activeWatchlist.symbols
    : pinnedSymbols;

  const membershipsBySymbol = useMemo(() => {
    const map = new Map<string, PortfolioWatchlist[]>();
    if (!watchlists) return map;
    for (const wl of watchlists) {
      const syms = resolvedMemberships.get(wl.id)?.resolvedSymbols ?? wl.symbols;
      for (const sym of syms) {
        const list = map.get(sym);
        if (list) list.push(wl);
        else map.set(sym, [wl]);
      }
    }
    return map;
  }, [watchlists, resolvedMemberships]);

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
  const setSelectedStockIndex = useCallback(
    (idxSym: string) => {
      setFocusedSymbol(null);
      if (onSelectStockIndex) {
        onSelectStockIndex(idxSym);
      } else {
        setInternalStockIndex(idxSym);
        setInternalStockPage(0);
        setInternalSignalFilter("all");
      }
    },
    [onSelectStockIndex]
  );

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
    if (
      tabToScope(targetTab) === "markets" &&
      isMarketScopeId(activeStatsScope)
    ) {
      const nextMarketScope = getActiveMarketScopeId(targetTab, selectedStockIndex);
      if (nextMarketScope) {
        onMarketSelectionChange?.(nextMarketScope);
      }
    }
  }, [
    drillDownOrigin,
    setActiveTab,
    activeStatsScope,
    selectedStockIndex,
    onMarketSelectionChange,
  ]);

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

  const rankedStockResult = useMemo(
    () => rankIndexConstituents(catalog, selectedStockIndex),
    [catalog, selectedStockIndex]
  );

  const rankBySymbol = useMemo(() => {
    const map = new Map<string, number>();
    for (const entry of rankedStockResult.ranked) {
      map.set(entry.instrument.symbol.toUpperCase(), entry.rank);
    }
    return map;
  }, [rankedStockResult]);

  const indexTotalsMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const [idx, list] of constituentsByIndex.entries()) {
      map.set(idx.toUpperCase(), list.length);
    }
    return map;
  }, [constituentsByIndex]);

  const marketDirectoryItems = useMemo<MarketDirectoryItem[]>(
    () => buildMarketDirectoryItems(constituentsByIndex, tabCounts),
    [constituentsByIndex, tabCounts]
  );

  const selectedDirectoryId =
    activeTab === "stocks" ? `index:${selectedStockIndex.toUpperCase()}` : `tab:${activeTab}`;

  const quickMarketChips = useMemo(() => {
    const preferredOrder = [
      "tab:indices",
      "index:US500",
      "index:US100",
      "index:IBEX35",
      "index:DAX40",
      "index:FTSE100",
      "tab:crypto",
      "tab:commodities",
      "tab:etfs",
      "tab:crypto_etfs",
    ];
    const byId = new Map(marketDirectoryItems.map((i) => [i.id, i]));
    const out: MarketDirectoryItem[] = [];
    for (const id of preferredOrder) {
      const found = byId.get(id);
      if (found && (found.count > 0 || id === selectedDirectoryId)) {
        out.push(found);
      }
    }
    if (
      selectedDirectoryId &&
      !out.some((i) => i.id === selectedDirectoryId) &&
      byId.has(selectedDirectoryId)
    ) {
      out.splice(1, 0, byId.get(selectedDirectoryId)!);
    }
    return out;
  }, [marketDirectoryItems, selectedDirectoryId]);

  const handleSelectDirectoryItem = useCallback(
    (item: MarketDirectoryItem) => {
      if (item.section === "stocks_by_index" && item.indexSymbol) {
        setSelectedStockIndex(item.indexSymbol);
        if (activeTab !== "stocks") {
          setActiveTab("stocks");
        }
        onMarketSelectionChange?.(item.id);
        return;
      }
      const tab = item.id.replace("tab:", "") as WatchlistTab;
      setActiveTab(tab);
      onMarketSelectionChange?.(item.id);
    },
    [setSelectedStockIndex, activeTab, setActiveTab, onMarketSelectionChange]
  );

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
      if (rankedStockResult.ranked.length > 0) {
        const useMcap =
          stockSortMode === "market_cap" && rankedStockResult.hasMarketCapData;
        const ordered = useMcap
          ? rankedStockResult.ranked.map((e) => e.instrument)
          : [...rankedStockResult.ranked]
              .map((e) => e.instrument)
              .sort((a, b) => a.symbol.localeCompare(b.symbol));
        return ordered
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
    rankedStockResult,
    stockSortMode,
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

  const shouldVirtualizeList =
    !isSearching && visibleRows.length > RAIL_VIRTUALIZE_THRESHOLD;

  const rowVirtualizer = useVirtualizer({
    count: shouldVirtualizeList ? visibleRows.length : 0,
    getScrollElement: () => listScrollRef.current,
    estimateSize: () => 58,
    overscan: 8,
  });

  const virtualItems = shouldVirtualizeList ? rowVirtualizer.getVirtualItems() : null;

  // Report visible symbol window (bounded to <= 48 symbols) for 60s quote polling
  useEffect(() => {
    if (!onVisibleSymbolsChange) return;
    if (shouldVirtualizeList && virtualItems && virtualItems.length > 0) {
      const slice = virtualItems
        .slice(0, 48)
        .map((vi) => visibleRows[vi.index]?.symbol)
        .filter((s): s is string => Boolean(s));
      onVisibleSymbolsChange(slice);
      return;
    }
    onVisibleSymbolsChange(visibleRows.slice(0, 48).map((r) => r.symbol));
  }, [onVisibleSymbolsChange, shouldVirtualizeList, virtualItems, visibleRows]);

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
      } else if (shouldVirtualizeList) {
        // Row is outside the virtualized window (not mounted) — scroll it into range.
        const rowIdx = visibleRows.findIndex((r) => r.symbol === nextSym);
        if (rowIdx >= 0) rowVirtualizer.scrollToIndex(rowIdx, { align: "auto" });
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

  const activeIndexRule = useMemo<WatchlistIndexRule | null>(() => {
    if (!targetWatchlist?.rules) return null;
    const key = selectedStockIndex.trim().toUpperCase();
    return targetWatchlist.rules.find((r) => r.indexId === key) ?? null;
  }, [targetWatchlist, selectedStockIndex]);

  const handleQuickToggleTarget = useCallback(
    (symbol: string) => {
      if (targetWatchlist && onToggleSymbolInWatchlist) {
        const had = targetWatchlist.symbols.includes(symbol);
        const res = onToggleSymbolInWatchlist(targetWatchlist.id, symbol);
        if (res.ok && onNotifyToast) {
          onNotifyToast(
            `${had ? "Removed" : "Added"} ${symbol} ${had ? "from" : "to"} ${targetWatchlist.name}`,
            () => {
              onToggleSymbolInWatchlist(targetWatchlist.id, symbol);
            }
          );
        } else if (!res.ok && res.error && onNotifyToast) {
          onNotifyToast(res.error);
        }
        return;
      }
      onTogglePin?.(symbol);
    },
    [targetWatchlist, onToggleSymbolInWatchlist, onTogglePin, onNotifyToast]
  );

  const starPopoverRuleHits = useMemo(() => {
    const map = new Map<string, WatchlistIndexRule>();
    if (!starPopover || !watchlists) return map;
    for (const wl of watchlists) {
      const hit = resolvedMemberships
        .get(wl.id)
        ?.ruleSourceBySymbol.get(starPopover.symbol);
      if (hit) map.set(wl.id, hit);
    }
    return map;
  }, [starPopover, watchlists, resolvedMemberships]);

  const renderAssetRow = (row: WatchlistDisplayRow) => {
    const memberLists = membershipsBySymbol.get(row.symbol) ?? [];
    const useSmartPopover =
      Boolean(watchlists && watchlists.length >= 1) &&
      Boolean(onToggleSymbolInWatchlist);
    const inTargetManual = targetMembership
      ? targetMembership.manualSet.has(row.symbol)
      : pinnedSet?.has(row.symbol) ?? false;
    const targetRuleHit = targetMembership?.ruleSourceBySymbol.get(row.symbol) ?? null;
    const isExcludedFromRule =
      activeTab === "stocks" && activeIndexRule
        ? activeIndexRule.excludedSymbols.includes(row.symbol)
        : false;
    const rankBadge =
      activeTab === "stocks" &&
      stockSortMode === "market_cap" &&
      rankedStockResult.hasMarketCapData
        ? rankBySymbol.get(row.symbol.toUpperCase()) ?? null
        : null;

    const ibkrPos = ibkrHeldBySymbol?.get(row.symbol);
    const ibkrHeldTitle = ibkrPos
      ? hasPositionCostBasis(ibkrPos)
        ? `Held in IBKR: ${ibkrPos.quantity} @ ${formatMoneyInCurrency(ibkrPos.avg_cost, ibkrPos.currency, { decimals: 2 })}`
        : `Held in IBKR: ${ibkrPos.quantity} (cost basis unavailable)`
      : null;
    const isReadOnlyActive =
      activeTab === "pinned" && isReadOnlyWatchlistId(activeWatchlist?.id);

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
        rankBadge={rankBadge}
        isInTargetManual={inTargetManual}
        targetRuleHit={targetRuleHit}
        isExcludedFromRule={isExcludedFromRule}
        targetWatchlistName={targetWatchlist?.name ?? "Pinned"}
        isPinned={pinnedSet?.has(row.symbol) ?? false}
        memberLists={memberLists.filter((wl) => !isReadOnlyWatchlistId(wl.id))}
        useSmartPopover={useSmartPopover}
        hasPinAction={!isReadOnlyActive && Boolean(onTogglePin || onToggleSymbolInWatchlist)}
        hasPortfolioAction={Boolean(onOpenMembershipDialog)}
        hasViewStocksAction={Boolean(onViewIndexStocks)}
        ibkrHeldTitle={ibkrHeldTitle}
        onSelectSymbol={onSelectSymbol}
        onViewIndexStocks={handleViewIndexStocksClick}
        onTogglePin={onTogglePin}
        onQuickToggleTarget={handleQuickToggleTarget}
        onExcludeFromRule={
          targetWatchlist && onExcludeSymbolFromRule
            ? (idxId, sym) => {
                onExcludeSymbolFromRule(targetWatchlist.id, idxId, sym);
                onNotifyToast?.(`Excluded ${sym} from ${idxId} rule in ${targetWatchlist.name}`);
              }
            : undefined
        }
        onUnavailableTap={(sym) =>
          onNotifyToast?.(`${sym}: Data feed unavailable — cannot add manually.`)
        }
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
          : "w-full bg-white dark:bg-[#131b2b] border border-slate-200 dark:border-slate-800 rounded-xl overflow-visible min-w-0 flex flex-col"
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
                watchlistStatsActive={watchlistStatsActive && !isMarketScopeId(activeStatsScope)}
                onOpenWatchlistStats={onOpenWatchlistStats}
                lastMarketTab={lastMarketTab}
                escapeDisabled={escapeDisabled}
                isDrilledDown={isDrilledDown}
                isSheet={isSheet}
                hideMarketChips={tabToScope(activeTab) === "markets" && !isDrilledDown}
                resolvedCountById={resolvedCountById}
              />

              {/* Active Target Watchlist Bar (Markets scope) */}
              {tabToScope(activeTab) === "markets" &&
                activeWatchlist &&
                watchlists &&
                onSelectWatchlist && (
                  <ActiveTargetBar
                    watchlists={watchlists.filter((wl) => !isReadOnlyWatchlistId(wl.id))}
                    activeWatchlist={
                      isReadOnlyWatchlistId(activeWatchlist.id)
                        ? (watchlists.find((wl) => !isReadOnlyWatchlistId(wl.id) && wl.isDefault) ??
                            watchlists.find((wl) => !isReadOnlyWatchlistId(wl.id)) ??
                            activeWatchlist)
                        : activeWatchlist
                    }
                    resolvedCountById={resolvedCountById}
                    onSelectWatchlist={onSelectWatchlist}
                    onCreateWatchlist={
                      onCreateWatchlist ??
                      ((name) =>
                        onQuickCreateWatchlistWithSymbol
                          ? onQuickCreateWatchlistWithSymbol(name, "")
                          : { ok: false, error: "Unavailable" })
                    }
                    onOpenManage={() => onOpenWatchlistManager?.("manage")}
                  />
                )}

              {/* Grouped Market Directory Combobox + Stats Button + Untruncated Quick Chips */}
              {tabToScope(activeTab) === "markets" && !isDrilledDown && (
                <div className="space-y-1.5">
                  <div
                    data-testid="market-switcher-bar"
                    className="flex items-center gap-1.5"
                  >
                    <div className="flex-1 min-w-0">
                      <MarketDirectoryCombobox
                        items={marketDirectoryItems}
                        selectedId={selectedDirectoryId}
                        onSelect={handleSelectDirectoryItem}
                      />
                    </div>
                    {onOpenMarketStats && (
                      <button
                        type="button"
                        data-testid="market-stats-btn"
                        aria-pressed={
                          watchlistStatsActive && activeStatsScope === selectedDirectoryId
                        }
                        onClick={() => onOpenMarketStats(selectedDirectoryId)}
                        title="Market strategy stats"
                        aria-label="Market strategy stats"
                        className={`${
                          isSheet ? "h-11" : "min-h-[34px] h-[34px]"
                        } px-2.5 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1 shrink-0 transition-colors ${
                          watchlistStatsActive && activeStatsScope === selectedDirectoryId
                            ? "border-cyan-500 bg-cyan-600 text-white dark:bg-cyan-500 dark:text-slate-950 font-semibold"
                            : "border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] text-cyan-700 dark:text-cyan-400 hover:border-cyan-500"
                        }`}
                      >
                        <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Stats</span>
                      </button>
                    )}
                  </div>
                  <QuickMarketChipStrip
                    items={quickMarketChips}
                    selectedId={selectedDirectoryId}
                    onSelect={handleSelectDirectoryItem}
                    compact={!isSheet}
                  />
                </div>
              )}

              {/* Active Live Rules strip (Watchlists tab) */}
              {activeTab === "pinned" &&
                activeWatchlist &&
                (activeWatchlist.rules?.length ?? 0) > 0 &&
                onRemoveIndexRule &&
                onConvertRuleToStatic &&
                onRestoreAllExcludedForRule && (
                  <ActiveRulesStrip
                    rules={activeWatchlist.rules ?? []}
                    indexTotals={indexTotalsMap}
                    onJumpToIndex={(idxId) => {
                      setSelectedStockIndex(idxId);
                      setActiveTab("stocks");
                    }}
                    onRemoveRule={(idxId) => {
                      onRemoveIndexRule(activeWatchlist.id, idxId);
                      onNotifyToast?.(`Removed ${idxId} live rule from ${activeWatchlist.name}`);
                    }}
                    onConvertRuleToStatic={(idxId) => {
                      onConvertRuleToStatic(activeWatchlist.id, idxId);
                      onNotifyToast?.(`Converted ${idxId} live rule to static symbols`);
                    }}
                    onRestoreExcluded={(idxId) => {
                      onRestoreAllExcludedForRule(activeWatchlist.id, idxId);
                      onNotifyToast?.(`Restored excluded symbols for ${idxId}`);
                    }}
                  />
                )}

              {isDrilledDown && drillDownOrigin && (
                <div
                  data-testid="constituents-header-row"
                  className="flex items-center gap-1.5"
                >
                  <SidebarConstituentsHeader
                    originLabel={drillDownOrigin.label}
                    indexName={selectedIndexMeta.name}
                    count={selectedIndexMeta.count}
                    onBack={handleDrillDownBack}
                    className="flex-1 min-w-0"
                  />
                  {onOpenMarketStats && (
                    <button
                      type="button"
                      data-testid="constituents-stats-btn"
                      aria-pressed={
                        watchlistStatsActive &&
                        activeStatsScope === `index:${selectedStockIndex.toUpperCase()}`
                      }
                      onClick={() =>
                        onOpenMarketStats(`index:${selectedStockIndex.toUpperCase()}`)
                      }
                      title="Index constituents strategy stats"
                      aria-label="Index constituents strategy stats"
                      className={`${
                        isSheet ? "h-11" : "h-8"
                      } px-2.5 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1 shrink-0 transition-colors ${
                        watchlistStatsActive &&
                        activeStatsScope === `index:${selectedStockIndex.toUpperCase()}`
                          ? "border-cyan-500 bg-cyan-600 text-white dark:bg-cyan-500 dark:text-slate-950 font-semibold"
                          : "border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] text-cyan-700 dark:text-cyan-400 hover:border-cyan-500"
                      }`}
                    >
                      <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Stats</span>
                    </button>
                  )}
                </div>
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

              {/* Live Index Preset Bar (when viewing any constituent-backed index) */}
              {activeTab === "stocks" &&
                !isSearching &&
                rankedStockResult.totalCount > 0 &&
                targetWatchlist &&
                onUpsertIndexRule && (
                  <LivePresetBar
                    indexId={selectedStockIndex.toUpperCase()}
                    indexLabel={formatIndexDisplayLabel(selectedStockIndex).split(" · ")[1] ?? selectedStockIndex}
                    totalCount={rankedStockResult.totalCount}
                    hasMarketCapData={rankedStockResult.hasMarketCapData}
                    targetWatchlistName={targetWatchlist.name}
                    activeRule={activeIndexRule}
                    sortMode={stockSortMode}
                    onChangeSortMode={setStockSortMode}
                    compact={!isSheet}
                    onApplyPreset={(mode, value) => {
                      const res = onUpsertIndexRule(targetWatchlist.id, {
                        indexId: selectedStockIndex,
                        mode,
                        value,
                        preserveExclusions: false,
                      });
                      if (res.ok) {
                        const label =
                          mode === "all"
                            ? "All"
                            : mode === "top_n"
                              ? `Top ${value}`
                              : `Top ${value}%`;
                        onNotifyToast?.(
                          `Live rule set: ${selectedStockIndex.toUpperCase()} ${label} in ${targetWatchlist.name}`
                        );
                      } else if (res.error) {
                        onNotifyToast?.(res.error);
                      }
                    }}
                    onRemoveRule={() => {
                      onRemoveIndexRule?.(targetWatchlist.id, selectedStockIndex);
                      onNotifyToast?.(
                        `Removed ${selectedStockIndex.toUpperCase()} live rule from ${targetWatchlist.name}`
                      );
                    }}
                    onConvertRuleToStatic={() => {
                      onConvertRuleToStatic?.(targetWatchlist.id, selectedStockIndex);
                      onNotifyToast?.(
                        `Converted ${selectedStockIndex.toUpperCase()} rule to static symbols`
                      );
                    }}
                  />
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
          ref={listScrollRef}
          className={
            isSheet
              ? "flex-1 min-h-0 flex flex-col overflow-y-auto overscroll-y-contain thin-scrollbar divide-y divide-slate-200 dark:divide-slate-800"
              : shouldVirtualizeList
                ? `flex flex-col max-h-[calc(100vh-14rem)] overflow-y-auto overscroll-y-contain thin-scrollbar divide-y divide-slate-200 dark:divide-slate-800 ${
                    activeTab === "stocks" && !isSearching && totalUnpagedCount > STOCK_PAGE_SIZE
                      ? ""
                      : "rounded-b-xl"
                  }`
                : `flex lg:flex-col overflow-x-auto lg:overflow-x-visible lg:max-h-[calc(100vh-14rem)] lg:overflow-y-auto overscroll-y-contain thin-scrollbar divide-x lg:divide-x-0 lg:divide-y divide-slate-200 dark:divide-slate-800 ${
                    activeTab === "stocks" && !isSearching && totalUnpagedCount > STOCK_PAGE_SIZE
                      ? ""
                      : "rounded-b-xl"
                  }`
          }
        >
          {shouldVirtualizeList && virtualItems ? (
            <div
              className="relative w-full"
              style={{ height: `${rowVirtualizer.getTotalSize()}px` }}
            >
              {virtualItems.map((vi) => {
                const row = visibleRows[vi.index];
                if (!row) return null;
                return (
                  <div
                    key={row.symbol}
                    data-index={vi.index}
                    ref={rowVirtualizer.measureElement}
                    style={{
                      position: "absolute",
                      top: 0,
                      left: 0,
                      width: "100%",
                      transform: `translateY(${vi.start}px)`,
                    }}
                    className="border-b border-slate-200 dark:border-slate-800"
                  >
                    {renderAssetRow(row)}
                  </div>
                );
              })}
            </div>
          ) : (
            visibleRows.map((row) => renderAssetRow(row))
          )}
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
            watchlists={watchlists.filter((wl) => !isReadOnlyWatchlistId(wl.id))}
            resolvedCountById={resolvedCountById}
            ruleSourceByWatchlistId={starPopoverRuleHits}
            inPortfolio={activePortfolioBySymbol.has(starPopover.symbol)}
            escapeDisabled={escapeDisabled}
            onClose={() => setStarPopover(null)}
            onToggleSymbol={onToggleSymbolInWatchlist}
            onExcludeFromRule={
              onExcludeSymbolFromRule
                ? (wlId, idxId, sym) => {
                    onExcludeSymbolFromRule(wlId, idxId, sym);
                    onNotifyToast?.(`Excluded ${sym} from ${idxId} live rule`);
                  }
                : undefined
            }
            onQuickCreate={onQuickCreateWatchlistWithSymbol}
            onOpenPortfolioPosition={onOpenMembershipDialog}
            onOpenManager={() => onOpenWatchlistManager?.("manage")}
          />
        )}
    </aside>
  );
}
