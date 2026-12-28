import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, fetchPortfolio, savePortfolio } from "../api/client";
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
  portfolioKey: string | null;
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
  connectExistingKey: (
    rawKey: string
  ) => Promise<{ ok: boolean; isEmpty?: boolean; error?: string }>;
  disconnectDevice: () => void;
  resolveConflictReloadLatest: () => Promise<PortfolioMutationResult>;
  resolveConflictOverwrite: () => Promise<PortfolioMutationResult>;
  buildPairLink: () => string | null;
}

export function isValidPortfolioKey(raw: string): boolean {
  const trimmed = raw.trim();
  if (!KEY_CHARSET_RE.test(trimmed)) return false;
  return new Set(trimmed).size >= 8;
}

export function generatePortfolioKey(): string {
  const bytes = new Uint8Array(32);
  if (
    typeof globalThis.crypto === "undefined" ||
    typeof globalThis.crypto.getRandomValues !== "function"
  ) {
    // The workspace key is a bearer capability; never mint it from a
    // predictable PRNG such as Math.random().
    throw new Error(
      "Secure random generator unavailable; cannot create a workspace sync key in this browser."
    );
  }
  globalThis.crypto.getRandomValues(bytes);
  let binary = "";
  for (const b of bytes) {
    binary += String.fromCharCode(b);
  }
  const encoded = btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  if (isValidPortfolioKey(encoded)) {
    return encoded;
  }
  return `fk_${Date.now().toString(36)}_${encoded}`.slice(0, 64);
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

function safeWriteStoredKey(key: string): void {
  try {
    window.localStorage.setItem(PORTFOLIO_KEY_STORAGE_KEY, key);
  } catch {
    // Private browsing or quota errors keep key alive in memory for the session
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

  const [initialBoot] = useState<{
    key: string | null;
    pairMessage: string | null;
  }>(() => {
    const { pairKey, strippedHref } = extractAndStripPairFromUrl(
      window.location.pathname,
      window.location.search,
      window.location.hash
    );
    if (strippedHref !== null) {
      window.history.replaceState(null, "", strippedHref);
    }
    if (pairKey !== null) {
      if (isValidPortfolioKey(pairKey)) {
        safeWriteStoredKey(pairKey);
        return {
          key: pairKey,
          pairMessage: "Workspace key imported via one-time pair link.",
        };
      }
      return {
        key: safeReadStoredKey(),
        pairMessage:
          "Pairing link contained an invalid key format and was ignored.",
      };
    }
    return { key: safeReadStoredKey(), pairMessage: null };
  });

  const [portfolioKey, setPortfolioKey] = useState<string | null>(initialBoot.key);
  const [document, setDocument] = useState<PortfolioDocument>(() =>
    createEmptyPortfolioDocument()
  );
  const [version, setVersion] = useState<string>("0");
  const [syncStatus, setSyncStatus] = useState<PortfolioSyncStatus>(() =>
    initialBoot.key ? "loading" : "local_only"
  );
  const [lastSyncOrigin, setLastSyncOrigin] =
    useState<PortfolioSyncOrigin>("none");
  const [syncError, setSyncError] = useState<string | null>(null);
  const [conflictState, setConflictState] =
    useState<PortfolioConflictState | null>(null);
  const [pairNotice, setPairNotice] = useState<string | null>(
    initialBoot.pairMessage
  );

  const keyRef = useRef<string | null>(portfolioKey);
  keyRef.current = portfolioKey;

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

  const loadForKey = useCallback(
    async (targetKey: string): Promise<PortfolioMutationResult> => {
      const seq = abortAndBumpReadSeq();
      const controller = new AbortController();
      activeReadAbortRef.current = controller;

      setSyncStatus("loading");
      setSyncError(null);
      try {
        const envelope = await fetchPortfolio(targetKey, controller.signal);
        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          readSeqRef.current !== seq
        ) {
          return { ok: false };
        }
        activeReadAbortRef.current = null;
        keyRef.current = targetKey;
        docRef.current = envelope.portfolio;
        versionRef.current = envelope.version;
        setPortfolioKey(targetKey);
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
          const empty = createEmptyPortfolioDocument();
          if (!mountedRef.current) return { ok: true };
          keyRef.current = targetKey;
          docRef.current = empty;
          versionRef.current = "0";
          setPortfolioKey(targetKey);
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
    if (!initialBoot.key) return;
    void loadForKey(initialBoot.key);
    return () => {
      abortAndBumpReadSeq();
    };
  }, [abortAndBumpReadSeq, initialBoot.key, loadForKey]);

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
        let activeKey = keyRef.current;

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

        if (!activeKey) {
          try {
            activeKey = generatePortfolioKey();
          } catch (err) {
            return {
              ok: false,
              error:
                err instanceof Error
                  ? err.message
                  : "Unable to create a workspace sync key.",
            };
          }
          safeWriteStoredKey(activeKey);
          keyRef.current = activeKey;
          setPortfolioKey(activeKey);
          versionRef.current = "0";
          setVersion("0");
        }

        // Optimistic update while PUT is in flight
        docRef.current = nextDoc;
        setDocument(nextDoc);
        setSyncStatus("syncing");
        setSyncError(null);

        try {
          const saved = await savePortfolio(activeKey, nextDoc, prevVersion);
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
            return {
              ok: false,
              error: err instanceof Error ? err.message : "Save failed",
            };
          }
          if (err instanceof ApiError && err.status === 409) {
            const msg =
              err.message ||
              "Workspace was modified on another device. Reload latest or overwrite.";
            docRef.current = prevDoc;
            setDocument(prevDoc);
            setConflictState({ pendingDocument: nextDoc, message: msg });
            setSyncStatus("conflict");
            setSyncError(msg);
            return { ok: false, error: msg };
          }
          const msg =
            err instanceof Error
              ? err.message
              : "Failed to save portfolio changes.";
          docRef.current = prevDoc;
          setDocument(prevDoc);
          setSyncStatus("error");
          setSyncError(msg);
          return { ok: false, error: msg };
        }
      };

      const nextPromise = writeChainRef.current.then(task, task);
      writeChainRef.current = nextPromise.catch(() => undefined);
      return nextPromise;
    },
    [abortAndBumpReadSeq]
  );

  const reloadFromServer = useCallback(async (): Promise<PortfolioMutationResult> => {
    const activeKey = keyRef.current;
    if (!activeKey) {
      setSyncStatus("local_only");
      setSyncError(null);
      return { ok: true };
    }
    return loadForKey(activeKey);
  }, [loadForKey]);

  const addInterval = useCallback(
    (input: {
      symbol: string;
      addedAt: string;
      strategyParams: PortfolioStrategyParams;
    }) => {
      const symbol = input.symbol.trim().toUpperCase();
      const params = normalizePortfolioStrategyParams(input.strategyParams);
      const nowIso = new Date().toISOString();
      return enqueueMutation((prev) => {
        const nextInterval: PortfolioInterval = {
          intervalId: generateIntervalId(symbol),
          symbol,
          strategyId: "norm200_1s",
          strategyParams: params,
          addedAt: input.addedAt.trim(),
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
    (input: {
      intervalId: string;
      addedAt: string;
      strategyParams: PortfolioStrategyParams;
    }) => {
      const params = normalizePortfolioStrategyParams(input.strategyParams);
      const nowIso = new Date().toISOString();
      return enqueueMutation((prev) => {
        let found = false;
        const nextIntervals = prev.intervals.map((iv) => {
          if (iv.intervalId !== input.intervalId) return iv;
          found = true;
          if (iv.status !== "ACTIVE") {
            throw new Error("Only ACTIVE intervals can be edited.");
          }
          return {
            ...iv,
            addedAt: input.addedAt.trim(),
            strategyParams: params,
            updatedAt: nowIso,
          };
        });
        if (!found) {
          throw new Error("Selected portfolio interval was not found.");
        }
        return {
          ...prev,
          schemaVersion: 1,
          updatedAt: nowIso,
          intervals: nextIntervals,
        };
      });
    },
    [enqueueMutation]
  );

  const closeActiveInterval = useCallback(
    (input: {
      intervalId: string;
      removedAt: string;
      exitPriceOverride: number | null;
    }) => {
      const nowIso = new Date().toISOString();
      return enqueueMutation((prev) => {
        let found = false;
        const nextIntervals = prev.intervals.map((iv) => {
          if (iv.intervalId !== input.intervalId) return iv;
          found = true;
          if (iv.status !== "ACTIVE") {
            throw new Error("Interval is already closed.");
          }
          return {
            ...iv,
            status: "CLOSED" as const,
            removedAt: input.removedAt.trim(),
            exitPriceOverride: input.exitPriceOverride,
            updatedAt: nowIso,
          };
        });
        if (!found) {
          throw new Error("Selected portfolio interval was not found.");
        }
        return {
          ...prev,
          schemaVersion: 1,
          updatedAt: nowIso,
          intervals: nextIntervals,
        };
      });
    },
    [enqueueMutation]
  );

  const deleteInterval = useCallback(
    (intervalId: string) => {
      const nowIso = new Date().toISOString();
      return enqueueMutation((prev) => {
        const nextIntervals = prev.intervals.filter(
          (iv) => iv.intervalId !== intervalId
        );
        if (nextIntervals.length === prev.intervals.length) {
          throw new Error("Selected portfolio interval was not found.");
        }
        return {
          ...prev,
          schemaVersion: 1,
          updatedAt: nowIso,
          intervals: nextIntervals,
        };
      });
    },
    [enqueueMutation]
  );

  const restoreDocument = useCallback(
    (nextDocument: PortfolioDocument) => {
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
      if (!keyRef.current) {
        const nextDoc: PortfolioDocument = {
          ...docRef.current,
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
        };
        docRef.current = nextDoc;
        setDocument(nextDoc);
        return { ok: true };
      }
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

  const connectExistingKey = useCallback(
    async (
      rawKey: string
    ): Promise<{ ok: boolean; isEmpty?: boolean; error?: string }> => {
      const trimmed = rawKey.trim();
      if (!isValidPortfolioKey(trimmed)) {
        return {
          ok: false,
          error:
            "Key must be 32-128 URL-safe characters ([A-Za-z0-9_-]) with at least 8 unique characters.",
        };
      }

      const seq = abortAndBumpReadSeq();
      const controller = new AbortController();
      activeReadAbortRef.current = controller;

      setSyncStatus("loading");
      setSyncError(null);
      try {
        const envelope = await fetchPortfolio(trimmed, controller.signal);
        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          readSeqRef.current !== seq
        ) {
          return { ok: false };
        }
        activeReadAbortRef.current = null;
        safeWriteStoredKey(trimmed);
        keyRef.current = trimmed;
        docRef.current = envelope.portfolio;
        versionRef.current = envelope.version;
        setPortfolioKey(trimmed);
        setDocument(envelope.portfolio);
        setVersion(envelope.version);
        setConflictState(null);
        setLastSyncOrigin("load");
        setSyncStatus("synced");
        setSyncError(null);
        return { ok: true, isEmpty: envelope.portfolio.intervals.length === 0 };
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
          if (!mountedRef.current) return { ok: false };
          safeWriteStoredKey(trimmed);
          const empty = createEmptyPortfolioDocument();
          keyRef.current = trimmed;
          docRef.current = empty;
          versionRef.current = "0";
          setPortfolioKey(trimmed);
          setDocument(empty);
          setVersion("0");
          setConflictState(null);
          setLastSyncOrigin("load");
          setSyncStatus("synced");
          setSyncError(null);
          return { ok: true, isEmpty: true };
        }
        const message =
          err instanceof Error
            ? err.message
            : "Could not verify workspace key with server.";
        if (mountedRef.current) {
          setSyncStatus(keyRef.current ? "error" : "local_only");
          setSyncError(message);
        }
        return { ok: false, error: message };
      }
    },
    [abortAndBumpReadSeq]
  );

  const disconnectDevice = useCallback(() => {
    abortAndBumpReadSeq();
    safeRemoveStoredKey();
    const empty = createEmptyPortfolioDocument();
    keyRef.current = null;
    docRef.current = empty;
    versionRef.current = "0";
    setPortfolioKey(null);
    setDocument(empty);
    setVersion("0");
    setConflictState(null);
    setLastSyncOrigin("none");
    setSyncStatus("local_only");
    setSyncError(null);
  }, [abortAndBumpReadSeq]);

  const resolveConflictReloadLatest = useCallback(async (): Promise<PortfolioMutationResult> => {
    const activeKey = keyRef.current;
    if (!activeKey) return { ok: false, error: "No active workspace key." };
    setConflictState(null);
    return loadForKey(activeKey);
  }, [loadForKey]);

  const resolveConflictOverwrite = useCallback(async (): Promise<PortfolioMutationResult> => {
    const activeKey = keyRef.current;
    const conflict = conflictRef.current;
    if (!activeKey || !conflict) {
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
        const latest = await fetchPortfolio(activeKey, controller.signal);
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
      const saved = await savePortfolio(
        activeKey,
        nextDoc,
        latestVersion,
        controller.signal
      );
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

  const buildPairLink = useCallback((): string | null => {
    const key = keyRef.current;
    if (!key) return null;
    const origin =
      typeof window !== "undefined" && window.location?.origin
        ? window.location.origin
        : "";
    return `${origin}/?view=portfolio&pair=${encodeURIComponent(key)}`;
  }, []);

  const clearError = useCallback(() => {
    setSyncError(null);
    if (syncStatus === "error") {
      setSyncStatus(keyRef.current ? "synced" : "local_only");
    }
  }, [syncStatus]);

  const clearPairNotice = useCallback(() => {
    setPairNotice(null);
  }, []);

  return useMemo(
    () => ({
      portfolioKey,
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
      connectExistingKey,
      disconnectDevice,
      resolveConflictReloadLatest,
      resolveConflictOverwrite,
      buildPairLink,
    }),
    [
      portfolioKey,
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
      connectExistingKey,
      disconnectDevice,
      resolveConflictReloadLatest,
      resolveConflictOverwrite,
      buildPairLink,
    ]
  );
}
