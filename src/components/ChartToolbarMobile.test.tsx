import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChartToolbar } from "./ChartToolbar";
import { CohortCrosshairCard } from "./CohortCrosshairCard";
import { MOBILE_MEDIA_QUERY } from "../hooks/useIsMobile";
import { getBaseChartOptions } from "../utils/chartOptions";

describe("PR 2 Mobile Chart Toolbar, Sheet & Touch Options", () => {
  const originalMatchMedia = window.matchMedia;

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
    document.body.style.overflow = "";
  });

  function mockMobileViewport() {
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query === MOBILE_MEDIA_QUERY,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
  }

  it("getBaseChartOptions disables vertTouchDrag and keeps horizontal drag and pinch zoom enabled", () => {
    const options = getBaseChartOptions("dark", { current: "1D" });
    expect(options.handleScroll.vertTouchDrag).toBe(false);
    expect(options.handleScroll.horzTouchDrag).toBe(true);
    expect(options.handleScale.pinch).toBe(true);
  });

  it("renders compact mobile ChartToolbar with ChartControlsSheet toggling, validation, scroll lock, and Escape", () => {
    mockMobileViewport();
    const onToggleSma20 = vi.fn();
    const onMaSpeedAvgOverrideChange = vi.fn();
    const onOpenGuide = vi.fn();

    render(
      <ChartToolbar
        interval="1D"
        onIntervalChange={vi.fn()}
        onFitAll={vi.fn()}
        priceScaleMode="linear"
        onPriceScaleModeChange={vi.fn()}
        chartType="candlestick"
        onChartTypeChange={vi.fn()}
        showVolume={true}
        onToggleVolume={vi.fn()}
        showSma20={false}
        onToggleSma20={onToggleSma20}
        showEma50={false}
        onToggleEma50={vi.fn()}
        showSma200={true}
        onToggleSma200={vi.fn()}
        showSma1000={false}
        onToggleSma1000={vi.fn()}
        showIndexNorm={true}
        onToggleIndexNorm={vi.fn()}
        showNorm50={false}
        showNorm200={true}
        showNorm1000={false}
        onToggleNormPeriod={vi.fn()}
        onNormStdDevChange={vi.fn()}
        showMaSpeed={false}
        onToggleMaSpeed={vi.fn()}
        onToggleMaSpeedPeriod={vi.fn()}
        maSpeedAvgOverride={null}
        onMaSpeedAvgOverrideChange={onMaSpeedAvgOverrideChange}
        onOpenGuide={onOpenGuide}
      />
    );

    const trigger = screen.getByTestId("mobile-chart-controls-btn");
    expect(trigger).toHaveTextContent("Indicators");
    expect(trigger).toHaveTextContent("3 on");
    expect(trigger.className).toContain("min-h-[44px]");

    // Desktop-only overlay pills are hidden until sheet opens
    expect(screen.queryByRole("button", { name: "SMA 20" })).not.toBeInTheDocument();

    fireEvent.click(trigger);
    expect(screen.getByTestId("chart-controls-sheet")).toBeInTheDocument();
    expect(document.body.style.overflow).toBe("hidden");

    fireEvent.click(screen.getByRole("button", { name: "SMA 20" }));
    expect(onToggleSma20).toHaveBeenCalledTimes(1);

    // Custom K input is 16px (text-base) to prevent iOS Safari zoom and validates bounds
    const avgInput = screen.getByTestId("ma-speed-avg-input");
    expect(avgInput.className).toContain("text-base");
    fireEvent.change(avgInput, { target: { value: "0" } });
    expect(screen.getByTestId("ma-speed-avg-error")).toBeInTheDocument();
    expect(onMaSpeedAvgOverrideChange).not.toHaveBeenCalled();

    fireEvent.change(avgInput, { target: { value: "30" } });
    expect(onMaSpeedAvgOverrideChange).toHaveBeenCalledWith(30);

    // Escape closes sheet via capture phase before a pre-registered bubble listener fires
    const preRegisteredBubble = vi.fn((event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        onToggleSma20();
      }
    });
    window.addEventListener("keydown", preRegisteredBubble);
    try {
      fireEvent.keyDown(window, { key: "Escape" });
      expect(screen.queryByTestId("chart-controls-sheet")).not.toBeInTheDocument();
      expect(document.body.style.overflow).toBe("");
      expect(preRegisteredBubble).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("keydown", preRegisteredBubble);
    }

    // Clicking Guide button inside sheet closes sheet before firing onOpenGuide
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("button", { name: "Explain Normalized Index" }));
    expect(screen.queryByTestId("chart-controls-sheet")).not.toBeInTheDocument();
    expect(onOpenGuide).toHaveBeenCalledTimes(1);
  });

  it("renders tap-driven mobile cohort cluster readout and focuses tapped cohort", () => {
    const onFocusCohort = vi.fn();
    const onClearInspection = vi.fn();

    render(
      <CohortCrosshairCard
        strategyEnabled={true}
        interval="1D"
        decimals={2}
        cohorts={[]}
        activeCohortId={null}
        inspectedBarIsoDate="2026-12-02"
        inspectedEvents={[
          {
            cohortId: "C1",
            kind: "entry",
            time: 1764633600,
            isoDate: "2026-12-02",
            barIndex: 100,
            price: 100,
            signalTime: 1764547200,
            signalIsoDate: "2026-12-01",
            normValue: 0.9,
            zScore: -1.1,
            barFlags: [],
          },
          {
            cohortId: "C2",
            kind: "entry",
            time: 1764633600,
            isoDate: "2026-12-02",
            barIndex: 100,
            price: 100,
            signalTime: 1764547200,
            signalIsoDate: "2026-12-01",
            normValue: 0.88,
            zScore: -1.2,
            barFlags: [],
          },
        ]}
        inspectedPinned={true}
        onFocusCohort={onFocusCohort}
        onClearInspection={onClearInspection}
        onSwitchToDaily={vi.fn()}
      />
    );

    const cluster = screen.getByTestId("mobile-cohort-cluster-readout");
    expect(cluster).toHaveTextContent("2 Signals on 2026-12-02");
    const firstChip = cluster.querySelector("button:not([aria-label])")!;
    expect(firstChip).toHaveTextContent("C1 • ENTRY");
    fireEvent.click(firstChip);
    expect(onFocusCohort).toHaveBeenCalledWith("C1");
  });
});
