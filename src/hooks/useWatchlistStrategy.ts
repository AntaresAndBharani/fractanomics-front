import { useEffect, useMemo, useRef, useState } from "react";
import { ApiError, bundleAssetToCandlesResponse } from "../api/client";
import { getStrategyById } from "../strategies/registry";
import type {
  AssetStrategyStatus,
  Norm200StrategyParams,
  StrategyId,
  StrategySimulationResult,
} from "../strategies/types";
import type { CandlesResponse } from "../types/market";
import {
  buildStrategyParamsKey,
  strategyCache as defaultStrategyCache,
  type StrategyCacheManager,
} from "../utils/strategyCache";
import type { SharedCandleCache } from "./useCandleCache";

export interface WatchlistStrategyEntry {
  loading: boolean;
  error: string | null;
  status: AssetStrategyStatus | null;
  simulation: StrategySimulationResult | null;
  candlesData: CandlesResponse | null;
}

export interface WatchlistStrategyProgress {
  scanned: number;
  total: number;
  scanning: boolean;
  errors: number;
}

export interface UseWatchlistStrategyOptions {
  enabled: boolean;
  strategyId: StrategyId | null;
  params: Norm200StrategyParams;
  symbols: readonly string[];
  activeSymbol?: string;
  refreshTick: number;
  candleCache: SharedCandleCache;
  bundleScopes?: readonly string[];
  strategyCache?: StrategyCacheManager;
}

export interface UseWatchlistStrategyResult {
  bySymbol: Record<string, WatchlistStrategyEntry>;
  progress: WatchlistStrategyProgress;
}

const FLUSH_BATCH_INTERVAL_MS = 60;
const LOCAL_SIM_CHUNK_SIZE = 12;
const BUNDLE_MIN_MISSING_THRESHOLD = 5;

const EMPTY_PROGRESS: WatchlistStrategyProgress = {
  scanned: 0,
  total: 0,
  scanning: false,
  errors: 0,
};

function toErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    return err.code ? `${err.status} ${err.code} — ${err.message}` : err.message;
  }
  if (err instanceof Error) {
    return err.message;
  }
  return "Unavailable";
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === "AbortError";
}

function yieldToMainThread(): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 0);
  });
}

/**
 * Low-RAM sidebar strategy signal scanner sharing `strategyCache` (lightweight
 * `memoryStatuses` LRU + IndexedDB `candles_1d`) and curated GCS market bundles.
 * Intentionally runs with `includeDailySeries: false` so 503-stock sidebar scans
 * never retain multi-decade `StrategyDailyPoint[]` arrays in RAM.
 */
export function useWatchlistStrategy({
  enabled,
  strategyId,
  params,
  symbols,
  activeSymbol,
  refreshTick,
  candleCache,
  bundleScopes = [],
  strategyCache = defaultStrategyCache,
}: UseWatchlistStrategyOptions): UseWatchlistStrategyResult {
  const [entriesBySymbol, setEntriesBySymbol] = useState<
    Record<string, WatchlistStrategyEntry>
  >({});
  const [activeFull, setActiveFull] = useState<{
    symbol: string;
    entry: WatchlistStrategyEntry;
  } | null>(null);
  const [progress, setProgress] = useState<WatchlistStrategyProgress>(EMPTY_PROGRESS);
  const abortRef = useRef<AbortController | null>(null);
  const activeSymbolRef = useRef(activeSymbol);
  activeSymbolRef.current = activeSymbol;
  const prevRefreshTickRef = useRef(refreshTick);
  const prevActiveRefreshTickRef = useRef(refreshTick);

  const uniqueBundleScopes = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of bundleScopes) {
      const clean = raw.trim();
      if (clean && !seen.has(clean)) {
        seen.add(clean);
        out.push(clean);
      }
    }
    return out;
  }, [bundleScopes]);

  const symbolsKey = symbols.join(",");
  const bundleScopesKey = uniqueBundleScopes.join(",");
  const paramsKey = buildStrategyParamsKey(params, strategyId ?? undefined);

  // Background scan effect: intentionally excludes activeSymbol from deps so selecting
  // a different row in a large index never aborts, wipes, or refetches the full scan.
  useEffect(() => {
    const strategy = enabled && strategyId ? getStrategyById(strategyId) : null;
    if (!strategy || !strategyId || symbols.length === 0) {
      abortRef.current?.abort();
      setEntriesBySymbol({});
      setProgress(EMPTY_PROGRESS);
      prevRefreshTickRef.current = refreshTick;
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const forceRefresh = refreshTick > prevRefreshTickRef.current;
    prevRefreshTickRef.current = refreshTick;
    const invalidationPromise = forceRefresh
      ? strategyCache.invalidateSymbols(symbols)
      : Promise.resolve();

    const total = symbols.length;
    const isLargeScan = total > 40;
    const pendingEntries: Record<string, WatchlistStrategyEntry> = {};
    const nextSnapshot: Record<string, WatchlistStrategyEntry> = {};
    const missing: string[] = [];
    let scannedCount = 0;
    let errorCount = 0;

    for (const sym of symbols) {
      const keepFull = sym === activeSymbolRef.current;
      const hit = !forceRefresh ? candleCache.get(sym, "1D", refreshTick) : null;
      if (hit) {
        const sim = strategy.simulate(hit.candles, params, { symbol: sym });
        nextSnapshot[sym] = {
          loading: false,
          error: null,
          status: sim.status,
          simulation: keepFull ? sim : null,
          candlesData: keepFull ? hit : null,
        };
        // `candleCache` entries expire by refreshTick only (no wall-clock TTL), so never
        // stamp them as fresh into the persistent strategy cache.
        scannedCount += 1;
        continue;
      }

      if (!forceRefresh && !keepFull) {
        const memStatus = strategyCache.getMemoryStatus(sym, strategyId, paramsKey);
        if (memStatus) {
          nextSnapshot[sym] = {
            loading: false,
            error: null,
            status: memStatus.status,
            simulation: null,
            candlesData: null,
          };
          scannedCount += 1;
          continue;
        }
      }

      nextSnapshot[sym] = {
        loading: true,
        error: null,
        status: null,
        simulation: null,
        candlesData: null,
      };
      missing.push(sym);
    }

    setEntriesBySymbol(nextSnapshot);
    setProgress({
      scanned: scannedCount,
      total,
      scanning: missing.length > 0,
      errors: errorCount,
    });

    if (missing.length === 0) {
      return () => controller.abort();
    }

    let flushTimer: number | null = null;
    const flush = () => {
      if (flushTimer !== null) {
        window.clearTimeout(flushTimer);
        flushTimer = null;
      }
      if (controller.signal.aborted) return;
      const keys = Object.keys(pendingEntries);
      if (keys.length > 0) {
        const batch = { ...pendingEntries };
        for (const k of keys) delete pendingEntries[k];
        setEntriesBySymbol((prev) => ({ ...prev, ...batch }));
      }
      setProgress({
        scanned: scannedCount,
        total,
        scanning: scannedCount < total,
        errors: errorCount,
      });
    };

    const scheduleFlush = () => {
      if (flushTimer !== null) return;
      flushTimer = window.setTimeout(flush, FLUSH_BATCH_INTERVAL_MS);
    };

    const simulateAndQueue = async (
      entries: readonly { sym: string; res: CandlesResponse }[],
      cachedAtMs: number
    ) => {
      for (let i = 0; i < entries.length; i += LOCAL_SIM_CHUNK_SIZE) {
        if (controller.signal.aborted) return;
        const chunk = entries.slice(i, i + LOCAL_SIM_CHUNK_SIZE);
        for (const { sym, res } of chunk) {
          const keepFull = sym === activeSymbolRef.current;
          const sim = strategy.simulate(res.candles, params, { symbol: sym });
          pendingEntries[sym] = {
            loading: false,
            error: null,
            status: sim.status,
            simulation: keepFull ? sim : null,
            candlesData: keepFull ? res : null,
          };
          strategyCache.putMemoryStatus(sym, strategyId, paramsKey, sim.status, cachedAtMs);
          scannedCount += 1;
        }
        flush();
        if (i + LOCAL_SIM_CHUNK_SIZE < entries.length) {
          await yieldToMainThread();
        }
      }
    };

    const runPipeline = async () => {
      await invalidationPromise;
      if (controller.signal.aborted) return;

      let unresolved = [...missing];

      // Stage 2: Reuse persisted stat_summaries (already computed by Stats) for instant status hits;
      // falls back to IndexedDB candles_1d + lightweight simulation (no dailySeries generated).
      if (!forceRefresh && unresolved.length > 0) {
        const summaryCandidates = unresolved.filter((s) => s !== activeSymbolRef.current);
        if (summaryCandidates.length > 0) {
          const persisted = await strategyCache.getPersistedSummariesBatch(
            summaryCandidates,
            strategyId,
            paramsKey,
            { retainSummaries: false }
          );
          if (controller.signal.aborted) return;
          if (persisted.size > 0) {
            const remaining: string[] = [];
            for (const sym of unresolved) {
              const hit = sym !== activeSymbolRef.current ? persisted.get(sym.toUpperCase()) : null;
              if (hit && hit.summary.status) {
                pendingEntries[sym] = {
                  loading: false,
                  error: null,
                  status: hit.summary.status,
                  simulation: null,
                  candlesData: null,
                };
                scannedCount += 1;
              } else {
                remaining.push(sym);
              }
            }
            unresolved = remaining;
            flush();
          }
        }
      }

      if (unresolved.length === 0 || controller.signal.aborted) {
        flush();
        return;
      }

      if (!forceRefresh && unresolved.length > 0) {
        const cachedCandles = await strategyCache.getCandlesBatchWithMeta(unresolved);
        if (controller.signal.aborted) return;
        if (cachedCandles.size > 0) {
          const byTimestamp = new Map<number, { sym: string; res: CandlesResponse }[]>();
          const remaining: string[] = [];
          for (const sym of unresolved) {
            const hit = cachedCandles.get(sym.toUpperCase());
            if (hit) {
              const bucket = byTimestamp.get(hit.cachedAtMs) ?? [];
              bucket.push({ sym, res: hit.response });
              byTimestamp.set(hit.cachedAtMs, bucket);
            } else {
              remaining.push(sym);
            }
          }
          for (const [tsMs, entries] of byTimestamp.entries()) {
            await simulateAndQueue(entries, tsMs);
            if (controller.signal.aborted) return;
          }
          unresolved = remaining;
        }
      }

      if (unresolved.length === 0 || controller.signal.aborted) {
        flush();
        return;
      }

      // Stage 3: Curated GCS market candle bundles (shared with Stats view)
      if (uniqueBundleScopes.length > 0 && unresolved.length >= BUNDLE_MIN_MISSING_THRESHOLD) {
        const missingByUpper = new Map<string, string>();
        for (const sym of unresolved) {
          missingByUpper.set(sym.toUpperCase(), sym);
        }
        for (const scope of uniqueBundleScopes) {
          if (controller.signal.aborted || missingByUpper.size === 0) break;
          try {
            await strategyCache.fetchBundleScopeParts(
              scope,
              async (bundle) => {
                if (controller.signal.aborted) return;
                const builtAtMs = Date.parse(bundle.built_at);
                const effectiveTs = Number.isFinite(builtAtMs) ? builtAtMs : Date.now();
                const allBundleResponses: CandlesResponse[] = [];
                const matched: { sym: string; res: CandlesResponse }[] = [];

                for (const [rawSym, assetWire] of Object.entries(bundle.assets)) {
                  const upper = rawSym.trim().toUpperCase();
                  const res = bundleAssetToCandlesResponse(upper, assetWire);
                  allBundleResponses.push(res);
                  const originalSym = missingByUpper.get(upper);
                  if (originalSym) {
                    matched.push({ sym: originalSym, res });
                    missingByUpper.delete(upper);
                  }
                }

                if (allBundleResponses.length > 0) {
                  void strategyCache.putCandlesBatch(allBundleResponses, effectiveTs);
                }
                if (matched.length > 0) {
                  await simulateAndQueue(matched, effectiveTs);
                }
              },
              { refresh: forceRefresh, signal: controller.signal }
            );
          } catch (err) {
            if (isAbortError(err) || controller.signal.aborted) return;
            // Graceful fallback to per-symbol /candles
          }
        }
        unresolved = Array.from(missingByUpper.values());
      }

      if (unresolved.length === 0 || controller.signal.aborted) {
        flush();
        return;
      }

      // Stage 4: Per-symbol fallback (concurrency <= 6)
      const queue = [...unresolved];
      const workerCount = Math.min(6, queue.length);
      const runWorker = async () => {
        while (queue.length > 0 && !controller.signal.aborted) {
          const sym = queue.shift();
          if (!sym) break;
          const keepFull = sym === activeSymbolRef.current;
          try {
            const ramHit = candleCache.get(sym, "1D", refreshTick) !== null;
            const res = await candleCache.fetch(
              sym,
              "1D",
              refreshTick,
              controller.signal,
              { storeInCache: keepFull || !isLargeScan }
            );
            if (controller.signal.aborted) return;
            // Single-pass lightweight simulation; evict raw candles for non-active rows to keep RAM low.
            const sim = strategy.simulate(res.candles, params, { symbol: sym });
            pendingEntries[sym] = {
              loading: false,
              error: null,
              status: sim.status,
              simulation: keepFull ? sim : null,
              candlesData: keepFull ? res : null,
            };
            if (!ramHit) {
              const tsNow = Date.now();
              strategyCache.putMemoryStatus(sym, strategyId, paramsKey, sim.status, tsNow);
              void strategyCache.putCandle(res, tsNow);
            }
          } catch (err) {
            if (isAbortError(err) || controller.signal.aborted) return;
            errorCount += 1;
            pendingEntries[sym] = {
              loading: false,
              error: toErrorMessage(err),
              status: null,
              simulation: null,
              candlesData: null,
            };
          } finally {
            if (!controller.signal.aborted) {
              scannedCount += 1;
              if (scannedCount >= total) {
                flush();
              } else {
                scheduleFlush();
              }
            }
          }
        }
      };

      await Promise.allSettled(
        Array.from({ length: workerCount }, () => runWorker())
      );
      if (!controller.signal.aborted) {
        flush();
      }
    };

    void runPipeline();

    return () => {
      if (flushTimer !== null) {
        window.clearTimeout(flushTimer);
      }
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    enabled,
    strategyId,
    symbolsKey,
    bundleScopesKey,
    paramsKey,
    refreshTick,
    candleCache,
    strategyCache,
  ]);

  // Dedicated lightweight effect for activeSymbol so its full simulation & 1D candles
  // are always available for chart overlays/panel without disturbing a running index scan.
  useEffect(() => {
    const strategy = enabled && strategyId ? getStrategyById(strategyId) : null;
    if (!strategy || !strategyId || !activeSymbol) {
      setActiveFull(null);
      prevActiveRefreshTickRef.current = refreshTick;
      return;
    }

    const forceRefresh = refreshTick > prevActiveRefreshTickRef.current;
    prevActiveRefreshTickRef.current = refreshTick;

    const controller = new AbortController();
    const sym = activeSymbol;
    const hit = !forceRefresh ? candleCache.get(sym, "1D", refreshTick) : null;
    if (hit) {
      const sim = strategy.simulate(hit.candles, params, { symbol: sym });
      setActiveFull({
        symbol: sym,
        entry: {
          loading: false,
          error: null,
          status: sim.status,
          simulation: sim,
          candlesData: hit,
        },
      });
      return () => controller.abort();
    }

    const loadActive = async () => {
      try {
        if (forceRefresh) {
          await strategyCache.invalidateSymbols([sym]);
          if (controller.signal.aborted) return;
        }
        const cachedMap = !forceRefresh
          ? await strategyCache.getCandlesBatchWithMeta([sym])
          : new Map<string, { response: CandlesResponse; cachedAtMs: number }>();
        if (controller.signal.aborted) return;
        const cachedEntry = cachedMap.get(sym.toUpperCase());
        const ramHit = !cachedEntry && candleCache.get(sym, "1D", refreshTick) !== null;
        const res =
          cachedEntry?.response ??
          (await candleCache.fetch(sym, "1D", refreshTick, controller.signal, {
            storeInCache: true,
          }));
        if (controller.signal.aborted) return;
        const tsNow = cachedEntry?.cachedAtMs ?? Date.now();
        // RAM `candleCache` hits have no wall-clock freshness guarantee; only persist real downloads.
        const persistable = !!cachedEntry || !ramHit;
        if (!cachedEntry && persistable) {
          void strategyCache.putCandle(res, tsNow);
        }
        const sim = strategy.simulate(res.candles, params, { symbol: sym });
        setActiveFull({
          symbol: sym,
          entry: {
            loading: false,
            error: null,
            status: sim.status,
            simulation: sim,
            candlesData: res,
          },
        });
        if (persistable) {
          strategyCache.putMemoryStatus(sym, strategyId, paramsKey, sim.status, tsNow);
        }
      } catch (err) {
        if (isAbortError(err) || controller.signal.aborted) return;
        setActiveFull({
          symbol: sym,
          entry: {
            loading: false,
            error: toErrorMessage(err),
            status: null,
            simulation: null,
            candlesData: null,
          },
        });
      }
    };

    void loadActive();

    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, strategyId, activeSymbol, paramsKey, refreshTick, candleCache, strategyCache]);

  const bySymbol = useMemo(() => {
    if (!enabled || !strategyId) return {};
    if (activeFull && activeFull.symbol === activeSymbol) {
      return { ...entriesBySymbol, [activeFull.symbol]: activeFull.entry };
    }
    return entriesBySymbol;
  }, [enabled, strategyId, entriesBySymbol, activeFull, activeSymbol]);

  return { bySymbol, progress };
}
