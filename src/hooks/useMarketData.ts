import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, fetchCandles, fetchMarkets } from "../api/client";
import type { CandlesResponse, InstrumentSummary, Interval } from "../types/market";
import type { SharedCandleCache } from "./useCandleCache";

const AUTO_REFRESH_SECONDS = 60;

export interface MarketDataOptions {
  loadCandlesEnabled?: boolean;
  candleCache?: SharedCandleCache;
}

export interface MarketDataState {
  activeSymbol: string;
  interval: Interval;
  instruments: InstrumentSummary[];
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

export function useMarketData(
  initialSymbol = "US500",
  initialInterval: Interval = "1D",
  options: MarketDataOptions = {}
): MarketDataState {
  const loadCandlesEnabled = options.loadCandlesEnabled ?? true;
  const candleCache = options.candleCache;

  const [activeSymbol, setActiveSymbolState] = useState(initialSymbol);
  const [interval, setIntervalState] = useState<Interval>(initialInterval);

  const [instruments, setInstruments] = useState<InstrumentSummary[]>([]);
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

  const marketsAbortRef = useRef<AbortController | null>(null);
  const candlesAbortRef = useRef<AbortController | null>(null);
  const lastLoadedCandleKeyRef = useRef<string | null>(null);

  const loadMarkets = useCallback(async (background: boolean) => {
    marketsAbortRef.current?.abort();
    const controller = new AbortController();
    marketsAbortRef.current = controller;

    if (!background) {
      setMarketsLoading(true);
    }

    try {
      const res = await fetchMarkets(controller.signal);
      if (controller.signal.aborted) return;
      setInstruments(res.instruments);
      setMarketsStale(res.stale);
      setMarketsWarning(res.warning ?? null);
      setMarketsError(null);
      setLastUpdated(res.updated_at);
    } catch (err) {
      if (isAbortError(err) || controller.signal.aborted) return;
      setMarketsError(toErrorMessage(err));
    } finally {
      if (!controller.signal.aborted) {
        setMarketsLoading(false);
      }
    }
  }, []);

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

  // Initial & manual markets fetch
  useEffect(() => {
    void loadMarkets(false);
    return () => marketsAbortRef.current?.abort();
  }, [loadMarkets, refreshTick]);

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

  return {
    activeSymbol,
    interval,
    instruments,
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
  };
}
