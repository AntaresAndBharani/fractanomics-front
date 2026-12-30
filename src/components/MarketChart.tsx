import { useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  CandlestickSeries,
  HistogramSeries,
  LineSeries,
  LineStyle,
  PriceScaleMode,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type LogicalRange,
  type MouseEventParams,
  type Time,
} from "lightweight-charts";
import type {
  StrategyChartEvent,
  StrategySimulationResult,
} from "../strategies/types";
import {
  DEFAULT_STD_DEV_OPTION,
  type Candle,
  type ChartType,
  type CrosshairReadout,
  type Interval,
  type NormPeriod,
  type PriceScaleModeOption,
  type StdDevOption,
  type ThemeMode,
} from "../types/market";
import { RollingBandPrimitive } from "../utils/bandPrimitive";
import { materializeBandPoints } from "../utils/bands";
import {
  computeMinBarSpacing,
  getBaseChartOptions,
  timeToIsoDate,
} from "../utils/chartOptions";
import { epochSecondsToIsoDate } from "../utils/format";
import type {
  ComputedIndicators,
  LinePoint,
  MaSpeedAverageSeries,
} from "../utils/indicators";
import {
  DEFAULT_STRATEGY_LAYER_VISIBILITY,
  StrategyNormPrimitive,
  StrategyPricePrimitive,
  type StrategyLayerVisibility,
} from "../utils/strategyPrimitive";

interface MarketChartProps {
  symbol: string;
  interval: Interval;
  candles: readonly Candle[];
  indicators: ComputedIndicators;
  maSpeedAverages?: Record<NormPeriod, MaSpeedAverageSeries>;
  decimals: number;
  chartType: ChartType;
  priceScaleMode: PriceScaleModeOption;
  fitAllTick: number;
  theme: ThemeMode;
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
  onCrosshairChange: (readout: CrosshairReadout | null) => void;
  strategyEnabled?: boolean;
  strategySimulation?: StrategySimulationResult | null;
  strategyLayers?: StrategyLayerVisibility;
  activeCohortId?: string | null;
  focusCohortRequest?: { cohortId: string; requestId: number } | null;
  onSelectCohort?: (cohortId: string | null) => void;
  onInspectBarEvents?: (
    barIsoDate: string | null,
    events: StrategyChartEvent[],
    pinned: boolean
  ) => void;
}

const DENSE_INITIAL_WINDOW_INTERVALS = new Set<Interval>(["1D", "1W", "2W"]);
const INITIAL_BAR_WINDOW = 250;

export function MarketChart({
  symbol,
  interval,
  candles,
  indicators,
  maSpeedAverages,
  decimals,
  chartType,
  priceScaleMode,
  fitAllTick,
  theme,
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
  onCrosshairChange,
  strategyEnabled = false,
  strategySimulation = null,
  strategyLayers = DEFAULT_STRATEGY_LAYER_VISIBILITY,
  activeCohortId = null,
  focusCohortRequest = null,
  onSelectCohort,
  onInspectBarEvents,
}: MarketChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const normPrimitivesRef = useRef<
    Array<{
      period: NormPeriod;
      series: ISeriesApi<"Line">;
      primitive: RollingBandPrimitive;
      color: string;
    }>
  >([]);
  const maSpeedAvgSeriesRef = useRef<
    Array<{
      period: NormPeriod;
      series: ISeriesApi<"Line">;
      lastAppliedPoints: readonly LinePoint[];
    }>
  >([]);
  const primarySeriesRef = useRef<ISeriesApi<"Candlestick" | "Line"> | null>(null);
  const norm200SeriesRef = useRef<ISeriesApi<"Line"> | null>(null);
  const strategyPricePrimitiveRef = useRef<{
    series: ISeriesApi<"Candlestick" | "Line">;
    primitive: StrategyPricePrimitive;
  } | null>(null);
  const strategyNormPrimitiveRef = useRef<{
    series: ISeriesApi<"Line">;
    primitive: StrategyNormPrimitive;
  } | null>(null);
  const [pane2Height, setPane2Height] = useState<number | null>(null);

  const hasThreePanes =
    candles.length > 0 &&
    showIndexNorm &&
    ((showNorm50 && indicators.norm50.length > 0) ||
      (showNorm200 && indicators.norm200.length > 0) ||
      (showNorm1000 && indicators.norm1000.length > 0)) &&
    showMaSpeed &&
    ((showMaSpeed50 && indicators.maSpeed[50].length > 0) ||
      (showMaSpeed200 && indicators.maSpeed[200].length > 0) ||
      (showMaSpeed1000 && indicators.maSpeed[1000].length > 0));

  const { candleByIsoDate, isoDateByTime } = useMemo(() => {
    const byIso = new Map<string, Candle>();
    const toTime = new Map<number, Time>();
    for (const c of candles) {
      const iso = epochSecondsToIsoDate(c.time);
      byIso.set(iso, c);
      toTime.set(c.time, iso as Time);
    }
    return { candleByIsoDate: byIso, isoDateByTime: toTime };
  }, [candles]);

  const strategyEventsByIso = useMemo(() => {
    const map = new Map<string, StrategyChartEvent[]>();
    if (!strategySimulation || strategySimulation.symbol !== symbol) {
      return map;
    }
    for (const evt of strategySimulation.events) {
      const existing = map.get(evt.isoDate);
      if (existing) {
        existing.push(evt);
      } else {
        map.set(evt.isoDate, [evt]);
      }
    }
    return map;
  }, [strategySimulation, symbol]);

  const candleByIsoDateRef = useRef(candleByIsoDate);
  const indicatorLookupRef = useRef(indicators.lookup);
  const normBandStatsRef = useRef(indicators.normBandStats);
  const maSpeedByTimeRef = useRef(indicators.maSpeedByTime);
  const maSpeedAveragesRef = useRef(maSpeedAverages);
  const heikinAshiByTimeRef = useRef(indicators.heikinAshiByTime);
  const onCrosshairRef = useRef(onCrosshairChange);
  const intervalRef = useRef<Interval>(interval);
  const priceScaleModeRef = useRef<PriceScaleModeOption>(priceScaleMode);
  const normStdDevRef = useRef<StdDevOption>(normStdDev);
  const hasThreePanesRef = useRef(hasThreePanes);
  const strategyEnabledRef = useRef(strategyEnabled);
  const strategySimulationRef = useRef(strategySimulation);
  const strategyLayersRef = useRef(strategyLayers);
  const activeCohortIdRef = useRef(activeCohortId);
  const strategyEventsByIsoRef = useRef(strategyEventsByIso);
  const onSelectCohortRef = useRef(onSelectCohort);
  const onInspectBarEventsRef = useRef(onInspectBarEvents);
  const lastDatasetKeyRef = useRef<string | null>(null);
  const savedLogicalRangeRef = useRef<LogicalRange | null>(null);
  const lastFitAllTickRef = useRef(fitAllTick);

  normStdDevRef.current = normStdDev;
  maSpeedAveragesRef.current = maSpeedAverages;
  hasThreePanesRef.current = hasThreePanes;

  useLayoutEffect(() => {
    candleByIsoDateRef.current = candleByIsoDate;
    indicatorLookupRef.current = indicators.lookup;
    normBandStatsRef.current = indicators.normBandStats;
    maSpeedByTimeRef.current = indicators.maSpeedByTime;
    maSpeedAveragesRef.current = maSpeedAverages;
    heikinAshiByTimeRef.current = indicators.heikinAshiByTime;
    onCrosshairRef.current = onCrosshairChange;
    intervalRef.current = interval;
    priceScaleModeRef.current = priceScaleMode;
    strategyEnabledRef.current = strategyEnabled;
    strategySimulationRef.current = strategySimulation;
    strategyLayersRef.current = strategyLayers;
    activeCohortIdRef.current = activeCohortId;
    strategyEventsByIsoRef.current = strategyEventsByIso;
    onSelectCohortRef.current = onSelectCohort;
    onInspectBarEventsRef.current = onInspectBarEvents;
  }, [
    candleByIsoDate,
    indicators.lookup,
    indicators.normBandStats,
    indicators.maSpeedByTime,
    maSpeedAverages,
    indicators.heikinAshiByTime,
    onCrosshairChange,
    interval,
    priceScaleMode,
    strategyEnabled,
    strategySimulation,
    strategyLayers,
    activeCohortId,
    strategyEventsByIso,
    onSelectCohort,
    onInspectBarEvents,
  ]);

  // Create chart instance once per mount
  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const chart = createChart(container, {
      width: container.clientWidth || 640,
      height: container.clientHeight || 400,
      ...getBaseChartOptions(theme, intervalRef),
    });
    chartRef.current = chart;

    chart.panes()[0]?.setPreserveEmptyPane(true);
    chart.priceScale("right", 0).applyOptions({
      mode: priceScaleMode === "log" ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal,
    });

    const handleCrosshairMove = (param: MouseEventParams<Time>) => {
      const t = param.time;
      if (t === undefined) {
        onCrosshairRef.current(null);
        onInspectBarEventsRef.current?.(null, [], false);
        return;
      }
      const iso = timeToIsoDate(t);
      if (!iso) {
        onCrosshairRef.current(null);
        onInspectBarEventsRef.current?.(null, [], false);
        return;
      }
      const bar = candleByIsoDateRef.current.get(iso);
      if (!bar) {
        onCrosshairRef.current(null);
        onInspectBarEventsRef.current?.(null, [], false);
        return;
      }
      if (strategyEnabledRef.current && intervalRef.current === "1D") {
        const barEvents = strategyEventsByIsoRef.current.get(iso) ?? [];
        onInspectBarEventsRef.current?.(iso, barEvents, false);
      }
      const ind = indicatorLookupRef.current.get(bar.time);
      const haPoint = heikinAshiByTimeRef.current.get(bar.time);
      const bandStats = normBandStatsRef.current;
      const speedByTime = maSpeedByTimeRef.current;
      const speedAvgs = maSpeedAveragesRef.current;
      onCrosshairRef.current({
        time: bar.time,
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
        volume: bar.volume,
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
        norm50Z: bandStats[50].byTime.get(bar.time)?.zScore ?? null,
        norm200Z: bandStats[200].byTime.get(bar.time)?.zScore ?? null,
        norm1000Z: bandStats[1000].byTime.get(bar.time)?.zScore ?? null,
        maSpeed50: speedByTime[50].get(bar.time) ?? null,
        maSpeed200: speedByTime[200].get(bar.time) ?? null,
        maSpeed1000: speedByTime[1000].get(bar.time) ?? null,
        maSpeedAvg50: speedAvgs?.[50].byTime.get(bar.time) ?? null,
        maSpeedAvg200: speedAvgs?.[200].byTime.get(bar.time) ?? null,
        maSpeedAvg1000: speedAvgs?.[1000].byTime.get(bar.time) ?? null,
      });
    };

    const handleChartClick = (param: MouseEventParams<Time>) => {
      if (!strategyEnabledRef.current || intervalRef.current !== "1D") {
        return;
      }
      const iso = param.time !== undefined ? timeToIsoDate(param.time) : null;
      const barEvents = iso ? strategyEventsByIsoRef.current.get(iso) ?? [] : [];
      if (!iso || barEvents.length === 0) {
        onSelectCohortRef.current?.(null);
        onInspectBarEventsRef.current?.(null, [], false);
        return;
      }
      onInspectBarEventsRef.current?.(iso, barEvents, true);
      if (barEvents.length === 1) {
        onSelectCohortRef.current?.(barEvents[0].cohortId);
      }
    };

    chart.subscribeCrosshairMove(handleCrosshairMove);
    chart.subscribeClick?.(handleChartClick);

    const syncPane2Height = () => {
      if (!hasThreePanesRef.current) return;
      const panes = chart.panes();
      if (panes.length < 3) return;
      const raw = panes[2]?.getHeight?.();
      if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
        const rounded = Math.round(raw);
        setPane2Height((prev) => (prev === rounded ? prev : rounded));
      }
    };

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) {
        chart.applyOptions({ width: Math.floor(width), height: Math.floor(height) });
        syncPane2Height();
      }
    });
    observer.observe(container);
    container.addEventListener("pointerup", syncPane2Height);

    return () => {
      container.removeEventListener("pointerup", syncPane2Height);
      chart.unsubscribeCrosshairMove?.(handleCrosshairMove);
      chart.unsubscribeClick?.(handleChartClick);
      observer.disconnect();
      chart.remove();
      chartRef.current = null;
      lastDatasetKeyRef.current = null;
      savedLogicalRangeRef.current = null;
    };
    // Theme and priceScaleMode updates are handled reactively below without recreating chart
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update theme, localization, and Pane 0 Lin/Log scale without leaking Log into sub-panes
  useLayoutEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.applyOptions(getBaseChartOptions(theme, intervalRef));
    chart.priceScale("right", 0).applyOptions({
      mode: priceScaleMode === "log" ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal,
    });
    const panes = chart.panes();
    for (let idx = 1; idx < panes.length; idx++) {
      chart.priceScale("right", idx).applyOptions({
        mode: PriceScaleMode.Normal,
        borderColor: theme === "dark" ? "#243047" : "#cbd5e1",
      });
    }
  }, [theme, priceScaleMode, interval]);

  // Fit full asset history immediately when user clicks "All"
  useLayoutEffect(() => {
    if (fitAllTick === lastFitAllTickRef.current) return;
    lastFitAllTickRef.current = fitAllTick;
    const chart = chartRef.current;
    if (!chart || candles.length === 0) return;

    const width = containerRef.current?.clientWidth || 800;
    const minBarSpacing = computeMinBarSpacing(width, candles.length);
    chart.timeScale().applyOptions({ minBarSpacing });
    chart.timeScale().fitContent();
  }, [fitAllTick, candles.length]);

  // Rebuild series only when dataset, chartType, decimals, or overlay toggles change
  useLayoutEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    const containerHeight = containerRef.current?.clientHeight;
    if (containerHeight && containerHeight > 0) {
      chart.applyOptions({ height: Math.floor(containerHeight) });
    }

    const activeSeries: ISeriesApi<"Candlestick" | "Line" | "Histogram">[] = [];
    const datasetKey = `${symbol}:${interval}`;
    const isNewDataset = lastDatasetKeyRef.current !== datasetKey;

    const normPrimitives: Array<{
      period: NormPeriod;
      series: ISeriesApi<"Line">;
      primitive: RollingBandPrimitive;
      color: string;
    }> = [];
    const maSpeedAvgEntries: Array<{
      period: NormPeriod;
      series: ISeriesApi<"Line">;
      lastAppliedPoints: readonly LinePoint[];
    }> = [];

    if (candles.length > 0) {
      const containerWidth = containerRef.current?.clientWidth || 800;
      const minBarSpacing = computeMinBarSpacing(containerWidth, candles.length);
      chart.timeScale().applyOptions({ minBarSpacing });

      const minMove = Number(Math.pow(10, -decimals).toFixed(decimals));
      const priceFormat = {
        type: "price" as const,
        precision: decimals,
        minMove,
      };
      const toChartTime = (epochSeconds: number): Time =>
        isoDateByTime.get(epochSeconds) ?? (epochSecondsToIsoDate(epochSeconds) as Time);

      if (showVolume) {
        const volSeries = chart.addSeries(
          HistogramSeries,
          {
            priceFormat: { type: "volume" },
            priceScaleId: "",
          },
          0
        );
        volSeries.priceScale().applyOptions({
          scaleMargins: { top: 0.8, bottom: 0 },
        });
        volSeries.setData(
          candles.map((c) => ({
            time: toChartTime(c.time),
            value: c.volume,
            color:
              c.close >= c.open ? "rgba(16, 185, 129, 0.28)" : "rgba(239, 68, 68, 0.28)",
          }))
        );
        activeSeries.push(volSeries);
      }

      let primarySeries: ISeriesApi<"Candlestick" | "Line"> | null = null;
      if (chartType === "candlestick" || chartType === "heikinAshi") {
        const candleSeries = chart.addSeries(
          CandlestickSeries,
          {
            upColor: "#10b981",
            downColor: "#ef4444",
            borderVisible: false,
            wickUpColor: "#10b981",
            wickDownColor: "#ef4444",
            priceFormat,
          },
          0
        );
        const bars = chartType === "heikinAshi" ? indicators.heikinAshi : candles;
        candleSeries.setData(
          bars.map((c) => ({
            time: toChartTime(c.time),
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
          }))
        );
        activeSeries.push(candleSeries);
        primarySeries = candleSeries;
      } else {
        const lineSeries = chart.addSeries(
          LineSeries,
          {
            color: theme === "dark" ? "#3b82f6" : "#2563eb",
            lineWidth: 2,
            priceFormat,
          },
          0
        );
        lineSeries.setData(
          candles.map((c) => ({
            time: toChartTime(c.time),
            value: c.close,
          }))
        );
        activeSeries.push(lineSeries);
        primarySeries = lineSeries;
      }
      primarySeriesRef.current = primarySeries;

      const addPriceMaOverlay = (
        points: readonly LinePoint[],
        color: string,
        lineWidth: 1 | 2
      ) => {
        if (points.length === 0) return;
        const maSeries = chart.addSeries(
          LineSeries,
          {
            color,
            lineWidth,
            priceLineVisible: false,
            lastValueVisible: false,
          },
          0
        );
        maSeries.setData(
          points.map((p) => ({
            time: toChartTime(p.time),
            value: p.value,
          }))
        );
        activeSeries.push(maSeries);
      };

      if (showSma20) {
        addPriceMaOverlay(indicators.sma20, theme === "dark" ? "#38bdf8" : "#0284c7", 1);
      }
      if (showEma50) {
        addPriceMaOverlay(indicators.ema50, theme === "dark" ? "#f59e0b" : "#d97706", 1);
      }
      if (showSma200) {
        addPriceMaOverlay(indicators.sma200, theme === "dark" ? "#a78bfa" : "#7c3aed", 2);
      }
      if (showSma1000) {
        addPriceMaOverlay(indicators.sma1000, theme === "dark" ? "#f472b6" : "#db2777", 2);
      }

      if (
        strategyEnabled &&
        interval === "1D" &&
        strategyLayers.showMaStack &&
        strategySimulation?.strategyId === "ha_ma_1m" &&
        strategySimulation.symbol === symbol &&
        strategySimulation.maStackOverlay
      ) {
        const stack = strategySimulation.maStackOverlay;
        addPriceMaOverlay(stack.sma21, theme === "dark" ? "#38bdf8" : "#0284c7", 1);
        addPriceMaOverlay(stack.sma50, theme === "dark" ? "#f59e0b" : "#d97706", 1);
        addPriceMaOverlay(stack.sma100, theme === "dark" ? "#a855f7" : "#7e22ce", 1);
        addPriceMaOverlay(stack.sma200, theme === "dark" ? "#f43f5e" : "#be123c", 2);
      }

      // Synced Index Normalization Sub-Pane (Pane 1, always Linear)
      let hasRenderedNormPane = false;
      if (showIndexNorm) {
        const normConfigs: ReadonlyArray<{
          period: NormPeriod;
          enabled: boolean;
          points: readonly LinePoint[];
          color: string;
        }> = [
          {
            period: 50,
            enabled: showNorm50,
            points: indicators.norm50,
            color: theme === "dark" ? "#2dd4bf" : "#0d9488",
          },
          {
            period: 200,
            enabled: showNorm200,
            points: indicators.norm200,
            color: theme === "dark" ? "#fb923c" : "#ea580c",
          },
          {
            period: 1000,
            enabled: showNorm1000,
            points: indicators.norm1000,
            color: theme === "dark" ? "#818cf8" : "#4f46e5",
          },
        ];

        const activeNormSeriesList = normConfigs.filter(
          (item) => item.enabled && item.points.length > 0
        );

        if (activeNormSeriesList.length > 0) {
          hasRenderedNormPane = true;
          const multiSeries = activeNormSeriesList.length >= 2;
          let baselineAttached = false;
          for (const item of activeNormSeriesList) {
            const normSeries = chart.addSeries(
              LineSeries,
              {
                color: item.color,
                lineWidth: 2,
                priceFormat: {
                  type: "price",
                  precision: 3,
                  minMove: 0.001,
                },
                priceLineVisible: false,
                lastValueVisible: true,
              },
              1
            );
            normSeries.setData(
              item.points.map((p) => ({
                time: toChartTime(p.time),
                value: p.value,
              }))
            );
            const bandPoints = materializeBandPoints(
              indicators.normBandStats[item.period],
              normStdDevRef.current
            );
            const bandPrimitive = new RollingBandPrimitive({
              points: bandPoints,
              color: item.color,
              multiSeries,
              theme,
            });
            normSeries.attachPrimitive?.(bandPrimitive);
            normPrimitives.push({
              period: item.period,
              series: normSeries,
              primitive: bandPrimitive,
              color: item.color,
            });

            if (item.period === 200) {
              norm200SeriesRef.current = normSeries;
            }

            if (!baselineAttached) {
              normSeries.createPriceLine({
                price: 1,
                color: "#64748b",
                lineWidth: 1,
                lineStyle: LineStyle.Dashed,
                axisLabelVisible: true,
                title: "1.000",
              });
              baselineAttached = true;
            }
            activeSeries.push(normSeries);
          }

          chart.priceScale("right", 1).applyOptions({
            mode: PriceScaleMode.Normal,
            borderColor: theme === "dark" ? "#243047" : "#cbd5e1",
          });
        }
      }

      normPrimitivesRef.current = normPrimitives;

      // Synced MA Speed Sub-Pane (below Idx Norm when active, always Linear)
      if (showMaSpeed) {
        const speedConfigs: ReadonlyArray<{
          period: NormPeriod;
          enabled: boolean;
          speedPoints: readonly LinePoint[];
          color: string;
        }> = [
          {
            period: 50,
            enabled: showMaSpeed50,
            speedPoints: indicators.maSpeed[50],
            color: theme === "dark" ? "#2dd4bf" : "#0d9488",
          },
          {
            period: 200,
            enabled: showMaSpeed200,
            speedPoints: indicators.maSpeed[200],
            color: theme === "dark" ? "#fb923c" : "#ea580c",
          },
          {
            period: 1000,
            enabled: showMaSpeed1000,
            speedPoints: indicators.maSpeed[1000],
            color: theme === "dark" ? "#818cf8" : "#4f46e5",
          },
        ];

        const activeSpeedSeriesList = speedConfigs.filter(
          (item) => item.enabled && item.speedPoints.length > 0
        );

        if (activeSpeedSeriesList.length > 0) {
          const speedPaneIndex = hasRenderedNormPane ? 2 : 1;
          const speedPrecision = Math.min(8, Math.max(1, decimals + 1));
          const speedMinMove = Number(
            Math.pow(10, -speedPrecision).toFixed(speedPrecision)
          );
          const speedPriceFormat = {
            type: "price" as const,
            precision: speedPrecision,
            minMove: speedMinMove,
          };
          let speedBaselineAttached = false;

          for (const item of activeSpeedSeriesList) {
            const avgPoints = maSpeedAveragesRef.current?.[item.period].points ?? [];
            const avgSeries = chart.addSeries(
              LineSeries,
              {
                color: item.color,
                lineWidth: 1,
                lineStyle: LineStyle.Dashed,
                priceFormat: speedPriceFormat,
                priceLineVisible: false,
                lastValueVisible: false,
              },
              speedPaneIndex
            );
            avgSeries.setData(
              avgPoints.map((p) => ({
                time: toChartTime(p.time),
                value: p.value,
              }))
            );
            maSpeedAvgEntries.push({
              period: item.period,
              series: avgSeries,
              lastAppliedPoints: avgPoints,
            });
            activeSeries.push(avgSeries);

            const speedSeries = chart.addSeries(
              LineSeries,
              {
                color: item.color,
                lineWidth: 2,
                priceFormat: speedPriceFormat,
                priceLineVisible: false,
                lastValueVisible: true,
              },
              speedPaneIndex
            );
            speedSeries.setData(
              item.speedPoints.map((p) => ({
                time: toChartTime(p.time),
                value: p.value,
              }))
            );
            if (!speedBaselineAttached) {
              speedSeries.createPriceLine({
                price: 0,
                color: "#64748b",
                lineWidth: 1,
                lineStyle: LineStyle.Dashed,
                axisLabelVisible: true,
                title: "0",
              });
              speedBaselineAttached = true;
            }
            activeSeries.push(speedSeries);
          }

          chart.priceScale("right", speedPaneIndex).applyOptions({
            mode: PriceScaleMode.Normal,
            borderColor: theme === "dark" ? "#243047" : "#cbd5e1",
          });
        }
      }

      maSpeedAvgSeriesRef.current = maSpeedAvgEntries;

      const panes = chart.panes();
      if (panes.length >= 3) {
        panes[0]?.setStretchFactor(3);
        panes[1]?.setStretchFactor(1);
        panes[2]?.setStretchFactor(1);
      } else if (panes.length === 2) {
        panes[0]?.setStretchFactor(3);
        panes[1]?.setStretchFactor(1);
      } else if (panes.length === 1) {
        panes[0]?.setStretchFactor(1);
      }
      const nextP2H = panes.length >= 3 ? panes[2]?.getHeight?.() : null;
      const resolvedP2H =
        typeof nextP2H === "number" && Number.isFinite(nextP2H) && nextP2H > 0
          ? Math.round(nextP2H)
          : null;
      setPane2Height((prev) => (prev === resolvedP2H ? prev : resolvedP2H));

      chart.priceScale("right", 0).applyOptions({
        mode:
          priceScaleModeRef.current === "log"
            ? PriceScaleMode.Logarithmic
            : PriceScaleMode.Normal,
      });

      if (isNewDataset || !savedLogicalRangeRef.current) {
        lastDatasetKeyRef.current = datasetKey;
        if (DENSE_INITIAL_WINDOW_INTERVALS.has(interval) && candles.length > INITIAL_BAR_WINDOW) {
          chart.timeScale().setVisibleLogicalRange({
            from: candles.length - INITIAL_BAR_WINDOW,
            to: candles.length - 1 + 4,
          });
        } else {
          chart.timeScale().fitContent();
        }
      } else {
        chart.timeScale().setVisibleLogicalRange(savedLogicalRangeRef.current);
      }
    } else {
      normPrimitivesRef.current = [];
      maSpeedAvgSeriesRef.current = [];
      primarySeriesRef.current = null;
      norm200SeriesRef.current = null;
    }

    return () => {
      try {
        savedLogicalRangeRef.current = chart.timeScale().getVisibleLogicalRange();
      } catch {
        savedLogicalRangeRef.current = null;
      }
      primarySeriesRef.current = null;
      norm200SeriesRef.current = null;
      if (strategyPricePrimitiveRef.current) {
        try {
          strategyPricePrimitiveRef.current.series.detachPrimitive?.(
            strategyPricePrimitiveRef.current.primitive
          );
        } catch {
          // Series or chart may already be disposed on unmount
        }
        strategyPricePrimitiveRef.current = null;
      }
      if (strategyNormPrimitiveRef.current) {
        try {
          strategyNormPrimitiveRef.current.series.detachPrimitive?.(
            strategyNormPrimitiveRef.current.primitive
          );
        } catch {
          // Series or chart may already be disposed on unmount
        }
        strategyNormPrimitiveRef.current = null;
      }
      for (const item of normPrimitives) {
        try {
          item.series.detachPrimitive?.(item.primitive);
        } catch {
          // Series or chart may already be disposed on unmount
        }
      }
      normPrimitivesRef.current = [];
      maSpeedAvgSeriesRef.current = [];
      for (let i = activeSeries.length - 1; i >= 0; i--) {
        try {
          chart.removeSeries(activeSeries[i]);
        } catch {
          // Chart may already be disposed on unmount
        }
      }
      try {
        while (chart.panes().length > 1) {
          chart.removePane(chart.panes().length - 1);
        }
      } catch {
        // Ignore if chart is disposed or pane was auto-removed
      }
    };
  }, [
    symbol,
    interval,
    candles,
    isoDateByTime,
    indicators,
    chartType,
    decimals,
    showVolume,
    showSma20,
    showEma50,
    showSma200,
    showSma1000,
    showIndexNorm,
    showNorm50,
    showNorm200,
    showNorm1000,
    showMaSpeed,
    showMaSpeed50,
    showMaSpeed200,
    showMaSpeed1000,
    theme,
  ]);

  // Update attached band primitives in-place when σ changes without rebuilding series or altering zoom
  useLayoutEffect(() => {
    const active = normPrimitivesRef.current;
    if (active.length === 0) return;
    const multiSeries = active.length >= 2;
    for (const item of active) {
      const bandPoints = materializeBandPoints(
        indicators.normBandStats[item.period],
        normStdDev
      );
      item.primitive.update({
        points: bandPoints,
        color: item.color,
        multiSeries,
        theme,
      });
    }
  }, [normStdDev, indicators, theme]);

  // Update MA Speed average series in-place when K changes without rebuilding series or altering zoom
  useLayoutEffect(() => {
    const active = maSpeedAvgSeriesRef.current;
    if (active.length === 0 || !maSpeedAverages) return;
    for (const item of active) {
      const nextPoints = maSpeedAverages[item.period].points;
      if (item.lastAppliedPoints === nextPoints) continue;
      item.lastAppliedPoints = nextPoints;
      item.series.setData(
        nextPoints.map((p) => ({
          time: isoDateByTime.get(p.time) ?? (epochSecondsToIsoDate(p.time) as Time),
          value: p.value,
        }))
      );
    }
  }, [maSpeedAverages, isoDateByTime]);

  // Attach and update strategy primitives only when strategyEnabled is true
  useLayoutEffect(() => {
    const detachStrategyPrimitives = () => {
      if (strategyPricePrimitiveRef.current) {
        try {
          strategyPricePrimitiveRef.current.series.detachPrimitive?.(
            strategyPricePrimitiveRef.current.primitive
          );
        } catch {
          // Series may already be disposed
        }
        strategyPricePrimitiveRef.current = null;
      }
      if (strategyNormPrimitiveRef.current) {
        try {
          strategyNormPrimitiveRef.current.series.detachPrimitive?.(
            strategyNormPrimitiveRef.current.primitive
          );
        } catch {
          // Series may already be disposed
        }
        strategyNormPrimitiveRef.current = null;
      }
    };

    if (!strategyEnabled) {
      detachStrategyPrimitives();
      return;
    }

    const effectiveSim =
      interval === "1D" &&
      strategySimulation &&
      strategySimulation.symbol === symbol &&
      !strategySimulation.insufficientHistory
        ? strategySimulation
        : null;

    const primarySeries = primarySeriesRef.current;
    if (primarySeries) {
      const nextPriceOpts = {
        enabled: Boolean(effectiveSim),
        cohorts: effectiveSim?.cohorts ?? [],
        events: effectiveSim?.events ?? [],
        candles,
        isoDateByTime,
        lastClosedIsoDate: effectiveSim?.status.lastClosedIsoDate ?? null,
        activeCohortId,
        layers: strategyLayers,
        theme,
      };
      if (strategyPricePrimitiveRef.current?.series === primarySeries) {
        strategyPricePrimitiveRef.current.primitive.update(nextPriceOpts);
      } else {
        if (strategyPricePrimitiveRef.current) {
          try {
            strategyPricePrimitiveRef.current.series.detachPrimitive?.(
              strategyPricePrimitiveRef.current.primitive
            );
          } catch {
            // Ignore disposed series
          }
        }
        const pricePrimitive = new StrategyPricePrimitive(nextPriceOpts);
        primarySeries.attachPrimitive?.(pricePrimitive);
        strategyPricePrimitiveRef.current = {
          series: primarySeries,
          primitive: pricePrimitive,
        };
      }
    }

    const norm200Series = norm200SeriesRef.current;
    if (norm200Series && showIndexNorm && showNorm200) {
      const nextNormOpts = {
        enabled: Boolean(effectiveSim),
        crossovers: effectiveSim?.normCrossovers ?? [],
        isoDateByTime,
        theme,
      };
      if (strategyNormPrimitiveRef.current?.series === norm200Series) {
        strategyNormPrimitiveRef.current.primitive.update(nextNormOpts);
      } else {
        if (strategyNormPrimitiveRef.current) {
          try {
            strategyNormPrimitiveRef.current.series.detachPrimitive?.(
              strategyNormPrimitiveRef.current.primitive
            );
          } catch {
            // Ignore disposed series
          }
        }
        const normPrimitive = new StrategyNormPrimitive(nextNormOpts);
        norm200Series.attachPrimitive?.(normPrimitive);
        strategyNormPrimitiveRef.current = {
          series: norm200Series,
          primitive: normPrimitive,
        };
      }
    } else if (strategyNormPrimitiveRef.current) {
      try {
        strategyNormPrimitiveRef.current.series.detachPrimitive?.(
          strategyNormPrimitiveRef.current.primitive
        );
      } catch {
        // Ignore disposed series
      }
      strategyNormPrimitiveRef.current = null;
    }
  }, [
    strategyEnabled,
    interval,
    symbol,
    strategySimulation,
    strategyLayers,
    activeCohortId,
    candles,
    isoDateByTime,
    showIndexNorm,
    showNorm50,
    showNorm200,
    showNorm1000,
    showMaSpeed,
    showMaSpeed50,
    showMaSpeed200,
    showMaSpeed1000,
    showVolume,
    showSma20,
    showEma50,
    showSma200,
    showSma1000,
    decimals,
    chartType,
    theme,
    strategyEnabled,
    strategySimulation,
    strategyLayers.showMaStack,
  ]);

  // Pan/zoom viewport to a selected cohort when requested from Trade Ledger
  useLayoutEffect(() => {
    if (!focusCohortRequest || interval !== "1D" || candles.length === 0) {
      return;
    }
    if (!strategySimulation || strategySimulation.symbol !== symbol) {
      return;
    }
    const cohort = strategySimulation.cohorts.find(
      (c) => c.id === focusCohortRequest.cohortId
    );
    const chart = chartRef.current;
    if (!cohort || !chart) return;

    const from = Math.max(0, cohort.entryBarIndex - 15);
    const endIdx = cohort.exitBarIndex ?? candles.length - 1;
    const to = Math.min(candles.length - 1 + 4, endIdx + 15);
    chart.timeScale().setVisibleLogicalRange({ from, to });
  }, [focusCohortRequest, interval, symbol, candles.length, strategySimulation]);

  const showRegimePill =
    strategyEnabled &&
    strategySimulation?.strategyId === "norm200_1s" &&
    showIndexNorm &&
    showNorm200 &&
    strategySimulation.symbol === symbol &&
    !strategySimulation.insufficientHistory;

  const showHaMaPill =
    strategyEnabled &&
    strategySimulation?.strategyId === "ha_ma_1m" &&
    interval === "1D" &&
    strategySimulation.symbol === symbol &&
    !strategySimulation.insufficientHistory &&
    Boolean(strategySimulation.status.haMaContext);

  const haMaCtx = showHaMaPill ? strategySimulation?.status.haMaContext : undefined;

  return (
    <div className="relative w-full h-full">
      <div ref={containerRef} data-testid="market-chart-canvas" className="w-full h-full touch-pan-y" />
      {showRegimePill && strategySimulation && (
        <div
          data-testid="norm200-regime-badge"
          data-three-panes={hasThreePanes ? "true" : "false"}
          style={
            hasThreePanes
              ? {
                  bottom:
                    pane2Height !== null && pane2Height > 0
                      ? `${pane2Height + 32}px`
                      : "calc(20% + 2rem)",
                }
              : undefined
          }
          className={`pointer-events-none absolute ${
            hasThreePanes ? "" : "bottom-8"
          } left-2.5 z-10 inline-flex items-center gap-1.5 px-2 py-0.5 rounded border border-cyan-500/40 bg-white/90 dark:bg-[#131b2b]/90 text-[10px] font-mono text-cyan-800 dark:text-cyan-200 shadow-sm`}
        >
          <span className="w-1.5 h-1.5 rounded-full bg-cyan-500" aria-hidden="true" />
          <span>Norm200 Regime: {strategySimulation.status.label}</span>
        </div>
      )}
      {showHaMaPill && strategySimulation && haMaCtx && (
        <div
          data-testid="hama-status-badge"
          className="pointer-events-none absolute bottom-8 left-2.5 z-10 inline-flex items-center gap-2 px-2.5 py-0.5 rounded border border-amber-500/40 bg-white/90 dark:bg-[#131b2b]/90 text-[10px] font-mono text-slate-800 dark:text-slate-100 shadow-sm"
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              haMaCtx.monthlyHaColor === "green"
                ? "bg-emerald-500"
                : haMaCtx.monthlyHaColor === "red"
                  ? "bg-rose-500"
                  : "bg-slate-400"
            }`}
            aria-hidden="true"
          />
          <span>
            1M HA:{" "}
            {haMaCtx.monthlyHaColor === "green"
              ? "Green"
              : haMaCtx.monthlyHaColor === "red"
                ? "Red"
                : "Neutral"}
            {haMaCtx.flippedGreen ? " (Flip ▲)" : haMaCtx.flippedRed ? " (Flip ▼)" : ""}
          </span>
          <span className="text-slate-400">·</span>
          <span>MA {haMaCtx.maAbove200Count}/3 &gt; 200</span>
          <span className="text-slate-400">·</span>
          <span>{strategySimulation.status.label}</span>
        </div>
      )}
    </div>
  );
}
