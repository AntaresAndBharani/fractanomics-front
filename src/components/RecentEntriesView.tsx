import { useCallback, useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import { useIsMobile } from "../hooks/useIsMobile";
import type { RecentEntriesCacheSource } from "../hooks/useRecentEntries";
import {
  RECENT_ENTRY_WINDOWS,
  type RecentEntriesPayload,
  type RecentEntryItem,
  type RecentEntryTradeStatus,
  type RecentEntryWindow,
} from "../types/entries";
import type { IbkrHoldingSummary } from "../types/ibkr";
import type { CatalogInstrument } from "../types/market";
import {
  formatMoneyInCurrency,
  formatPrice,
  formatSignedPercent,
} from "../utils/format";
import {
  INDEX_TOP_PCT_OPTIONS,
  MARKET_CAP_TIER_OPTIONS,
  buildIndexRankLookup,
  formatMarketCapDisplay,
  matchesIndexTopPct,
  matchesMarketCapTier,
  toUsdMarketCap,
  type IndexRankLookup,
  type IndexTopPctFilter,
  type MarketCapTier,
} from "../utils/marketCap";
import { STRATEGIES } from "../strategies/registry";
import { buildRecentEntriesCsv, downloadCsv } from "../utils/recentEntriesCsv";
import {
  ENTRY_GROUP_LABELS,
  compareEntriesByIndex,
  computeConfluenceSymbols,
  countActiveColumnFilters,
  createEmptyColumnFilters,
  matchesAllColumnFilters,
  resolveEntryIndexCell,
  type ColumnFilterKey,
  type ColumnFilterState,
  type RecentEntriesSortKey,
  type RecentEntriesSortState,
} from "../utils/recentEntriesFilters";
import { RecentEntriesColumnFilters } from "./RecentEntriesColumnFilters";

export type { RecentEntriesSortKey, RecentEntriesSortState };

const PAGE_SIZE = 50;
const EMPTY_CATALOG: readonly CatalogInstrument[] = [];

const MOBILE_SORT_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "index:asc", label: "Index (A–Z)" },
  { value: "market_cap:desc", label: "Market Cap (High → Low)" },
  { value: "market_cap:asc", label: "Market Cap (Low → High)" },
  { value: "return:desc", label: "% Since Entry (High → Low)" },
  { value: "entry_date:desc", label: "Entry Date (Newest)" },
  { value: "ibkr:desc", label: "IBKR Value (High → Low)" },
  { value: "ibkr:asc", label: "IBKR Value (Low → High)" },
  { value: "asset:asc", label: "Asset (A–Z)" },
];

function formatIbkrTooltip(holding: IbkrHoldingSummary): string {
  const qty = formatPrice(
    holding.quantity,
    Number.isInteger(holding.quantity) ? 0 : 4
  );
  const mode = holding.usingLive ? "LIVE" : "EOD";
  const weight =
    holding.weightNavPct != null && Number.isFinite(holding.weightNavPct)
      ? ` · ${holding.weightNavPct.toFixed(2)}% of NAV`
      : "";
  const accts =
    holding.accountCount > 1 ? ` · ${holding.accountCount} accounts` : "";
  if (
    !holding.costBasisAvailable ||
    holding.avgCost === null ||
    holding.unrealizedPnlBase === null ||
    holding.unrealizedPnlPct === null
  ) {
    return `Held in IBKR (${mode}): ${qty}${weight} · Cost basis unavailable${accts}`;
  }
  const avgCost = formatMoneyInCurrency(holding.avgCost, holding.nativeCurrency, {
    decimals: 2,
  });
  const pnlBase = formatMoneyInCurrency(
    holding.unrealizedPnlBase,
    holding.baseCurrency,
    { signed: true, decimals: 2 }
  );
  const pnlPct = formatSignedPercent(holding.unrealizedPnlPct);
  return `Held in IBKR (${mode}): ${qty} @ ${avgCost}${weight} · Unrealized P&L: ${pnlBase} (${pnlPct})${accts}`;
}

const WINDOW_LABELS: Record<RecentEntryWindow, string> = {
  today: "Today",
  "3d": "Last 3 Days",
  "1w": "Last Week",
  "2w": "Last 2 Weeks",
};

function formatUtcTimestamp(iso: string | undefined | null): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  const hh = String(parsed.getUTCHours()).padStart(2, "0");
  const mm = String(parsed.getUTCMinutes()).padStart(2, "0");
  return `${hh}:${mm} UTC`;
}

function isPriorDaySnapshot(asOfDate: string): boolean {
  const expectedAsOf = new Date(Date.now() - 26 * 3600 * 1000).toISOString().slice(0, 10);
  return asOfDate < expectedAsOf;
}

type TypeFilter = "all" | "signals" | "open" | "closed";

const GROUP_LABELS = ENTRY_GROUP_LABELS;

const STATUS_LABELS: Record<RecentEntryTradeStatus, string> = {
  signal_pending: "Signal",
  open: "Open",
  closed_tp: "TP",
  closed_sl: "SL",
  closed_time_stop: "Time stop",
};

function statusClasses(status: RecentEntryTradeStatus): string {
  switch (status) {
    case "signal_pending":
      return "bg-cyan-50 dark:bg-cyan-950/60 border-cyan-500/70 text-cyan-700 dark:text-cyan-300";
    case "open":
      return "bg-emerald-50 dark:bg-emerald-950/50 border-emerald-500/70 text-emerald-700 dark:text-emerald-300";
    case "closed_tp":
      return "bg-blue-50 dark:bg-blue-950/50 border-blue-500/60 text-blue-700 dark:text-blue-300";
    case "closed_sl":
      return "bg-rose-50 dark:bg-rose-950/50 border-rose-500/60 text-rose-700 dark:text-rose-300";
    default:
      return "bg-amber-50 dark:bg-amber-950/40 border-amber-500/60 text-amber-700 dark:text-amber-300";
  }
}

export interface RecentEntriesWatchlist {
  id: string;
  name: string;
  symbols: readonly string[];
}

export interface RecentEntriesViewProps {
  data: RecentEntriesPayload | null;
  catalog?: readonly CatalogInstrument[];
  loading: boolean;
  refreshing?: boolean;
  cacheSource?: RecentEntriesCacheSource;
  progress: { loaded: number; total: number } | null;
  error: string | null;
  onRefresh: () => void;
  onRetry: () => void;
  watchlists: readonly RecentEntriesWatchlist[];
  defaultWatchlistSymbols: ReadonlySet<string>;
  ibkrHeldSymbols?: ReadonlySet<string>;
  ibkrHoldingsBySymbol?: ReadonlyMap<string, IbkrHoldingSummary>;
  ibkrHasSnapshot?: boolean;
  onToggleWatchlist: (symbol: string) => void;
  onInspectEntry: (symbol: string, strategyId: string) => void;
}

function typeMatches(item: RecentEntryItem, filter: TypeFilter): boolean {
  switch (filter) {
    case "signals":
      return item.entry_kind === "signal";
    case "open":
      return item.trade_status === "open";
    case "closed":
      return item.trade_status.startsWith("closed_");
    default:
      return true;
  }
}

function compareEntries(
  sort: RecentEntriesSortState,
  a: RecentEntryItem,
  b: RecentEntryItem,
  indexRankLookup: IndexRankLookup,
  ibkrHoldingsBySymbol: ReadonlyMap<string, IbkrHoldingSummary>
): number {
  const sign = sort.dir === "asc" ? 1 : -1;
  if (sort.key === "index") {
    return sign * compareEntriesByIndex(a, b, indexRankLookup);
  }
  if (sort.key === "market_cap") {
    const am = toUsdMarketCap(a.market_cap, a.currency);
    const bm = toUsdMarketCap(b.market_cap, b.currency);
    // Keep missing market caps strictly last regardless of sort direction.
    if (am === null && bm === null) return a.symbol.localeCompare(b.symbol);
    if (am === null) return 1;
    if (bm === null) return -1;
    if (am !== bm) return sign * (am - bm);
    return a.symbol.localeCompare(b.symbol);
  }
  if (sort.key === "ibkr") {
    const av = ibkrHoldingsBySymbol.get(a.symbol.trim().toUpperCase())?.valueBase ?? null;
    const bv = ibkrHoldingsBySymbol.get(b.symbol.trim().toUpperCase())?.valueBase ?? null;
    // Keep unheld rows strictly last regardless of sort direction.
    if (av === null && bv === null) return a.symbol.localeCompare(b.symbol);
    if (av === null) return 1;
    if (bv === null) return -1;
    if (av !== bv) return sign * (av - bv);
    return a.symbol.localeCompare(b.symbol);
  }
  switch (sort.key) {
    case "asset":
      return sign * a.symbol.localeCompare(b.symbol);
    case "entry_date":
      return (
        sign *
        (a.entry_date ?? "9999-12-31").localeCompare(b.entry_date ?? "9999-12-31")
      );
    case "entry_price":
      return sign * ((a.entry_price ?? Infinity) - (b.entry_price ?? Infinity));
    case "current_price":
      return sign * (a.current_price - b.current_price);
    case "return":
      return (
        sign *
        ((a.return_since_entry_pct ?? -Infinity) -
          (b.return_since_entry_pct ?? -Infinity))
      );
    case "strategy":
      return sign * a.strategy_id.localeCompare(b.strategy_id);
    default:
      return sign * a.trade_status.localeCompare(b.trade_status);
  }
}

function returnClass(value: number | null): string {
  if (value === null) return "text-slate-400";
  return value >= 0
    ? "text-emerald-600 dark:text-emerald-400"
    : "text-rose-600 dark:text-rose-400";
}

export function RecentEntriesView({
  data,
  catalog = EMPTY_CATALOG,
  loading,
  refreshing = false,
  cacheSource = null,
  progress,
  error,
  onRefresh,
  onRetry,
  watchlists,
  defaultWatchlistSymbols,
  ibkrHeldSymbols,
  ibkrHoldingsBySymbol,
  ibkrHasSnapshot,
  onToggleWatchlist,
  onInspectEntry,
}: RecentEntriesViewProps) {
  const isMobile = useIsMobile();
  const [windowId, setWindowId] = useState<RecentEntryWindow>("2w");
  const [scope, setScope] = useState("all");
  const [marketCapTier, setMarketCapTier] = useState<MarketCapTier>("all");
  const [topPct, setTopPct] = useState<IndexTopPctFilter>("all");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [query, setQuery] = useState("");
  const [columnFilters, setColumnFilters] = useState<ColumnFilterState>(() =>
    createEmptyColumnFilters()
  );
  const [colFiltersExpanded, setColFiltersExpanded] = useState(true);
  const [sort, setSort] = useState<RecentEntriesSortState | null>(null);
  const [visible, setVisible] = useState(PAGE_SIZE);

  const indexRankLookup = useMemo(() => buildIndexRankLookup(catalog), [catalog]);

  const { normalizedIbkrHoldings, effectiveIbkrHeldSet } = useMemo(() => {
    const holdings = new Map<string, IbkrHoldingSummary>();
    const held = new Set<string>();
    if (ibkrHoldingsBySymbol) {
      for (const [key, val] of ibkrHoldingsBySymbol.entries()) {
        const sym = key.trim().toUpperCase();
        if (!sym) continue;
        holdings.set(sym, val);
        held.add(sym);
      }
    }
    if (ibkrHeldSymbols) {
      for (const key of ibkrHeldSymbols) {
        const sym = key.trim().toUpperCase();
        if (sym) held.add(sym);
      }
    }
    return { normalizedIbkrHoldings: holdings, effectiveIbkrHeldSet: held };
  }, [ibkrHoldingsBySymbol, ibkrHeldSymbols]);

  const effectiveIbkrHasSnapshot = ibkrHasSnapshot ?? effectiveIbkrHeldSet.size > 0;

  const strategyLabels = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of STRATEGIES) {
      map.set(s.id, s.shortName || s.name);
    }
    for (const s of data?.strategies ?? []) {
      map.set(s.strategy_id, s.short_name || s.name);
    }
    return map;
  }, [data]);
  const registeredStrategyIds = useMemo(() => {
    const ids = new Set<string>(STRATEGIES.map((s) => s.id));
    for (const s of data?.strategies ?? []) {
      ids.add(s.strategy_id);
    }
    return [...ids];
  }, [data]);
  const labelFor = useCallback(
    (id: string) => strategyLabels.get(id) ?? id,
    [strategyLabels]
  );

  const indexOptions = useMemo(() => {
    const set = new Set<string>();
    for (const e of data?.entries ?? []) {
      for (const idx of e.indices) set.add(idx);
    }
    return [...set].sort();
  }, [data]);

  const groupOptions = useMemo(() => {
    const set = new Set<string>();
    for (const e of data?.entries ?? []) {
      if (e.group) set.add(e.group);
    }
    for (const c of catalog) {
      if (c.group) set.add(c.group);
    }
    return [...set].sort();
  }, [data, catalog]);

  const scopeSymbols = useMemo(() => {
    if (!scope.startsWith("wl:")) return null;
    const wl = watchlists.find((w) => w.id === scope.slice(3));
    return new Set((wl?.symbols ?? []).map((s) => s.toUpperCase()));
  }, [scope, watchlists]);

  const level1Base = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data?.entries ?? []).filter((e) => {
      if (scopeSymbols && !scopeSymbols.has(e.symbol.toUpperCase())) return false;
      if (scope.startsWith("class:") && e.group !== scope.slice(6)) return false;
      if (scope.startsWith("index:") && !e.indices.includes(scope.slice(6))) return false;
      if (!typeMatches(e, typeFilter)) return false;
      if (
        !matchesMarketCapTier(toUsdMarketCap(e.market_cap, e.currency), marketCapTier)
      ) {
        return false;
      }
      if (!matchesIndexTopPct(e.symbol, e.indices, topPct, scope, indexRankLookup)) {
        return false;
      }
      if (q && !e.symbol.toLowerCase().includes(q) && !e.name.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [
    data,
    scope,
    scopeSymbols,
    typeFilter,
    marketCapTier,
    topPct,
    indexRankLookup,
    query,
  ]);

  const level1WindowEntries = useMemo(
    () => level1Base.filter((e) => e.windows.includes(windowId)),
    [level1Base, windowId]
  );

  const windowConfluenceSymbols = useMemo(
    () => computeConfluenceSymbols(level1WindowEntries),
    [level1WindowEntries]
  );

  const base = useMemo(
    () =>
      level1Base.filter((e) =>
        matchesAllColumnFilters(
          e,
          columnFilters,
          undefined,
          effectiveIbkrHeldSet,
          windowConfluenceSymbols
        )
      ),
    [level1Base, columnFilters, effectiveIbkrHeldSet, windowConfluenceSymbols]
  );

  const windowCounts = useMemo(() => {
    const counts: Record<RecentEntryWindow, number> = {
      today: 0,
      "3d": 0,
      "1w": 0,
      "2w": 0,
    };
    const windows: RecentEntryWindow[] = ["today", "3d", "1w", "2w"];
    for (const w of windows) {
      const inWindow = level1Base.filter((e) => e.windows.includes(w));
      const conf = computeConfluenceSymbols(inWindow);
      let count = 0;
      for (const e of inWindow) {
        if (matchesAllColumnFilters(e, columnFilters, undefined, effectiveIbkrHeldSet, conf)) {
          count += 1;
        }
      }
      counts[w] = count;
    }
    return counts;
  }, [level1Base, columnFilters, effectiveIbkrHeldSet]);

  const rows = useMemo(() => {
    const filtered = base.filter((e) => e.windows.includes(windowId));
    if (!sort) return filtered;
    return [...filtered].sort((a, b) =>
      compareEntries(sort, a, b, indexRankLookup, normalizedIbkrHoldings)
    );
  }, [base, windowId, sort, indexRankLookup, normalizedIbkrHoldings]);

  const activeColFilterCount = useMemo(
    () => countActiveColumnFilters(columnFilters),
    [columnFilters]
  );

  const hasFilters =
    scope !== "all" ||
    marketCapTier !== "all" ||
    topPct !== "all" ||
    typeFilter !== "all" ||
    query.trim() !== "" ||
    activeColFilterCount > 0;

  const handleChangeColumnFilter = useCallback(
    (key: ColumnFilterKey, nextSelected: ReadonlySet<string>) => {
      setColumnFilters((prev) => ({ ...prev, [key]: nextSelected }));
      setVisible(PAGE_SIZE);
    },
    []
  );

  const handleClearColumnFilter = useCallback((key: ColumnFilterKey) => {
    setColumnFilters((prev) => ({ ...prev, [key]: new Set<string>() }));
    setVisible(PAGE_SIZE);
  }, []);

  const handleClearAllColumnFilters = useCallback(() => {
    setColumnFilters(createEmptyColumnFilters());
    setVisible(PAGE_SIZE);
  }, []);

  const resetFilters = () => {
    setScope("all");
    setMarketCapTier("all");
    setTopPct("all");
    setTypeFilter("all");
    setQuery("");
    setColumnFilters(createEmptyColumnFilters());
    setVisible(PAGE_SIZE);
  };

  const toggleSort = useCallback((key: RecentEntriesSortKey) => {
    setSort((prev) => {
      if (!prev || prev.key !== key) return { key, dir: "desc" };
      if (prev.dir === "desc") return { key, dir: "asc" };
      return null;
    });
  }, []);

  const handleExport = () => {
    const csv = buildRecentEntriesCsv(
      rows,
      labelFor,
      normalizedIbkrHoldings,
      effectiveIbkrHeldSet,
      windowConfluenceSymbols
    );
    downloadCsv(`recent-entries-${windowId}-${data?.as_of_date ?? "latest"}.csv`, csv);
  };

  const renderStrategyBadge = (item: RecentEntryItem) => {
    const sym = item.symbol.trim().toUpperCase();
    const isConfluence = windowConfluenceSymbols.has(sym);
    const pillClass =
      item.strategy_id === "ha_ma_1m"
        ? "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300"
        : "border-blue-500/35 bg-blue-500/10 text-blue-700 dark:text-blue-300";
    return (
      <span className="inline-flex items-center gap-1 flex-wrap">
        <span className={`px-1.5 py-0.5 rounded border text-[11px] font-medium ${pillClass}`}>
          {labelFor(item.strategy_id)}
        </span>
        {isConfluence && (
          <span
            data-testid={`entries-both-${item.symbol}-${item.strategy_id}`}
            title="Asset triggered in both strategies within this window"
            className="px-1.5 py-0.5 rounded border border-fuchsia-500/40 bg-fuchsia-500/10 text-[10px] font-semibold text-fuchsia-700 dark:text-fuchsia-300"
          >
            Both
          </span>
        )}
      </span>
    );
  };

  const shown = rows.slice(0, visible);
  const showSkeleton = loading && !data;
  const pct =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.loaded / progress.total) * 100))
      : null;

  const watchlistButton = (item: RecentEntryItem) => {
    const inList = defaultWatchlistSymbols.has(item.symbol.toUpperCase());
    return (
      <button
        type="button"
        aria-label={`${inList ? "Remove" : "Add"} ${item.symbol} ${
          inList ? "from" : "to"
        } watchlist`}
        aria-pressed={inList}
        onClick={(e) => {
          e.stopPropagation();
          onToggleWatchlist(item.symbol);
        }}
        className="w-7 h-7 rounded-md border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-500 hover:text-blue-600 dark:hover:text-blue-400"
      >
        {inList ? (
          <Check className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
        ) : (
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
        )}
      </button>
    );
  };

  const entryDateCell = (item: RecentEntryItem) =>
    item.entry_kind === "signal" ? (
      <span className="inline-flex items-center gap-1.5">
        <span className="text-slate-500 dark:text-slate-400">Next open</span>
        <span className="px-1.5 py-0.5 rounded border text-[10px] font-semibold uppercase tracking-wide bg-cyan-50 dark:bg-cyan-950/60 border-cyan-500/70 text-cyan-700 dark:text-cyan-300">
          Entry signal
        </span>
      </span>
    ) : (
      <span>{item.entry_date}</span>
    );

  const statusBadge = (item: RecentEntryItem) => (
    <span
      className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${statusClasses(
        item.trade_status
      )}`}
    >
      {STATUS_LABELS[item.trade_status]}
    </span>
  );

  const header = (key: RecentEntriesSortKey, label: string, align = "text-left") => (
    <th scope="col" className={`px-3 py-2 ${align} font-semibold`}>
      <button
        type="button"
        onClick={() => toggleSort(key)}
        className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100"
        aria-label={`Sort by ${label}`}
      >
        {label}
        {sort?.key === key &&
          (sort.dir === "asc" ? (
            <ArrowUp className="w-3 h-3" aria-hidden="true" />
          ) : (
            <ArrowDown className="w-3 h-3" aria-hidden="true" />
          ))}
      </button>
    </th>
  );

  const renderIndexCell = (item: RecentEntryItem) => {
    const cell = resolveEntryIndexCell(
      item,
      scope,
      topPct,
      columnFilters.index,
      indexRankLookup
    );
    if (cell.kind === "asset_class") {
      return (
        <span
          className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[11px] font-medium whitespace-nowrap ${
            cell.highlighted
              ? "border-blue-600/70 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300"
              : "border-slate-200 dark:border-slate-700/80 bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300"
          }`}
        >
          {cell.label}
        </span>
      );
    }
    const visibleBadges = cell.badges.slice(0, 2);
    const overflowCount = cell.badges.length - visibleBadges.length;
    return (
      <div className="flex flex-wrap items-center gap-1">
        {visibleBadges.map((b) => (
          <span
            key={b.indexId}
            title={cell.tooltip}
            className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-mono whitespace-nowrap ${
              b.highlighted
                ? "border-blue-600/70 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 font-semibold"
                : "border-slate-200/80 dark:border-slate-700/80 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
            }`}
          >
            {b.rank !== null ? `${b.indexId} · #${b.rank}` : b.indexId}
          </span>
        ))}
        {overflowCount > 0 && (
          <span
            title={cell.tooltip}
            className="inline-flex items-center px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-[10px] font-mono text-slate-500 dark:text-slate-400"
          >
            +{overflowCount}
          </span>
        )}
      </div>
    );
  };

  const mobileSortValue = sort ? `${sort.key}:${sort.dir}` : "default";
  const handleMobileSortChange = (raw: string) => {
    if (raw === "default") {
      setSort(null);
      return;
    }
    const [key, dir] = raw.split(":") as [RecentEntriesSortKey, "asc" | "desc"];
    setSort({ key, dir });
  };

  const busy = loading || refreshing;
  const updatedTime = formatUtcTimestamp(data?.built_at);
  const priorDay = data ? isPriorDaySnapshot(data.as_of_date) : false;
  const showFallbackProgress = loading && progress !== null;

  return (
    <main
      className="max-w-[1680px] mx-auto px-4 py-4 space-y-4"
      data-testid="recent-entries-view"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Recent Entries</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {data
              ? `As of ${data.as_of_date} · ${data.scanned_count} of ${data.total_universe_count} assets`
              : "Strategy entries and pending signals across the curated universe"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] text-xs font-mono">
            {data && (
              <span
                data-testid="entries-freshness-pill"
                title={
                  priorDay
                    ? "Showing the latest available precomputed snapshot while today's daily update completes."
                    : cacheSource === "live_fallback"
                      ? "Computed live because no precomputed snapshot was available yet."
                      : "Precomputed daily after market sync. Click Refresh to check for a newer snapshot."
                }
                className={`px-2.5 py-1.5 inline-flex items-center gap-1.5 ${
                  priorDay || cacheSource === "live_fallback"
                    ? "text-amber-700 dark:text-amber-300"
                    : cacheSource === "network"
                      ? "text-cyan-700 dark:text-cyan-300"
                      : "text-emerald-700 dark:text-emerald-300"
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    priorDay || cacheSource === "live_fallback"
                      ? "bg-amber-500"
                      : cacheSource === "network"
                        ? "bg-cyan-500"
                        : "bg-emerald-500"
                  }`}
                  aria-hidden="true"
                />
                <span>
                  As of {data.as_of_date}
                  {updatedTime ? ` · Updated ${updatedTime}` : ""}
                </span>
              </span>
            )}
            <button
              type="button"
              onClick={onRefresh}
              disabled={busy}
              className={`px-3 py-1.5 font-sans text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50 ${
                data ? "border-l border-slate-200 dark:border-slate-700" : ""
              }`}
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${busy ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              Refresh
            </button>
          </div>
          <button
            type="button"
            onClick={handleExport}
            disabled={rows.length === 0}
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Export CSV
          </button>
        </div>
      </div>

      {showFallbackProgress && (
        <div
          role="progressbar"
          aria-label="Scanning assets"
          aria-valuenow={pct ?? undefined}
          aria-valuemin={0}
          aria-valuemax={100}
          className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden"
        >
          <div
            className="h-full bg-blue-600 transition-all"
            style={{ width: `${pct ?? 8}%` }}
          />
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {RECENT_ENTRY_WINDOWS.map((w) => {
          const active = windowId === w;
          return (
            <button
              key={w}
              type="button"
              aria-pressed={active}
              data-testid={`entries-kpi-${w}`}
              onClick={() => {
                setWindowId(w);
                setVisible(PAGE_SIZE);
              }}
              className={`text-left rounded-xl border p-3 transition-colors bg-white dark:bg-[#131b2b] ${
                active
                  ? "border-blue-600 ring-1 ring-blue-600"
                  : "border-slate-200 dark:border-slate-800 hover:border-slate-400"
              }`}
            >
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {WINDOW_LABELS[w]}
              </div>
              <div className="text-2xl font-semibold font-mono tabular-nums">
                {windowCounts[w]}
              </div>
            </button>
          );
        })}
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Scope"
            value={scope}
            onChange={(e) => {
              setScope(e.target.value);
              setVisible(PAGE_SIZE);
            }}
            className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] text-xs"
          >
            <option value="all">All curated assets</option>
            {watchlists.length > 0 && (
              <optgroup label="My Watchlists">
                {watchlists.map((w) => (
                  <option key={w.id} value={`wl:${w.id}`}>
                    {w.name}
                  </option>
                ))}
              </optgroup>
            )}
            {groupOptions.length > 0 && (
              <optgroup label="Asset Classes">
                {groupOptions.map((g) => (
                  <option key={g} value={`class:${g}`}>
                    {GROUP_LABELS[g] ?? g}
                  </option>
                ))}
              </optgroup>
            )}
            {indexOptions.length > 0 && (
              <optgroup label="Stock Indices">
                {indexOptions.map((i) => (
                  <option key={i} value={`index:${i}`}>
                    {i}
                  </option>
                ))}
              </optgroup>
            )}
          </select>

          <select
            aria-label="Market Cap"
            value={marketCapTier}
            onChange={(e) => {
              setMarketCapTier(e.target.value as MarketCapTier);
              setVisible(PAGE_SIZE);
            }}
            className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] text-xs"
          >
            <option value="all">Any Market Cap</option>
            <optgroup label="Cap Tiers (USD equiv.)">
              {MARKET_CAP_TIER_OPTIONS.tiers.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </optgroup>
            <optgroup label="Minimum Threshold">
              {MARKET_CAP_TIER_OPTIONS.thresholds.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </optgroup>
          </select>

          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-white dark:bg-[#131b2b]">
            {(
              [
                ["all", "All"],
                ["signals", "Signals"],
                ["open", "Open"],
                ["closed", "Closed"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={typeFilter === id}
                onClick={() => {
                  setTypeFilter(id);
                  setVisible(PAGE_SIZE);
                }}
                className={`px-2.5 py-1 rounded-md text-xs font-medium ${
                  typeFilter === id
                    ? "bg-blue-600 text-white"
                    : "text-slate-600 dark:text-slate-400"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <label className="relative flex-1 min-w-[180px] max-w-xs">
            <Search
              className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="Search entries"
              placeholder="Search symbol or name"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setVisible(PAGE_SIZE);
              }}
              className="w-full pl-8 pr-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] text-xs"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-slate-500 dark:text-slate-400 font-medium">
              Index Top %:
            </span>
            <div
              className="inline-flex flex-wrap rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-white dark:bg-[#131b2b]"
              role="group"
              aria-label="Index top percentage"
            >
              <button
                type="button"
                aria-pressed={topPct === "all"}
                onClick={() => {
                  setTopPct("all");
                  setVisible(PAGE_SIZE);
                }}
                className={`px-2.5 py-1 rounded-md text-xs font-medium ${
                  topPct === "all"
                    ? "bg-blue-600 text-white"
                    : "text-slate-600 dark:text-slate-400"
                }`}
              >
                Any
              </button>
              {INDEX_TOP_PCT_OPTIONS.map((pctOpt) => {
                const disabled = !indexRankLookup.hasAnyMarketCapData;
                const active = topPct === pctOpt;
                return (
                  <button
                    key={pctOpt}
                    type="button"
                    disabled={disabled}
                    aria-pressed={active}
                    title={
                      disabled
                        ? "Index rankings unavailable until catalog loads"
                        : `Filter ranked stock indices to top ${pctOpt}% of constituents by market cap (asset classes remain visible)`
                    }
                    onClick={() => {
                      setTopPct(pctOpt);
                      setVisible(PAGE_SIZE);
                    }}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium disabled:opacity-50 disabled:cursor-not-allowed ${
                      active
                        ? "bg-blue-600 text-white"
                        : "text-slate-600 dark:text-slate-400"
                    }`}
                  >
                    Top {pctOpt}%
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="toggle-column-filters"
              aria-expanded={colFiltersExpanded}
              onClick={() => setColFiltersExpanded((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/40"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Column Filters</span>
              {activeColFilterCount > 0 && (
                <span className="px-1.5 rounded-full bg-blue-600 text-white font-mono text-[10px] leading-4">
                  {activeColFilterCount}
                </span>
              )}
              {colFiltersExpanded ? (
                <ChevronUp className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
              )}
            </button>

            {isMobile && (
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                <span>Sort:</span>
                <select
                  aria-label="Sort entries"
                  value={mobileSortValue}
                  onChange={(e) => handleMobileSortChange(e.target.value)}
                  className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] text-xs text-slate-800 dark:text-slate-200"
                >
                  <option value="default">Default order</option>
                  {mobileSortValue !== "default" &&
                    !MOBILE_SORT_OPTIONS.some((o) => o.value === mobileSortValue) && (
                      <option value={mobileSortValue}>Current column sort</option>
                    )}
                  {MOBILE_SORT_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        </div>

        <RecentEntriesColumnFilters
          expanded={colFiltersExpanded}
          allEntries={data?.entries ?? []}
          windowEntries={level1WindowEntries}
          filters={columnFilters}
          ibkrHeldSymbols={effectiveIbkrHeldSet}
          ibkrHasSnapshot={effectiveIbkrHasSnapshot}
          confluenceSymbols={windowConfluenceSymbols}
          registeredStrategyIds={registeredStrategyIds}
          labelForStrategy={labelFor}
          statusLabels={STATUS_LABELS}
          onChangeColumnFilter={handleChangeColumnFilter}
          onClearColumn={handleClearColumnFilter}
          onClearAll={handleClearAllColumnFilters}
        />
      </div>

      {error && data && (
        <div
          role="alert"
          className="rounded-xl border border-rose-300 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 px-4 py-2.5 text-xs flex items-center justify-between gap-3"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={onRetry}
            className="px-2.5 py-1 rounded-lg bg-blue-600 text-white text-xs font-medium shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {error && !data ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-300 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 p-4 text-sm flex items-center justify-between gap-3"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={onRetry}
            className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium"
          >
            Retry
          </button>
        </div>
      ) : showSkeleton ? (
        <div data-testid="entries-skeleton" className="space-y-2" aria-busy="true">
          {Array.from({ length: 6 }, (_, i) => (
            <div
              key={i}
              className="h-10 rounded-lg bg-slate-200/70 dark:bg-slate-800/70 animate-pulse"
            />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131b2b] p-8 text-center text-sm text-slate-500 dark:text-slate-400">
          <p>No entries in this window{hasFilters ? " for the current filters" : ""}.</p>
          {hasFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="mt-3 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium"
            >
              Reset filters
            </button>
          )}
        </div>
      ) : isMobile ? (
        <ul className="space-y-2" data-testid="entries-cards">
          {shown.map((item) => {
            const mc = formatMarketCapDisplay(item.market_cap, item.currency);
            const sym = item.symbol.trim().toUpperCase();
            const holding = normalizedIbkrHoldings.get(sym);
            const isHeld = effectiveIbkrHeldSet.has(sym);
            const ibkrTitle = holding
              ? formatIbkrTooltip(holding)
              : "Held in IBKR account";
            return (
              <li key={`${item.symbol}:${item.strategy_id}:${item.signal_date}`}>
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => onInspectEntry(item.symbol, item.strategy_id)}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (e.key === "Enter") onInspectEntry(item.symbol, item.strategy_id);
                  }}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131b2b] p-3 space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1 min-w-0">
                        <span className="font-semibold truncate">{item.symbol}</span>
                        {isHeld && (
                          <span
                            data-testid={`entries-ibkr-${item.symbol}`}
                            title={ibkrTitle}
                            className="px-1 rounded border border-indigo-500/40 bg-indigo-500/10 text-[9px] font-mono font-semibold text-indigo-700 dark:text-indigo-300 shrink-0"
                          >
                            IBKR
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 truncate">{item.name}</div>
                      {renderIndexCell(item)}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-right font-mono tabular-nums space-y-0.5">
                        <div
                          className="text-[11px] text-slate-600 dark:text-slate-300"
                          title={mc.tooltip ?? undefined}
                        >
                          {mc.text}
                        </div>
                        {holding && (
                          <div
                            data-testid={`entries-ibkr-value-${item.symbol}`}
                            title={ibkrTitle}
                            className="text-[11px] font-medium text-indigo-700 dark:text-indigo-300 whitespace-nowrap"
                          >
                            <div>
                              {formatMoneyInCurrency(holding.valueBase, holding.baseCurrency, {
                                decimals: 2,
                              })}
                            </div>
                            {holding.weightNavPct != null &&
                              Number.isFinite(holding.weightNavPct) && (
                                <div
                                  data-testid={`entries-ibkr-weight-${item.symbol}`}
                                  className="text-[10px] font-normal text-slate-500 dark:text-slate-400"
                                >
                                  {holding.weightNavPct.toFixed(1)}%
                                </div>
                              )}
                          </div>
                        )}
                      </div>
                      {watchlistButton(item)}
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
                    {renderStrategyBadge(item)}
                    {statusBadge(item)}
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    {entryDateCell(item)}
                  </div>
                  <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                    <span>
                      {formatPrice(item.entry_price, item.decimals)} →{" "}
                      {formatPrice(item.current_price, item.decimals)}
                    </span>
                    <span className={returnClass(item.return_since_entry_pct)}>
                      {item.return_since_entry_pct === null
                        ? "—"
                        : formatSignedPercent(item.return_since_entry_pct)}
                    </span>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131b2b]">
          <table className="w-full text-xs" data-testid="entries-table">
            <thead className="text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                {header("index", "Index")}
                {header("asset", "Asset")}
                {header("market_cap", "Market Cap", "text-right")}
                {header("entry_date", "Entry Date")}
                {header("entry_price", "Entry Price", "text-right")}
                {header("current_price", "Current Price", "text-right")}
                {header("return", "% Since Entry", "text-right")}
                {header("strategy", "Strategy")}
                {header("status", "Status")}
                {header("ibkr", "IBKR Value", "text-right")}
                <th scope="col" className="px-3 py-2 w-10">
                  <span className="sr-only">Watchlist</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((item) => {
                const mc = formatMarketCapDisplay(item.market_cap, item.currency);
                const sym = item.symbol.trim().toUpperCase();
                const holding = normalizedIbkrHoldings.get(sym);
                const isHeld = effectiveIbkrHeldSet.has(sym);
                const ibkrTitle = holding
                  ? formatIbkrTooltip(holding)
                  : "Held in IBKR account";
                return (
                  <tr
                    key={`${item.symbol}:${item.strategy_id}:${item.signal_date}`}
                    tabIndex={0}
                    onClick={() => onInspectEntry(item.symbol, item.strategy_id)}
                    onKeyDown={(e) => {
                      if (e.target !== e.currentTarget) return;
                      if (e.key === "Enter") onInspectEntry(item.symbol, item.strategy_id);
                    }}
                    className="border-b border-slate-100 dark:border-slate-800/60 hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                  >
                    <td className="px-3 py-2">{renderIndexCell(item)}</td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold">{item.symbol}</span>
                        {isHeld && (
                          <span
                            data-testid={`entries-ibkr-${item.symbol}`}
                            title={ibkrTitle}
                            className="px-1 rounded border border-indigo-500/40 bg-indigo-500/10 text-[9px] font-mono font-semibold text-indigo-700 dark:text-indigo-300 shrink-0"
                          >
                            IBKR
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate max-w-[260px]">
                        {item.name}
                      </div>
                    </td>
                    <td
                      className="px-3 py-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-200"
                      title={mc.tooltip ?? undefined}
                    >
                      {mc.text}
                    </td>
                    <td className="px-3 py-2">{entryDateCell(item)}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      {formatPrice(item.entry_price, item.decimals)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      {formatPrice(item.current_price, item.decimals)}
                    </td>
                    <td
                      className={`px-3 py-2 text-right font-mono tabular-nums ${returnClass(
                        item.return_since_entry_pct
                      )}`}
                    >
                      {item.return_since_entry_pct === null
                        ? "—"
                        : formatSignedPercent(item.return_since_entry_pct)}
                    </td>
                    <td className="px-3 py-2">{renderStrategyBadge(item)}</td>
                    <td className="px-3 py-2">{statusBadge(item)}</td>
                    <td
                      className={`px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap ${
                        isHeld
                          ? "font-medium text-indigo-700 dark:text-indigo-300"
                          : "text-slate-400"
                      }`}
                      title={isHeld ? ibkrTitle : undefined}
                      data-testid={
                        isHeld ? `entries-ibkr-value-${item.symbol}` : undefined
                      }
                    >
                      {holding ? (
                        <div>
                          <div>
                            {formatMoneyInCurrency(holding.valueBase, holding.baseCurrency, {
                              decimals: 2,
                            })}
                          </div>
                          {holding.weightNavPct != null &&
                            Number.isFinite(holding.weightNavPct) && (
                              <div
                                data-testid={`entries-ibkr-weight-${item.symbol}`}
                                className="text-[11px] font-normal text-slate-500 dark:text-slate-400"
                              >
                                {holding.weightNavPct.toFixed(1)}%
                              </div>
                            )}
                        </div>
                      ) : isHeld ? (
                        "Held"
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-3 py-2">{watchlistButton(item)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {rows.length > shown.length && (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => setVisible((v) => v + PAGE_SIZE)}
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium"
          >
            Show more ({rows.length - shown.length} remaining)
          </button>
        </div>
      )}

      {data && data.missing_data_count > 0 && (
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          {data.missing_data_count} asset{data.missing_data_count === 1 ? "" : "s"} had
          no stored daily history and were skipped.
        </p>
      )}
    </main>
  );
}
