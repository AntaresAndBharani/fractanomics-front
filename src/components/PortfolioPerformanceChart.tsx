import { useEffect, useMemo, useRef, useState } from "react";
import { Activity, Maximize2, Minimize2 } from "lucide-react";
import {
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type Time,
} from "lightweight-charts";
import type { Interval, ThemeMode } from "../types/market";
import type {
  PortfolioChartMarker,
  PortfolioChartPoint,
} from "../types/portfolio";
import {
  computeMinBarSpacing,
  getBaseChartOptions,
  timeToIsoDate,
} from "../utils/chartOptions";
import {
  formatPrice,
  formatSignedChange,
  formatSignedPercent,
  isoDateToEpochSeconds,
} from "../utils/format";
import { acquireBodyScrollLock } from "../utils/scrollLock";

type TopMetricMode = "twr_pct" | "net_pnl";
type BottomMetricMode = "drawdown_pct" | "deployed_dollars";
type PortfolioZoomPreset = "1M" | "3M" | "6M" | "1Y" | "ALL";

const ZOOM_PRESETS: readonly PortfolioZoomPreset[] = ["1M", "3M", "6M", "1Y", "ALL"];

interface PortfolioPerformanceChartProps {
  dailySeries: readonly PortfolioChartPoint[];
  markers: readonly PortfolioChartMarker[];
  theme: ThemeMode;
  loading?: boolean;
  escapeDisabled?: boolean;
}

function resolveCutoffIso(lastIso: string, preset: PortfolioZoomPreset): string | null {
  if (preset === "ALL") return null;
  const endEpoch = isoDateToEpochSeconds(lastIso);
  if (!Number.isFinite(endEpoch)) return null;
  const daysBack =
    preset === "1M" ? 30 : preset === "3M" ? 90 : preset === "6M" ? 180 : 365;
  return new Date((endEpoch - daysBack * 86_400) * 1000)
    .toISOString()
    .slice(0, 10);
}

export function PortfolioPerformanceChart({
  dailySeries,
  markers,
  theme,
  loading = false,
  escapeDisabled = false,
}: PortfolioPerformanceChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const topSeriesRef = useRef<ISeriesApi<"Line"> | null>(null);
  const bottomSeriesRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const zeroLineRef = useRef<ReturnType<ISeriesApi<"Line">["createPriceLine"]> | null>(
    null
  );
  const intervalRef = useRef<Interval>("1D");
  const seriesByIsoRef = useRef<Map<string, PortfolioChartPoint>>(new Map());
  const escapeDisabledRef = useRef(escapeDisabled);
  escapeDisabledRef.current = escapeDisabled;

  const [topMetric, setTopMetric] = useState<TopMetricMode>("twr_pct");
  const [bottomMetric, setBottomMetric] =
    useState<BottomMetricMode>("drawdown_pct");
  const [activePreset, setActivePreset] = useState<PortfolioZoomPreset>("ALL");
  const [hoveredIso, setHoveredIso] = useState<string | null>(null);
  const [isMaximized, setIsMaximized] = useState(false);

  const hasEnoughBars = dailySeries.length >= 2;
  const pointByIso = useMemo(() => {
    const map = new Map<string, PortfolioChartPoint>();
    for (const pt of dailySeries) {
      map.set(pt.isoDate, pt);
    }
    return map;
  }, [dailySeries]);
  seriesByIsoRef.current = pointByIso;

  const markersByIso = useMemo(() => {
    const map = new Map<string, PortfolioChartMarker[]>();
    for (const m of markers) {
      const bucket = map.get(m.isoDate);
      if (bucket) {
        bucket.push(m);
      } else {
        map.set(m.isoDate, [m]);
      }
    }
    return map;
  }, [markers]);

  const activePoint =
    (hoveredIso ? pointByIso.get(hoveredIso) : null) ??
    (dailySeries.length > 0 ? dailySeries[dailySeries.length - 1] : null);
  const activeEvents = activePoint
    ? (markersByIso.get(activePoint.isoDate) ?? [])
    : [];

  useEffect(() => {
    if (!isMaximized) return;
    const releaseScroll = acquireBodyScrollLock();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !escapeDisabledRef.current && !e.defaultPrevented) {
        setIsMaximized(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      releaseScroll();
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isMaximized]);

  useEffect(() => {
    if (!hasEnoughBars) {
      if (chartRef.current) {
        chartRef.current.remove();
        chartRef.current = null;
        topSeriesRef.current = null;
        bottomSeriesRef.current = null;
        zeroLineRef.current = null;
      }
      return;
    }

    const container = containerRef.current;
    if (!container) return;

    const baseOpts = getBaseChartOptions(theme, intervalRef);
    const chart = createChart(container, {
      width: container.clientWidth || 640,
      height: container.clientHeight || 380,
      ...baseOpts,
      timeScale: {
        ...baseOpts.timeScale,
        lockVisibleTimeRangeOnResize: true,
      },
    });
    chartRef.current = chart;

    const topSeries = chart.addSeries(
      LineSeries,
      {
        color: theme === "dark" ? "#38bdf8" : "#0284c7",
        lineWidth: 2,
        priceLineVisible: false,
        lastValueVisible: true,
      },
      0
    );
    topSeriesRef.current = topSeries;

    const bottomSeries = chart.addSeries(
      HistogramSeries,
      {
        priceLineVisible: false,
        lastValueVisible: true,
      },
      1
    );
    bottomSeriesRef.current = bottomSeries;

    zeroLineRef.current = topSeries.createPriceLine({
      price: 0,
      color: theme === "dark" ? "rgba(148, 163, 184, 0.35)" : "rgba(100, 116, 139, 0.45)",
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      axisLabelVisible: false,
      title: "",
    });

    const panes = chart.panes();
    if (panes.length >= 2) {
      panes[0].setStretchFactor(3);
      panes[1].setStretchFactor(1);
    }

    const handleCrosshair = (param: { time?: Time }) => {
      if (!param.time) {
        setHoveredIso(null);
        return;
      }
      const iso = timeToIsoDate(param.time);
      setHoveredIso(iso && seriesByIsoRef.current.has(iso) ? iso : null);
    };
    chart.subscribeCrosshairMove(handleCrosshair);

    const observer =
      typeof ResizeObserver === "function"
        ? new ResizeObserver((entries) => {
            const entry = entries[0];
            if (!entry || !chartRef.current) return;
            const { width, height } = entry.contentRect;
            if (width > 0 && height > 0) {
              chartRef.current.applyOptions({
                width: Math.floor(width),
                height: Math.floor(height),
              });
            }
          })
        : null;
    observer?.observe(container);

    return () => {
      observer?.disconnect();
      chart.unsubscribeCrosshairMove(handleCrosshair);
      chart.remove();
      chartRef.current = null;
      topSeriesRef.current = null;
      bottomSeriesRef.current = null;
      zeroLineRef.current = null;
    };
    // Theme updates apply dynamically without destroying chart; remount only when hasEnoughBars flips
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasEnoughBars]);

  // Live Light / Dark theme sync
  useEffect(() => {
    const chart = chartRef.current;
    const topSeries = topSeriesRef.current;
    if (!chart) return;
    const opts = getBaseChartOptions(theme, intervalRef);
    chart.applyOptions({
      ...opts,
      timeScale: {
        ...opts.timeScale,
        lockVisibleTimeRangeOnResize: true,
      },
    });
    topSeries?.applyOptions({
      color: theme === "dark" ? "#38bdf8" : "#0284c7",
    });
    if (zeroLineRef.current && topSeries) {
      topSeries.removePriceLine(zeroLineRef.current);
      zeroLineRef.current = topSeries.createPriceLine({
        price: 0,
        color:
          theme === "dark"
            ? "rgba(148, 163, 184, 0.35)"
            : "rgba(100, 116, 139, 0.45)",
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: false,
        title: "",
      });
    }
  }, [theme]);

  // Populate series data without resetting manual user zoom/pan when metrics or quotes update
  useEffect(() => {
    const chart = chartRef.current;
    const topSeries = topSeriesRef.current;
    const bottomSeries = bottomSeriesRef.current;
    if (!chart || !topSeries || !bottomSeries || dailySeries.length < 2) {
      return;
    }

    const latest = dailySeries[dailySeries.length - 1];
    const topPositive =
      topMetric === "twr_pct" ? latest.twrPct >= 0 : latest.netPnlDollars >= 0;

    topSeries.applyOptions({
      color: topPositive
        ? theme === "dark"
          ? "#34d399"
          : "#059669"
        : theme === "dark"
          ? "#fb7185"
          : "#e11d48",
      priceFormat:
        topMetric === "twr_pct"
          ? {
              type: "custom",
              minMove: 0.01,
              formatter: (p: number) => `${p >= 0 ? "+" : ""}${p.toFixed(2)}%`,
            }
          : {
              type: "custom",
              minMove: 0.01,
              formatter: (p: number) => `${p >= 0 ? "+$" : "-$"}${Math.abs(p).toFixed(0)}`,
            },
    });

    topSeries.setData(
      dailySeries.map((pt) => ({
        time: pt.time as Time,
        value: topMetric === "twr_pct" ? pt.twrPct : pt.netPnlDollars,
      }))
    );

    bottomSeries.applyOptions({
      priceFormat:
        bottomMetric === "drawdown_pct"
          ? {
              type: "custom",
              minMove: 0.01,
              formatter: (p: number) => `${p.toFixed(1)}%`,
            }
          : {
              type: "custom",
              minMove: 1,
              formatter: (p: number) => `$${Math.round(p).toLocaleString("en-US")}`,
            },
    });

    const ddColor =
      theme === "dark" ? "rgba(244, 63, 94, 0.65)" : "rgba(225, 29, 72, 0.55)";
    const deployedColor =
      theme === "dark" ? "rgba(245, 158, 11, 0.6)" : "rgba(217, 119, 6, 0.55)";

    bottomSeries.setData(
      dailySeries.map((pt) => ({
        time: pt.time as Time,
        value:
          bottomMetric === "drawdown_pct"
            ? pt.drawdownPct
            : pt.openCostBasisDollars,
        color: bottomMetric === "drawdown_pct" ? ddColor : deployedColor,
      }))
    );

    const panes = chart.panes();
    if (panes.length >= 2) {
      panes[0].setStretchFactor(3);
      panes[1].setStretchFactor(1);
    }

    const containerWidth = containerRef.current?.clientWidth || 640;
    chart.timeScale().applyOptions({
      minBarSpacing: computeMinBarSpacing(containerWidth, dailySeries.length),
    });
  }, [bottomMetric, dailySeries, theme, topMetric]);

  const seriesSpanKey =
    dailySeries.length >= 2
      ? `${dailySeries[0].isoDate}:${dailySeries[dailySeries.length - 1].isoDate}:${dailySeries.length}`
      : "";

  // Apply zoom preset on mount, explicit preset clicks, or interval series span changes
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || dailySeries.length < 2) {
      return;
    }
    const latest = dailySeries[dailySeries.length - 1];
    const cutoffIso = resolveCutoffIso(latest.isoDate, activePreset);
    if (!cutoffIso || dailySeries[0].isoDate >= cutoffIso) {
      chart.timeScale().fitContent();
    } else {
      const startEpoch = isoDateToEpochSeconds(cutoffIso);
      chart.timeScale().setVisibleRange({
        from: startEpoch as Time,
        to: latest.time as Time,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePreset, seriesSpanKey]);

  const wrapperClass = isMaximized
    ? "fixed inset-0 z-[25] flex flex-col bg-white dark:bg-[#131b2b] p-4 pb-[max(16px,env(safe-area-inset-bottom))]"
    : "rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131b2b] p-3.5";

  return (
    <div className={wrapperClass} data-testid="portfolio-performance-chart">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 bg-slate-100/70 dark:bg-[#0b0f17] p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setTopMetric("twr_pct")}
              className={`px-2 py-1 rounded font-medium transition-colors ${
                topMetric === "twr_pct"
                  ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
              }`}
            >
              TWR %
            </button>
            <button
              type="button"
              onClick={() => setTopMetric("net_pnl")}
              className={`px-2 py-1 rounded font-medium transition-colors ${
                topMetric === "net_pnl"
                  ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
              }`}
            >
              Net P&L $
            </button>
          </div>

          <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 bg-slate-100/70 dark:bg-[#0b0f17] p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setBottomMetric("drawdown_pct")}
              className={`px-2 py-1 rounded font-medium transition-colors ${
                bottomMetric === "drawdown_pct"
                  ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
              }`}
            >
              Underwater DD %
            </button>
            <button
              type="button"
              onClick={() => setBottomMetric("deployed_dollars")}
              className={`px-2 py-1 rounded font-medium transition-colors ${
                bottomMetric === "deployed_dollars"
                  ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
              }`}
            >
              Deployed $
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 bg-slate-100/70 dark:bg-[#0b0f17] p-0.5 text-[10px]">
            {ZOOM_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setActivePreset(preset)}
                className={`px-2 py-1 rounded font-mono font-medium transition-colors ${
                  activePreset === preset
                    ? "bg-white dark:bg-slate-800 text-cyan-700 dark:text-cyan-300 shadow-xs"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                }`}
              >
                {preset}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setIsMaximized((v) => !v)}
            aria-label={
              isMaximized ? "Restore portfolio chart" : "Maximize portfolio chart"
            }
            className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {isMaximized ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Synchronized Crosshair Readout Bar */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
        {activePoint ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {activePoint.isoDate}
            </span>
            <span>
              TWR:{" "}
              <strong
                className={
                  activePoint.twrPct >= 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-rose-600 dark:text-rose-400"
                }
              >
                {formatSignedPercent(activePoint.twrPct)}
              </strong>
            </span>
            <span>
              Net P&L:{" "}
              <strong
                className={
                  activePoint.netPnlDollars >= 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-rose-600 dark:text-rose-400"
                }
              >
                ${formatSignedChange(activePoint.netPnlDollars, 2)}
              </strong>
            </span>
            <span>
              DD:{" "}
              <strong className="text-rose-600 dark:text-rose-400">
                {activePoint.drawdownPct.toFixed(2)}%
              </strong>
            </span>
            <span>
              Invested: ${formatPrice(activePoint.openCostBasisDollars, 0)} / $
              {formatPrice(activePoint.committedCapitalDollars, 0)}
            </span>
            <span>Lots: {activePoint.totalOpenCohorts}</span>
            {activePoint.isSyntheticWeekend && (
              <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px]">
                WEEKEND CARRY
              </span>
            )}
          </div>
        ) : (
          <span className="text-slate-500 dark:text-slate-400">
            {loading ? "Loading candle history..." : "Awaiting portfolio observations"}
          </span>
        )}

        {activeEvents.length > 0 && (
          <div className="flex flex-wrap items-center gap-1">
            {activeEvents.map((ev) => (
              <span
                key={`${ev.isoDate}-${ev.symbol}-${ev.kind}`}
                className="px-1.5 py-0.5 rounded bg-cyan-500/10 text-cyan-800 dark:text-cyan-300 border border-cyan-500/30 text-[10px]"
              >
                {ev.summary}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Chart Canvas vs Insufficient Bar Guard */}
      {hasEnoughBars ? (
        <div
          ref={containerRef}
          className={isMaximized ? "flex-1 min-h-[340px] w-full touch-pan-y" : "h-[300px] sm:h-[360px] w-full touch-pan-y"}
        />
      ) : (
        <div className="h-[240px] rounded-lg border border-dashed border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-[#0b0f17]/60 flex flex-col items-center justify-center text-center px-4">
          <Activity className="w-6 h-6 text-slate-400 mb-2" />
          <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
            Equity curve populates after 2+ trading days of membership history
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {dailySeries.length === 1
              ? `Day 1 recorded (${dailySeries[0].isoDate}) • Committed $${formatPrice(dailySeries[0].committedCapitalDollars, 0)}`
              : "Backdate an interval or wait for daily closes to accumulate."}
          </p>
        </div>
      )}
    </div>
  );
}
