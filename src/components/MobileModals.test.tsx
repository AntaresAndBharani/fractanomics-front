import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AssetPickerPopover } from "./AssetPickerPopover";
import { ChangePasswordModal } from "./ChangePasswordModal";
import { InfoGuideDrawer } from "./InfoGuideDrawer";
import { PortfolioMembershipDialog } from "./PortfolioMembershipDialog";
import { StrategyKpiDetailModal } from "./StrategyKpiDetailModal";
import { StrategyToolbarControl } from "./StrategyToolbarControl";
import { WatchlistManagerModal } from "./WatchlistManagerModal";
import { WatchlistStarPopover } from "./WatchlistStarPopover";
import { MOBILE_MEDIA_QUERY } from "../hooks/useIsMobile";
import { DEFAULT_NORM200_PARAMS } from "../strategies/types";
import { DEFAULT_STRATEGY_LAYER_VISIBILITY } from "../utils/strategyPrimitive";

describe("PR 4 Standardized Mobile Modals & Drawers", () => {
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

  it("StrategyKpiDetailModal renders z-40 92dvh safe-area sheet with 44px close button on mobile", () => {
    mockMobileViewport();
    const onClose = vi.fn();

    render(
      <StrategyKpiDetailModal
        open={true}
        titleId="test-kpi-title"
        title="Test KPI"
        badges={<span>USD</span>}
        subtitle="Aug 14, 2024 → Dec 18, 2026"
        headerActions={<button type="button">Export</button>}
        testId="test-kpi-modal"
        onClose={onClose}
      >
        <div>Body</div>
      </StrategyKpiDetailModal>
    );

    expect(screen.getByTestId("test-kpi-modal-backdrop").className).toContain("z-40");
    const dialog = screen.getByTestId("test-kpi-modal");
    expect(dialog.className).toContain("max-h-[92dvh]");
    expect(dialog.className).toContain("env(safe-area-inset-bottom)");
    expect(screen.getByTestId("test-kpi-modal-close").className).toContain("min-w-[44px]");
    expect(dialog).toHaveTextContent("USD");
    expect(dialog).toHaveTextContent("Aug 14, 2024 → Dec 18, 2026");
    expect(screen.getByRole("button", { name: "Export" })).toBeInTheDocument();
    expect(document.body.style.overflow).toBe("hidden");

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("InfoGuideDrawer uses safe-area bottom padding, 44px close target, and z-[70] layering", () => {
    mockMobileViewport();
    const onClose = vi.fn();

    render(
      <InfoGuideDrawer
        open={true}
        activeTab="normalized"
        onTabChange={vi.fn()}
        onClose={onClose}
        snapshot={{
          mode: "terminal",
          symbol: "BTCUSD",
          interval: "1D",
          loading: false,
          error: null,
          empty: false,
          showIndexNorm: true,
          stdDev: 1.5,
          latestIsoDate: "2026-12-21",
          periods: [
            {
              period: 200,
              active: true,
              value: 1.02,
              zScore: 0.4,
              breached: false,
              hasBandStats: true,
            },
          ],
        }}
      />
    );

    const drawer = screen.getByTestId("info-guide-drawer");
    expect(drawer.className).toContain("z-[70]");
    expect(drawer.className).toContain("env(safe-area-inset-bottom)");
    expect(screen.getByRole("button", { name: "Close trading guide" }).className).toContain(
      "min-w-[44px]"
    );
    expect(screen.getByTestId("guide-tab-normalized").className).toContain("min-h-[44px]");
  });

  it("PortfolioMembershipDialog, ChangePasswordModal, and WatchlistManagerModal standardize bottom-sheet z-index, 92dvh, safe-area, and 44px close buttons on mobile", () => {
    mockMobileViewport();

    const { unmount: unmountMembership } = render(
      <PortfolioMembershipDialog
        open={true}
        symbol="BTCUSD"
        instrument={null}
        activeInterval={null}
        allIntervals={[]}
        candles1D={[]}
        candlesLoading={false}
        chartStrategyParams={DEFAULT_NORM200_PARAMS}
        isSaving={false}
        onClose={vi.fn()}
        onAddInterval={vi.fn().mockResolvedValue({ ok: true })}
        onUpdateActiveInterval={vi.fn().mockResolvedValue({ ok: true })}
        onCloseActiveInterval={vi.fn().mockResolvedValue({ ok: true })}
        onDeleteInterval={vi.fn().mockResolvedValue({ ok: true })}
      />
    );
    const memDialog = screen.getByTestId("portfolio-membership-dialog");
    expect(memDialog.parentElement?.className).toContain("z-40");
    expect(memDialog.className).toContain("max-h-[92dvh]");
    expect(memDialog.className).toContain("env(safe-area-inset-bottom)");
    expect(screen.getByRole("button", { name: "Close membership dialog" }).className).toContain(
      "min-w-[44px]"
    );
    unmountMembership();

    const { unmount: unmountChangePwd } = render(
      <ChangePasswordModal
        open={true}
        onClose={vi.fn()}
        onChangePassword={vi.fn().mockResolvedValue({
          user_id: "usr_1",
          username: "frcttrdr",
          email: "fractanomics@gmail.com",
          session_expires_at: "2026-12-29T00:00:00Z",
          remember_me: false,
        })}
      />
    );
    const pwdClose = screen.getByRole("button", { name: "Close modal" });
    expect(pwdClose.className).toContain("min-w-[44px]");
    const pwdDialog = screen.getByRole("dialog");
    expect(pwdDialog.parentElement?.className).toContain("z-50");
    expect(pwdDialog.className).toContain("max-h-[92dvh]");
    expect(pwdDialog.className).toContain("env(safe-area-inset-bottom)");
    unmountChangePwd();

    render(
      <WatchlistManagerModal
        open={true}
        watchlists={[
          { id: "default", name: "Core", symbols: ["BTCUSD"], isDefault: true },
        ]}
        activeWatchlistId="default"
        catalog={[]}
        instruments={[]}
        onClose={vi.fn()}
        onSelectActive={vi.fn()}
        onCreate={vi.fn(() => ({ ok: true }))}
        onRename={vi.fn(() => ({ ok: true }))}
        onDuplicate={vi.fn(() => ({ ok: true }))}
        onDelete={vi.fn(() => ({ ok: true }))}
        onMoveWatchlist={vi.fn()}
        onMoveSymbol={vi.fn()}
        onRemoveSymbol={vi.fn()}
        onRestoreCore5={vi.fn()}
      />
    );
    expect(screen.getByTestId("watchlist-manager-backdrop").className).toContain("z-40");
    const wlDialog = screen.getByTestId("watchlist-manager-modal");
    expect(wlDialog.className).toContain("max-h-[92dvh]");
    expect(wlDialog.className).toContain("env(safe-area-inset-bottom)");
    expect(screen.getByTestId("watchlist-manager-close").className).toContain("min-w-[44px]");
  });

  it("AssetPickerPopover, WatchlistStarPopover, and StrategyToolbarControl standardize z-40, 85dvh, safe-area, and 44px close/trigger targets on mobile", () => {
    mockMobileViewport();

    const { unmount: unmountPicker } = render(
      <AssetPickerPopover
        open={true}
        onClose={vi.fn()}
        anchorEl={null}
        catalog={[]}
        selectedSymbols={[]}
        onSelectSymbol={vi.fn()}
      />
    );
    const pickerDialog = screen.getByRole("dialog");
    expect(pickerDialog.className).toContain("z-40");
    expect(pickerDialog.className).toContain("max-h-[85dvh]");
    expect(pickerDialog.className).toContain("env(safe-area-inset-bottom)");
    expect(screen.getByRole("button", { name: "Close asset picker" }).className).toContain(
      "min-w-[44px]"
    );
    unmountPicker();

    const { unmount: unmountStar } = render(
      <WatchlistStarPopover
        open={true}
        symbol="BTCUSD"
        anchorEl={null}
        watchlists={[{ id: "default", name: "Core", symbols: ["BTCUSD"], isDefault: true }]}
        onClose={vi.fn()}
        onToggleSymbol={vi.fn(() => ({ ok: true }))}
        onQuickCreate={vi.fn(() => ({ ok: true }))}
        onOpenManager={vi.fn()}
      />
    );
    const starDialog = screen.getByRole("dialog");
    expect(starDialog.className).toContain("z-40");
    expect(starDialog.className).toContain("max-h-[85dvh]");
    expect(starDialog.className).toContain("env(safe-area-inset-bottom)");
    expect(screen.getByRole("button", { name: "Close watchlist picker" }).className).toContain(
      "min-w-[44px]"
    );
    unmountStar();

    render(
      <StrategyToolbarControl
        strategyId={null}
        params={DEFAULT_NORM200_PARAMS}
        layers={DEFAULT_STRATEGY_LAYER_VISIBILITY}
        isDrifted={false}
        driftSummary=""
        currency="USD"
        onSelectStrategy={vi.fn()}
        onUpdateParams={vi.fn()}
        onResetDefaults={vi.fn()}
        onUpdateLayers={vi.fn()}
        onSnapToDefaults={vi.fn()}
        onOpenRulebook={vi.fn()}
      />
    );
    const stratTrigger = screen.getByTestId("strategy-trigger-button");
    expect(stratTrigger.className).toContain("min-h-[44px]");
    fireEvent.click(stratTrigger);
    const stratPopover = screen.getByTestId("strategy-config-popover");
    expect(stratPopover.className).toContain("z-40");
    expect(stratPopover.className).toContain("max-h-[85dvh]");
    expect(stratPopover.className).toContain("env(safe-area-inset-bottom)");
    expect(screen.getByRole("button", { name: "Close strategy configuration" }).className).toContain(
      "min-w-[44px]"
    );
  });
});
