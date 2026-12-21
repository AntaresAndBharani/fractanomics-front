import { Briefcase, Layers, Plus, Star } from "lucide-react";
import type { WatchlistStrategyEntry } from "../../hooks/useWatchlistStrategy";
import type {
  PortfolioActiveIntervalRow,
  PortfolioWatchlist,
} from "../../types/portfolio";
import {
  formatMoneyInCurrency,
  formatPrice,
  formatSignedPercent,
} from "../../utils/format";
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
  isPinned: boolean;
  memberLists: readonly PortfolioWatchlist[];
  useSmartPopover: boolean;
  hasPinAction: boolean;
  hasPortfolioAction: boolean;
  hasViewStocksAction: boolean;
  onSelectSymbol: (symbol: string) => void;
  onViewIndexStocks?: (symbol: string) => void;
  onTogglePin?: (symbol: string) => void;
  onOpenStarPopover: (symbol: string, anchorEl: HTMLElement) => void;
  onOpenMembershipDialog?: (symbol: string) => void;
  registerRowEl?: (symbol: string, el: HTMLDivElement | null) => void;
  isSheet?: boolean;
}

export function SidebarAssetRow({
  row,
  isActive,
  isFocused,
  strategyEnabled,
  stratEntry,
  portfolioRow,
  constituentCount,
  isPinned,
  memberLists,
  useSmartPopover,
  hasPinAction,
  hasPortfolioAction,
  hasViewStocksAction,
  onSelectSymbol,
  onViewIndexStocks,
  onTogglePin,
  onOpenStarPopover,
  onOpenMembershipDialog,
  registerRowEl,
  isSheet = false,
}: SidebarAssetRowProps) {
  const quote = row.quote;
  const isPositive = (quote?.change_percent ?? 0) >= 0;
  const changeColor = isPositive
    ? "text-emerald-600 dark:text-emerald-400"
    : "text-rose-600 dark:text-rose-400";
  const inPortfolio = Boolean(portfolioRow);
  const starFilled = useSmartPopover ? memberLists.length > 0 : isPinned;
  const showNonUsdBadge = Boolean(row.currency && row.currency !== "USD");

  const starTitle = useSmartPopover
    ? memberLists.length > 0
      ? `In: ${memberLists.map((w) => w.name).join(", ")}`
      : `Add ${row.symbol} to watchlists`
    : isPinned
      ? `Unpin ${row.symbol}`
      : `Pin ${row.symbol}`;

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

  const showOverlayActions = hasPinAction || hasPortfolioAction;
  const showSubStrip =
    Boolean(portfolioRow) || (hasViewStocksAction && constituentCount > 0);

  return (
    <div
      ref={(el) => registerRowEl?.(row.symbol, el)}
      data-row-symbol={row.symbol}
      className={`group relative flex flex-col transition-colors ${
        isSheet
          ? "w-full min-w-0"
          : `${strategyEnabled ? "min-w-[225px]" : "min-w-[205px]"} lg:min-w-0 lg:w-full`
      } ${rowAccentClasses} ${
        isFocused ? "ring-1 ring-inset ring-cyan-500/70" : ""
      }`}
    >
      {/* Main row button — strictly 2-line tabular layout */}
      <button
        type="button"
        data-testid={`watchlist-item-${row.symbol}`}
        aria-current={isActive ? "true" : undefined}
        onClick={() => onSelectSymbol(row.symbol)}
        className="w-full min-h-[54px] text-left px-3 py-2 flex flex-col justify-center gap-0.5 focus:outline-none"
      >
        {/* Line 1: Identity | Right-aligned Price */}
        <div className="w-full flex items-baseline justify-between gap-2">
          <div className="flex items-baseline gap-1.5 min-w-0">
            {starFilled && (
              <Star
                className="w-2.5 h-2.5 text-cyan-500 shrink-0 self-center"
                fill="currentColor"
                aria-hidden="true"
              />
            )}
            <span className="text-[13px] font-semibold tracking-tight text-slate-900 dark:text-slate-100 truncate">
              {row.symbol}
            </span>
            <span className="text-[11px] text-slate-400 dark:text-slate-500 font-mono truncate max-w-[72px]">
              {row.upstreamSymbol}
            </span>
            {showNonUsdBadge && (
              <span
                data-testid={`watchlist-currency-${row.symbol}`}
                className="px-1 rounded bg-slate-100 dark:bg-slate-800 text-[9px] font-mono text-slate-500 dark:text-slate-400 shrink-0"
              >
                {row.currency}
              </span>
            )}
          </div>
          <span className="text-[13px] font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100 shrink-0">
            {quote ? formatPrice(quote.price, row.decimals) : "—"}
          </span>
        </div>

        {/* Line 2: Compact Signal + Subtitle | Right-aligned % Change */}
        <div className="w-full flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            {strategyEnabled && (
              <span
                data-testid={`watchlist-strategy-${row.symbol}`}
                className="shrink-0 inline-flex items-center"
              >
                {stratEntry?.loading ? (
                  <span
                    data-testid={`watchlist-strategy-loading-${row.symbol}`}
                    className="inline-block h-3.5 w-14 rounded bg-slate-200 dark:bg-slate-800 animate-pulse"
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
            )}
            <span
              title={row.name}
              className="text-[11px] text-slate-500 dark:text-slate-400 truncate"
            >
              {row.name}
            </span>
          </div>
          <span
            className={`text-xs font-mono tabular-nums font-medium shrink-0 ${
              quote ? changeColor : "text-slate-400"
            }`}
          >
            {quote ? formatSignedPercent(quote.change_percent) : "—"}
          </span>
        </div>
      </button>

      {/* Non-nested sibling metadata strip for active portfolio badge & index constituents */}
      {showSubStrip && (
        <div className="px-3 pb-1.5 -mt-0.5 flex items-center gap-1.5 flex-wrap">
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

      {/* Non-nested action buttons: normal flow on < lg (never obscures quotes), hover/focus-within overlay on lg+ */}
      {showOverlayActions && (
        <div
          data-testid={`row-actions-${row.symbol}`}
          className={
            isSheet
              ? "px-3 pb-2 -mt-0.5 flex items-center justify-end gap-1.5"
              : `px-3 pb-2 -mt-0.5 flex items-center justify-end gap-1 lg:mt-0 lg:pb-0 lg:px-0 lg:absolute lg:right-2 lg:top-2.5 lg:pl-6 lg:py-0.5 lg:bg-gradient-to-l ${
                  isActive
                    ? "lg:from-[#eff6ff] lg:via-[#eff6ff]/95 lg:dark:from-[#172133] lg:dark:via-[#172133]/95"
                    : inPortfolio
                      ? "lg:from-[#fffbeb] lg:via-[#fffbeb]/95 lg:dark:from-[#1c1f28] lg:dark:via-[#1c1f28]/95"
                      : "lg:from-white lg:via-white/95 lg:dark:from-[#131b2b] lg:dark:via-[#131b2b]/95"
                } lg:to-transparent transition-opacity ${
                  isFocused
                    ? "lg:opacity-100"
                    : "lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100"
                }`
          }
        >
          {hasPinAction && (
            <button
              type="button"
              data-testid={`pin-toggle-${row.symbol}`}
              aria-label={starTitle}
              aria-pressed={starFilled}
              aria-haspopup={useSmartPopover ? "dialog" : undefined}
              title={starTitle}
              onClick={(e) => {
                if (useSmartPopover) {
                  onOpenStarPopover(row.symbol, e.currentTarget);
                } else {
                  onTogglePin?.(row.symbol);
                }
              }}
              className={`relative ${
                isSheet ? "min-w-[44px] min-h-[44px]" : "w-7 h-7"
              } rounded-md border flex items-center justify-center transition-colors ${
                starFilled
                  ? "border-cyan-500/60 bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 hover:bg-cyan-500/25"
                  : "border-slate-300 dark:border-slate-700 bg-white dark:bg-[#131b2b] text-slate-500 dark:text-slate-300 hover:text-cyan-600 dark:hover:text-cyan-300 hover:border-cyan-500/60"
              }`}
            >
              <Star
                className={isSheet ? "w-4 h-4" : "w-3.5 h-3.5"}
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
          )}

          {hasPortfolioAction && (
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
                  ? `Manage ${row.symbol} position rule`
                  : `Add position rule to Portfolio`
              }
              onClick={() => onOpenMembershipDialog?.(row.symbol)}
              className={`relative ${
                isSheet ? "min-w-[44px] min-h-[44px]" : "w-7 h-7"
              } rounded-md border flex items-center justify-center transition-colors ${
                inPortfolio
                  ? "border-amber-500/60 bg-amber-500/20 text-amber-700 dark:text-amber-300 hover:bg-amber-500/30"
                  : "border-slate-300 dark:border-slate-700 bg-white dark:bg-[#131b2b] text-slate-500 dark:text-slate-300 hover:text-amber-600 dark:hover:text-amber-300 hover:border-amber-500/60"
              }`}
            >
              <Briefcase className={isSheet ? "w-4 h-4" : "w-3.5 h-3.5"} />
              {!inPortfolio && (
                <Plus
                  className="w-2.5 h-2.5 absolute -bottom-0.5 -right-0.5 rounded-full bg-white dark:bg-[#131b2b] text-amber-600 dark:text-amber-400"
                  strokeWidth={3}
                  aria-hidden="true"
                />
              )}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
