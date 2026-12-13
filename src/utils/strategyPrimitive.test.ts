import type {
  IChartApiBase,
  ISeriesApi,
  SeriesAttachedParameter,
  Time,
} from "lightweight-charts";
import { describe, expect, it, vi } from "vitest";
import type { ScheduledExitProjection } from "../strategies/types";
import type { Candle } from "../types/market";
import {
  DEFAULT_STRATEGY_LAYER_VISIBILITY,
  StrategyPricePrimitive,
} from "./strategyPrimitive";

function createCanvasMock() {
  const fillTextCalls: string[] = [];
  const moveToCalls: Array<[number, number]> = [];
  const ctx = {
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    moveTo: vi.fn((x: number, y: number) => moveToCalls.push([x, y])),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    arc: vi.fn(),
    fillRect: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    setLineDash: vi.fn(),
    measureText: vi.fn((t: string) => ({ width: t.length * 6 })),
    fillText: vi.fn((text: string) => fillTextCalls.push(text)),
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    globalAlpha: 1,
    font: "",
    textBaseline: "alphabetic" as CanvasTextBaseline,
    textAlign: "left" as CanvasTextAlign,
  };
  const target = {
    useMediaCoordinateSpace: (
      cb: (scope: {
        context: CanvasRenderingContext2D;
        mediaSize: { width: number; height: number };
      }) => void
    ) => {
      cb({
        context: ctx as unknown as CanvasRenderingContext2D,
        mediaSize: { width: 800, height: 400 },
      });
    },
  };
  return { target, fillTextCalls, moveToCalls };
}

describe("StrategyPricePrimitive", () => {
  it("always returns null from autoscaleInfo and suppresses future guides when last candle is off-screen right (historical zoom)", () => {
    const t0 = 1764000000;
    const t1 = t0 + 86400;
    const tFuture = t1 + 7 * 86400;
    const candles: Candle[] = [
      { time: t0, open: 100, high: 102, low: 99, close: 101, volume: 1000 },
      { time: t1, open: 101, high: 103, low: 100, close: 102, volume: 1000 },
    ];
    const isoMap = new Map<number, Time>([
      [t0, "2025-11-24" as Time],
      [t1, "2025-11-25" as Time],
    ]);
    const scheduledProjections: ScheduledExitProjection[] = [
      {
        cohortId: "T1",
        kind: "tp2",
        targetTime: tFuture,
        targetIsoDate: "2025-12-02",
        pctOfInitial: 25,
      },
    ];

    let mockedLastX = 760;
    const timeScale = {
      timeToCoordinate: vi.fn((t: Time) => (t === "2025-11-25" ? mockedLastX : mockedLastX - 10)),
      getVisibleRange: vi.fn(() => null),
      getVisibleLogicalRange: vi.fn(() => ({ from: 0, to: 10 })),
    };
    const chart = {
      timeScale: () => timeScale,
    } as unknown as IChartApiBase<Time>;
    const series = {
      options: () => ({ visible: true }),
      priceToCoordinate: vi.fn(() => 200),
    } as unknown as ISeriesApi<"Candlestick", Time>;

    const primitive = new StrategyPricePrimitive({
      enabled: true,
      cohorts: [],
      events: [],
      scheduledProjections,
      candles,
      isoDateByTime: isoMap,
      lastClosedIsoDate: "2025-11-25",
      activeCohortId: null,
      layers: DEFAULT_STRATEGY_LAYER_VISIBILITY,
      theme: "dark",
    });

    primitive.attached({
      chart,
      series,
      requestUpdate: vi.fn(),
      horzScaleBehavior: {} as SeriesAttachedParameter<Time, "Candlestick">["horzScaleBehavior"],
    });

    expect(primitive.autoscaleInfo()).toBeNull();

    const bottomView = primitive.paneViews()[0];
    expect(bottomView).toBeDefined();

    // When last bar is near the visible right edge, guide renders cleanly
    const visibleDraw = createCanvasMock();
    bottomView.renderer()?.draw(
      visibleDraw.target as unknown as Parameters<
        NonNullable<ReturnType<typeof bottomView.renderer>>["draw"]
      >[0]
    );
    expect(visibleDraw.fillTextCalls).toContain("T1 TP2 (12-02)");

    // When zoomed back into an earlier decade, last bar is off-screen right (lastX >> width + 40)
    mockedLastX = 180000;
    const historicalDraw = createCanvasMock();
    bottomView.renderer()?.draw(
      historicalDraw.target as unknown as Parameters<
        NonNullable<ReturnType<typeof bottomView.renderer>>["draw"]
      >[0]
    );
    expect(historicalDraw.fillTextCalls).not.toContain("T1 TP2 (12-02)");
    expect(historicalDraw.moveToCalls).toHaveLength(0);
  });
});
