import { useMemo, useState } from "react";
import { ChartHeader } from "./components/ChartHeader";
import {
  ChartEmptyState,
  ChartErrorState,
  ChartLoadingState,
  StaleBanner,
} from "./components/ChartStates";
import { ChartToolbar } from "./components/ChartToolbar";
import { Header } from "./components/Header";
import { MarketChart } from "./components/MarketChart";
import { OhlcLegend } from "./components/OhlcLegend";
import { WatchlistRail } from "./components/WatchlistRail";
import { useMarketData } from "./hooks/useMarketData";
import { useTheme } from "./hooks/useTheme";
import type { ChartType, CrosshairReadout, PriceScaleModeOption } from "./types/market";
import { formatUtcTimeOnly } from "./utils/format";
import { computeIndicators } from "./utils/indicators";

export function App() {
  const { theme, toggleTheme } = useTheme();
  const {
    activeSymbol,
    interval,
    instruments,
    marketsLoading,
    marketsStale,
    marketsWarning,
    marketsError,
    candlesData,
    candlesLoading,
    candlesError,
    lastUpdated,
    countdown,
    setActiveSymbol,
    setIntervalValue,
    refresh,
  } = useMarketData();

  const [chartType, setChartType] = useState<ChartType>("candlestick");
  const [priceScaleMode, setPriceScaleMode] = useState<PriceScaleModeOption>("linear");
  const [fitAllTick, setFitAllTick] = useState(0);
  const [showVolume, setShowVolume] = useState(true);
  const [showSma20, setShowSma20] = useState(true);
  const [showEma50, setShowEma50] = useState(false);
  const [hoveredReadout, setHoveredReadout] = useState<CrosshairReadout | null>(null);

  const activeInstrument = useMemo(
    () => instruments.find((item) => item.symbol === activeSymbol),
    [instruments, activeSymbol]
  );

  const candles = useMemo(() => candlesData?.candles ?? [], [candlesData]);
  const decimals = activeInstrument?.decimals ?? candlesData?.decimals ?? 2;

  const indicators = useMemo(() => computeIndicators(candles), [candles]);
  const defaultReadout: CrosshairReadout | null = useMemo(() => {
    if (!candles.length) return null;
    const latest = candles[candles.length - 1];
    const ind = indicators.lookup.get(latest.time);
    return {
      time: latest.time,
      open: latest.open,
      high: latest.high,
      low: latest.low,
      close: latest.close,
      volume: latest.volume,
      sma20: ind?.sma20 ?? null,
      ema50: ind?.ema50 ?? null,
    };
  }, [candles, indicators.lookup]);

  const showChartLoading =
    candlesLoading &&
    (!candlesData ||
      candlesData.symbol !== activeSymbol ||
      candlesData.interval !== interval);
  const showChartError = !showChartLoading && Boolean(candlesError) && candles.length === 0;
  const showChartEmpty =
    !showChartLoading && !showChartError && candlesData !== null && candles.length === 0;

  const isStale = Boolean(candlesData?.stale || marketsStale);
  const staleWarning = candlesData?.warning ?? marketsWarning ?? null;
  const statusTone = showChartError
    ? "error"
    : isStale || Boolean(candlesError) || Boolean(marketsError)
      ? "stale"
      : "healthy";

  const feedSummary = candlesData
    ? `Feed: ${candlesData.provider} (${candlesData.upstream_symbol})`
    : activeInstrument
      ? `Feed: ${activeInstrument.provider} (${activeInstrument.upstream_symbol})`
      : "Feed: Market Data Proxy";

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0b0f17] text-slate-900 dark:text-slate-100 transition-colors duration-150">
      <Header
        theme={theme}
        onToggleTheme={toggleTheme}
        onRefresh={refresh}
        countdown={countdown}
        isRefreshing={marketsLoading || candlesLoading}
        statusTone={statusTone}
      />

      {isStale && <StaleBanner warning={staleWarning} onRetry={refresh} />}

      <main className="max-w-7xl mx-auto p-4">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <WatchlistRail
            instruments={instruments}
            activeSymbol={activeSymbol}
            loading={marketsLoading}
            error={marketsError}
            onSelectSymbol={(sym) => {
              setHoveredReadout(null);
              setActiveSymbol(sym);
            }}
          />

          <section className="lg:col-span-9 bg-white dark:bg-[#131b2b] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden min-w-0">
            <ChartHeader
              symbol={activeSymbol}
              instrument={activeInstrument}
              candles={candles}
              loading={showChartLoading}
              error={candlesError}
              isStale={isStale}
              provider={candlesData?.provider}
              upstreamSymbol={candlesData?.upstream_symbol}
              category={candlesData?.category}
              decimals={decimals}
            />

            <ChartToolbar
              interval={interval}
              onIntervalChange={(tf) => {
                setHoveredReadout(null);
                setIntervalValue(tf);
              }}
              onFitAll={() => setFitAllTick((t) => t + 1)}
              priceScaleMode={priceScaleMode}
              onPriceScaleModeChange={setPriceScaleMode}
              chartType={chartType}
              onChartTypeChange={setChartType}
              showVolume={showVolume}
              onToggleVolume={() => setShowVolume((v) => !v)}
              showSma20={showSma20}
              onToggleSma20={() => setShowSma20((v) => !v)}
              showEma50={showEma50}
              onToggleEma50={() => setShowEma50((v) => !v)}
            />

            <OhlcLegend
              readout={hoveredReadout ?? defaultReadout}
              interval={interval}
              decimals={decimals}
              showVolume={showVolume}
              showSma20={showSma20}
              showEma50={showEma50}
            />

            <div className="relative w-full h-[380px] sm:h-[440px]">
              {!showChartLoading && !showChartError && !showChartEmpty && (
                <MarketChart
                  symbol={activeSymbol}
                  interval={interval}
                  candles={candles}
                  indicators={indicators}
                  decimals={decimals}
                  chartType={chartType}
                  priceScaleMode={priceScaleMode}
                  fitAllTick={fitAllTick}
                  theme={theme}
                  showVolume={showVolume}
                  showSma20={showSma20}
                  showEma50={showEma50}
                  onCrosshairChange={setHoveredReadout}
                />
              )}

              {showChartLoading && <ChartLoadingState />}

              {showChartEmpty && (
                <ChartEmptyState
                  symbol={activeSymbol}
                  interval={interval}
                  onSwitchDaily={() => setIntervalValue("1D")}
                  onReload={refresh}
                />
              )}

              {showChartError && (
                <ChartErrorState
                  error={candlesError ?? "Market data unavailable"}
                  onRetry={refresh}
                />
              )}
            </div>

            <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#101725] flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
              <div className="flex flex-wrap items-center gap-3">
                <span>{feedSummary}</span>
                <span>•</span>
                <span className="font-mono tabular-nums">
                  Updated: {formatUtcTimeOnly(lastUpdated)}
                </span>
              </div>
              <div className="font-mono">TradingView Lightweight Charts • FastAPI</div>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}

export default App;
