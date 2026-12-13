import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { InfoGuideDrawer, type GuideLiveSnapshot } from "./InfoGuideDrawer";

const TERMINAL_POPULATED: GuideLiveSnapshot = {
  mode: "terminal",
  symbol: "US500",
  interval: "1D",
  loading: false,
  error: null,
  empty: false,
  showIndexNorm: true,
  stdDev: 1.5,
  latestIsoDate: "2026-12-10",
  periods: [
    {
      period: 50,
      active: true,
      value: 1.045,
      zScore: 1.82,
      breached: true,
      hasBandStats: true,
    },
    {
      period: 200,
      active: true,
      value: 1.092,
      zScore: 0.74,
      breached: false,
      hasBandStats: true,
    },
    {
      period: 1000,
      active: false,
      value: null,
      zScore: null,
      breached: false,
      hasBandStats: false,
    },
  ],
};

const COMPARATOR_POPULATED: GuideLiveSnapshot = {
  mode: "comparator",
  baseSymbol: "XAUUSD",
  interval: "1M",
  loading: false,
  error: null,
  empty: false,
  stdDev: 2,
  selectedCount: 1,
  latestIsoDate: "2026-12-01",
  periods: [
    {
      period: 50,
      baseHasData: true,
      items: [
        {
          symbol: "US500",
          color: "#60a5fa",
          ratio: 0.842,
          zScore: -2.35,
          breached: true,
          hasBandStats: true,
        },
      ],
    },
    { period: 200, baseHasData: true, items: [] },
    { period: 1000, baseHasData: false, items: [] },
  ],
};

describe("InfoGuideDrawer", () => {
  it("renders nothing when closed and displays Terminal live snapshot + tabs when open", async () => {
    const user = userEvent.setup();
    const onTabChange = vi.fn();
    const onClose = vi.fn();

    const { rerender, unmount } = render(
      <InfoGuideDrawer
        open={false}
        activeTab="normalized"
        onTabChange={onTabChange}
        onClose={onClose}
        snapshot={TERMINAL_POPULATED}
      />
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(document.body.style.overflow).toBe("");

    rerender(
      <InfoGuideDrawer
        open
        activeTab="normalized"
        onTabChange={onTabChange}
        onClose={onClose}
        snapshot={TERMINAL_POPULATED}
      />
    );

    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(document.body.style.overflow).toBe("hidden");

    const snap = screen.getByTestId("guide-live-snapshot");
    expect(snap).toHaveTextContent("Live Snapshot — US500 (1D)");
    expect(snap).toHaveTextContent("±1.5σ");
    expect(snap).toHaveTextContent("1.045");
    expect(snap).toHaveTextContent("+1.8σ");
    expect(snap).toHaveTextContent("Above +1.5σ");
    expect(snap).toHaveTextContent("Needs ≥1000 bars");

    expect(screen.getByText("Norm(N) = OHLC4 / SMA(OHLC4, N)")).toBeInTheDocument();

    await user.click(screen.getByTestId("guide-tab-comparator"));
    expect(onTabChange).toHaveBeenCalledWith("comparator");

    await user.click(screen.getByTestId("guide-tab-playbook"));
    expect(onTabChange).toHaveBeenCalledWith("playbook");

    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);

    await user.click(screen.getByTestId("info-guide-backdrop"));
    expect(onClose).toHaveBeenCalledTimes(2);

    unmount();
    expect(document.body.style.overflow).toBe("");
  });

  it("renders Comparator live snapshot, Loading, Empty, Error, and Playbook/Comparator tabs", () => {
    const { rerender } = render(
      <InfoGuideDrawer
        open
        activeTab="comparator"
        onTabChange={vi.fn()}
        onClose={vi.fn()}
        snapshot={COMPARATOR_POPULATED}
      />
    );

    const snap = screen.getByTestId("guide-live-snapshot");
    expect(snap).toHaveTextContent("Live Snapshot — vs XAUUSD (1M)");
    expect(snap).toHaveTextContent("US500/XAUUSD");
    expect(snap).toHaveTextContent("0.842");
    expect(snap).toHaveTextContent("-2.4σ");
    expect(snap).toHaveTextContent("Below -2σ");
    expect(screen.getByText("Upper / Lower = exp(μ_ln ± k · σ_ln)")).toBeInTheDocument();

    rerender(
      <InfoGuideDrawer
        open
        activeTab="playbook"
        onTabChange={vi.fn()}
        onClose={vi.fn()}
        snapshot={{ ...COMPARATOR_POPULATED, loading: true }}
      />
    );
    expect(screen.getByTestId("guide-live-snapshot")).toHaveTextContent(
      /Loading latest normalized values/i
    );
    expect(
      screen.getByText(/Using Normalized Indices & σ Bands for Conclusions/i)
    ).toBeInTheDocument();

    rerender(
      <InfoGuideDrawer
        open
        activeTab="playbook"
        onTabChange={vi.fn()}
        onClose={vi.fn()}
        snapshot={{ ...COMPARATOR_POPULATED, error: "503 Service Unavailable" }}
      />
    );
    expect(screen.getByTestId("guide-live-snapshot")).toHaveTextContent(
      "503 Service Unavailable"
    );

    rerender(
      <InfoGuideDrawer
        open
        activeTab="playbook"
        onTabChange={vi.fn()}
        onClose={vi.fn()}
        snapshot={{ ...COMPARATOR_POPULATED, empty: true }}
      />
    );
    expect(screen.getByTestId("guide-live-snapshot")).toHaveTextContent(
      /No active series available/i
    );
  });

  it("renders Strategy Rulebook tab and active Terminal strategy snapshot summary", async () => {
    const user = userEvent.setup();
    const onTabChange = vi.fn();

    const { rerender } = render(
      <InfoGuideDrawer
        open
        activeTab="normalized"
        onTabChange={onTabChange}
        onClose={vi.fn()}
        snapshot={{
          ...TERMINAL_POPULATED,
          strategy: {
            active: true,
            strategyName: "Norm200 ±1σ",
            drifted: true,
            statusLabel: "OPEN ×2 • TP2 2026-12-18",
            latestZScore: -0.45,
            openCohortCount: 2,
            nextScheduledExitIsoDate: "2026-12-18",
          },
        }}
      />
    );

    const strategySnap = screen.getByTestId("guide-live-strategy");
    expect(strategySnap).toHaveTextContent("Strategy: Norm200 ±1σ (1D sim)");
    expect(strategySnap).toHaveTextContent("OPEN ×2");
    expect(strategySnap).toHaveTextContent("Exit 2026-12-18");

    await user.click(screen.getByTestId("guide-tab-strategy"));
    expect(onTabChange).toHaveBeenCalledWith("strategy");

    rerender(
      <InfoGuideDrawer
        open
        activeTab="strategy"
        onTabChange={onTabChange}
        onClose={vi.fn()}
        snapshot={TERMINAL_POPULATED}
      />
    );

    const rulebook = screen.getByTestId("guide-strategy-rulebook");
    expect(rulebook).toHaveTextContent("Norm200 ±1σ Staged Mean Reversion — Strategy Rulebook");
    expect(rulebook).toHaveTextContent("SL always beats TP");
    expect(rulebook).toHaveTextContent("roll_suspect");
  });
});
