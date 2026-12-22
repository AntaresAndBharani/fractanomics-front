import { afterEach, describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import {
  CUSTOM_INSTRUMENTS_STORAGE_KEY,
  PINNED_WATCHLIST_STORAGE_KEY,
  usePinnedWatchlist,
} from "./usePinnedWatchlist";
import type { CatalogInstrument } from "../types/market";

const SAMPLE_CUSTOM: CatalogInstrument = {
  symbol: "SOL-EUR",
  name: "Solana EUR",
  category: "Cryptocurrency",
  group: "crypto",
  asset_class: "crypto_spot",
  currency: "EUR",
  decimals: 2,
  provider: "yahoo",
  upstream_symbol: "SOL-EUR",
  curated: false,
};

describe("usePinnedWatchlist", () => {
  afterEach(() => {
    window.localStorage.clear();
  });

  it("defaults unset storage to CORE_5_SYMBOLS and preserves explicit empty []", () => {
    const { result, unmount } = renderHook(() => usePinnedWatchlist());
    expect(result.current.pinnedSymbols).toEqual([
      "US500",
      "US100",
      "XAUUSD",
      "XAGUSD",
      "BTCUSD",
    ]);

    act(() => {
      for (const sym of ["US500", "US100", "XAUUSD", "XAGUSD", "BTCUSD"]) {
        result.current.togglePin(sym);
      }
    });
    expect(result.current.pinnedSymbols).toEqual([]);
    expect(window.localStorage.getItem(PINNED_WATCHLIST_STORAGE_KEY)).toBe("[]");
    unmount();

    // Re-mounting with explicit [] must NOT revert to CORE_5
    const second = renderHook(() => usePinnedWatchlist());
    expect(second.result.current.pinnedSymbols).toEqual([]);
  });

  it("pins non-curated search results into customInstruments, restores Core 5, and replaces from workspace", () => {
    const { result } = renderHook(() => usePinnedWatchlist());

    act(() => {
      result.current.pinSymbol("SOL-EUR", SAMPLE_CUSTOM);
    });

    expect(result.current.isPinned("SOL-EUR")).toBe(true);
    expect(result.current.customInstruments).toEqual([
      {
        symbol: "SOL-EUR",
        name: "Solana EUR",
        category: "Cryptocurrency",
        group: "crypto",
        assetClass: "crypto_spot",
        currency: "EUR",
        decimals: 2,
        provider: "yahoo",
        upstreamSymbol: "SOL-EUR",
      },
    ]);
    expect(
      JSON.parse(window.localStorage.getItem(CUSTOM_INSTRUMENTS_STORAGE_KEY) || "[]")
    ).toHaveLength(1);

    act(() => {
      result.current.togglePin("US500");
      result.current.restoreCore5();
    });
    expect(result.current.pinnedSymbols).toContain("US500");

    act(() => {
      result.current.replaceFromWorkspace(["IBEX35", "NATGAS"], []);
    });
    expect(result.current.pinnedSymbols).toEqual(["IBEX35", "NATGAS"]);
    expect(result.current.customInstruments).toEqual([]);
  });

  it("supports multi-watchlist CRUD, case-insensitive uniqueness, caps, reorder, default delete protection, and active fallback", () => {
    const { result } = renderHook(() => usePinnedWatchlist());

    // Cannot delete default watchlist
    act(() => {
      const del = result.current.deleteWatchlist(result.current.defaultWatchlist.id);
      expect(del.ok).toBe(false);
    });

    // Create a custom watchlist
    let metalsId = "";
    act(() => {
      const created = result.current.createWatchlist("  Metals  ", ["XAUUSD", "xauusd", "XAGUSD"]);
      expect(created.ok).toBe(true);
      metalsId = created.watchlist?.id ?? "";
      expect(created.watchlist?.name).toBe("Metals");
      expect(created.watchlist?.symbols).toEqual(["XAUUSD", "XAGUSD"]);
    });

    // Reject case-insensitive duplicate name
    act(() => {
      const dup = result.current.createWatchlist("metals", []);
      expect(dup.ok).toBe(false);
    });

    // Rename & duplicate
    act(() => {
      const renamed = result.current.renameWatchlist(metalsId, "Precious");
      expect(renamed.ok).toBe(true);
    });
    expect(result.current.watchlists.find((w) => w.id === metalsId)?.name).toBe("Precious");

    let dupId = "";
    act(() => {
      const duplicated = result.current.duplicateWatchlist(metalsId);
      expect(duplicated.ok).toBe(true);
      dupId = duplicated.watchlist?.id ?? "";
      expect(duplicated.watchlist?.symbols).toEqual(["XAUUSD", "XAGUSD"]);
    });

    // Reorder watchlists & symbols
    act(() => {
      result.current.moveWatchlist(metalsId, "up");
      result.current.moveSymbolInWatchlist(metalsId, "XAGUSD", "up");
    });
    expect(result.current.watchlists[0].id).toBe(metalsId);
    expect(result.current.watchlists[0].symbols).toEqual(["XAGUSD", "XAUUSD"]);

    // Active fallback on deleting active non-default watchlist
    act(() => {
      result.current.setActiveWatchlistId(dupId);
    });
    expect(result.current.activeWatchlistId).toBe(dupId);
    act(() => {
      const deleted = result.current.deleteWatchlist(dupId);
      expect(deleted.ok).toBe(true);
    });
    expect(result.current.activeWatchlistId).toBe(result.current.defaultWatchlist.id);

    // Replace from workspace preserves incoming watchlists and mirrors default pinnedSymbols
    act(() => {
      result.current.replaceFromWorkspace(
        undefined,
        [],
        [
          { id: "def-1", name: "Core", symbols: ["US500"], isDefault: true },
          { id: "tech-1", name: "Tech", symbols: ["US100", "NVDA"], isDefault: false },
        ]
      );
    });
    expect(result.current.watchlists).toHaveLength(2);
    expect(result.current.pinnedSymbols).toEqual(["US500"]);
    expect(result.current.getWatchlistsForSymbol("NVDA").map((w) => w.id)).toEqual(["tech-1"]);
  });

  it("enforces 20-watchlist and 1000-symbol caps", () => {
    const { result } = renderHook(() => usePinnedWatchlist());
    // Default list already exists (count = 1), so add 19 more to hit 20
    act(() => {
      for (let i = 1; i <= 19; i += 1) {
        const res = result.current.createWatchlist(`List ${i}`, []);
        expect(res.ok).toBe(true);
      }
      const overflow = result.current.createWatchlist("List 20", []);
      expect(overflow.ok).toBe(false);
    });
    expect(result.current.watchlists).toHaveLength(20);

    const list1Id = result.current.watchlists[1].id;
    act(() => {
      for (let i = 1; i <= 1000; i += 1) {
        const res = result.current.addSymbolToWatchlist(list1Id, `SYM${i}`);
        expect(res.ok).toBe(true);
      }
      const symOverflow = result.current.addSymbolToWatchlist(list1Id, "SYM1001");
      expect(symOverflow.ok).toBe(false);
    });
    expect(result.current.watchlists[1].symbols).toHaveLength(1000);
  });
});
