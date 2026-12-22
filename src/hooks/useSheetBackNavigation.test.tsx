import { StrictMode } from "react";
import { act, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useSheetBackNavigation } from "./useSheetBackNavigation";

function SheetHarness({ open, onClose }: { open: boolean; onClose: () => void }) {
  useSheetBackNavigation(open, onClose);
  return null;
}

describe("useSheetBackNavigation", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.history.replaceState(null, "");
  });

  it("does not dismiss newly mounted sheet under React StrictMode", async () => {
    vi.useFakeTimers();
    const backSpy = vi.spyOn(window.history, "back");
    const onClose = vi.fn();

    render(
      <StrictMode>
        <SheetHarness open={true} onClose={onClose} />
      </StrictMode>
    );

    act(() => {
      vi.runAllTimers();
    });

    expect(backSpy).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("closes only the topmost overlay on a single popstate event", () => {
    const closeOuter = vi.fn();
    const closeInner = vi.fn();

    const outer = render(<SheetHarness open={true} onClose={closeOuter} />);
    const outerState = { ...(window.history.state as Record<string, unknown>) };
    render(<SheetHarness open={true} onClose={closeInner} />);

    // Simulate pressing Android Back once: returns history to outer sheet's state
    act(() => {
      window.history.replaceState(outerState, "");
      window.dispatchEvent(new PopStateEvent("popstate", { state: outerState }));
    });

    expect(closeInner).toHaveBeenCalledTimes(1);
    expect(closeOuter).not.toHaveBeenCalled();

    // Second Back press closes the outer sheet
    act(() => {
      window.history.replaceState(null, "");
      window.dispatchEvent(new PopStateEvent("popstate", { state: null }));
    });
    expect(closeOuter).toHaveBeenCalledTimes(1);
    outer.unmount();
  });

  it("pops orphaned entry after close when not immediately remounted", () => {
    vi.useFakeTimers();
    const backSpy = vi.spyOn(window.history, "back").mockImplementation(() => {});
    const onClose = vi.fn();

    const { rerender } = render(<SheetHarness open={true} onClose={onClose} />);
    rerender(<SheetHarness open={false} onClose={onClose} />);

    act(() => {
      vi.runAllTimers();
    });

    expect(backSpy).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    vi.useRealTimers();
  });
});
