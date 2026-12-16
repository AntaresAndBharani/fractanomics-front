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

export interface UseWatchlistStrategyOptions {
  enabled: boolean;
  strategyId: StrategyId | null;
  params: Norm200StrategyParams;
  symbols: readonly string[];
  refreshTick: number;
  candleCache: SharedCandleCache;
}

export interface UseWatchlistStrategyResult {
  bySymbol: Record<string, WatchlistStrategyEntry>;
}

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
  refreshTick,
  candleCache,
}: UseWatchlistStrategyOptions): UseWatchlistStrategyResult {
  const [dailyBySymbol, setDailyBySymbol] = useState<
    Record<string, { tick: number; data: CandlesResponse }>
  >({});
  const [errorsBySymbol, setErrorsBySymbol] = useState<Record<string, string>>({});
  const [loadingBySymbol, setLoadingBySymbol] = useState<Record<string, boolean>>({});
  const abortRef = useRef<AbortController | null>(null);

  const symbolsKey = symbols.join(",");

  useEffect(() => {
    if (!enabled || !strategyId || symbols.length === 0) {
      abortRef.current?.abort();
      setLoadingBySymbol({});
      setErrorsBySymbol({});
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const initialLoading: Record<string, boolean> = {};
    for (const sym of symbols) {
      const hit = candleCache.get(sym, "1D", refreshTick);
      if (hit) {
        setDailyBySymbol((prev) => {
          if (prev[sym]?.tick === refreshTick && prev[sym].data === hit) return prev;
          return { ...prev, [sym]: { tick: refreshTick, data: hit } };
        });
      } else {
        initialLoading[sym] = true;
      }
    }

    setLoadingBySymbol(initialLoading);
    setErrorsBySymbol({});

    const missing = symbols.filter((sym) => initialLoading[sym]);
    if (missing.length === 0) {
      return () => controller.abort();
    }

    const queue = [...missing];
    const workerCount = Math.min(6, queue.length);
    const runWorker = async () => {
      while (queue.length > 0 && !controller.signal.aborted) {
        const sym = queue.shift();
        if (!sym) break;
        try {
          const res = await candleCache.fetch(sym, "1D", refreshTick, controller.signal);
          if (controller.signal.aborted) return;
          setDailyBySymbol((prev) => ({
            ...prev,
            [sym]: { tick: refreshTick, data: res },
          }));
          setErrorsBySymbol((prev) => {
            if (!(sym in prev)) return prev;
            const next = { ...prev };
            delete next[sym];
            return next;
          });
        } catch (err) {
          if (isAbortError(err) || controller.signal.aborted) return;
          setErrorsBySymbol((prev) => ({
            ...prev,
            [sym]: toErrorMessage(err),
          }));
        } finally {
          if (!controller.signal.aborted) {
            setLoadingBySymbol((prev) => {
              if (!prev[sym]) return prev;
              const next = { ...prev };
              delete next[sym];
              return next;
            });
          }
        }
      }
    };

    void Promise.allSettled(Array.from({ length: workerCount }, () => runWorker()));

    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, strategyId, symbolsKey, refreshTick, candleCache]);

  const bySymbol = useMemo(() => {
    const out: Record<string, WatchlistStrategyEntry> = {};
    const strategy = enabled && strategyId ? getStrategyById(strategyId) : null;
    if (!strategy) {
      return out;
    }

    for (const sym of symbols) {
      const candlesEntry = dailyBySymbol[sym];
      const candlesData =
        candlesEntry && candlesEntry.tick === refreshTick ? candlesEntry.data : null;
      const loading = Boolean(loadingBySymbol[sym]) && !candlesData;
      const error = errorsBySymbol[sym] ?? null;
      const simulation = candlesData
        ? strategy.simulate(candlesData.candles, params, { symbol: sym })
        : null;

      out[sym] = {
        loading,
        error,
        status: simulation?.status ?? null,
        simulation,
        candlesData,
      };
    }

    return out;
  }, [enabled, strategyId, symbols, dailyBySymbol, loadingBySymbol, errorsBySymbol, params, refreshTick]);

  return { bySymbol };
}
