import { STRATEGIES } from "../strategies/registry";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ApiError,
  fetchRecentEntries,
  streamRecentEntries,
} from "../api/client";
import type { RecentEntriesPayload } from "../types/entries";
import {
  readRecentEntriesCache,
  writeRecentEntriesCache,
} from "../utils/recentEntriesCache";

export type RecentEntriesCacheSource =
  | "memory"
  | "indexeddb"
  | "network"
  | "live_fallback"
  | null;

interface CachedRecentEntries {
  payload: RecentEntriesPayload;
  dataDay: string;
}

const MAX_EXTRA_SYMBOLS = 200;
const RECENT_ENTRIES_CLIENT_CACHE_PREFIX = `v2:${STRATEGIES.map((s) => s.id).sort().join(",")}`;

const memoryCache = new Map<string, CachedRecentEntries>();

export function clearRecentEntriesMemoryCache(): void {
  memoryCache.clear();
}

/** Server data rolls over at 02:00 UTC; mirror that so the session cache never goes stale. */
function getDataDayKey(now = new Date()): string {
  const shifted = new Date(now.getTime() - 2 * 3600 * 1000);
  return shifted.toISOString().slice(0, 10);
}

function isSnapshotMissingError(err: unknown): boolean {
  return err instanceof ApiError && err.status === 404;
}

function toErrorMessage(err: unknown): string {
  return err instanceof ApiError || err instanceof Error
    ? err.message
    : "Failed to load recent entries.";
}

export interface UseRecentEntriesOptions {
  enabled: boolean;
  extraSymbols: readonly string[];
}

export interface UseRecentEntriesResult {
  data: RecentEntriesPayload | null;
  loading: boolean;
  refreshing: boolean;
  cacheSource: RecentEntriesCacheSource;
  progress: { loaded: number; total: number } | null;
  error: string | null;
  refresh: () => void;
  retry: () => void;
}

export function useRecentEntries({
  enabled,
  extraSymbols,
}: UseRecentEntriesOptions): UseRecentEntriesResult {
  const [data, setData] = useState<RecentEntriesPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [cacheSource, setCacheSource] = useState<RecentEntriesCacheSource>(null);
  const [progress, setProgress] = useState<{ loaded: number; total: number } | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const forceRefreshRef = useRef(false);
  const dataRef = useRef<RecentEntriesPayload | null>(null);

  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  const extraKey = useMemo(
    () =>
      [...new Set(extraSymbols.map((s) => s.trim().toUpperCase()).filter(Boolean))]
        .sort()
        .slice(0, MAX_EXTRA_SYMBOLS)
        .join(","),
    [extraSymbols]
  );
  const cacheKey = `${RECENT_ENTRIES_CLIENT_CACHE_PREFIX}:${extraKey}`;

  useEffect(() => {
    if (!enabled) return;
    const dataDay = getDataDayKey();
    const forced = forceRefreshRef.current;
    forceRefreshRef.current = false;
    const cached = memoryCache.get(cacheKey);
    if (!forced && cached && cached.dataDay === dataDay) {
      setData(cached.payload);
      setCacheSource("memory");
      setError(null);
      setLoading(false);
      setRefreshing(false);
      setProgress(null);
      return;
    }

    const controller = new AbortController();
    const extraList = extraKey ? extraKey.split(",") : [];

    const runFallbackStream = async () => {
      let received = false;
      setLoading((prev) => prev || dataRef.current === null);
      setRefreshing(dataRef.current !== null);
      setProgress(null);
      try {
        await streamRecentEntries(
          {
            extra_symbols: extraList,
            refresh: false,
          },
          (frame) => {
            if (controller.signal.aborted) return;
            if (frame.type === "progress") {
              setProgress({ loaded: frame.loaded, total: frame.total });
            } else if (frame.type === "result") {
              received = true;
              const record = { payload: frame.payload, dataDay };
              memoryCache.set(cacheKey, record);
              void writeRecentEntriesCache({
                key: cacheKey,
                dataDay,
                cachedAt: Date.now(),
                payload: frame.payload,
              });
              setData(frame.payload);
              setCacheSource("live_fallback");
            } else if (frame.type === "error") {
              setError(frame.message || "Recent entries calculation failed.");
            }
          },
          controller.signal
        );
        if (controller.signal.aborted) return;
        if (!received) {
          setError((prev) => prev ?? "Recent entries stream ended without results.");
        }
        setLoading(false);
        setRefreshing(false);
        setProgress(null);
      } catch (err: unknown) {
        if (controller.signal.aborted) return;
        setError(toErrorMessage(err));
        setLoading(false);
        setRefreshing(false);
        setProgress(null);
      }
    };

    const run = async () => {
      setError(null);
      setProgress(null);
      if (dataRef.current !== null) {
        setRefreshing(true);
        setLoading(false);
      } else {
        setLoading(true);
        setRefreshing(false);
      }

      if (!forced) {
        const idbHit = await readRecentEntriesCache(cacheKey);
        if (controller.signal.aborted) return;
        if (idbHit) {
          if (idbHit.dataDay === dataDay) {
            memoryCache.set(cacheKey, { payload: idbHit.payload, dataDay });
            setData(idbHit.payload);
            setCacheSource("indexeddb");
            setLoading(false);
            setRefreshing(false);
            return;
          }
          // Prior-day snapshot: render immediately while revalidating from the server.
          setData(idbHit.payload);
          setCacheSource("indexeddb");
          setRefreshing(true);
          setLoading(false);
        }
      }

      try {
        const payload = await fetchRecentEntries(
          {
            extra_symbols: extraList,
            refresh: forced,
          },
          controller.signal
        );
        if (controller.signal.aborted) return;
        memoryCache.set(cacheKey, { payload, dataDay });
        void writeRecentEntriesCache({
          key: cacheKey,
          dataDay,
          cachedAt: Date.now(),
          payload,
        });
        setData(payload);
        setCacheSource("network");
        setError(null);
        setLoading(false);
        setRefreshing(false);
        setProgress(null);
      } catch (err: unknown) {
        if (controller.signal.aborted) return;
        if (isSnapshotMissingError(err)) {
          await runFallbackStream();
          return;
        }
        setError(toErrorMessage(err));
        setLoading(false);
        setRefreshing(false);
        setProgress(null);
      }
    };

    void run();

    return () => controller.abort();
  }, [enabled, extraKey, cacheKey, tick]);

  const refresh = useCallback(() => {
    forceRefreshRef.current = true;
    memoryCache.delete(cacheKey);
    setTick((t) => t + 1);
  }, [cacheKey]);

  const retry = useCallback(() => {
    memoryCache.delete(cacheKey);
    setTick((t) => t + 1);
  }, [cacheKey]);

  return { data, loading, refreshing, cacheSource, progress, error, refresh, retry };
}
