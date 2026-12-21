import {
  DEFAULT_STD_DEV_OPTION,
  type ChartType,
  type CrosshairReadout,
  type Interval,
  type NormPeriod,
  type StdDevOption,
} from "../types/market";
import {
  formatPrice,
  formatRatio,
  formatSignedSpeed,
  formatUtcTimestamp,
  formatVolume,
  formatZScore,
} from "../utils/format";

interface OhlcLegendProps {
  readout: CrosshairReadout | null;
  interval: Interval;
  decimals: number;
  chartType: ChartType;
  showVolume: boolean;
  showSma20: boolean;
  showEma50: boolean;
  showSma200: boolean;
  showSma1000: boolean;
  showIndexNorm: boolean;
  showNorm50: boolean;
  showNorm200: boolean;
  showNorm1000: boolean;
  normStdDev?: StdDevOption;
  showMaSpeed?: boolean;
  showMaSpeed50?: boolean;
  showMaSpeed200?: boolean;
  showMaSpeed1000?: boolean;
  maSpeedAvgOverride?: number | null;
}

export function OhlcLegend({
  readout,
  interval,
  decimals,
  chartType,
  showVolume,
  showSma20,
  showEma50,
  showSma200,
  showSma1000,
  showIndexNorm,
  showNorm50,
  showNorm200,
  showNorm1000,
  normStdDev = DEFAULT_STD_DEV_OPTION,
  showMaSpeed = false,
  showMaSpeed50 = false,
  showMaSpeed200 = true,
  showMaSpeed1000 = false,
  maSpeedAvgOverride = null,
}: OhlcLegendProps) {
  if (!readout) {
    return (
      <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 text-xs font-mono text-slate-500 dark:text-slate-400">
        OHLCV Crosshair Readout
      </div>
    );
  }

  const isHaMode = chartType === "heikinAshi" && readout.ha !== null;
  const displayBar = isHaMode && readout.ha ? readout.ha : readout;
  const isUp = displayBar.close >= displayBar.open;
  const valColor = isUp
    ? "text-emerald-600 dark:text-emerald-400"
    : "text-rose-600 dark:text-rose-400";

  const renderNormItem = (
    period: NormPeriod,
    value: number | null,
    zScore: number | null,
    colorClass: string
  ) => {
    const zText = normStdDev !== "off" ? formatZScore(zScore) : null;
    const breached =
      normStdDev !== "off" &&
      zScore !== null &&
      Number.isFinite(zScore) &&
      Math.abs(zScore) >= normStdDev;

    return (
      <span className={`inline-flex items-center gap-1 ${colorClass}`}>
        <span>
          Norm{period}: {formatRatio(value, 3)}
        </span>
        {zText !== null && (
          <span
            data-testid={`norm-z-${period}`}
            className={
              breached
                ? "px-1 py-0.5 rounded bg-amber-500/20 text-amber-700 dark:text-amber-300 font-semibold"
                : "text-slate-500 dark:text-slate-400"
            }
          >
            {breached ? zText : `(${zText})`}
          </span>
        )}
      </span>
    );
  };

  const renderSpeedItem = (
    period: NormPeriod,
    speed: number | null,
    avgSpeed: number | null,
    colorClass: string
  ) => {
    const avgLabel =
      maSpeedAvgOverride !== null ? `Avg(${maSpeedAvgOverride})` : `Avg${period}`;
    return (
      <span className={`inline-flex items-center gap-1 ${colorClass}`}>
        <span>
          Speed{period}: {formatSignedSpeed(speed, decimals)}
        </span>
        <span className="text-slate-500 dark:text-slate-400">
          • {avgLabel}: {formatSignedSpeed(avgSpeed, decimals)}
        </span>
      </span>
    );
  };

  return (
    <div
      data-testid="ohlc-legend"
      className="px-3 sm:px-4 py-1.5 sm:py-2 border-b border-slate-200 dark:border-slate-800 flex flex-col gap-1 sm:gap-1.5 text-[11px] sm:text-xs font-mono tabular-nums"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="text-slate-500 dark:text-slate-400">
            {formatUtcTimestamp(readout.time, interval)}
          </span>
          {isHaMode && (
            <span className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-semibold">
              HA
            </span>
          )}
          <span>
            O <strong className={valColor}>{formatPrice(displayBar.open, decimals)}</strong>
          </span>
          <span>
            H <strong className={valColor}>{formatPrice(displayBar.high, decimals)}</strong>
          </span>
          <span>
            L <strong className={valColor}>{formatPrice(displayBar.low, decimals)}</strong>
          </span>
          <span>
            C <strong className={valColor}>{formatPrice(displayBar.close, decimals)}</strong>
          </span>
          {isHaMode && (
            <span className="text-slate-500 dark:text-slate-400">
              Real C{" "}
              <strong className="text-slate-900 dark:text-slate-100">
                {formatPrice(readout.close, decimals)}
              </strong>
            </span>
          )}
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
          {showSma200 && (
            <span className="text-violet-600 dark:text-violet-400">
              SMA200: {readout.sma200 !== null ? formatPrice(readout.sma200, decimals) : "—"}
            </span>
          )}
          {showSma1000 && (
            <span className="text-pink-600 dark:text-pink-400">
              SMA1000: {readout.sma1000 !== null ? formatPrice(readout.sma1000, decimals) : "—"}
            </span>
          )}
        </div>
      </div>

      {showIndexNorm && (
        <div
          data-testid="norm-legend"
          className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 pt-1 border-t border-slate-200/70 dark:border-slate-800/70"
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {showNorm50 &&
              renderNormItem(
                50,
                readout.norm50,
                readout.norm50Z,
                "text-teal-700 dark:text-teal-400"
              )}
            {showNorm200 &&
              renderNormItem(
                200,
                readout.norm200,
                readout.norm200Z,
                "text-orange-700 dark:text-orange-400"
              )}
            {showNorm1000 &&
              renderNormItem(
                1000,
                readout.norm1000,
                readout.norm1000Z,
                "text-indigo-600 dark:text-indigo-400"
              )}
          </div>
          <span className="hidden sm:inline text-slate-500 dark:text-slate-400">
            {normStdDev === "off"
              ? "OHLC4 / SMA(OHLC4, N) • Linear"
              : `OHLC4 / SMA(OHLC4, N) • ±${normStdDev}σ log-band`}
          </span>
        </div>
      )}

      {showMaSpeed && (
        <div
          data-testid="ma-speed-legend"
          className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 pt-1 border-t border-slate-200/70 dark:border-slate-800/70"
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {showMaSpeed50 &&
              renderSpeedItem(
                50,
                readout.maSpeed50,
                readout.maSpeedAvg50,
                "text-teal-700 dark:text-teal-400"
              )}
            {showMaSpeed200 &&
              renderSpeedItem(
                200,
                readout.maSpeed200,
                readout.maSpeedAvg200,
                "text-orange-700 dark:text-orange-400"
              )}
            {showMaSpeed1000 &&
              renderSpeedItem(
                1000,
                readout.maSpeed1000,
                readout.maSpeedAvg1000,
                "text-indigo-600 dark:text-indigo-400"
              )}
          </div>
          <span className="hidden sm:inline text-slate-500 dark:text-slate-400">
            {maSpeedAvgOverride === null
              ? "ΔSMA(OHLC4, N) • Avg: Match MA • Linear"
              : `ΔSMA(OHLC4, N) • Avg: ${maSpeedAvgOverride} bars • Linear`}
          </span>
        </div>
      )}
    </div>
  );
}
