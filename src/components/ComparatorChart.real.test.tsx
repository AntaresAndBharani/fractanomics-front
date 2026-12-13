import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Candle } from "../types/market";
import type { ComparatorUrlState as UrlState } from "../utils/urlState";
import { ComparatorView } from "./ComparatorView";

function makeCandles(count: number, offset: number): Candle[] {
  const end = 1796860800;
  const start = end - (count - 1) * 86400;
  return Array.from({ length: count }, (_, i) => {
    const base = 100 + i * 0.2 + Math.sin(i / (10 + offset)) * 5;
    return {
      time: start + i * 86400,
      open: base - 1,
      high: base + 2,
      low: base - 2,
      close: base + 1,
      volume: 1000,
    };
  });
}

function createCanvas2dStub(): CanvasRenderingContext2D {
  const noop = () => {};
  const gradient = { addColorStop: noop };
  return {
    canvas: document.createElement("canvas"),
    save: noop,
    restore: noop,
    scale: noop,
    rotate: noop,
    translate: noop,
    transform: noop,
    setTransform: noop,
    resetTransform: noop,
    clearRect: noop,
    fillRect: noop,
    strokeRect: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    bezierCurveTo: noop,
    quadraticCurveTo: noop,
    arc: noop,
    arcTo: noop,
    ellipse: noop,
    rect: noop,
    fill: noop,
    stroke: noop,
    clip: noop,
    fillText: noop,
    strokeText: noop,
    measureText: (text: string) => ({
      width: text.length * 7,
      actualBoundingBoxAscent: 9,
      actualBoundingBoxDescent: 3,
      fontBoundingBoxAscent: 10,
      fontBoundingBoxDescent: 3,
    }),
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
    createPattern: () => null,
    createImageData: (w = 1, h = 1) => new ImageData(w, h),
    getImageData: () => new ImageData(1, 1),
    putImageData: noop,
    setLineDash: noop,
    getLineDash: () => [],
    lineWidth: 1,
    lineCap: "butt",
    lineJoin: "miter",
    miterLimit: 10,
    lineDashOffset: 0,
    font: "12px sans-serif",
    textAlign: "left",
    textBaseline: "alphabetic",
    fillStyle: "#000000",
    strokeStyle: "#000000",
    globalAlpha: 1,
    globalCompositeOperation: "source-over",
  } as unknown as CanvasRenderingContext2D;
}

describe("ComparatorChart real lightweight-charts v5.4.0 lifecycle", () => {
  const originalGetContext = HTMLCanvasElement.prototype.getContext;
  const originalClientWidth = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    "clientWidth"
  );
  const originalClientHeight = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    "clientHeight"
  );

  beforeEach(() => {
    HTMLCanvasElement.prototype.getContext = vi.fn(() =>
      createCanvas2dStub()
    ) as unknown as typeof HTMLCanvasElement.prototype.getContext;

    Object.defineProperty(HTMLElement.prototype, "clientWidth", {
      configurable: true,
      get() {
        return 960;
      },
    });
    Object.defineProperty(HTMLElement.prototype, "clientHeight", {
      configurable: true,
      get() {
        return 500;
      },
    });
  });

  afterEach(() => {
    cleanup();
    HTMLCanvasElement.prototype.getContext = originalGetContext;
    if (originalClientWidth) {
      Object.defineProperty(HTMLElement.prototype, "clientWidth", originalClientWidth);
    }
    if (originalClientHeight) {
      Object.defineProperty(HTMLElement.prototype, "clientHeight", originalClientHeight);
    }
  });

  it("mounts 3 real lightweight-charts v5 instances with whitespace anchors, dashed 1.000 baseline, Log mode, std dev bands, zoom presets, and Maximize without errors", async () => {
    const user = userEvent.setup();
    const state: UrlState = {
      base: "US500",
      assets: null,
      interval: "1D",
      scale: "linear",
      sync: true,
      sd: 1.5,
    };

    const candlesBySymbol = {
      US500: makeCandles(1100, 1),
      US100: makeCandles(1100, 2),
      BTCUSD: makeCandles(1050, 3),
    };

    const { rerender, unmount } = render(
      <ComparatorView
        instruments={[]}
        catalogSymbols={["US500", "US100", "BTCUSD"]}
        marketsLoading={false}
        marketsError={null}
        comparatorState={state}
        candlesBySymbol={candlesBySymbol}
        comparatorLoading={false}
        errorsBySymbol={{}}
        latestUpdatedAt="2026-12-10T19:00:00Z"
        theme="dark"
        onUpdateComparator={(updater) => {
          const next = typeof updater === "function" ? updater(state) : updater;
          Object.assign(state, next);
        }}
        onRetryFailed={vi.fn()}
        onRefreshAll={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId("comparator-canvas-50").querySelector("canvas")).not.toBeNull();
      expect(screen.getByTestId("comparator-canvas-200").querySelector("canvas")).not.toBeNull();
      expect(screen.getByTestId("comparator-canvas-1000").querySelector("canvas")).not.toBeNull();
    });

    // Wait for real lightweight-charts RAF draw pass — default Zoom 5Y and 1.5σ bands must render cleanly
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });
    expect(screen.getByRole("button", { name: "Zoom 5Y" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    expect(screen.getByTestId("comparator-sd-1.5")).toHaveAttribute("aria-pressed", "true");

    // Click Zoom All, wait for RAF, toggle theme + Base + Log + 2.5σ -> Zoom All must stay active
    await user.click(screen.getByRole("button", { name: "Zoom All" }));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });
    expect(screen.getByRole("button", { name: "Zoom All" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );

    rerender(
      <ComparatorView
        instruments={[]}
        catalogSymbols={["US500", "US100", "BTCUSD"]}
        marketsLoading={false}
        marketsError={null}
        comparatorState={{ ...state, scale: "log", base: "BTCUSD", sd: 2.5 }}
        candlesBySymbol={candlesBySymbol}
        comparatorLoading={false}
        errorsBySymbol={{}}
        latestUpdatedAt="2026-12-10T19:00:00Z"
        theme="light"
        onUpdateComparator={vi.fn()}
        onRetryFailed={vi.fn()}
        onRefreshAll={vi.fn()}
      />
    );

    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });
    expect(screen.getByRole("button", { name: "Zoom All" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );

    // Toggle sd to 'off' and back to 1 in-place -> Zoom All must still survive RAF with zero Canvas2D errors
    rerender(
      <ComparatorView
        instruments={[]}
        catalogSymbols={["US500", "US100", "BTCUSD"]}
        marketsLoading={false}
        marketsError={null}
        comparatorState={{ ...state, scale: "log", base: "BTCUSD", sd: "off" }}
        candlesBySymbol={candlesBySymbol}
        comparatorLoading={false}
        errorsBySymbol={{}}
        latestUpdatedAt="2026-12-10T19:00:00Z"
        theme="light"
        onUpdateComparator={vi.fn()}
        onRetryFailed={vi.fn()}
        onRefreshAll={vi.fn()}
      />
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });

    rerender(
      <ComparatorView
        instruments={[]}
        catalogSymbols={["US500", "US100", "BTCUSD"]}
        marketsLoading={false}
        marketsError={null}
        comparatorState={{ ...state, scale: "log", base: "BTCUSD", sd: 1 }}
        candlesBySymbol={candlesBySymbol}
        comparatorLoading={false}
        errorsBySymbol={{}}
        latestUpdatedAt="2026-12-10T19:00:00Z"
        theme="light"
        onUpdateComparator={vi.fn()}
        onRetryFailed={vi.fn()}
        onRefreshAll={vi.fn()}
      />
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });
    expect(screen.getByRole("button", { name: "Zoom All" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );

    // Click Zoom 1Y, maximize Norm 200 with a container width change -> Zoom 1Y must survive RAF
    await user.click(screen.getByRole("button", { name: "Zoom 1Y" }));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });
    expect(screen.getByRole("button", { name: "Zoom 1Y" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );

    Object.defineProperty(HTMLElement.prototype, "clientWidth", {
      configurable: true,
      get() {
        return 1440;
      },
    });
    await user.click(screen.getByRole("button", { name: "Maximize Norm 200 chart" }));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });
    expect(screen.getByRole("button", { name: "Minimize Norm 200 chart" })).toHaveAttribute(
      "aria-expanded",
      "true"
    );
    expect(screen.getByRole("button", { name: "Zoom 1Y" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );

    await user.keyboard("{Escape}");
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });
    expect(screen.getByRole("button", { name: "Zoom 1Y" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );

    unmount();
  });
});
