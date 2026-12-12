import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, fetchCandles } from "../api/client";
import type { Candle, CandlesResponse, Interval } from "../types/market";

export interface UseComparatorDataParams {
  enabled: boolean;
  symbols: readonly string[];
  interval: Interval;
  refreshTick: number;
}

export interface UseComparatorDataResult {
  candlesBySymbol: Record<string, readonly Candle[] | undefined>;
  loading: boolean;
  isFetchingAny: boolean;
  errorsBySymbol: Record<string, string>;
  isStale: boolean;
  staleWarning: string | null;
  latestUpdatedAt: string | null;
  retryFailed: () => void;
}

function toErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    return err.code ? `${err.status} ${err.code} — ${err.message}` : err.message;
  }
  if (err instanceof Error) {
    return err.message;
  }
  return "Unexpected network error";
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === "AbortError";
}

function cacheKey(symbol: string, interval: Interval): string {
  return `${symbol}:${interval}`;
}

export function useComparatorData({
  enabled,
  symbols,
  interval,
  refreshTick,
}: UseComparatorDataParams): UseComparatorDataResult {
  const cacheRef = useRef<Map<string, CandlesResponse>>(new Map());
  const errorsRef = useRef<Map<string, string>>(new Map());
  const inFlightRef = useRef<Map<string, AbortController>>(new Map());
  const abortRef = useRef<AbortController | null>(null);
  const lastRefreshTickRef = useRef(refreshTick);

  const [retryTick, setRetryTick] = useState(0);
  const [snapshotTick, setSnapshotTick] = useState(0);

  const symbolsKey = symbols.join(",");
  const stableSymbols = useMemo(
    () => (symbolsKey ? symbolsKey.split(",") : []),
    [symbolsKey]
  );

  // Invalidate active interval cache & errors on manual Header refresh
  useEffect(() => {
    if (refreshTick === lastRefreshTickRef.current) {
      return;
    }
    lastRefreshTickRef.current = refreshTick;
    for (const sym of stableSymbols) {
      const key = cacheKey(sym, interval);
      cacheRef.current.delete(key);
      errorsRef.current.delete(key);
    }
    setSnapshotTick((t) => t + 1);
  }, [refreshTick, interval, stableSymbols]);

  useEffect(() => {
    const inFlight = inFlightRef.current;
    if (!enabled || stableSymbols.length === 0) {
      abortRef.current?.abort();
      inFlight.clear();
      return;
    }

    const toFetch = stableSymbols.filter((sym) => {
      const key = cacheKey(sym, interval);
      return !cacheRef.current.has(key) && !errorsRef.current.has(key);
    });

    if (toFetch.length === 0) {
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    for (const sym of toFetch) {
      inFlight.set(cacheKey(sym, interval), controller);
    }
    setSnapshotTick((t) => t + 1);

    void Promise.allSettled(
      toFetch.map((sym) => fetchCandles(sym, interval, controller.signal))
    ).then((results) => {
      if (controller.signal.aborted || abortRef.current !== controller) {
        return;
      }

      results.forEach((result, idx) => {
        const sym = toFetch[idx];
        const key = cacheKey(sym, interval);
        if (inFlight.get(key) === controller) {
          inFlight.delete(key);
        }
        if (result.status === "fulfilled") {
          cacheRef.current.set(key, result.value);
          errorsRef.current.delete(key);
        } else if (!isAbortError(result.reason)) {
          errorsRef.current.set(key, toErrorMessage(result.reason));
        }
      });

      setSnapshotTick((t) => t + 1);
    });

    return () => {
      controller.abort();
      for (const sym of toFetch) {
        const key = cacheKey(sym, interval);
        if (inFlight.get(key) === controller) {
          inFlight.delete(key);
        }
      }
    };
  }, [enabled, stableSymbols, interval, refreshTick, retryTick]);

  const retryFailed = useCallback(() => {
    for (const sym of stableSymbols) {
      const key = cacheKey(sym, interval);
      if (errorsRef.current.has(key)) {
        errorsRef.current.delete(key);
      }
    }
    setRetryTick((t) => t + 1);
  }, [stableSymbols, interval]);

  return useMemo(() => {
    void snapshotTick;
    const candlesBySymbol: Record<string, readonly Candle[] | undefined> = {};
    const errorsBySymbol: Record<string, string> = {};
    let loadedCount = 0;
    let fetchingCount = 0;
    let isStale = false;
    let staleWarning: string | null = null;
    let latestUpdatedAt: string | null = null;

    for (const sym of stableSymbols) {
      const key = cacheKey(sym, interval);
      const cached = cacheRef.current.get(key);
      if (cached) {
        candlesBySymbol[sym] = cached.candles;
        loadedCount++;
        if (cached.stale) {
          isStale = true;
          if (!staleWarning && cached.warning) {
            staleWarning = cached.warning;
          }
        }
        if (cached.updated_at && (!latestUpdatedAt || cached.updated_at > latestUpdatedAt)) {
          latestUpdatedAt = cached.updated_at;
        }
      }
      const err = errorsRef.current.get(key);
      if (err) {
        errorsBySymbol[sym] = err;
      }
      if (inFlightRef.current.has(key)) {
        fetchingCount++;
      }
    }

    const isFetchingAny = enabled && fetchingCount > 0;
    const loading = enabled && isFetchingAny && loadedCount === 0;

    return {
      candlesBySymbol,
      loading,
      isFetchingAny,
      errorsBySymbol,
      isStale,
      staleWarning,
      latestUpdatedAt,
      retryFailed,
    };
  }, [enabled, stableSymbols, interval, snapshotTick, retryFailed]);
}
