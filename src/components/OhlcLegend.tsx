import type { CrosshairReadout, Interval } from "../types/market";
import { formatPrice, formatUtcTimestamp, formatVolume } from "../utils/format";

interface OhlcLegendProps {
  readout: CrosshairReadout | null;
  interval: Interval;
  decimals: number;
  showVolume: boolean;
  showSma20: boolean;
  showEma50: boolean;
}

export function OhlcLegend({
  readout,
  interval,
  decimals,
  showVolume,
  showSma20,
  showEma50,
}: OhlcLegendProps) {
  if (!readout) {
    return (
      <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 text-xs font-mono text-slate-500 dark:text-slate-400">
        OHLCV Crosshair Readout
      </div>
    );
  }

  const isUp = readout.close >= readout.open;
  const valColor = isUp
    ? "text-emerald-600 dark:text-emerald-400"
    : "text-rose-600 dark:text-rose-400";

  return (
    <div
      data-testid="ohlc-legend"
      className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs font-mono tabular-nums"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-slate-500 dark:text-slate-400">
          {formatUtcTimestamp(readout.time, interval)}
        </span>
        <span>
          O <strong className={valColor}>{formatPrice(readout.open, decimals)}</strong>
        </span>
        <span>
          H <strong className={valColor}>{formatPrice(readout.high, decimals)}</strong>
        </span>
        <span>
          L <strong className={valColor}>{formatPrice(readout.low, decimals)}</strong>
        </span>
        <span>
          C <strong className={valColor}>{formatPrice(readout.close, decimals)}</strong>
        </span>
        {showVolume && (
          <span className="text-slate-500 dark:text-slate-400">
            Vol{" "}
            <strong className="text-slate-900 dark:text-slate-100">
              {formatVolume(readout.volume)}
            </strong>
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {showSma20 && (
          <span className="text-sky-600 dark:text-sky-400">
            SMA20: {readout.sma20 !== null ? formatPrice(readout.sma20, decimals) : "—"}
          </span>
        )}
        {showEma50 && (
          <span className="text-amber-600 dark:text-amber-400">
            EMA50: {readout.ema50 !== null ? formatPrice(readout.ema50, decimals) : "—"}
          </span>
        )}
      </div>
    </div>
  );
}
