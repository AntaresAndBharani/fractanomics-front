import { useEffect, useMemo, useRef } from "react";
import { Activity, Maximize2, Minimize2 } from "lucide-react";
import {
  LineSeries,
  LineStyle,
  PriceScaleMode,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type Time,
} from "lightweight-charts";
import {
  DEFAULT_STD_DEV_OPTION,
  type Interval,
  type NormPeriod,
  type PriceScaleModeOption,
  type StdDevOption,
  type ThemeMode,
} from "../types/market";
import { RollingBandPrimitive } from "../utils/bandPrimitive";
import { hexToRgba, materializeBandPoints } from "../utils/bands";
import {
  computeMinBarSpacing,
  getBaseChartOptions,
  timeToIsoDate,
} from "../utils/chartOptions";
import {
  formatRatioWithDelta,
  getAssetColor,
  getDefaultZoomPreset,
  resolvePresetIsoRange,
  type ChartSyncHandle,
  type ComparatorSyncBus,
  type PeriodComparisonData,
  type ZoomRangePreset,
} from "../utils/comparator";
import {
  formatUtcTimestamp,
  formatZScore,
  isoDateToEpochSeconds,
} from "../utils/format";
import { acquireBodyScrollLock } from "../utils/scrollLock";

interface ComparatorChartProps {
  period: NormPeriod;
  baseSymbol: string;
  selectedAssetCount: number;
  data: PeriodComparisonData;
  sharedUnionIsoDates: readonly string[];
  interval: Interval;
  scale: PriceScaleModeOption;
  stdDev?: StdDevOption;
  theme: ThemeMode;
  loading: boolean;
  hoveredIsoDate: string | null;
  isMaximized: boolean;
  escapeDisabled?: boolean;
  syncBus: ComparatorSyncBus;
  onToggleMaximize: (period: NormPeriod) => void;
  onSwitchDaily: () => void;
  onSelectAllAssets: () => void;
}

const PERIOD_SUBTITLES: Readonly<Record<NormPeriod, string>> = {
  50: "Short-to-medium cycle stretch vs Base • OHLC4 / SMA(OHLC4, 50)",
  200: "Primary trend cycle stretch vs Base • OHLC4 / SMA(OHLC4, 200)",
  1000: "Secular multi-year regime vs Base • OHLC4 / SMA(OHLC4, 1000)",
};

export function ComparatorChart({
  period,
  baseSymbol,
  selectedAssetCount,
  data,
  sharedUnionIsoDates,
  interval,
  scale,
  stdDev = DEFAULT_STD_DEV_OPTION,
  theme,
  loading,
  hoveredIsoDate,
  isMaximized,
  escapeDisabled = false,
  syncBus,
  onToggleMaximize,
  onSwitchDaily,
  onSelectAllAssets,
}: ComparatorChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const activeSeriesRef = useRef<ISeriesApi<"Line">[]>([]);
  const plottedSeriesRef = useRef<
    Array<{ symbol: string; series: ISeriesApi<"Line"> }>
  >([]);
  const plottedPrimitivesRef = useRef<
    Array<{
      symbol: string;
      series: ISeriesApi<"Line">;
      primitive: RollingBandPrimitive;
    }>
  >([]);

  const intervalRef = useRef<Interval>(interval);
  const scaleRef = useRef<PriceScaleModeOption>(scale);
  const stdDevRef = useRef<StdDevOption>(stdDev);
  const escapeDisabledRef = useRef(escapeDisabled);
  const dataRef = useRef<PeriodComparisonData>(data);
  const sharedDatesRef = useRef<readonly string[]>(sharedUnionIsoDates);
  const syncBusRef = useRef<ComparatorSyncBus>(syncBus);
  const plottedSymbolsRef = useRef<string[]>([]);

  stdDevRef.current = stdDev;
  escapeDisabledRef.current = escapeDisabled;

  const expectedProgrammaticRangeRef = useRef<{ from: string; to: string } | null>(
    null
  );
  const isApplyingProgrammaticChangeRef = useRef(false);
  const suppressCrosshairEchoRef = useRef(false);
  const lastEmittedHoverRef = useRef<string | null>(null);
  const lastAppliedIntervalRef = useRef<Interval | null>(null);
  const savedRangeRef = useRef<{ from: string; to: string } | null>(null);

  const plottedSymbols = useMemo(
    () => Object.keys(data.seriesBySymbol),
    [data.seriesBySymbol]
  );

  useEffect(() => {
    intervalRef.current = interval;
    scaleRef.current = scale;
    dataRef.current = data;
    sharedDatesRef.current = sharedUnionIsoDates;
    syncBusRef.current = syncBus;
  }, [interval, scale, data, sharedUnionIsoDates, syncBus]);

  const isEmptySelection = selectedAssetCount === 0;
  const showEmpty =
    !loading &&
    (isEmptySelection || !data.baseHasData || plottedSymbols.length === 0);
  const showPartialInsufficient =
    !loading && !showEmpty && data.skippedInsufficient.length > 0;

  const activeLegendIsoDate = hoveredIsoDate ?? data.maxIsoDate;

  // Escape & ref-counted body scroll lock when maximized
  useEffect(() => {
    if (!isMaximized) return;
    const releaseScroll = acquireBodyScrollLock();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !escapeDisabledRef.current && !e.defaultPrevented) {
        onToggleMaximize(period);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      releaseScroll();
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isMaximized, onToggleMaximize, period]);

  // Create chart instance once per mount and register sync handle
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const baseOpts = getBaseChartOptions(theme, intervalRef);
    const chart = createChart(container, {
      width: container.clientWidth || 640,
      height: container.clientHeight || 480,
      ...baseOpts,
      timeScale: {
        ...baseOpts.timeScale,
        lockVisibleTimeRangeOnResize: true,
      },
    });
    chartRef.current = chart;

    chart.priceScale("right", 0).applyOptions({
      mode:
        scaleRef.current === "log"
          ? PriceScaleMode.Logarithmic
          : PriceScaleMode.Normal,
    });

    const isNearProgrammaticRange = (
      from: string,
      to: string,
      expected: { from: string; to: string }
    ): boolean => {
      if (expected.from === from && expected.to === to) {
        return true;
      }
      const f1 = isoDateToEpochSeconds(from);
      const t1 = isoDateToEpochSeconds(to);
      const ef = isoDateToEpochSeconds(expected.from);
      const et = isoDateToEpochSeconds(expected.to);
      const span = Math.max(86400 * 30, Math.abs(et - ef));
      const tolerance = Math.max(86400 * 14, span * 0.08);
      return Math.abs(f1 - ef) <= tolerance && Math.abs(t1 - et) <= tolerance;
    };

    const applyVisibleRangeProgrammatically = (from: string, to: string) => {
      expectedProgrammaticRangeRef.current = { from, to };
      isApplyingProgrammaticChangeRef.current = true;
      try {
        chart.timeScale().setVisibleRange({
          from: from as Time,
          to: to as Time,
        });
      } catch {
        expectedProgrammaticRangeRef.current = null;
      } finally {
        isApplyingProgrammaticChangeRef.current = false;
      }
    };

    const fitContentProgrammatically = (dates: readonly string[]) => {
      expectedProgrammaticRangeRef.current =
        dates.length > 0
          ? { from: dates[0], to: dates[dates.length - 1] }
          : null;
      isApplyingProgrammaticChangeRef.current = true;
      try {
        chart.timeScale().fitContent();
      } finally {
        isApplyingProgrammaticChangeRef.current = false;
      }
    };

    const resizeChartPreservingRange = (width: number, height: number) => {
      const targetWidth = Math.floor(width);
      const targetHeight = Math.floor(height);
      if (targetWidth <= 0 || targetHeight <= 0) return;

      let prevRange: { from: string; to: string } | null = null;
      if (plottedSymbolsRef.current.length > 0) {
        try {
          const current = chart.timeScale().getVisibleRange();
          if (current) {
            const from = timeToIsoDate(current.from);
            const to = timeToIsoDate(current.to);
            if (from && to) {
              prevRange = { from, to };
            }
          }
        } catch {
          prevRange = null;
        }
      }

      isApplyingProgrammaticChangeRef.current = true;
      try {
        chart.applyOptions({
          width: targetWidth,
          height: targetHeight,
        });
      } finally {
        isApplyingProgrammaticChangeRef.current = false;
      }

      if (prevRange) {
        applyVisibleRangeProgrammatically(prevRange.from, prevRange.to);
      }
    };

    const handleVisibleTimeRangeChange = (
      range: { from: Time; to: Time } | null
    ) => {
      if (isApplyingProgrammaticChangeRef.current) return;
      if (!range || plottedSymbolsRef.current.length === 0) return;
      const from = timeToIsoDate(range.from);
      const to = timeToIsoDate(range.to);
      if (!from || !to) return;
      const expected = expectedProgrammaticRangeRef.current;
      expectedProgrammaticRangeRef.current = null;
      if (expected && isNearProgrammaticRange(from, to, expected)) {
        return;
      }
      syncBusRef.current.onVisibleTimeRangeChange(period, { from, to });
    };

    const handleCrosshairMove = (param: { time?: Time }) => {
      if (suppressCrosshairEchoRef.current) return;
      if (plottedSymbolsRef.current.length === 0) {
        if (lastEmittedHoverRef.current !== null) {
          lastEmittedHoverRef.current = null;
          syncBusRef.current.onCrosshairIsoChange(period, null);
        }
        return;
      }
      const nextIso =
        param.time !== undefined ? timeToIsoDate(param.time) : null;
      if (nextIso === lastEmittedHoverRef.current) return;
      lastEmittedHoverRef.current = nextIso;
      syncBusRef.current.onCrosshairIsoChange(period, nextIso);
    };

    chart.timeScale().subscribeVisibleTimeRangeChange(handleVisibleTimeRangeChange);
    chart.subscribeCrosshairMove(handleCrosshairMove);

    const handle: ChartSyncHandle = {
      setVisibleTimeRange: (range) => {
        if (!chartRef.current || plottedSymbolsRef.current.length === 0) return;
        applyVisibleRangeProgrammatically(range.from, range.to);
      },
      getVisibleTimeRange: () => {
        if (!chartRef.current || plottedSymbolsRef.current.length === 0) {
          return null;
        }
        try {
          const r = chart.timeScale().getVisibleRange();
          if (!r) return null;
          const from = timeToIsoDate(r.from);
          const to = timeToIsoDate(r.to);
          return from && to ? { from, to } : null;
        } catch {
          return null;
        }
      },
      applyPreset: (preset: ZoomRangePreset) => {
        if (!chartRef.current || plottedSymbolsRef.current.length === 0) return;
        const dates =
          sharedDatesRef.current.length > 0
            ? sharedDatesRef.current
            : dataRef.current.unionIsoDates;
        if (dates.length === 0) return;

        const width = containerRef.current?.clientWidth || 800;
        isApplyingProgrammaticChangeRef.current = true;
        try {
          chart.timeScale().applyOptions({
            minBarSpacing: computeMinBarSpacing(width, dates.length),
          });
        } finally {
          isApplyingProgrammaticChangeRef.current = false;
        }

        if (preset === "ALL" || dates.length <= 1) {
          fitContentProgrammatically(dates);
          return;
        }
        const resolved = resolvePresetIsoRange(dates, preset);
        if (!resolved) {
          fitContentProgrammatically(dates);
          return;
        }
        expectedProgrammaticRangeRef.current = {
          from: resolved.from,
          to: resolved.to,
        };
        isApplyingProgrammaticChangeRef.current = true;
        try {
          chart.timeScale().setVisibleRange({
            from: resolved.from as Time,
            to: resolved.to as Time,
          });
        } catch {
          isApplyingProgrammaticChangeRef.current = false;
          fitContentProgrammatically(dates);
        } finally {
          isApplyingProgrammaticChangeRef.current = false;
        }
      },
      syncCrosshair: (isoDate) => {
        if (!chartRef.current) return;
        suppressCrosshairEchoRef.current = true;
        try {
          if (!isoDate || plottedSymbolsRef.current.length === 0) {
            if (typeof chart.clearCrosshairPosition === "function") {
              chart.clearCrosshairPosition();
            }
            return;
          }
          for (const item of plottedSeriesRef.current) {
            const val = dataRef.current.lookupBySymbol[item.symbol]?.get(isoDate);
            if (val !== undefined && Number.isFinite(val)) {
              if (typeof chart.setCrosshairPosition === "function") {
                chart.setCrosshairPosition(val, isoDate as Time, item.series);
              }
              return;
            }
          }
          if (typeof chart.clearCrosshairPosition === "function") {
            chart.clearCrosshairPosition();
          }
        } catch {
          // Ignore synthetic crosshair positioning out of range
        } finally {
          suppressCrosshairEchoRef.current = false;
        }
      },
    };

    syncBusRef.current.register(period, handle);

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const { width, height } = entry.contentRect;
      resizeChartPreservingRange(width, height);
    });
    observer.observe(container);

    return () => {
      syncBusRef.current.register(period, null);
      observer.disconnect();
      expectedProgrammaticRangeRef.current = null;
      isApplyingProgrammaticChangeRef.current = false;
      const ts = chart.timeScale() as {
        unsubscribeVisibleTimeRangeChange?: (
          cb: typeof handleVisibleTimeRangeChange
        ) => void;
      };
      if (typeof ts.unsubscribeVisibleTimeRangeChange === "function") {
        ts.unsubscribeVisibleTimeRangeChange(handleVisibleTimeRangeChange);
      }
      if (typeof chart.unsubscribeCrosshairMove === "function") {
        chart.unsubscribeCrosshairMove(handleCrosshairMove);
      }
      chartRef.current = null;
      chart.remove();
      activeSeriesRef.current = [];
      plottedSeriesRef.current = [];
      plottedSymbolsRef.current = [];
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period]);

  // Apply theme, localization, and Linear/Log scale reactively
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const baseOpts = getBaseChartOptions(theme, intervalRef);
    isApplyingProgrammaticChangeRef.current = true;
    try {
      chart.applyOptions({
        ...baseOpts,
        timeScale: {
          ...baseOpts.timeScale,
          lockVisibleTimeRangeOnResize: true,
        },
      });
      chart.priceScale("right", 0).applyOptions({
        mode:
          scale === "log"
            ? PriceScaleMode.Logarithmic
            : PriceScaleMode.Normal,
      });
    } finally {
      isApplyingProgrammaticChangeRef.current = false;
    }
  }, [theme, scale, interval]);

  // Ensure chart resizes cleanly while preserving visible time range when Maximize/Minimize toggles
  useEffect(() => {
    const chart = chartRef.current;
    const container = containerRef.current;
    if (!chart || !container) return;
    const raf = window.requestAnimationFrame(() => {
      if (chartRef.current !== chart) return;
      const w = Math.floor(container.clientWidth);
      const h = Math.floor(container.clientHeight);
      if (w <= 0 || h <= 0) return;

      let prevRange: { from: string; to: string } | null = null;
      if (plottedSymbolsRef.current.length > 0) {
        try {
          const current = chart.timeScale().getVisibleRange();
          if (current) {
            const from = timeToIsoDate(current.from);
            const to = timeToIsoDate(current.to);
            if (from && to) {
              prevRange = { from, to };
            }
          }
        } catch {
          prevRange = null;
        }
      }

      isApplyingProgrammaticChangeRef.current = true;
      try {
        chart.applyOptions({ width: w, height: h });
        if (prevRange) {
          expectedProgrammaticRangeRef.current = prevRange;
          try {
            chart.timeScale().setVisibleRange({
              from: prevRange.from as Time,
              to: prevRange.to as Time,
            });
          } catch {
            expectedProgrammaticRangeRef.current = null;
          }
        }
      } finally {
        isApplyingProgrammaticChangeRef.current = false;
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [isMaximized]);

  // Rebuild series cleanly whenever comparison data, interval, or theme changes
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    const activeSeries: ISeriesApi<"Line">[] = [];
    const plottedSeries: Array<{ symbol: string; series: ISeriesApi<"Line"> }> = [];
    const plottedPrimitives: Array<{
      symbol: string;
      series: ISeriesApi<"Line">;
      primitive: RollingBandPrimitive;
    }> = [];
    const isIntervalOrInitial = lastAppliedIntervalRef.current !== interval;

    isApplyingProgrammaticChangeRef.current = true;
    try {
      const containerHeight = containerRef.current?.clientHeight;
      if (containerHeight && containerHeight > 0) {
        chart.applyOptions({ height: Math.floor(containerHeight) });
      }

      if (!loading && !showEmpty && plottedSymbols.length > 0) {
        const timelineDates =
          sharedUnionIsoDates.length > 0 ? sharedUnionIsoDates : data.unionIsoDates;
        const width = containerRef.current?.clientWidth || 800;
        chart.timeScale().applyOptions({
          minBarSpacing: computeMinBarSpacing(width, timelineDates.length),
        });

        // Invisible whitespace timeline anchor so 50, 200, and 1000 charts share identical dates
        if (timelineDates.length > 0) {
          const anchorSeries = chart.addSeries(
            LineSeries,
            {
              lastValueVisible: false,
              priceLineVisible: false,
              crosshairMarkerVisible: false,
              autoscaleInfoProvider: () => null,
            },
            0
          );
          anchorSeries.setData(
            timelineDates.map((iso) => ({ time: iso as Time }))
          );
          activeSeries.push(anchorSeries);
        }

        const multiSeries = plottedSymbols.length >= 2;
        let baselineAttached = false;
        for (const sym of plottedSymbols) {
          const points = data.seriesBySymbol[sym];
          if (!points || points.length === 0) continue;

          const color = getAssetColor(sym, theme);
          const lineSeries = chart.addSeries(
            LineSeries,
            {
              color,
              lineWidth: 2,
              priceFormat: {
                type: "price",
                precision: 3,
                minMove: 0.001,
              },
              priceLineVisible: false,
              lastValueVisible: true,
            },
            0
          );
          lineSeries.setData(
            points.map((pt) => ({
              time: pt.isoDate as Time,
              value: pt.value,
            }))
          );

          const bandPoints = materializeBandPoints(
            data.bandStatsBySymbol[sym],
            stdDevRef.current
          );
          const bandPrimitive = new RollingBandPrimitive({
            points: bandPoints,
            color,
            multiSeries,
            theme,
          });
          lineSeries.attachPrimitive?.(bandPrimitive);
          plottedPrimitives.push({
            symbol: sym,
            series: lineSeries,
            primitive: bandPrimitive,
          });

          if (!baselineAttached) {
            lineSeries.createPriceLine({
              price: 1,
              color: "#64748b",
              lineWidth: 1,
              lineStyle: LineStyle.Dashed,
              axisLabelVisible: true,
              title: "1.000",
            });
            baselineAttached = true;
          }

          activeSeries.push(lineSeries);
          plottedSeries.push({ symbol: sym, series: lineSeries });
        }

        chart.priceScale("right", 0).applyOptions({
          mode:
            scaleRef.current === "log"
              ? PriceScaleMode.Logarithmic
              : PriceScaleMode.Normal,
        });

        activeSeriesRef.current = activeSeries;
        plottedSeriesRef.current = plottedSeries;
        plottedPrimitivesRef.current = plottedPrimitives;
        plottedSymbolsRef.current = plottedSeries.map((item) => item.symbol);

        const applyRebuildRange = (from: string, to: string) => {
          expectedProgrammaticRangeRef.current = { from, to };
          try {
            chart.timeScale().setVisibleRange({
              from: from as Time,
              to: to as Time,
            });
          } catch {
            expectedProgrammaticRangeRef.current =
              timelineDates.length > 0
                ? {
                    from: timelineDates[0],
                    to: timelineDates[timelineDates.length - 1],
                  }
                : null;
            chart.timeScale().fitContent();
          }
        };

        const fitRebuildContent = () => {
          expectedProgrammaticRangeRef.current =
            timelineDates.length > 0
              ? {
                  from: timelineDates[0],
                  to: timelineDates[timelineDates.length - 1],
                }
              : null;
          chart.timeScale().fitContent();
        };

        if (isIntervalOrInitial || !savedRangeRef.current) {
          lastAppliedIntervalRef.current = interval;
          const defaultPreset = getDefaultZoomPreset(interval);
          if (defaultPreset === "ALL" || timelineDates.length <= 1) {
            fitRebuildContent();
          } else {
            const resolved = resolvePresetIsoRange(timelineDates, defaultPreset);
            if (resolved) {
              applyRebuildRange(resolved.from, resolved.to);
            } else {
              fitRebuildContent();
            }
          }
        } else {
          applyRebuildRange(savedRangeRef.current.from, savedRangeRef.current.to);
        }
      } else {
        activeSeriesRef.current = [];
        plottedSeriesRef.current = [];
        plottedPrimitivesRef.current = [];
        plottedSymbolsRef.current = [];
      }
    } finally {
      isApplyingProgrammaticChangeRef.current = false;
    }

    return () => {
      if (chartRef.current !== chart) {
        return;
      }
      isApplyingProgrammaticChangeRef.current = true;
      try {
        try {
          const range = chart.timeScale().getVisibleRange();
          if (range) {
            const from = timeToIsoDate(range.from);
            const to = timeToIsoDate(range.to);
            savedRangeRef.current = from && to ? { from, to } : null;
          }
        } catch {
          savedRangeRef.current = null;
        }

        for (const item of plottedPrimitives) {
          try {
            item.series.detachPrimitive?.(item.primitive);
          } catch {
            // Series or chart may already be disposed on unmount
          }
        }
        plottedPrimitivesRef.current = [];

        for (let i = activeSeries.length - 1; i >= 0; i--) {
          try {
            chart.removeSeries(activeSeries[i]);
          } catch {
            // Chart may already be disposed on unmount
          }
        }
        activeSeriesRef.current = [];
        plottedSeriesRef.current = [];
        plottedSymbolsRef.current = [];
      } finally {
        isApplyingProgrammaticChangeRef.current = false;
      }
    };
  }, [data, sharedUnionIsoDates, plottedSymbols, interval, theme, loading, showEmpty]);

  // Update attached band primitives in-place when σ changes without rebuilding series or altering zoom/pan
  useEffect(() => {
    const active = plottedPrimitivesRef.current;
    if (active.length === 0) return;
    const multiSeries = active.length >= 2;
    for (const item of active) {
      const bandPoints = materializeBandPoints(
        data.bandStatsBySymbol[item.symbol],
        stdDev
      );
      item.primitive.update({
        points: bandPoints,
        color: getAssetColor(item.symbol, theme),
        multiSeries,
        theme,
      });
    }
  }, [stdDev, data, theme]);

  return (
    <>
      {isMaximized && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/75 backdrop-blur-[1px]"
          aria-hidden="true"
          onClick={() => onToggleMaximize(period)}
        />
      )}

      <article
        data-testid={`comparator-card-${period}`}
        aria-label={isMaximized ? `Norm ${period} fullscreen chart` : undefined}
        className={
          isMaximized
            ? "fixed inset-0 sm:inset-4 z-50 bg-white dark:bg-[#131b2b] border border-slate-200 dark:border-slate-800 sm:rounded-xl shadow-2xl overflow-hidden flex flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] sm:pt-0 sm:pb-0"
            : "bg-white dark:bg-[#131b2b] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
        }
      >
        {/* Card Header */}
        <div className="px-3 md:px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#101725] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <span className="px-2 py-0.5 rounded text-xs font-mono font-bold border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b0f17] text-slate-900 dark:text-slate-100 shrink-0">
              Norm {period}
            </span>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-tight truncate">
                Normalized Index {period}{" "}
                <span className="font-normal text-slate-500 dark:text-slate-400">
                  vs {baseSymbol}
                </span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {PERIOD_SUBTITLES[period]}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {loading ? "Loading…" : `${plottedSymbols.length} series`}
            </span>
            {isMaximized && (
              <span className="text-xs text-slate-500 dark:text-slate-400 hidden sm:inline">
                Esc to exit
              </span>
            )}
            <button
              type="button"
              onClick={() => onToggleMaximize(period)}
              aria-expanded={isMaximized}
              aria-label={
                isMaximized
                  ? `Minimize Norm ${period} chart`
                  : `Maximize Norm ${period} chart`
              }
              className="inline-flex items-center justify-center gap-1.5 min-w-[44px] min-h-[44px] sm:px-2.5 md:min-w-0 md:min-h-0 md:py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b0f17] text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-800 text-xs font-medium transition-colors shrink-0"
            >
              {isMaximized ? (
                <>
                  <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Minimize</span>
                </>
              ) : (
                <>
                  <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Maximize</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Docked Per-Chart Legend */}
        <div
          data-testid={`comparator-legend-${period}`}
          className="px-3 md:px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131b2b] flex flex-nowrap md:flex-wrap overflow-x-auto md:overflow-visible whitespace-nowrap md:whitespace-normal items-center gap-x-4 gap-y-1 text-xs font-mono tabular-nums shrink-0"
        >
          {loading ? (
            <span className="text-slate-500 dark:text-slate-400 shrink-0 md:shrink">
              Loading Norm {period} ratios…
            </span>
          ) : showEmpty || !activeLegendIsoDate ? (
            <>
              <span className="text-slate-500 dark:text-slate-400 shrink-0 md:shrink">
                Base: {baseSymbol} = 1.000
              </span>
              <span className="text-slate-500 dark:text-slate-400 shrink-0 md:shrink">
                No active comparison series
              </span>
            </>
          ) : (
            <>
              <span className="text-slate-500 dark:text-slate-400 shrink-0 md:shrink">
                {formatUtcTimestamp(
                  isoDateToEpochSeconds(activeLegendIsoDate),
                  interval
                )}
              </span>
              <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#101725] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 shrink-0 md:shrink">
                {baseSymbol}{" "}
                <span className="text-slate-500 dark:text-slate-400">1.000</span>
              </span>

              {plottedSymbols.map((sym) => {
                const color = getAssetColor(sym, theme);
                const rawVal = data.lookupBySymbol[sym]?.get(activeLegendIsoDate);
                const formatted = formatRatioWithDelta(rawVal);
                const deltaColor =
                  formatted.tone === "positive"
                    ? "text-emerald-600 dark:text-emerald-400"
                    : formatted.tone === "negative"
                      ? "text-rose-600 dark:text-rose-400"
                      : "text-slate-500 dark:text-slate-400";
                const stat = data.bandStatsBySymbol[sym]?.byIsoDate.get(
                  activeLegendIsoDate
                );
                const zText =
                  stdDev !== "off" ? formatZScore(stat?.zScore ?? null) : null;
                const breached =
                  stdDev !== "off" &&
                  stat !== undefined &&
                  Math.abs(stat.zScore) >= stdDev;

                return (
                  <span
                    key={sym}
                    className="inline-flex items-center gap-1.5 shrink-0 md:shrink"
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: color }}
                      aria-hidden="true"
                    />
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {sym}
                    </span>
                    <span className="text-slate-800 dark:text-slate-200">
                      {formatted.ratioText}
                    </span>
                    {formatted.deltaText !== null && (
                      <span className={deltaColor}>({formatted.deltaText})</span>
                    )}
                    {zText !== null && (
                      <span
                        data-testid={`comparator-z-${period}-${sym}`}
                        style={
                          breached
                            ? {
                                backgroundColor: hexToRgba(color, 0.2),
                                borderColor: hexToRgba(color, 0.55),
                                color,
                              }
                            : undefined
                        }
                        className={
                          breached
                            ? "px-1.5 py-0.5 rounded border font-semibold"
                            : "text-slate-500 dark:text-slate-400"
                        }
                      >
                        {zText}
                      </span>
                    )}
                  </span>
                );
              })}
            </>
          )}
        </div>

        {/* Tall Playable Chart Canvas Stage */}
        <div
          className={
            isMaximized
              ? "relative w-full flex-1 min-h-[280px] bg-white dark:bg-[#131b2b]"
              : "relative w-full h-[300px] sm:h-[480px] lg:h-[520px] bg-white dark:bg-[#131b2b]"
          }
        >
          <div
            ref={containerRef}
            data-testid={`comparator-canvas-${period}`}
            className="w-full h-full touch-pan-y"
          />

          {loading && (
            <div
              data-testid={`comparator-loading-${period}`}
              className="absolute inset-0 p-4 flex flex-col justify-between bg-white dark:bg-[#131b2b]"
            >
              <div className="flex items-end gap-2 h-full pt-8 pb-6 px-4 animate-pulse">
                {[
                  "h-2/5",
                  "h-3/5",
                  "h-1/2",
                  "h-4/5",
                  "h-2/3",
                  "h-3/4",
                  "h-5/6",
                  "h-3/5",
                ].map((heightClass, idx) => (
                  <div
                    key={idx}
                    className={`flex-1 ${heightClass} rounded bg-slate-200 dark:bg-slate-800`}
                  />
                ))}
              </div>
              <div className="text-center text-xs font-mono text-slate-500 dark:text-slate-400 pb-2">
                Loading multi-asset {period}-bar normalized ratios…
              </div>
            </div>
          )}

          {showEmpty && (
            <div
              data-testid={`comparator-empty-${period}`}
              className="absolute inset-0 p-6 flex flex-col items-center justify-center text-center bg-white dark:bg-[#131b2b]"
            >
              <div className="w-10 h-10 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-500 dark:text-slate-400 mb-3">
                <Activity className="w-5 h-5" aria-hidden="true" />
              </div>

              {isEmptySelection ? (
                <>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1">
                    No compared assets selected
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mb-4">
                    Select one or more assets in the control bar to compare against{" "}
                    <span className="font-mono text-slate-900 dark:text-slate-100">
                      {baseSymbol}
                    </span>
                    .
                  </p>
                  <button
                    type="button"
                    onClick={onSelectAllAssets}
                    className="min-h-[44px] md:min-h-0 px-4 md:px-3.5 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium hover:opacity-90"
                  >
                    Select All Assets
                  </button>
                </>
              ) : !data.baseHasData ? (
                <>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1">
                    Norm {period} unavailable on {interval}
                  </h3>
                  <p className="text-xs font-mono text-slate-500 dark:text-slate-400 max-w-md mb-4">
                    Base asset {baseSymbol} has{" "}
                    {data.baseBarCount.toLocaleString("en-US")} bars on {interval}{" "}
                    (needs ≥{period} bars).
                  </p>
                  {interval !== "1D" && (
                    <button
                      type="button"
                      onClick={onSwitchDaily}
                      className="min-h-[44px] md:min-h-0 px-4 md:px-3.5 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium hover:opacity-90"
                    >
                      Switch to 1D
                    </button>
                  )}
                </>
              ) : (
                <>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1">
                    No overlapping assets meet ≥{period} bars on {interval}
                  </h3>
                  <p className="text-xs font-mono text-slate-500 dark:text-slate-400 max-w-md mb-4">
                    Selected compared assets require at least {period} bars on{" "}
                    {interval} with overlapping dates against {baseSymbol}.
                  </p>
                  {interval !== "1D" && (
                    <button
                      type="button"
                      onClick={onSwitchDaily}
                      className="min-h-[44px] md:min-h-0 px-4 md:px-3.5 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium hover:opacity-90"
                    >
                      Switch to 1D
                    </button>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        {/* Non-blocking Partial Insufficient-Bars Notice */}
        {showPartialInsufficient && (
          <div
            data-testid={`comparator-insufficient-notice-${period}`}
            className="px-3 md:px-4 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#101725] flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono shrink-0"
          >
            <span className="min-w-0 break-words">
              Skipped on {interval} (needs ≥{period} bars):{" "}
              {data.skippedInsufficient
                .map((item) => `${item.symbol} (${item.bars} bars)`)
                .join(", ")}
            </span>
            {interval !== "1D" && (
              <button
                type="button"
                onClick={onSwitchDaily}
                className="min-h-[44px] md:min-h-0 inline-flex items-center font-sans font-medium text-blue-600 dark:text-blue-400 hover:underline shrink-0"
              >
                Switch to 1D
              </button>
            )}
          </div>
        )}
      </article>
    </>
  );
}
