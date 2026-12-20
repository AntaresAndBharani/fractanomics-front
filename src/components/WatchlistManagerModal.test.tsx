import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { WatchlistManagerModal } from "./WatchlistManagerModal";
import type { PortfolioWatchlist } from "../types/portfolio";

const BASE_WATCHLISTS: PortfolioWatchlist[] = [
  { id: "default", name: "Pinned", symbols: ["US500", "BTCUSD"], isDefault: true },
  { id: "metals", name: "Metals", symbols: ["XAUUSD", "XAGUSD"], isDefault: false },
];

describe("WatchlistManagerModal", () => {
  it("supports creating, renaming, duplicating, 2-step deleting non-default, reordering, and restoring Core 5", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onSelectActive = vi.fn();
    const onCreate = vi.fn(() => ({
      ok: true,
      watchlist: { id: "new-1", name: "Energy", symbols: [], isDefault: false },
    }));
    const onRename = vi.fn(() => ({ ok: true }));
    const onDuplicate = vi.fn(() => ({
      ok: true,
      watchlist: { id: "dup-1", name: "Metals (2)", symbols: ["XAUUSD", "XAGUSD"], isDefault: false },
    }));
    const onDelete = vi.fn(() => ({ ok: true }));
    const onMoveWatchlist = vi.fn();
    const onMoveSymbol = vi.fn();
    const onRemoveSymbol = vi.fn();
    const onRestoreCore5 = vi.fn();

    render(
      <WatchlistManagerModal
        open={true}
        watchlists={BASE_WATCHLISTS}
        activeWatchlistId="default"
        onClose={onClose}
        onSelectActive={onSelectActive}
        onCreate={onCreate}
        onRename={onRename}
        onDuplicate={onDuplicate}
        onDelete={onDelete}
        onMoveWatchlist={onMoveWatchlist}
        onMoveSymbol={onMoveSymbol}
        onRemoveSymbol={onRemoveSymbol}
        onRestoreCore5={onRestoreCore5}
      />
    );

    // Create a blank watchlist
    await user.type(screen.getByTestId("watchlist-create-input"), "Energy");
    await user.click(screen.getByTestId("watchlist-create-submit"));
    expect(onCreate).toHaveBeenCalledWith("Energy", []);

    // Default watchlist cannot be deleted
    expect(screen.queryByTestId("watchlist-delete-default")).not.toBeInTheDocument();

    // Restore Core 5 on default
    await user.click(screen.getByTestId("watchlist-manager-restore-core5"));
    expect(onRestoreCore5).toHaveBeenCalledTimes(1);

    // Switch to Metals watchlist
    await user.click(screen.getByTestId("watchlist-manager-row-metals").querySelector("button")!);

    // Rename
    const renameInput = screen.getByTestId("watchlist-rename-input");
    await user.clear(renameInput);
    await user.type(renameInput, "Precious");
    await user.click(screen.getByTestId("watchlist-rename-submit"));
    expect(onRename).toHaveBeenCalledWith("metals", "Precious");

    // Reorder watchlist and symbol
    await user.click(screen.getByRole("button", { name: "Move Metals up" }));
    expect(onMoveWatchlist).toHaveBeenCalledWith("metals", "up");
    await user.click(screen.getByRole("button", { name: "Move XAGUSD up" }));
    expect(onMoveSymbol).toHaveBeenCalledWith("metals", "XAGUSD", "up");

    // Duplicate
    await user.click(screen.getByTestId("watchlist-duplicate-metals"));
    expect(onDuplicate).toHaveBeenCalledWith("metals");

    // 2-step Delete confirmation
    await user.click(screen.getByTestId("watchlist-delete-metals"));
    expect(onDelete).not.toHaveBeenCalled();
    await user.click(screen.getByTestId("watchlist-delete-confirm-metals"));
    expect(onDelete).toHaveBeenCalledWith("metals");
  });

  it("respects escapeDisabled when a higher-priority drawer is open", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    const { rerender } = render(
      <WatchlistManagerModal
        open={true}
        watchlists={BASE_WATCHLISTS}
        activeWatchlistId="default"
        escapeDisabled={true}
        onClose={onClose}
        onSelectActive={vi.fn()}
        onCreate={() => ({ ok: true })}
        onRename={() => ({ ok: true })}
        onDuplicate={() => ({ ok: true })}
        onDelete={() => ({ ok: true })}
        onMoveWatchlist={vi.fn()}
        onMoveSymbol={vi.fn()}
        onRemoveSymbol={vi.fn()}
        onRestoreCore5={vi.fn()}
      />
    );

    await user.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();

    rerender(
      <WatchlistManagerModal
        open={true}
        watchlists={BASE_WATCHLISTS}
        activeWatchlistId="default"
        escapeDisabled={false}
        onClose={onClose}
        onSelectActive={vi.fn()}
        onCreate={() => ({ ok: true })}
        onRename={() => ({ ok: true })}
        onDuplicate={() => ({ ok: true })}
        onDelete={() => ({ ok: true })}
        onMoveWatchlist={vi.fn()}
        onMoveSymbol={vi.fn()}
        onRemoveSymbol={vi.fn()}
        onRestoreCore5={vi.fn()}
      />
    );

    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
