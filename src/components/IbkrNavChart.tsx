import { useEffect, useMemo, useRef, useState } from "react";
import {
  AreaSeries,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from "lightweight-charts";
import type { IbkrNavPoint } from "../types/ibkr";
import type { Interval, ThemeMode } from "../types/market";
import { getBaseChartOptions } from "../utils/chartOptions";
import { formatMoneyInCurrency } from "../utils/format";

type NavRangeKey = "3M" | "6M" | "YTD" | "1Y" | "ALL";

interface IbkrNavChartProps {
  theme: ThemeMode;
  baseCurrency: string;
  history: readonly IbkrNavPoint[];
}

function isoDateToEpoch(iso: string): UTCTimestamp {
  return Math.floor(Date.parse(`${iso}T00:00:00Z`) / 1000) as UTCTimestamp;
}

export function IbkrNavChart({ theme, baseCurrency, history }: IbkrNavChartProps) {
  const [range, setRange] = useState<NavRangeKey>("1Y");
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<"Area"> | null>(null);
  const intervalRef = useRef<Interval>("1D");

  // lightweight-charts throws on unsorted / duplicate / NaN times, so normalize
  // once up front (last point wins for a duplicated date) and let the range
  // filter, delta badge and series all share the same chronological data.
  const sortedHistory = useMemo(() => {
    const byDate = new Map<string, IbkrNavPoint>();
    for (const pt of history) {
      if (Number.isFinite(isoDateToEpoch(pt.date)) && Number.isFinite(pt.total_base)) {
        byDate.set(pt.date, pt);
      }
    }
    return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  }, [history]);

  const filteredPoints = useMemo(() => {
    if (sortedHistory.length === 0) return [];
    if (range === "ALL") return sortedHistory;
    const lastDate = sortedHistory[sortedHistory.length - 1].date;
    const latest = Date.parse(`${lastDate}T00:00:00Z`);
    let cutoff = 0;
    if (range === "YTD") {
      cutoff = Date.parse(`${lastDate.slice(0, 4)}-01-01T00:00:00Z`);
    } else if (range === "3M") {
      cutoff = latest - 92 * 86_400_000;
    } else if (range === "6M") {
      cutoff = latest - 183 * 86_400_000;
    } else {
      cutoff = latest - 366 * 86_400_000;
    }
    const subset = sortedHistory.filter(
      (pt) => Date.parse(`${pt.date}T00:00:00Z`) >= cutoff
    );
    return subset.length >= 2 ? subset : sortedHistory;
  }, [sortedHistory, range]);

  const seriesData = useMemo(
    () =>
      filteredPoints.map((pt) => ({
        time: isoDateToEpoch(pt.date),
        value: pt.total_base,
      })),
    [filteredPoints]
  );

  const rangeDelta = useMemo(() => {
    if (filteredPoints.length < 2) return null;
    const first = filteredPoints[0].total_base;
    const last = filteredPoints[filteredPoints.length - 1].total_base;
    const diff = last - first;
    const pct = Math.abs(first) > 1e-9 ? (diff / Math.abs(first)) * 100 : 0;
    return { diff, pct };
  }, [filteredPoints]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || seriesData.length < 2) return undefined;

    const chart = createChart(el, {
      ...getBaseChartOptions(theme, intervalRef),
      height: 220,
      width: el.clientWidth || 640,
      handleScroll: false,
      handleScale: false,
      rightPriceScale: {
        borderVisible: false,
      },
      timeScale: {
        borderVisible: false,
        timeVisible: false,
      },
    });
    const series = chart.addSeries(AreaSeries, {
      lineColor: "#2563eb",
      topColor: "rgba(37, 99, 235, 0.24)",
      bottomColor: "rgba(37, 99, 235, 0.01)",
      lineWidth: 2,
      priceFormat: {
        type: "price",
        precision: 2,
        minMove: 0.01,
      },
    });
    series.setData(seriesData);
    chart.timeScale().fitContent();
    chartRef.current = chart;
    seriesRef.current = series;

    const observer = new ResizeObserver(() => {
      if (!containerRef.current || !chartRef.current) return;
      const w = containerRef.current.clientWidth;
      if (w > 0) {
        chartRef.current.applyOptions({ width: w });
      }
    });
    observer.observe(el);

    return () => {
      observer.disconnect();
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
    };
  }, [seriesData.length >= 2]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!chartRef.current || !seriesRef.current) return;
    chartRef.current.applyOptions({
      ...getBaseChartOptions(theme, intervalRef),
      handleScroll: false,
      handleScale: false,
    });
    seriesRef.current.setData(seriesData);
    chartRef.current.timeScale().fitContent();
  }, [theme, seriesData]);

  return (
    <div
      data-testid="ibkr-nav-chart"
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131b2b] p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              NAV Equity Curve ({baseCurrency} Base)
            </h2>
            {rangeDelta && (
              <span
                className={`text-xs font-mono tabular-nums font-medium ${
                  rangeDelta.diff >= 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-rose-600 dark:text-rose-400"
                }`}
              >
                {formatMoneyInCurrency(rangeDelta.diff, baseCurrency, {
                  signed: true,
                  decimals: 2,
                })}{" "}
                ({rangeDelta.diff >= 0 ? "+" : ""}
                {rangeDelta.pct.toFixed(2)}%)
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Official daily snapshots from IBKR Flex{" "}
            <span className="font-mono">EquitySummaryInBase</span>
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] p-0.5 text-xs">
          {(["3M", "6M", "YTD", "1Y", "ALL"] as const).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setRange(key)}
              className={`px-2.5 py-1 rounded-md font-mono font-medium transition-colors ${
                range === key
                  ? "bg-blue-600 text-white"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
              }`}
            >
              {key}
            </button>
          ))}
        </div>
      </div>

      {seriesData.length < 2 ? (
        <div className="h-[140px] rounded-lg border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] flex items-center justify-center px-4 text-center text-xs text-slate-500 dark:text-slate-400">
          Enable <span className="font-mono mx-1">Equity Summary in Base</span> in your
          Activity Flex Query (with at least 2 days of history) to plot your NAV equity
          curve.
        </div>
      ) : (
        <div ref={containerRef} className="w-full h-[220px]" />
      )}
    </div>
  );
}
