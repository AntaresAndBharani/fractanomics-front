import { useEffect, useMemo, useState } from "react";
import type { Candle, InstrumentSummary } from "../types/market";
import type { PortfolioAnalyticsResult, PortfolioDocument } from "../types/portfolio";
import { computePortfolioAnalytics } from "../utils/portfolioEngine";
import type { SharedCandleCache } from "./useCandleCache";

export interface UsePortfolioSimulationParams {
  document: PortfolioDocument;
  instruments: readonly InstrumentSummary[];
  candleCache: SharedCandleCache;
  refreshTick: number;
}

export interface UsePortfolioSimulationResult {
  analytics: PortfolioAnalyticsResult;
  candlesBySymbol: ReadonlyMap<string, readonly Candle[]>;
  candleErrorsBySymbol: ReadonlyMap<string, string>;
  isLoadingCandles: boolean;
}

export function usePortfolioSimulation({
  document,
  instruments,
  candleCache,
  refreshTick,
}: UsePortfolioSimulationParams): UsePortfolioSimulationResult {
  const symbolsKey = useMemo(() => {
    const set = new Set<string>();
    for (const iv of document.intervals) {
      set.add(iv.symbol);
    }
    return [...set].sort().join(",");
  }, [document.intervals]);

  const [candlesBySymbol, setCandlesBySymbol] = useState<Map<string, readonly Candle[]>>(
    () => new Map()
  );
  const [candleErrorsBySymbol, setCandleErrorsBySymbol] = useState<Map<string, string>>(
    () => new Map()
  );
  const [isLoadingCandles, setIsLoadingCandles] = useState<boolean>(false);

  useEffect(() => {
    const symbols = symbolsKey ? symbolsKey.split(",") : [];
    if (symbols.length === 0) {
      setCandlesBySymbol(new Map());
      setCandleErrorsBySymbol(new Map());
      setIsLoadingCandles(false);
      return;
    }

    const controller = new AbortController();
    const initialCandles = new Map<string, readonly Candle[]>();
    const missing: string[] = [];

    for (const sym of symbols) {
      const cached = candleCache.get(sym, "1D", refreshTick);
      if (cached) {
        initialCandles.set(sym, cached.candles);
      } else {
        missing.push(sym);
      }
    }

    if (initialCandles.size > 0) {
      setCandlesBySymbol(initialCandles);
    }

    if (missing.length === 0) {
      setCandleErrorsBySymbol(new Map());
      setIsLoadingCandles(false);
      return () => controller.abort();
    }

    setIsLoadingCandles(true);
    void Promise.allSettled(
      missing.map(async (sym) => {
        const res = await candleCache.fetch(sym, "1D", refreshTick, controller.signal);
        return { sym, candles: res.candles };
      })
    ).then((results) => {
      if (controller.signal.aborted) return;

      const nextCandles = new Map<string, readonly Candle[]>(initialCandles);
      const nextErrors = new Map<string, string>();

      for (let i = 0; i < results.length; i++) {
        const sym = missing[i];
        const outcome = results[i];
        if (outcome.status === "fulfilled") {
          nextCandles.set(outcome.value.sym, outcome.value.candles);
        } else {
          const reason = outcome.reason;
          if (reason instanceof DOMException && reason.name === "AbortError") {
            return;
          }
          nextErrors.set(
            sym,
            reason instanceof Error ? reason.message : "Failed to load 1D candles"
          );
        }
      }

      setCandlesBySymbol(nextCandles);
      setCandleErrorsBySymbol(nextErrors);
      setIsLoadingCandles(false);
    });

    return () => controller.abort();
  }, [candleCache, refreshTick, symbolsKey]);

  const livePricesBySymbol = useMemo(() => {
    const map = new Map<string, number>();
    for (const inst of instruments) {
      if (typeof inst.price === "number" && Number.isFinite(inst.price) && inst.price > 0) {
        map.set(inst.symbol, inst.price);
      }
    }
    return map;
  }, [instruments]);

  const analytics = useMemo(
    () =>
      computePortfolioAnalytics({
        document,
        candlesBySymbol,
        candleErrorsBySymbol,
        livePricesBySymbol,
      }),
    [candlesBySymbol, candleErrorsBySymbol, document, livePricesBySymbol]
  );

  return {
    analytics,
    candlesBySymbol,
    candleErrorsBySymbol,
    isLoadingCandles,
  };
}
