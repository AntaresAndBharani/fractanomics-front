import { AlertCircle, Briefcase, Loader2, Plus, RefreshCw, Sparkles, Star } from "lucide-react";
import type { SearchResultItem } from "../../types/market";
import type { WatchlistDisplayRow } from "./types";
import type { ReactNode } from "react";

interface SidebarSearchResultsProps {
  query: string;
  scopeLabel: string;
  inScopeRows: readonly WatchlistDisplayRow[];
  everywhereRows: readonly WatchlistDisplayRow[];
  everywhereTotalCount: number;
  everywhereTruncated: boolean;
  liveExtraResults: readonly SearchResultItem[];
  liveLoading: boolean;
  liveError: string | null;
  hasLiveSearch: boolean;
  onRetryLiveSearch: () => void;
  onSelectSearchResult?: (item: SearchResultItem) => void;
  onStarSearchResult?: (item: SearchResultItem) => void;
  onAddSearchResultToPortfolio?: (item: SearchResultItem) => void;
  renderRow: (row: WatchlistDisplayRow) => ReactNode;
  isSheet?: boolean;
}

export function SidebarSearchResults({
  query,
  scopeLabel,
  inScopeRows,
  everywhereRows,
  everywhereTotalCount,
  everywhereTruncated,
  liveExtraResults,
  liveLoading,
  liveError,
  hasLiveSearch,
  onRetryLiveSearch,
  onSelectSearchResult,
  onStarSearchResult,
  onAddSearchResultToPortfolio,
  renderRow,
  isSheet = false,
}: SidebarSearchResultsProps) {
  const showLiveSection = query.trim().length >= 2 && hasLiveSearch;
  const everywhereCount = everywhereTotalCount + liveExtraResults.length;
  const actionBtnSize = isSheet ? "min-w-[44px] min-h-[44px]" : "w-7 h-7";

  return (
    <div className="flex flex-col divide-y divide-slate-200 dark:divide-slate-800">
      {/* Section 1: In Current Scope */}
      <div>
        <div
          data-testid="search-section-in-scope"
          className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider bg-slate-50/90 dark:bg-[#0b0f17]/80 text-slate-500 dark:text-slate-400 border-b border-slate-200/80 dark:border-slate-800/80"
        >
          In {scopeLabel} ({inScopeRows.length})
        </div>
        {inScopeRows.length > 0 ? (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {inScopeRows.map((row) => renderRow(row))}
          </div>
        ) : (
          <p className="px-3 py-2.5 text-[11px] text-slate-500 dark:text-slate-400">
            No matches in {scopeLabel}.
          </p>
        )}
      </div>

      {/* Section 2: Everywhere (Other Catalog + Yahoo/Binance Live) */}
      <div>
        <div
          data-testid="search-section-everywhere"
          className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider bg-slate-50/90 dark:bg-[#0b0f17]/80 text-slate-500 dark:text-slate-400 border-b border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between gap-2"
        >
          <span className="inline-flex items-center gap-1">
            <Sparkles className="w-3 h-3 text-cyan-500" />
            Everywhere ({everywhereCount})
          </span>
          {liveLoading ? (
            <Loader2 className="w-3 h-3 animate-spin text-cyan-500" />
          ) : (
            <span className="font-normal normal-case text-[10px] opacity-80">
              Catalog + Live
            </span>
          )}
        </div>

        {everywhereRows.length > 0 && (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {everywhereRows.map((row) => renderRow(row))}
          </div>
        )}

        {everywhereTruncated && (
          <div className="px-3 py-1.5 text-[10px] text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-[#0b0f17]/50">
            Showing first {everywhereRows.length} of {everywhereTotalCount} catalog
            matches — type more to narrow.
          </div>
        )}

        {showLiveSection && liveError && (
          <div
            data-testid="live-search-error"
            className="px-3 py-2.5 bg-rose-50/60 dark:bg-rose-950/20 flex items-center justify-between gap-2 text-[11px]"
          >
            <span className="inline-flex items-center gap-1.5 text-rose-700 dark:text-rose-300 min-w-0">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{liveError}</span>
            </span>
            <button
              type="button"
              data-testid="live-search-retry-btn"
              onClick={onRetryLiveSearch}
              className="shrink-0 min-h-[36px] px-2.5 py-1 rounded border border-rose-500/50 text-rose-700 dark:text-rose-300 hover:bg-rose-500/15 inline-flex items-center gap-1 font-medium"
            >
              <RefreshCw className="w-3 h-3" />
              Retry
            </button>
          </div>
        )}

        {showLiveSection && liveExtraResults.length > 0 && (
          <div className="p-2 space-y-1.5 bg-slate-50/50 dark:bg-[#0b0f17]/40">
            {liveExtraResults.map((item) => (
              <div
                key={item.symbol}
                className="group relative rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] hover:border-cyan-500/70 flex items-stretch transition-colors"
              >
                <button
                  type="button"
                  data-testid={`live-search-item-${item.symbol}`}
                  onClick={() => onSelectSearchResult?.(item)}
                  className="flex-1 min-w-0 px-2.5 py-2 text-left"
                >
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono font-semibold text-xs text-slate-900 dark:text-slate-100 truncate">
                      {item.symbol}
                    </span>
                    <span className="px-1 rounded bg-slate-100 dark:bg-slate-800 text-[9px] font-mono text-slate-500 dark:text-slate-400 shrink-0">
                      {item.currency}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {item.name}
                  </div>
                </button>

                <div className="pr-2 flex items-center gap-1 shrink-0">
                  {onStarSearchResult && (
                    <button
                      type="button"
                      data-testid={`live-search-star-${item.symbol}`}
                      title={`Add ${item.symbol} to watchlist`}
                      aria-label={`Add ${item.symbol} to watchlist`}
                      onClick={() => onStarSearchResult(item)}
                      className={`${actionBtnSize} rounded-md border border-cyan-500/40 bg-cyan-500/10 hover:bg-cyan-500/25 text-cyan-700 dark:text-cyan-300 flex items-center justify-center transition-colors`}
                    >
                      <Star className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {onAddSearchResultToPortfolio && (
                    <button
                      type="button"
                      data-testid={`live-search-portfolio-${item.symbol}`}
                      title={`Add ${item.symbol} to Portfolio`}
                      aria-label={`Add ${item.symbol} to Portfolio`}
                      onClick={() => onAddSearchResultToPortfolio(item)}
                      className={`relative ${actionBtnSize} rounded-md border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 flex items-center justify-center transition-colors`}
                    >
                      <Briefcase className="w-3.5 h-3.5" />
                      <Plus
                        className="w-2.5 h-2.5 absolute -bottom-0.5 -right-0.5 rounded-full bg-white dark:bg-[#131b2b] text-amber-600 dark:text-amber-400"
                        strokeWidth={3}
                        aria-hidden="true"
                      />
                    </button>
                  )}
                  {!onStarSearchResult && !onAddSearchResultToPortfolio && (
                    <span className="px-1.5 py-0.5 rounded bg-cyan-600 text-white text-[10px] font-medium">
                      + Pin &amp; Open
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {everywhereRows.length === 0 &&
          !liveLoading &&
          !liveError &&
          liveExtraResults.length === 0 && (
            <p className="px-3 py-3 text-center text-[11px] text-slate-500 dark:text-slate-400">
              {showLiveSection
                ? `No results in catalog, Yahoo, or Binance for “${query}”.`
                : `No catalog matches for “${query}”. Type 2+ characters for live search.`}
            </p>
          )}
      </div>
    </div>
  );
}
