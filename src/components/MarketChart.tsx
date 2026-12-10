import { useEffect, useMemo, useRef } from "react";
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from "lightweight-charts";
import type { Candle, ChartType, CrosshairReadout, ThemeMode } from "../types/market";
import { buildIndicatorMap, calculateEMA, calculateSMA } from "../utils/indicators";

interface MarketChartProps {
  candles: readonly Candle[];
  decimals: number;
  chartType: ChartType;
  theme: ThemeMode;
  showVolume: boolean;
  showSma20: boolean;
  showEma50: boolean;
  onCrosshairChange: (readout: CrosshairReadout | null) => void;
}

function getChartThemeOptions(theme: ThemeMode) {
  const isDark = theme === "dark";
  return {
    layout: {
      background: { type: ColorType.Solid, color: isDark ? "#131b2b" : "#ffffff" },
      textColor: isDark ? "#94a3b8" : "#475569",
    },
    grid: {
      vertLines: { color: isDark ? "#1e293d" : "#e2e8f0" },
      horzLines: { color: isDark ? "#1e293d" : "#e2e8f0" },
    },
    rightPriceScale: {
      borderColor: isDark ? "#243047" : "#cbd5e1",
    },
    timeScale: {
      borderColor: isDark ? "#243047" : "#cbd5e1",
      timeVisible: true,
      secondsVisible: false,
    },
    crosshair: {
      mode: CrosshairMode.Normal,
    },
  };
}

export function MarketChart({
  candles,
  decimals,
  chartType,
  theme,
  showVolume,
  showSma20,
  showEma50,
  onCrosshairChange,
}: MarketChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);

  const indicatorLookup = useMemo(() => buildIndicatorMap(candles), [candles]);
  const candleLookup = useMemo(() => {
    const map = new Map<number, Candle>();
    for (const c of candles) {
      map.set(c.time, c);
    }
    return map;
  }, [candles]);

  const candleLookupRef = useRef(candleLookup);
  const indicatorLookupRef = useRef(indicatorLookup);
  const onCrosshairRef = useRef(onCrosshairChange);

  useEffect(() => {
    candleLookupRef.current = candleLookup;
    indicatorLookupRef.current = indicatorLookup;
    onCrosshairRef.current = onCrosshairChange;
  }, [candleLookup, indicatorLookup, onCrosshairChange]);

  // Create chart instance once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const chart = createChart(container, {
      width: container.clientWidth || 640,
      height: container.clientHeight || 400,
      ...getChartThemeOptions(theme),
    });
    chartRef.current = chart;

    chart.subscribeCrosshairMove((param) => {
      const t = param.time;
      if (typeof t !== "number") {
        onCrosshairRef.current(null);
        return;
      }
      const bar = candleLookupRef.current.get(t);
      if (!bar) {
        onCrosshairRef.current(null);
        return;
      }
      const ind = indicatorLookupRef.current.get(t);
      onCrosshairRef.current({
        time: bar.time,
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
        volume: bar.volume,
        sma20: ind?.sma20 ?? null,
        ema50: ind?.ema50 ?? null,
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
    };
    // Theme updates are handled reactively in the effect below without recreating chart
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update chart palette when theme changes
  useEffect(() => {
    chartRef.current?.applyOptions(getChartThemeOptions(theme));
  }, [theme]);

  // Update series & data cleanly whenever candles, chartType, decimals, or overlays change
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    const activeSeries: ISeriesApi<"Candlestick" | "Line" | "Histogram">[] = [];

    if (candles.length > 0) {
      const minMove = Number(Math.pow(10, -decimals).toFixed(decimals));
      const priceFormat = {
        type: "price" as const,
        precision: decimals,
        minMove,
      };

      if (showVolume) {
        const volSeries = chart.addSeries(HistogramSeries, {
          priceFormat: { type: "volume" },
          priceScaleId: "",
        });
        volSeries.priceScale().applyOptions({
          scaleMargins: { top: 0.8, bottom: 0 },
        });
        volSeries.setData(
          candles.map((c) => ({
            time: c.time as UTCTimestamp,
            value: c.volume,
            color:
              c.close >= c.open ? "rgba(16, 185, 129, 0.28)" : "rgba(239, 68, 68, 0.28)",
          }))
        );
        activeSeries.push(volSeries);
      }

      if (chartType === "candlestick") {
        const candleSeries = chart.addSeries(CandlestickSeries, {
          upColor: "#10b981",
          downColor: "#ef4444",
          borderVisible: false,
          wickUpColor: "#10b981",
          wickDownColor: "#ef4444",
          priceFormat,
        });
        candleSeries.setData(
          candles.map((c) => ({
            time: c.time as UTCTimestamp,
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
          }))
        );
        activeSeries.push(candleSeries);
      } else {
        const lineSeries = chart.addSeries(LineSeries, {
          color: theme === "dark" ? "#3b82f6" : "#2563eb",
          lineWidth: 2,
          priceFormat,
        });
        lineSeries.setData(
          candles.map((c) => ({
            time: c.time as UTCTimestamp,
            value: c.close,
          }))
        );
        activeSeries.push(lineSeries);
      }

      if (showSma20) {
        const smaSeries = chart.addSeries(LineSeries, {
          color: theme === "dark" ? "#38bdf8" : "#0284c7",
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: false,
        });
        smaSeries.setData(
          calculateSMA(candles, 20).map((p) => ({
            time: p.time as UTCTimestamp,
            value: p.value,
          }))
        );
        activeSeries.push(smaSeries);
      }

      if (showEma50) {
        const emaSeries = chart.addSeries(LineSeries, {
          color: theme === "dark" ? "#f59e0b" : "#d97706",
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: false,
        });
        emaSeries.setData(
          calculateEMA(candles, 50).map((p) => ({
            time: p.time as UTCTimestamp,
            value: p.value,
          }))
        );
        activeSeries.push(emaSeries);
      }

      chart.timeScale().fitContent();
    }

    return () => {
      for (const series of activeSeries) {
        try {
          chart.removeSeries(series);
        } catch {
          // Chart may already be disposed on unmount
        }
      }
    };
  }, [candles, chartType, decimals, showVolume, showSma20, showEma50, theme]);

  return <div ref={containerRef} data-testid="market-chart-canvas" className="w-full h-full" />;
}
