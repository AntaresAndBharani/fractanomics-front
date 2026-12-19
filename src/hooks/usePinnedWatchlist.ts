import { useCallback, useEffect, useMemo, useState } from "react";
import { CORE_5_SYMBOLS, type CatalogInstrument } from "../types/market";
import type { CustomPortfolioInstrument } from "../types/portfolio";

export const PINNED_WATCHLIST_STORAGE_KEY = "fractanomics.watchlist.pinned";
export const CUSTOM_INSTRUMENTS_STORAGE_KEY = "fractanomics.watchlist.custom";

function readStoredPinnedSymbols(): string[] {
  if (typeof window === "undefined") {
    return [...CORE_5_SYMBOLS];
  }
  try {
    const raw = window.localStorage.getItem(PINNED_WATCHLIST_STORAGE_KEY);
    if (raw === null) {
      return [...CORE_5_SYMBOLS];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [...CORE_5_SYMBOLS];
    }
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of parsed) {
      if (typeof item !== "string") continue;
      const sym = item.trim().toUpperCase();
      if (sym && !seen.has(sym)) {
        seen.add(sym);
        out.push(sym);
      }
    }
    return out;
  } catch {
    return [...CORE_5_SYMBOLS];
  }
}

function writeStoredPinnedSymbols(symbols: readonly string[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PINNED_WATCHLIST_STORAGE_KEY, JSON.stringify(symbols));
  } catch {
    // Ignore storage quota / privacy mode failures
  }
}

function readStoredCustomInstruments(): CustomPortfolioInstrument[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_INSTRUMENTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: CustomPortfolioInstrument[] = [];
    const seen = new Set<string>();
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      if (typeof rec.symbol !== "string" || typeof rec.name !== "string") continue;
      const sym = rec.symbol.trim().toUpperCase();
      if (!sym || seen.has(sym)) continue;
      seen.add(sym);
      out.push({
        symbol: sym,
        name: rec.name,
        category: typeof rec.category === "string" ? rec.category : "Market",
        group:
          rec.group === "indices" ||
          rec.group === "stocks" ||
          rec.group === "commodities" ||
          rec.group === "etfs" ||
          rec.group === "crypto" ||
          rec.group === "crypto_etfs"
            ? rec.group
            : "etfs",
        assetClass:
          rec.assetClass === "equity_index" ||
          rec.assetClass === "equity" ||
          rec.assetClass === "continuous_futures" ||
          rec.assetClass === "crypto_spot" ||
          rec.assetClass === "etf"
            ? rec.assetClass
            : "etf",
        currency: typeof rec.currency === "string" ? rec.currency : "USD",
        decimals: typeof rec.decimals === "number" ? rec.decimals : 2,
        provider: typeof rec.provider === "string" ? rec.provider : "yahoo",
        upstreamSymbol:
          typeof rec.upstreamSymbol === "string" ? rec.upstreamSymbol : sym,
      });
    }
    return out;
  } catch {
    return [];
  }
}

function writeStoredCustomInstruments(items: readonly CustomPortfolioInstrument[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CUSTOM_INSTRUMENTS_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage failures
  }
}

export interface UsePinnedWatchlistResult {
  pinnedSymbols: string[];
  customInstruments: CustomPortfolioInstrument[];
  isPinned: (symbol: string) => boolean;
  togglePin: (symbol: string, customMeta?: CatalogInstrument) => void;
  pinSymbol: (symbol: string, customMeta?: CatalogInstrument) => void;
  addCustomInstrument: (meta: CatalogInstrument) => void;
  restoreCore5: () => void;
  replaceFromWorkspace: (
    pinned: readonly string[] | undefined,
    custom: readonly CustomPortfolioInstrument[] | undefined
  ) => void;
}

export function catalogToCustomInstrument(
  item: CatalogInstrument
): CustomPortfolioInstrument {
  return {
    symbol: item.symbol.trim().toUpperCase(),
    name: item.name,
    category: item.category,
    group: item.group,
    assetClass: item.asset_class,
    currency: item.currency || "USD",
    decimals: item.decimals,
    provider: item.provider,
    upstreamSymbol: item.upstream_symbol,
  };
}

export function usePinnedWatchlist(): UsePinnedWatchlistResult {
  const [pinnedSymbols, setPinnedSymbols] = useState<string[]>(() =>
    readStoredPinnedSymbols()
  );
  const [customInstruments, setCustomInstruments] = useState<
    CustomPortfolioInstrument[]
  >(() => readStoredCustomInstruments());

  useEffect(() => {
    writeStoredPinnedSymbols(pinnedSymbols);
  }, [pinnedSymbols]);

  useEffect(() => {
    writeStoredCustomInstruments(customInstruments);
  }, [customInstruments]);

  const addCustomInstrument = useCallback((meta: CatalogInstrument) => {
    if (meta.curated !== false) return;
    const normalized = catalogToCustomInstrument(meta);
    setCustomInstruments((prev) => {
      if (prev.some((c) => c.symbol === normalized.symbol)) {
        return prev.map((c) => (c.symbol === normalized.symbol ? normalized : c));
      }
      return [...prev, normalized];
    });
  }, []);

  const isPinned = useCallback(
    (symbol: string) => pinnedSymbols.includes(symbol.trim().toUpperCase()),
    [pinnedSymbols]
  );

  const togglePin = useCallback(
    (symbol: string, customMeta?: CatalogInstrument) => {
      const clean = symbol.trim().toUpperCase();
      if (!clean) return;
      if (customMeta && customMeta.curated === false) {
        addCustomInstrument(customMeta);
      }
      setPinnedSymbols((prev) =>
        prev.includes(clean) ? prev.filter((s) => s !== clean) : [...prev, clean]
      );
    },
    [addCustomInstrument]
  );

  const pinSymbol = useCallback(
    (symbol: string, customMeta?: CatalogInstrument) => {
      const clean = symbol.trim().toUpperCase();
      if (!clean) return;
      if (customMeta && customMeta.curated === false) {
        addCustomInstrument(customMeta);
      }
      setPinnedSymbols((prev) => (prev.includes(clean) ? prev : [...prev, clean]));
    },
    [addCustomInstrument]
  );

  const restoreCore5 = useCallback(() => {
    setPinnedSymbols((prev) => {
      const next = [...prev];
      for (const core of CORE_5_SYMBOLS) {
        if (!next.includes(core)) {
          next.unshift(core);
        }
      }
      return next;
    });
  }, []);

  const replaceFromWorkspace = useCallback(
    (
      pinned: readonly string[] | undefined,
      custom: readonly CustomPortfolioInstrument[] | undefined
    ) => {
      if (pinned !== undefined) {
        const seen = new Set<string>();
        const deduped: string[] = [];
        for (const s of pinned) {
          const clean = s.trim().toUpperCase();
          if (clean && !seen.has(clean)) {
            seen.add(clean);
            deduped.push(clean);
          }
        }
        setPinnedSymbols(deduped);
      }
      if (custom !== undefined) {
        const seen = new Set<string>();
        const dedupedCustom: CustomPortfolioInstrument[] = [];
        for (const item of custom) {
          const clean = item.symbol.trim().toUpperCase();
          if (clean && !seen.has(clean)) {
            seen.add(clean);
            dedupedCustom.push({ ...item, symbol: clean });
          }
        }
        setCustomInstruments(dedupedCustom);
      }
    },
    []
  );

  return useMemo(
    () => ({
      pinnedSymbols,
      customInstruments,
      isPinned,
      togglePin,
      pinSymbol,
      addCustomInstrument,
      restoreCore5,
      replaceFromWorkspace,
    }),
    [
      pinnedSymbols,
      customInstruments,
      isPinned,
      togglePin,
      pinSymbol,
      addCustomInstrument,
      restoreCore5,
      replaceFromWorkspace,
    ]
  );
}
