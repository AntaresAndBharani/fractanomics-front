import type {
  IChartApiBase,
  ISeriesApi,
  SeriesAttachedParameter,
  Time,
} from "lightweight-charts";
import { describe, expect, it, vi } from "vitest";
import type { StrategyChartEvent, TradeCohort } from "../strategies/types";
import type { Candle } from "../types/market";
import {
  DEFAULT_STRATEGY_LAYER_VISIBILITY,
  StrategyPricePrimitive,
} from "./strategyPrimitive";

function createCanvasMock() {
  const fillTextCalls: string[] = [];
  const moveToCalls: Array<[number, number]> = [];
  const lineToCalls: Array<[number, number]> = [];
  const ctx = {
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    moveTo: vi.fn((x: number, y: number) => moveToCalls.push([x, y])),
    lineTo: vi.fn((x: number, y: number) => lineToCalls.push([x, y])),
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
  return { target, fillTextCalls, moveToCalls, lineToCalls };
}

describe("StrategyPricePrimitive", () => {
  it("always returns null from autoscaleInfo and renders single Initial SL line and EXIT marker without future guides", () => {
    const t0 = 1764000000;
    const t1 = t0 + 86400;
    const candles: Candle[] = [
      { time: t0, open: 100, high: 102, low: 99, close: 101, volume: 1000 },
      { time: t1, open: 101, high: 103, low: 100, close: 102, volume: 1000 },
    ];
    const isoMap = new Map<number, Time>([
      [t0, "2025-11-24" as Time],
      [t1, "2025-11-25" as Time],
    ]);
    const cohorts: TradeCohort[] = [
      {
        id: "T1",
        cohortNumber: 1,
        status: "closed_tp",
        entrySignalTime: t0,
        entrySignalIsoDate: "2025-11-24",
        entrySignalBarIndex: 0,
        entryTime: t0,
        entryIsoDate: "2025-11-24",
        entryBarIndex: 0,
        entryPrice: 100,
        entryAllocation: 100,
        initialQty: 1,
        remainingQty: 0,
        remainingPct: 0,
        initialStopPrice: 50,
        activeStopPrice: 50,
        stopPhase: "closed",
        overlappingCountAtEntry: 1,
        overlapsAnyOther: false,
        exitTime: t1,
        exitIsoDate: "2025-11-25",
        exitBarIndex: 1,
        realizedPnlDollars: 2,
        unrealizedPnlDollars: 0,
        totalPnlDollars: 2,
        totalFeesDollars: 0,
        roiPct: 2,
        hasFlaggedBar: false,
        flaggedReasons: [],
        legs: [],
      },
    ];
    const events: StrategyChartEvent[] = [
      {
        cohortId: "T1",
        kind: "tp",
        time: t1,
        isoDate: "2025-11-25",
        barIndex: 1,
        price: 102,
        signalTime: t0,
        signalIsoDate: "2025-11-24",
        normValue: 1.01,
        zScore: 0.95,
        barFlags: [],
      },
    ];

    const timeScale = {
      timeToCoordinate: vi.fn((t: Time) => (t === "2025-11-25" ? 300 : 200)),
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
      cohorts,
      events,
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
    expect(DEFAULT_STRATEGY_LAYER_VISIBILITY).toEqual({
      showMarkers: true,
      showSlLines: true,
      showMaStack: true,
    });

    const bottomView = primitive.paneViews()[0];
    const topView = primitive.paneViews()[1];
    expect(bottomView).toBeDefined();
    expect(topView).toBeDefined();

    const bottomDraw = createCanvasMock();
    bottomView.renderer()?.draw(
      bottomDraw.target as unknown as Parameters<
        NonNullable<ReturnType<typeof bottomView.renderer>>["draw"]
      >[0]
    );
    expect(bottomDraw.moveToCalls).toContainEqual([200, 200]);
    expect(bottomDraw.lineToCalls).toContainEqual([300, 200]);

    const topDraw = createCanvasMock();
    topView.renderer()?.draw(
      topDraw.target as unknown as Parameters<
        NonNullable<ReturnType<typeof topView.renderer>>["draw"]
      >[0]
    );
    expect(topDraw.fillTextCalls).toContain("T1 EXIT");
  });
});
