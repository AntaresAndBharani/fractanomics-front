import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_NORM200_PARAMS } from "../strategies/types";
import type { Candle, InstrumentSummary } from "../types/market";
import type { PortfolioInterval } from "../types/portfolio";
import { isoDateToEpochSeconds } from "../utils/format";
import { getUtcTodayIsoDate } from "../utils/portfolioEngine";
import { PortfolioMembershipDialog } from "./PortfolioMembershipDialog";

const DAY_SEC = 86_400;

const BTC_INST: InstrumentSummary = {
  symbol: "BTCUSD",
  name: "Bitcoin / USD",
  category: "Crypto",
  provider: "binance",
  upstream_symbol: "BTCUSDT",
  decimals: 2,
  price: 94250.5,
  change: 1200,
  change_percent: 1.29,
  stale: false,
  updated_at: "2026-12-16T00:00:00Z",
};

function makeCandles(closes: readonly number[]): Candle[] {
  let t = isoDateToEpochSeconds("2025-01-01");
  return closes.map((c) => {
    const bar: Candle = {
      time: t,
      open: c,
      high: c * 1.004,
      low: c * 0.996,
      close: c,
      volume: 1000,
    };
    t += DAY_SEC;
    return bar;
  });
}

describe("PortfolioMembershipDialog", () => {
  it("adds a backdated portfolio interval with strategy params and enforces non-overlap validation", async () => {
    const user = userEvent.setup();
    const onAdd = vi.fn().mockResolvedValue({ ok: true });
    const onClose = vi.fn();

    const closedPrior: PortfolioInterval = {
      intervalId: "iv-prior",
      symbol: "BTCUSD",
      strategyId: "norm200_1s",
      strategyParams: {
        allocation: 1000,
        feePct: 0.1,
        slPct: 50,
        timeStopBars: 252,
        reArmDepth: 1.5,
      },
      addedAt: "2025-01-01",
      removedAt: "2025-06-30",
      status: "CLOSED",
      exitPriceOverride: null,
      createdAt: "2025-01-01T00:00:00Z",
      updatedAt: "2025-06-30T00:00:00Z",
    };

    render(
      <PortfolioMembershipDialog
        open={true}
        symbol="BTCUSD"
        instrument={BTC_INST}
        activeInterval={null}
        allIntervals={[closedPrior]}
        candles1D={makeCandles([100, 102, 104])}
        candlesLoading={false}
        chartStrategyParams={DEFAULT_NORM200_PARAMS}
        isSaving={false}
        onClose={onClose}
        onAddInterval={onAdd}
        onUpdateActiveInterval={vi.fn()}
        onCloseActiveInterval={vi.fn()}
        onDeleteInterval={vi.fn()}
      />
    );

    expect(
      screen.getByRole("heading", { name: "Add BTCUSD to Portfolio" })
    ).toBeInTheDocument();
    expect(screen.getByText(/Min: 2025-07-01/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Allocation per Signal Cohort/i)).toHaveValue(100);
    expect(screen.getByRole("button", { name: "$100" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "$500" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "$1,000" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "$5,000" })).toBeInTheDocument();

    // Overlapping date displays error and blocks submit
    const dateInput = screen.getByLabelText(/Membership Start Date/i);
    fireEvent.change(dateInput, { target: { value: "2025-06-30" } });
    expect(
      screen.getByText(/earliest start date is 2025-07-01/i)
    ).toBeInTheDocument();

    // Valid backdated start shows banner and preset changes allocation
    fireEvent.change(dateInput, { target: { value: "2026-02-15" } });
    expect(screen.getByText(/Backdated Start \(2026-02-15\)/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "$5,000" }));
    await user.click(screen.getByRole("button", { name: /Add BTCUSD to Portfolio/i }));

    await waitFor(() =>
      expect(onAdd).toHaveBeenCalledWith({
        symbol: "BTCUSD",
        addedAt: "2026-02-15",
        strategyId: "norm200_1s",
        strategyParams: expect.objectContaining({ allocation: 5000 }),
      })
    );
    expect(onClose).toHaveBeenCalled();
  });

  it("manages active membership: edits params, freezes live quote on same-day close, and deletes via 2-step confirm", async () => {
    const user = userEvent.setup();
    const todayIso = getUtcTodayIsoDate();
    const activeIv: PortfolioInterval = {
      intervalId: "iv-btc-active",
      symbol: "BTCUSD",
      strategyId: "norm200_1s",
      strategyParams: {
        allocation: 1000,
        feePct: 0.1,
        slPct: 50,
        timeStopBars: 252,
        reArmDepth: 1.5,
      },
      addedAt: "2025-09-01",
      removedAt: null,
      status: "ACTIVE",
      exitPriceOverride: null,
      createdAt: "2025-09-01T00:00:00Z",
      updatedAt: "2025-09-01T00:00:00Z",
    };

    const onCloseActive = vi.fn().mockResolvedValue({ ok: true });
    const onDelete = vi.fn().mockResolvedValue({ ok: true });
    const onClose = vi.fn();

    render(
      <PortfolioMembershipDialog
        open={true}
        symbol="BTCUSD"
        instrument={BTC_INST}
        activeInterval={activeIv}
        allIntervals={[activeIv]}
        candles1D={makeCandles([90000, 91000, 92000])}
        candlesLoading={false}
        chartStrategyParams={DEFAULT_NORM200_PARAMS}
        isSaving={false}
        onClose={onClose}
        onAddInterval={vi.fn()}
        onUpdateActiveInterval={vi.fn()}
        onCloseActiveInterval={onCloseActive}
        onDeleteInterval={onDelete}
      />
    );

    expect(screen.getByText("Live Quote Freeze")).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: new RegExp(`Close Membership.*${todayIso}`) })
    );
    await waitFor(() =>
      expect(onCloseActive).toHaveBeenCalledWith({
        intervalId: "iv-btc-active",
        removedAt: todayIso,
        exitPriceOverride: 94250.5,
      })
    );

    // Two-step Delete Mistake flow
    await user.click(screen.getByRole("button", { name: /Delete Mistake/i }));
    await user.click(screen.getByRole("button", { name: /Confirm Permanent Delete/i }));
    await waitFor(() => expect(onDelete).toHaveBeenCalledWith("iv-btc-active"));
  });

  it("stops Escape key propagation cleanly and closes modal", () => {
    const onClose = vi.fn();
    const outerKeySpy = vi.fn();
    window.addEventListener("keydown", outerKeySpy);

    render(
      <PortfolioMembershipDialog
        open={true}
        symbol="BTCUSD"
        instrument={BTC_INST}
        activeInterval={null}
        allIntervals={[]}
        candles1D={[]}
        candlesLoading={false}
        chartStrategyParams={DEFAULT_NORM200_PARAMS}
        isSaving={false}
        onClose={onClose}
        onAddInterval={vi.fn()}
        onUpdateActiveInterval={vi.fn()}
        onCloseActiveInterval={vi.fn()}
        onDeleteInterval={vi.fn()}
      />
    );

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(outerKeySpy).not.toHaveBeenCalled();
    window.removeEventListener("keydown", outerKeySpy);
  });

  it("allows arbitrary valid non-step-multiple decimals (noValidate form delegates to parsedForm)", async () => {
    const user = userEvent.setup();
    const onAdd = vi.fn().mockResolvedValue({ ok: true });
    const onClose = vi.fn();

    render(
      <PortfolioMembershipDialog
        open={true}
        symbol="BTCUSD"
        instrument={BTC_INST}
        activeInterval={null}
        allIntervals={[]}
        candles1D={makeCandles([100, 102, 104])}
        candlesLoading={false}
        chartStrategyParams={DEFAULT_NORM200_PARAMS}
        isSaving={false}
        onClose={onClose}
        onAddInterval={onAdd}
        onUpdateActiveInterval={vi.fn()}
        onCloseActiveInterval={vi.fn()}
        onDeleteInterval={vi.fn()}
      />
    );

    const dialog = screen.getByTestId("portfolio-membership-dialog");
    const form = dialog.querySelector("form");
    expect(form).toHaveAttribute("novalidate");

    const allocInput = screen.getByLabelText(/Allocation per Signal Cohort/i);
    fireEvent.change(allocInput, { target: { value: "25" } });

    await user.click(screen.getByRole("button", { name: /Strategy Parameters/i }));
    const feeInput = screen.getByLabelText(/Fee \/ Slippage/i);
    fireEvent.change(feeInput, { target: { value: "0.025" } });

    await user.click(screen.getByRole("button", { name: /Add BTCUSD to Portfolio/i }));
    await waitFor(() =>
      expect(onAdd).toHaveBeenCalledWith(
        expect.objectContaining({
          symbol: "BTCUSD",
          strategyParams: expect.objectContaining({
            allocation: 25,
            feePct: 0.025,
          }),
        })
      )
    );
  });

  it("formats allocation validation error and Close & Liquidate Realized P&L preview in instrument EUR currency", async () => {
    const user = userEvent.setup();
    const todayIso = getUtcTodayIsoDate();
    const ibexInst: InstrumentSummary = {
      ...BTC_INST,
      symbol: "IBEX35",
      name: "IBEX 35 Spain",
      currency: "EUR",
      price: 12150,
    };
    const candles = makeCandles([
      ...Array.from({ length: 205 }, () => 12000),
      11000,
      11100,
      12150,
    ]);
    const addedAt = new Date(candles[204].time * 1000).toISOString().slice(0, 10);

    render(
      <PortfolioMembershipDialog
        open={true}
        symbol="IBEX35"
        instrument={ibexInst}
        activeInterval={{
          intervalId: "iv-ibex-active",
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
          removedAt: null,
          status: "ACTIVE",
          exitPriceOverride: null,
          createdAt: "2025-01-01T00:00:00Z",
          updatedAt: "2025-01-01T00:00:00Z",
        }}
        allIntervals={[]}
        candles1D={candles}
        candlesLoading={false}
        chartStrategyParams={DEFAULT_NORM200_PARAMS}
        isSaving={false}
        onClose={vi.fn()}
        onAddInterval={vi.fn()}
        onUpdateActiveInterval={vi.fn()}
        onCloseActiveInterval={vi.fn()}
        onDeleteInterval={vi.fn()}
      />
    );

    expect(screen.getByText(/Final Realized P&L:/i)).toHaveTextContent(/EUR/);
    expect(screen.getByText(/Final Realized P&L:/i).textContent).not.toContain("$");

    const allocInput = screen.getByLabelText(/Allocation per Signal Cohort/i);
    fireEvent.change(allocInput, { target: { value: "5" } });
    await user.click(screen.getByRole("button", { name: /Save Changes/i }));

    const alertEl = screen.getByRole("alert");
    expect(alertEl).toHaveTextContent("Allocation must be between 10 EUR and 10,000,000 EUR.");

    // Ensure removedAt today path still works cleanly
    const closureDateInput = screen.getByLabelText(/Removal \/ Liquidation Date/i);
    expect(closureDateInput).toHaveValue(todayIso);
  });
});
