import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Candle, InstrumentSummary } from "../types/market";
import type { PortfolioDocument } from "../types/portfolio";
import { isoDateToEpochSeconds } from "../utils/format";
import { computePortfolioAnalytics, createEmptyPortfolioDocument } from "../utils/portfolioEngine";
import { PortfolioWorkspaceView } from "./PortfolioWorkspaceView";

const DAY_SEC = 86_400;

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
      alphabeticBaseline: 0,
      emHeightAscent: 9,
      emHeightDescent: 3,
      hangingBaseline: 0,
      ideographicBaseline: 0,
    }),
    createLinearGradient: () => gradient as unknown as CanvasGradient,
    createRadialGradient: () => gradient as unknown as CanvasGradient,
    createPattern: () => null,
    getImageData: () => new ImageData(1, 1),
    putImageData: noop,
    drawImage: noop,
    setLineDash: noop,
    getLineDash: () => [],
    isPointInPath: () => false,
    isPointInStroke: () => false,
    fillStyle: "#000",
    strokeStyle: "#000",
    lineWidth: 1,
    font: "12px sans-serif",
  } as unknown as CanvasRenderingContext2D;
}

const INSTRUMENTS: InstrumentSummary[] = [
  {
    symbol: "US500",
    name: "S&P 500 Index",
    category: "Equity Index",
    provider: "yahoo",
    upstream_symbol: "^GSPC",
    decimals: 2,
    price: 6100.0,
    change: 25.0,
    change_percent: 0.41,
    stale: false,
    updated_at: "2026-12-16T00:00:00Z",
  },
  {
    symbol: "BTCUSD",
    name: "Bitcoin / USD",
    category: "Crypto",
    provider: "binance",
    upstream_symbol: "BTCUSDT",
    decimals: 2,
    price: 96500.0,
    change: 900.0,
    change_percent: 0.94,
    stale: false,
    updated_at: "2026-12-16T00:00:00Z",
  },
];

function makeWarmupCandles(): Candle[] {
  const closes: number[] = [];
  for (let i = 0; i < 230; i++) {
    closes.push(i >= 195 && i <= 212 ? (i % 2 === 0 ? 104 : 96) : 100);
  }
  closes.push(95.0, 100.8, 100.8, 102.0, 104.0, 105.0);
  let t = isoDateToEpochSeconds("2025-01-01");
  return closes.map((c) => {
    const bar: Candle = {
      time: t,
      open: c,
      high: c * 1.003,
      low: c * 0.997,
      close: c,
      volume: 2000,
    };
    t += DAY_SEC;
    return bar;
  });
}

describe("PortfolioWorkspaceView with real lightweight-charts canvas", () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((id) => {
      if (id === "2d") return createCanvas2dStub();
      return null;
    });
    vi.stubGlobal(
      "ResizeObserver",
      class ResizeObserverStub {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    );
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("renders Empty state onboarding with quick-add chips and opens membership dialog", async () => {
    const user = userEvent.setup();
    const onOpenMembership = vi.fn();
    const emptyDoc = createEmptyPortfolioDocument();
    const analytics = computePortfolioAnalytics({
      document: emptyDoc,
      candlesBySymbol: new Map(),
      livePricesBySymbol: new Map(),
    });

    render(
      <PortfolioWorkspaceView
        theme="dark"
        instruments={INSTRUMENTS}
        document={emptyDoc}
        analytics={analytics}
        version="0"
        syncStatus="local_only"
        syncError={null}
        conflictState={null}
        pairNotice={null}
        candlesLoading={false}
        onBackToChart={vi.fn()}
        onInspectSymbol={vi.fn()}
        onOpenMembershipDialog={onOpenMembership}
        onOpenPairModal={vi.fn()}
        onDeleteInterval={vi.fn()}
        onRetrySync={vi.fn()}
        onResolveConflictReload={vi.fn()}
        onResolveConflictOverwrite={vi.fn()}
        onDismissPairNotice={vi.fn()}
      />
    );

    expect(screen.getByTestId("portfolio-empty-state")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "US500" }));
    expect(onOpenMembership).toHaveBeenCalledWith("US500");
  });

  it("renders populated KPIs, mounts real 2-pane chart canvas, switches tabs/metrics, and shows conflict banner", async () => {
    const user = userEvent.setup();
    const candles = makeWarmupCandles();
    const addedAt = new Date(candles[231].time * 1000).toISOString().slice(0, 10);
    const nowEpoch = candles[candles.length - 1].time + DAY_SEC;

    const doc: PortfolioDocument = {
      schemaVersion: 1,
      updatedAt: "2026-12-16T00:00:00Z",
      intervals: [
        {
          intervalId: "iv-btc-live",
          symbol: "BTCUSD",
          strategyId: "norm200_1s",
          strategyParams: {
            allocation: 1000,
            feePct: 0.1,
            slPct: 50,
            timeStopBars: 252,
            reArmDepth: 1.5,
          },
          addedAt,
          removedAt: null,
          status: "ACTIVE",
          exitPriceOverride: null,
          createdAt: "2025-01-01T00:00:00Z",
          updatedAt: "2025-01-01T00:00:00Z",
        },
        {
          intervalId: "iv-sp-closed",
          symbol: "US500",
          strategyId: "norm200_1s",
          strategyParams: {
            allocation: 1000,
            feePct: 0.05,
            slPct: 50,
            timeStopBars: 252,
            reArmDepth: 1.5,
          },
          addedAt,
          removedAt: new Date(candles[234].time * 1000).toISOString().slice(0, 10),
          status: "CLOSED",
          exitPriceOverride: null,
          createdAt: "2025-01-01T00:00:00Z",
          updatedAt: "2025-01-01T00:00:00Z",
        },
      ],
    };

    const analytics = computePortfolioAnalytics({
      document: doc,
      candlesBySymbol: new Map([
        ["BTCUSD", candles],
        ["US500", candles],
      ]),
      livePricesBySymbol: new Map([["BTCUSD", 109.5]]),
      nowEpochSeconds: nowEpoch,
    });

    const onResolveReload = vi.fn().mockResolvedValue({ ok: true });
    const onResolveOverwrite = vi.fn().mockResolvedValue({ ok: true });

    const { container } = render(
      <PortfolioWorkspaceView
        theme="dark"
        instruments={INSTRUMENTS}
        document={doc}
        analytics={analytics}
        version="4"
        syncStatus="conflict"
        syncError="Conflict"
        conflictState={{ pendingDocument: doc, message: "Version mismatch" }}
        pairNotice={null}
        candlesLoading={false}
        onBackToChart={vi.fn()}
        onInspectSymbol={vi.fn()}
        onOpenMembershipDialog={vi.fn()}
        onOpenPairModal={vi.fn()}
        onDeleteInterval={vi.fn()}
        onRetrySync={vi.fn()}
        onResolveConflictReload={onResolveReload}
        onResolveConflictOverwrite={onResolveOverwrite}
        onDismissPairNotice={vi.fn()}
      />
    );

    expect(screen.getByTestId("portfolio-workspace-view")).toBeInTheDocument();
    expect(screen.getByTestId("portfolio-conflict-banner")).toBeInTheDocument();
    expect(screen.getByText("Active Invested")).toBeInTheDocument();
    expect(screen.getByText("Portfolio Value")).toBeInTheDocument();
    expect(screen.getByText("Unrealized P&L")).toBeInTheDocument();
    expect(screen.getByText("Realized P&L")).toBeInTheDocument();
    expect(screen.getByText("Total Net P&L")).toBeInTheDocument();

    // Real lightweight-charts canvas mounted
    const chartWrap = screen.getByTestId("portfolio-performance-chart");
    expect(chartWrap.querySelectorAll("canvas").length).toBeGreaterThan(0);

    // Toggle chart series metrics & zoom
    await act(async () => {
      await user.click(screen.getByRole("button", { name: "Net P&L $" }));
      await user.click(screen.getByRole("button", { name: "Deployed $" }));
      await user.click(screen.getByRole("button", { name: "1Y" }));
    });

    // Switch between tabs
    await user.click(screen.getByRole("button", { name: /Closed History \(1\)/i }));
    expect(screen.getByText("1D Bar Close")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Execution Lots/i }));
    expect(screen.getByText(/BTCUSD T1/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Reload Latest Server" }));
    expect(onResolveReload).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "Overwrite With Mine" }));
    expect(onResolveOverwrite).toHaveBeenCalledTimes(1);
    expect(container).toBeTruthy();
  });

  it("formats Active Invested and Committed KPIs in non-USD catalog currency when instruments lack closed symbol quotes", () => {
    const candles = makeWarmupCandles();
    const addedAt = new Date(candles[205].time * 1000).toISOString().slice(0, 10);
    const nowEpoch = candles[candles.length - 1].time;

    const doc: PortfolioDocument = {
      schemaVersion: 1,
      updatedAt: "2026-12-16T00:00:00Z",
      intervals: [
        {
          intervalId: "iv-ibex-closed",
          symbol: "IBEX35",
          strategyId: "norm200_1s",
          strategyParams: {
            allocation: 1000,
            feePct: 0,
            slPct: 50,
            timeStopBars: 252,
            reArmDepth: 1.5,
          },
          addedAt,
          removedAt: new Date(candles[234].time * 1000).toISOString().slice(0, 10),
          status: "CLOSED",
          exitPriceOverride: null,
          createdAt: "2025-01-01T00:00:00Z",
          updatedAt: "2025-01-01T00:00:00Z",
        },
      ],
    };

    const analytics = computePortfolioAnalytics({
      document: doc,
      candlesBySymbol: new Map([["IBEX35", candles]]),
      livePricesBySymbol: new Map(),
      nowEpochSeconds: nowEpoch,
    });

    render(
      <PortfolioWorkspaceView
        theme="dark"
        instruments={[]}
        catalog={[
          {
            symbol: "IBEX35",
            name: "IBEX 35 Spain",
            category: "Europe Equities",
            group: "indices",
            asset_class: "equity_index",
            currency: "EUR",
            decimals: 2,
            provider: "yahoo",
            upstream_symbol: "^IBEX",
          },
        ]}
        document={doc}
        analytics={analytics}
        version="1"
        syncStatus="synced"
        syncError={null}
        conflictState={null}
        pairNotice={null}
        candlesLoading={false}
        onBackToChart={vi.fn()}
        onInspectSymbol={vi.fn()}
        onOpenMembershipDialog={vi.fn()}
        onOpenPairModal={vi.fn()}
        onDeleteInterval={vi.fn()}
        onRetrySync={vi.fn()}
        onResolveConflictReload={vi.fn()}
        onResolveConflictOverwrite={vi.fn()}
        onDismissPairNotice={vi.fn()}
      />
    );

    const activeCard = screen.getByText("Active Invested").closest("div")?.parentElement;
    expect(activeCard).toHaveTextContent("0.00 EUR");
    expect(activeCard).toHaveTextContent("Committed 0 EUR");
    expect(activeCard?.textContent).not.toContain("$");
  });

  it("supports mobile Active cohort disclosure, Closed History cards with 2-step delete, and Execution Lots card expansion", async () => {
    const user = userEvent.setup();
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query === "(max-width: 767px)",
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    try {
      const candles = makeWarmupCandles();
      const addedAt = new Date(candles[231].time * 1000).toISOString().slice(0, 10);
      const nowEpoch = candles[candles.length - 1].time + DAY_SEC;
      const onDeleteInterval = vi.fn().mockResolvedValue({ ok: true });

      const doc: PortfolioDocument = {
        schemaVersion: 1,
        updatedAt: "2026-12-16T00:00:00Z",
        intervals: [
          {
            intervalId: "iv-btc-live",
            symbol: "BTCUSD",
            strategyId: "norm200_1s",
            strategyParams: {
              allocation: 1000,
              feePct: 0.1,
              slPct: 50,
              timeStopBars: 252,
              reArmDepth: 1.5,
            },
            addedAt,
            removedAt: null,
            status: "ACTIVE",
            exitPriceOverride: null,
            createdAt: "2025-01-01T00:00:00Z",
            updatedAt: "2025-01-01T00:00:00Z",
          },
          {
            intervalId: "iv-sp-closed",
            symbol: "US500",
            strategyId: "norm200_1s",
            strategyParams: {
              allocation: 1000,
              feePct: 0.05,
              slPct: 50,
              timeStopBars: 252,
              reArmDepth: 1.5,
            },
            addedAt,
            removedAt: new Date(candles[234].time * 1000).toISOString().slice(0, 10),
            status: "CLOSED",
            exitPriceOverride: null,
            createdAt: "2025-01-01T00:00:00Z",
            updatedAt: "2025-01-01T00:00:00Z",
          },
        ],
      };

      const analytics = computePortfolioAnalytics({
        document: doc,
        candlesBySymbol: new Map([
          ["BTCUSD", candles],
          ["US500", candles],
        ]),
        livePricesBySymbol: new Map([["BTCUSD", 109.5]]),
        nowEpochSeconds: nowEpoch,
      });

      render(
        <PortfolioWorkspaceView
          theme="dark"
          instruments={INSTRUMENTS}
          document={doc}
          analytics={analytics}
          version="4"
          syncStatus="synced"
          syncError={null}
          conflictState={null}
          pairNotice={null}
          candlesLoading={false}
          onBackToChart={vi.fn()}
          onInspectSymbol={vi.fn()}
          onOpenMembershipDialog={vi.fn()}
          onOpenPairModal={vi.fn()}
          onDeleteInterval={onDeleteInterval}
          onRetrySync={vi.fn()}
          onResolveConflictReload={vi.fn()}
          onResolveConflictOverwrite={vi.fn()}
          onDismissPairNotice={vi.fn()}
        />
      );

      // Active Membership mobile Open Cohorts disclosure
      const activeToggle = screen.getByTestId("mobile-active-expand-BTCUSD");
      expect(activeToggle).toHaveAttribute("aria-expanded", "false");
      await user.click(activeToggle);
      expect(activeToggle).toHaveAttribute("aria-expanded", "true");
      expect(screen.getByTestId("mobile-active-cohorts-BTCUSD")).toHaveTextContent(/SL /);

      // Closed History mobile cards with 2-step delete (no desktop table mounted)
      await user.click(screen.getByRole("button", { name: /Closed History \(1\)/i }));
      expect(screen.queryByRole("columnheader", { name: "Membership Window" })).not.toBeInTheDocument();
      expect(screen.getByTestId("mobile-closed-cards")).toBeInTheDocument();
      await user.click(
        screen.getByRole("button", { name: "Delete closed history for US500" })
      );
      await user.click(screen.getByRole("button", { name: "Confirm Delete" }));
      expect(onDeleteInterval).toHaveBeenCalledWith("iv-sp-closed");

      // Execution Lots mobile cards with leg expansion (no desktop table mounted)
      await user.click(screen.getByRole("button", { name: /Execution Lots/i }));
      expect(screen.queryByRole("columnheader", { name: "Cohort" })).not.toBeInTheDocument();
      expect(screen.getByTestId("mobile-lots-cards")).toBeInTheDocument();
      const firstLot = analytics.executionLots[0];
      const lotToggle = screen.getByTestId(`mobile-lot-toggle-${firstLot.rowKey}`);
      await user.click(lotToggle);
      expect(screen.getByTestId(`mobile-lot-legs-${firstLot.rowKey}`)).toHaveTextContent("Fee ");

      // Maximized chart sits above MobileBottomNav (z-20)
      await user.click(screen.getByRole("button", { name: "Maximize portfolio chart" }));
      expect(screen.getByTestId("portfolio-performance-chart").className).toContain("z-[25]");
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });
});
