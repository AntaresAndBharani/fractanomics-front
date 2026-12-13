import { useLayoutEffect, useMemo, useRef } from "react";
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
  type Time,
} from "lightweight-charts";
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
import type { ComputedIndicators, LinePoint } from "../utils/indicators";

interface MarketChartProps {
  symbol: string;
  interval: Interval;
  candles: readonly Candle[];
  indicators: ComputedIndicators;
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
  onCrosshairChange: (readout: CrosshairReadout | null) => void;
}

const DENSE_INITIAL_WINDOW_INTERVALS = new Set<Interval>(["1D", "1W", "2W"]);
const INITIAL_BAR_WINDOW = 250;

export function MarketChart({
  symbol,
  interval,
  candles,
  indicators,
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
  onCrosshairChange,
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

  const candleByIsoDateRef = useRef(candleByIsoDate);
  const indicatorLookupRef = useRef(indicators.lookup);
  const normBandStatsRef = useRef(indicators.normBandStats);
  const heikinAshiByTimeRef = useRef(indicators.heikinAshiByTime);
  const onCrosshairRef = useRef(onCrosshairChange);
  const intervalRef = useRef<Interval>(interval);
  const priceScaleModeRef = useRef<PriceScaleModeOption>(priceScaleMode);
  const normStdDevRef = useRef<StdDevOption>(normStdDev);
  const lastDatasetKeyRef = useRef<string | null>(null);
  const savedLogicalRangeRef = useRef<LogicalRange | null>(null);
  const lastFitAllTickRef = useRef(fitAllTick);

  normStdDevRef.current = normStdDev;

  useLayoutEffect(() => {
    candleByIsoDateRef.current = candleByIsoDate;
    indicatorLookupRef.current = indicators.lookup;
    normBandStatsRef.current = indicators.normBandStats;
    heikinAshiByTimeRef.current = indicators.heikinAshiByTime;
    onCrosshairRef.current = onCrosshairChange;
    intervalRef.current = interval;
    priceScaleModeRef.current = priceScaleMode;
  }, [
    candleByIsoDate,
    indicators.lookup,
    indicators.normBandStats,
    indicators.heikinAshiByTime,
    onCrosshairChange,
    interval,
    priceScaleMode,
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

    chart.subscribeCrosshairMove((param) => {
      const t = param.time;
      if (t === undefined) {
        onCrosshairRef.current(null);
        return;
      }
      const iso = timeToIsoDate(t);
      if (!iso) {
        onCrosshairRef.current(null);
        return;
      }
      const bar = candleByIsoDateRef.current.get(iso);
      if (!bar) {
        onCrosshairRef.current(null);
        return;
      }
      const ind = indicatorLookupRef.current.get(bar.time);
      const haPoint = heikinAshiByTimeRef.current.get(bar.time);
      const bandStats = normBandStatsRef.current;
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
      });
    });

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) {
        chart.applyOptions({ width: Math.floor(width), height: Math.floor(height) });
      }
    });
    observer.observe(container);

    return () => {
      observer.disconnect();
      chart.remove();
      chartRef.current = null;
      lastDatasetKeyRef.current = null;
      savedLogicalRangeRef.current = null;
    };
    // Theme and priceScaleMode updates are handled reactively below without recreating chart
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update theme, localization, and Pane 0 Lin/Log scale without leaking Log into Pane 1
  useLayoutEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.applyOptions(getBaseChartOptions(theme, intervalRef));
    chart.priceScale("right", 0).applyOptions({
      mode: priceScaleMode === "log" ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal,
    });
    if (chart.panes().length > 1) {
      chart.priceScale("right", 1).applyOptions({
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
      }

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

      // Synced Index Normalization Sub-Pane (Pane 1, always Linear)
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

          const panes = chart.panes();
          if (panes.length > 1) {
            panes[0].setStretchFactor(3);
            panes[1].setStretchFactor(1);
          }
        }
      }

      normPrimitivesRef.current = normPrimitives;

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
    }

    return () => {
      try {
        savedLogicalRangeRef.current = chart.timeScale().getVisibleLogicalRange();
      } catch {
        savedLogicalRangeRef.current = null;
      }
      for (const item of normPrimitives) {
        try {
          item.series.detachPrimitive?.(item.primitive);
        } catch {
          // Series or chart may already be disposed on unmount
        }
      }
      normPrimitivesRef.current = [];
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

  return <div ref={containerRef} data-testid="market-chart-canvas" className="w-full h-full" />;
}
