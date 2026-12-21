import { useEffect, useMemo, useRef, useState } from "react";
import { Activity } from "lucide-react";
import {
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type ISeriesPrimitive,
  type SeriesAttachedParameter,
  type Time,
} from "lightweight-charts";
import type { Interval, ThemeMode } from "../types/market";
import {
  computeMeanDrawdownPct,
  type BuyHoldProfitDailyPoint,
  type BuyHoldProfitEntryMarker,
} from "../utils/buyHoldProfitAnalytics";
import { getBaseChartOptions, timeToIsoDate } from "../utils/chartOptions";
import { formatMoneyInCurrency, isoDateToEpochSeconds } from "../utils/format";

export type BuyHoldChartMode = "value_vs_cost" | "unrealized_pnl" | "drawdown_pct";
type ChartZoomPreset = "6M" | "1Y" | "ALL";

const ZOOM_PRESETS: readonly ChartZoomPreset[] = ["6M", "1Y", "ALL"];

interface EntryDotPoint {
  isoDate: string;
  value: number;
}

class EntryDotsPrimitive implements ISeriesPrimitive<Time> {
  private points: readonly EntryDotPoint[] = [];
  private color = "#06b6d4";
  private stroke = "#0b0f17";
  private attachedParam: SeriesAttachedParameter<Time> | null = null;

  constructor(color: string, stroke: string) {
    this.color = color;
    this.stroke = stroke;
  }

  setPoints(points: readonly EntryDotPoint[], color: string, stroke: string): void {
    this.points = points;
    this.color = color;
    this.stroke = stroke;
    this.attachedParam?.requestUpdate();
  }

  attached(param: SeriesAttachedParameter<Time>): void {
    this.attachedParam = param;
  }

  detached(): void {
    this.attachedParam = null;
  }

  paneViews() {
    const getState = () => ({
      attached: this.attachedParam,
      points: this.points,
      color: this.color,
      stroke: this.stroke,
    });
    return [
      {
        zOrder: () => "top" as const,
        renderer: () => ({
          draw: (target: {
            useBitmapCoordinateSpace: (
              cb: (scope: {
                context: CanvasRenderingContext2D;
                horizontalPixelRatio: number;
                verticalPixelRatio: number;
              }) => void
            ) => void;
          }) => {
            const { attached, points, color, stroke } = getState();
            if (!attached || points.length === 0) return;
            const timeScale = attached.chart.timeScale();
            const series = attached.series;
            target.useBitmapCoordinateSpace(
              ({ context, horizontalPixelRatio, verticalPixelRatio }) => {
                for (const pt of points) {
                  const x = timeScale.timeToCoordinate(pt.isoDate as Time);
                  const y = series.priceToCoordinate(pt.value);
                  if (x === null || y === null) continue;
                  const bx = x * horizontalPixelRatio;
                  const by = y * verticalPixelRatio;
                  const r = 4 * Math.min(horizontalPixelRatio, verticalPixelRatio);
                  context.beginPath();
                  context.arc(bx, by, r, 0, Math.PI * 2);
                  context.fillStyle = color;
                  context.fill();
                  context.lineWidth = 1.5 * Math.min(horizontalPixelRatio, verticalPixelRatio);
                  context.strokeStyle = stroke;
                  context.stroke();
                }
              }
            );
          },
        }),
      },
    ];
  }
}

interface BuyHoldProfitChartProps {
  dailySeries: readonly BuyHoldProfitDailyPoint[];
  entryMarkers: readonly BuyHoldProfitEntryMarker[];
  currency: string;
  theme: ThemeMode;
  historicalAvgDrawdownPct?: number | null;
  historicalDrawdownBars?: number;
  historicalStartIsoDate?: string | null;
}

function formatDdPct(value: number): string {
  const normalized = Math.abs(value) < 0.005 ? 0 : value;
  return `${normalized.toFixed(2)}%`;
}

function resolveCutoffIso(lastIso: string, preset: ChartZoomPreset): string | null {
  if (preset === "ALL") return null;
  const endEpoch = isoDateToEpochSeconds(lastIso);
  if (!Number.isFinite(endEpoch)) return null;
  const daysBack = preset === "6M" ? 182 : 365;
  return new Date((endEpoch - daysBack * 86_400) * 1000).toISOString().slice(0, 10);
}

export function BuyHoldProfitChart({
  dailySeries,
  entryMarkers,
  currency,
  theme,
  historicalAvgDrawdownPct = null,
  historicalDrawdownBars = 0,
  historicalStartIsoDate = null,
}: BuyHoldProfitChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const primaryLineRef = useRef<ISeriesApi<"Line"> | null>(null);
  const costLineRef = useRef<ISeriesApi<"Line"> | null>(null);
  const drawdownHistRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const zeroLineRef = useRef<ReturnType<ISeriesApi<"Line">["createPriceLine"]> | null>(
    null
  );
  const avgDdLineRef = useRef<
    ReturnType<ISeriesApi<"Histogram">["createPriceLine"]> | null
  >(null);
  const histDdLineRef = useRef<
    ReturnType<ISeriesApi<"Histogram">["createPriceLine"]> | null
  >(null);
  const ddBoundsRef = useRef<{ avgDd: number | null; histDd: number | null }>({
    avgDd: null,
    histDd: null,
  });
  const dotsPrimitiveRef = useRef<EntryDotsPrimitive | null>(null);
  const intervalRef = useRef<Interval>("1D");
  const pointByIsoRef = useRef<Map<string, BuyHoldProfitDailyPoint>>(new Map());

  const [mode, setMode] = useState<BuyHoldChartMode>("value_vs_cost");
  const [zoom, setZoom] = useState<ChartZoomPreset>("ALL");
  const [hoveredIso, setHoveredIso] = useState<string | null>(null);

  const pointByIso = useMemo(() => {
    const map = new Map<string, BuyHoldProfitDailyPoint>();
    for (const pt of dailySeries) {
      map.set(pt.isoDate, pt);
    }
    return map;
  }, [dailySeries]);
  pointByIsoRef.current = pointByIso;

  const markersByIso = useMemo(() => {
    const map = new Map<string, BuyHoldProfitEntryMarker[]>();
    for (const m of entryMarkers) {
      const bucket = map.get(m.isoDate);
      if (bucket) bucket.push(m);
      else map.set(m.isoDate, [m]);
    }
    return map;
  }, [entryMarkers]);

  const { rangeAvgDrawdownPct, rangeBarCount } = useMemo(() => {
    if (dailySeries.length === 0) {
      return { rangeAvgDrawdownPct: null, rangeBarCount: 0 };
    }
    if (zoom === "ALL") {
      return {
        rangeAvgDrawdownPct: computeMeanDrawdownPct(dailySeries),
        rangeBarCount: dailySeries.length,
      };
    }
    const lastIso = dailySeries[dailySeries.length - 1].isoDate;
    const cutoff = resolveCutoffIso(lastIso, zoom);
    const scoped = cutoff
      ? dailySeries.filter((pt) => pt.isoDate >= cutoff)
      : dailySeries;
    const effective = scoped.length > 0 ? scoped : dailySeries;
    return {
      rangeAvgDrawdownPct: computeMeanDrawdownPct(effective),
      rangeBarCount: effective.length,
    };
  }, [dailySeries, zoom]);

  const hasEnoughBars = dailySeries.length >= 2;

  const activePoint =
    (hoveredIso ? pointByIso.get(hoveredIso) : null) ??
    (dailySeries.length > 0 ? dailySeries[dailySeries.length - 1] : null);
  const activeMarkers = activePoint
    ? (markersByIso.get(activePoint.isoDate) ?? [])
    : [];

  useEffect(() => {
    if (!hasEnoughBars || !containerRef.current) return;
    const container = containerRef.current;

    const baseOpts = getBaseChartOptions(theme, intervalRef);
    const chart = createChart(container, {
      ...baseOpts,
      width: Math.max(260, container.clientWidth || 640),
      height: 240,
      layout: {
        ...baseOpts.layout,
        background: {
          ...baseOpts.layout?.background,
          color: theme === "dark" ? "#0b0f17" : "#f8fafc",
        },
      },
      rightPriceScale: {
        borderColor: theme === "dark" ? "#1e293b" : "#cbd5e1",
        scaleMargins: { top: 0.12, bottom: 0.12 },
      },
      timeScale: {
        ...baseOpts.timeScale,
        borderColor: theme === "dark" ? "#1e293b" : "#cbd5e1",
        timeVisible: false,
      },
    });

    const primaryLine = chart.addSeries(LineSeries, {
      color: theme === "dark" ? "#22d3ee" : "#0891b2",
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: true,
    });
    const costLine = chart.addSeries(LineSeries, {
      color: theme === "dark" ? "#94a3b8" : "#64748b",
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      priceLineVisible: false,
      lastValueVisible: true,
    });
    const ddHist = chart.addSeries(HistogramSeries, {
      color: theme === "dark" ? "#fb7185" : "#e11d48",
      priceLineVisible: false,
      lastValueVisible: true,
      priceFormat: {
        type: "custom",
        formatter: (v: number) => `${v.toFixed(1)}%`,
      },
      autoscaleInfoProvider: (original: () => { priceRange: { minValue: number; maxValue: number }; margins?: { above: number; below: number } } | null) => {
        const res = original();
        if (!res || !res.priceRange) return res;
        let { minValue, maxValue } = res.priceRange;
        const { avgDd, histDd } = ddBoundsRef.current;
        if (avgDd !== null && Number.isFinite(avgDd)) {
          minValue = Math.min(minValue, avgDd);
          maxValue = Math.max(maxValue, avgDd);
        }
        if (histDd !== null && Number.isFinite(histDd)) {
          minValue = Math.min(minValue, histDd);
          maxValue = Math.max(maxValue, histDd);
        }
        return { ...res, priceRange: { minValue, maxValue } };
      },
    });

    const dotsPrimitive = new EntryDotsPrimitive(
      theme === "dark" ? "#38bdf8" : "#0284c7",
      theme === "dark" ? "#0b0f17" : "#f8fafc"
    );
    primaryLine.attachPrimitive?.(dotsPrimitive);

    chartRef.current = chart;
    primaryLineRef.current = primaryLine;
    costLineRef.current = costLine;
    drawdownHistRef.current = ddHist;
    dotsPrimitiveRef.current = dotsPrimitive;

    chart.subscribeCrosshairMove((param) => {
      if (!param.time) {
        setHoveredIso(null);
        return;
      }
      const iso = timeToIsoDate(param.time);
      if (iso && pointByIsoRef.current.has(iso)) {
        setHoveredIso(iso);
      } else {
        setHoveredIso(null);
      }
    });

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.floor(entry.contentRect.width);
        if (w > 0) {
          chart.applyOptions({ width: w });
        }
      }
    });
    ro.observe(container);

    return () => {
      ro.disconnect();
      if (zeroLineRef.current) {
        primaryLine.removePriceLine?.(zeroLineRef.current);
        zeroLineRef.current = null;
      }
      if (avgDdLineRef.current) {
        ddHist.removePriceLine?.(avgDdLineRef.current);
        avgDdLineRef.current = null;
      }
      if (histDdLineRef.current) {
        ddHist.removePriceLine?.(histDdLineRef.current);
        histDdLineRef.current = null;
      }
      primaryLine.detachPrimitive?.(dotsPrimitive);
      chart.remove();
      chartRef.current = null;
      primaryLineRef.current = null;
      costLineRef.current = null;
      drawdownHistRef.current = null;
      dotsPrimitiveRef.current = null;
    };
  }, [hasEnoughBars, theme]);

  useEffect(() => {
    const chart = chartRef.current;
    const primaryLine = primaryLineRef.current;
    const costLine = costLineRef.current;
    const ddHist = drawdownHistRef.current;
    const dots = dotsPrimitiveRef.current;
    if (!chart || !primaryLine || !costLine || !ddHist) return;

    if (zeroLineRef.current) {
      primaryLine.removePriceLine?.(zeroLineRef.current);
      zeroLineRef.current = null;
    }
    if (avgDdLineRef.current) {
      ddHist.removePriceLine?.(avgDdLineRef.current);
      avgDdLineRef.current = null;
    }
    if (histDdLineRef.current) {
      ddHist.removePriceLine?.(histDdLineRef.current);
      histDdLineRef.current = null;
    }
    ddBoundsRef.current = { avgDd: null, histDd: null };

    const isDark = theme === "dark";
    const lastPnl =
      dailySeries.length > 0
        ? dailySeries[dailySeries.length - 1].netUnrealizedPnlDollars
        : 0;

    if (mode === "value_vs_cost") {
      primaryLine.applyOptions?.({
        color: isDark ? "#22d3ee" : "#0891b2",
        visible: true,
        priceFormat: { type: "price", precision: 2, minMove: 0.01 },
      });
      costLine.applyOptions?.({ visible: true });
      ddHist.applyOptions?.({ visible: false });

      primaryLine.setData(
        dailySeries.map((pt) => ({
          time: pt.isoDate as Time,
          value: pt.marketValueDollars,
        }))
      );
      costLine.setData(
        dailySeries.map((pt) => ({
          time: pt.isoDate as Time,
          value: pt.costBasisDollars,
        }))
      );
      ddHist.setData([]);

      dots?.setPoints(
        entryMarkers.map((m) => ({
          isoDate: m.isoDate,
          value: m.marketValueOnEntry,
        })),
        isDark ? "#38bdf8" : "#0284c7",
        isDark ? "#0b0f17" : "#f8fafc"
      );
    } else if (mode === "unrealized_pnl") {
      primaryLine.applyOptions?.({
        color:
          lastPnl >= 0
            ? isDark
              ? "#34d399"
              : "#059669"
            : isDark
              ? "#fb7185"
              : "#e11d48",
        visible: true,
        priceFormat: { type: "price", precision: 2, minMove: 0.01 },
      });
      costLine.applyOptions?.({ visible: false });
      ddHist.applyOptions?.({ visible: false });

      primaryLine.setData(
        dailySeries.map((pt) => ({
          time: pt.isoDate as Time,
          value: pt.netUnrealizedPnlDollars,
        }))
      );
      costLine.setData([]);
      ddHist.setData([]);

      zeroLineRef.current = primaryLine.createPriceLine({
        price: 0,
        color: isDark ? "#64748b" : "#94a3b8",
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: "BE",
      });

      dots?.setPoints(
        entryMarkers.map((m) => ({
          isoDate: m.isoDate,
          value: m.netPnlOnEntry,
        })),
        isDark ? "#38bdf8" : "#0284c7",
        isDark ? "#0b0f17" : "#f8fafc"
      );
    } else {
      const validAvgDd =
        rangeAvgDrawdownPct !== null && Number.isFinite(rangeAvgDrawdownPct)
          ? rangeAvgDrawdownPct
          : null;
      const validHistDd =
        historicalAvgDrawdownPct !== null &&
        historicalAvgDrawdownPct !== undefined &&
        Number.isFinite(historicalAvgDrawdownPct)
          ? historicalAvgDrawdownPct
          : null;
      ddBoundsRef.current = { avgDd: validAvgDd, histDd: validHistDd };

      primaryLine.applyOptions?.({ visible: false });
      costLine.applyOptions?.({ visible: false });
      ddHist.applyOptions?.({ visible: true });

      primaryLine.setData([]);
      costLine.setData([]);
      ddHist.setData(
        dailySeries.map((pt) => ({
          time: pt.isoDate as Time,
          value: pt.drawdownPct,
          color:
            pt.drawdownPct < -1e-6
              ? isDark
                ? "rgba(251, 113, 133, 0.75)"
                : "rgba(225, 29, 72, 0.7)"
              : isDark
                ? "rgba(100, 116, 139, 0.25)"
                : "rgba(148, 163, 184, 0.25)",
        }))
      );
      dots?.setPoints([], isDark ? "#38bdf8" : "#0284c7", isDark ? "#0b0f17" : "#f8fafc");

      if (validAvgDd !== null) {
        avgDdLineRef.current = ddHist.createPriceLine({
          price: validAvgDd,
          color: isDark ? "#f59e0b" : "#d97706",
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: `Avg DD (${zoom})`,
        });
      }
      if (validHistDd !== null) {
        histDdLineRef.current = ddHist.createPriceLine({
          price: validHistDd,
          color: isDark ? "#38bdf8" : "#0284c7",
          lineWidth: 1,
          lineStyle: LineStyle.LargeDashed,
          axisLabelVisible: true,
          title: "Hist DD",
        });
      }
    }

    const timeScale = chart.timeScale();
    if (zoom === "ALL" || dailySeries.length === 0) {
      timeScale.fitContent();
    } else {
      const lastIso = dailySeries[dailySeries.length - 1].isoDate;
      const cutoff = resolveCutoffIso(lastIso, zoom);
      if (cutoff && typeof timeScale.setVisibleRange === "function") {
        timeScale.setVisibleRange({
          from: cutoff as Time,
          to: lastIso as Time,
        });
      } else {
        timeScale.fitContent();
      }
    }
  }, [
    dailySeries,
    entryMarkers,
    mode,
    zoom,
    theme,
    rangeAvgDrawdownPct,
    historicalAvgDrawdownPct,
  ]);

  if (!hasEnoughBars) {
    return (
      <div
        data-testid="bhp-chart-insufficient"
        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0b0f17] p-6 text-center text-xs text-slate-500 dark:text-slate-400 flex flex-col items-center gap-2"
      >
        <Activity className="w-4 h-4 text-slate-400" />
        <span>
          At least 2 closed 1D bars since the first entry are required to render the
          performance chart.
        </span>
      </div>
    );
  }

  return (
    <div data-testid="bhp-chart-container" className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className="flex items-center gap-1 overflow-x-auto"
          role="group"
          aria-label="Buy and Hold chart view"
        >
          {(
            [
              { id: "value_vs_cost", label: "Value vs. Cost Basis" },
              { id: "unrealized_pnl", label: "Unrealized PnL" },
              { id: "drawdown_pct", label: "Drawdown %" },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              data-testid={`bhp-chart-mode-${item.id}`}
              aria-pressed={mode === item.id}
              onClick={() => setMode(item.id)}
              className={`shrink-0 px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors whitespace-nowrap ${
                mode === item.id
                  ? "bg-cyan-600 text-white border-cyan-600"
                  : "border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b0f17] text-slate-600 dark:text-slate-300 hover:border-cyan-500"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div
          className="flex items-center gap-1"
          role="group"
          aria-label="Buy and Hold chart zoom"
        >
          {ZOOM_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              data-testid={`bhp-chart-zoom-${preset}`}
              aria-pressed={zoom === preset}
              onClick={() => setZoom(preset)}
              className={`px-2 py-1 rounded text-[11px] font-mono border transition-colors ${
                zoom === preset
                  ? "border-slate-400 dark:border-slate-500 bg-slate-200/70 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-semibold"
                  : "border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
              }`}
            >
              {preset}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0b0f17] p-2.5 space-y-2">
        {activePoint && (
          <div
            data-testid="bhp-chart-readout"
            className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums px-1"
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {activePoint.isoDate}
              </span>
              <span className="text-slate-500 dark:text-slate-400">
                Val{" "}
                <strong className="text-slate-900 dark:text-slate-100">
                  {formatMoneyInCurrency(activePoint.marketValueDollars, currency)}
                </strong>
              </span>
              <span className="text-slate-500 dark:text-slate-400">
                Cost{" "}
                <strong className="text-slate-700 dark:text-slate-200">
                  {formatMoneyInCurrency(activePoint.costBasisDollars, currency)}
                </strong>
              </span>
              <span
                className={
                  activePoint.netUnrealizedPnlDollars >= 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-rose-600 dark:text-rose-400"
                }
              >
                PnL{" "}
                {formatMoneyInCurrency(activePoint.netUnrealizedPnlDollars, currency, {
                  signed: true,
                })}
              </span>
              <span className="text-rose-600 dark:text-rose-400">
                DD {activePoint.drawdownPct.toFixed(2)}%
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {mode === "drawdown_pct" && (
                <div
                  data-testid="bhp-chart-dd-averages"
                  className="flex flex-wrap items-center gap-x-3 gap-y-1"
                >
                  {rangeAvgDrawdownPct !== null &&
                    Number.isFinite(rangeAvgDrawdownPct) && (
                      <span
                        data-testid="bhp-chart-avg-dd"
                        className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-400"
                        title={`Mean TWR drawdown across the selected ${zoom} window (${rangeBarCount.toLocaleString("en-US")} bars, including 0% peak days)`}
                      >
                        <svg
                          aria-hidden="true"
                          width="16"
                          height="4"
                          viewBox="0 0 16 4"
                          className="shrink-0"
                        >
                          <line
                            x1="0"
                            y1="2"
                            x2="16"
                            y2="2"
                            stroke="currentColor"
                            strokeWidth="1.5"
                            strokeDasharray="3 2"
                          />
                        </svg>
                        <span>
                          Avg DD ({zoom}) {formatDdPct(rangeAvgDrawdownPct)}
                        </span>
                      </span>
                    )}
                  {historicalAvgDrawdownPct !== null &&
                  historicalAvgDrawdownPct !== undefined &&
                  Number.isFinite(historicalAvgDrawdownPct) ? (
                    <span
                      data-testid="bhp-chart-hist-dd"
                      className="inline-flex items-center gap-1.5 text-sky-700 dark:text-sky-400"
                      title={
                        historicalStartIsoDate && historicalDrawdownBars > 0
                          ? `Full asset close drawdown average since ${historicalStartIsoDate} (${historicalDrawdownBars.toLocaleString("en-US")} bars, including 0% peak days)`
                          : "Full asset close drawdown average across all loaded 1D history (including 0% peak days)"
                      }
                    >
                      <svg
                        aria-hidden="true"
                        width="16"
                        height="4"
                        viewBox="0 0 16 4"
                        className="shrink-0"
                      >
                        <line
                          x1="0"
                          y1="2"
                          x2="16"
                          y2="2"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          strokeDasharray="6 3"
                        />
                      </svg>
                      <span>Hist DD {formatDdPct(historicalAvgDrawdownPct)}</span>
                    </span>
                  ) : (
                    <span
                      data-testid="bhp-chart-hist-dd"
                      className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400"
                      title="Historical 1D close series unavailable (fewer than 2 valid bars)"
                    >
                      <svg
                        aria-hidden="true"
                        width="16"
                        height="4"
                        viewBox="0 0 16 4"
                        className="shrink-0"
                      >
                        <line
                          x1="0"
                          y1="2"
                          x2="16"
                          y2="2"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          strokeDasharray="6 3"
                        />
                      </svg>
                      <span>Hist DD —</span>
                    </span>
                  )}
                </div>
              )}

              {activeMarkers.length > 0 && (
                <span className="px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-800 dark:text-cyan-300 border border-cyan-500/30">
                  Entry:{" "}
                  {activeMarkers
                    .map(
                      (m) =>
                        `${m.cohortId} (+${formatMoneyInCurrency(m.allocation, currency, { decimals: 0 })})`
                    )
                    .join(", ")}
                </span>
              )}
            </div>
          </div>
        )}

        <div ref={containerRef} className="w-full h-[240px]" />
      </div>
    </div>
  );
}
