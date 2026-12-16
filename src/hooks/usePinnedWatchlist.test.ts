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
});
