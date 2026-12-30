import {
  Ban,
  Briefcase,
  Check,
  Layers,
  MoreHorizontal,
  Plus,
  Zap,
} from "lucide-react";
import type { WatchlistStrategyEntry } from "../../hooks/useWatchlistStrategy";
import type {
  PortfolioActiveIntervalRow,
  PortfolioWatchlist,
  WatchlistIndexRule,
} from "../../types/portfolio";
import {
  formatMoneyInCurrency,
  formatPrice,
  formatSignedPercent,
} from "../../utils/format";
import { formatWatchlistRuleLabel } from "../../utils/watchlistRules";
import {
  formatCompactSignalLabel,
  signalDotClass,
  statusPillClasses,
  type WatchlistDisplayRow,
} from "./types";

interface SidebarAssetRowProps {
  row: WatchlistDisplayRow;
  isActive: boolean;
  isFocused: boolean;
  strategyEnabled: boolean;
  stratEntry?: WatchlistStrategyEntry;
  portfolioRow?: PortfolioActiveIntervalRow;
  constituentCount: number;
  /** Optional 1-based Market Cap rank badge when viewing a ranked index. */
  rankBadge?: number | null;
  /** True when explicitly stored in the active target watchlist.symbols. */
  isInTargetManual?: boolean;
  /** Active rule covering this symbol inside the active target watchlist. */
  targetRuleHit?: WatchlistIndexRule | null;
  /** True when excluded from the active index rule in target watchlist. */
  isExcludedFromRule?: boolean;
  /** True when feed is confirmed unavailable (error on candle scan). */
  isUnavailable?: boolean;
  /** Name of the active target watchlist for accessible aria-labels. */
  targetWatchlistName?: string;
  isPinned: boolean;
  memberLists: readonly PortfolioWatchlist[];
  useSmartPopover: boolean;
  hasPinAction: boolean;
  hasPortfolioAction: boolean;
  hasViewStocksAction: boolean;
  onSelectSymbol: (symbol: string) => void;
  onViewIndexStocks?: (symbol: string) => void;
  onTogglePin?: (symbol: string) => void;
  onQuickToggleTarget?: (symbol: string) => void;
  onExcludeFromRule?: (indexId: string, symbol: string) => void;
  onUnavailableTap?: (symbol: string) => void;
  onOpenStarPopover: (symbol: string, anchorEl: HTMLElement) => void;
  onOpenMembershipDialog?: (symbol: string) => void;
  registerRowEl?: (symbol: string, el: HTMLDivElement | null) => void;
  isSheet?: boolean;
  ibkrHeldTitle?: string | null;
}

export function SidebarAssetRow({
  row,
  isActive,
  isFocused,
  strategyEnabled,
  stratEntry,
  portfolioRow,
  constituentCount,
  rankBadge = null,
  isInTargetManual,
  targetRuleHit = null,
  isExcludedFromRule = false,
  isUnavailable = false,
  targetWatchlistName = "Watchlist",
  isPinned,
  memberLists,
  useSmartPopover,
  hasPinAction,
  hasPortfolioAction,
  hasViewStocksAction,
  onSelectSymbol,
  onViewIndexStocks,
  onTogglePin,
  onQuickToggleTarget,
  onExcludeFromRule,
  onUnavailableTap,
  onOpenStarPopover,
  onOpenMembershipDialog,
  registerRowEl,
  isSheet = false,
  ibkrHeldTitle = null,
}: SidebarAssetRowProps) {
  const quote = row.quote;
  const isPositive = (quote?.change_percent ?? 0) >= 0;
  const changeColor = isPositive
    ? "text-emerald-600 dark:text-emerald-400"
    : "text-rose-600 dark:text-rose-400";
  const inPortfolio = Boolean(portfolioRow);
  const inTargetManual = isInTargetManual ?? isPinned;
  const inTargetViaRule = Boolean(targetRuleHit) && !inTargetManual;
  const feedUnavailable = isUnavailable && !inTargetManual;
  const showNonUsdBadge = Boolean(row.currency && row.currency !== "USD");

  const rowAccentClasses = isActive
    ? isSheet
      ? "bg-blue-500/[0.08] dark:bg-blue-500/[0.10] border-l-2 border-blue-600"
      : "bg-blue-500/[0.08] dark:bg-blue-500/[0.10] border-b-2 lg:border-b-0 lg:border-l-2 border-blue-600"
    : inPortfolio
      ? isSheet
        ? "bg-amber-500/[0.04] dark:bg-amber-500/[0.06] border-l-2 border-amber-500/80 hover:bg-amber-500/[0.09]"
        : "bg-amber-500/[0.04] dark:bg-amber-500/[0.06] border-b-2 lg:border-b-0 lg:border-l-2 border-amber-500/80 hover:bg-amber-500/[0.09]"
      : isSheet
        ? "border-l-2 border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/40"
        : "border-b-2 lg:border-b-0 lg:border-l-2 border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/40";

  const showActions = hasPinAction || hasPortfolioAction;
  const showSubStrip =
    Boolean(portfolioRow) || (hasViewStocksAction && constituentCount > 0);
  const btnSizeClass = isSheet ? "min-w-[44px] min-h-[44px]" : "w-7 h-7";
  const iconSizeClass = isSheet ? "w-4 h-4" : "w-3.5 h-3.5";

  const quickTitle = feedUnavailable
    ? `${row.symbol} feed unavailable — cannot add manually`
    : inTargetViaRule && targetRuleHit
      ? `Included via ${formatWatchlistRuleLabel(targetRuleHit)} (click to exclude)`
      : inTargetManual
        ? `Remove ${row.symbol} from ${targetWatchlistName}`
        : `Add ${row.symbol} to ${targetWatchlistName}`;

  const handleQuickClick = () => {
    if (feedUnavailable) {
      onUnavailableTap?.(row.symbol);
      return;
    }
    if (inTargetViaRule && targetRuleHit && onExcludeFromRule) {
      onExcludeFromRule(targetRuleHit.indexId, row.symbol);
      return;
    }
    if (onQuickToggleTarget) {
      onQuickToggleTarget(row.symbol);
      return;
    }
    onTogglePin?.(row.symbol);
  };

  return (
    <div
      ref={(el) => registerRowEl?.(row.symbol, el)}
      data-row-symbol={row.symbol}
      className={`group relative flex flex-col transition-colors w-full min-w-0 ${rowAccentClasses} ${
        isFocused ? "ring-1 ring-inset ring-cyan-500/70" : ""
      } ${feedUnavailable ? "opacity-60" : ""}`}
    >
      {/* Non-overlapping 3-zone row: [Identity/Signal] | [Price/%] | [+ / ✓ / ⚡ / ⊘] [⋯] */}
      <div className="w-full min-h-[54px] px-2.5 py-1.5 flex items-center gap-1.5">
        <button
          type="button"
          data-testid={`watchlist-item-${row.symbol}`}
          aria-current={isActive ? "true" : undefined}
          onClick={() => onSelectSymbol(row.symbol)}
          className="flex-1 min-w-0 flex items-center justify-between gap-2 text-left focus:outline-none"
        >
          {/* Zone 1: Identity & Signal */}
          <div className="min-w-0 flex-1 flex flex-col gap-0.5">
            <div className="flex items-baseline gap-1 min-w-0">
              {rankBadge !== null && (
                <span className="text-[10px] font-mono tabular-nums text-slate-400 dark:text-slate-500 shrink-0">
                  #{rankBadge}
                </span>
              )}
              <span className="text-[13px] font-semibold tracking-tight text-slate-900 dark:text-slate-100 truncate">
                {row.symbol}
              </span>
              {showNonUsdBadge && (
                <span
                  data-testid={`watchlist-currency-${row.symbol}`}
                  className="px-1 rounded bg-slate-100 dark:bg-slate-800 text-[9px] font-mono text-slate-500 dark:text-slate-400 shrink-0"
                >
                  {row.currency}
                </span>
              )}
              {ibkrHeldTitle && (
                <span
                  data-testid={`watchlist-ibkr-${row.symbol}`}
                  title={ibkrHeldTitle}
                  className="px-1 rounded border border-indigo-500/40 bg-indigo-500/10 text-[9px] font-mono font-semibold text-indigo-700 dark:text-indigo-300 shrink-0"
                >
                  IBKR
                </span>
              )}
              {isExcludedFromRule && (
                <span className="text-[9px] italic text-slate-400 shrink-0">excl</span>
              )}
            </div>

            <div className="flex items-center gap-1.5 min-w-0">
              {feedUnavailable ? (
                <span className="inline-flex items-center px-1 rounded border border-amber-500/50 text-[9.5px] font-mono font-semibold text-amber-600 dark:text-amber-400 shrink-0">
                  UNAVAILABLE
                </span>
              ) : (
                strategyEnabled && (
                  <span
                    data-testid={`watchlist-strategy-${row.symbol}`}
                    className="shrink-0 inline-flex items-center"
                  >
                    {stratEntry?.loading ? (
                      <span
                        data-testid={`watchlist-strategy-loading-${row.symbol}`}
                        className="inline-block h-3.5 w-12 rounded bg-slate-200 dark:bg-slate-800 animate-pulse"
                      />
                    ) : stratEntry?.error ? (
                      <span
                        title="1D strategy scan unavailable for this symbol"
                        className="inline-flex items-center px-1 rounded border border-slate-300 dark:border-slate-700 text-[9.5px] font-mono text-slate-400 dark:text-slate-500"
                      >
                        1D N/A
                      </span>
                    ) : stratEntry?.status ? (
                      <span
                        title={stratEntry.status.label}
                        className={`inline-flex items-center gap-1 px-1.5 rounded border text-[9.5px] font-mono font-semibold leading-tight ${statusPillClasses(
                          stratEntry.status.code
                        )}`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${signalDotClass(
                            stratEntry.status.code
                          )}`}
                          aria-hidden="true"
                        />
                        {formatCompactSignalLabel(stratEntry.status)}
                      </span>
                    ) : null}
                  </span>
                )
              )}
              <span
                title={row.name}
                className="text-[11px] text-slate-500 dark:text-slate-400 truncate"
              >
                {row.name}
              </span>
            </div>
          </div>

          {/* Zone 2: Right-aligned tabular-nums Price / % Delta (never covered!) */}
          <div className="shrink-0 text-right font-mono tabular-nums pl-1">
            <div className="text-[12.5px] font-medium text-slate-900 dark:text-slate-100 leading-tight">
              {quote ? formatPrice(quote.price, row.decimals) : "—"}
            </div>
            <div
              className={`text-[11px] font-medium leading-tight ${
                quote ? changeColor : "text-slate-400"
              }`}
            >
              {quote ? formatSignedPercent(quote.change_percent) : "—"}
            </div>
          </div>
        </button>

        {/* Zone 3: Dedicated persistent 2-button action slot */}
        {showActions && (
          <div
            data-testid={`row-actions-${row.symbol}`}
            className="shrink-0 flex items-center gap-1"
          >
            {hasPinAction && (
              <button
                type="button"
                data-testid={`pin-toggle-${row.symbol}`}
                aria-label={quickTitle}
                aria-disabled={feedUnavailable ? "true" : undefined}
                aria-pressed={feedUnavailable ? undefined : inTargetManual || inTargetViaRule}
                title={quickTitle}
                onClick={handleQuickClick}
                className={`relative ${btnSizeClass} rounded-md border flex items-center justify-center transition-colors touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 ${
                  feedUnavailable
                    ? "border-slate-300 dark:border-slate-700 text-amber-600/80 dark:text-amber-400/80 cursor-not-allowed"
                    : inTargetViaRule
                      ? "border-cyan-500/70 bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 hover:bg-cyan-500/25"
                      : inTargetManual
                        ? "border-cyan-500 bg-cyan-500 text-slate-950 hover:bg-cyan-400"
                        : "border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-cyan-500/70 hover:text-cyan-600 dark:hover:text-cyan-300"
                }`}
              >
                {feedUnavailable ? (
                  <Ban className={iconSizeClass} />
                ) : inTargetViaRule ? (
                  <Zap className={iconSizeClass} />
                ) : inTargetManual ? (
                  <Check className={iconSizeClass} strokeWidth={2.75} />
                ) : (
                  <Plus className={iconSizeClass} />
                )}
              </button>
            )}

            <button
              type="button"
              data-testid={`row-menu-${row.symbol}`}
              aria-label={`More actions for ${row.symbol}: watchlists & portfolio`}
              aria-haspopup="dialog"
              title="Watchlists & Portfolio position…"
              onClick={(e) => {
                if (useSmartPopover || hasPortfolioAction) {
                  onOpenStarPopover(row.symbol, e.currentTarget);
                } else {
                  onOpenMembershipDialog?.(row.symbol);
                }
              }}
              className={`relative ${btnSizeClass} rounded-md border flex items-center justify-center transition-colors touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 ${
                inPortfolio
                  ? "border-amber-500/60 bg-amber-500/15 text-amber-700 dark:text-amber-300"
                  : "border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:border-slate-400"
              }`}
            >
              <MoreHorizontal className={iconSizeClass} />
              {memberLists.length > 1 && (
                <span
                  data-testid={`pin-count-${row.symbol}`}
                  className="absolute -top-1.5 -right-1.5 min-w-[14px] h-[14px] px-0.5 rounded-full bg-white dark:bg-[#131b2b] border border-cyan-500/60 text-[9px] font-mono font-bold text-cyan-700 dark:text-cyan-300 flex items-center justify-center leading-none"
                >
                  {memberLists.length}
                </span>
              )}
            </button>
          </div>
        )}
      </div>

      {/* Non-nested sibling metadata strip for active portfolio badge & index constituents */}
      {showSubStrip && (
        <div className="px-2.5 pb-1.5 -mt-0.5 flex items-center gap-1.5 flex-wrap">
          {hasViewStocksAction && constituentCount > 0 && onViewIndexStocks && (
            <button
              type="button"
              data-testid={`view-stocks-${row.symbol}`}
              aria-label={`View ${constituentCount} stocks in ${row.symbol}`}
              title={`Drill down into ${constituentCount} constituent stocks`}
              onClick={() => onViewIndexStocks(row.symbol)}
              className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800/90 hover:bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 border border-slate-200 dark:border-slate-700/80 inline-flex items-center gap-1 text-[10px] font-mono transition-colors"
            >
              <Layers className="w-2.5 h-2.5" />
              <span>{constituentCount} ↗</span>
            </button>
          )}

          {portfolioRow && (
            <button
              type="button"
              data-testid={`watchlist-portfolio-${row.symbol}`}
              title={`Manage ${row.symbol} position rule`}
              onClick={() => onOpenMembershipDialog?.(row.symbol)}
              className="px-1.5 py-0.5 rounded bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-[10px] font-mono tabular-nums text-amber-800 dark:text-amber-200 inline-flex items-center gap-1.5 transition-colors"
            >
              <Briefcase className="w-2.5 h-2.5 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>
                Inv{" "}
                {formatMoneyInCurrency(
                  portfolioRow.openCostBasisDollars,
                  row.currency,
                  { decimals: 0 }
                )}
              </span>
              <span
                className={
                  portfolioRow.totalNetPnlDollars >= 0
                    ? "text-emerald-700 dark:text-emerald-300 font-semibold"
                    : "text-rose-700 dark:text-rose-300 font-semibold"
                }
              >
                {formatMoneyInCurrency(
                  portfolioRow.totalNetPnlDollars,
                  row.currency,
                  { signed: true }
                )}
              </span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
