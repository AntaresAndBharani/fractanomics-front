import { useEffect, useMemo, useState } from "react";
import { Briefcase, Check, Loader2, Plus, Search, Sparkles, Star, X } from "lucide-react";
import { searchMarkets } from "../api/client";
import type { WatchlistStrategyEntry } from "../hooks/useWatchlistStrategy";
import type { AssetStrategyStatusCode } from "../strategies/types";
import type {
  CatalogInstrument,
  InstrumentSummary,
  SearchResultItem,
} from "../types/market";
import type {
  PortfolioActiveIntervalRow,
  PortfolioAnalyticsResult,
} from "../types/portfolio";
import {
  formatMoneyInCurrency,
  formatPrice,
  formatSignedChange,
  formatSignedPercent,
} from "../utils/format";

export type WatchlistTab =
  | "pinned"
  | "portfolio"
  | "indices"
  | "commodities"
  | "etfs"
  | "crypto"
  | "crypto_etfs";

interface WatchlistRailProps {
  instruments: InstrumentSummary[];
  catalog?: readonly CatalogInstrument[];
  quotesBySymbol?: Readonly<Record<string, InstrumentSummary>>;
  pinnedSymbols?: readonly string[];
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
  portfolioAnalytics?: PortfolioAnalyticsResult;
  portfolioViewActive?: boolean;
  onTogglePortfolioView?: () => void;
  onOpenMembershipDialog?: (symbol: string) => void;
}

interface WatchlistDisplayRow {
  symbol: string;
  name: string;
  upstreamSymbol: string;
  category: string;
  currency: string;
  decimals: number;
  group: CatalogInstrument["group"];
  quote: InstrumentSummary | null;
}

const TAB_DEFS: ReadonlyArray<{ id: WatchlistTab; label: string }> = [
  { id: "pinned", label: "Pinned" },
  { id: "portfolio", label: "Portfolio" },
  { id: "indices", label: "Indices" },
  { id: "commodities", label: "Commodities" },
  { id: "etfs", label: "ETFs" },
  { id: "crypto", label: "Crypto" },
  { id: "crypto_etfs", label: "Crypto ETFs" },
];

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
  portfolioAnalytics,
  portfolioViewActive = false,
  onTogglePortfolioView,
  onOpenMembershipDialog,
}: WatchlistRailProps) {
  const [internalTab, setInternalTab] = useState<WatchlistTab>("pinned");
  const [filterText, setFilterText] = useState("");
  const [liveResults, setLiveResults] = useState<SearchResultItem[]>([]);
  const [liveLoading, setLiveLoading] = useState(false);

  const activeTab = controlledTab ?? internalTab;
  const setActiveTab = (tab: WatchlistTab) => {
    if (onTabChange) {
      onTabChange(tab);
    } else {
      setInternalTab(tab);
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
    () => (pinnedSymbols ? new Set(pinnedSymbols) : null),
    [pinnedSymbols]
  );

  const tabCounts = useMemo(() => {
    const counts: Record<WatchlistTab, number> = {
      pinned: pinnedSet ? pinnedSet.size : allCatalogRows.length,
      portfolio: activePortfolioBySymbol.size,
      indices: 0,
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
    allCatalogRows.length > 6 || Boolean(pinnedSymbols);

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

  const visibleRows = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    let base: WatchlistDisplayRow[];
    if (q) {
      // Searching filters across the full loaded catalog so users immediately locate any of the 108 assets
      base = allCatalogRows;
    } else if (activeTab === "portfolio") {
      base = allCatalogRows.filter((r) => activePortfolioBySymbol.has(r.symbol));
    } else if (activeTab === "pinned") {
      if (pinnedSet) {
        const ordered: WatchlistDisplayRow[] = [];
        for (const sym of pinnedSymbols ?? []) {
          const r = rowBySymbol.get(sym);
          if (r) ordered.push(r);
        }
        base = ordered;
      } else {
        base = allCatalogRows;
      }
    } else {
      base = allCatalogRows.filter((r) => r.group === activeTab);
    }

    if (!q) return base;
    return base.filter(
      (r) =>
        r.symbol.toLowerCase().includes(q) ||
        r.name.toLowerCase().includes(q) ||
        r.upstreamSymbol.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q)
    );
  }, [
    activePortfolioBySymbol,
    activeTab,
    allCatalogRows,
    filterText,
    pinnedSet,
    pinnedSymbols,
    rowBySymbol,
  ]);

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
                    {tab.label} ({count})
                  </button>
                );
              })}
            </div>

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
        <div className="p-4 text-xs text-center text-slate-500 dark:text-slate-400 space-y-2">
          <p>No pinned assets yet. Star markets from any category tab or restore Core 5.</p>
          {onRestoreCore5 && (
            <button
              type="button"
              onClick={onRestoreCore5}
              className="px-2.5 py-1 rounded border border-cyan-500/50 text-cyan-700 dark:text-cyan-300 font-medium hover:bg-cyan-500/10"
            >
              Restore Core 5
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

                {(onTogglePin || onOpenMembershipDialog) && (
                  <div className="pr-2 flex items-center gap-1 shrink-0">
                    {onTogglePin && (
                      <button
                        type="button"
                        data-testid={`pin-toggle-${row.symbol}`}
                        aria-label={isPinned ? `Unpin ${row.symbol}` : `Pin ${row.symbol}`}
                        aria-pressed={isPinned}
                        title={isPinned ? `Unpin ${row.symbol}` : `Pin ${row.symbol}`}
                        onClick={() => onTogglePin(row.symbol)}
                        className={`w-7 h-7 rounded-md border flex items-center justify-center transition-colors ${
                          isPinned
                            ? "border-cyan-500/60 bg-cyan-500/10 text-cyan-600 dark:text-cyan-300 hover:bg-cyan-500/20"
                            : "border-slate-200 dark:border-slate-700 text-slate-400 dark:text-slate-500 hover:text-cyan-600 dark:hover:text-cyan-300 hover:border-cyan-500/50"
                        }`}
                      >
                        <Star
                          className="w-3.5 h-3.5"
                          fill={isPinned ? "currentColor" : "none"}
                        />
                      </button>
                    )}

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
                  No additional indices, ETFs, futures, or crypto matches.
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
    </aside>
  );
}

