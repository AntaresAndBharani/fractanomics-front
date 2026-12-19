import { useEffect, useMemo, useRef, useState } from "react";
import { ApiError } from "../api/client";
import { getStrategyById } from "../strategies/registry";
import type {
  AssetStrategyStatus,
  Norm200StrategyParams,
  StrategyId,
  StrategySimulationResult,
} from "../strategies/types";
import type { CandlesResponse } from "../types/market";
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
}

export interface UseWatchlistStrategyResult {
  bySymbol: Record<string, WatchlistStrategyEntry>;
  progress: WatchlistStrategyProgress;
}

const FLUSH_BATCH_INTERVAL_MS = 60;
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

export function useWatchlistStrategy({
  enabled,
  strategyId,
  params,
  symbols,
  activeSymbol,
  refreshTick,
  candleCache,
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

  const symbolsKey = symbols.join(",");
  const paramsKey = `${params.allocation}:${params.feePct}:${params.slPct}:${params.timeStopBars}:${params.reArmDepth}:${params.startDate ?? ""}`;

  // Background scan effect: intentionally excludes activeSymbol from deps so selecting
  // a different row in a large index never aborts, wipes, or refetches the full scan.
  useEffect(() => {
    const strategy = enabled && strategyId ? getStrategyById(strategyId) : null;
    if (!strategy || symbols.length === 0) {
      abortRef.current?.abort();
      setEntriesBySymbol({});
      setProgress(EMPTY_PROGRESS);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const total = symbols.length;
    const isLargeScan = total > 40;
    const pendingEntries: Record<string, WatchlistStrategyEntry> = {};
    const nextSnapshot: Record<string, WatchlistStrategyEntry> = {};
    const missing: string[] = [];
    let scannedCount = 0;
    let errorCount = 0;

    for (const sym of symbols) {
      const keepFull = sym === activeSymbolRef.current;
      const hit = candleCache.get(sym, "1D", refreshTick);
      if (hit) {
        const sim = strategy.simulate(hit.candles, params, { symbol: sym });
        nextSnapshot[sym] = {
          loading: false,
          error: null,
          status: sim.status,
          simulation: keepFull ? sim : null,
          candlesData: keepFull ? hit : null,
        };
        scannedCount += 1;
      } else {
        nextSnapshot[sym] = {
          loading: true,
          error: null,
          status: null,
          simulation: null,
          candlesData: null,
        };
        missing.push(sym);
      }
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

    const queue = [...missing];
    const workerCount = Math.min(6, queue.length);
    const runWorker = async () => {
      while (queue.length > 0 && !controller.signal.aborted) {
        const sym = queue.shift();
        if (!sym) break;
        const keepFull = sym === activeSymbolRef.current;
        try {
          const res = await candleCache.fetch(
            sym,
            "1D",
            refreshTick,
            controller.signal,
            { storeInCache: keepFull || !isLargeScan }
          );
          if (controller.signal.aborted) return;
          // Single-pass simulation; evict raw candles for non-active rows to keep browser RAM light.
          const sim = strategy.simulate(res.candles, params, { symbol: sym });
          pendingEntries[sym] = {
            loading: false,
            error: null,
            status: sim.status,
            simulation: keepFull ? sim : null,
            candlesData: keepFull ? res : null,
          };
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
  }, [enabled, strategyId, symbolsKey, paramsKey, refreshTick, candleCache]);

  // Dedicated lightweight effect for activeSymbol so its full simulation & 1D candles
  // are always available for chart overlays/panel without disturbing a running index scan.
  useEffect(() => {
    const strategy = enabled && strategyId ? getStrategyById(strategyId) : null;
    if (!strategy || !activeSymbol) {
      setActiveFull(null);
      return;
    }

    const controller = new AbortController();
    const sym = activeSymbol;
    const hit = candleCache.get(sym, "1D", refreshTick);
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

    void candleCache
      .fetch(sym, "1D", refreshTick, controller.signal, { storeInCache: true })
      .then((res) => {
        if (controller.signal.aborted) return;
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
      })
      .catch((err) => {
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
      });

    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, strategyId, activeSymbol, paramsKey, refreshTick, candleCache]);

  const bySymbol = useMemo(() => {
    if (!enabled || !strategyId) return {};
    if (activeFull && activeFull.symbol === activeSymbol) {
      return { ...entriesBySymbol, [activeFull.symbol]: activeFull.entry };
    }
    return entriesBySymbol;
  }, [enabled, strategyId, entriesBySymbol, activeFull, activeSymbol]);

  return { bySymbol, progress };
}
