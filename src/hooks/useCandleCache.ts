import { useEffect, useMemo, useRef } from "react";
import { fetchCandles } from "../api/client";
import type { CandlesResponse, Interval } from "../types/market";

interface CacheEntry {
  tick: number;
  response: CandlesResponse;
}

export interface SharedCandleCache {
  get: (symbol: string, interval: Interval, tick: number) => CandlesResponse | null;
  fetch: (
    symbol: string,
    interval: Interval,
    tick: number,
    callerSignal?: AbortSignal
  ) => Promise<CandlesResponse>;
  invalidate: () => void;
}

function makeKey(symbol: string, interval: Interval): string {
  return `${symbol.toUpperCase()}:${interval}`;
}

export function useCandleCache(): SharedCandleCache {
  const entriesRef = useRef<Map<string, CacheEntry>>(new Map());
  const inflightRef = useRef<
    Map<string, { tick: number; promise: Promise<CandlesResponse>; controller: AbortController }>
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
    const get = (symbol: string, interval: Interval, tick: number): CandlesResponse | null => {
      const entry = entriesRef.current.get(makeKey(symbol, interval));
      if (!entry || entry.tick !== tick) {
        return null;
      }
      return entry.response;
    };

    const fetchShared = (
      symbol: string,
      interval: Interval,
      tick: number,
      callerSignal?: AbortSignal
    ): Promise<CandlesResponse> => {
      if (callerSignal?.aborted) {
        return Promise.reject(new DOMException("Aborted", "AbortError"));
      }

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
        const promise = fetchCandles(symbol, interval, controller.signal)
          .then((res) => {
            if (!controller.signal.aborted) {
              entriesRef.current.set(key, { tick, response: res });
            }
            return res;
          })
          .finally(() => {
            const current = inflightRef.current.get(key);
            if (current && current.promise === promise) {
              inflightRef.current.delete(key);
            }
          });
        inflight = { tick, promise, controller };
        inflightRef.current.set(key, inflight);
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

    return {
      get,
      fetch: fetchShared,
      invalidate,
    };
  }, []);
}
