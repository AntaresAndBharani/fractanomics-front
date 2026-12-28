import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, fetchPortfolio, savePortfolio } from "../api/client";
import type { PortfolioDocument } from "../types/portfolio";
import {
  PORTFOLIO_KEY_STORAGE_KEY,
  generatePortfolioKey,
  isValidPortfolioKey,
  usePortfolioSync,
} from "./usePortfolioSync";

vi.mock("../api/client", async () => {
  const actual = await vi.importActual<typeof import("../api/client")>("../api/client");
  return {
    ...actual,
    fetchPortfolio: vi.fn(),
    savePortfolio: vi.fn(),
  };
});

describe("usePortfolioSync", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.history.replaceState(null, "", "/?view=portfolio");
    vi.clearAllMocks();
  });

  afterEach(() => {
    window.localStorage.clear();
    window.history.replaceState(null, "", "/");
  });

  it("stays local_only with zero API calls when no key exists, then lazily mints a key and saves on first mutation", async () => {
    const saveMock = vi.mocked(savePortfolio);
    saveMock.mockImplementation(async (_key, doc) => ({
      version: "101",
      portfolio: doc,
    }));

    const { result } = renderHook(() => usePortfolioSync());
    expect(result.current.syncStatus).toBe("local_only");
    expect(result.current.portfolioKey).toBeNull();
    expect(fetchPortfolio).not.toHaveBeenCalled();

    let mutationRes: { ok: boolean; error?: string } = { ok: false };
    await act(async () => {
      mutationRes = await result.current.addInterval({
        symbol: "US500",
        addedAt: "2026-01-10",
        strategyParams: {
          allocation: 1000,
          feePct: 0.05,
          slPct: 50,
          timeStopBars: 252,
          reArmDepth: 1.5,
        },
      });
    });

    expect(mutationRes.ok).toBe(true);
    expect(result.current.syncStatus).toBe("synced");
    expect(result.current.version).toBe("101");
    expect(result.current.document.intervals).toHaveLength(1);
    expect(result.current.portfolioKey).not.toBeNull();
    expect(
      window.localStorage.getItem(PORTFOLIO_KEY_STORAGE_KEY)
    ).toBe(result.current.portfolioKey);
    expect(saveMock).toHaveBeenCalledWith(
      result.current.portfolioKey,
      expect.objectContaining({ schemaVersion: 1 }),
      "0"
    );
  });

  it("consumes and strips ?pair= key from URL, loads workspace, and recovers from 409 conflicts", async () => {
    const pairKey = "PairKeyValue0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    window.history.replaceState(
      null,
      "",
      `/?view=portfolio&pair=${encodeURIComponent(pairKey)}`
    );

    const serverDoc: PortfolioDocument = {
      schemaVersion: 1,
      updatedAt: "2026-12-16T01:00:00Z",
      intervals: [
        {
          intervalId: "iv-btc-1",
          symbol: "BTCUSD",
          strategyId: "norm200_1s",
          strategyParams: {
            allocation: 1000,
            feePct: 0.1,
            slPct: 50,
            timeStopBars: 252,
            reArmDepth: 1.5,
          },
          addedAt: "2026-02-01",
          removedAt: null,
          status: "ACTIVE",
          exitPriceOverride: null,
          createdAt: "2026-02-01T00:00:00Z",
          updatedAt: "2026-02-01T00:00:00Z",
        },
      ],
    };

    vi.mocked(fetchPortfolio).mockResolvedValue({
      version: "7",
      portfolio: serverDoc,
    });

    const { result } = renderHook(() => usePortfolioSync());
    expect(window.location.search).toBe("?view=portfolio");
    expect(window.localStorage.getItem(PORTFOLIO_KEY_STORAGE_KEY)).toBe(pairKey);

    await waitFor(() => expect(result.current.syncStatus).toBe("synced"));
    expect(result.current.document.intervals).toHaveLength(1);
    expect(result.current.version).toBe("7");

    // Simulate 409 conflict during edit, followed by overwrite recovery
    vi.mocked(savePortfolio)
      .mockRejectedValueOnce(new ApiError("Stale version", 409, "PORTFOLIO_CONFLICT"))
      .mockImplementationOnce(async (_k, doc) => ({
        version: "9",
        portfolio: doc,
      }));
    vi.mocked(fetchPortfolio).mockResolvedValueOnce({
      version: "8",
      portfolio: serverDoc,
    });

    await act(async () => {
      await result.current.closeActiveInterval({
        intervalId: "iv-btc-1",
        removedAt: "2026-12-16",
        exitPriceOverride: 95000,
      });
    });

    expect(result.current.syncStatus).toBe("conflict");
    expect(result.current.conflictState).not.toBeNull();

    await act(async () => {
      await result.current.resolveConflictOverwrite();
    });

    expect(result.current.syncStatus).toBe("synced");
    expect(result.current.version).toBe("9");
    expect(result.current.conflictState).toBeNull();
    expect(result.current.document.intervals[0].status).toBe("CLOSED");
  });

  it("discards stale in-flight GET responses after disconnectDevice or connectExistingKey switches workspace", async () => {
    const oldKey = "OldKeyValue0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    const newKey = "NewKeyValue0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    window.localStorage.setItem(PORTFOLIO_KEY_STORAGE_KEY, oldKey);

    let resolveOldFetch!: (val: { version: string; portfolio: PortfolioDocument }) => void;
    const deferredOldPromise = new Promise<{
      version: string;
      portfolio: PortfolioDocument;
    }>((res) => {
      resolveOldFetch = res;
    });

    const staleDoc: PortfolioDocument = {
      schemaVersion: 1,
      updatedAt: "2026-12-16T01:00:00Z",
      intervals: [
        {
          intervalId: "iv-stale",
          symbol: "US500",
          strategyId: "norm200_1s",
          strategyParams: {
            allocation: 1000,
            feePct: 0,
            slPct: 50,
            timeStopBars: 252,
            reArmDepth: 1.5,
          },
          addedAt: "2026-01-01",
          removedAt: null,
          status: "ACTIVE",
          exitPriceOverride: null,
          createdAt: "2026-01-01T00:00:00Z",
          updatedAt: "2026-01-01T00:00:00Z",
        },
      ],
    };

    const newDoc: PortfolioDocument = {
      schemaVersion: 1,
      updatedAt: "2026-12-16T02:00:00Z",
      intervals: [],
    };

    vi.mocked(fetchPortfolio).mockImplementation((key) => {
      if (key === oldKey) return deferredOldPromise;
      return Promise.resolve({ version: "22", portfolio: newDoc });
    });

    const { result } = renderHook(() => usePortfolioSync());
    expect(result.current.syncStatus).toBe("loading");

    // Connect a new key while initial mount GET is still in flight
    await act(async () => {
      await result.current.connectExistingKey(newKey);
    });
    expect(result.current.portfolioKey).toBe(newKey);
    expect(result.current.version).toBe("22");

    // Now the stale initial mount GET resolves with oldKey's document -> MUST be ignored!
    await act(async () => {
      resolveOldFetch({ version: "99", portfolio: staleDoc });
      await Promise.resolve();
    });
    expect(result.current.portfolioKey).toBe(newKey);
    expect(result.current.version).toBe("22");
    expect(result.current.document.intervals).toHaveLength(0);

    // Also verify disconnectDevice clears key cleanly
    act(() => {
      result.current.disconnectDevice();
    });
    expect(result.current.portfolioKey).toBeNull();
    expect(result.current.syncStatus).toBe("local_only");
    expect(result.current.lastSyncOrigin).toBe("none");
    expect(window.localStorage.getItem(PORTFOLIO_KEY_STORAGE_KEY)).toBeNull();
  });

  it("seeds getWorkspaceDefaults into initial PUT when server loaded legacy empty pinned_symbols and tracks lastSyncOrigin", async () => {
    const existingKey = "LegacyKey0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    window.localStorage.setItem(PORTFOLIO_KEY_STORAGE_KEY, existingKey);

    vi.mocked(fetchPortfolio).mockResolvedValueOnce({
      version: "3",
      portfolio: {
        schemaVersion: 1,
        updatedAt: "2026-12-16T00:00:00Z",
        intervals: [],
        pinnedSymbols: [],
        customInstruments: [],
      },
    });
    vi.mocked(savePortfolio).mockImplementationOnce(async (_k, doc) => ({
      version: "4",
      portfolio: doc,
    }));

    const { result } = renderHook(() =>
      usePortfolioSync({
        getWorkspaceDefaults: () => ({
          pinnedSymbols: ["US500", "US100", "XAUUSD", "XAGUSD", "BTCUSD"],
          customInstruments: [],
        }),
      })
    );

    await waitFor(() => expect(result.current.syncStatus).toBe("synced"));
    expect(result.current.lastSyncOrigin).toBe("load");

    await act(async () => {
      await result.current.addInterval({
        symbol: "IBEX35",
        addedAt: "2026-01-01",
        strategyParams: {
          allocation: 1000,
          feePct: 0,
          slPct: 50,
          timeStopBars: 252,
          reArmDepth: 1.5,
        },
      });
    });

    expect(savePortfolio).toHaveBeenCalledTimes(1);
    const savedDoc = vi.mocked(savePortfolio).mock.calls[0][1];
    expect(savedDoc.pinnedSymbols).toEqual([
      "US500",
      "US100",
      "XAUUSD",
      "XAGUSD",
      "BTCUSD",
    ]);
    expect(result.current.lastSyncOrigin).toBe("save");
  });

  it("seeds and persists watchlists via getWorkspaceDefaults and updateWorkspacePrefs", async () => {
    const customLists = [
      { id: "default", name: "Pinned", symbols: ["US500"], isDefault: true },
      { id: "metals", name: "Metals", symbols: ["XAUUSD", "XAGUSD"], isDefault: false },
    ];

    // Local-only path: updates local document without remote API calls
    const localHook = renderHook(() =>
      usePortfolioSync({
        getWorkspaceDefaults: () => ({
          pinnedSymbols: ["US500"],
          watchlists: customLists,
          customInstruments: [],
        }),
      })
    );

    await act(async () => {
      await localHook.result.current.updateWorkspacePrefs({
        pinnedSymbols: ["US500", "BTCUSD"],
        watchlists: [
          { id: "default", name: "Pinned", symbols: ["US500", "BTCUSD"], isDefault: true },
          { id: "metals", name: "Metals", symbols: ["XAUUSD", "XAGUSD"], isDefault: false },
        ],
      });
    });

    expect(localHook.result.current.document.watchlists).toHaveLength(2);
    expect(localHook.result.current.document.watchlists?.[0].symbols).toEqual([
      "US500",
      "BTCUSD",
    ]);
    expect(savePortfolio).not.toHaveBeenCalled();
    localHook.unmount();

    // Paired path: seeds defaults and sends PUT with watchlists
    const pairedKey = "PairedWatchlistKey0123456789ABCDEFGH";
    window.localStorage.setItem(PORTFOLIO_KEY_STORAGE_KEY, pairedKey);
    vi.mocked(fetchPortfolio).mockResolvedValueOnce({
      version: "1",
      portfolio: {
        schemaVersion: 1,
        updatedAt: "2026-12-16T00:00:00Z",
        intervals: [],
        pinnedSymbols: [],
        customInstruments: [],
        watchlists: [],
      },
    });
    vi.mocked(savePortfolio).mockImplementationOnce(async (_k, doc) => ({
      version: "2",
      portfolio: doc,
    }));

    const pairedHook = renderHook(() =>
      usePortfolioSync({
        getWorkspaceDefaults: () => ({
          pinnedSymbols: ["US500"],
          watchlists: customLists,
          customInstruments: [],
        }),
      })
    );

    await waitFor(() => expect(pairedHook.result.current.syncStatus).toBe("synced"));
    await act(async () => {
      await pairedHook.result.current.updateWorkspacePrefs({
        watchlists: customLists,
      });
    });

    expect(savePortfolio).toHaveBeenCalledTimes(1);
    expect(vi.mocked(savePortfolio).mock.calls[0][1].watchlists).toEqual(customLists);
  });
});

describe("generatePortfolioKey", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("mints keys from crypto.getRandomValues", () => {
    const spy = vi.spyOn(globalThis.crypto, "getRandomValues");
    const key = generatePortfolioKey();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(isValidPortfolioKey(key)).toBe(true);
    expect(generatePortfolioKey()).not.toBe(key);
  });

  it("refuses to fall back to Math.random when no CSPRNG is available", () => {
    const mathRandom = vi.spyOn(Math, "random");
    vi.stubGlobal("crypto", undefined);
    expect(() => generatePortfolioKey()).toThrow(/Secure random generator unavailable/);
    expect(mathRandom).not.toHaveBeenCalled();
  });
});
