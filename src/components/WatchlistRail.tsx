import type { InstrumentSummary } from "../types/market";
import { formatPrice, formatSignedPercent } from "../utils/format";

interface WatchlistRailProps {
  instruments: InstrumentSummary[];
  activeSymbol: string;
  loading: boolean;
  error: string | null;
  onSelectSymbol: (symbol: string) => void;
}

export function WatchlistRail({
  instruments,
  activeSymbol,
  loading,
  error,
  onSelectSymbol,
}: WatchlistRailProps) {
  return (
    <aside className="lg:col-span-3 bg-white dark:bg-[#131b2b] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden min-w-0">
      <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          Core Markets ({instruments.length || 5})
        </h2>
        <span className="text-xs text-slate-400 dark:text-slate-500 font-mono">24h/Session</span>
      </div>

      {loading && instruments.length === 0 ? (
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
      ) : error && instruments.length === 0 ? (
        <div className="p-4 text-xs text-slate-500 dark:text-slate-400">
          <p className="text-rose-600 dark:text-rose-400 font-medium mb-1">Watchlist unavailable</p>
          <p>{error}</p>
        </div>
      ) : (
        <div className="flex lg:flex-col overflow-x-auto lg:overflow-x-visible divide-x lg:divide-x-0 lg:divide-y divide-slate-200 dark:divide-slate-800">
          {instruments.map((inst) => {
            const isActive = inst.symbol === activeSymbol;
            const isPositive = inst.change_percent >= 0;
            const changeColor = isPositive
              ? "text-emerald-600 dark:text-emerald-400"
              : "text-rose-600 dark:text-rose-400";
            const activeClasses = isActive
              ? "bg-slate-100 dark:bg-slate-800/80 border-b-2 lg:border-b-0 lg:border-l-2 border-blue-600"
              : "hover:bg-slate-50 dark:hover:bg-slate-800/40";

            return (
              <button
                key={inst.symbol}
                type="button"
                data-testid={`watchlist-item-${inst.symbol}`}
                aria-current={isActive ? "true" : undefined}
                onClick={() => onSelectSymbol(inst.symbol)}
                className={`text-left p-3.5 min-w-[175px] lg:min-w-0 lg:w-full flex items-center justify-between gap-2 transition-colors ${activeClasses}`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                      {inst.symbol}
                    </span>
                    <span className="text-xs text-slate-400 dark:text-slate-500 font-mono">
                      {inst.upstream_symbol}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {inst.name}
                  </div>
                </div>

                <div className="text-right font-mono tabular-nums shrink-0">
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {formatPrice(inst.price, inst.decimals)}
                  </div>
                  <div className={`text-xs font-medium ${changeColor}`}>
                    {formatSignedPercent(inst.change_percent)}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </aside>
  );
}
