import { useEffect, useMemo, useRef } from "react";
import { fetchCandles } from "../api/client";
import type { CandlesResponse, Interval } from "../types/market";

export const MAX_CANDLE_CACHE_ENTRIES = 48;

interface CacheEntry {
  tick: number;
  response: CandlesResponse;
}

export interface CandleFetchOptions {
  storeInCache?: boolean;
}

export interface SharedCandleCache {
  get: (symbol: string, interval: Interval, tick: number) => CandlesResponse | null;
  fetch: (
    symbol: string,
    interval: Interval,
    tick: number,
    callerSignal?: AbortSignal,
    options?: CandleFetchOptions
  ) => Promise<CandlesResponse>;
  invalidate: () => void;
  size: () => number;
}

function makeKey(symbol: string, interval: Interval): string {
  return `${symbol.toUpperCase()}:${interval}`;
}

export function useCandleCache(maxEntries = MAX_CANDLE_CACHE_ENTRIES): SharedCandleCache {
  const entriesRef = useRef<Map<string, CacheEntry>>(new Map());
  const inflightRef = useRef<
    Map<
      string,
      {
        tick: number;
        promise: Promise<CandlesResponse>;
        controller: AbortController;
        storeInCache: boolean;
      }
    >
  >(new Map());

  useEffect(() => {
    const inflight = inflightRef.current;
    return () => {
      for (const req of inflight.values()) {
        req.controller.abort();
      }
      inflight.clear();
    };
  }, []);

  return useMemo<SharedCandleCache>(() => {
    const cap = Math.max(1, maxEntries);

    const setLru = (key: string, entry: CacheEntry) => {
      const map = entriesRef.current;
      if (map.has(key)) {
        map.delete(key);
      }
      map.set(key, entry);
      while (map.size > cap) {
        const oldestKey = map.keys().next().value;
        if (oldestKey === undefined) break;
        map.delete(oldestKey);
      }
    };

    const get = (symbol: string, interval: Interval, tick: number): CandlesResponse | null => {
      const key = makeKey(symbol, interval);
      const map = entriesRef.current;
      const entry = map.get(key);
      if (!entry || entry.tick !== tick) {
        return null;
      }
      // Refresh recency for LRU eviction
      map.delete(key);
      map.set(key, entry);
      return entry.response;
    };

    const fetchShared = (
      symbol: string,
      interval: Interval,
      tick: number,
      callerSignal?: AbortSignal,
      options?: CandleFetchOptions
    ): Promise<CandlesResponse> => {
      if (callerSignal?.aborted) {
        return Promise.reject(new DOMException("Aborted", "AbortError"));
      }

      const wantCache = options?.storeInCache ?? true;
      const key = makeKey(symbol, interval);
      const cached = get(symbol, interval, tick);
      if (cached) {
        return Promise.resolve(cached);
      }

      let inflight = inflightRef.current.get(key);
      if (!inflight || inflight.tick !== tick) {
        if (inflight) {
          inflight.controller.abort();
          inflightRef.current.delete(key);
        }
        const controller = new AbortController();
        const tracker = {
          tick,
          promise: undefined as unknown as Promise<CandlesResponse>,
          controller,
          storeInCache: wantCache,
        };
        const promise = fetchCandles(symbol, interval, controller.signal)
          .then((res) => {
            if (!controller.signal.aborted && tracker.storeInCache) {
              setLru(key, { tick, response: res });
            }
            return res;
          })
          .finally(() => {
            const current = inflightRef.current.get(key);
            if (current && current.promise === promise) {
              inflightRef.current.delete(key);
            }
          });
        tracker.promise = promise;
        inflight = tracker;
        inflightRef.current.set(key, inflight);
      } else if (wantCache) {
        // Promote shared in-flight request to cache if any caller needs persistence
        inflight.storeInCache = true;
      }

      if (!callerSignal) {
        return inflight.promise;
      }

      return new Promise<CandlesResponse>((resolve, reject) => {
        const onAbort = () => {
          reject(new DOMException("Aborted", "AbortError"));
        };
        if (callerSignal.aborted) {
          onAbort();
          return;
        }
        callerSignal.addEventListener("abort", onAbort, { once: true });
        inflight!.promise.then(
          (res) => {
            callerSignal.removeEventListener("abort", onAbort);
            resolve(res);
          },
          (err) => {
            callerSignal.removeEventListener("abort", onAbort);
            reject(err);
          }
        );
      });
    };

    const invalidate = () => {
      entriesRef.current.clear();
      for (const req of inflightRef.current.values()) {
        req.controller.abort();
      }
      inflightRef.current.clear();
    };

    const size = () => entriesRef.current.size;

    return {
      get,
      fetch: fetchShared,
      invalidate,
      size,
    };
  }, [maxEntries]);
}
