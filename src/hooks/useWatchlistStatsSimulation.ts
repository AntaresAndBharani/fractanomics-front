import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, bundleAssetToCandlesResponse, fetchCandles } from "../api/client";
import { getStrategyById } from "../strategies/registry";
import type { Norm200StrategyParams, StrategyId } from "../strategies/types";
import type { CandlesResponse, StatsCacheOrigin, StatsScanStage } from "../types/market";
import {
  buildStrategyParamsKey,
  formatUtcDateIso,
  strategyCache as defaultStrategyCache,
  type StrategyCacheManager,
} from "../utils/strategyCache";
import {
  extractWatchlistAssetSummary,
  type WatchlistAssetMeta,
  type WatchlistAssetStatSummary,
} from "../utils/watchlistStatsEngine";
import type { SharedCandleCache } from "./useCandleCache";

export interface WatchlistStatsProgress {
  scanned: number;
  total: number;
  scanning: boolean;
  errors: number;
}

export interface WatchlistStatsCacheMeta {
  source: StatsCacheOrigin;
  asOfUtcDate: string | null;
  bundleFallback: boolean;
}

export interface UseWatchlistStatsSimulationOptions {
  enabled: boolean;
  strategyId: StrategyId;
  params: Norm200StrategyParams;
  symbols: readonly string[];
  getMeta: (symbol: string) => WatchlistAssetMeta;
  refreshTick: number;
  candleCache: SharedCandleCache;
  bundleScopes?: readonly string[];
  strategyCache?: StrategyCacheManager;
}

export interface UseWatchlistStatsSimulationResult {
  summariesBySymbol: Record<string, WatchlistAssetStatSummary>;
  orderedSummaries: WatchlistAssetStatSummary[];
  progress: WatchlistStatsProgress;
  scanStage: StatsScanStage;
  cacheMeta: WatchlistStatsCacheMeta;
  retryFailed: () => void;
  refreshScope: () => void;
}

const FLUSH_BATCH_INTERVAL_MS = 60;
const MAX_CONCURRENCY = 6;
const LARGE_SCAN_CACHE_THRESHOLD = 40;
const LOCAL_SIM_CHUNK_SIZE = 12;
const BUNDLE_MIN_MISSING_THRESHOLD = 5;

const EMPTY_PROGRESS: WatchlistStatsProgress = {
  scanned: 0,
  total: 0,
  scanning: false,
  errors: 0,
};

const EMPTY_CACHE_META: WatchlistStatsCacheMeta = {
  source: "none",
  asOfUtcDate: null,
  bundleFallback: false,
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

function makeLoadingSummary(meta: WatchlistAssetMeta): WatchlistAssetStatSummary {
  return {
    symbol: meta.symbol,
    name: meta.name,
    currency: (meta.currency || "USD").trim().toUpperCase() || "USD",
    decimals: meta.decimals,
    loading: true,
    error: null,
    insufficientHistory: false,
    closedCandleCount: 0,
    status: null,
    kpis: null,
    closedCohortReturnsPct: [],
    allCohortReturnsPct: [],
    dailySeries: [],
  };
}

function makeErrorSummary(
  meta: WatchlistAssetMeta,
  error: string
): WatchlistAssetStatSummary {
  return {
    symbol: meta.symbol,
    name: meta.name,
    currency: (meta.currency || "USD").trim().toUpperCase() || "USD",
    decimals: meta.decimals,
    loading: false,
    error,
    insufficientHistory: false,
    closedCandleCount: 0,
    status: null,
    kpis: null,
    closedCohortReturnsPct: [],
    allCohortReturnsPct: [],
    dailySeries: [],
  };
}

function mergeResponseMeta(
  meta: WatchlistAssetMeta,
  res: { name?: string; currency?: string; decimals?: number }
): WatchlistAssetMeta {
  const responseCcy = res.currency?.trim().toUpperCase();
  const responseName = res.name?.trim();
  return {
    symbol: meta.symbol,
    name:
      meta.name && meta.name !== meta.symbol
        ? meta.name
        : responseName || meta.name || meta.symbol,
    currency: responseCcy || meta.currency || "USD",
    decimals:
      typeof res.decimals === "number" && Number.isFinite(res.decimals)
        ? res.decimals
        : meta.decimals,
  };
}

function mergeCacheSource(
  current: StatsCacheOrigin,
  next: StatsCacheOrigin
): StatsCacheOrigin {
  if (next === "none") return current;
  if (current === "none") return next;
  if (current === next) return current;
  return "mixed";
}

/**
 * Bounded-memory batch strategy runner for Watchlist / Market Strategy Stats.
 * Uses a 4-stage pipeline:
 * 1) Tier 1 in-memory summary LRU (sync, zero flash)
 * 2) Tier 2 IndexedDB stat_summaries batch read
 * 3) Tier 2 IndexedDB candles_1d batch read + chunked local recomputation (0 HTTP calls on param change)
 * 4) Curated GCS market candle bundle fetch with automatic per-symbol `/candles` fallback
 */
export function useWatchlistStatsSimulation({
  enabled,
  strategyId,
  params,
  symbols,
  getMeta,
  refreshTick,
  candleCache,
  bundleScopes = [],
  strategyCache = defaultStrategyCache,
}: UseWatchlistStatsSimulationOptions): UseWatchlistStatsSimulationResult {
  const [summariesBySymbol, setSummariesBySymbol] = useState<
    Record<string, WatchlistAssetStatSummary>
  >({});
  const [progress, setProgress] = useState<WatchlistStatsProgress>(EMPTY_PROGRESS);
  const [scanStage, setScanStage] = useState<StatsScanStage>("idle");
  const [cacheMeta, setCacheMeta] = useState<WatchlistStatsCacheMeta>(EMPTY_CACHE_META);
  const [retryTick, setRetryTick] = useState(0);
  const [scopeRefreshTick, setScopeRefreshTick] = useState(0);
  const abortRef = useRef<AbortController | null>(null);
  const getMetaRef = useRef(getMeta);
  getMetaRef.current = getMeta;
  const prevRefreshTickRef = useRef(refreshTick);
  const prevScopeRefreshTickRef = useRef(scopeRefreshTick);
  const latestStateRef = useRef<{
    scanKey: string;
    retryTick: number;
    summaries: Record<string, WatchlistAssetStatSummary>;
  }>({ scanKey: "", retryTick: 0, summaries: {} });

  const uniqueSymbols = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of symbols) {
      const sym = raw.trim().toUpperCase();
      if (sym && !seen.has(sym)) {
        seen.add(sym);
        out.push(sym);
      }
    }
    return out;
  }, [symbols]);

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

  const symbolsKey = uniqueSymbols.join(",");
  const bundleScopesKey = uniqueBundleScopes.join(",");
  const paramsKey = buildStrategyParamsKey(params, strategyId);
  const scanKey = `${enabled ? 1 : 0}|${strategyId}|${symbolsKey}|${paramsKey}|${refreshTick}|${scopeRefreshTick}`;

  const retryFailed = useCallback(() => {
    setRetryTick((n) => n + 1);
  }, []);

  const refreshScope = useCallback(() => {
    setScopeRefreshTick((n) => n + 1);
  }, []);

  useEffect(() => {
    const strategy = enabled ? getStrategyById(strategyId) : null;
    if (!strategy || uniqueSymbols.length === 0) {
      abortRef.current?.abort();
      latestStateRef.current = { scanKey, retryTick, summaries: {} };
      setSummariesBySymbol({});
      setProgress(EMPTY_PROGRESS);
      setScanStage("idle");
      setCacheMeta(EMPTY_CACHE_META);
      prevRefreshTickRef.current = refreshTick;
      prevScopeRefreshTickRef.current = scopeRefreshTick;
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const globalRefreshed = refreshTick > prevRefreshTickRef.current;
    const localRefreshed = scopeRefreshTick > prevScopeRefreshTickRef.current;
    const forceRefresh = globalRefreshed || localRefreshed;
    prevRefreshTickRef.current = refreshTick;
    prevScopeRefreshTickRef.current = scopeRefreshTick;

    const isRetryOnly =
      !forceRefresh &&
      latestStateRef.current.scanKey === scanKey &&
      latestStateRef.current.retryTick !== retryTick;
    const prevSummaries = isRetryOnly ? latestStateRef.current.summaries : {};

    const total = uniqueSymbols.length;
    const storeInCache = total <= LARGE_SCAN_CACHE_THRESHOLD;
    const initial: Record<string, WatchlistAssetStatSummary> = {};
    const unresolved: string[] = [];
    let scannedCount = 0;
    const errorCountRef = { current: 0 };
    let cacheSource: StatsCacheOrigin = "none";
    let oldestCachedAtMs: number | null = null;
    let bundleFallback = false;

    const recordCachedAt = (ms: number | null) => {
      if (ms === null || !Number.isFinite(ms)) return;
      if (oldestCachedAtMs === null || ms < oldestCachedAtMs) {
        oldestCachedAtMs = ms;
      }
    };

    // If explicitly refreshed, skip memory/IDB hits for the active scope only.
    const invalidationPromise = forceRefresh
      ? strategyCache.invalidateSymbols(uniqueSymbols)
      : Promise.resolve();

    for (const sym of uniqueSymbols) {
      const meta = getMetaRef.current(sym);
      const prev = prevSummaries[sym];
      if (isRetryOnly && prev && !prev.loading && !prev.error) {
        initial[sym] = prev;
        scannedCount += 1;
        continue;
      }

      if (!forceRefresh) {
        const memHit = strategyCache.getMemorySummary(sym, strategyId, paramsKey);
        if (memHit) {
          initial[sym] = memHit.summary;
          scannedCount += 1;
          cacheSource = mergeCacheSource(cacheSource, "memory");
          recordCachedAt(memHit.cachedAt);
          continue;
        }
      }

      const candleHit = !forceRefresh ? candleCache.get(sym, "1D", refreshTick) : null;
      if (candleHit) {
        const sim = strategy.simulate(candleHit.candles, params, {
          symbol: sym,
          includeDailySeries: true,
        });
        const summary = extractWatchlistAssetSummary(
          sim,
          mergeResponseMeta(meta, candleHit)
        );
        initial[sym] = summary;
        scannedCount += 1;
        cacheSource = mergeCacheSource(cacheSource, "memory");
        recordCachedAt(Date.now());
        // `candleCache` entries expire by refreshTick only (no wall-clock TTL), so never
        // stamp them as fresh into the persistent strategy cache.
      } else {
        initial[sym] = makeLoadingSummary(meta);
        unresolved.push(sym);
      }
    }

    latestStateRef.current = { scanKey, retryTick, summaries: initial };
    setSummariesBySymbol(initial);
    setProgress({
      scanned: scannedCount,
      total,
      scanning: unresolved.length > 0,
      errors: errorCountRef.current,
    });
    setCacheMeta({
      source: cacheSource,
      asOfUtcDate: oldestCachedAtMs !== null ? formatUtcDateIso(oldestCachedAtMs) : null,
      bundleFallback,
    });

    if (unresolved.length === 0) {
      setScanStage("idle");
      return () => controller.abort();
    }

    setScanStage(forceRefresh ? "downloading_bundle" : "checking_cache");

    const pending: Record<string, WatchlistAssetStatSummary> = {};
    let flushTimer: number | null = null;

    const flush = (nextStage?: StatsScanStage) => {
      if (flushTimer !== null) {
        window.clearTimeout(flushTimer);
        flushTimer = null;
      }
      if (controller.signal.aborted) return;
      const keys = Object.keys(pending);
      if (keys.length > 0) {
        const batch = { ...pending };
        for (const k of keys) delete pending[k];
        const merged = { ...latestStateRef.current.summaries, ...batch };
        latestStateRef.current = {
          scanKey,
          retryTick,
          summaries: merged,
        };
        setSummariesBySymbol(merged);
      }
      setProgress({
        scanned: scannedCount,
        total,
        scanning: scannedCount < total,
        errors: errorCountRef.current,
      });
      setCacheMeta({
        source: cacheSource,
        asOfUtcDate: oldestCachedAtMs !== null ? formatUtcDateIso(oldestCachedAtMs) : null,
        bundleFallback,
      });
      if (nextStage !== undefined) {
        setScanStage(nextStage);
      } else if (scannedCount >= total) {
        setScanStage("idle");
      }
    };

    const scheduleFlush = () => {
      if (flushTimer !== null) return;
      flushTimer = window.setTimeout(() => flush(), FLUSH_BATCH_INTERVAL_MS);
    };

    const simulateAndQueue = async (
      entries: readonly { sym: string; res: CandlesResponse }[],
      cachedAtMs: number
    ) => {
      const summariesToPersist: {
        symbol: string;
        strategyId: StrategyId;
        paramsKey: string;
        summary: WatchlistAssetStatSummary;
        cachedAtMs: number;
      }[] = [];

      for (let i = 0; i < entries.length; i += LOCAL_SIM_CHUNK_SIZE) {
        if (controller.signal.aborted) return;
        const chunk = entries.slice(i, i + LOCAL_SIM_CHUNK_SIZE);
        for (const { sym, res } of chunk) {
          const meta = getMetaRef.current(sym);
          const sim = strategy.simulate(res.candles, params, {
            symbol: sym,
            includeDailySeries: true,
          });
          const summary = extractWatchlistAssetSummary(
            sim,
            mergeResponseMeta(meta, res)
          );
          pending[sym] = summary;
          summariesToPersist.push({
            symbol: sym,
            strategyId,
            paramsKey,
            summary,
            cachedAtMs,
          });
          scannedCount += 1;
        }
        flush();
        if (i + LOCAL_SIM_CHUNK_SIZE < entries.length) {
          await yieldToMainThread();
        }
      }

      if (summariesToPersist.length > 0 && !controller.signal.aborted) {
        void strategyCache.putSummariesBatch(summariesToPersist);
      }
    };

    const runPipeline = async () => {
      await invalidationPromise;
      if (controller.signal.aborted) return;

      let missing = [...unresolved];

      // Stage 2: Tier 2 IndexedDB summary hits
      if (!forceRefresh && !isRetryOnly && missing.length > 0) {
        const persistedSummaries = await strategyCache.getPersistedSummariesBatch(
          missing,
          strategyId,
          paramsKey
        );
        if (controller.signal.aborted) return;
        if (persistedSummaries.size > 0) {
          const remaining: string[] = [];
          for (const sym of missing) {
            const hit = persistedSummaries.get(sym);
            if (hit) {
              pending[sym] = hit.summary;
              scannedCount += 1;
              cacheSource = mergeCacheSource(cacheSource, "indexeddb");
              recordCachedAt(hit.cachedAt);
            } else {
              remaining.push(sym);
            }
          }
          missing = remaining;
          flush(missing.length === 0 ? "idle" : "checking_cache");
        }
      }

      if (missing.length === 0 || controller.signal.aborted) {
        flush("idle");
        return;
      }

      // Stage 3: Tier 2 IndexedDB 1D candles + chunked local recomputation (0 HTTP calls)
      if (!forceRefresh && !isRetryOnly && missing.length > 0) {
        const cachedCandles = await strategyCache.getCandlesBatchWithMeta(missing);
        if (controller.signal.aborted) return;
        if (cachedCandles.size > 0) {
          setScanStage("recomputing");
          const byTimestamp = new Map<number, { sym: string; res: CandlesResponse }[]>();
          const remaining: string[] = [];
          for (const sym of missing) {
            const hit = cachedCandles.get(sym);
            if (hit) {
              const bucket = byTimestamp.get(hit.cachedAtMs) ?? [];
              bucket.push({ sym, res: hit.response });
              byTimestamp.set(hit.cachedAtMs, bucket);
              recordCachedAt(hit.cachedAtMs);
            } else {
              remaining.push(sym);
            }
          }
          cacheSource = mergeCacheSource(cacheSource, "indexeddb");
          for (const [tsMs, entries] of byTimestamp.entries()) {
            await simulateAndQueue(entries, tsMs);
            if (controller.signal.aborted) return;
          }
          missing = remaining;
        }
      }

      if (missing.length === 0 || controller.signal.aborted) {
        flush("idle");
        return;
      }

      // Stage 4a: Curated GCS market candle bundles (streams multi-part chunks for large scopes)
      if (
        !isRetryOnly &&
        uniqueBundleScopes.length > 0 &&
        missing.length >= BUNDLE_MIN_MISSING_THRESHOLD
      ) {
        setScanStage("downloading_bundle");
        const missingSet = new Set(missing);
        for (const scope of uniqueBundleScopes) {
          if (controller.signal.aborted || missingSet.size === 0) break;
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
                  const sym = rawSym.trim().toUpperCase();
                  const res = bundleAssetToCandlesResponse(sym, assetWire);
                  allBundleResponses.push(res);
                  if (missingSet.has(sym)) {
                    matched.push({ sym, res });
                    missingSet.delete(sym);
                  }
                }

                if (allBundleResponses.length > 0) {
                  void strategyCache.putCandlesBatch(allBundleResponses, effectiveTs);
                }
                if (matched.length > 0) {
                  cacheSource = mergeCacheSource(cacheSource, "network");
                  recordCachedAt(effectiveTs);
                  setScanStage("recomputing");
                  await simulateAndQueue(matched, effectiveTs);
                }
              },
              { refresh: forceRefresh, signal: controller.signal }
            );
          } catch (err) {
            if (isAbortError(err) || controller.signal.aborted) return;
            bundleFallback = true;
          }
        }
        missing = Array.from(missingSet);
      }

      if (missing.length === 0 || controller.signal.aborted) {
        flush("idle");
        return;
      }

      // Stage 4b: Per-symbol fallback via shared candleCache (concurrency <= 6)
      // When surgical refreshScope() runs without incrementing global refreshTick,
      // bypass candleCache directly so we never read stale entries or abort shared chart requests.
      setScanStage("scanning");
      const queue = [...missing];
      const workerCount = Math.min(MAX_CONCURRENCY, queue.length);
      const runWorker = async () => {
        while (queue.length > 0 && !controller.signal.aborted) {
          const sym = queue.shift();
          if (!sym) break;
          const meta = getMetaRef.current(sym);
          try {
            const ramHit = !localRefreshed && candleCache.get(sym, "1D", refreshTick) !== null;
            const res = localRefreshed
              ? await fetchCandles(sym, "1D", controller.signal)
              : await candleCache.fetch(
                  sym,
                  "1D",
                  refreshTick,
                  controller.signal,
                  { storeInCache }
                );
            if (controller.signal.aborted) return;
            const sim = strategy.simulate(res.candles, params, {
              symbol: sym,
              includeDailySeries: true,
            });
            const summary = extractWatchlistAssetSummary(
              sim,
              mergeResponseMeta(meta, res)
            );
            pending[sym] = summary;
            cacheSource = mergeCacheSource(cacheSource, "network");
            const tsNow = Date.now();
            recordCachedAt(tsNow);
            if (!ramHit) {
              strategyCache.putSummaryMemoryAndPersist(sym, strategyId, paramsKey, summary, tsNow);
              void strategyCache.putCandle(res, tsNow);
            }
          } catch (err) {
            if (isAbortError(err) || controller.signal.aborted) return;
            errorCountRef.current += 1;
            pending[sym] = makeErrorSummary(meta, toErrorMessage(err));
          } finally {
            if (!controller.signal.aborted) {
              scannedCount += 1;
              if (scannedCount >= total) {
                flush("idle");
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
        flush("idle");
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
    retryTick,
    scopeRefreshTick,
    scanKey,
    candleCache,
    strategyCache,
  ]);

  const orderedSummaries = useMemo(() => {
    if (!enabled) return [];
    const out: WatchlistAssetStatSummary[] = [];
    for (const sym of uniqueSymbols) {
      const entry = summariesBySymbol[sym];
      if (entry) out.push(entry);
    }
    return out;
  }, [enabled, uniqueSymbols, summariesBySymbol]);

  return {
    summariesBySymbol: enabled ? summariesBySymbol : {},
    orderedSummaries,
    progress: enabled ? progress : EMPTY_PROGRESS,
    scanStage: enabled ? scanStage : "idle",
    cacheMeta: enabled ? cacheMeta : EMPTY_CACHE_META,
    retryFailed,
    refreshScope,
  };
}
