import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, fetchCandles, fetchCatalog, fetchMarkets } from "../api/client";
import type {
  CandlesResponse,
  CatalogInstrument,
  InstrumentSummary,
  Interval,
} from "../types/market";
import type { SharedCandleCache } from "./useCandleCache";

const AUTO_REFRESH_SECONDS = 60;

export interface MarketDataOptions {
  loadCandlesEnabled?: boolean;
  candleCache?: SharedCandleCache;
  scopedSymbols?: readonly string[];
  customInstruments?: readonly CatalogInstrument[];
}

export interface MarketDataState {
  activeSymbol: string;
  interval: Interval;
  catalog: CatalogInstrument[];
  catalogLoading: boolean;
  instruments: InstrumentSummary[];
  quotesBySymbol: Record<string, InstrumentSummary>;
  marketsLoading: boolean;
  marketsStale: boolean;
  marketsWarning: string | null;
  marketsError: string | null;
  candlesData: CandlesResponse | null;
  candlesLoading: boolean;
  candlesError: string | null;
  lastUpdated: string | null;
  countdown: number;
  refreshTick: number;
  setActiveSymbol: (symbol: string) => void;
  setIntervalValue: (interval: Interval) => void;
  refresh: () => void;
  ensureMarketQuotes: (symbols: readonly string[]) => Promise<void>;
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

function instrumentToCatalogFallback(inst: InstrumentSummary): CatalogInstrument {
  return {
    symbol: inst.symbol,
    name: inst.name,
    category: inst.category,
    group: inst.group ?? "indices",
    asset_class: inst.asset_class ?? "equity_index",
    currency: inst.currency ?? "USD",
    decimals: inst.decimals,
    provider: inst.provider,
    upstream_symbol: inst.upstream_symbol,
    default_pinned: inst.default_pinned,
    curated: true,
  };
}

function normalizeUniqueSymbols(symbols?: readonly string[]): string[] {
  if (!symbols || symbols.length === 0) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of symbols) {
    const sym = raw.trim().toUpperCase();
    if (!sym || seen.has(sym)) continue;
    seen.add(sym);
    out.push(sym);
  }
  return out;
}

export function useMarketData(
  initialSymbol = "US500",
  initialInterval: Interval = "1D",
  options: MarketDataOptions = {}
): MarketDataState {
  const loadCandlesEnabled = options.loadCandlesEnabled ?? true;
  const candleCache = options.candleCache;
  const normalizedScopedSymbols = useMemo(
    () => normalizeUniqueSymbols(options.scopedSymbols),
    [options.scopedSymbols]
  );
  const scopedKey = normalizedScopedSymbols.join(",");
  const customInstruments = useMemo(
    () => options.customInstruments ?? [],
    [options.customInstruments]
  );

  const [activeSymbol, setActiveSymbolState] = useState(initialSymbol);
  const [interval, setIntervalState] = useState<Interval>(initialInterval);

  const [catalogRaw, setCatalogRaw] = useState<CatalogInstrument[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [quotesBySymbol, setQuotesBySymbol] = useState<
    Record<string, InstrumentSummary>
  >({});
  const [marketsLoading, setMarketsLoading] = useState(true);
  const [marketsStale, setMarketsStale] = useState(false);
  const [marketsWarning, setMarketsWarning] = useState<string | null>(null);
  const [marketsError, setMarketsError] = useState<string | null>(null);

  const [candlesData, setCandlesData] = useState<CandlesResponse | null>(null);
  const [candlesLoading, setCandlesLoading] = useState(loadCandlesEnabled);
  const [candlesError, setCandlesError] = useState<string | null>(null);

  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const [countdown, setCountdown] = useState(AUTO_REFRESH_SECONDS);
  const [refreshTick, setRefreshTick] = useState(0);

  const catalogAbortRef = useRef<AbortController | null>(null);
  const marketsAbortRef = useRef<AbortController | null>(null);
  const candlesAbortRef = useRef<AbortController | null>(null);
  const lastLoadedCandleKeyRef = useRef<string | null>(null);
  const quotesRef = useRef(quotesBySymbol);
  quotesRef.current = quotesBySymbol;
  const scopedSymbolsRef = useRef(normalizedScopedSymbols);
  scopedSymbolsRef.current = normalizedScopedSymbols;

  // Fetch curated catalog once on boot (falls back gracefully when endpoint unavailable in tests)
  useEffect(() => {
    if (typeof fetchCatalog !== "function") {
      setCatalogLoading(false);
      return undefined;
    }
    catalogAbortRef.current?.abort();
    const controller = new AbortController();
    catalogAbortRef.current = controller;
    setCatalogLoading(true);

    void (async () => {
      try {
        const res = await fetchCatalog(controller.signal);
        if (controller.signal.aborted) return;
        if (Array.isArray(res?.instruments)) {
          setCatalogRaw(res.instruments);
        }
      } catch (err) {
        if (isAbortError(err) || controller.signal.aborted) return;
      } finally {
        if (!controller.signal.aborted) {
          setCatalogLoading(false);
        }
      }
    })();

    return () => controller.abort();
  }, [refreshTick]);

  const mergeIncomingQuotes = useCallback((incoming: InstrumentSummary[]) => {
    setQuotesBySymbol((prev) => {
      const next = { ...prev };
      for (const item of incoming) {
        next[item.symbol] = item;
      }
      return next;
    });
  }, []);

  const loadMarkets = useCallback(
    async (background: boolean, symbolsOverride?: readonly string[]) => {
      marketsAbortRef.current?.abort();
      const controller = new AbortController();
      marketsAbortRef.current = controller;

      const targetSymbols = normalizeUniqueSymbols(
        symbolsOverride ?? scopedSymbolsRef.current
      );

      if (!background) {
        setMarketsLoading(true);
      }

      try {
        const MAX_QUOTE_BATCH_SIZE = 50;
        if (targetSymbols.length === 0) {
          const res = await fetchMarkets(controller.signal);
          if (controller.signal.aborted) return;
          const incomingList = Array.isArray(res?.instruments) ? res.instruments : [];
          mergeIncomingQuotes(incomingList);
          setCatalogRaw((prev) =>
            prev.length > 0 ? prev : incomingList.map(instrumentToCatalogFallback)
          );
          setMarketsStale(Boolean(res?.stale));
          setMarketsWarning(res?.warning ?? null);
          setMarketsError(null);
          setLastUpdated(res?.updated_at ?? null);
        } else {
          const chunks: string[][] = [];
          for (let i = 0; i < targetSymbols.length; i += MAX_QUOTE_BATCH_SIZE) {
            chunks.push(targetSymbols.slice(i, i + MAX_QUOTE_BATCH_SIZE));
          }
          let anyStale = false;
          const warnings: string[] = [];
          let latestUpdated: string | null = null;
          let fallbackList: InstrumentSummary[] = [];

          for (const chunk of chunks) {
            if (controller.signal.aborted) return;
            const res = await fetchMarkets({
              symbols: chunk,
              signal: controller.signal,
            });
            if (controller.signal.aborted) return;
            const incomingList = Array.isArray(res?.instruments) ? res.instruments : [];
            mergeIncomingQuotes(incomingList);
            if (fallbackList.length === 0 && incomingList.length > 0) {
              fallbackList = incomingList;
            }
            if (res?.stale) anyStale = true;
            if (res?.warning) warnings.push(res.warning);
            if (res?.updated_at && (!latestUpdated || res.updated_at > latestUpdated)) {
              latestUpdated = res.updated_at;
            }
          }

          if (fallbackList.length > 0) {
            setCatalogRaw((prev) =>
              prev.length > 0 ? prev : fallbackList.map(instrumentToCatalogFallback)
            );
          }
          setMarketsStale(anyStale);
          setMarketsWarning(warnings.length > 0 ? warnings.join("; ") : null);
          setMarketsError(null);
          setLastUpdated(latestUpdated);
        }
      } catch (err) {
        if (isAbortError(err) || controller.signal.aborted) return;
        setMarketsError(toErrorMessage(err));
      } finally {
        if (!controller.signal.aborted) {
          setMarketsLoading(false);
        }
      }
    },
    [mergeIncomingQuotes]
  );

  const ensureMarketQuotes = useCallback(
    async (symbols: readonly string[]) => {
      const unique = normalizeUniqueSymbols(symbols);
      const missing = unique.filter((sym) => !quotesRef.current[sym]);
      if (missing.length === 0) return;
      const MAX_QUOTE_BATCH_SIZE = 50;
      for (let i = 0; i < missing.length; i += MAX_QUOTE_BATCH_SIZE) {
        try {
          const res = await fetchMarkets({
            symbols: missing.slice(i, i + MAX_QUOTE_BATCH_SIZE),
          });
          mergeIncomingQuotes(res.instruments);
        } catch {
          // Best-effort quote warm-up; errors surface in primary loadMarkets when active
        }
      }
    },
    [mergeIncomingQuotes]
  );

  const loadCandles = useCallback(
    async (
      symbol: string,
      tf: Interval,
      tick: number,
      background: boolean
    ) => {
      candlesAbortRef.current?.abort();
      const controller = new AbortController();
      candlesAbortRef.current = controller;

      const immediateHit = candleCache?.get(symbol, tf, tick) ?? null;
      if (immediateHit) {
        lastLoadedCandleKeyRef.current = `${symbol}:${tf}:${tick}`;
        setCandlesData(immediateHit);
        setCandlesError(null);
        setCandlesLoading(false);
        setLastUpdated((prev) => prev ?? immediateHit.updated_at);
        return;
      }

      if (!background) {
        setCandlesLoading(true);
        setCandlesError(null);
      }

      try {
        const res = candleCache
          ? await candleCache.fetch(symbol, tf, tick, controller.signal)
          : await fetchCandles(symbol, tf, controller.signal);
        if (controller.signal.aborted) return;
        lastLoadedCandleKeyRef.current = `${symbol}:${tf}:${tick}`;
        setCandlesData(res);
        setCandlesError(null);
        setLastUpdated((prev) => prev ?? res.updated_at);
      } catch (err) {
        if (isAbortError(err) || controller.signal.aborted) return;
        lastLoadedCandleKeyRef.current = null;
        setCandlesError(toErrorMessage(err));
        if (!background) {
          setCandlesData(null);
        }
      } finally {
        if (!controller.signal.aborted) {
          setCandlesLoading(false);
        }
      }
    },
    [candleCache]
  );

  // Initial, scoped-tab change & manual markets fetch
  useEffect(() => {
    void loadMarkets(false);
    return () => marketsAbortRef.current?.abort();
  }, [loadMarkets, refreshTick, scopedKey]);

  // Candles fetch on symbol/interval/manual refresh when Terminal view is active
  useEffect(() => {
    if (!loadCandlesEnabled) {
      return () => candlesAbortRef.current?.abort();
    }
    const desiredKey = `${activeSymbol}:${interval}:${refreshTick}`;
    if (lastLoadedCandleKeyRef.current === desiredKey) {
      return undefined;
    }
    void loadCandles(activeSymbol, interval, refreshTick, false);
    return () => candlesAbortRef.current?.abort();
  }, [activeSymbol, interval, loadCandles, refreshTick, loadCandlesEnabled]);

  // 60s visibility-aware auto-refresh tick (live watchlist quotes only)
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      setCountdown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);

    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (countdown !== 0) return;
    setCountdown(AUTO_REFRESH_SECONDS);
    void loadMarkets(true);
  }, [countdown, loadMarkets]);

  const setActiveSymbol = useCallback(
    (symbol: string) => {
      if (symbol === activeSymbol) return;
      lastLoadedCandleKeyRef.current = null;
      setActiveSymbolState(symbol);
      setCandlesLoading(true);
      setCandlesData(null);
      setCandlesError(null);
      setCountdown(AUTO_REFRESH_SECONDS);
    },
    [activeSymbol]
  );

  const setIntervalValue = useCallback(
    (nextInterval: Interval) => {
      if (nextInterval === interval) return;
      lastLoadedCandleKeyRef.current = null;
      setIntervalState(nextInterval);
      setCandlesLoading(true);
      setCandlesData(null);
      setCandlesError(null);
      setCountdown(AUTO_REFRESH_SECONDS);
    },
    [interval]
  );

  const refresh = useCallback(() => {
    setCountdown(AUTO_REFRESH_SECONDS);
    setRefreshTick((t) => t + 1);
  }, []);

  const catalog = useMemo(() => {
    const bySym = new Map<string, CatalogInstrument>();
    for (const item of catalogRaw) {
      bySym.set(item.symbol, item);
    }
    for (const custom of customInstruments) {
      if (!bySym.has(custom.symbol)) {
        bySym.set(custom.symbol, custom);
      }
    }
    return Array.from(bySym.values());
  }, [catalogRaw, customInstruments]);

  const instruments = useMemo(() => {
    const list: InstrumentSummary[] = [];
    const seen = new Set<string>();
    for (const item of catalog) {
      const q = quotesBySymbol[item.symbol];
      if (q) {
        list.push({
          ...q,
          currency: q.currency ?? item.currency,
          group: q.group ?? item.group,
          asset_class: q.asset_class ?? item.asset_class,
          default_pinned: q.default_pinned ?? item.default_pinned,
        });
        seen.add(item.symbol);
      }
    }
    for (const q of Object.values(quotesBySymbol)) {
      if (!seen.has(q.symbol)) {
        list.push(q);
      }
    }
    return list;
  }, [catalog, quotesBySymbol]);

  return {
    activeSymbol,
    interval,
    catalog,
    catalogLoading,
    instruments,
    quotesBySymbol,
    marketsLoading,
    marketsStale,
    marketsWarning,
    marketsError,
    candlesData,
    candlesLoading,
    candlesError,
    lastUpdated,
    countdown,
    refreshTick,
    setActiveSymbol,
    setIntervalValue,
    refresh,
    ensureMarketQuotes,
  };
}
