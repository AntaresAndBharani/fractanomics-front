import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, streamRecentEntries } from "../api/client";
import type { RecentEntriesPayload } from "../types/entries";

interface CachedRecentEntries {
  payload: RecentEntriesPayload;
  dataDay: string;
}

const MAX_EXTRA_SYMBOLS = 200;

const memoryCache = new Map<string, CachedRecentEntries>();

export function clearRecentEntriesMemoryCache(): void {
  memoryCache.clear();
}

/** Server data rolls over at 02:00 UTC; mirror that so the session cache never goes stale. */
function getDataDayKey(now = new Date()): string {
  const shifted = new Date(now.getTime() - 2 * 3600 * 1000);
  return shifted.toISOString().slice(0, 10);
}

export interface UseRecentEntriesOptions {
  enabled: boolean;
  extraSymbols: readonly string[];
}

export interface UseRecentEntriesResult {
  data: RecentEntriesPayload | null;
  loading: boolean;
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
  const [progress, setProgress] = useState<{ loaded: number; total: number } | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const forceRefreshRef = useRef(false);

  const extraKey = useMemo(
    () =>
      [...new Set(extraSymbols.map((s) => s.trim().toUpperCase()).filter(Boolean))]
        .sort()
        .slice(0, MAX_EXTRA_SYMBOLS)
        .join(","),
    [extraSymbols]
  );

  useEffect(() => {
    if (!enabled) return;
    const dataDay = getDataDayKey();
    const forced = forceRefreshRef.current;
    forceRefreshRef.current = false;
    const cached = memoryCache.get(extraKey);
    if (!forced && cached && cached.dataDay === dataDay) {
      setData(cached.payload);
      setError(null);
      setLoading(false);
      setProgress(null);
      return;
    }

    const controller = new AbortController();
    let received = false;
    setLoading(true);
    setError(null);
    setProgress(null);

    streamRecentEntries(
      {
        extra_symbols: extraKey ? extraKey.split(",") : [],
        refresh: forced,
      },
      (frame) => {
        if (controller.signal.aborted) return;
        if (frame.type === "progress") {
          setProgress({ loaded: frame.loaded, total: frame.total });
        } else if (frame.type === "result") {
          received = true;
          memoryCache.set(extraKey, { payload: frame.payload, dataDay });
          setData(frame.payload);
        } else if (frame.type === "error") {
          setError(frame.message || "Recent entries calculation failed.");
        }
      },
      controller.signal
    )
      .then(() => {
        if (controller.signal.aborted) return;
        if (!received) {
          setError((prev) => prev ?? "Recent entries stream ended without results.");
        }
        setLoading(false);
        setProgress(null);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(
          err instanceof ApiError || err instanceof Error
            ? err.message
            : "Failed to load recent entries."
        );
        setLoading(false);
        setProgress(null);
      });

    return () => controller.abort();
  }, [enabled, extraKey, tick]);

  const refresh = useCallback(() => {
    forceRefreshRef.current = true;
    memoryCache.delete(extraKey);
    setTick((t) => t + 1);
  }, [extraKey]);

  const retry = useCallback(() => {
    memoryCache.delete(extraKey);
    setTick((t) => t + 1);
  }, [extraKey]);

  return { data, loading, progress, error, refresh, retry };
}
