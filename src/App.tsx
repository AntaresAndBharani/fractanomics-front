import { useMemo, useState } from "react";
import { ChartHeader } from "./components/ChartHeader";
import {
  ChartEmptyState,
  ChartErrorState,
  ChartLoadingState,
  StaleBanner,
} from "./components/ChartStates";
import { ChartToolbar } from "./components/ChartToolbar";
import { ComparatorView } from "./components/ComparatorView";
import { Header } from "./components/Header";
import {
  InfoGuideDrawer,
  type GuideLiveSnapshot,
} from "./components/InfoGuideDrawer";
import { MarketChart } from "./components/MarketChart";
import { OhlcLegend } from "./components/OhlcLegend";
import { WatchlistRail } from "./components/WatchlistRail";
import { useAppRoute } from "./hooks/useAppRoute";
import { useCandleCache } from "./hooks/useCandleCache";
import { useComparatorData } from "./hooks/useComparatorData";
import { useMarketData } from "./hooks/useMarketData";
import { useTheme } from "./hooks/useTheme";
import { useWatchlistStrategy } from "./hooks/useWatchlistStrategy";
import {
  DEFAULT_STD_DEV_OPTION,
  type ChartType,
  type CrosshairReadout,
  type InfoGuideTab,
  type NormPeriod,
  type PriceScaleModeOption,
  type StdDevOption,
} from "./types/market";
import {
  COMPARATOR_PERIODS,
  computeComparatorData,
  getAssetColor,
} from "./utils/comparator";
import { epochSecondsToIsoDate, formatUtcTimeOnly } from "./utils/format";
import { computeIndicators } from "./utils/indicators";
import {
  buildLocationHref,
  resolveSelectedAssets,
  terminalUrlStateToParams,
} from "./utils/urlState";

const FALLBACK_CATALOG_SYMBOLS = [
  "US500",
  "US100",
  "XAUUSD",
  "XAGUSD",
  "BTCUSD",
] as const;

export function App() {
  const { theme, toggleTheme } = useTheme();
  const { view, comparator, terminalStrategy, setView, updateComparator } = useAppRoute();
  const candleCache = useCandleCache();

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
    refreshTick,
    setActiveSymbol,
    setIntervalValue,
    refresh,
  } = useMarketData("US500", "1D", {
    loadCandlesEnabled: view === "terminal",
    candleCache,
  });

  const catalogSymbols = useMemo<string[]>(() => {
    if (instruments.length > 0) {
      return instruments.map((inst) => inst.symbol);
    }
    return [...FALLBACK_CATALOG_SYMBOLS];
  }, [instruments]);

  const strategyParams = useMemo(
    () => terminalUrlStateToParams(terminalStrategy),
    [terminalStrategy]
  );

  const watchlistStrategy = useWatchlistStrategy({
    enabled: view === "terminal" && terminalStrategy.strategyId !== null,
    strategyId: terminalStrategy.strategyId,
    params: strategyParams,
    symbols: catalogSymbols,
    refreshTick,
    candleCache,
  });

  const comparatorData = useComparatorData({
    enabled: view === "comparator",
    symbols: catalogSymbols,
    interval: comparator.interval,
    refreshTick,
  });

  const [chartType, setChartType] = useState<ChartType>("candlestick");
  const [priceScaleMode, setPriceScaleMode] = useState<PriceScaleModeOption>("linear");
  const [fitAllTick, setFitAllTick] = useState(0);
  const [showVolume, setShowVolume] = useState(true);
  const [showSma20, setShowSma20] = useState(true);
  const [showEma50, setShowEma50] = useState(false);
  const [showSma200, setShowSma200] = useState(true);
  const [showSma1000, setShowSma1000] = useState(false);
  const [showIndexNorm, setShowIndexNorm] = useState(false);
  const [showNorm50, setShowNorm50] = useState(true);
  const [showNorm200, setShowNorm200] = useState(true);
  const [showNorm1000, setShowNorm1000] = useState(true);
  const [normStdDev, setNormStdDev] = useState<StdDevOption>(
    DEFAULT_STD_DEV_OPTION
  );
  const [hoveredReadout, setHoveredReadout] = useState<CrosshairReadout | null>(null);
  const [infoDrawerOpen, setInfoDrawerOpen] = useState(false);
  const [infoDrawerTab, setInfoDrawerTab] = useState<InfoGuideTab>("normalized");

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
    const haPoint = indicators.heikinAshiByTime.get(latest.time);
    return {
      time: latest.time,
      open: latest.open,
      high: latest.high,
      low: latest.low,
      close: latest.close,
      volume: latest.volume,
      ha: haPoint
        ? {
            open: haPoint.open,
            high: haPoint.high,
            low: haPoint.low,
            close: haPoint.close,
          }
        : null,
      sma20: ind?.sma20 ?? null,
      ema50: ind?.ema50 ?? null,
      sma200: ind?.sma200 ?? null,
      sma1000: ind?.sma1000 ?? null,
      norm50: ind?.norm50 ?? null,
      norm200: ind?.norm200 ?? null,
      norm1000: ind?.norm1000 ?? null,
      norm50Z: indicators.normBandStats[50].byTime.get(latest.time)?.zScore ?? null,
      norm200Z: indicators.normBandStats[200].byTime.get(latest.time)?.zScore ?? null,
      norm1000Z: indicators.normBandStats[1000].byTime.get(latest.time)?.zScore ?? null,
    };
  }, [candles, indicators.lookup, indicators.heikinAshiByTime, indicators.normBandStats]);

  const showChartLoading =
    candlesLoading &&
    (!candlesData ||
      candlesData.symbol !== activeSymbol ||
      candlesData.interval !== interval);
  const showChartError = !showChartLoading && Boolean(candlesError) && candles.length === 0;
  const showChartEmpty =
    !showChartLoading && !showChartError && candlesData !== null && candles.length === 0;

  const hasVisibleNormData =
    showIndexNorm &&
    ((showNorm50 && indicators.norm50.length > 0) ||
      (showNorm200 && indicators.norm200.length > 0) ||
      (showNorm1000 && indicators.norm1000.length > 0));

  const showNormInsufficientNotice =
    showIndexNorm &&
    !hasVisibleNormData &&
    candles.length > 0 &&
    !showChartLoading &&
    !showChartError &&
    !showChartEmpty;

  const minSelectedNormPeriod = useMemo(() => {
    const selected: number[] = [];
    if (showNorm50) selected.push(50);
    if (showNorm200) selected.push(200);
    if (showNorm1000) selected.push(1000);
    return selected.length > 0 ? Math.min(...selected) : 50;
  }, [showNorm50, showNorm200, showNorm1000]);

  const handleToggleIndexNorm = () => {
    if (!showIndexNorm) {
      setShowIndexNorm(true);
      if (!showNorm50 && !showNorm200 && !showNorm1000) {
        setShowNorm50(true);
        setShowNorm200(true);
        setShowNorm1000(true);
      }
      return;
    }
    setShowIndexNorm(false);
  };

  const handleToggleNormPeriod = (period: NormPeriod) => {
    if (!showIndexNorm) {
      setShowIndexNorm(true);
      setShowNorm50(period === 50);
      setShowNorm200(period === 200);
      setShowNorm1000(period === 1000);
      return;
    }

    const next50 = period === 50 ? !showNorm50 : showNorm50;
    const next200 = period === 200 ? !showNorm200 : showNorm200;
    const next1000 = period === 1000 ? !showNorm1000 : showNorm1000;

    setShowNorm50(next50);
    setShowNorm200(next200);
    setShowNorm1000(next1000);

    if (!next50 && !next200 && !next1000) {
      setShowIndexNorm(false);
    }
  };

  const handleNormStdDevChange = (nextSd: StdDevOption) => {
    setNormStdDev(nextSd);
    if (nextSd !== "off" && !showIndexNorm) {
      setShowIndexNorm(true);
      if (!showNorm50 && !showNorm200 && !showNorm1000) {
        setShowNorm50(true);
        setShowNorm200(true);
        setShowNorm1000(true);
      }
    }
  };

  const handleOpenGuide = (tab?: InfoGuideTab) => {
    setInfoDrawerTab(tab ?? (view === "comparator" ? "comparator" : "normalized"));
    setInfoDrawerOpen(true);
  };

  const effectiveComparatorBase = useMemo(() => {
    if (catalogSymbols.includes(comparator.base)) {
      return comparator.base;
    }
    if (catalogSymbols.includes("US500")) {
      return "US500";
    }
    return catalogSymbols[0] ?? comparator.base;
  }, [catalogSymbols, comparator.base]);

  const effectiveComparatorAssets = useMemo(
    () =>
      resolveSelectedAssets(
        comparator.assets,
        effectiveComparatorBase,
        catalogSymbols
      ),
    [comparator.assets, effectiveComparatorBase, catalogSymbols]
  );

  const comparatorDataset = useMemo(
    () =>
      view === "comparator"
        ? computeComparatorData({
            baseSymbol: effectiveComparatorBase,
            comparedSymbols: effectiveComparatorAssets,
            candlesBySymbol: comparatorData.candlesBySymbol,
          })
        : null,
    [
      view,
      effectiveComparatorBase,
      effectiveComparatorAssets,
      comparatorData.candlesBySymbol,
    ]
  );

  const comparatorHasGlobalError =
    view === "comparator" &&
    !comparatorData.loading &&
    !comparatorData.candlesBySymbol[effectiveComparatorBase] &&
    (Boolean(comparatorData.errorsBySymbol[effectiveComparatorBase]) ||
      (!marketsLoading && Boolean(marketsError) && instruments.length === 0));

  const guideSnapshot = useMemo<GuideLiveSnapshot>(() => {
    if (view === "comparator") {
      const sd = comparator.sd ?? DEFAULT_STD_DEV_OPTION;
      const periods = COMPARATOR_PERIODS.map((period) => {
        const periodData = comparatorDataset?.byPeriod[period];
        const symbols = Object.keys(periodData?.seriesBySymbol ?? {});
        const items = symbols.map((sym) => {
          const pts = periodData!.seriesBySymbol[sym];
          const lastPt = pts[pts.length - 1];
          const stat = lastPt
            ? periodData!.bandStatsBySymbol[sym]?.byIsoDate.get(lastPt.isoDate)
            : undefined;
          const zScore = stat?.zScore ?? null;
          const hasBandStats = Boolean(stat);
          const breached =
            sd !== "off" &&
            zScore !== null &&
            Number.isFinite(zScore) &&
            Math.abs(zScore) >= sd;

          return {
            symbol: sym,
            color: getAssetColor(sym, theme),
            ratio: lastPt?.value ?? null,
            zScore,
            breached,
            hasBandStats,
          };
        });
        return {
          period,
          baseHasData: Boolean(periodData?.baseHasData),
          items,
        };
      });

      const latestDates = COMPARATOR_PERIODS.map(
        (p) => comparatorDataset?.byPeriod[p]?.maxIsoDate ?? null
      ).filter((d): d is string => Boolean(d));
      const latestIsoDate =
        latestDates.length > 0 ? latestDates.sort().slice(-1)[0] : null;
      const compError = comparatorHasGlobalError
        ? comparatorData.errorsBySymbol[effectiveComparatorBase] ??
          marketsError ??
          "Market data unavailable"
        : null;
      const compEmpty =
        !comparatorData.loading &&
        !compError &&
        (effectiveComparatorAssets.length === 0 ||
          periods.every((p) => !p.baseHasData || p.items.length === 0));

      return {
        mode: "comparator",
        baseSymbol: effectiveComparatorBase,
        interval: comparator.interval,
        loading: comparatorData.loading,
        error: compError,
        empty: compEmpty,
        stdDev: sd,
        selectedCount: effectiveComparatorAssets.length,
        latestIsoDate,
        periods,
      };
    }

    const latestCandle =
      candles.length > 0 ? candles[candles.length - 1] : null;
    const latestInd = latestCandle
      ? indicators.lookup.get(latestCandle.time)
      : undefined;
    const latestIsoDate = latestCandle
      ? epochSecondsToIsoDate(latestCandle.time)
      : null;

    const periods = COMPARATOR_PERIODS.map((period) => {
      const value =
        period === 50
          ? latestInd?.norm50 ?? null
          : period === 200
            ? latestInd?.norm200 ?? null
            : latestInd?.norm1000 ?? null;
      const stat = latestCandle
        ? indicators.normBandStats[period].byTime.get(latestCandle.time)
        : undefined;
      const zScore = stat?.zScore ?? null;
      const hasBandStats = Boolean(stat);
      const breached =
        normStdDev !== "off" &&
        zScore !== null &&
        Number.isFinite(zScore) &&
        Math.abs(zScore) >= normStdDev;
      const active =
        period === 50
          ? showNorm50
          : period === 200
            ? showNorm200
            : showNorm1000;
      return {
        period,
        active,
        value,
        zScore,
        breached,
        hasBandStats,
      };
    });

    return {
      mode: "terminal",
      symbol: activeSymbol,
      interval,
      loading: showChartLoading,
      error: showChartError ? candlesError ?? "Market data unavailable" : null,
      empty: showChartEmpty || candles.length === 0,
      showIndexNorm,
      stdDev: normStdDev,
      latestIsoDate,
      periods,
    };
  }, [
    view,
    comparator.sd,
    comparator.interval,
    comparatorDataset,
    theme,
    comparatorHasGlobalError,
    comparatorData.loading,
    comparatorData.errorsBySymbol,
    effectiveComparatorBase,
    marketsError,
    effectiveComparatorAssets.length,
    candles,
    indicators.lookup,
    indicators.normBandStats,
    normStdDev,
    showNorm50,
    showNorm200,
    showNorm1000,
    activeSymbol,
    interval,
    showChartLoading,
    showChartError,
    candlesError,
    showChartEmpty,
    showIndexNorm,
  ]);

  const isStale =
    view === "comparator"
      ? Boolean(comparatorData.isStale || marketsStale)
      : Boolean(candlesData?.stale || marketsStale);
  const staleWarning =
    view === "comparator"
      ? comparatorData.staleWarning ?? marketsWarning ?? null
      : candlesData?.warning ?? marketsWarning ?? null;
  const statusTone =
    view === "comparator"
      ? comparatorHasGlobalError
        ? "error"
        : isStale ||
            Object.keys(comparatorData.errorsBySymbol).length > 0 ||
            Boolean(marketsError)
          ? "stale"
          : "healthy"
      : showChartError
        ? "error"
        : isStale || Boolean(candlesError) || Boolean(marketsError)
          ? "stale"
          : "healthy";

  const isRefreshing =
    marketsLoading ||
    (view === "comparator" ? comparatorData.isFetchingAny : candlesLoading);

  const feedSummary = candlesData
    ? `Feed: ${candlesData.provider} (${candlesData.upstream_symbol})`
    : activeInstrument
      ? `Feed: ${activeInstrument.provider} (${activeInstrument.upstream_symbol})`
      : "Feed: Market Data Proxy";

  const chartStageHeight =
    hasVisibleNormData && !showChartLoading && !showChartError && !showChartEmpty
      ? "h-[520px] sm:h-[600px]"
      : "h-[380px] sm:h-[440px]";

  const comparatorHref = useMemo(
    () => buildLocationHref("comparator", comparator, catalogSymbols),
    [comparator, catalogSymbols]
  );

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0b0f17] text-slate-900 dark:text-slate-100 transition-colors duration-150">
      <Header
        theme={theme}
        onToggleTheme={toggleTheme}
        onRefresh={refresh}
        countdown={countdown}
        isRefreshing={isRefreshing}
        statusTone={statusTone}
        activeView={view}
        onSelectView={(nextView) => setView(nextView, catalogSymbols)}
        wide={view === "comparator"}
        comparatorHref={comparatorHref}
        onOpenGuide={() => handleOpenGuide()}
      />

      {isStale && <StaleBanner warning={staleWarning} onRetry={refresh} />}

      {view === "comparator" ? (
        <ComparatorView
          instruments={instruments}
          catalogSymbols={catalogSymbols}
          marketsLoading={marketsLoading}
          marketsError={marketsError}
          comparatorState={comparator}
          candlesBySymbol={comparatorData.candlesBySymbol}
          comparatorLoading={comparatorData.loading}
          errorsBySymbol={comparatorData.errorsBySymbol}
          latestUpdatedAt={comparatorData.latestUpdatedAt ?? lastUpdated}
          theme={theme}
          dataset={comparatorDataset ?? undefined}
          escapeDisabled={infoDrawerOpen}
          onUpdateComparator={updateComparator}
          onRetryFailed={comparatorData.retryFailed}
          onRefreshAll={refresh}
          onOpenGuide={handleOpenGuide}
        />
      ) : (
        <main className="max-w-7xl mx-auto p-4">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <WatchlistRail
              instruments={instruments}
              activeSymbol={activeSymbol}
              loading={marketsLoading}
              error={marketsError}
              strategyEnabled={terminalStrategy.strategyId !== null}
              strategyEntries={watchlistStrategy.bySymbol}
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
                showSma200={showSma200}
                onToggleSma200={() => setShowSma200((v) => !v)}
                showSma1000={showSma1000}
                onToggleSma1000={() => setShowSma1000((v) => !v)}
                showIndexNorm={showIndexNorm}
                onToggleIndexNorm={handleToggleIndexNorm}
                showNorm50={showNorm50}
                showNorm200={showNorm200}
                showNorm1000={showNorm1000}
                onToggleNormPeriod={handleToggleNormPeriod}
                normStdDev={normStdDev}
                onNormStdDevChange={handleNormStdDevChange}
                onOpenGuide={() => handleOpenGuide("normalized")}
              />

              <OhlcLegend
                readout={hoveredReadout ?? defaultReadout}
                interval={interval}
                decimals={decimals}
                chartType={chartType}
                showVolume={showVolume}
                showSma20={showSma20}
                showEma50={showEma50}
                showSma200={showSma200}
                showSma1000={showSma1000}
                showIndexNorm={showIndexNorm}
                showNorm50={showNorm50}
                showNorm200={showNorm200}
                showNorm1000={showNorm1000}
                normStdDev={normStdDev}
              />

              <div className={`relative w-full ${chartStageHeight}`}>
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
                    showSma200={showSma200}
                    showSma1000={showSma1000}
                    showIndexNorm={showIndexNorm}
                    showNorm50={showNorm50}
                    showNorm200={showNorm200}
                    showNorm1000={showNorm1000}
                    normStdDev={normStdDev}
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

              {showNormInsufficientNotice && (
                <div
                  data-testid="norm-insufficient-notice"
                  className="px-4 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#101725] flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono"
                >
                  <span>
                    Index Normalization unavailable on {interval} — {candles.length.toLocaleString("en-US")}{" "}
                    bars loaded (needs ≥{minSelectedNormPeriod} bars).
                  </span>
                  {interval !== "1D" && (
                    <button
                      type="button"
                      onClick={() => {
                        setHoveredReadout(null);
                        setIntervalValue("1D");
                      }}
                      className="font-sans font-medium text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      Switch to 1D
                    </button>
                  )}
                </div>
              )}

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
      )}

      <InfoGuideDrawer
        open={infoDrawerOpen}
        activeTab={infoDrawerTab}
        onTabChange={setInfoDrawerTab}
        onClose={() => setInfoDrawerOpen(false)}
        snapshot={guideSnapshot}
      />
    </div>
  );
}

export default App;
