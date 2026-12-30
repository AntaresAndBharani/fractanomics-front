import { useEffect, useRef, useState } from "react";
import {
  BarChart3,
  ChevronDown,
  Plus,
  Settings2,
  Star,
} from "lucide-react";
import { isReadOnlyWatchlistId } from "../../types/ibkr";
import type { PortfolioWatchlist } from "../../types/portfolio";
import {
  PRIMARY_MARKET_TABS,
  SECONDARY_MARKET_TABS,
  tabToScope,
  type SidebarScope,
  type WatchlistTab,
} from "./types";

interface SidebarScopeHeaderProps {
  activeTab: WatchlistTab;
  onTabChange: (tab: WatchlistTab) => void;
  tabCounts: Readonly<Record<WatchlistTab, number>>;
  showPortfolioControls: boolean;
  hasMultiWatchlists: boolean;
  watchlists?: readonly PortfolioWatchlist[];
  activeWatchlist: PortfolioWatchlist | null;
  onSelectWatchlist?: (id: string) => void;
  onOpenWatchlistManager?: (initialMode?: "manage" | "create") => void;
  watchlistStatsActive: boolean;
  onOpenWatchlistStats?: () => void;
  lastMarketTab: WatchlistTab;
  escapeDisabled: boolean;
  isDrilledDown: boolean;
  isSheet?: boolean;
  hideMarketChips?: boolean;
  resolvedCountById?: ReadonlyMap<string, number>;
}

export function SidebarScopeHeader({
  activeTab,
  onTabChange,
  tabCounts,
  showPortfolioControls,
  hasMultiWatchlists,
  watchlists,
  activeWatchlist,
  onSelectWatchlist,
  onOpenWatchlistManager,
  watchlistStatsActive,
  onOpenWatchlistStats,
  lastMarketTab,
  escapeDisabled,
  isDrilledDown,
  isSheet = false,
  hideMarketChips = false,
  resolvedCountById,
}: SidebarScopeHeaderProps) {
  const [watchlistMenuOpen, setWatchlistMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const wlContainerRef = useRef<HTMLDivElement | null>(null);
  const moreContainerRef = useRef<HTMLDivElement | null>(null);

  const scope: SidebarScope = tabToScope(activeTab);

  useEffect(() => {
    if (!watchlistMenuOpen && !moreMenuOpen) return undefined;

    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (watchlistMenuOpen && !wlContainerRef.current?.contains(target)) {
        setWatchlistMenuOpen(false);
      }
      if (moreMenuOpen && !moreContainerRef.current?.contains(target)) {
        setMoreMenuOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !escapeDisabled) {
        if (watchlistMenuOpen) {
          e.preventDefault();
          e.stopPropagation();
          setWatchlistMenuOpen(false);
        } else if (moreMenuOpen) {
          e.preventDefault();
          e.stopPropagation();
          setMoreMenuOpen(false);
        }
      }
    };

    window.addEventListener("mousedown", handleMouseDown);
    window.addEventListener("keydown", handleKeyDown, { capture: true });
    return () => {
      window.removeEventListener("mousedown", handleMouseDown);
      window.removeEventListener("keydown", handleKeyDown, { capture: true });
    };
  }, [watchlistMenuOpen, moreMenuOpen, escapeDisabled]);

  const activeSecondary = SECONDARY_MARKET_TABS.find((t) => t.id === activeTab);
  const pinnedLabel = activeWatchlist ? activeWatchlist.name : "Pinned";
  const pinnedCount = tabCounts.pinned ?? 0;
  const tabPad = isSheet ? "min-h-[40px] py-2 px-1.5" : "py-1 px-1.5";
  const subBarH = isSheet ? "h-11" : "h-8";

  return (
    <div className="space-y-1.5">
      {/* 3-Way Scope Segmented Control */}
      <div
        role="tablist"
        aria-label="Watchlist categories"
        className={`grid gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-[#0b0f17] border border-slate-200 dark:border-slate-800 text-[11px] ${
          showPortfolioControls ? "grid-cols-3" : "grid-cols-2"
        }`}
      >
        <button
          type="button"
          role="tab"
          data-testid="watchlist-tab-pinned"
          aria-selected={scope === "watchlists" && !isDrilledDown}
          onClick={() => onTabChange("pinned")}
          title={`${pinnedLabel} (${pinnedCount})`}
          className={`${tabPad} rounded-md font-medium transition-colors truncate ${
            scope === "watchlists" && !isDrilledDown
              ? "bg-white dark:bg-[#131b2b] text-cyan-700 dark:text-cyan-300 shadow-sm"
              : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
          }`}
        >
          {hasMultiWatchlists ? "Watchlists" : `${pinnedLabel} (${pinnedCount})`}
        </button>

        {showPortfolioControls && (
          <button
            type="button"
            role="tab"
            data-testid="watchlist-tab-portfolio"
            aria-selected={scope === "positions" && !isDrilledDown}
            onClick={() => onTabChange("portfolio")}
            className={`${tabPad} rounded-md font-medium transition-colors truncate ${
              scope === "positions" && !isDrilledDown
                ? "bg-white dark:bg-[#131b2b] text-amber-700 dark:text-amber-300 shadow-sm"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
            }`}
          >
            Positions ({tabCounts.portfolio ?? 0})
          </button>
        )}

        <button
          type="button"
          role="tab"
          data-testid="sidebar-scope-markets"
          aria-selected={scope === "markets" && !isDrilledDown}
          onClick={() => onTabChange(lastMarketTab)}
          className={`${tabPad} rounded-md font-medium transition-colors truncate ${
            scope === "markets" && !isDrilledDown
              ? "bg-white dark:bg-[#131b2b] text-cyan-700 dark:text-cyan-300 shadow-sm"
              : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
          }`}
        >
          Markets
        </button>
      </div>

      {/* Sub-bar: Watchlists Switcher Popover + Visible Stats Toggle */}
      {!isDrilledDown &&
        scope === "watchlists" &&
        hasMultiWatchlists &&
        activeWatchlist && (
          <div
            ref={wlContainerRef}
            data-testid="watchlist-switcher-bar"
            className="relative flex items-center gap-1.5"
          >
            <button
              type="button"
              data-testid="watchlist-selector"
              aria-label="Select watchlist"
              aria-haspopup="menu"
              aria-expanded={watchlistMenuOpen}
              onClick={() => setWatchlistMenuOpen((prev) => !prev)}
              className={`flex-1 min-w-0 ${subBarH} px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] hover:border-cyan-500/60 flex items-center justify-between gap-1.5 text-xs transition-colors`}
            >
              <span className="flex items-center gap-1.5 min-w-0">
                <Star
                  className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400 shrink-0"
                  fill="currentColor"
                />
                <span className="font-medium text-slate-900 dark:text-slate-100 truncate">
                  {activeWatchlist.name}
                </span>
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                  ({resolvedCountById?.get(activeWatchlist.id) ?? activeWatchlist.symbols.length})
                </span>
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform ${
                  watchlistMenuOpen ? "rotate-180" : ""
                }`}
              />
            </button>

            {onOpenWatchlistStats && (
              <button
                type="button"
                data-testid="watchlist-stats-btn"
                aria-pressed={watchlistStatsActive}
                onClick={onOpenWatchlistStats}
                title="Watchlist strategy stats"
                aria-label="Watchlist strategy stats"
                className={`${subBarH} px-2.5 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1 shrink-0 transition-colors ${
                  watchlistStatsActive
                    ? "border-cyan-500 bg-cyan-600 text-white dark:bg-cyan-500 dark:text-slate-950 font-semibold"
                    : "border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] text-cyan-700 dark:text-cyan-400 hover:border-cyan-500"
                }`}
              >
                <BarChart3 className="w-3.5 h-3.5" />
                <span>Stats</span>
              </button>
            )}

            {watchlistMenuOpen && (
              <div
                role="menu"
                aria-label="My watchlists"
                data-testid="watchlist-switcher-popover"
                className={`absolute left-0 ${isSheet ? "top-12" : "top-9"} w-full z-30 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] shadow-2xl p-1.5 text-xs`}
              >
                <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  My Watchlists
                </div>
                <div className="max-h-52 overflow-y-auto thin-scrollbar space-y-0.5">
                  {(watchlists ?? []).map((wl) => {
                    const selected = wl.id === activeWatchlist.id;
                    const count = resolvedCountById?.get(wl.id) ?? wl.symbols.length;
                    return (
                      <button
                        key={wl.id}
                        type="button"
                        role="menuitem"
                        data-testid={`watchlist-option-${wl.id}`}
                        onClick={() => {
                          onSelectWatchlist?.(wl.id);
                          setWatchlistMenuOpen(false);
                        }}
                        className={`w-full text-left px-2 py-1.5 rounded-md flex items-center justify-between gap-2 transition-colors ${
                          selected
                            ? "bg-cyan-50 dark:bg-cyan-950/50 text-cyan-700 dark:text-cyan-300 font-medium"
                            : "text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                        }`}
                      >
                        <span className="flex items-center gap-1.5 min-w-0">
                          <span className="truncate">{wl.name}</span>
                          {isReadOnlyWatchlistId(wl.id) && (
                            <span className="px-1 rounded border border-indigo-500/40 bg-indigo-500/10 text-[9px] font-mono font-semibold text-indigo-700 dark:text-indigo-300 shrink-0">
                              Auto
                            </span>
                          )}
                        </span>
                        <span className="font-mono text-[11px] opacity-75 shrink-0">
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {onOpenWatchlistManager && (
                  <>
                    <div className="my-1.5 border-t border-slate-200 dark:border-slate-800" />
                    <button
                      type="button"
                      role="menuitem"
                      data-testid="watchlist-new-btn"
                      onClick={() => {
                        setWatchlistMenuOpen(false);
                        onOpenWatchlistManager("create");
                      }}
                      className="w-full text-left px-2 py-1.5 rounded-md text-cyan-700 dark:text-cyan-400 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium inline-flex items-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>New watchlist</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      data-testid="watchlist-manage-btn"
                      title="Manage watchlists"
                      aria-label="Manage watchlists"
                      onClick={() => {
                        setWatchlistMenuOpen(false);
                        onOpenWatchlistManager("manage");
                      }}
                      className="w-full text-left px-2 py-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
                    >
                      <Settings2 className="w-3.5 h-3.5" />
                      <span>Manage watchlists</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        )}

      {/* Sub-bar: Markets 4 Primary Chips + More Popover (zero horizontal scroll) */}
      {!isDrilledDown && !hideMarketChips && scope === "markets" && (
        <div ref={moreContainerRef} className="relative">
          <div className="flex items-center gap-1">
            {PRIMARY_MARKET_TABS.map((tab) => {
              const selected = activeTab === tab.id;
              const count = tabCounts[tab.id] ?? 0;
              return (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={`watchlist-tab-${tab.id}`}
                  aria-pressed={selected}
                  title={`${tab.label} (${count})`}
                  onClick={() => {
                    setMoreMenuOpen(false);
                    onTabChange(tab.id);
                  }}
                  className={`flex-auto min-w-0 px-1.5 py-1 rounded-md text-[10.5px] font-medium border transition-colors whitespace-nowrap truncate ${
                    selected
                      ? "border-cyan-500/70 bg-cyan-50 dark:bg-cyan-950/50 text-cyan-800 dark:text-cyan-200"
                      : "border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-[#0b0f17] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}

            <button
              type="button"
              data-testid="markets-more-btn"
              aria-haspopup="menu"
              aria-expanded={moreMenuOpen}
              onClick={() => setMoreMenuOpen((prev) => !prev)}
              className={`shrink-0 px-1.5 py-1 rounded-md text-[10.5px] font-medium border inline-flex items-center gap-0.5 transition-colors whitespace-nowrap ${
                activeSecondary
                  ? "border-cyan-500/70 bg-cyan-50 dark:bg-cyan-950/50 text-cyan-800 dark:text-cyan-200"
                  : "border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-[#0b0f17] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
              }`}
            >
              <span>{activeSecondary ? activeSecondary.shortLabel : "More"}</span>
              <ChevronDown className="w-3 h-3" />
            </button>
          </div>

          {moreMenuOpen && (
            <div
              role="menu"
              aria-label="More market categories"
              data-testid="markets-more-popover"
              className="absolute right-0 top-8 w-44 z-30 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] shadow-2xl p-1 text-xs"
            >
              {SECONDARY_MARKET_TABS.map((tab) => {
                const selected = activeTab === tab.id;
                const count = tabCounts[tab.id] ?? 0;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="menuitem"
                    data-testid={`watchlist-tab-${tab.id}`}
                    onClick={() => {
                      setMoreMenuOpen(false);
                      onTabChange(tab.id);
                    }}
                    className={`w-full text-left px-2.5 py-1.5 rounded-md flex items-center justify-between transition-colors ${
                      selected
                        ? "bg-cyan-50 dark:bg-cyan-950/50 text-cyan-700 dark:text-cyan-300 font-medium"
                        : "text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span className="font-mono text-[11px] opacity-75">
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
