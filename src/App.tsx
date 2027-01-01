import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AccountMenu } from "./components/AccountMenu";
import { AuthLayout } from "./components/AuthLayout";
import { ChangePasswordModal } from "./components/ChangePasswordModal";
import { ChartHeader } from "./components/ChartHeader";
import {
  ChartEmptyState,
  ChartErrorState,
  ChartLoadingState,
  StaleBanner,
} from "./components/ChartStates";
import { ChartToolbar } from "./components/ChartToolbar";
import { CohortCrosshairCard } from "./components/CohortCrosshairCard";
import { ComparatorView } from "./components/ComparatorView";
import { RecentEntriesView } from "./components/RecentEntriesView";
import { useRecentEntries } from "./hooks/useRecentEntries";
import { Header } from "./components/Header";
import { IbkrAccountView } from "./components/IbkrAccountView";
import {
  InfoGuideDrawer,
  type GuideLiveSnapshot,
} from "./components/InfoGuideDrawer";
import { LoginView } from "./components/LoginView";
import { MarketChart } from "./components/MarketChart";
import { MobileBottomNav } from "./components/MobileBottomNav";
import { MobileWatchlistSheet } from "./components/MobileWatchlistSheet";
import { OhlcLegend } from "./components/OhlcLegend";
import { PortfolioMembershipDialog } from "./components/PortfolioMembershipDialog";
import { PortfolioWorkspaceView } from "./components/PortfolioWorkspaceView";
import { StrategyPanel } from "./components/StrategyPanel";
import { StrategyToolbarControl } from "./components/StrategyToolbarControl";
import {
  WatchlistRail,
  type StockSignalFilter,
  type WatchlistTab,
} from "./components/WatchlistRail";
import {
  SIDEBAR_STATE_STORAGE_KEY,
  isValidWatchlistTab,
} from "./components/sidebar/types";
import { WatchlistManagerModal } from "./components/WatchlistManagerModal";
import { WatchlistStrategyStatsView } from "./components/WatchlistStrategyStatsView";
import { UndoToast, type UndoToastState } from "./components/UndoToast";
import {
  STOCK_PAGE_SIZE,
  buildConstituentsByIndex,
  buildMarketDirectoryItems,
  countMarketGroups,
  getActiveMarketScopeId,
  isMarketScopeId,
  resolveMarketScopeSymbols,
} from "./utils/stockIndices";
import { resolveAllWatchlists } from "./utils/watchlistRules";
import { IBKR_WATCHLIST_ID, isReadOnlyWatchlistId } from "./types/ibkr";
import type { WatchlistRuleMode } from "./types/portfolio";
import { AlertCircle, Loader2 } from "lucide-react";
import type { AuthUser } from "./api/client";
import { useAppRoute } from "./hooks/useAppRoute";
import { useAuth } from "./hooks/useAuth";
import { useCandleCache } from "./hooks/useCandleCache";
import { useComparatorData } from "./hooks/useComparatorData";
import { useIbkrAccount } from "./hooks/useIbkrAccount";
import { useIsMobile } from "./hooks/useIsMobile";
import { useMarketData } from "./hooks/useMarketData";
import {
  catalogToCustomInstrument,
  usePinnedWatchlist,
} from "./hooks/usePinnedWatchlist";
import { usePortfolioSimulation } from "./hooks/usePortfolioSimulation";
import { usePortfolioSync } from "./hooks/usePortfolioSync";
import { useTheme } from "./hooks/useTheme";
import { useWatchlistStrategy } from "./hooks/useWatchlistStrategy";
import { DEFAULT_STRATEGY_ID, getStrategyById } from "./strategies/registry";
import {
  DEFAULT_NORM200_PARAMS,
  type Norm200StrategyParams,
  type StrategyChartEvent,
  type StrategyId,
} from "./strategies/types";
import {
  DEFAULT_STD_DEV_OPTION,
  type Candle,
  type CatalogInstrument,
  type ChartType,
  type CrosshairReadout,
  type InfoGuideTab,
  type NormPeriod,
  type PriceScaleModeOption,
  type SearchResultItem,
  type StdDevOption,
  type ThemeMode,
} from "./types/market";
import type {
  CustomPortfolioInstrument,
  PortfolioWatchlist,
} from "./types/portfolio";
import { getActiveIntervalForSymbol } from "./utils/portfolioEngine";
import {
  COMPARATOR_PERIODS,
  computeComparatorData,
  getAssetColor,
} from "./utils/comparator";
import {
  epochSecondsToIsoDate,
  formatPrice,
  formatSignedPercent,
  formatUtcTimeOnly,
} from "./utils/format";
import { computeIndicators, computeMaSpeedAverages } from "./utils/indicators";
import {
  DEFAULT_STRATEGY_LAYER_VISIBILITY,
  type StrategyLayerVisibility,
} from "./utils/strategyPrimitive";
import {
  buildLocationHref,
  buildLoginHref,
  buildTerminalHref,
  parseAuthRoute,
  resolveSelectedAssets,
  sanitizeReturnTo,
  terminalUrlStateToParams,
} from "./utils/urlState";

const FALLBACK_CATALOG_SYMBOLS = [
  "US500",
  "US100",
  "XAUUSD",
  "XAGUSD",
  "BTCUSD",
] as const;

function customToCatalogInstrument(
  item: CustomPortfolioInstrument
): CatalogInstrument {
  return {
    symbol: item.symbol,
    name: item.name,
    category: item.category,
    group: item.group,
    asset_class: item.assetClass,
    currency: item.currency,
    decimals: item.decimals,
    provider: item.provider,
    upstream_symbol: item.upstreamSymbol,
    curated: false,
  };
}

interface AuthenticatedAppProps {
  user: AuthUser;
  theme: ThemeMode;
  toggleTheme: () => void;
  onSignOut: () => Promise<void>;
  onSignOutAll: () => Promise<void>;
  onChangePassword: (currentPassword: string, newPassword: string) => Promise<AuthUser>;
}

function AuthenticatedApp({
  user,
  theme,
  toggleTheme,
  onSignOut,
  onSignOutAll,
  onChangePassword,
}: AuthenticatedAppProps) {
  const {
    view,
    terminalView,
    statsScope,
    comparator,
    terminalStrategy,
    setView,
    setTerminalView,
    setStatsScope,
    updateComparator,
    updateTerminalStrategy,
  } = useAppRoute();
  const candleCache = useCandleCache();

  const pinnedWatchlist = usePinnedWatchlist();
  const pinnedWatchlistRef = useRef(pinnedWatchlist);
  pinnedWatchlistRef.current = pinnedWatchlist;

  const portfolioSync = usePortfolioSync({
    accountUsername: user.username,
    getWorkspaceDefaults: () => ({
      pinnedSymbols: pinnedWatchlistRef.current.pinnedSymbols,
      watchlists: pinnedWatchlistRef.current.watchlists,
      customInstruments: pinnedWatchlistRef.current.customInstruments,
    }),
  });
  const [watchlistTab, setWatchlistTab] = useState<WatchlistTab>(() => {
    if (typeof window === "undefined") return "pinned";
    try {
      const raw = window.localStorage.getItem(SIDEBAR_STATE_STORAGE_KEY);
      if (!raw) return "pinned";
      const parsed = JSON.parse(raw) as { tab?: unknown };
      return isValidWatchlistTab(parsed?.tab) ? parsed.tab : "pinned";
    } catch {
      return "pinned";
    }
  });
  const [watchlistManagerState, setWatchlistManagerState] = useState<{
    open: boolean;
    mode: "manage" | "create";
  }>({ open: false, mode: "manage" });
  const [selectedStockIndex, setSelectedStockIndex] = useState<string>(() => {
    if (typeof window === "undefined") return "US500";
    try {
      const raw = window.localStorage.getItem(SIDEBAR_STATE_STORAGE_KEY);
      if (!raw) return "US500";
      const parsed = JSON.parse(raw) as { stockIndex?: unknown };
      if (typeof parsed?.stockIndex !== "string") return "US500";
      const candidate = parsed.stockIndex.trim().toUpperCase();
      return /^[A-Z0-9^._-]{1,16}$/.test(candidate) ? candidate : "US500";
    } catch {
      return "US500";
    }
  });
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(
        SIDEBAR_STATE_STORAGE_KEY,
        JSON.stringify({ tab: watchlistTab, stockIndex: selectedStockIndex })
      );
    } catch {
      // Ignore storage quota or private browsing errors
    }
  }, [watchlistTab, selectedStockIndex]);
  const [stockPage, setStockPage] = useState(0);
  const [stockSignalFilter, setStockSignalFilter] =
    useState<StockSignalFilter>("all");
  const isMobile = useIsMobile();
  const [mobileWatchlistOpen, setMobileWatchlistOpen] = useState(false);

  useEffect(() => {
    if ((!isMobile || view !== "terminal") && mobileWatchlistOpen) {
      setMobileWatchlistOpen(false);
    }
  }, [isMobile, view, mobileWatchlistOpen]);
  const [knownCatalog, setKnownCatalog] = useState<CatalogInstrument[]>([]);

  const constituentsByIndex = useMemo(
    () => buildConstituentsByIndex(knownCatalog),
    [knownCatalog]
  );

  useEffect(() => {
    if (constituentsByIndex.size === 0) return;
    if (!constituentsByIndex.has(selectedStockIndex.toUpperCase())) {
      const fallback = constituentsByIndex.has("US500")
        ? "US500"
        : [...constituentsByIndex.keys()][0];
      if (fallback) {
        setSelectedStockIndex(fallback);
        setStockPage(0);
        setStockSignalFilter("all");
      }
    }
  }, [constituentsByIndex, selectedStockIndex]);

  const handleViewIndexStocks = useCallback(
    (indexSymbol: string) => {
      const upper = indexSymbol.toUpperCase();
      setSelectedStockIndex(upper);
      setStockPage(0);
      setStockSignalFilter("all");
      setWatchlistTab("stocks");
      if (terminalView === "watchlist-stats") {
        setStatsScope(`index:${upper}`);
      }
    },
    [terminalView, setStatsScope]
  );

  const [ibkrCatalogShadow, setIbkrCatalogShadow] = useState<CustomPortfolioInstrument[]>([]);
  const [ibkrWatchlistSelected, setIbkrWatchlistSelected] = useState(false);

  const customCatalogInstruments = useMemo(() => {
    const base = pinnedWatchlist.customInstruments.map(customToCatalogInstrument);
    const seen = new Set(base.map((item) => item.symbol.toUpperCase()));
    for (const ibkrItem of ibkrCatalogShadow) {
      const sym = ibkrItem.symbol.toUpperCase();
      if (!seen.has(sym)) {
        seen.add(sym);
        base.push(customToCatalogInstrument(ibkrItem));
      }
    }
    return base;
  }, [pinnedWatchlist.customInstruments, ibkrCatalogShadow]);

  const portfolioActiveSymbols = useMemo(() => {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const iv of portfolioSync.document.intervals) {
      if (iv.status === "ACTIVE" && !seen.has(iv.symbol)) {
        seen.add(iv.symbol);
        out.push(iv.symbol);
      }
    }
    return out;
  }, [portfolioSync.document.intervals]);

  const [activeSymbolShadow, setActiveSymbolShadow] = useState("US500");
  const [visibleRailSymbols, setVisibleRailSymbols] = useState<string[]>([]);
  const [undoToast, setUndoToast] = useState<UndoToastState | null>(null);
  const toastSeqRef = useRef(0);

  const handleNotifyToast = useCallback((message: string, onUndo?: () => void) => {
    setUndoToast({ id: ++toastSeqRef.current, message, onUndo });
  }, []);

  const resolvedMembershipsById = useMemo(
    () => resolveAllWatchlists(pinnedWatchlist.watchlists, knownCatalog),
    [pinnedWatchlist.watchlists, knownCatalog]
  );

  const resolvedSymbolsByWatchlistId = useMemo(() => {
    const map = new Map<string, readonly string[]>();
    for (const [id, m] of resolvedMembershipsById.entries()) {
      map.set(id, m.resolvedSymbols);
    }
    return map;
  }, [resolvedMembershipsById]);

  const activeWatchlistResolvedSymbols = useMemo(
    () =>
      resolvedSymbolsByWatchlistId.get(pinnedWatchlist.activeWatchlist.id) ??
      pinnedWatchlist.activeWatchlist.symbols,
    [resolvedSymbolsByWatchlistId, pinnedWatchlist.activeWatchlist]
  );

  const handleVisibleSymbolsChange = useCallback((syms: string[]) => {
    setVisibleRailSymbols((prev) => {
      if (prev.length === syms.length && prev.every((s, i) => s === syms[i])) {
        return prev;
      }
      return syms;
    });
  }, []);

  const scopedQuoteSymbols = useMemo(() => {
    if (knownCatalog.length <= 6) {
      return undefined;
    }
    const set = new Set<string>();
    set.add(activeSymbolShadow);
    for (const sym of portfolioActiveSymbols) set.add(sym);
    if (watchlistTab === "pinned") {
      const targetList =
        activeWatchlistResolvedSymbols.length > 48 && visibleRailSymbols.length > 0
          ? visibleRailSymbols
          : activeWatchlistResolvedSymbols.slice(0, 48);
      for (const sym of targetList) set.add(sym);
    } else if (watchlistTab === "stocks") {
      const members =
        constituentsByIndex.get(selectedStockIndex.toUpperCase()) ?? [];
      const totalPages = Math.max(1, Math.ceil(members.length / STOCK_PAGE_SIZE));
      const clampedPage = Math.max(0, Math.min(stockPage, totalPages - 1));
      const start = clampedPage * STOCK_PAGE_SIZE;
      const fallback = members.slice(start, start + STOCK_PAGE_SIZE).map((i) => i.symbol);
      const source = visibleRailSymbols.length > 0 ? visibleRailSymbols : fallback;
      for (const sym of source.slice(0, 48)) set.add(sym);
    } else if (watchlistTab !== "portfolio") {
      for (const item of knownCatalog) {
        if (item.group === watchlistTab) set.add(item.symbol);
      }
    }
    if (view === "ibkr") {
      for (const item of ibkrCatalogShadow) set.add(item.symbol);
    }
    return Array.from(set);
  }, [
    knownCatalog,
    activeSymbolShadow,
    portfolioActiveSymbols,
    watchlistTab,
    activeWatchlistResolvedSymbols,
    visibleRailSymbols,
    constituentsByIndex,
    selectedStockIndex,
    stockPage,
    view,
    ibkrCatalogShadow,
  ]);

  const {
    activeSymbol,
    interval,
    catalog,
    instruments,
    quotesBySymbol,
    marketsLoading,
    marketsStale,
    marketsWarning,
    marketsError,
    candlesData,
    candlesLoading,
    candlesError,
    lastUpdated,
    countdown,
    refreshTick,
    setActiveSymbol,
    setIntervalValue,
    refresh,
    ensureMarketQuotes,
  } = useMarketData("US500", "1D", {
    loadCandlesEnabled: view === "terminal" && terminalView === "chart",
    candleCache,
    scopedSymbols: scopedQuoteSymbols,
    customInstruments: customCatalogInstruments,
  });

  const ibkr = useIbkrAccount(quotesBySymbol);
  const ibkrHeldSymbolSet = useMemo(
    () => new Set(ibkr.ibkrHeldSymbols),
    [ibkr.ibkrHeldSymbols]
  );
  const ibkrStatusTone: "connected" | "error" | "idle" = ibkr.error
    ? "error"
    : ibkr.status.connected || ibkr.status.has_snapshot
      ? "connected"
      : "idle";
  useEffect(() => {
    setIbkrCatalogShadow(ibkr.ibkrCatalogInstruments);
  }, [ibkr.ibkrCatalogInstruments]);
  const effectiveActiveWatchlistId =
    ibkrWatchlistSelected && ibkr.ibkrVirtualWatchlist
      ? IBKR_WATCHLIST_ID
      : pinnedWatchlist.activeWatchlistId;
  const handleSelectSidebarWatchlist = useCallback(
    (id: string) => {
      if (isReadOnlyWatchlistId(id)) {
        setIbkrWatchlistSelected(true);
        return;
      }
      setIbkrWatchlistSelected(false);
      pinnedWatchlist.setActiveWatchlistId(id);
    },
    [pinnedWatchlist]
  );
  useEffect(() => {
    if (
      ibkr.ibkrHeldSymbols.length > 0 &&
      (view === "ibkr" ||
        view === "entries" ||
        effectiveActiveWatchlistId === IBKR_WATCHLIST_ID)
    ) {
      ensureMarketQuotes(ibkr.ibkrHeldSymbols);
    }
  }, [ibkr.ibkrHeldSymbols, view, effectiveActiveWatchlistId, ensureMarketQuotes]);

  useEffect(() => {
    setActiveSymbolShadow(activeSymbol);
  }, [activeSymbol]);

  useEffect(() => {
    if (catalog.length > 0) {
      setKnownCatalog(catalog);
    }
  }, [catalog]);

  // Apply server-synced watchlists, pinned symbols & custom instruments only on remote load, without wiping Core 5 on legacy []
  const appliedWorkspaceMarkerRef = useRef<string | null>(null);
  useEffect(() => {
    if (
      portfolioSync.syncStatus !== "synced" ||
      portfolioSync.lastSyncOrigin !== "load"
    ) {
      return;
    }
    const { pinnedSymbols, customInstruments, watchlists, updatedAt } =
      portfolioSync.document;
    const hasServerPinned =
      Array.isArray(pinnedSymbols) && pinnedSymbols.length > 0;
    const hasServerCustom =
      Array.isArray(customInstruments) && customInstruments.length > 0;
    const hasServerWatchlists =
      Array.isArray(watchlists) && watchlists.length > 0;
    if (!hasServerPinned && !hasServerCustom && !hasServerWatchlists) return;
    const marker = `${user.user_id}:${portfolioSync.version}:${updatedAt}`;
    if (appliedWorkspaceMarkerRef.current === marker) return;
    appliedWorkspaceMarkerRef.current = marker;
    pinnedWatchlist.replaceFromWorkspace(
      pinnedSymbols,
      customInstruments,
      watchlists
    );
  }, [
    user.user_id,
    portfolioSync.syncStatus,
    portfolioSync.lastSyncOrigin,
    portfolioSync.version,
    portfolioSync.document,
    pinnedWatchlist,
  ]);

  const catalogSymbolKey = useMemo(() => {
    if (catalog.length > 0) {
      return catalog.map((item) => item.symbol).join(",");
    }
    if (instruments.length > 0) {
      return instruments.map((inst) => inst.symbol).join(",");
    }
    return FALLBACK_CATALOG_SYMBOLS.join(",");
  }, [catalog, instruments]);

  const catalogSymbols = useMemo<string[]>(
    () => (catalogSymbolKey ? catalogSymbolKey.split(",") : [...FALLBACK_CATALOG_SYMBOLS]),
    [catalogSymbolKey]
  );

  const registerNonCuratedMeta = useCallback(
    (item: CatalogInstrument | SearchResultItem): CustomPortfolioInstrument[] | undefined => {
      if (item.curated !== false) return undefined;
      const custom = catalogToCustomInstrument(item);
      pinnedWatchlist.addCustomInstrument(item);
      const exists = pinnedWatchlist.customInstruments.some(
        (c) => c.symbol === custom.symbol
      );
      return exists
        ? pinnedWatchlist.customInstruments.map((c) =>
            c.symbol === custom.symbol ? custom : c
          )
        : [...pinnedWatchlist.customInstruments, custom];
    },
    [pinnedWatchlist]
  );

  const syncWatchlists = useCallback(
    (
      nextWatchlists: readonly PortfolioWatchlist[],
      nextCustom?: CustomPortfolioInstrument[]
    ) => {
      const def =
        nextWatchlists.find((wl) => wl.isDefault) ?? nextWatchlists[0];
      void portfolioSync.updateWorkspacePrefs({
        pinnedSymbols: def ? [...def.symbols] : [],
        watchlists: [...nextWatchlists],
        ...(nextCustom ? { customInstruments: nextCustom } : {}),
      });
    },
    [portfolioSync]
  );

  const handleTogglePin = useCallback(
    (symbol: string) => {
      const clean = symbol.trim().toUpperCase();
      const targetId = pinnedWatchlist.defaultWatchlist.id;
      const res = pinnedWatchlist.toggleSymbolInWatchlist(targetId, clean);
      if (res.ok) {
        syncWatchlists(res.watchlists);
      }
    },
    [pinnedWatchlist, syncWatchlists]
  );

  const handleToggleSymbolInWatchlist = useCallback(
    (watchlistId: string, symbol: string) => {
      const res = pinnedWatchlist.toggleSymbolInWatchlist(watchlistId, symbol);
      if (res.ok) {
        syncWatchlists(res.watchlists);
      }
      return { ok: res.ok, error: res.error };
    },
    [pinnedWatchlist, syncWatchlists]
  );

  const handleQuickCreateWatchlistWithSymbol = useCallback(
    (name: string, symbol: string) => {
      const clean = symbol.trim().toUpperCase();
      const res = pinnedWatchlist.createWatchlist(name, clean ? [clean] : []);
      if (res.ok && res.watchlist) {
        syncWatchlists(res.watchlists);
      }
      return { ok: res.ok, error: res.error };
    },
    [pinnedWatchlist, syncWatchlists]
  );

  const handleCreateWatchlist = useCallback(
    (name: string, seedSymbols?: readonly string[]) => {
      const res = pinnedWatchlist.createWatchlist(name, seedSymbols);
      if (res.ok && res.watchlist) {
        syncWatchlists(res.watchlists);
      }
      return { ok: res.ok, error: res.error, watchlist: res.watchlist };
    },
    [pinnedWatchlist, syncWatchlists]
  );

  const handleRenameWatchlist = useCallback(
    (id: string, nextName: string) => {
      const res = pinnedWatchlist.renameWatchlist(id, nextName);
      if (res.ok) {
        syncWatchlists(res.watchlists);
      }
      return { ok: res.ok, error: res.error };
    },
    [pinnedWatchlist, syncWatchlists]
  );

  const handleDuplicateWatchlist = useCallback(
    (id: string) => {
      const res = pinnedWatchlist.duplicateWatchlist(id);
      if (res.ok && res.watchlist) {
        syncWatchlists(res.watchlists);
      }
      return { ok: res.ok, error: res.error, watchlist: res.watchlist };
    },
    [pinnedWatchlist, syncWatchlists]
  );

  const handleDeleteWatchlist = useCallback(
    (id: string) => {
      const res = pinnedWatchlist.deleteWatchlist(id);
      if (res.ok) {
        syncWatchlists(res.watchlists);
      }
      return { ok: res.ok, error: res.error };
    },
    [pinnedWatchlist, syncWatchlists]
  );

  const handleMoveWatchlist = useCallback(
    (id: string, direction: "up" | "down") => {
      const next = pinnedWatchlist.moveWatchlist(id, direction);
      syncWatchlists(next);
    },
    [pinnedWatchlist, syncWatchlists]
  );

  const handleMoveSymbolInWatchlist = useCallback(
    (watchlistId: string, symbol: string, direction: "up" | "down") => {
      const next = pinnedWatchlist.moveSymbolInWatchlist(
        watchlistId,
        symbol,
        direction
      );
      syncWatchlists(next);
    },
    [pinnedWatchlist, syncWatchlists]
  );

  const handleRemoveSymbolFromWatchlist = useCallback(
    (watchlistId: string, symbol: string) => {
      const next = pinnedWatchlist.removeSymbolFromWatchlist(
        watchlistId,
        symbol
      );
      syncWatchlists(next);
    },
    [pinnedWatchlist, syncWatchlists]
  );

  const handleRestoreCore5 = useCallback(() => {
    const nextWatchlists = pinnedWatchlist.restoreCore5();
    syncWatchlists(nextWatchlists);
  }, [pinnedWatchlist, syncWatchlists]);

  const handleUpsertIndexRule = useCallback(
    (
      watchlistId: string,
      input: {
        indexId: string;
        mode: WatchlistRuleMode;
        value: number | null;
        preserveExclusions?: boolean;
      }
    ) => {
      const res = pinnedWatchlist.upsertIndexRule(watchlistId, input);
      if (res.ok) syncWatchlists(res.watchlists);
      return { ok: res.ok, error: res.error };
    },
    [pinnedWatchlist, syncWatchlists]
  );

  const handleRemoveIndexRule = useCallback(
    (watchlistId: string, indexId: string) => {
      const res = pinnedWatchlist.removeIndexRule(watchlistId, indexId);
      if (res.ok) syncWatchlists(res.watchlists);
    },
    [pinnedWatchlist, syncWatchlists]
  );

  const handleConvertRuleToStatic = useCallback(
    (watchlistId: string, indexId: string) => {
      const res = pinnedWatchlist.convertRuleToStatic(watchlistId, indexId, knownCatalog);
      if (res.ok) syncWatchlists(res.watchlists);
    },
    [pinnedWatchlist, knownCatalog, syncWatchlists]
  );

  const handleExcludeSymbolFromRule = useCallback(
    (watchlistId: string, indexId: string, symbol: string) => {
      const res = pinnedWatchlist.excludeSymbolFromRule(watchlistId, indexId, symbol);
      if (res.ok) syncWatchlists(res.watchlists);
    },
    [pinnedWatchlist, syncWatchlists]
  );

  const handleRestoreAllExcludedForRule = useCallback(
    (watchlistId: string, indexId: string) => {
      const res = pinnedWatchlist.restoreAllExcludedForRule(watchlistId, indexId);
      if (res.ok) syncWatchlists(res.watchlists);
    },
    [pinnedWatchlist, syncWatchlists]
  );

  const handleWatchlistSearchSelect = useCallback(
    (item: SearchResultItem) => {
      const nextCustom = registerNonCuratedMeta(item);
      const clean = item.symbol.trim().toUpperCase();
      const targetId =
        watchlistTab === "pinned"
          ? pinnedWatchlist.activeWatchlist.id
          : pinnedWatchlist.defaultWatchlist.id;
      const res = pinnedWatchlist.addSymbolToWatchlist(targetId, clean, item);
      if (res.ok) {
        syncWatchlists(res.watchlists, nextCustom);
      } else if (nextCustom) {
        void portfolioSync.updateWorkspacePrefs({
          customInstruments: nextCustom,
        });
      }
      pinnedWatchlist.setActiveWatchlistId(targetId);
      void ensureMarketQuotes([clean]);
      setActiveSymbol(clean);
      setWatchlistTab("pinned");
      setStockSignalFilter("all");
      if (terminalView === "portfolio" || terminalView === "watchlist-stats") {
        setTerminalView("chart");
      }
    },
    [
      registerNonCuratedMeta,
      watchlistTab,
      pinnedWatchlist,
      syncWatchlists,
      portfolioSync,
      ensureMarketQuotes,
      setActiveSymbol,
      terminalView,
      setTerminalView,
    ]
  );

  const handleStarSearchResult = useCallback(
    (item: SearchResultItem) => {
      const nextCustom = registerNonCuratedMeta(item);
      const clean = item.symbol.trim().toUpperCase();
      const targetId =
        watchlistTab === "pinned"
          ? pinnedWatchlist.activeWatchlist.id
          : pinnedWatchlist.defaultWatchlist.id;
      const res = pinnedWatchlist.addSymbolToWatchlist(targetId, clean, item);
      if (res.ok) {
        syncWatchlists(res.watchlists, nextCustom);
      } else if (nextCustom) {
        void portfolioSync.updateWorkspacePrefs({
          customInstruments: nextCustom,
        });
      }
      void ensureMarketQuotes([clean]);
    },
    [
      registerNonCuratedMeta,
      watchlistTab,
      pinnedWatchlist,
      syncWatchlists,
      portfolioSync,
      ensureMarketQuotes,
    ]
  );

  const handleComparatorSearchSelect = useCallback(
    (item: CatalogInstrument | SearchResultItem) => {
      const nextCustom = registerNonCuratedMeta(item);
      if (nextCustom) {
        void portfolioSync.updateWorkspacePrefs({
          customInstruments: nextCustom,
        });
      }
    },
    [registerNonCuratedMeta, portfolioSync]
  );

  const strategyEnabled = terminalStrategy.strategyId !== null;
  const strategyParams = useMemo(
    () => terminalUrlStateToParams(terminalStrategy),
    [terminalStrategy]
  );

  const watchlistMetaBySymbol = useMemo(() => {
    const map = new Map<
      string,
      { symbol: string; name: string; currency: string; decimals: number }
    >();
    for (const item of catalog) {
      map.set(item.symbol.toUpperCase(), {
        symbol: item.symbol.toUpperCase(),
        name: item.name,
        currency: item.currency || "USD",
        decimals: item.decimals,
      });
    }
    for (const item of customCatalogInstruments) {
      map.set(item.symbol.toUpperCase(), {
        symbol: item.symbol.toUpperCase(),
        name: item.name,
        currency: item.currency || "USD",
        decimals: item.decimals,
      });
    }
    for (const item of instruments) {
      map.set(item.symbol.toUpperCase(), {
        symbol: item.symbol.toUpperCase(),
        name: item.name,
        currency: item.currency || "USD",
        decimals: item.decimals,
      });
    }
    return map;
  }, [catalog, customCatalogInstruments, instruments]);

  const resolveWatchlistAssetMeta = useCallback(
    (symbol: string) =>
      watchlistMetaBySymbol.get(symbol.trim().toUpperCase()) ?? null,
    [watchlistMetaBySymbol]
  );

  const getWatchlistAssetMeta = useCallback(
    (symbol: string) => {
      const upper = symbol.trim().toUpperCase();
      return (
        watchlistMetaBySymbol.get(upper) ?? {
          symbol: upper,
          name: upper,
          currency: "USD",
          decimals: 2,
        }
      );
    },
    [watchlistMetaBySymbol]
  );

  const portfolioSim = usePortfolioSimulation({
    document: portfolioSync.document,
    instruments,
    candleCache,
    refreshTick,
  });

  const [membershipDialogSymbol, setMembershipDialogSymbol] = useState<string | null>(
    null
  );
  const handleAddSearchResultToPortfolio = useCallback(
    (item: SearchResultItem) => {
      const nextCustom = registerNonCuratedMeta(item);
      const clean = item.symbol.trim().toUpperCase();
      if (nextCustom) {
        void portfolioSync.updateWorkspacePrefs({
          customInstruments: nextCustom,
        });
      }
      void ensureMarketQuotes([clean]);
      setMembershipDialogSymbol(clean);
    },
    [registerNonCuratedMeta, portfolioSync, ensureMarketQuotes]
  );
  const [changePasswordModalOpen, setChangePasswordModalOpen] = useState<boolean>(false);
  const [dialogCandles1D, setDialogCandles1D] = useState<readonly Candle[]>([]);
  const [dialogCandlesLoading, setDialogCandlesLoading] = useState<boolean>(false);

  useEffect(() => {
    if (!membershipDialogSymbol) {
      setDialogCandles1D([]);
      setDialogCandlesLoading(false);
      return;
    }
    const fromSim = portfolioSim.candlesBySymbol.get(membershipDialogSymbol);
    if (fromSim && fromSim.length > 0) {
      setDialogCandles1D(fromSim);
      setDialogCandlesLoading(false);
      return;
    }
    const cached = candleCache.get(membershipDialogSymbol, "1D", refreshTick);
    if (cached) {
      setDialogCandles1D(cached.candles);
      setDialogCandlesLoading(false);
      return;
    }
    const controller = new AbortController();
    setDialogCandlesLoading(true);
    void candleCache
      .fetch(membershipDialogSymbol, "1D", refreshTick, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) {
          setDialogCandles1D(res.candles);
          setDialogCandlesLoading(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setDialogCandles1D([]);
          setDialogCandlesLoading(false);
        }
      });
    return () => controller.abort();
  }, [candleCache, membershipDialogSymbol, portfolioSim.candlesBySymbol, refreshTick]);

  const watchlistStrategySymbols = useMemo(() => {
    if (catalog.length <= 6 && pinnedWatchlist.customInstruments.length === 0) {
      return catalogSymbols;
    }
    const set = new Set<string>();
    if (watchlistTab === "pinned") {
      for (const sym of activeWatchlistResolvedSymbols) set.add(sym);
    } else if (watchlistTab === "portfolio") {
      for (const sym of portfolioActiveSymbols) set.add(sym);
    } else if (watchlistTab === "stocks") {
      const members =
        constituentsByIndex.get(selectedStockIndex.toUpperCase()) ?? [];
      for (const item of members) set.add(item.symbol);
    } else {
      for (const item of catalog) {
        if (item.group === watchlistTab) set.add(item.symbol);
      }
    }
    return Array.from(set);
  }, [
    catalog,
    catalogSymbols,
    pinnedWatchlist.customInstruments.length,
    activeWatchlistResolvedSymbols,
    watchlistTab,
    portfolioActiveSymbols,
    constituentsByIndex,
    selectedStockIndex,
  ]);

  const watchlistStrategyBundleScopes = useMemo<string[]>(() => {
    if (watchlistTab === "stocks") {
      const clean = selectedStockIndex.trim().toUpperCase();
      return clean ? [`index:${clean}`] : [];
    }
    if (watchlistTab === "pinned") {
      const activeWl = pinnedWatchlist.activeWatchlist;
      if (!activeWl?.rules?.length) return [];
      const seen = new Set<string>();
      const out: string[] = [];
      for (const rule of activeWl.rules) {
        const cleanIdx = rule.indexId.trim().toUpperCase();
        if (!cleanIdx) continue;
        const scope = `index:${cleanIdx}`;
        if (!seen.has(scope)) {
          seen.add(scope);
          out.push(scope);
        }
      }
      return out;
    }
    if (
      watchlistTab === "indices" ||
      watchlistTab === "crypto" ||
      watchlistTab === "commodities" ||
      watchlistTab === "etfs" ||
      watchlistTab === "crypto_etfs"
    ) {
      return [`tab:${watchlistTab}`];
    }
    return [];
  }, [watchlistTab, selectedStockIndex, pinnedWatchlist.activeWatchlist]);

  const watchlistStrategy = useWatchlistStrategy({
    enabled: view === "terminal" && strategyEnabled,
    strategyId: terminalStrategy.strategyId,
    params: strategyParams,
    symbols: watchlistStrategySymbols,
    activeSymbol,
    refreshTick,
    candleCache,
    bundleScopes: watchlistStrategyBundleScopes,
  });

  useEffect(() => {
    if (
      view !== "terminal" ||
      watchlistTab !== "stocks" ||
      !strategyEnabled ||
      stockSignalFilter === "all"
    ) {
      return;
    }
    const members = constituentsByIndex.get(selectedStockIndex.toUpperCase()) ?? [];
    const matched = members.filter(
      (item) =>
        watchlistStrategy.bySymbol[item.symbol]?.status?.code === stockSignalFilter
    );
    const totalPages = Math.max(1, Math.ceil(matched.length / STOCK_PAGE_SIZE));
    const clampedPage = Math.max(0, Math.min(stockPage, totalPages - 1));
    const pageSymbols = matched
      .slice(clampedPage * STOCK_PAGE_SIZE, (clampedPage + 1) * STOCK_PAGE_SIZE)
      .map((m) => m.symbol);
    if (pageSymbols.length > 0) {
      void ensureMarketQuotes(pageSymbols);
    }
  }, [
    view,
    watchlistTab,
    strategyEnabled,
    stockSignalFilter,
    constituentsByIndex,
    selectedStockIndex,
    stockPage,
    watchlistStrategy.bySymbol,
    ensureMarketQuotes,
  ]);

  const effectiveComparatorBase = useMemo(() => {
    if (catalogSymbols.includes(comparator.base)) {
      return comparator.base;
    }
    if (catalogSymbols.includes("US500")) {
      return "US500";
    }
    return catalogSymbols[0] ?? comparator.base;
  }, [catalogSymbols, comparator.base]);

  const effectiveComparatorAssetsKey = useMemo(
    () =>
      resolveSelectedAssets(
        comparator.assets,
        effectiveComparatorBase,
        catalogSymbols
      ).join(","),
    [comparator.assets, effectiveComparatorBase, catalogSymbols]
  );

  const effectiveComparatorAssets = useMemo(
    () =>
      effectiveComparatorAssetsKey
        ? effectiveComparatorAssetsKey.split(",")
        : [],
    [effectiveComparatorAssetsKey]
  );

  const comparatorFetchSymbols = useMemo(
    () => [effectiveComparatorBase, ...effectiveComparatorAssets],
    [effectiveComparatorBase, effectiveComparatorAssets]
  );

  const comparatorData = useComparatorData({
    enabled: view === "comparator",
    symbols: comparatorFetchSymbols,
    interval: comparator.interval,
    refreshTick,
  });

  const [chartType, setChartType] = useState<ChartType>("candlestick");
  const [priceScaleMode, setPriceScaleMode] = useState<PriceScaleModeOption>("linear");
  const [fitAllTick, setFitAllTick] = useState(0);
  const [showVolume, setShowVolume] = useState(true);
  const [showSma20, setShowSma20] = useState(true);
  const [showEma50, setShowEma50] = useState(false);
  const [showSma200, setShowSma200] = useState(true);
  const [showSma1000, setShowSma1000] = useState(false);
  const [showIndexNorm, setShowIndexNorm] = useState(() => strategyEnabled);
  const [showNorm50, setShowNorm50] = useState(true);
  const [showNorm200, setShowNorm200] = useState(true);
  const [showNorm1000, setShowNorm1000] = useState(true);
  const [normStdDev, setNormStdDev] = useState<StdDevOption>(() =>
    strategyEnabled ? 1 : DEFAULT_STD_DEV_OPTION
  );
  const [showMaSpeed, setShowMaSpeed] = useState(false);
  const [showMaSpeed50, setShowMaSpeed50] = useState(false);
  const [showMaSpeed200, setShowMaSpeed200] = useState(true);
  const [showMaSpeed1000, setShowMaSpeed1000] = useState(false);
  const [maSpeedAvgOverride, setMaSpeedAvgOverride] = useState<number | null>(null);
  const [hoveredReadout, setHoveredReadout] = useState<CrosshairReadout | null>(null);
  const [infoDrawerOpen, setInfoDrawerOpen] = useState(false);
  const [infoDrawerTab, setInfoDrawerTab] = useState<InfoGuideTab>("normalized");
  const [strategyLayers, setStrategyLayers] = useState<StrategyLayerVisibility>(
    DEFAULT_STRATEGY_LAYER_VISIBILITY
  );
  const [activeCohortId, setActiveCohortId] = useState<string | null>(null);
  const [focusCohortRequest, setFocusCohortRequest] = useState<{
    cohortId: string;
    requestId: number;
  } | null>(null);
  const [inspectedBar, setInspectedBar] = useState<{
    isoDate: string | null;
    events: StrategyChartEvent[];
    pinned: boolean;
  }>({ isoDate: null, events: [], pinned: false });

  const activeInstrument = useMemo(
    () => instruments.find((item) => item.symbol === activeSymbol),
    [instruments, activeSymbol]
  );
  const activeCatalogMeta = useMemo(
    () => catalog.find((item) => item.symbol === activeSymbol),
    [catalog, activeSymbol]
  );

  const candles = useMemo(() => candlesData?.candles ?? [], [candlesData]);
  const decimals =
    activeInstrument?.decimals ??
    candlesData?.decimals ??
    activeCatalogMeta?.decimals ??
    2;
  const activeCurrency =
    activeInstrument?.currency ??
    candlesData?.currency ??
    activeCatalogMeta?.currency ??
    "USD";

  const indicators = useMemo(() => computeIndicators(candles), [candles]);
  const maSpeedAverages = useMemo(
    () => computeMaSpeedAverages(indicators.maSpeed, maSpeedAvgOverride),
    [indicators.maSpeed, maSpeedAvgOverride]
  );
  const defaultReadout: CrosshairReadout | null = useMemo(() => {
    if (!candles.length) return null;
    const latest = candles[candles.length - 1];
    const ind = indicators.lookup.get(latest.time);
    const haPoint = indicators.heikinAshiByTime.get(latest.time);
    return {
      time: latest.time,
      open: latest.open,
      high: latest.high,
      low: latest.low,
      close: latest.close,
      volume: latest.volume,
      ha: haPoint
        ? {
            open: haPoint.open,
            high: haPoint.high,
            low: haPoint.low,
            close: haPoint.close,
          }
        : null,
      sma20: ind?.sma20 ?? null,
      ema50: ind?.ema50 ?? null,
      sma200: ind?.sma200 ?? null,
      sma1000: ind?.sma1000 ?? null,
      norm50: ind?.norm50 ?? null,
      norm200: ind?.norm200 ?? null,
      norm1000: ind?.norm1000 ?? null,
      norm50Z: indicators.normBandStats[50].byTime.get(latest.time)?.zScore ?? null,
      norm200Z: indicators.normBandStats[200].byTime.get(latest.time)?.zScore ?? null,
      norm1000Z: indicators.normBandStats[1000].byTime.get(latest.time)?.zScore ?? null,
      maSpeed50: indicators.maSpeedByTime[50].get(latest.time) ?? null,
      maSpeed200: indicators.maSpeedByTime[200].get(latest.time) ?? null,
      maSpeed1000: indicators.maSpeedByTime[1000].get(latest.time) ?? null,
      maSpeedAvg50: maSpeedAverages[50].byTime.get(latest.time) ?? null,
      maSpeedAvg200: maSpeedAverages[200].byTime.get(latest.time) ?? null,
      maSpeedAvg1000: maSpeedAverages[1000].byTime.get(latest.time) ?? null,
    };
  }, [
    candles,
    indicators.lookup,
    indicators.heikinAshiByTime,
    indicators.normBandStats,
    indicators.maSpeedByTime,
    maSpeedAverages,
  ]);

  const showChartLoading =
    candlesLoading &&
    (!candlesData ||
      candlesData.symbol !== activeSymbol ||
      candlesData.interval !== interval);
  const showChartError = !showChartLoading && Boolean(candlesError) && candles.length === 0;
  const showChartEmpty =
    !showChartLoading && !showChartError && candlesData !== null && candles.length === 0;

  const hasVisibleNormData =
    showIndexNorm &&
    ((showNorm50 && indicators.norm50.length > 0) ||
      (showNorm200 && indicators.norm200.length > 0) ||
      (showNorm1000 && indicators.norm1000.length > 0));

  const showNormInsufficientNotice =
    showIndexNorm &&
    !hasVisibleNormData &&
    candles.length > 0 &&
    !showChartLoading &&
    !showChartError &&
    !showChartEmpty;

  const minSelectedNormPeriod = useMemo(() => {
    const selected: number[] = [];
    if (showNorm50) selected.push(50);
    if (showNorm200) selected.push(200);
    if (showNorm1000) selected.push(1000);
    return selected.length > 0 ? Math.min(...selected) : 50;
  }, [showNorm50, showNorm200, showNorm1000]);

  const hasVisibleMaSpeedData =
    showMaSpeed &&
    ((showMaSpeed50 && indicators.maSpeed[50].length > 0) ||
      (showMaSpeed200 && indicators.maSpeed[200].length > 0) ||
      (showMaSpeed1000 && indicators.maSpeed[1000].length > 0));

  const showMaSpeedInsufficientNotice =
    showMaSpeed &&
    !hasVisibleMaSpeedData &&
    candles.length > 0 &&
    !showChartLoading &&
    !showChartError &&
    !showChartEmpty;

  const minSelectedMaSpeedPeriod = useMemo(() => {
    const selected: number[] = [];
    if (showMaSpeed50) selected.push(50);
    if (showMaSpeed200) selected.push(200);
    if (showMaSpeed1000) selected.push(1000);
    return selected.length > 0 ? Math.min(...selected) : 200;
  }, [showMaSpeed50, showMaSpeed200, showMaSpeed1000]);

  const handleToggleIndexNorm = () => {
    if (!showIndexNorm) {
      setShowIndexNorm(true);
      if (!showNorm50 && !showNorm200 && !showNorm1000) {
        setShowNorm50(true);
        setShowNorm200(true);
        setShowNorm1000(true);
      }
      return;
    }
    setShowIndexNorm(false);
  };

  const handleToggleNormPeriod = (period: NormPeriod) => {
    if (!showIndexNorm) {
      setShowIndexNorm(true);
      setShowNorm50(period === 50);
      setShowNorm200(period === 200);
      setShowNorm1000(period === 1000);
      return;
    }

    const next50 = period === 50 ? !showNorm50 : showNorm50;
    const next200 = period === 200 ? !showNorm200 : showNorm200;
    const next1000 = period === 1000 ? !showNorm1000 : showNorm1000;

    setShowNorm50(next50);
    setShowNorm200(next200);
    setShowNorm1000(next1000);

    if (!next50 && !next200 && !next1000) {
      setShowIndexNorm(false);
    }
  };

  const handleNormStdDevChange = (nextSd: StdDevOption) => {
    setNormStdDev(nextSd);
    if (nextSd !== "off" && !showIndexNorm) {
      setShowIndexNorm(true);
      if (!showNorm50 && !showNorm200 && !showNorm1000) {
        setShowNorm50(true);
        setShowNorm200(true);
        setShowNorm1000(true);
      }
    }
  };

  const handleToggleMaSpeed = () => {
    if (!showMaSpeed) {
      setShowMaSpeed(true);
      if (!showMaSpeed50 && !showMaSpeed200 && !showMaSpeed1000) {
        setShowMaSpeed200(true);
      }
      return;
    }
    setShowMaSpeed(false);
  };

  const handleToggleMaSpeedPeriod = (period: NormPeriod) => {
    if (!showMaSpeed) {
      setShowMaSpeed(true);
      setShowMaSpeed50(period === 50);
      setShowMaSpeed200(period === 200);
      setShowMaSpeed1000(period === 1000);
      return;
    }

    const next50 = period === 50 ? !showMaSpeed50 : showMaSpeed50;
    const next200 = period === 200 ? !showMaSpeed200 : showMaSpeed200;
    const next1000 = period === 1000 ? !showMaSpeed1000 : showMaSpeed1000;

    setShowMaSpeed50(next50);
    setShowMaSpeed200(next200);
    setShowMaSpeed1000(next1000);

    if (!next50 && !next200 && !next1000) {
      setShowMaSpeed(false);
    }
  };

  const handleMaSpeedAvgOverrideChange = (nextOverride: number | null) => {
    setMaSpeedAvgOverride(nextOverride);
    if (nextOverride !== null && !showMaSpeed) {
      setShowMaSpeed(true);
      if (!showMaSpeed50 && !showMaSpeed200 && !showMaSpeed1000) {
        setShowMaSpeed200(true);
      }
    }
  };

  const handleOpenGuide = (tab?: InfoGuideTab) => {
    setInfoDrawerTab(tab ?? (view === "comparator" ? "comparator" : "normalized"));
    setInfoDrawerOpen(true);
  };

  const snapChartToStrategyDefaults = (targetId?: StrategyId | null) => {
    const resolved = targetId ?? terminalStrategy.strategyId ?? "norm200_1s";
    setHoveredReadout(null);
    setIntervalValue("1D");
    if (resolved === "ha_ma_1m") {
      setShowIndexNorm(false);
      setShowMaSpeed(false);
      setStrategyLayers((prev) => ({ ...prev, showMaStack: true }));
    } else {
      setShowIndexNorm(true);
      setShowNorm200(true);
      setNormStdDev(1);
    }
  };

  const clearCohortInspection = () => {
    setActiveCohortId(null);
    setFocusCohortRequest(null);
    setInspectedBar({ isoDate: null, events: [], pinned: false });
  };

  const handleSelectStrategy = (nextId: StrategyId | null) => {
    clearCohortInspection();
    if (nextId !== null && nextId !== terminalStrategy.strategyId) {
      snapChartToStrategyDefaults(nextId);
    }
    updateTerminalStrategy((prev) => ({ ...prev, strategyId: nextId }));
  };

  const handleUpdateStrategyParams = (patch: Partial<Norm200StrategyParams>) => {
    updateTerminalStrategy((prev) => ({
      ...prev,
      ...(patch.allocation !== undefined ? { alloc: patch.allocation } : {}),
      ...(patch.feePct !== undefined ? { fee: patch.feePct } : {}),
      ...(patch.slPct !== undefined ? { sl: patch.slPct } : {}),
      ...(patch.timeStopBars !== undefined ? { tstop: patch.timeStopBars } : {}),
      ...(patch.reArmDepth !== undefined ? { rearm: patch.reArmDepth } : {}),
      ...(patch.startDate !== undefined ? { start: patch.startDate } : {}),
    }));
  };

  const handleResetStrategyDefaults = () => {
    updateTerminalStrategy((prev) => ({
      ...prev,
      alloc: DEFAULT_NORM200_PARAMS.allocation,
      fee: DEFAULT_NORM200_PARAMS.feePct,
      sl: DEFAULT_NORM200_PARAMS.slPct,
      tstop: DEFAULT_NORM200_PARAMS.timeStopBars,
      rearm: DEFAULT_NORM200_PARAMS.reArmDepth,
      start: DEFAULT_NORM200_PARAMS.startDate,
    }));
  };

  const handleFocusCohort = (cohortId: string | null, panToChart = false) => {
    setActiveCohortId(cohortId);
    if (cohortId && panToChart) {
      setFocusCohortRequest((prev) => ({
        cohortId,
        requestId: (prev?.requestId ?? 0) + 1,
      }));
    } else if (!cohortId) {
      setFocusCohortRequest(null);
      setInspectedBar({ isoDate: null, events: [], pinned: false });
    }
  };

  useEffect(() => {
    if (
      view !== "terminal" ||
      terminalView !== "chart" ||
      infoDrawerOpen ||
      membershipDialogSymbol !== null ||
      changePasswordModalOpen ||
      watchlistManagerState.open ||
      mobileWatchlistOpen ||
      (activeCohortId === null && !inspectedBar.pinned)
    ) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        setActiveCohortId(null);
        setFocusCohortRequest(null);
        setInspectedBar({ isoDate: null, events: [], pinned: false });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    view,
    terminalView,
    infoDrawerOpen,
    membershipDialogSymbol,
    changePasswordModalOpen,
    watchlistManagerState.open,
    mobileWatchlistOpen,
    activeCohortId,
    inspectedBar.pinned,
  ]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        !event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.key.toLowerCase() !== "p"
      ) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      if (view === "comparator") {
        setTerminalView("portfolio");
      } else {
        setTerminalView(terminalView === "portfolio" ? "chart" : "portfolio");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setTerminalView, terminalView, view]);

  const driftReasons = useMemo(() => {
    if (!strategyEnabled) return [];
    const reasons: string[] = [];
    if (interval !== "1D") {
      reasons.push(`Chart on ${interval} (markers hidden; simulation stays 1D)`);
    }
    if (terminalStrategy.strategyId === "norm200_1s") {
      if (!showIndexNorm || !showNorm200) {
        reasons.push("Norm200 sub-pane hidden");
      }
      if (normStdDev !== 1) {
        reasons.push(
          `Band width ${normStdDev === "off" ? "Off" : `±${normStdDev}σ`} (strategy uses ±1σ)`
        );
      }
    }
    return reasons;
  }, [strategyEnabled, terminalStrategy.strategyId, interval, showIndexNorm, showNorm200, normStdDev]);

  const strategyDrifted = driftReasons.length > 0;
  const strategyDriftSummary = driftReasons.join(" • ");

  const activeWatchlistStrategy = strategyEnabled
    ? watchlistStrategy.bySymbol[activeSymbol]
    : undefined;
  const activeStrategySimulation =
    strategyEnabled && activeWatchlistStrategy?.simulation?.symbol === activeSymbol
      ? activeWatchlistStrategy.simulation
      : null;
  const activeStrategyCandles1D =
    strategyEnabled &&
    activeWatchlistStrategy?.candlesData?.symbol === activeSymbol
      ? activeWatchlistStrategy.candlesData.candles
      : interval === "1D" && candlesData?.symbol === activeSymbol
        ? candles
        : [];
  const activeAssetClass =
    activeInstrument?.asset_class ??
    activeCatalogMeta?.asset_class ??
    (activeInstrument?.provider === "binance" || activeCatalogMeta?.group === "crypto"
      ? "crypto_spot"
      : "equity_index");
  const activeStrategyError = strategyEnabled
    ? interval === "1D" && candlesError && candles.length === 0
      ? candlesError
      : activeWatchlistStrategy?.error ?? null
    : null;
  const activeStrategyLoading =
    strategyEnabled &&
    !activeStrategyError &&
    !activeStrategySimulation &&
    (Boolean(activeWatchlistStrategy?.loading) ||
      !activeWatchlistStrategy ||
      (candlesLoading && interval === "1D"));

  const comparatorDataset = useMemo(
    () =>
      view === "comparator"
        ? computeComparatorData({
            baseSymbol: effectiveComparatorBase,
            comparedSymbols: effectiveComparatorAssets,
            candlesBySymbol: comparatorData.candlesBySymbol,
          })
        : null,
    [
      view,
      effectiveComparatorBase,
      effectiveComparatorAssets,
      comparatorData.candlesBySymbol,
    ]
  );

  const comparatorHasGlobalError =
    view === "comparator" &&
    !comparatorData.loading &&
    !comparatorData.candlesBySymbol[effectiveComparatorBase] &&
    (Boolean(comparatorData.errorsBySymbol[effectiveComparatorBase]) ||
      (!marketsLoading && Boolean(marketsError) && instruments.length === 0));

  const guideSnapshot = useMemo<GuideLiveSnapshot>(() => {
    if (view === "comparator") {
      const sd = comparator.sd ?? DEFAULT_STD_DEV_OPTION;
      const periods = COMPARATOR_PERIODS.map((period) => {
        const periodData = comparatorDataset?.byPeriod[period];
        const symbols = Object.keys(periodData?.seriesBySymbol ?? {});
        const items = symbols.map((sym) => {
          const pts = periodData!.seriesBySymbol[sym];
          const lastPt = pts[pts.length - 1];
          const stat = lastPt
            ? periodData!.bandStatsBySymbol[sym]?.byIsoDate.get(lastPt.isoDate)
            : undefined;
          const zScore = stat?.zScore ?? null;
          const hasBandStats = Boolean(stat);
          const breached =
            sd !== "off" &&
            zScore !== null &&
            Number.isFinite(zScore) &&
            Math.abs(zScore) >= sd;

          return {
            symbol: sym,
            color: getAssetColor(sym, theme),
            ratio: lastPt?.value ?? null,
            zScore,
            breached,
            hasBandStats,
          };
        });
        return {
          period,
          baseHasData: Boolean(periodData?.baseHasData),
          items,
        };
      });

      const latestDates = COMPARATOR_PERIODS.map(
        (p) => comparatorDataset?.byPeriod[p]?.maxIsoDate ?? null
      ).filter((d): d is string => Boolean(d));
      const latestIsoDate =
        latestDates.length > 0 ? latestDates.sort().slice(-1)[0] : null;
      const compError = comparatorHasGlobalError
        ? comparatorData.errorsBySymbol[effectiveComparatorBase] ??
          marketsError ??
          "Market data unavailable"
        : null;
      const compEmpty =
        !comparatorData.loading &&
        !compError &&
        (effectiveComparatorAssets.length === 0 ||
          periods.every((p) => !p.baseHasData || p.items.length === 0));

      return {
        mode: "comparator",
        baseSymbol: effectiveComparatorBase,
        interval: comparator.interval,
        loading: comparatorData.loading,
        error: compError,
        empty: compEmpty,
        stdDev: sd,
        selectedCount: effectiveComparatorAssets.length,
        latestIsoDate,
        periods,
      };
    }

    const latestCandle =
      candles.length > 0 ? candles[candles.length - 1] : null;
    const latestInd = latestCandle
      ? indicators.lookup.get(latestCandle.time)
      : undefined;
    const latestIsoDate = latestCandle
      ? epochSecondsToIsoDate(latestCandle.time)
      : null;

    const periods = COMPARATOR_PERIODS.map((period) => {
      const value =
        period === 50
          ? latestInd?.norm50 ?? null
          : period === 200
            ? latestInd?.norm200 ?? null
            : latestInd?.norm1000 ?? null;
      const stat = latestCandle
        ? indicators.normBandStats[period].byTime.get(latestCandle.time)
        : undefined;
      const zScore = stat?.zScore ?? null;
      const hasBandStats = Boolean(stat);
      const breached =
        normStdDev !== "off" &&
        zScore !== null &&
        Number.isFinite(zScore) &&
        Math.abs(zScore) >= normStdDev;
      const active =
        period === 50
          ? showNorm50
          : period === 200
            ? showNorm200
            : showNorm1000;
      return {
        period,
        active,
        value,
        zScore,
        breached,
        hasBandStats,
      };
    });

    const maSpeedPeriods = COMPARATOR_PERIODS.map((period) => {
      const speed = latestCandle
        ? indicators.maSpeedByTime[period].get(latestCandle.time) ?? null
        : null;
      const avgSeries = maSpeedAverages[period];
      const avgSpeed = latestCandle
        ? avgSeries.byTime.get(latestCandle.time) ?? null
        : null;
      const active =
        period === 50
          ? showMaSpeed50
          : period === 200
            ? showMaSpeed200
            : showMaSpeed1000;
      return {
        period,
        active,
        speed,
        avgSpeed,
        effectiveAvgPeriod: avgSeries.effectivePeriod,
      };
    });

    const activeStrategyMeta = getStrategyById(terminalStrategy.strategyId);
    const strategySnapshot =
      activeStrategyMeta && activeStrategySimulation
        ? {
            active: true,
            strategyName: activeStrategyMeta.shortName,
            drifted: strategyDrifted,
            statusLabel: activeStrategySimulation.status.label,
            latestZScore: activeStrategySimulation.status.latestZScore,
            openCohortCount: activeStrategySimulation.status.openCohortCount,
          }
        : null;

    return {
      mode: "terminal",
      symbol: activeSymbol,
      interval,
      loading: showChartLoading,
      error: showChartError ? candlesError ?? "Market data unavailable" : null,
      empty: showChartEmpty || candles.length === 0,
      showIndexNorm,
      stdDev: normStdDev,
      latestIsoDate,
      periods,
      maSpeed: {
        showMaSpeed,
        decimals,
        avgOverride: maSpeedAvgOverride,
        periods: maSpeedPeriods,
      },
      strategy: strategySnapshot,
    };
  }, [
    view,
    comparator.sd,
    comparator.interval,
    comparatorDataset,
    theme,
    comparatorHasGlobalError,
    comparatorData.loading,
    comparatorData.errorsBySymbol,
    effectiveComparatorBase,
    marketsError,
    effectiveComparatorAssets.length,
    candles,
    indicators.lookup,
    indicators.normBandStats,
    indicators.maSpeedByTime,
    maSpeedAverages,
    normStdDev,
    showNorm50,
    showNorm200,
    showNorm1000,
    showMaSpeed,
    showMaSpeed50,
    showMaSpeed200,
    showMaSpeed1000,
    maSpeedAvgOverride,
    decimals,
    activeSymbol,
    interval,
    showChartLoading,
    showChartError,
    candlesError,
    showChartEmpty,
    showIndexNorm,
    terminalStrategy.strategyId,
    activeStrategySimulation,
    strategyDrifted,
  ]);

  const isStale =
    view === "comparator"
      ? Boolean(comparatorData.isStale || marketsStale)
      : terminalView === "portfolio" || terminalView === "watchlist-stats"
        ? Boolean(marketsStale)
        : Boolean(candlesData?.stale || marketsStale);
  const staleWarning =
    view === "comparator"
      ? comparatorData.staleWarning ?? marketsWarning ?? null
      : terminalView === "portfolio" || terminalView === "watchlist-stats"
        ? marketsWarning ?? null
        : candlesData?.warning ?? marketsWarning ?? null;
  const statusTone =
    view === "comparator"
      ? comparatorHasGlobalError
        ? "error"
        : isStale ||
            Object.keys(comparatorData.errorsBySymbol).length > 0 ||
            Boolean(marketsError)
          ? "stale"
          : "healthy"
      : terminalView === "portfolio"
        ? portfolioSync.syncStatus === "error" || Boolean(marketsError)
          ? "stale"
          : "healthy"
        : terminalView === "watchlist-stats"
          ? Boolean(marketsError) || isStale
            ? "stale"
            : "healthy"
          : showChartError
            ? "error"
            : isStale || Boolean(candlesError) || Boolean(marketsError)
              ? "stale"
              : "healthy";

  const isRefreshing =
    marketsLoading ||
    (view === "comparator"
      ? comparatorData.isFetchingAny
      : terminalView === "portfolio"
        ? portfolioSim.isLoadingCandles
        : terminalView === "watchlist-stats"
          ? false
          : candlesLoading);

  const feedSummary = candlesData
    ? `Feed: ${candlesData.provider} (${candlesData.upstream_symbol})`
    : activeInstrument
      ? `Feed: ${activeInstrument.provider} (${activeInstrument.upstream_symbol})`
      : "Feed: Market Data Proxy";

  const activeSubPaneCount =
    !showChartLoading && !showChartError && !showChartEmpty
      ? (hasVisibleNormData ? 1 : 0) + (hasVisibleMaSpeedData ? 1 : 0)
      : 0;

  const chartStageHeight =
    activeSubPaneCount >= 2
      ? "h-[520px] sm:h-[740px]"
      : activeSubPaneCount === 1
        ? "h-[440px] sm:h-[600px]"
        : "h-[340px] sm:h-[440px]";

  const marketGroupCounts = useMemo(
    () => countMarketGroups(catalog, instruments),
    [catalog, instruments]
  );

  const marketDirectoryItems = useMemo(
    () => buildMarketDirectoryItems(constituentsByIndex, marketGroupCounts),
    [constituentsByIndex, marketGroupCounts]
  );

  const resolveMarketSymbols = useCallback(
    (marketScopeId: string) =>
      resolveMarketScopeSymbols(
        marketScopeId,
        catalog,
        constituentsByIndex,
        instruments
      ),
    [catalog, constituentsByIndex, instruments]
  );

  const contextMarketScope = useMemo(
    () => getActiveMarketScopeId(watchlistTab, selectedStockIndex),
    [watchlistTab, selectedStockIndex]
  );

  const handleOpenWatchlistStats = useCallback(() => {
    if (terminalView === "watchlist-stats" && !isMarketScopeId(statsScope)) {
      setTerminalView("chart", { statsScope: null });
    } else {
      setTerminalView("watchlist-stats", { statsScope: null });
    }
    setMobileWatchlistOpen(false);
  }, [terminalView, statsScope, setTerminalView]);

  const handleOpenMarketStats = useCallback(
    (marketScopeId: string) => {
      if (terminalView === "watchlist-stats" && statsScope === marketScopeId) {
        setTerminalView("chart", { statsScope: null });
      } else {
        setTerminalView("watchlist-stats", { statsScope: marketScopeId });
      }
      setMobileWatchlistOpen(false);
    },
    [terminalView, statsScope, setTerminalView]
  );

  const handleMarketSelectionChange = useCallback(
    (marketScopeId: string) => {
      if (terminalView === "watchlist-stats") {
        setStatsScope(marketScopeId);
      }
    },
    [terminalView, setStatsScope]
  );

  const entriesExtraSymbols = useMemo(
    () => pinnedWatchlist.customInstruments.map((c) => c.symbol),
    [pinnedWatchlist.customInstruments]
  );
  const recentEntries = useRecentEntries({
    enabled: view === "entries",
    extraSymbols: entriesExtraSymbols,
  });
  const entriesWatchlists = useMemo(() => {
    const base = pinnedWatchlist.watchlists.map((wl) => ({
      id: wl.id,
      name: wl.name,
      symbols: resolvedSymbolsByWatchlistId.get(wl.id) ?? [],
    }));
    if (ibkr.ibkrVirtualWatchlist) {
      base.push({
        id: ibkr.ibkrVirtualWatchlist.id,
        name: ibkr.ibkrVirtualWatchlist.name,
        symbols: ibkr.ibkrVirtualWatchlist.symbols,
      });
    }
    return base;
  }, [pinnedWatchlist.watchlists, resolvedSymbolsByWatchlistId, ibkr.ibkrVirtualWatchlist]);
  const entriesDefaultSymbols = useMemo(
    () =>
      new Set(
        (resolvedSymbolsByWatchlistId.get(pinnedWatchlist.defaultWatchlist.id) ?? []).map(
          (s) => s.toUpperCase()
        )
      ),
    [resolvedSymbolsByWatchlistId, pinnedWatchlist.defaultWatchlist.id]
  );
  const handleInspectEntry = (symbol: string, strategyId: string) => {
    setHoveredReadout(null);
    const known = getStrategyById(strategyId);
    if (known) handleSelectStrategy(known.id as StrategyId);
    setActiveSymbol(symbol);
    setIntervalValue("1D");
    setTerminalView("chart");
  };

  const comparatorHref = useMemo(
    () => buildLocationHref("comparator", comparator, catalogSymbols),
    [comparator, catalogSymbols]
  );
  const terminalHref = useMemo(
    () => buildTerminalHref(terminalStrategy, terminalView, statsScope),
    [terminalStrategy, terminalView, statsScope]
  );
  const terminalChartHref = useMemo(
    () => buildTerminalHref(terminalStrategy, "chart"),
    [terminalStrategy]
  );
  const portfolioHref = useMemo(
    () => buildTerminalHref(terminalStrategy, "portfolio"),
    [terminalStrategy]
  );
  const watchlistStatsHref = useMemo(
    () =>
      buildTerminalHref(
        terminalStrategy,
        "watchlist-stats",
        contextMarketScope ??
          (terminalView === "watchlist-stats" ? statsScope : null)
      ),
    [terminalStrategy, contextMarketScope, terminalView, statsScope]
  );

  const mobilePriceLabel = activeInstrument
    ? formatPrice(activeInstrument.price, decimals)
    : undefined;
  const mobileChangeLabel = activeInstrument
    ? formatSignedPercent(activeInstrument.change_percent)
    : undefined;
  const mobileChangePositive = (activeInstrument?.change_percent ?? 0) >= 0;

  const dialogInstrument = useMemo(() => {
    if (!membershipDialogSymbol) return null;
    const live = instruments.find((i) => i.symbol === membershipDialogSymbol);
    if (live) return live;
    const meta = catalog.find((c) => c.symbol === membershipDialogSymbol);
    if (!meta) return null;
    return {
      symbol: meta.symbol,
      name: meta.name,
      category: meta.category,
      provider: meta.provider,
      upstream_symbol: meta.upstream_symbol,
      decimals: meta.decimals,
      currency: meta.currency,
      group: meta.group,
      asset_class: meta.asset_class,
      price: 0,
      change: 0,
      change_percent: 0,
      updated_at: "",
      stale: false,
    };
  }, [instruments, catalog, membershipDialogSymbol]);

  const workspaceDocument = useMemo(
    () => ({
      ...portfolioSync.document,
      pinnedSymbols: pinnedWatchlist.pinnedSymbols,
      watchlists: pinnedWatchlist.watchlists,
      customInstruments: pinnedWatchlist.customInstruments,
    }),
    [
      portfolioSync.document,
      pinnedWatchlist.pinnedSymbols,
      pinnedWatchlist.watchlists,
      pinnedWatchlist.customInstruments,
    ]
  );

  const dialogActiveInterval = useMemo(
    () =>
      membershipDialogSymbol
        ? getActiveIntervalForSymbol(
            portfolioSync.document.intervals,
            membershipDialogSymbol
          )
        : null,
    [membershipDialogSymbol, portfolioSync.document.intervals]
  );

  const sidebarWatchlists = useMemo(
    () =>
      ibkr.ibkrVirtualWatchlist
        ? [...pinnedWatchlist.watchlists, ibkr.ibkrVirtualWatchlist]
        : pinnedWatchlist.watchlists,
    [pinnedWatchlist.watchlists, ibkr.ibkrVirtualWatchlist]
  );

  const sidebarResolvedMembershipsById = useMemo(() => {
    if (!ibkr.ibkrVirtualWatchlist) return resolvedMembershipsById;
    const next = new Map(resolvedMembershipsById);
    next.set(IBKR_WATCHLIST_ID, {
      resolvedSymbols: ibkr.ibkrVirtualWatchlist.symbols,
      manualSet: new Set(ibkr.ibkrVirtualWatchlist.symbols),
      ruleSourceBySymbol: new Map(),
      ruleResolvedCounts: new Map(),
    });
    return next;
  }, [resolvedMembershipsById, ibkr.ibkrVirtualWatchlist]);

  const handleInspectIbkrSymbol = useCallback(
    (symbol: string) => {
      setHoveredReadout(null);
      setActiveSymbol(symbol);
      setTerminalView("chart");
      setView("terminal", catalogSymbols);
    },
    [setActiveSymbol, setTerminalView, setView, catalogSymbols]
  );

  const watchlistRailProps = {
    instruments,
    catalog,
    quotesBySymbol,
    pinnedSymbols: pinnedWatchlist.pinnedSymbols,
    watchlists: sidebarWatchlists,
    ibkrHeldBySymbol: ibkr.ibkrHeldBySymbol,
    resolvedMembershipsById: sidebarResolvedMembershipsById,
    activeWatchlistId: effectiveActiveWatchlistId,
    onSelectWatchlist: handleSelectSidebarWatchlist,
    onToggleSymbolInWatchlist: handleToggleSymbolInWatchlist,
    onQuickCreateWatchlistWithSymbol: handleQuickCreateWatchlistWithSymbol,
    onCreateWatchlist: handleCreateWatchlist,
    onUpsertIndexRule: handleUpsertIndexRule,
    onRemoveIndexRule: handleRemoveIndexRule,
    onConvertRuleToStatic: handleConvertRuleToStatic,
    onExcludeSymbolFromRule: handleExcludeSymbolFromRule,
    onRestoreAllExcludedForRule: handleRestoreAllExcludedForRule,
    onNotifyToast: handleNotifyToast,
    onVisibleSymbolsChange: handleVisibleSymbolsChange,
    onOpenWatchlistManager: (mode: "manage" | "create" = "manage") =>
      setWatchlistManagerState({ open: true, mode }),
    watchlistStatsActive: terminalView === "watchlist-stats",
    activeStatsScope: terminalView === "watchlist-stats" ? statsScope : null,
    onOpenWatchlistStats: handleOpenWatchlistStats,
    onOpenMarketStats: handleOpenMarketStats,
    onMarketSelectionChange: handleMarketSelectionChange,
    escapeDisabled: Boolean(
      membershipDialogSymbol ||
        changePasswordModalOpen ||
        infoDrawerOpen ||
        watchlistManagerState.open
    ),
    activeTab: watchlistTab,
    onTabChange: setWatchlistTab,
    onTogglePin: handleTogglePin,
    onSelectSearchResult: (item: SearchResultItem) => {
      handleWatchlistSearchSelect(item);
      setMobileWatchlistOpen(false);
    },
    onStarSearchResult: handleStarSearchResult,
    onAddSearchResultToPortfolio: handleAddSearchResultToPortfolio,
    onRestoreCore5: handleRestoreCore5,
    activeSymbol,
    loading: marketsLoading,
    error: marketsError,
    strategyEnabled,
    strategyEntries: watchlistStrategy.bySymbol,
    strategyProgress: watchlistStrategy.progress,
    selectedStockIndex,
    onSelectStockIndex: (idx: string) => {
      setSelectedStockIndex(idx);
      setStockPage(0);
      setStockSignalFilter("all");
    },
    stockPage,
    onStockPageChange: setStockPage,
    stockSignalFilter,
    onStockSignalFilterChange: (f: StockSignalFilter) => {
      setStockSignalFilter(f);
      setStockPage(0);
    },
    onViewIndexStocks: handleViewIndexStocks,
    portfolioAnalytics: portfolioSim.analytics,
    portfolioViewActive: terminalView === "portfolio",
    onTogglePortfolioView: () => {
      setTerminalView(terminalView === "portfolio" ? "chart" : "portfolio");
      setMobileWatchlistOpen(false);
    },
    onOpenMembershipDialog: (sym: string) => setMembershipDialogSymbol(sym),
    onSelectSymbol: (sym: string) => {
      setHoveredReadout(null);
      clearCohortInspection();
      setActiveSymbol(sym);
      setMobileWatchlistOpen(false);
      if (
        terminalView === "portfolio" ||
        terminalView === "watchlist-stats"
      ) {
        setTerminalView("chart");
      }
    },
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0b0f17] text-slate-900 dark:text-slate-100 transition-colors duration-150 pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0">
      <Header
        theme={theme}
        onToggleTheme={toggleTheme}
        onRefresh={refresh}
        countdown={countdown}
        isRefreshing={isRefreshing}
        statusTone={statusTone}
        activeView={view}
        onSelectView={(nextView) => setView(nextView, catalogSymbols)}
        wide={view === "comparator" || view === "entries" || view === "ibkr"}
        terminalHref={terminalHref}
        comparatorHref={comparatorHref}
        ibkrHref="/ibkr"
        ibkrStatusTone={ibkrStatusTone}
        onOpenGuide={() => handleOpenGuide()}
        mobileSymbol={view === "terminal" ? activeSymbol : undefined}
        mobilePriceLabel={view === "terminal" ? mobilePriceLabel : undefined}
        mobileChangeLabel={view === "terminal" ? mobileChangeLabel : undefined}
        mobileChangePositive={mobileChangePositive}
        onOpenWatchlistSheet={
          view === "terminal" ? () => setMobileWatchlistOpen(true) : undefined
        }
        accountMenu={
          <AccountMenu
            user={user}
            onOpenIbkr={() => setView("ibkr", catalogSymbols)}
            ibkrConnected={ibkr.status.connected || ibkr.status.has_snapshot}
            ibkrHasError={Boolean(ibkr.error)}
            onOpenChangePassword={() => setChangePasswordModalOpen(true)}
            onSignOut={onSignOut}
            onSignOutAll={onSignOutAll}
          />
        }
        mobileAccountMenu={
          <AccountMenu
            user={user}
            compact
            onOpenIbkr={() => setView("ibkr", catalogSymbols)}
            ibkrConnected={ibkr.status.connected || ibkr.status.has_snapshot}
            ibkrHasError={Boolean(ibkr.error)}
            onOpenChangePassword={() => setChangePasswordModalOpen(true)}
            onSignOut={onSignOut}
            onSignOutAll={onSignOutAll}
          />
        }
      />

      {isStale && <StaleBanner warning={staleWarning} onRetry={refresh} />}

      {view === "ibkr" ? (
        <main className="max-w-[1680px] mx-auto p-3 md:p-4">
          <IbkrAccountView
            theme={theme}
            ibkr={ibkr}
            onInspectSymbol={handleInspectIbkrSymbol}
          />
        </main>
      ) : view === "comparator" ? (
        <ComparatorView
          instruments={instruments}
          catalog={catalog}
          catalogSymbols={catalogSymbols}
          watchlists={sidebarWatchlists}
          marketsLoading={marketsLoading}
          marketsError={marketsError}
          comparatorState={comparator}
          candlesBySymbol={comparatorData.candlesBySymbol}
          comparatorLoading={comparatorData.loading}
          errorsBySymbol={comparatorData.errorsBySymbol}
          latestUpdatedAt={comparatorData.latestUpdatedAt ?? lastUpdated}
          theme={theme}
          dataset={comparatorDataset ?? undefined}
          escapeDisabled={infoDrawerOpen}
          onUpdateComparator={updateComparator}
          onSelectSearchResult={handleComparatorSearchSelect}
          onRetryFailed={comparatorData.retryFailed}
          onRefreshAll={refresh}
          onOpenGuide={handleOpenGuide}
        />
      ) : view === "entries" ? (
        <RecentEntriesView
          data={recentEntries.data}
          catalog={catalog}
          loading={recentEntries.loading}
          refreshing={recentEntries.refreshing}
          cacheSource={recentEntries.cacheSource}
          progress={recentEntries.progress}
          error={recentEntries.error}
          onRefresh={recentEntries.refresh}
          onRetry={recentEntries.retry}
          watchlists={entriesWatchlists}
          defaultWatchlistSymbols={entriesDefaultSymbols}
          ibkrHeldSymbols={ibkrHeldSymbolSet}
          ibkrHoldingsBySymbol={ibkr.ibkrHoldingsBySymbol}
          ibkrHasSnapshot={ibkr.status.has_snapshot || Boolean(ibkr.snapshot)}
          onToggleWatchlist={handleTogglePin}
          onInspectEntry={handleInspectEntry}
        />
      ) : (
        <main className="max-w-7xl mx-auto p-3 md:p-4">
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(340px,380px)_minmax(0,1fr)] gap-4 items-start">
            {!isMobile && <WatchlistRail {...watchlistRailProps} variant="sidebar" />}

            {terminalView === "portfolio" ? (
              <PortfolioWorkspaceView
                theme={theme}
                instruments={instruments}
                catalog={catalog}
                document={workspaceDocument}
                analytics={portfolioSim.analytics}
                version={portfolioSync.version}
                syncStatus={portfolioSync.syncStatus}
                syncError={portfolioSync.syncError}
                conflictState={portfolioSync.conflictState}
                pairNotice={portfolioSync.pairNotice}
                candlesLoading={portfolioSim.isLoadingCandles}
                escapeDisabled={Boolean(
                  membershipDialogSymbol ||
                    changePasswordModalOpen ||
                    infoDrawerOpen ||
                    watchlistManagerState.open ||
                    mobileWatchlistOpen
                )}
                onBackToChart={() => setTerminalView("chart")}
                onInspectSymbol={(sym) => {
                  setHoveredReadout(null);
                  clearCohortInspection();
                  setActiveSymbol(sym);
                  setTerminalView("chart");
                }}
                onOpenMembershipDialog={(sym) => setMembershipDialogSymbol(sym)}
                onDeleteInterval={portfolioSync.deleteInterval}
                onRetrySync={portfolioSync.reloadFromServer}
                onResolveConflictReload={
                  portfolioSync.resolveConflictReloadLatest
                }
                onResolveConflictOverwrite={
                  portfolioSync.resolveConflictOverwrite
                }
                onDismissPairNotice={portfolioSync.clearPairNotice}
              />
            ) : terminalView === "watchlist-stats" ? (
              <WatchlistStrategyStatsView
                watchlists={pinnedWatchlist.watchlists}
                resolvedSymbolsByWatchlistId={resolvedSymbolsByWatchlistId}
                activeWatchlistId={pinnedWatchlist.activeWatchlistId}
                onSelectWatchlist={pinnedWatchlist.setActiveWatchlistId}
                catalog={catalog}
                marketDirectoryItems={marketDirectoryItems}
                resolveMarketSymbols={resolveMarketSymbols}
                activeStatsScope={statsScope}
                onSelectStatsScope={(nextScope) => {
                  if (nextScope.startsWith("index:")) {
                    const idx = nextScope.slice(6).trim().toUpperCase();
                    if (idx) {
                      setSelectedStockIndex(idx);
                      setStockPage(0);
                      setStockSignalFilter("all");
                      setWatchlistTab("stocks");
                    }
                  }
                  setStatsScope(
                    isMarketScopeId(nextScope) || nextScope === "__all__"
                      ? nextScope
                      : null
                  );
                }}
                isMobile={isMobile}
                onOpenMobileRuleIndex={(indexId) => {
                  const idx = indexId.trim().toUpperCase();
                  if (idx) {
                    setSelectedStockIndex(idx);
                    setStockPage(0);
                    setStockSignalFilter("all");
                    setWatchlistTab("stocks");
                  }
                  setMobileWatchlistOpen(true);
                }}
                strategyId={terminalStrategy.strategyId ?? DEFAULT_STRATEGY_ID}
                strategyEnabled={strategyEnabled}
                onSelectStrategy={(nextId) => handleSelectStrategy(nextId)}
                params={strategyParams}
                onUpdateStrategyParams={handleUpdateStrategyParams}
                getMeta={getWatchlistAssetMeta}
                resolveMeta={resolveWatchlistAssetMeta}
                candleCache={candleCache}
                refreshTick={refreshTick}
                onBackToChart={() => setTerminalView("chart")}
                onInspectSymbol={(sym) => {
                  setHoveredReadout(null);
                  clearCohortInspection();
                  setActiveSymbol(sym);
                  setTerminalView("chart");
                }}
              />
            ) : (
              <section className="bg-white dark:bg-[#131b2b] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden min-w-0">
              <ChartHeader
                symbol={activeSymbol}
                instrument={activeInstrument}
                candles={candles}
                loading={showChartLoading}
                error={candlesError}
                isStale={isStale}
                provider={candlesData?.provider ?? activeCatalogMeta?.provider}
                upstreamSymbol={
                  candlesData?.upstream_symbol ?? activeCatalogMeta?.upstream_symbol
                }
                category={candlesData?.category ?? activeCatalogMeta?.category}
                decimals={decimals}
                currency={activeCurrency}
                constituentCount={
                  constituentsByIndex.get(activeSymbol.toUpperCase())?.length
                }
                onViewStocks={() => handleViewIndexStocks(activeSymbol)}
                memberIndices={activeCatalogMeta?.indices}
                onSelectIndex={handleViewIndexStocks}
                ibkrQuantity={ibkr.ibkrHeldBySymbol.get(activeSymbol)?.quantity ?? null}
                onOpenIbkr={() => setView("ibkr", catalogSymbols)}
              />

              <ChartToolbar
                interval={interval}
                onIntervalChange={(tf) => {
                  setHoveredReadout(null);
                  setInspectedBar({ isoDate: null, events: [], pinned: false });
                  setIntervalValue(tf);
                }}
                onFitAll={() => setFitAllTick((t) => t + 1)}
                priceScaleMode={priceScaleMode}
                onPriceScaleModeChange={setPriceScaleMode}
                chartType={chartType}
                onChartTypeChange={setChartType}
                showVolume={showVolume}
                onToggleVolume={() => setShowVolume((v) => !v)}
                showSma20={showSma20}
                onToggleSma20={() => setShowSma20((v) => !v)}
                showEma50={showEma50}
                onToggleEma50={() => setShowEma50((v) => !v)}
                showSma200={showSma200}
                onToggleSma200={() => setShowSma200((v) => !v)}
                showSma1000={showSma1000}
                onToggleSma1000={() => setShowSma1000((v) => !v)}
                showIndexNorm={showIndexNorm}
                onToggleIndexNorm={handleToggleIndexNorm}
                showNorm50={showNorm50}
                showNorm200={showNorm200}
                showNorm1000={showNorm1000}
                onToggleNormPeriod={handleToggleNormPeriod}
                normStdDev={normStdDev}
                onNormStdDevChange={handleNormStdDevChange}
                showMaSpeed={showMaSpeed}
                onToggleMaSpeed={handleToggleMaSpeed}
                showMaSpeed50={showMaSpeed50}
                showMaSpeed200={showMaSpeed200}
                showMaSpeed1000={showMaSpeed1000}
                onToggleMaSpeedPeriod={handleToggleMaSpeedPeriod}
                maSpeedAvgOverride={maSpeedAvgOverride}
                onMaSpeedAvgOverrideChange={handleMaSpeedAvgOverrideChange}
                onOpenGuide={() => handleOpenGuide("normalized")}
                onOpenMaSpeedGuide={() => handleOpenGuide("maSpeed")}
                strategyControl={
                  <StrategyToolbarControl
                    strategyId={terminalStrategy.strategyId}
                    currency={activeCurrency}
                    params={strategyParams}
                    layers={strategyLayers}
                    isDrifted={strategyDrifted}
                    driftSummary={strategyDriftSummary}
                    onSelectStrategy={handleSelectStrategy}
                    onUpdateParams={handleUpdateStrategyParams}
                    onResetDefaults={handleResetStrategyDefaults}
                    onUpdateLayers={(patch) =>
                      setStrategyLayers((prev) => ({ ...prev, ...patch }))
                    }
                    onSnapToDefaults={snapChartToStrategyDefaults}
                    onOpenRulebook={() => handleOpenGuide("strategy")}
                  />
                }
              />

              <OhlcLegend
                readout={hoveredReadout ?? defaultReadout}
                interval={interval}
                decimals={decimals}
                chartType={chartType}
                showVolume={showVolume}
                showSma20={showSma20}
                showEma50={showEma50}
                showSma200={showSma200}
                showSma1000={showSma1000}
                showIndexNorm={showIndexNorm}
                showNorm50={showNorm50}
                showNorm200={showNorm200}
                showNorm1000={showNorm1000}
                normStdDev={normStdDev}
                showMaSpeed={showMaSpeed}
                showMaSpeed50={showMaSpeed50}
                showMaSpeed200={showMaSpeed200}
                showMaSpeed1000={showMaSpeed1000}
                maSpeedAvgOverride={maSpeedAvgOverride}
              />

              <div className={`relative w-full ${chartStageHeight}`}>
                {!showChartLoading && !showChartError && !showChartEmpty && (
                  <>
                    <MarketChart
                      symbol={activeSymbol}
                      interval={interval}
                      candles={candles}
                      indicators={indicators}
                      maSpeedAverages={maSpeedAverages}
                      decimals={decimals}
                      chartType={chartType}
                      priceScaleMode={priceScaleMode}
                      fitAllTick={fitAllTick}
                      theme={theme}
                      showVolume={showVolume}
                      showSma20={showSma20}
                      showEma50={showEma50}
                      showSma200={showSma200}
                      showSma1000={showSma1000}
                      showIndexNorm={showIndexNorm}
                      showNorm50={showNorm50}
                      showNorm200={showNorm200}
                      showNorm1000={showNorm1000}
                      normStdDev={normStdDev}
                      showMaSpeed={showMaSpeed}
                      showMaSpeed50={showMaSpeed50}
                      showMaSpeed200={showMaSpeed200}
                      showMaSpeed1000={showMaSpeed1000}
                      onCrosshairChange={setHoveredReadout}
                      strategyEnabled={strategyEnabled}
                      strategySimulation={activeStrategySimulation}
                      strategyLayers={strategyLayers}
                      activeCohortId={activeCohortId}
                      focusCohortRequest={focusCohortRequest}
                      onSelectCohort={(cid) => handleFocusCohort(cid, false)}
                      onInspectBarEvents={(iso, evts, pinned) => {
                        setInspectedBar((prev) => {
                          if (!pinned && prev.pinned) {
                            return prev;
                          }
                          return { isoDate: iso, events: evts, pinned };
                        });
                      }}
                    />
                    <CohortCrosshairCard
                      strategyEnabled={strategyEnabled}
                      interval={interval}
                      decimals={decimals}
                      cohorts={activeStrategySimulation?.cohorts ?? []}
                      activeCohortId={activeCohortId}
                      inspectedBarIsoDate={inspectedBar.isoDate}
                      inspectedEvents={inspectedBar.events}
                      inspectedPinned={inspectedBar.pinned}
                      onFocusCohort={(cid) => handleFocusCohort(cid, true)}
                      onClearInspection={() =>
                        setInspectedBar({ isoDate: null, events: [], pinned: false })
                      }
                      onSwitchToDaily={() => {
                        setHoveredReadout(null);
                        setIntervalValue("1D");
                      }}
                    />
                  </>
                )}

                {showChartLoading && <ChartLoadingState />}

                {showChartEmpty && (
                  <ChartEmptyState
                    symbol={activeSymbol}
                    interval={interval}
                    onSwitchDaily={() => setIntervalValue("1D")}
                    onReload={refresh}
                  />
                )}

                {showChartError && (
                  <ChartErrorState
                    error={candlesError ?? "Market data unavailable"}
                    onRetry={refresh}
                  />
                )}
              </div>

              {showNormInsufficientNotice && (
                <div
                  data-testid="norm-insufficient-notice"
                  className="px-4 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#101725] flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono"
                >
                  <span>
                    Index Normalization unavailable on {interval} — {candles.length.toLocaleString("en-US")}{" "}
                    bars loaded (needs ≥{minSelectedNormPeriod} bars).
                  </span>
                  {interval !== "1D" && (
                    <button
                      type="button"
                      onClick={() => {
                        setHoveredReadout(null);
                        setIntervalValue("1D");
                      }}
                      className="font-sans font-medium text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      Switch to 1D
                    </button>
                  )}
                </div>
              )}

              {showMaSpeedInsufficientNotice && (
                <div
                  data-testid="ma-speed-insufficient-notice"
                  className="px-4 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#101725] flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono"
                >
                  <span>
                    MA Speed unavailable on {interval} — {candles.length.toLocaleString("en-US")}{" "}
                    bars loaded (needs ≥{minSelectedMaSpeedPeriod + 1} bars).
                  </span>
                  {interval !== "1D" && !showNormInsufficientNotice && (
                    <button
                      type="button"
                      onClick={() => {
                        setHoveredReadout(null);
                        setIntervalValue("1D");
                      }}
                      className="font-sans font-medium text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      Switch to 1D
                    </button>
                  )}
                </div>
              )}

              {strategyEnabled && (
                <StrategyPanel
                  symbol={activeSymbol}
                  currency={activeCurrency}
                  assetClass={activeAssetClass}
                  theme={theme}
                  candles1D={activeStrategyCandles1D}
                  escapeDisabled={infoDrawerOpen || watchlistManagerState.open}
                  interval={interval}
                  decimals={decimals}
                  params={strategyParams}
                  simulation={activeStrategySimulation}
                  loading={activeStrategyLoading}
                  error={activeStrategyError}
                  ledgerOpen={terminalStrategy.ledger}
                  activeCohortId={activeCohortId}
                  onToggleLedger={() =>
                    updateTerminalStrategy((prev) => ({
                      ...prev,
                      ledger: !prev.ledger,
                    }))
                  }
                  onUpdateAllocation={(alloc) =>
                    updateTerminalStrategy((prev) => ({ ...prev, alloc }))
                  }
                  onUpdateStartDate={(start) =>
                    updateTerminalStrategy((prev) => ({ ...prev, start }))
                  }
                  onFocusCohort={handleFocusCohort}
                  onSwitchToDaily={() => {
                    setHoveredReadout(null);
                    setIntervalValue("1D");
                  }}
                  onClearStartDate={() =>
                    updateTerminalStrategy((prev) => ({ ...prev, start: null }))
                  }
                  onOpenRulebook={() => handleOpenGuide("strategy")}
                />
              )}

              <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#101725] flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <div className="flex flex-wrap items-center gap-3">
                  <span>{feedSummary}</span>
                  <span>•</span>
                  <span className="font-mono tabular-nums">
                    Updated: {formatUtcTimeOnly(lastUpdated)}
                  </span>
                </div>
                <div className="font-mono">TradingView Lightweight Charts • FastAPI</div>
              </div>
              </section>
            )}
          </div>
        </main>
      )}

      <PortfolioMembershipDialog
        open={membershipDialogSymbol !== null}
        symbol={membershipDialogSymbol}
        instrument={dialogInstrument}
        activeInterval={dialogActiveInterval}
        allIntervals={portfolioSync.document.intervals}
        candles1D={dialogCandles1D}
        candlesLoading={dialogCandlesLoading}
        chartStrategyParams={strategyParams}
        isSaving={portfolioSync.syncStatus === "syncing"}
        onClose={() => setMembershipDialogSymbol(null)}
        onAddInterval={portfolioSync.addInterval}
        onUpdateActiveInterval={portfolioSync.updateActiveInterval}
        onCloseActiveInterval={portfolioSync.closeActiveInterval}
        onDeleteInterval={portfolioSync.deleteInterval}
      />

      <ChangePasswordModal
        open={changePasswordModalOpen}
        onClose={() => setChangePasswordModalOpen(false)}
        onChangePassword={onChangePassword}
      />

      <WatchlistManagerModal
        open={watchlistManagerState.open}
        initialMode={watchlistManagerState.mode}
        watchlists={pinnedWatchlist.watchlists}
        activeWatchlistId={pinnedWatchlist.activeWatchlistId}
        catalog={catalog}
        instruments={instruments}
        escapeDisabled={infoDrawerOpen}
        onClose={() =>
          setWatchlistManagerState((prev) => ({ ...prev, open: false }))
        }
        onSelectActive={(id) => {
          pinnedWatchlist.setActiveWatchlistId(id);
          setWatchlistTab("pinned");
        }}
        onCreate={handleCreateWatchlist}
        onRename={handleRenameWatchlist}
        onDuplicate={handleDuplicateWatchlist}
        onDelete={handleDeleteWatchlist}
        onMoveWatchlist={handleMoveWatchlist}
        onMoveSymbol={handleMoveSymbolInWatchlist}
        onRemoveSymbol={handleRemoveSymbolFromWatchlist}
        onRemoveRule={handleRemoveIndexRule}
        resolvedSymbolsByWatchlistId={resolvedSymbolsByWatchlistId}
        onRestoreCore5={handleRestoreCore5}
      />

      <InfoGuideDrawer
        open={infoDrawerOpen}
        activeTab={infoDrawerTab}
        onTabChange={setInfoDrawerTab}
        onClose={() => setInfoDrawerOpen(false)}
        snapshot={guideSnapshot}
      />

      {isMobile && view === "terminal" && (
        <MobileWatchlistSheet
          open={mobileWatchlistOpen}
          onClose={() => setMobileWatchlistOpen(false)}
          escapeDisabled={Boolean(
            membershipDialogSymbol ||
              changePasswordModalOpen ||
              infoDrawerOpen ||
              watchlistManagerState.open
          )}
        >
          <WatchlistRail {...watchlistRailProps} variant="sheet" />
        </MobileWatchlistSheet>
      )}

      {isMobile && (
        <MobileBottomNav
          activeView={view}
          terminalView={terminalView}
          terminalHref={terminalChartHref}
          portfolioHref={portfolioHref}
          comparatorHref={comparatorHref}
          watchlistStatsHref={watchlistStatsHref}
          onSelectTerminalPane={(mode) => {
            setMobileWatchlistOpen(false);
            if (mode === "watchlist-stats") {
              setTerminalView("watchlist-stats", {
                statsScope: contextMarketScope,
              });
              return;
            }
            setTerminalView(mode);
          }}
          onSelectComparator={() => {
            setMobileWatchlistOpen(false);
            setView("comparator", catalogSymbols);
          }}
          onSelectEntries={() => {
            setMobileWatchlistOpen(false);
            setView("entries", catalogSymbols);
          }}
        />
      )}

      <UndoToast toast={undoToast} onDismiss={() => setUndoToast(null)} />
    </div>
  );
}

export function App() {
  const { theme, toggleTheme } = useTheme();
  const auth = useAuth();
  const [pathname, setPathname] = useState(() => window.location.pathname);
  const [search, setSearch] = useState(() => window.location.search);

  useEffect(() => {
    const onPopState = () => {
      setPathname(window.location.pathname);
      setSearch(window.location.search);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const navigate = useCallback((href: string, replace = false) => {
    if (replace) {
      window.history.replaceState(null, "", href);
    } else {
      window.history.pushState(null, "", href);
    }
    setPathname(window.location.pathname);
    setSearch(window.location.search);
  }, []);

  const authRoute = parseAuthRoute(pathname);
  const searchParams = useMemo(() => new URLSearchParams(search), [search]);
  const returnTo = useMemo(() => {
    if (authRoute !== null) {
      return sanitizeReturnTo(searchParams.get("returnTo"));
    }
    return sanitizeReturnTo(`${pathname}${search}`);
  }, [authRoute, pathname, search, searchParams]);

  const rawNotice = searchParams.get("notice");
  const loginNotice: "expired" | null =
    auth.sessionExpired || rawNotice === "expired" ? "expired" : null;

  useEffect(() => {
    if (auth.status === "unauthenticated" && authRoute === null) {
      const target = buildLoginHref(
        `${window.location.pathname}${window.location.search}`,
        auth.sessionExpired ? "expired" : null
      );
      navigate(target, true);
    } else if (auth.status === "authenticated" && authRoute === "login") {
      navigate(returnTo, true);
    }
  }, [auth.status, auth.sessionExpired, authRoute, navigate, returnTo]);

  if (auth.status === "checking") {
    return (
      <AuthLayout
        theme={theme}
        onToggleTheme={toggleTheme}
        title="Checking session…"
        subtitle="Verifying your access to the Fractanomics portal."
      >
        <div
          role="status"
          className="flex items-center justify-center gap-2 py-4 text-xs text-slate-600 dark:text-slate-300"
        >
          <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
          <span>Please wait…</span>
        </div>
      </AuthLayout>
    );
  }

  if (auth.status === "error") {
    return (
      <AuthLayout
        theme={theme}
        onToggleTheme={toggleTheme}
        title="Connection issue"
        subtitle="We couldn't verify your sign-in status right now."
      >
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-rose-500/60 bg-rose-50 dark:bg-rose-950/30 px-3 py-2.5 text-xs text-rose-700 dark:text-rose-300"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{auth.error ?? "Authentication service is temporarily unavailable."}</span>
        </div>
        <button
          type="button"
          onClick={auth.retryCheck}
          className="w-full rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-4 min-h-[44px] md:min-h-[38px] text-sm md:text-xs font-semibold transition-colors"
        >
          Retry
        </button>
      </AuthLayout>
    );
  }

  if (auth.status !== "authenticated" || !auth.user) {
    return (
      <LoginView
        theme={theme}
        onToggleTheme={toggleTheme}
        returnTo={returnTo}
        notice={loginNotice}
        onSignIn={async (username, password, rememberMe) => {
          const signedIn = await auth.signIn(username, password, rememberMe);
          navigate(returnTo, true);
          return signedIn;
        }}
      />
    );
  }

  return (
    <AuthenticatedApp
      user={auth.user}
      theme={theme}
      toggleTheme={toggleTheme}
      onSignOut={async () => {
        await auth.signOut();
        navigate("/login", true);
      }}
      onSignOutAll={async () => {
        await auth.signOutAll();
        navigate("/login", true);
      }}
      onChangePassword={auth.changePassword}
    />
  );
}

export default App;
