import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError } from "../api/client";
import { getStrategyById } from "../strategies/registry";
import type { Norm200StrategyParams, StrategyId } from "../strategies/types";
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

export interface UseWatchlistStatsSimulationOptions {
  enabled: boolean;
  strategyId: StrategyId;
  params: Norm200StrategyParams;
  symbols: readonly string[];
  getMeta: (symbol: string) => WatchlistAssetMeta;
  refreshTick: number;
  candleCache: SharedCandleCache;
}

export interface UseWatchlistStatsSimulationResult {
  summariesBySymbol: Record<string, WatchlistAssetStatSummary>;
  orderedSummaries: WatchlistAssetStatSummary[];
  progress: WatchlistStatsProgress;
  retryFailed: () => void;
}

const FLUSH_BATCH_INTERVAL_MS = 60;
const MAX_CONCURRENCY = 6;
const LARGE_SCAN_CACHE_THRESHOLD = 40;

const EMPTY_PROGRESS: WatchlistStatsProgress = {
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

/**
 * Bounded-memory batch strategy runner for Watchlist Strategy Stats.
 * Shares the app's LRU candleCache (skipping cache writes when scanning >40 symbols),
 * enables includeDailySeries for date-aligned pooled drawdown calculations, and
 * immediately discards raw candles, chart events, and full trade legs.
 */
export function useWatchlistStatsSimulation({
  enabled,
  strategyId,
  params,
  symbols,
  getMeta,
  refreshTick,
  candleCache,
}: UseWatchlistStatsSimulationOptions): UseWatchlistStatsSimulationResult {
  const [summariesBySymbol, setSummariesBySymbol] = useState<
    Record<string, WatchlistAssetStatSummary>
  >({});
  const [progress, setProgress] = useState<WatchlistStatsProgress>(EMPTY_PROGRESS);
  const [retryTick, setRetryTick] = useState(0);
  const abortRef = useRef<AbortController | null>(null);
  const getMetaRef = useRef(getMeta);
  getMetaRef.current = getMeta;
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

  const symbolsKey = uniqueSymbols.join(",");
  const paramsKey = `${params.allocation}:${params.feePct}:${params.slPct}:${params.timeStopBars}:${params.reArmDepth}:${params.startDate ?? ""}`;
  const scanKey = `${enabled ? 1 : 0}|${strategyId}|${symbolsKey}|${paramsKey}|${refreshTick}`;

  const retryFailed = useCallback(() => {
    setRetryTick((n) => n + 1);
  }, []);

  useEffect(() => {
    const strategy = enabled ? getStrategyById(strategyId) : null;
    if (!strategy || uniqueSymbols.length === 0) {
      abortRef.current?.abort();
      latestStateRef.current = { scanKey, retryTick, summaries: {} };
      setSummariesBySymbol({});
      setProgress(EMPTY_PROGRESS);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const isRetryOnly =
      latestStateRef.current.scanKey === scanKey &&
      latestStateRef.current.retryTick !== retryTick;
    const prevSummaries = isRetryOnly ? latestStateRef.current.summaries : {};

    const total = uniqueSymbols.length;
    const storeInCache = total <= LARGE_SCAN_CACHE_THRESHOLD;
    const pending: Record<string, WatchlistAssetStatSummary> = {};
    const initial: Record<string, WatchlistAssetStatSummary> = {};
    const missing: string[] = [];
    let scannedCount = 0;
    let errorCount = 0;

    for (const sym of uniqueSymbols) {
      const meta = getMetaRef.current(sym);
      const prev = prevSummaries[sym];
      if (isRetryOnly && prev && !prev.loading && !prev.error) {
        initial[sym] = prev;
        scannedCount += 1;
        continue;
      }

      const hit = candleCache.get(sym, "1D", refreshTick);
      if (hit) {
        const sim = strategy.simulate(hit.candles, params, {
          symbol: sym,
          includeDailySeries: true,
        });
        initial[sym] = extractWatchlistAssetSummary(
          sim,
          mergeResponseMeta(meta, hit)
        );
        scannedCount += 1;
      } else {
        initial[sym] = makeLoadingSummary(meta);
        missing.push(sym);
      }
    }

    latestStateRef.current = { scanKey, retryTick, summaries: initial };
    setSummariesBySymbol(initial);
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
        errors: errorCount,
      });
    };

    const scheduleFlush = () => {
      if (flushTimer !== null) return;
      flushTimer = window.setTimeout(flush, FLUSH_BATCH_INTERVAL_MS);
    };

    const queue = [...missing];
    const workerCount = Math.min(MAX_CONCURRENCY, queue.length);
    const runWorker = async () => {
      while (queue.length > 0 && !controller.signal.aborted) {
        const sym = queue.shift();
        if (!sym) break;
        const meta = getMetaRef.current(sym);
        try {
          const res = await candleCache.fetch(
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
          pending[sym] = extractWatchlistAssetSummary(
            sim,
            mergeResponseMeta(meta, res)
          );
        } catch (err) {
          if (isAbortError(err) || controller.signal.aborted) return;
          errorCount += 1;
          pending[sym] = makeErrorSummary(meta, toErrorMessage(err));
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

    void Promise.allSettled(
      Array.from({ length: workerCount }, () => runWorker())
    ).then(() => {
      if (!controller.signal.aborted) {
        flush();
      }
    });

    return () => {
      if (flushTimer !== null) {
        window.clearTimeout(flushTimer);
      }
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, strategyId, symbolsKey, paramsKey, refreshTick, retryTick, scanKey, candleCache]);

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
    retryFailed,
  };
}
