import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, streamBuyHoldHorizons } from "../api/client";
import type { Norm200StrategyParams, StrategyId } from "../strategies/types";
import type {
  BuyHoldHorizonDescriptor,
  BuyHoldHorizonResult,
  BuyHoldHorizonsStreamMeta,
  BuyHoldHorizonsStreamRequest,
  HorizonId,
} from "../types/market";

const HORIZON_DEBOUNCE_MS = 250;
const MEMORY_CACHE_MAX_ENTRIES = 64;

const HORIZON_ORDER: readonly HorizonId[] = [
  "ytd",
  "y1",
  "y2",
  "y3",
  "y5",
  "y10",
  "y20",
];

const HORIZON_LABELS: Record<HorizonId, string> = {
  ytd: "YTD",
  y1: "Y-1",
  y2: "Y-2",
  y3: "Y-3",
  y5: "Y-5",
  y10: "Y-10",
  y20: "Y-20",
};

interface CachedHorizonBundle {
  meta: BuyHoldHorizonsStreamMeta;
  horizonsById: Record<HorizonId, BuyHoldHorizonResult>;
  asOfUtcDay: string;
}

export interface UseBuyHoldHorizonsOptions {
  enabled: boolean;
  strategyId: StrategyId;
  scopeKind: "market" | "watchlist";
  scopeId: string;
  symbols: readonly string[];
  excludedSymbols: ReadonlySet<string>;
  params: Norm200StrategyParams;
  refreshTick: number;
  referenceEndDate?: string | null;
}

export interface UseBuyHoldHorizonsResult {
  meta: BuyHoldHorizonsStreamMeta | null;
  horizons: BuyHoldHorizonResult[];
  loading: boolean;
  progress: { loaded: number; total: number; stage: string };
  streamError: string | null;
  readyCount: number;
  totalCount: number;
  retryHorizon: (horizonId: HorizonId) => void;
  retryAll: () => void;
  callCount: number;
}

const memoryCache = new Map<string, CachedHorizonBundle>();

export function clearBuyHoldHorizonsMemoryCache(): void {
  memoryCache.clear();
}

function getUtcDayKey(now = new Date()): string {
  const yyyy = now.getUTCFullYear();
  const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(now.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function buildPendingHorizons(
  descriptors?: readonly BuyHoldHorizonDescriptor[],
  referenceEndDate?: string | null,
  marketTotalAssets = 0,
  excludedCount = 0
): Record<HorizonId, BuyHoldHorizonResult> {
  const refYear =
    referenceEndDate && /^\d{4}/.test(referenceEndDate)
      ? Number(referenceEndDate.slice(0, 4))
      : new Date().getUTCFullYear();
  const offsets: Record<HorizonId, number> = {
    ytd: 0,
    y1: 1,
    y2: 2,
    y3: 3,
    y5: 5,
    y10: 10,
    y20: 20,
  };
  const descMap = new Map<HorizonId, BuyHoldHorizonDescriptor>();
  if (descriptors) {
    for (const d of descriptors) descMap.set(d.horizon_id, d);
  }
  const out = {} as Record<HorizonId, BuyHoldHorizonResult>;
  for (const id of HORIZON_ORDER) {
    const desc = descMap.get(id);
    out[id] = {
      horizon_id: id,
      horizon_label: desc?.horizon_label ?? HORIZON_LABELS[id],
      requested_start_date: desc?.requested_start_date ?? `${refYear - offsets[id]}-01-01`,
      effective_start_date: null,
      end_date: null,
      elapsed_years: null,
      capital_span_days: null,
      status: "pending",
      return_basis: "split_adj_price_only",
      entries_count: 0,
      capital_deployed: 0,
      entry_fees: 0,
      current_value: 0,
      bh_profit: 0,
      total_return_pct: null,
      xirr_pct: null,
      start_year_end_date: null,
      start_year_entries_count: 0,
      start_year_capital_deployed: 0,
      start_year_entry_fees: 0,
      start_year_current_value: 0,
      start_year_bh_profit: 0,
      start_year_return_pct: null,
      eligible_count: 0,
      market_total_assets: marketTotalAssets,
      excluded_count: excludedCount,
      excluded_symbols: [],
      missing_data_count: 0,
      error: null,
    };
  }
  return out;
}

function setMemoryCache(key: string, bundle: CachedHorizonBundle): void {
  if (memoryCache.has(key)) {
    memoryCache.delete(key);
  }
  memoryCache.set(key, bundle);
  while (memoryCache.size > MEMORY_CACHE_MAX_ENTRIES) {
    const firstKey = memoryCache.keys().next().value;
    if (firstKey === undefined) break;
    memoryCache.delete(firstKey);
  }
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

/**
 * Streams Multi-Horizon Buy & Hold Profit strictly from the backend API.
 * Cache key intentionally EXCLUDES params.startDate so changing the active
 * Start Date triggers zero backend requests.
 */
export function useBuyHoldHorizons({
  enabled,
  strategyId,
  scopeKind,
  scopeId,
  symbols,
  excludedSymbols,
  params,
  refreshTick,
  referenceEndDate = null,
}: UseBuyHoldHorizonsOptions): UseBuyHoldHorizonsResult {
  const [meta, setMeta] = useState<BuyHoldHorizonsStreamMeta | null>(null);
  const [horizonsById, setHorizonsById] = useState<Record<HorizonId, BuyHoldHorizonResult>>(() =>
    buildPendingHorizons(undefined, referenceEndDate)
  );
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState({ loaded: 0, total: 0, stage: "idle" });
  const [streamError, setStreamError] = useState<string | null>(null);
  const [callCount, setCallCount] = useState(0);
  const [manualRetryTick, setManualRetryTick] = useState(0);
  const abortRef = useRef<AbortController | null>(null);
  const retryAbortMapRef = useRef<Map<HorizonId, AbortController>>(new Map());
  const prevRefreshTickRef = useRef(refreshTick);
  const prevManualRetryTickRef = useRef(manualRetryTick);

  const abortAllRetries = useCallback(() => {
    for (const ctrl of retryAbortMapRef.current.values()) {
      ctrl.abort();
    }
    retryAbortMapRef.current.clear();
  }, []);

  const uniqueSymbols = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of symbols) {
      const clean = raw.trim().toUpperCase();
      if (clean && !seen.has(clean)) {
        seen.add(clean);
        out.push(clean);
      }
    }
    return out;
  }, [symbols]);

  const sortedExcluded = useMemo(() => {
    const symSet = new Set(uniqueSymbols);
    const out: string[] = [];
    for (const raw of excludedSymbols) {
      const clean = raw.trim().toUpperCase();
      if (clean && symSet.has(clean)) out.push(clean);
    }
    out.sort();
    return out;
  }, [uniqueSymbols, excludedSymbols]);

  const symbolsKey = uniqueSymbols.join(",");
  const excludedKey = sortedExcluded.join(",");
  // Intentionally omits params.startDate!
  const paramsKeyWithoutStart =
    strategyId === "ha_ma_1m"
      ? `${params.allocation}|${params.feePct}|${params.slPct}|${params.timeStopBars}`
      : `${params.allocation}|${params.feePct}|${params.slPct}|${params.timeStopBars}|${params.reArmDepth}`;
  const todayKey = getUtcDayKey();
  const cacheKey = `${strategyId}|${scopeKind}|${scopeId}|${symbolsKey}|${excludedKey}|${paramsKeyWithoutStart}|${todayKey}`;

  const buildRequest = useCallback(
    (horizonIds?: HorizonId[]): BuyHoldHorizonsStreamRequest => ({
      strategy_id: strategyId,
      scope_kind: scopeKind,
      scope_id: scopeId,
      symbols: uniqueSymbols,
      excluded_symbols: sortedExcluded,
      params: {
        allocation: params.allocation,
        fee_pct: params.feePct,
        sl_pct: params.slPct,
        time_stop_bars: params.timeStopBars,
        re_arm_depth: params.reArmDepth,
      },
      ...(horizonIds && horizonIds.length > 0 ? { horizon_ids: horizonIds } : {}),
    }),
    [
      strategyId,
      scopeKind,
      scopeId,
      uniqueSymbols,
      sortedExcluded,
      params.allocation,
      params.feePct,
      params.slPct,
      params.timeStopBars,
      params.reArmDepth,
    ]
  );

  const buildRequestRef = useRef(buildRequest);
  buildRequestRef.current = buildRequest;
  const uniqueSymbolsCount = uniqueSymbols.length;
  const sortedExcludedCount = sortedExcluded.length;

  useEffect(() => {
    const isForced =
      refreshTick > prevRefreshTickRef.current ||
      manualRetryTick > prevManualRetryTickRef.current;
    prevRefreshTickRef.current = refreshTick;
    prevManualRetryTickRef.current = manualRetryTick;

    if (!enabled) {
      abortRef.current?.abort();
      abortAllRetries();
      setLoading(false);
      return;
    }

    if (uniqueSymbolsCount === 0) {
      abortRef.current?.abort();
      abortAllRetries();
      setMeta(null);
      setHorizonsById(buildPendingHorizons(undefined, referenceEndDate, 0, 0));
      setLoading(false);
      setStreamError(null);
      setProgress({ loaded: 0, total: 0, stage: "idle" });
      return;
    }

    // All symbols excluded by user: short-circuit locally without unnecessary API hit
    if (sortedExcludedCount >= uniqueSymbolsCount) {
      abortRef.current?.abort();
      abortAllRetries();
      const emptyMap = buildPendingHorizons(
        undefined,
        referenceEndDate,
        uniqueSymbolsCount,
        sortedExcludedCount
      );
      for (const id of HORIZON_ORDER) {
        emptyMap[id] = {
          ...emptyMap[id],
          status: "no_eligible_assets",
        };
      }
      setMeta(null);
      setHorizonsById(emptyMap);
      setLoading(false);
      setStreamError(null);
      setProgress({ loaded: 0, total: 0, stage: "done" });
      return;
    }

    // Check in-memory cache first (bypass only when Refresh / Retry all actually incremented)
    const cached = !isForced ? memoryCache.get(cacheKey) : undefined;
    if (cached && cached.asOfUtcDay === todayKey) {
      abortRef.current?.abort();
      abortAllRetries();
      setMeta(cached.meta);
      setHorizonsById(cached.horizonsById);
      setLoading(false);
      setStreamError(null);
      setProgress({ loaded: uniqueSymbolsCount, total: uniqueSymbolsCount, stage: "cached" });
      return;
    }

    // Clear stale previous-scope tiles/currency immediately during debounce window
    abortRef.current?.abort();
    abortAllRetries();
    setMeta(null);
    setStreamError(null);
    setLoading(true);
    setProgress({
      loaded: 0,
      total: Math.max(0, uniqueSymbolsCount - sortedExcludedCount),
      stage: "connecting",
    });
    setHorizonsById(
      buildPendingHorizons(
        undefined,
        referenceEndDate,
        uniqueSymbolsCount,
        sortedExcludedCount
      )
    );

    const timerId = window.setTimeout(() => {
      abortRef.current?.abort();
      abortAllRetries();
      const controller = new AbortController();
      abortRef.current = controller;

      setCallCount((n) => n + 1);

      let latestMeta: BuyHoldHorizonsStreamMeta | null = null;
      let hadError = false;
      const collected = buildPendingHorizons(
        undefined,
        referenceEndDate,
        uniqueSymbolsCount,
        sortedExcludedCount
      );

      void (async () => {
        try {
          await streamBuyHoldHorizons(
            buildRequestRef.current(),
            (frame) => {
              if (controller.signal.aborted) return;
              if (frame.type === "meta") {
                latestMeta = frame;
                setMeta(frame);
                setHorizonsById((prev) => {
                  const next = { ...prev };
                  for (const d of frame.horizons) {
                    const existing = next[d.horizon_id];
                    if (existing && existing.status === "pending") {
                      next[d.horizon_id] = {
                        ...existing,
                        horizon_label: d.horizon_label,
                        requested_start_date: d.requested_start_date,
                        market_total_assets: frame.market_total_assets,
                        excluded_count: frame.excluded_count,
                      };
                      collected[d.horizon_id] = next[d.horizon_id];
                    }
                  }
                  return next;
                });
              } else if (frame.type === "progress") {
                setProgress({
                  loaded: frame.loaded,
                  total: frame.total,
                  stage: frame.stage,
                });
              } else if (frame.type === "horizon") {
                const h = frame.horizon;
                if (h.status === "error") hadError = true;
                collected[h.horizon_id] = h;
                setHorizonsById((prev) => ({
                  ...prev,
                  [h.horizon_id]: h,
                }));
              } else if (frame.type === "done") {
                if (frame.failed_horizons > 0) hadError = true;
              }
            },
            controller.signal
          );

          if (controller.signal.aborted) return;

          // Mark any horizons still pending after unexpected stream EOF as error (no client fallback)
          let incomplete = false;
          for (const id of HORIZON_ORDER) {
            if (collected[id].status === "pending") {
              incomplete = true;
              collected[id] = {
                ...collected[id],
                status: "error",
                error: "Stream ended before this horizon arrived.",
              };
            }
          }
          if (incomplete) {
            hadError = true;
            setHorizonsById({ ...collected });
          }

          if (!hadError && latestMeta) {
            setMemoryCache(cacheKey, {
              meta: latestMeta,
              horizonsById: { ...collected },
              asOfUtcDay: todayKey,
            });
          }
        } catch (err) {
          if (isAbortError(err) || controller.signal.aborted) return;
          const msg = toErrorMessage(err);
          setStreamError(msg);
          setHorizonsById((prev) => {
            const next = { ...prev };
            for (const id of HORIZON_ORDER) {
              if (next[id].status === "pending") {
                next[id] = {
                  ...next[id],
                  status: "error",
                  error: msg,
                };
              }
            }
            return next;
          });
        } finally {
          if (!controller.signal.aborted) {
            setLoading(false);
          }
        }
      })();
    }, HORIZON_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timerId);
      abortRef.current?.abort();
      abortAllRetries();
    };
    // Intentionally exclude params.startDate and buildRequest identity; buildRequestRef stays fresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, cacheKey, refreshTick, manualRetryTick, todayKey, abortAllRetries]);

  const retryHorizon = useCallback(
    (horizonId: HorizonId) => {
      // Abort only any prior in-flight retry for this specific horizonId
      retryAbortMapRef.current.get(horizonId)?.abort();
      const controller = new AbortController();
      retryAbortMapRef.current.set(horizonId, controller);

      setHorizonsById((prev) => ({
        ...prev,
        [horizonId]: {
          ...prev[horizonId],
          status: "pending",
          error: null,
        },
      }));
      setStreamError(null);
      setCallCount((n) => n + 1);

      let receivedHorizon = false;
      let retryMeta: BuyHoldHorizonsStreamMeta | null = meta;

      void (async () => {
        try {
          await streamBuyHoldHorizons(
            buildRequestRef.current([horizonId]),
            (frame) => {
              if (controller.signal.aborted) return;
              if (frame.type === "meta") {
                retryMeta = frame;
                setMeta((prev) => prev ?? frame);
              } else if (frame.type === "horizon" && frame.horizon.horizon_id === horizonId) {
                receivedHorizon = true;
                setHorizonsById((prev) => {
                  const next = { ...prev, [horizonId]: frame.horizon };
                  const allOk = HORIZON_ORDER.every(
                    (id) => next[id].status !== "pending" && next[id].status !== "error"
                  );
                  if (allOk && retryMeta) {
                    setMemoryCache(cacheKey, {
                      meta: retryMeta,
                      horizonsById: next,
                      asOfUtcDay: todayKey,
                    });
                  }
                  return next;
                });
              }
            },
            controller.signal
          );

          if (!controller.signal.aborted && !receivedHorizon) {
            setHorizonsById((prev) => ({
              ...prev,
              [horizonId]: {
                ...prev[horizonId],
                status: "error",
                error: "Stream ended before this horizon arrived.",
              },
            }));
          }
        } catch (err) {
          if (isAbortError(err) || controller.signal.aborted) return;
          const msg = toErrorMessage(err);
          setHorizonsById((prev) => ({
            ...prev,
            [horizonId]: {
              ...prev[horizonId],
              status: "error",
              error: msg,
            },
          }));
        } finally {
          if (retryAbortMapRef.current.get(horizonId) === controller) {
            retryAbortMapRef.current.delete(horizonId);
          }
        }
      })();
    },
    [cacheKey, meta, todayKey]
  );

  const retryAll = useCallback(() => {
    memoryCache.delete(cacheKey);
    setManualRetryTick((n) => n + 1);
  }, [cacheKey]);

  const horizons = useMemo(
    () => HORIZON_ORDER.map((id) => horizonsById[id]),
    [horizonsById]
  );

  const readyCount = useMemo(
    () => horizons.filter((h) => h.status !== "pending" && h.status !== "error").length,
    [horizons]
  );

  return {
    meta,
    horizons,
    loading,
    progress,
    streamError,
    readyCount,
    totalCount: HORIZON_ORDER.length,
    retryHorizon,
    retryAll,
    callCount,
  };
}
