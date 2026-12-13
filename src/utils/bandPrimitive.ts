import {
  MismatchDirection,
  type AutoscaleInfo,
  type IChartApiBase,
  type IPrimitivePaneRenderer,
  type IPrimitivePaneView,
  type ISeriesApi,
  type ISeriesPrimitive,
  type Logical,
  type PrimitivePaneViewZOrder,
  type SeriesAttachedParameter,
  type SeriesType,
  type Time,
} from "lightweight-charts";
import type { ThemeMode } from "../types/market";
import { hexToRgba, type RollingLogBandPoint } from "./bands";
import { timeToIsoDate } from "./chartOptions";

type CanvasTarget2D = Parameters<IPrimitivePaneRenderer["draw"]>[0];

export interface RollingBandPrimitiveOptions {
  points: readonly RollingLogBandPoint[];
  color: string;
  multiSeries: boolean;
  theme: ThemeMode;
}

interface ProjectedPoint {
  x: number;
  yVal: number;
  yUpper: number;
  yLower: number;
}

function lowerBoundIso(
  points: readonly RollingLogBandPoint[],
  target: string
): number {
  let lo = 0;
  let hi = points.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid].isoDate < target) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

function upperBoundIso(
  points: readonly RollingLogBandPoint[],
  target: string
): number {
  let lo = 0;
  let hi = points.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid].isoDate <= target) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

class RollingBandRenderer implements IPrimitivePaneRenderer {
  private readonly getContext: () => {
    chart: IChartApiBase<Time> | null;
    series: ISeriesApi<SeriesType, Time> | null;
    options: RollingBandPrimitiveOptions;
  };

  constructor(
    getContext: () => {
      chart: IChartApiBase<Time> | null;
      series: ISeriesApi<SeriesType, Time> | null;
      options: RollingBandPrimitiveOptions;
    }
  ) {
    this.getContext = getContext;
  }

  draw(target: CanvasTarget2D): void {
    const { chart, series, options } = this.getContext();
    if (!chart || !series || options.points.length < 2) {
      return;
    }
    if (series.options().visible === false) {
      return;
    }

    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const { width, height } = mediaSize;
      if (width <= 0 || height <= 0) {
        return;
      }

      const { points, color, multiSeries, theme } = options;
      const timeScale = chart.timeScale();

      let startIdx = 0;
      let endIdx = points.length - 1;
      try {
        const visibleRange = timeScale.getVisibleRange();
        if (visibleRange) {
          const fromIso = timeToIsoDate(visibleRange.from);
          const toIso = timeToIsoDate(visibleRange.to);
          if (fromIso && toIso) {
            if (
              fromIso > points[points.length - 1].isoDate ||
              toIso < points[0].isoDate
            ) {
              return;
            }
            const first = lowerBoundIso(points, fromIso);
            const afterLast = upperBoundIso(points, toIso);
            startIdx = Math.max(0, first - 1);
            endIdx = Math.min(points.length - 1, afterLast);
          }
        }
      } catch {
        // Fallback to full point array if timeScale range is unavailable
      }

      if (endIdx - startIdx < 1) {
        return;
      }

      // Project points into contiguous segments to avoid bridging across missing coords
      const runs: ProjectedPoint[][] = [];
      let currentRun: ProjectedPoint[] = [];

      for (let i = startIdx; i <= endIdx; i++) {
        const pt = points[i];
        const x = timeScale.timeToCoordinate(pt.isoDate as Time);
        const yVal = series.priceToCoordinate(pt.value);
        const yUpper = series.priceToCoordinate(pt.upper);
        const yLower = series.priceToCoordinate(pt.lower);

        if (
          x === null ||
          yVal === null ||
          yUpper === null ||
          yLower === null ||
          !Number.isFinite(x) ||
          !Number.isFinite(yVal) ||
          !Number.isFinite(yUpper) ||
          !Number.isFinite(yLower)
        ) {
          if (currentRun.length >= 2) {
            runs.push(currentRun);
          }
          currentRun = [];
          continue;
        }

        currentRun.push({ x, yVal, yUpper, yLower });
      }
      if (currentRun.length >= 2) {
        runs.push(currentRun);
      }

      if (runs.length === 0) {
        return;
      }

      const isDark = theme === "dark";
      const corridorAlpha = multiSeries
        ? isDark
          ? 0.075
          : 0.065
        : isDark
          ? 0.15
          : 0.13;
      const breachAlpha = multiSeries
        ? isDark
          ? 0.34
          : 0.28
        : isDark
          ? 0.42
          : 0.35;
      const edgeAlpha = multiSeries ? 0.42 : 0.62;

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, width, height);
      ctx.clip();

      for (const run of runs) {
        // 1. Interior shaded corridor [-kσ, +kσ]
        ctx.beginPath();
        ctx.moveTo(run[0].x, run[0].yUpper);
        for (let i = 1; i < run.length; i++) {
          ctx.lineTo(run[i].x, run[i].yUpper);
        }
        for (let i = run.length - 1; i >= 0; i--) {
          ctx.lineTo(run[i].x, run[i].yLower);
        }
        ctx.closePath();
        ctx.fillStyle = hexToRgba(color, corridorAlpha);
        ctx.fill();

        // 2. Outside-band breach excursion pockets (upper & lower, exact boundary crossings)
        ctx.fillStyle = hexToRgba(color, breachAlpha);
        for (const side of ["upper", "lower"] as const) {
          for (let i = 0; i < run.length - 1; i++) {
            const p0 = run[i];
            const p1 = run[i + 1];
            const yb0 = side === "upper" ? p0.yUpper : p0.yLower;
            const yb1 = side === "upper" ? p1.yUpper : p1.yLower;
            // Media y=0 is top of canvas: upper breach has yVal < yUpper; lower has yVal > yLower
            const d0 = side === "upper" ? yb0 - p0.yVal : p0.yVal - yb0;
            const d1 = side === "upper" ? yb1 - p1.yVal : p1.yVal - yb1;

            if (d0 <= 0 && d1 <= 0) {
              continue;
            }

            ctx.beginPath();
            if (d0 >= 0 && d1 >= 0) {
              ctx.moveTo(p0.x, p0.yVal);
              ctx.lineTo(p1.x, p1.yVal);
              ctx.lineTo(p1.x, yb1);
              ctx.lineTo(p0.x, yb0);
            } else {
              const denom = d0 - d1;
              const t = denom !== 0 ? d0 / denom : 0;
              const xc = p0.x + (p1.x - p0.x) * t;
              const yc = yb0 + (yb1 - yb0) * t;
              if (d0 > 0) {
                ctx.moveTo(p0.x, p0.yVal);
                ctx.lineTo(xc, yc);
                ctx.lineTo(p0.x, yb0);
              } else {
                ctx.moveTo(xc, yc);
                ctx.lineTo(p1.x, p1.yVal);
                ctx.lineTo(p1.x, yb1);
              }
            }
            ctx.closePath();
            ctx.fill();
          }
        }

        // 3. Thin dashed upper & lower band boundaries (no rolling-mean midline)
        ctx.save();
        ctx.strokeStyle = hexToRgba(color, edgeAlpha);
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);

        ctx.beginPath();
        ctx.moveTo(run[0].x, run[0].yUpper);
        for (let i = 1; i < run.length; i++) {
          ctx.lineTo(run[i].x, run[i].yUpper);
        }
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(run[0].x, run[0].yLower);
        for (let i = 1; i < run.length; i++) {
          ctx.lineTo(run[i].x, run[i].yLower);
        }
        ctx.stroke();

        ctx.restore();
      }

      ctx.restore();
    });
  }
}

class RollingBandPaneView implements IPrimitivePaneView {
  private readonly paneRenderer: RollingBandRenderer;
  private readonly hasDrawablePoints: () => boolean;

  constructor(
    getContext: () => {
      chart: IChartApiBase<Time> | null;
      series: ISeriesApi<SeriesType, Time> | null;
      options: RollingBandPrimitiveOptions;
    }
  ) {
    this.paneRenderer = new RollingBandRenderer(getContext);
    this.hasDrawablePoints = () => {
      const ctx = getContext();
      return Boolean(ctx.chart && ctx.series && ctx.options.points.length >= 2);
    };
  }

  zOrder(): PrimitivePaneViewZOrder {
    return "bottom";
  }

  renderer(): IPrimitivePaneRenderer | null {
    return this.hasDrawablePoints() ? this.paneRenderer : null;
  }
}

export class RollingBandPrimitive implements ISeriesPrimitive<Time> {
  private chart: IChartApiBase<Time> | null = null;
  private series: ISeriesApi<SeriesType, Time> | null = null;
  private requestUpdate: (() => void) | null = null;
  private options: RollingBandPrimitiveOptions;
  private readonly paneViewsList: readonly IPrimitivePaneView[];

  constructor(options: RollingBandPrimitiveOptions) {
    this.options = options;
    this.paneViewsList = [
      new RollingBandPaneView(() => ({
        chart: this.chart,
        series: this.series,
        options: this.options,
      })),
    ];
  }

  attached(param: SeriesAttachedParameter<Time, SeriesType>): void {
    this.chart = param.chart;
    this.series = param.series;
    this.requestUpdate = param.requestUpdate;
    this.requestUpdate();
  }

  detached(): void {
    this.chart = null;
    this.series = null;
    this.requestUpdate = null;
  }

  update(nextOptions: RollingBandPrimitiveOptions): void {
    this.options = nextOptions;
    this.requestUpdate?.();
  }

  getOptions(): RollingBandPrimitiveOptions {
    return this.options;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this.paneViewsList;
  }

  autoscaleInfo(
    startTimePoint: Logical,
    endTimePoint: Logical
  ): AutoscaleInfo | null {
    const { points } = this.options;
    if (!this.series || points.length === 0) {
      return null;
    }
    if (this.series.options().visible === false) {
      return null;
    }

    const startData = this.series.dataByIndex(
      startTimePoint,
      MismatchDirection.NearestRight
    );
    const endData = this.series.dataByIndex(
      endTimePoint,
      MismatchDirection.NearestLeft
    );
    if (!startData || !endData) {
      return null;
    }

    const fromIso = timeToIsoDate(startData.time);
    const toIso = timeToIsoDate(endData.time);
    if (!fromIso || !toIso || fromIso > toIso) {
      return null;
    }

    const startIdx = lowerBoundIso(points, fromIso);
    const endExclusive = upperBoundIso(points, toIso);
    if (startIdx >= endExclusive) {
      return null;
    }

    let minValue = Number.POSITIVE_INFINITY;
    let maxValue = Number.NEGATIVE_INFINITY;
    for (let i = startIdx; i < endExclusive; i++) {
      const pt = points[i];
      if (Number.isFinite(pt.lower) && pt.lower > 0 && pt.lower < minValue) {
        minValue = pt.lower;
      }
      if (Number.isFinite(pt.upper) && pt.upper > 0 && pt.upper > maxValue) {
        maxValue = pt.upper;
      }
    }

    if (
      !Number.isFinite(minValue) ||
      !Number.isFinite(maxValue) ||
      minValue <= 0 ||
      maxValue < minValue
    ) {
      return null;
    }

    return {
      priceRange: {
        minValue,
        maxValue,
      },
    };
  }
}
