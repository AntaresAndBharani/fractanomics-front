import { useMemo } from "react";
import type { Candle, InstrumentSummary } from "../types/market";
import {
  formatHistorySpan,
  formatPrice,
  formatSignedChange,
  formatSignedPercent,
} from "../utils/format";

interface ChartHeaderProps {
  symbol: string;
  instrument: InstrumentSummary | undefined;
  candles: readonly Candle[];
  loading: boolean;
  error: string | null;
  isStale: boolean;
  provider?: string;
  upstreamSymbol?: string;
  category?: string;
  decimals?: number;
  currency?: string;
  constituentCount?: number;
  onViewStocks?: () => void;
  memberIndices?: readonly string[];
  onSelectIndex?: (indexSymbol: string) => void;
  ibkrQuantity?: number | null;
  onOpenIbkr?: () => void;
}

export function ChartHeader({
  symbol,
  instrument,
  candles,
  loading,
  error,
  isStale,
  provider,
  upstreamSymbol,
  category,
  decimals: propDecimals,
  currency: propCurrency,
  constituentCount,
  onViewStocks,
  memberIndices,
  onSelectIndex,
  ibkrQuantity,
  onOpenIbkr,
}: ChartHeaderProps) {
  const { highRange, lowRange, historySpan } = useMemo(() => {
    let hi: number | null = null;
    let lo: number | null = null;
    for (const bar of candles) {
      if (hi === null || bar.high > hi) hi = bar.high;
      if (lo === null || bar.low < lo) lo = bar.low;
    }
    return {
      highRange: hi,
      lowRange: lo,
      historySpan: formatHistorySpan(candles),
    };
  }, [candles]);

  if (loading && !candles.length && !instrument) {
    return (
      <div className="p-4 border-b border-slate-200 dark:border-slate-800 animate-pulse flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="h-5 w-48 rounded bg-slate-200 dark:bg-slate-800" />
          <div className="h-3.5 w-36 rounded bg-slate-200 dark:bg-slate-800" />
        </div>
        <div className="space-y-2">
          <div className="h-7 w-32 rounded bg-slate-200 dark:bg-slate-800" />
          <div className="h-3.5 w-24 rounded bg-slate-200 dark:bg-slate-800 ml-auto" />
        </div>
      </div>
    );
  }

  if (error && !candles.length && !instrument) {
    return (
      <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">{symbol}</h2>
          <p className="text-xs text-rose-600 dark:text-rose-400">
            Connection error — awaiting retry
          </p>
        </div>
        <span className="px-2.5 py-1 rounded-md border border-rose-500/70 text-rose-600 dark:text-rose-400 text-xs font-mono">
          OFFLINE
        </span>
      </div>
    );
  }

  const decimals = instrument?.decimals ?? propDecimals ?? 2;
  const latestCandle = candles.length ? candles[candles.length - 1] : null;
  const price = instrument?.price ?? latestCandle?.close ?? null;
  const change = instrument?.change ?? 0;
  const changePercent = instrument?.change_percent ?? 0;
  const isPositive = changePercent >= 0;

  const badgeColors = isPositive
    ? "text-emerald-600 dark:text-emerald-400 border-emerald-500/60"
    : "text-rose-600 dark:text-rose-400 border-rose-500/60";

  const feedLabel = provider ?? instrument?.provider ?? "market";
  const tickerLabel = upstreamSymbol ?? instrument?.upstream_symbol ?? symbol;
  const displayCategory = category ?? instrument?.category ?? "Market";
  const displayCurrency = propCurrency ?? instrument?.currency ?? "USD";

  return (
    <div className="p-3 sm:p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5 sm:gap-4">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <h2 className="text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {symbol}
          </h2>
          {instrument?.name && (
            <span className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 truncate max-w-[180px] sm:max-w-none">
              {instrument.name}
            </span>
          )}
          <span className="hidden sm:inline-block px-2 py-0.5 rounded text-xs font-mono border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
            {feedLabel} • {tickerLabel}
          </span>
          <span
            data-testid="chart-currency-badge"
            className="px-1.5 py-0.5 rounded text-[11px] font-mono border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300"
          >
            {displayCurrency}
          </span>
          {constituentCount && constituentCount > 0 && onViewStocks ? (
            <button
              type="button"
              data-testid="chart-header-view-stocks"
              onClick={onViewStocks}
              className="px-2 py-0.5 rounded-full text-[11px] font-medium border border-cyan-500/60 bg-cyan-50 dark:bg-cyan-950/40 text-cyan-800 dark:text-cyan-200 hover:bg-cyan-100 dark:hover:bg-cyan-900/50 transition-colors"
            >
              View {constituentCount} Stocks &rarr;
            </button>
          ) : null}
          {memberIndices && memberIndices.length > 0 && (
            <div className="inline-flex flex-wrap items-center gap-1">
              {memberIndices.map((idxSym) =>
                onSelectIndex ? (
                  <button
                    key={idxSym}
                    type="button"
                    data-testid={`chart-header-index-${idxSym}`}
                    onClick={() => onSelectIndex(idxSym)}
                    className="px-1.5 py-0.5 rounded text-[10px] font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-cyan-700 dark:text-cyan-300 hover:border-cyan-500 transition-colors"
                  >
                    {idxSym}
                  </button>
                ) : (
                  <span
                    key={idxSym}
                    className="px-1.5 py-0.5 rounded text-[10px] font-mono border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400"
                  >
                    {idxSym}
                  </span>
                )
              )}
            </div>
          )}
          {ibkrQuantity != null && ibkrQuantity !== 0 && (
            <button
              type="button"
              data-testid="chart-header-ibkr-badge"
              onClick={onOpenIbkr}
              title={`Held in IBKR (${ibkrQuantity} units) — open IBKR Account`}
              className="px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold border border-indigo-500/50 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/20 transition-colors"
            >
              IBKR • {Number.isInteger(ibkrQuantity) ? ibkrQuantity : ibkrQuantity.toFixed(2)}
            </button>
          )}
          {isStale && (
            <span className="px-2 py-0.5 rounded text-xs font-medium border border-amber-500 text-amber-600 dark:text-amber-400">
              STALE
            </span>
          )}
        </div>

        <div className="mt-1 flex flex-wrap items-center gap-x-3 sm:gap-x-4 gap-y-0.5 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
          <span className="hidden sm:inline">{displayCategory}</span>
          {historySpan && (
            <span>
              <span className="hidden sm:inline">History: </span>
              <strong className="text-slate-900 dark:text-slate-100">{historySpan}</strong> (
              {candles.length.toLocaleString("en-US")} bars)
            </span>
          )}
          {highRange !== null && lowRange !== null && (
            <>
              <span>
                <span className="hidden sm:inline">All-Time </span>H:{" "}
                <strong className="text-slate-900 dark:text-slate-100">
                  {formatPrice(highRange, decimals)}
                </strong>
              </span>
              <span>
                L:{" "}
                <strong className="text-slate-900 dark:text-slate-100">
                  {formatPrice(lowRange, decimals)}
                </strong>
              </span>
            </>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-baseline gap-2 sm:gap-3 font-mono tabular-nums">
        <div className="flex items-baseline gap-1.5">
          <span
            data-testid="active-price"
            className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100"
          >
            {formatPrice(price, decimals)}
          </span>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
            {displayCurrency}
          </span>
        </div>
        {instrument && (
          <span className={`px-2 py-0.5 rounded-md border text-xs font-semibold ${badgeColors}`}>
            {formatSignedChange(change, decimals)} ({formatSignedPercent(changePercent)})
          </span>
        )}
      </div>
    </div>
  );
}
