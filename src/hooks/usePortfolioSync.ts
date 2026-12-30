import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ApiError,
  fetchPortfolio,
  importLegacyPortfolio,
  savePortfolio,
} from "../api/client";
import type {
  CustomPortfolioInstrument,
  PortfolioDocument,
  PortfolioInterval,
  PortfolioStrategyParams,
  PortfolioSyncStatus,
  PortfolioWatchlist,
} from "../types/portfolio";
import {
  createEmptyPortfolioDocument,
  generateIntervalId,
  normalizePortfolioStrategyParams,
  validatePortfolioIntervalsInvariant,
} from "../utils/portfolioEngine";
import { extractAndStripPairFromUrl } from "../utils/urlState";

export const PORTFOLIO_KEY_STORAGE_KEY = "fractanomics.portfolio.key";
const KEY_CHARSET_RE = /^[A-Za-z0-9_-]{32,128}$/;

export type PortfolioSyncOrigin = "none" | "load" | "save";

export interface UsePortfolioSyncOptions {
  accountUsername?: string | null;
  getWorkspaceDefaults?: () => {
    pinnedSymbols?: string[];
    customInstruments?: CustomPortfolioInstrument[];
    watchlists?: PortfolioWatchlist[];
  };
}

export interface PortfolioConflictState {
  pendingDocument: PortfolioDocument;
  message: string;
}

export interface PortfolioMutationResult {
  ok: boolean;
  error?: string;
}

export interface PortfolioSyncControls {
  document: PortfolioDocument;
  version: string;
  syncStatus: PortfolioSyncStatus;
  lastSyncOrigin: PortfolioSyncOrigin;
  syncError: string | null;
  conflictState: PortfolioConflictState | null;
  pairNotice: string | null;
  clearError: () => void;
  clearPairNotice: () => void;
  reloadFromServer: () => Promise<PortfolioMutationResult>;
  addInterval: (input: {
    symbol: string;
    addedAt: string;
    strategyId?: "norm200_1s" | "ha_ma_1m";
    strategyParams: PortfolioStrategyParams;
  }) => Promise<PortfolioMutationResult>;
  updateActiveInterval: (input: {
    intervalId: string;
    addedAt: string;
    strategyParams: PortfolioStrategyParams;
  }) => Promise<PortfolioMutationResult>;
  closeActiveInterval: (input: {
    intervalId: string;
    removedAt: string;
    exitPriceOverride: number | null;
  }) => Promise<PortfolioMutationResult>;
  deleteInterval: (intervalId: string) => Promise<PortfolioMutationResult>;
  restoreDocument: (nextDocument: PortfolioDocument) => Promise<PortfolioMutationResult>;
  updateWorkspacePrefs: (input: {
    pinnedSymbols?: string[];
    customInstruments?: CustomPortfolioInstrument[];
    watchlists?: PortfolioWatchlist[];
  }) => Promise<PortfolioMutationResult>;
  resolveConflictReloadLatest: () => Promise<PortfolioMutationResult>;
  resolveConflictOverwrite: () => Promise<PortfolioMutationResult>;
}

export function isValidPortfolioKey(raw: string): boolean {
  const trimmed = raw.trim();
  if (!KEY_CHARSET_RE.test(trimmed)) return false;
  return new Set(trimmed).size >= 8;
}

function safeReadStoredKey(): string | null {
  try {
    const raw = window.localStorage.getItem(PORTFOLIO_KEY_STORAGE_KEY);
    if (!raw) return null;
    const trimmed = raw.trim();
    return isValidPortfolioKey(trimmed) ? trimmed : null;
  } catch {
    return null;
  }
}

function safeRemoveStoredKey(): void {
  try {
    window.localStorage.removeItem(PORTFOLIO_KEY_STORAGE_KEY);
  } catch {
    // Ignore storage removal errors
  }
}

export function usePortfolioSync(
  options: UsePortfolioSyncOptions = {}
): PortfolioSyncControls {
  const getWorkspaceDefaultsRef = useRef(options.getWorkspaceDefaults);
  getWorkspaceDefaultsRef.current = options.getWorkspaceDefaults;
  const accountUsernameRef = useRef(options.accountUsername ?? null);
  accountUsernameRef.current = options.accountUsername ?? null;

  const [initialLegacyKey] = useState<string | null>(() => {
    const { pairKey, strippedHref } = extractAndStripPairFromUrl(
      window.location.pathname,
      window.location.search,
      window.location.hash
    );
    if (strippedHref !== null) {
      window.history.replaceState(null, "", strippedHref);
    }
    if (pairKey !== null && isValidPortfolioKey(pairKey)) {
      return pairKey;
    }
    return safeReadStoredKey();
  });

  const [document, setDocument] = useState<PortfolioDocument>(() =>
    createEmptyPortfolioDocument()
  );
  const [version, setVersion] = useState<string>("0");
  const [syncStatus, setSyncStatus] = useState<PortfolioSyncStatus>("loading");
  const [lastSyncOrigin, setLastSyncOrigin] =
    useState<PortfolioSyncOrigin>("none");
  const [syncError, setSyncError] = useState<string | null>(null);
  const [conflictState, setConflictState] =
    useState<PortfolioConflictState | null>(null);
  const [pairNotice, setPairNotice] = useState<string | null>(null);

  const docRef = useRef<PortfolioDocument>(document);
  docRef.current = document;

  const versionRef = useRef<string>(version);
  versionRef.current = version;

  const conflictRef = useRef<PortfolioConflictState | null>(conflictState);
  conflictRef.current = conflictState;

  const writeChainRef = useRef<Promise<unknown>>(Promise.resolve());
  const mountedRef = useRef<boolean>(true);
  const readSeqRef = useRef<number>(0);
  const activeReadAbortRef = useRef<AbortController | null>(null);

  const abortAndBumpReadSeq = useCallback((): number => {
    readSeqRef.current += 1;
    activeReadAbortRef.current?.abort();
    activeReadAbortRef.current = null;
    return readSeqRef.current;
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      activeReadAbortRef.current?.abort();
      activeReadAbortRef.current = null;
    };
  }, []);

  const loadAccountPortfolio = useCallback(
    async (legacyKeyCandidate?: string | null): Promise<PortfolioMutationResult> => {
      const seq = abortAndBumpReadSeq();
      const controller = new AbortController();
      activeReadAbortRef.current = controller;

      setSyncStatus("loading");
      setSyncError(null);
      try {
        const envelope = await fetchPortfolio(controller.signal);
        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          readSeqRef.current !== seq
        ) {
          return { ok: false };
        }
        activeReadAbortRef.current = null;
        if (legacyKeyCandidate) {
          // Account already has a saved portfolio; clear legacy local key without clobbering.
          safeRemoveStoredKey();
        }
        docRef.current = envelope.portfolio;
        versionRef.current = envelope.version;
        setDocument(envelope.portfolio);
        setVersion(envelope.version);
        setConflictState(null);
        setLastSyncOrigin("load");
        setSyncStatus("synced");
        setSyncError(null);
        return { ok: true };
      } catch (err) {
        if (
          (err instanceof DOMException && err.name === "AbortError") ||
          controller.signal.aborted ||
          readSeqRef.current !== seq
        ) {
          return { ok: false };
        }
        activeReadAbortRef.current = null;
        if (err instanceof ApiError && err.status === 404) {
          if (legacyKeyCandidate) {
            try {
              const migrated = await importLegacyPortfolio(
                legacyKeyCandidate,
                controller.signal
              );
              safeRemoveStoredKey();
              if (
                !mountedRef.current ||
                controller.signal.aborted ||
                readSeqRef.current !== seq
              ) {
                return { ok: false };
              }
              if (migrated.imported && migrated.portfolio && migrated.version) {
                docRef.current = migrated.portfolio;
                versionRef.current = migrated.version;
                setDocument(migrated.portfolio);
                setVersion(migrated.version);
                setConflictState(null);
                setLastSyncOrigin("load");
                setSyncStatus("synced");
                setSyncError(null);
                const label = accountUsernameRef.current;
                setPairNotice(
                  label
                    ? `Your existing local portfolio was imported to ${label}.`
                    : "Your existing local portfolio was imported to your account."
                );
                return { ok: true };
              }
            } catch (importErr) {
              if (
                (importErr instanceof DOMException &&
                  importErr.name === "AbortError") ||
                controller.signal.aborted ||
                readSeqRef.current !== seq
              ) {
                return { ok: false };
              }
              if (
                importErr instanceof ApiError &&
                (importErr.status === 404 || importErr.status === 409)
              ) {
                safeRemoveStoredKey();
              } else {
                // Transient failure (network / 5xx): keep the legacy key and surface an
                // error so Retry re-attempts the import instead of creating an empty
                // account portfolio that would orphan the legacy data.
                const message =
                  importErr instanceof Error
                    ? importErr.message
                    : "Failed to import your existing local portfolio.";
                setSyncStatus("error");
                setSyncError(message);
                return { ok: false, error: message };
              }
            }
          }

          const empty = createEmptyPortfolioDocument();
          if (!mountedRef.current || readSeqRef.current !== seq) {
            return { ok: false };
          }
          docRef.current = empty;
          versionRef.current = "0";
          setDocument(empty);
          setVersion("0");
          setConflictState(null);
          setLastSyncOrigin("load");
          setSyncStatus("synced");
          setSyncError(null);
          return { ok: true };
        }
        const message =
          err instanceof Error
            ? err.message
            : "Failed to load synced portfolio.";
        if (mountedRef.current) {
          setSyncStatus("error");
          setSyncError(message);
        }
        return { ok: false, error: message };
      }
    },
    [abortAndBumpReadSeq]
  );

  useEffect(() => {
    void loadAccountPortfolio(initialLegacyKey);
    return () => {
      abortAndBumpReadSeq();
    };
  }, [abortAndBumpReadSeq, initialLegacyKey, loadAccountPortfolio]);

  const enqueueMutation = useCallback(
    (
      buildNextDoc: (prev: PortfolioDocument) => PortfolioDocument,
      seedWorkspaceDefaults = true
    ): Promise<PortfolioMutationResult> => {
      const task = async (): Promise<PortfolioMutationResult> => {
        if (conflictRef.current !== null) {
          return {
            ok: false,
            error:
              "Resolve the active version conflict before saving additional changes.",
          };
        }

        const seq = abortAndBumpReadSeq();
        const prevDoc = docRef.current;
        const prevVersion = versionRef.current;

        let nextDoc: PortfolioDocument;
        try {
          nextDoc = buildNextDoc(prevDoc);
        } catch (err) {
          return {
            ok: false,
            error:
              err instanceof Error ? err.message : "Invalid portfolio change.",
          };
        }

        if (seedWorkspaceDefaults) {
          const defaults = getWorkspaceDefaultsRef.current?.();
          if (defaults) {
            const needsPinned =
              (!nextDoc.pinnedSymbols || nextDoc.pinnedSymbols.length === 0) &&
              Array.isArray(defaults.pinnedSymbols) &&
              defaults.pinnedSymbols.length > 0;
            const needsCustom =
              (!nextDoc.customInstruments ||
                nextDoc.customInstruments.length === 0) &&
              Array.isArray(defaults.customInstruments) &&
              defaults.customInstruments.length > 0;
            const needsWatchlists =
              (!nextDoc.watchlists || nextDoc.watchlists.length === 0) &&
              Array.isArray(defaults.watchlists) &&
              defaults.watchlists.length > 0;
            if (needsPinned || needsCustom || needsWatchlists) {
              nextDoc = {
                ...nextDoc,
                ...(needsPinned
                  ? { pinnedSymbols: [...defaults.pinnedSymbols!] }
                  : {}),
                ...(needsCustom
                  ? { customInstruments: [...defaults.customInstruments!] }
                  : {}),
                ...(needsWatchlists
                  ? {
                      watchlists: defaults.watchlists!.map((wl) => ({
                        ...wl,
                        symbols: [...wl.symbols],
                        ...(wl.rules && wl.rules.length > 0
                          ? {
                              rules: wl.rules.map((r) => ({
                                ...r,
                                excludedSymbols: [...r.excludedSymbols],
                              })),
                            }
                          : {}),
                      })),
                    }
                  : {}),
              };
            }
          }
        }

        const invariantError = validatePortfolioIntervalsInvariant(
          nextDoc.intervals
        );
        if (invariantError) {
          return { ok: false, error: invariantError };
        }

        docRef.current = nextDoc;
        setDocument(nextDoc);
        setSyncStatus("syncing");
        setSyncError(null);

        try {
          const saved = await savePortfolio(nextDoc, prevVersion);
          if (!mountedRef.current || readSeqRef.current !== seq) {
            return { ok: false };
          }
          docRef.current = saved.portfolio;
          versionRef.current = saved.version;
          setDocument(saved.portfolio);
          setVersion(saved.version);
          setConflictState(null);
          setLastSyncOrigin("save");
          setSyncStatus("synced");
          setSyncError(null);
          return { ok: true };
        } catch (err) {
          if (!mountedRef.current || readSeqRef.current !== seq) {
            return { ok: false };
          }
          if (err instanceof ApiError && err.status === 409) {
            const msg =
              err.message ||
              "Your portfolio was updated from another tab or device.";
            setConflictState({ pendingDocument: nextDoc, message: msg });
            setSyncStatus("conflict");
            setSyncError(msg);
            return { ok: false, error: msg };
          }
          docRef.current = prevDoc;
          setDocument(prevDoc);
          const msg =
            err instanceof Error
              ? err.message
              : "Failed to save portfolio changes.";
          setSyncStatus("error");
          setSyncError(msg);
          return { ok: false, error: msg };
        }
      };

      const chained = writeChainRef.current.then(task, task);
      writeChainRef.current = chained.then(
        () => undefined,
        () => undefined
      );
      return chained;
    },
    [abortAndBumpReadSeq]
  );

  const reloadFromServer = useCallback(async (): Promise<PortfolioMutationResult> => {
    return loadAccountPortfolio(safeReadStoredKey());
  }, [loadAccountPortfolio]);

  const addInterval = useCallback(
    async (input: {
      symbol: string;
      addedAt: string;
      strategyId?: "norm200_1s" | "ha_ma_1m";
      strategyParams: PortfolioStrategyParams;
    }): Promise<PortfolioMutationResult> => {
      const symbol = input.symbol.trim().toUpperCase();
      const addedAt = input.addedAt.trim();
      const strategyId = input.strategyId ?? "norm200_1s";
      const normalized = normalizePortfolioStrategyParams(input.strategyParams);
      const nowIso = new Date().toISOString();

      return enqueueMutation((prev) => {
        const hasActive = prev.intervals.some(
          (item) => item.symbol === symbol && item.status === "ACTIVE"
        );
        if (hasActive) {
          throw new Error(`${symbol} is already active in your portfolio.`);
        }
        const nextInterval: PortfolioInterval = {
          intervalId: generateIntervalId(symbol),
          symbol,
          strategyId,
          strategyParams: normalized,
          addedAt,
          removedAt: null,
          status: "ACTIVE",
          exitPriceOverride: null,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        return {
          ...prev,
          schemaVersion: 1,
          updatedAt: nowIso,
          intervals: [...prev.intervals, nextInterval],
        };
      });
    },
    [enqueueMutation]
  );

  const updateActiveInterval = useCallback(
    async (input: {
      intervalId: string;
      addedAt: string;
      strategyParams: PortfolioStrategyParams;
    }): Promise<PortfolioMutationResult> => {
      const addedAt = input.addedAt.trim();
      const normalized = normalizePortfolioStrategyParams(input.strategyParams);
      const nowIso = new Date().toISOString();

      return enqueueMutation((prev) => {
        let found = false;
        const intervals = prev.intervals.map((item) => {
          if (item.intervalId !== input.intervalId) return item;
          found = true;
          if (item.status !== "ACTIVE") {
            throw new Error("Only active portfolio intervals can be updated.");
          }
          return {
            ...item,
            addedAt,
            strategyParams: normalized,
            updatedAt: nowIso,
          };
        });
        if (!found) {
          throw new Error("Portfolio interval not found.");
        }
        return {
          ...prev,
          schemaVersion: 1,
          updatedAt: nowIso,
          intervals,
        };
      });
    },
    [enqueueMutation]
  );

  const closeActiveInterval = useCallback(
    async (input: {
      intervalId: string;
      removedAt: string;
      exitPriceOverride: number | null;
    }): Promise<PortfolioMutationResult> => {
      const removedAt = input.removedAt.trim();
      const nowIso = new Date().toISOString();

      return enqueueMutation((prev) => {
        let found = false;
        const intervals = prev.intervals.map((item) => {
          if (item.intervalId !== input.intervalId) return item;
          found = true;
          if (item.status !== "ACTIVE") {
            throw new Error("Portfolio interval is already closed.");
          }
          if (removedAt <= item.addedAt) {
            throw new Error("Close date must be after the entry date.");
          }
          return {
            ...item,
            status: "CLOSED" as const,
            removedAt,
            exitPriceOverride: input.exitPriceOverride,
            updatedAt: nowIso,
          };
        });
        if (!found) {
          throw new Error("Portfolio interval not found.");
        }
        return {
          ...prev,
          schemaVersion: 1,
          updatedAt: nowIso,
          intervals,
        };
      });
    },
    [enqueueMutation]
  );

  const deleteInterval = useCallback(
    async (intervalId: string): Promise<PortfolioMutationResult> => {
      const nowIso = new Date().toISOString();
      return enqueueMutation((prev) => ({
        ...prev,
        schemaVersion: 1,
        updatedAt: nowIso,
        intervals: prev.intervals.filter((item) => item.intervalId !== intervalId),
      }));
    },
    [enqueueMutation]
  );

  const restoreDocument = useCallback(
    async (nextDocument: PortfolioDocument): Promise<PortfolioMutationResult> => {
      const nowIso = new Date().toISOString();
      return enqueueMutation(
        () => ({
          ...nextDocument,
          schemaVersion: 1,
          updatedAt: nowIso,
        }),
        false
      );
    },
    [enqueueMutation]
  );

  const updateWorkspacePrefs = useCallback(
    async (input: {
      pinnedSymbols?: string[];
      customInstruments?: CustomPortfolioInstrument[];
      watchlists?: PortfolioWatchlist[];
    }): Promise<PortfolioMutationResult> => {
      const nowIso = new Date().toISOString();
      const clonedWatchlists =
        input.watchlists !== undefined
          ? input.watchlists.map((wl) => ({
              ...wl,
              symbols: [...wl.symbols],
              ...(wl.rules && wl.rules.length > 0
                ? {
                    rules: wl.rules.map((r) => ({
                      ...r,
                      excludedSymbols: [...r.excludedSymbols],
                    })),
                  }
                : {}),
            }))
          : undefined;

      return enqueueMutation(
        (prev) => ({
          ...prev,
          schemaVersion: 1,
          updatedAt: nowIso,
          ...(input.pinnedSymbols !== undefined
            ? { pinnedSymbols: [...input.pinnedSymbols] }
            : {}),
          ...(input.customInstruments !== undefined
            ? { customInstruments: [...input.customInstruments] }
            : {}),
          ...(clonedWatchlists !== undefined
            ? { watchlists: clonedWatchlists }
            : {}),
        }),
        false
      );
    },
    [enqueueMutation]
  );

  const resolveConflictReloadLatest = useCallback(async (): Promise<PortfolioMutationResult> => {
    setConflictState(null);
    return loadAccountPortfolio(null);
  }, [loadAccountPortfolio]);

  const resolveConflictOverwrite = useCallback(async (): Promise<PortfolioMutationResult> => {
    const conflict = conflictRef.current;
    if (!conflict) {
      return { ok: false, error: "No active conflict to overwrite." };
    }
    const seq = abortAndBumpReadSeq();
    const controller = new AbortController();
    activeReadAbortRef.current = controller;

    setSyncStatus("syncing");
    setSyncError(null);
    try {
      let latestVersion = versionRef.current;
      try {
        const latest = await fetchPortfolio(controller.signal);
        latestVersion = latest.version;
      } catch (fetchErr) {
        if (fetchErr instanceof ApiError && fetchErr.status === 404) {
          latestVersion = "0";
        } else {
          throw fetchErr;
        }
      }
      if (
        !mountedRef.current ||
        controller.signal.aborted ||
        readSeqRef.current !== seq
      ) {
        return { ok: false };
      }
      const nextDoc: PortfolioDocument = {
        ...conflict.pendingDocument,
        updatedAt: new Date().toISOString(),
      };
      const saved = await savePortfolio(nextDoc, latestVersion, controller.signal);
      if (
        !mountedRef.current ||
        controller.signal.aborted ||
        readSeqRef.current !== seq
      ) {
        return { ok: false };
      }
      activeReadAbortRef.current = null;
      docRef.current = saved.portfolio;
      versionRef.current = saved.version;
      setDocument(saved.portfolio);
      setVersion(saved.version);
      setConflictState(null);
      setLastSyncOrigin("save");
      setSyncStatus("synced");
      setSyncError(null);
      return { ok: true };
    } catch (err) {
      if (
        (err instanceof DOMException && err.name === "AbortError") ||
        controller.signal.aborted ||
        readSeqRef.current !== seq
      ) {
        return { ok: false };
      }
      activeReadAbortRef.current = null;
      const msg =
        err instanceof Error ? err.message : "Failed to overwrite server state.";
      if (mountedRef.current) {
        setSyncStatus("conflict");
        setSyncError(msg);
      }
      return { ok: false, error: msg };
    }
  }, [abortAndBumpReadSeq]);

  const clearError = useCallback(() => {
    setSyncError(null);
    if (syncStatus === "error") {
      setSyncStatus("synced");
    }
  }, [syncStatus]);

  const clearPairNotice = useCallback(() => {
    setPairNotice(null);
  }, []);

  return useMemo(
    () => ({
      document,
      version,
      syncStatus,
      lastSyncOrigin,
      syncError,
      conflictState,
      pairNotice,
      clearError,
      clearPairNotice,
      reloadFromServer,
      addInterval,
      updateActiveInterval,
      closeActiveInterval,
      deleteInterval,
      restoreDocument,
      updateWorkspacePrefs,
      resolveConflictReloadLatest,
      resolveConflictOverwrite,
    }),
    [
      document,
      version,
      syncStatus,
      lastSyncOrigin,
      syncError,
      conflictState,
      pairNotice,
      clearError,
      clearPairNotice,
      reloadFromServer,
      addInterval,
      updateActiveInterval,
      closeActiveInterval,
      deleteInterval,
      restoreDocument,
      updateWorkspacePrefs,
      resolveConflictReloadLatest,
      resolveConflictOverwrite,
    ]
  );
}
