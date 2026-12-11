import { useEffect, useMemo, useRef } from "react";
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  PriceScaleMode,
  TickMarkType,
  createChart,
  isBusinessDay,
  type IChartApi,
  type ISeriesApi,
  type LogicalRange,
  type Time,
} from "lightweight-charts";
import type {
  Candle,
  ChartType,
  CrosshairReadout,
  Interval,
  PriceScaleModeOption,
  ThemeMode,
} from "../types/market";
import {
  epochSecondsToIsoDate,
  formatUtcTimestamp,
  isoDateToEpochSeconds,
} from "../utils/format";
import type { ComputedIndicators } from "../utils/indicators";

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
  onCrosshairChange: (readout: CrosshairReadout | null) => void;
}

const MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const DENSE_INITIAL_WINDOW_INTERVALS = new Set<Interval>(["1D", "1W", "2W"]);
const INITIAL_BAR_WINDOW = 250;

function timeToIsoDate(time: Time): string | null {
  if (typeof time === "string") {
    return time;
  }
  if (typeof time === "number") {
    return epochSecondsToIsoDate(time);
  }
  if (isBusinessDay(time)) {
    const year = String(time.year).padStart(4, "0");
    const month = String(time.month).padStart(2, "0");
    const day = String(time.day).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }
  return null;
}

function formatAxisTickMark(time: Time, tickMarkType: TickMarkType): string | null {
  const iso = timeToIsoDate(time);
  if (!iso) return null;
  const [yStr, mStr, dStr] = iso.split("-");
  const year = Number(yStr);
  const monthIdx = Number(mStr) - 1;
  const day = dStr ?? "01";
  const mon = MONTHS_SHORT[monthIdx] ?? "Jan";

  if (tickMarkType === TickMarkType.Year) {
    return String(year);
  }
  if (tickMarkType === TickMarkType.Month) {
    // 8 chars max recommended by lightweight-charts; preserves 4-digit year for pre-1970 clarity
    return `${mon} ${year}`;
  }
  if (tickMarkType === TickMarkType.DayOfMonth) {
    return `${mon} ${day}`;
  }
  return null;
}

function getChartOptions(
  theme: ThemeMode,
  priceScaleMode: PriceScaleModeOption,
  intervalRef: { current: Interval }
) {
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
      mode: priceScaleMode === "log" ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal,
    },
    timeScale: {
      borderColor: isDark ? "#243047" : "#cbd5e1",
      timeVisible: false,
      secondsVisible: false,
      tickMarkFormatter: (time: Time, tickMarkType: TickMarkType) =>
        formatAxisTickMark(time, tickMarkType),
    },
    localization: {
      dateFormat: "dd MMM yyyy",
      timeFormatter: (time: Time) => {
        const iso = timeToIsoDate(time);
        if (!iso) return "";
        return formatUtcTimestamp(isoDateToEpochSeconds(iso), intervalRef.current);
      },
    },
    crosshair: {
      mode: CrosshairMode.Normal,
    },
  };
}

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
  onCrosshairChange,
}: MarketChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);

  const candleByIsoDate = useMemo(() => {
    const map = new Map<string, Candle>();
    for (const c of candles) {
      map.set(epochSecondsToIsoDate(c.time), c);
    }
    return map;
  }, [candles]);

  const candleByIsoDateRef = useRef(candleByIsoDate);
  const indicatorLookupRef = useRef(indicators.lookup);
  const onCrosshairRef = useRef(onCrosshairChange);
  const intervalRef = useRef<Interval>(interval);
  const lastDatasetKeyRef = useRef<string | null>(null);
  const savedLogicalRangeRef = useRef<LogicalRange | null>(null);
  const lastFitAllTickRef = useRef(fitAllTick);

  useEffect(() => {
    candleByIsoDateRef.current = candleByIsoDate;
    indicatorLookupRef.current = indicators.lookup;
    onCrosshairRef.current = onCrosshairChange;
    intervalRef.current = interval;
  }, [candleByIsoDate, indicators.lookup, onCrosshairChange, interval]);

  // Create chart instance once per mount
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const chart = createChart(container, {
      width: container.clientWidth || 640,
      height: container.clientHeight || 400,
      ...getChartOptions(theme, priceScaleMode, intervalRef),
    });
    chartRef.current = chart;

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
      lastDatasetKeyRef.current = null;
      savedLogicalRangeRef.current = null;
    };
    // Theme and priceScaleMode updates are handled reactively below without recreating chart
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update theme, localization, and price scale mode immediately without rebuilding series
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.applyOptions(getChartOptions(theme, priceScaleMode, intervalRef));
    chart.priceScale("right").applyOptions({
      mode: priceScaleMode === "log" ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal,
    });
  }, [theme, priceScaleMode, interval]);

  // Fit full asset history immediately when user clicks "All"
  useEffect(() => {
    if (fitAllTick === lastFitAllTickRef.current) return;
    lastFitAllTickRef.current = fitAllTick;
    const chart = chartRef.current;
    if (!chart || candles.length === 0) return;

    const width = containerRef.current?.clientWidth || 800;
    const minBarSpacing = Math.min(0.5, Math.max(0.01, (width / candles.length) * 0.75));
    chart.timeScale().applyOptions({ minBarSpacing });
    chart.timeScale().fitContent();
  }, [fitAllTick, candles.length]);

  // Rebuild series only when dataset, chartType, decimals, or overlay toggles change
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    const activeSeries: ISeriesApi<"Candlestick" | "Line" | "Histogram">[] = [];
    const datasetKey = `${symbol}:${interval}`;
    const isNewDataset = lastDatasetKeyRef.current !== datasetKey;

    if (candles.length > 0) {
      const containerWidth = containerRef.current?.clientWidth || 800;
      const minBarSpacing = Math.min(0.5, Math.max(0.01, (containerWidth / candles.length) * 0.75));
      chart.timeScale().applyOptions({ minBarSpacing });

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
            time: epochSecondsToIsoDate(c.time) as Time,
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
            time: epochSecondsToIsoDate(c.time) as Time,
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
            time: epochSecondsToIsoDate(c.time) as Time,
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
          indicators.sma20.map((p) => ({
            time: epochSecondsToIsoDate(p.time) as Time,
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
          indicators.ema50.map((p) => ({
            time: epochSecondsToIsoDate(p.time) as Time,
            value: p.value,
          }))
        );
        activeSeries.push(emaSeries);
      }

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
    }

    return () => {
      try {
        savedLogicalRangeRef.current = chart.timeScale().getVisibleLogicalRange();
      } catch {
        savedLogicalRangeRef.current = null;
      }
      for (const series of activeSeries) {
        try {
          chart.removeSeries(series);
        } catch {
          // Chart may already be disposed on unmount
        }
      }
    };
  }, [
    symbol,
    interval,
    candles,
    indicators,
    chartType,
    decimals,
    showVolume,
    showSma20,
    showEma50,
    theme,
  ]);

  return <div ref={containerRef} data-testid="market-chart-canvas" className="w-full h-full" />;
}
