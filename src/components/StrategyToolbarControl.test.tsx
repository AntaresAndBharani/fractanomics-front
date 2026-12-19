import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_NORM200_PARAMS } from "../strategies/types";
import { DEFAULT_STRATEGY_LAYER_VISIBILITY } from "../utils/strategyPrimitive";
import { StrategyToolbarControl } from "./StrategyToolbarControl";

describe("StrategyToolbarControl", () => {
  afterEach(() => {
    vi.useRealTimers();
    document.body.style.overflow = "";
  });

  it("renders portalized popover onto document.body, validates inputs, debounces updates, and closes on Escape", () => {
    vi.useFakeTimers();
    const onSelectStrategy = vi.fn();
    const onUpdateParams = vi.fn();
    const onResetDefaults = vi.fn();
    const onUpdateLayers = vi.fn();
    const onSnapToDefaults = vi.fn();
    const onOpenRulebook = vi.fn();

    render(
      <div style={{ overflow: "hidden" }}>
        <StrategyToolbarControl
          strategyId="norm200_1s"
          params={DEFAULT_NORM200_PARAMS}
          layers={DEFAULT_STRATEGY_LAYER_VISIBILITY}
          isDrifted={true}
          driftSummary="Chart on 1W (markers hidden; simulation stays 1D)"
          onSelectStrategy={onSelectStrategy}
          onUpdateParams={onUpdateParams}
          onResetDefaults={onResetDefaults}
          onUpdateLayers={onUpdateLayers}
          onSnapToDefaults={onSnapToDefaults}
          onOpenRulebook={onOpenRulebook}
        />
      </div>
    );

    const trigger = screen.getByTestId("strategy-trigger-button");
    expect(trigger).toHaveTextContent("Strat: Norm200 1σ");

    fireEvent.click(trigger);

    const popover = screen.getByTestId("strategy-config-popover");
    expect(popover.parentElement).toBe(document.body);
    expect(screen.getByTestId("strategy-popover-drift-warning")).toHaveTextContent("Chart on 1W");

    // Snap CTA triggers snap callback
    fireEvent.click(screen.getByTestId("strategy-snap-btn"));
    expect(onSnapToDefaults).toHaveBeenCalledTimes(1);

    // Default allocation is 100 with step 10 and updated presets
    const allocInput = screen.getByLabelText("Allocation / Signal ($)");
    expect(allocInput).toHaveValue(100);
    expect(allocInput).toHaveAttribute("step", "10");
    expect(screen.getByRole("button", { name: "$100" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "$500" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "$1,000" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "$5,000" })).toBeInTheDocument();

    // Invalid allocation shows inline error and does not commit invalid value
    fireEvent.change(allocInput, { target: { value: "5" } });
    expect(allocInput).toHaveAttribute("aria-invalid", "true");
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(onUpdateParams).not.toHaveBeenCalledWith(expect.objectContaining({ allocation: 5 }));

    // Valid SL change commits after 150ms debounce
    const slInput = screen.getByLabelText("Initial SL (%)");
    fireEvent.change(slInput, { target: { value: "25" } });
    expect(onUpdateParams).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(160);
    });
    expect(onUpdateParams).toHaveBeenCalledWith(expect.objectContaining({ slPct: 25 }));

    // Layer checkbox toggles immediately
    fireEvent.click(screen.getByLabelText("Markers"));
    expect(onUpdateLayers).toHaveBeenCalledWith({ showMarkers: false });

    // Rulebook link closes popover and opens drawer tab
    fireEvent.click(screen.getByTestId("strategy-open-rulebook"));
    expect(onOpenRulebook).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("strategy-config-popover")).not.toBeInTheDocument();

    // Re-open and close with Escape
    fireEvent.click(trigger);
    expect(screen.getByTestId("strategy-config-popover")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("strategy-config-popover")).not.toBeInTheDocument();
  });

  it("discards focused-input pending edits on Escape or close button without blur committing them", () => {
    vi.useFakeTimers();
    const onUpdateParams = vi.fn();

    render(
      <StrategyToolbarControl
        strategyId="norm200_1s"
        params={DEFAULT_NORM200_PARAMS}
        layers={DEFAULT_STRATEGY_LAYER_VISIBILITY}
        isDrifted={false}
        driftSummary=""
        onSelectStrategy={vi.fn()}
        onUpdateParams={onUpdateParams}
        onResetDefaults={vi.fn()}
        onUpdateLayers={vi.fn()}
        onSnapToDefaults={vi.fn()}
        onOpenRulebook={vi.fn()}
      />
    );

    const trigger = screen.getByTestId("strategy-trigger-button");
    fireEvent.click(trigger);

    const slInput = screen.getByLabelText("Initial SL (%)");
    slInput.focus();
    fireEvent.change(slInput, { target: { value: "25" } });
    fireEvent.keyDown(window, { key: "Escape" });

    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(onUpdateParams).not.toHaveBeenCalled();

    // Also verify [×] close button discards focused-input pending edits
    fireEvent.click(trigger);
    const feeInput = screen.getByLabelText("Fee / Slippage (%)");
    feeInput.focus();
    fireEvent.change(feeInput, { target: { value: "0.25" } });
    const closeBtn = screen.getByLabelText("Close strategy configuration");
    fireEvent.mouseDown(closeBtn);
    fireEvent.click(closeBtn);

    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(onUpdateParams).not.toHaveBeenCalled();
  });

  it("renders inactive label when off and lets user activate norm200_1s", () => {
    const onSelectStrategy = vi.fn();

    render(
      <StrategyToolbarControl
        strategyId={null}
        params={DEFAULT_NORM200_PARAMS}
        layers={DEFAULT_STRATEGY_LAYER_VISIBILITY}
        isDrifted={false}
        driftSummary=""
        onSelectStrategy={onSelectStrategy}
        onUpdateParams={vi.fn()}
        onResetDefaults={vi.fn()}
        onUpdateLayers={vi.fn()}
        onSnapToDefaults={vi.fn()}
        onOpenRulebook={vi.fn()}
      />
    );

    const trigger = screen.getByTestId("strategy-trigger-button");
    expect(trigger).toHaveTextContent("Strategies");
    fireEvent.click(trigger);

    fireEvent.click(screen.getByTestId("strategy-option-norm200_1s"));
    expect(onSelectStrategy).toHaveBeenCalledWith("norm200_1s");
  });
});
