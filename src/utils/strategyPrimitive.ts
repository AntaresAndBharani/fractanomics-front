import {
  type AutoscaleInfo,
  type IChartApiBase,
  type IPrimitivePaneRenderer,
  type IPrimitivePaneView,
  type ISeriesApi,
  type ISeriesPrimitive,
  type PrimitivePaneViewZOrder,
  type SeriesAttachedParameter,
  type SeriesType,
  type Time,
} from "lightweight-charts";
import type {
  ExecutionLegType,
  ScheduledExitProjection,
  StrategyChartEvent,
  StrategyNormCrossover,
  TradeCohort,
} from "../strategies/types";
import type { Candle, ThemeMode } from "../types/market";
import { hexToRgba } from "./bands";
import { timeToIsoDate } from "./chartOptions";

type CanvasTarget2D = Parameters<IPrimitivePaneRenderer["draw"]>[0];

export interface StrategyLayerVisibility {
  showMarkers: boolean;
  showSlLines: boolean;
  showGuides: boolean;
}

export const DEFAULT_STRATEGY_LAYER_VISIBILITY: StrategyLayerVisibility = {
  showMarkers: true,
  showSlLines: true,
  showGuides: true,
};

export interface StrategyPricePrimitiveOptions {
  enabled: boolean;
  cohorts: readonly TradeCohort[];
  events: readonly StrategyChartEvent[];
  scheduledProjections: readonly ScheduledExitProjection[];
  candles: readonly Candle[];
  isoDateByTime: ReadonlyMap<number, Time>;
  lastClosedIsoDate: string | null;
  activeCohortId: string | null;
  layers: StrategyLayerVisibility;
  theme: ThemeMode;
}

export interface StrategyNormPrimitiveOptions {
  enabled: boolean;
  crossovers: readonly StrategyNormCrossover[];
  isoDateByTime: ReadonlyMap<number, Time>;
  theme: ThemeMode;
}

const DAY_SECONDS = 86_400;

interface StrategyPalette {
  entry: string;
  tp1: string;
  tp23: string;
  slInitial: string;
  slBe: string;
  timeStop: string;
  clusterBg: string;
  clusterText: string;
  guideLine: string;
  pillBg: string;
  pillText: string;
  pillBorder: string;
  focusRibbon: string;
}

function getPalette(theme: ThemeMode): StrategyPalette {
  if (theme === "dark") {
    return {
      entry: "#06b6d4",
      tp1: "#10b981",
      tp23: "#34d399",
      slInitial: "#f43f5e",
      slBe: "#38bdf8",
      timeStop: "#f59e0b",
      clusterBg: "#4f46e5",
      clusterText: "#f8fafc",
      guideLine: "rgba(56, 189, 248, 0.55)",
      pillBg: "rgba(15, 23, 42, 0.9)",
      pillText: "#e2e8f0",
      pillBorder: "rgba(148, 163, 184, 0.45)",
      focusRibbon: hexToRgba("#06b6d4", 0.08),
    };
  }
  return {
    entry: "#0e7490",
    tp1: "#047857",
    tp23: "#059669",
    slInitial: "#e11d48",
    slBe: "#0284c7",
    timeStop: "#b45309",
    clusterBg: "#4338ca",
    clusterText: "#ffffff",
    guideLine: "rgba(2, 132, 199, 0.55)",
    pillBg: "rgba(255, 255, 255, 0.94)",
    pillText: "#0f172a",
    pillBorder: "rgba(100, 116, 139, 0.45)",
    focusRibbon: hexToRgba("#0e7490", 0.07),
  };
}

function kindShortLabel(kind: ExecutionLegType): string {
  switch (kind) {
    case "entry":
      return "IN";
    case "tp1":
      return "TP1";
    case "tp2":
      return "TP2";
    case "tp3":
      return "TP3";
    case "sl_initial":
      return "SL";
    case "sl_breakeven":
      return "BE";
    case "time_stop":
      return "TS";
    case "portfolio_exit":
      return "PX";
  }
}

function kindColor(kind: ExecutionLegType, palette: StrategyPalette): string {
  switch (kind) {
    case "entry":
      return palette.entry;
    case "tp1":
      return palette.tp1;
    case "tp2":
    case "tp3":
      return palette.tp23;
    case "sl_initial":
      return palette.slInitial;
    case "sl_breakeven":
      return palette.slBe;
    case "time_stop":
    case "portfolio_exit":
      return palette.timeStop;
  }
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawGeometricGlyph(
  ctx: CanvasRenderingContext2D,
  kind: ExecutionLegType,
  cx: number,
  cy: number,
  size: number,
  color: string,
  outlineColor: string
): void {
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = outlineColor;
  ctx.lineWidth = 1.25;

  if (kind === "entry") {
    // Upward pentagon
    ctx.beginPath();
    ctx.moveTo(cx, cy - size);
    ctx.lineTo(cx + size * 0.85, cy - size * 0.15);
    ctx.lineTo(cx + size * 0.6, cy + size * 0.85);
    ctx.lineTo(cx - size * 0.6, cy + size * 0.85);
    ctx.lineTo(cx - size * 0.85, cy - size * 0.15);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (kind === "tp1") {
    // Diamond
    ctx.beginPath();
    ctx.moveTo(cx, cy - size);
    ctx.lineTo(cx + size * 0.9, cy);
    ctx.lineTo(cx, cy + size);
    ctx.lineTo(cx - size * 0.9, cy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (kind === "tp2" || kind === "tp3") {
    // Circle with crisp ring
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.72, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (kind === "sl_initial") {
    // Octagon + X
    ctx.beginPath();
    const k = 0.42;
    ctx.moveTo(cx - size * k, cy - size);
    ctx.lineTo(cx + size * k, cy - size);
    ctx.lineTo(cx + size, cy - size * k);
    ctx.lineTo(cx + size, cy + size * k);
    ctx.lineTo(cx + size * k, cy + size);
    ctx.lineTo(cx - size * k, cy + size);
    ctx.lineTo(cx - size, cy + size * k);
    ctx.lineTo(cx - size, cy - size * k);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.4;
    const arm = size * 0.42;
    ctx.beginPath();
    ctx.moveTo(cx - arm, cy - arm);
    ctx.lineTo(cx + arm, cy + arm);
    ctx.moveTo(cx + arm, cy - arm);
    ctx.lineTo(cx - arm, cy + arm);
    ctx.stroke();
  } else if (kind === "sl_breakeven") {
    // Shield shape
    ctx.beginPath();
    ctx.moveTo(cx, cy + size);
    ctx.lineTo(cx + size * 0.82, cy + size * 0.15);
    ctx.lineTo(cx + size * 0.82, cy - size * 0.75);
    ctx.lineTo(cx - size * 0.82, cy - size * 0.75);
    ctx.lineTo(cx - size * 0.82, cy + size * 0.15);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    // Time-stop rounded square
    drawRoundedRect(ctx, cx - size * 0.75, cy - size * 0.75, size * 1.5, size * 1.5, 2.5);
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

function getCohortSortPriority(activeCohortId: string | null, cohortId: string): number {
  return activeCohortId === cohortId ? 1 : 0;
}

class StrategyPriceBottomRenderer implements IPrimitivePaneRenderer {
  private readonly getContext: () => {
    chart: IChartApiBase<Time> | null;
    series: ISeriesApi<SeriesType, Time> | null;
    options: StrategyPricePrimitiveOptions;
  };

  constructor(
    getContext: () => {
      chart: IChartApiBase<Time> | null;
      series: ISeriesApi<SeriesType, Time> | null;
      options: StrategyPricePrimitiveOptions;
    }
  ) {
    this.getContext = getContext;
  }

  draw(target: CanvasTarget2D): void {
    const { chart, series, options } = this.getContext();
    if (!chart || !series || !options.enabled || options.candles.length === 0) {
      return;
    }
    if (series.options().visible === false) {
      return;
    }

    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const { width, height } = mediaSize;
      if (width <= 0 || height <= 0) return;

      const timeScale = chart.timeScale();
      const palette = getPalette(options.theme);
      const hasFocus = options.activeCohortId !== null;
      const lastCandle = options.candles[options.candles.length - 1];
      const lastTime = options.isoDateByTime.get(lastCandle.time);
      const lastX = lastTime !== undefined ? timeScale.timeToCoordinate(lastTime) : null;

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, width, height);
      ctx.clip();

      // 1. Focus ribbon for active cohort (if selected)
      if (hasFocus && options.activeCohortId) {
        const focused = options.cohorts.find((c) => c.id === options.activeCohortId);
        if (focused) {
          const entryTime = options.isoDateByTime.get(focused.entryTime);
          const xStart =
            entryTime !== undefined ? timeScale.timeToCoordinate(entryTime) : null;
          let xEnd: number | null = null;
          if (focused.exitTime !== null) {
            const exitTime = options.isoDateByTime.get(focused.exitTime);
            xEnd = exitTime !== undefined ? timeScale.timeToCoordinate(exitTime) : null;
          } else {
            xEnd = width;
          }
          if (xStart !== null || xEnd !== null) {
            const left = Math.max(0, xStart ?? 0);
            const right = Math.min(width, xEnd ?? width);
            if (right > left) {
              ctx.fillStyle = palette.focusRibbon;
              ctx.fillRect(left, 0, right - left, height);
            }
          }
        }
      }

      // 2. SL Step-Lines Layer (Initial SL -> Breakeven SL)
      if (options.layers.showSlLines) {
        const sortedCohorts = [...options.cohorts].sort(
          (a, b) =>
            getCohortSortPriority(options.activeCohortId, a.id) -
            getCohortSortPriority(options.activeCohortId, b.id)
        );

        const visibleRange = timeScale.getVisibleRange();
        const visibleFromIso = visibleRange ? timeToIsoDate(visibleRange.from) : null;
        const visibleToIso = visibleRange ? timeToIsoDate(visibleRange.to) : null;

        for (const cohort of sortedCohorts) {
          if (visibleFromIso && cohort.exitIsoDate && cohort.exitIsoDate < visibleFromIso) {
            continue;
          }
          if (visibleToIso && cohort.entryIsoDate > visibleToIso) {
            continue;
          }

          const entryChartTime = options.isoDateByTime.get(cohort.entryTime);
          if (entryChartTime === undefined) continue;
          const xEntry = timeScale.timeToCoordinate(entryChartTime);
          const exitChartTime =
            cohort.exitTime !== null ? options.isoDateByTime.get(cohort.exitTime) : undefined;
          const xExit =
            cohort.exitTime === null
              ? width - 2
              : exitChartTime !== undefined
                ? timeScale.timeToCoordinate(exitChartTime)
                : null;

          const startX =
            xEntry !== null
              ? xEntry
              : cohort.entryIsoDate < (visibleFromIso ?? "")
                ? 0
                : null;
          const endX =
            xExit !== null
              ? xExit
              : cohort.exitIsoDate === null || cohort.exitIsoDate > (visibleToIso ?? "9999-12-31")
                ? width
                : null;
          if (startX === null || endX === null || endX < 0 || startX > width) {
            continue;
          }

          const isFocused = options.activeCohortId === cohort.id;
          ctx.globalAlpha = hasFocus ? (isFocused ? 1.0 : 0.16) : 0.52;
          ctx.lineWidth = isFocused ? 2.25 : 1.25;

          const yInitialSl = series.priceToCoordinate(cohort.initialStopPrice);
          const yEntryBe = series.priceToCoordinate(cohort.entryPrice);

          const tp1ChartTime =
            cohort.tp1Time !== null ? options.isoDateByTime.get(cohort.tp1Time) : undefined;
          const xTp1 =
            tp1ChartTime !== undefined ? timeScale.timeToCoordinate(tp1ChartTime) : null;

          const phase1EndX =
            cohort.tp1Time === null
              ? endX
              : xTp1 !== null
                ? xTp1
                : cohort.tp1IsoDate && cohort.tp1IsoDate < (visibleFromIso ?? "")
                  ? -1
                  : endX;

          // Segment A: Initial SL (dashed rose) from entry to TP1 or exit
          if (
            yInitialSl !== null &&
            Number.isFinite(yInitialSl) &&
            phase1EndX >= startX
          ) {
            ctx.save();
            ctx.strokeStyle = palette.slInitial;
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            ctx.moveTo(Math.max(0, startX), yInitialSl);
            ctx.lineTo(Math.min(width, phase1EndX), yInitialSl);
            ctx.stroke();
            ctx.restore();
          }

          // Segment B: Breakeven transition + dotted sky ray from TP1 to exit / right edge
          if (
            cohort.tp1Time !== null &&
            yEntryBe !== null &&
            Number.isFinite(yEntryBe)
          ) {
            const beStartX =
              xTp1 !== null
                ? xTp1
                : cohort.tp1IsoDate && cohort.tp1IsoDate < (visibleFromIso ?? "")
                  ? 0
                  : null;
            if (beStartX !== null && endX >= beStartX) {
              if (
                xTp1 !== null &&
                xTp1 >= 0 &&
                xTp1 <= width &&
                yInitialSl !== null &&
                Number.isFinite(yInitialSl)
              ) {
                ctx.save();
                ctx.strokeStyle = palette.slBe;
                ctx.setLineDash([2, 2]);
                ctx.beginPath();
                ctx.moveTo(xTp1, yInitialSl);
                ctx.lineTo(xTp1, yEntryBe);
                ctx.stroke();
                ctx.restore();
              }

              ctx.save();
              ctx.strokeStyle = palette.slBe;
              ctx.setLineDash([2, 3]);
              ctx.beginPath();
              ctx.moveTo(Math.max(0, beStartX), yEntryBe);
              ctx.lineTo(Math.min(width, endX), yEntryBe);
              ctx.stroke();
              ctx.restore();
            }
          }
        }
      }

      // 3. Scheduled Future +7d / +14d Vertical Guides
      if (options.layers.showGuides && options.scheduledProjections.length > 0) {
        if (!hasFocus && (lastX === null || lastX < -40 || lastX > width + 40)) {
          // Do not pin right-edge future guides while zoomed into past historical decades or far future
        } else {
        const lastPrevCandle =
          options.candles.length >= 2 ? options.candles[options.candles.length - 2] : null;
        const lastPrevTime = lastPrevCandle
          ? options.isoDateByTime.get(lastPrevCandle.time)
          : undefined;
        const prevX =
          lastPrevTime !== undefined ? timeScale.timeToCoordinate(lastPrevTime) : null;
        const estBarSpacing =
          lastX !== null && prevX !== null && lastX > prevX ? lastX - prevX : 8;

        for (const proj of options.scheduledProjections) {
          const isFocused = options.activeCohortId === proj.cohortId;
          if (hasFocus && !isFocused) {
            continue;
          }
          const projChartTime = options.isoDateByTime.get(proj.targetTime);
          let xProj: number | null =
            projChartTime !== undefined ? timeScale.timeToCoordinate(projChartTime) : null;
          if (xProj === null && lastX !== null) {
            const daysAhead = Math.max(1, (proj.targetTime - lastCandle.time) / DAY_SECONDS);
            xProj = lastX + daysAhead * estBarSpacing;
          }
          if (xProj === null) continue;
          const clampedX = Math.min(width - 28, Math.max(24, xProj));

          ctx.save();
          ctx.globalAlpha = isFocused ? 0.95 : 0.72;
          ctx.strokeStyle = palette.guideLine;
          ctx.lineWidth = isFocused ? 1.5 : 1;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(clampedX, 18);
          ctx.lineTo(clampedX, height - 4);
          ctx.stroke();
          ctx.restore();

          // Guide label pill near top
          const tag = `${proj.cohortId} ${proj.kind.toUpperCase()} (${proj.targetIsoDate.slice(5)})`;
          ctx.save();
          ctx.font = "600 10px ui-monospace, SFMono-Regular, Menlo, monospace";
          const metrics = ctx.measureText(tag);
          const pillW = Math.ceil(metrics.width) + 10;
          const pillX = Math.min(width - pillW - 4, Math.max(4, clampedX - pillW / 2));
          drawRoundedRect(ctx, pillX, 6, pillW, 16, 4);
          ctx.fillStyle = palette.pillBg;
          ctx.fill();
          ctx.strokeStyle = palette.pillBorder;
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.fillStyle = palette.pillText;
          ctx.textBaseline = "middle";
          ctx.textAlign = "left";
          ctx.fillText(tag, pillX + 5, 14);
          ctx.restore();
        }
        }
      }

      ctx.restore();
    });
  }
}

class StrategyPriceTopRenderer implements IPrimitivePaneRenderer {
  private readonly getContext: () => {
    chart: IChartApiBase<Time> | null;
    series: ISeriesApi<SeriesType, Time> | null;
    options: StrategyPricePrimitiveOptions;
  };

  constructor(
    getContext: () => {
      chart: IChartApiBase<Time> | null;
      series: ISeriesApi<SeriesType, Time> | null;
      options: StrategyPricePrimitiveOptions;
    }
  ) {
    this.getContext = getContext;
  }

  draw(target: CanvasTarget2D): void {
    const { chart, series, options } = this.getContext();
    if (
      !chart ||
      !series ||
      !options.enabled ||
      !options.layers.showMarkers ||
      options.events.length === 0 ||
      options.candles.length === 0
    ) {
      return;
    }
    if (series.options().visible === false) {
      return;
    }

    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const { width, height } = mediaSize;
      if (width <= 0 || height <= 0) return;

      const timeScale = chart.timeScale();
      const visibleRange = timeScale.getVisibleRange();
      const visibleFromIso = visibleRange ? timeToIsoDate(visibleRange.from) : null;
      const visibleToIso = visibleRange ? timeToIsoDate(visibleRange.to) : null;
      const logicalRange = timeScale.getVisibleLogicalRange();
      const visibleBars = logicalRange
        ? Math.max(1, logicalRange.to - logicalRange.from)
        : options.candles.length;

      const denseMode =
        visibleBars > 750 || width < 640 || (visibleBars > 450 && width < 1024);
      const palette = getPalette(options.theme);
      const outlineColor = options.theme === "dark" ? "#0b0f17" : "#ffffff";
      const hasFocus = options.activeCohortId !== null;

      // Group visible events by bar time so same-bar overlapping markers merge cleanly
      const eventsByTime = new Map<number, StrategyChartEvent[]>();
      for (const evt of options.events) {
        if (visibleFromIso && evt.isoDate < visibleFromIso) continue;
        if (visibleToIso && evt.isoDate > visibleToIso) continue;
        const list = eventsByTime.get(evt.time);
        if (list) {
          list.push(evt);
        } else {
          eventsByTime.set(evt.time, [evt]);
        }
      }

      if (eventsByTime.size === 0) return;

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, width, height);
      ctx.clip();

      for (const [barTime, barEvents] of eventsByTime.entries()) {
        const chartTime = options.isoDateByTime.get(barTime);
        if (chartTime === undefined) continue;
        const x = timeScale.timeToCoordinate(chartTime);
        if (x === null || !Number.isFinite(x) || x < -20 || x > width + 20) {
          continue;
        }

        const candle = options.candles[barEvents[0].barIndex];
        if (!candle) continue;

        // If a cohort is focused and exists in this bar, highlight its event(s); dim others
        const focusedHere = hasFocus
          ? barEvents.filter((e) => e.cohortId === options.activeCohortId)
          : [];

        if (barEvents.length === 1 || focusedHere.length > 0) {
          for (const evt of barEvents) {
            const isFocused = options.activeCohortId === evt.cohortId;
            ctx.globalAlpha = hasFocus ? (isFocused ? 1 : 0.18) : 1;

            const isBelow = evt.kind === "entry";
            const isExactStop =
              evt.kind === "sl_initial" || evt.kind === "sl_breakeven";
            const anchorPrice = isExactStop
              ? evt.price
              : isBelow
                ? candle.low
                : candle.high;
            const yAnchor = series.priceToCoordinate(anchorPrice);
            if (yAnchor === null || !Number.isFinite(yAnchor)) continue;

            const offsetY = isExactStop ? 0 : isBelow ? 11 : -11;
            const cy = Math.max(10, Math.min(height - 10, yAnchor + offsetY));
            const glyphSize = denseMode && !isFocused ? 4.2 : 6.2;
            const color = kindColor(evt.kind, palette);

            drawGeometricGlyph(ctx, evt.kind, x, cy, glyphSize, color, outlineColor);

            if (!denseMode || isFocused) {
              const label = `${evt.cohortId} ${kindShortLabel(evt.kind)}`;
              ctx.font = "600 9.5px ui-monospace, SFMono-Regular, Menlo, monospace";
              const textW = Math.ceil(ctx.measureText(label).width);
              const badgeW = textW + 8;
              const badgeX = Math.min(width - badgeW - 2, Math.max(2, x - badgeW / 2));
              const badgeY = isBelow ? cy + 8 : cy - 22;
              if (badgeY >= 2 && badgeY + 14 <= height - 2) {
                drawRoundedRect(ctx, badgeX, badgeY, badgeW, 14, 3);
                ctx.fillStyle = palette.pillBg;
                ctx.fill();
                ctx.strokeStyle = color;
                ctx.lineWidth = isFocused ? 1.5 : 1;
                ctx.stroke();
                ctx.fillStyle = palette.pillText;
                ctx.textBaseline = "middle";
                ctx.textAlign = "left";
                ctx.fillText(label, badgeX + 4, badgeY + 7);
              }
            }
          }
          continue;
        }

        // Cluster counter for multi-cohort same-bar events when none on this bar is focused
        ctx.globalAlpha = hasFocus ? 0.25 : 0.96;
        const primaryEvt = barEvents[0];
        const yClusterAnchor = series.priceToCoordinate(
          primaryEvt.kind === "entry" ? candle.low : candle.high
        );
        if (yClusterAnchor === null || !Number.isFinite(yClusterAnchor)) continue;
        const cy = Math.max(
          12,
          Math.min(height - 12, yClusterAnchor + (primaryEvt.kind === "entry" ? 13 : -13))
        );

        const clusterLabel = denseMode
          ? `×${barEvents.length}`
          : `${kindShortLabel(primaryEvt.kind)} ×${barEvents.length}`;
        ctx.font = "700 10px ui-monospace, SFMono-Regular, Menlo, monospace";
        const textW = Math.ceil(ctx.measureText(clusterLabel).width);
        const pillW = Math.max(22, textW + 10);
        const pillX = Math.min(width - pillW - 2, Math.max(2, x - pillW / 2));
        drawRoundedRect(ctx, pillX, cy - 8, pillW, 16, 8);
        ctx.fillStyle = palette.clusterBg;
        ctx.fill();
        ctx.strokeStyle = outlineColor;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = palette.clusterText;
        ctx.textBaseline = "middle";
        ctx.textAlign = "center";
        ctx.fillText(clusterLabel, pillX + pillW / 2, cy);
      }

      ctx.restore();
    });
  }
}

class StrategyPricePaneView implements IPrimitivePaneView {
  private readonly paneZOrder: PrimitivePaneViewZOrder;
  private readonly paneRenderer: IPrimitivePaneRenderer;
  private readonly hasContent: () => boolean;

  constructor(
    paneZOrder: PrimitivePaneViewZOrder,
    paneRenderer: IPrimitivePaneRenderer,
    hasContent: () => boolean
  ) {
    this.paneZOrder = paneZOrder;
    this.paneRenderer = paneRenderer;
    this.hasContent = hasContent;
  }

  zOrder(): PrimitivePaneViewZOrder {
    return this.paneZOrder;
  }

  renderer(): IPrimitivePaneRenderer | null {
    return this.hasContent() ? this.paneRenderer : null;
  }
}

export class StrategyPricePrimitive implements ISeriesPrimitive<Time> {
  private chart: IChartApiBase<Time> | null = null;
  private series: ISeriesApi<SeriesType, Time> | null = null;
  private requestUpdate: (() => void) | null = null;
  private options: StrategyPricePrimitiveOptions;
  private readonly paneViewsList: readonly IPrimitivePaneView[];

  constructor(options: StrategyPricePrimitiveOptions) {
    this.options = options;
    const getCtx = () => ({
      chart: this.chart,
      series: this.series,
      options: this.options,
    });
    const hasDrawable = () =>
      Boolean(this.chart && this.series && this.options.enabled && this.options.candles.length > 0);
    this.paneViewsList = [
      new StrategyPricePaneView(
        "bottom",
        new StrategyPriceBottomRenderer(getCtx),
        hasDrawable
      ),
      new StrategyPricePaneView("top", new StrategyPriceTopRenderer(getCtx), hasDrawable),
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

  update(nextOptions: StrategyPricePrimitiveOptions): void {
    this.options = nextOptions;
    this.requestUpdate?.();
  }

  getOptions(): StrategyPricePrimitiveOptions {
    return this.options;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this.paneViewsList;
  }

  autoscaleInfo(): AutoscaleInfo | null {
    return null;
  }
}

class StrategyNormRenderer implements IPrimitivePaneRenderer {
  private readonly getContext: () => {
    chart: IChartApiBase<Time> | null;
    series: ISeriesApi<SeriesType, Time> | null;
    options: StrategyNormPrimitiveOptions;
  };

  constructor(
    getContext: () => {
      chart: IChartApiBase<Time> | null;
      series: ISeriesApi<SeriesType, Time> | null;
      options: StrategyNormPrimitiveOptions;
    }
  ) {
    this.getContext = getContext;
  }

  draw(target: CanvasTarget2D): void {
    const { chart, series, options } = this.getContext();
    if (!chart || !series || !options.enabled || options.crossovers.length === 0) {
      return;
    }
    if (series.options().visible === false) {
      return;
    }

    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const { width, height } = mediaSize;
      if (width <= 0 || height <= 0) return;

      const timeScale = chart.timeScale();
      const visibleRange = timeScale.getVisibleRange();
      const visibleFromIso = visibleRange ? timeToIsoDate(visibleRange.from) : null;
      const visibleToIso = visibleRange ? timeToIsoDate(visibleRange.to) : null;
      const palette = getPalette(options.theme);

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, width, height);
      ctx.clip();

      for (const cross of options.crossovers) {
        if (visibleFromIso && cross.isoDate < visibleFromIso) continue;
        if (visibleToIso && cross.isoDate > visibleToIso) continue;
        const chartTime = options.isoDateByTime.get(cross.time);
        if (chartTime === undefined) continue;
        const x = timeScale.timeToCoordinate(chartTime);
        const y = series.priceToCoordinate(cross.value);
        if (x === null || y === null || !Number.isFinite(x) || !Number.isFinite(y)) {
          continue;
        }
        const color =
          cross.kind === "cross_up_lower_1s" ? palette.entry : palette.tp1;
        const isTrigger = cross.triggeredEntry || cross.triggeredTp1;

        ctx.beginPath();
        ctx.arc(x, y, isTrigger ? 4.5 : 3.5, 0, Math.PI * 2);
        ctx.strokeStyle = color;
        ctx.lineWidth = isTrigger ? 2 : 1.25;
        ctx.globalAlpha = isTrigger ? 0.95 : 0.45;
        ctx.stroke();

        if (isTrigger) {
          ctx.beginPath();
          ctx.arc(x, y, 1.75, 0, Math.PI * 2);
          ctx.fillStyle = color;
          ctx.fill();
        }
      }

      ctx.restore();
    });
  }
}

export class StrategyNormPrimitive implements ISeriesPrimitive<Time> {
  private chart: IChartApiBase<Time> | null = null;
  private series: ISeriesApi<SeriesType, Time> | null = null;
  private requestUpdate: (() => void) | null = null;
  private options: StrategyNormPrimitiveOptions;
  private readonly paneViewsList: readonly IPrimitivePaneView[];

  constructor(options: StrategyNormPrimitiveOptions) {
    this.options = options;
    const renderer = new StrategyNormRenderer(() => ({
      chart: this.chart,
      series: this.series,
      options: this.options,
    }));
    this.paneViewsList = [
      new StrategyPricePaneView(
        "top",
        renderer,
        () => Boolean(this.chart && this.series && this.options.enabled && this.options.crossovers.length > 0)
      ),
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

  update(nextOptions: StrategyNormPrimitiveOptions): void {
    this.options = nextOptions;
    this.requestUpdate?.();
  }

  getOptions(): StrategyNormPrimitiveOptions {
    return this.options;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this.paneViewsList;
  }

  autoscaleInfo(): AutoscaleInfo | null {
    return null;
  }
}
