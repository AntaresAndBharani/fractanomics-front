import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CORE_5_SYMBOLS, type CatalogInstrument } from "../types/market";
import {
  MAX_WATCHLISTS,
  MAX_WATCHLIST_NAME_LENGTH,
  MAX_WATCHLIST_RULES,
  MAX_WATCHLIST_RULE_EXCLUSIONS,
  MAX_WATCHLIST_SYMBOLS,
  type CustomPortfolioInstrument,
  type PortfolioWatchlist,
  type WatchlistRuleMode,
} from "../types/portfolio";
import {
  cloneWatchlistRules,
  normalizeWatchlistRule,
  normalizeWatchlistRules,
  resolveRuleSymbols,
} from "../utils/watchlistRules";

export const PINNED_WATCHLIST_STORAGE_KEY = "fractanomics.watchlist.pinned";
export const CUSTOM_INSTRUMENTS_STORAGE_KEY = "fractanomics.watchlist.custom";
export const WATCHLISTS_STORAGE_KEY = "fractanomics.watchlists";
export const ACTIVE_WATCHLIST_STORAGE_KEY = "fractanomics.watchlist.activeId";
export const DEFAULT_WATCHLIST_ID = "default";
export const DEFAULT_WATCHLIST_NAME = "Pinned";

const WATCHLIST_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export interface WatchlistMutationResult {
  ok: boolean;
  error?: string;
  watchlist?: PortfolioWatchlist;
  watchlists: PortfolioWatchlist[];
}

function dedupeSymbols(symbols: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of symbols) {
    if (typeof item !== "string") continue;
    const sym = item.trim().toUpperCase();
    if (sym && !seen.has(sym)) {
      seen.add(sym);
      out.push(sym);
      if (out.length >= MAX_WATCHLIST_SYMBOLS) break;
    }
  }
  return out;
}

function ensureNormalizedWatchlists(
  raw: readonly PortfolioWatchlist[]
): PortfolioWatchlist[] {
  const seenIds = new Set<string>();
  const seenNames = new Set<string>();
  const out: PortfolioWatchlist[] = [];
  let hasDefault = false;

  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const id = typeof item.id === "string" ? item.id.trim() : "";
    const name =
      typeof item.name === "string"
        ? item.name.trim().slice(0, MAX_WATCHLIST_NAME_LENGTH)
        : "";
    if (!id || !WATCHLIST_ID_RE.test(id) || seenIds.has(id)) continue;
    if (!name || seenNames.has(name.toLowerCase())) continue;

    const symbols = Array.isArray(item.symbols) ? dedupeSymbols(item.symbols) : [];
    const rules = normalizeWatchlistRules(item.rules);
    const wantsDefault = Boolean(item.isDefault);
    const isDefault = wantsDefault && !hasDefault;
    if (isDefault) hasDefault = true;

    seenIds.add(id);
    seenNames.add(name.toLowerCase());
    out.push({
      id,
      name,
      symbols,
      ...(rules.length > 0 ? { rules } : {}),
      isDefault,
    });
    if (out.length >= MAX_WATCHLISTS) break;
  }

  if (out.length === 0) {
    return [
      {
        id: DEFAULT_WATCHLIST_ID,
        name: DEFAULT_WATCHLIST_NAME,
        symbols: [...CORE_5_SYMBOLS],
        isDefault: true,
      },
    ];
  }

  if (!hasDefault) {
    const defaultIdx = out.findIndex((wl) => wl.id === DEFAULT_WATCHLIST_ID);
    const promoteIdx = defaultIdx >= 0 ? defaultIdx : 0;
    out[promoteIdx] = { ...out[promoteIdx], isDefault: true };
  }

  return out;
}

function findDefaultWatchlist(
  watchlists: readonly PortfolioWatchlist[]
): PortfolioWatchlist {
  return (
    watchlists.find((wl) => wl.isDefault) ??
    watchlists.find((wl) => wl.id === DEFAULT_WATCHLIST_ID) ??
    watchlists[0]
  );
}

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
    return dedupeSymbols(parsed);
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

function readStoredWatchlists(): PortfolioWatchlist[] {
  if (typeof window !== "undefined") {
    try {
      const raw = window.localStorage.getItem(WATCHLISTS_STORAGE_KEY);
      if (raw !== null) {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const normalized = ensureNormalizedWatchlists(
            parsed as PortfolioWatchlist[]
          );
          if (normalized.length > 0) return normalized;
        }
      }
    } catch {
      // Fall through to legacy migration
    }
  }
  return [
    {
      id: DEFAULT_WATCHLIST_ID,
      name: DEFAULT_WATCHLIST_NAME,
      symbols: readStoredPinnedSymbols(),
      isDefault: true,
    },
  ];
}

function writeStoredWatchlists(watchlists: readonly PortfolioWatchlist[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(WATCHLISTS_STORAGE_KEY, JSON.stringify(watchlists));
  } catch {
    // Ignore storage failures
  }
}

function readStoredActiveWatchlistId(
  watchlists: readonly PortfolioWatchlist[]
): string {
  const fallback = findDefaultWatchlist(watchlists).id;
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(ACTIVE_WATCHLIST_STORAGE_KEY);
    if (raw && watchlists.some((wl) => wl.id === raw)) {
      return raw;
    }
  } catch {
    // Ignore
  }
  return fallback;
}

function writeStoredActiveWatchlistId(id: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(ACTIVE_WATCHLIST_STORAGE_KEY, id);
  } catch {
    // Ignore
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

function generateWatchlistId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `wl_${Date.now().toString(36)}_${rand}`;
}

function buildUniqueCopyName(
  baseName: string,
  existing: readonly PortfolioWatchlist[]
): string {
  const existingLower = new Set(existing.map((w) => w.name.toLowerCase()));
  const suffix1 = " (Copy)";
  const candidate1 = `${baseName.slice(0, MAX_WATCHLIST_NAME_LENGTH - suffix1.length)}${suffix1}`;
  if (!existingLower.has(candidate1.toLowerCase())) return candidate1;
  for (let i = 2; i < 100; i++) {
    const suffix = ` (Copy ${i})`;
    const cand = `${baseName.slice(0, MAX_WATCHLIST_NAME_LENGTH - suffix.length)}${suffix}`;
    if (!existingLower.has(cand.toLowerCase())) return cand;
  }
  return `${baseName.slice(0, 32)}_${Date.now().toString(36).slice(-6)}`;
}

export interface UsePinnedWatchlistResult {
  watchlists: PortfolioWatchlist[];
  activeWatchlistId: string;
  activeWatchlist: PortfolioWatchlist;
  defaultWatchlist: PortfolioWatchlist;
  pinnedSymbols: string[];
  customInstruments: CustomPortfolioInstrument[];
  setActiveWatchlistId: (id: string) => void;
  isPinned: (symbol: string) => boolean;
  isInAnyWatchlist: (symbol: string) => boolean;
  getWatchlistsForSymbol: (symbol: string) => PortfolioWatchlist[];
  togglePin: (symbol: string, customMeta?: CatalogInstrument) => void;
  pinSymbol: (symbol: string, customMeta?: CatalogInstrument) => void;
  addCustomInstrument: (meta: CatalogInstrument) => void;
  restoreCore5: () => PortfolioWatchlist[];
  createWatchlist: (
    name: string,
    seedSymbols?: readonly string[]
  ) => WatchlistMutationResult;
  renameWatchlist: (id: string, nextName: string) => WatchlistMutationResult;
  duplicateWatchlist: (id: string) => WatchlistMutationResult;
  deleteWatchlist: (id: string) => WatchlistMutationResult;
  moveWatchlist: (id: string, direction: "up" | "down") => PortfolioWatchlist[];
  toggleSymbolInWatchlist: (
    watchlistId: string,
    symbol: string,
    customMeta?: CatalogInstrument
  ) => WatchlistMutationResult;
  addSymbolToWatchlist: (
    watchlistId: string,
    symbol: string,
    customMeta?: CatalogInstrument
  ) => WatchlistMutationResult;
  removeSymbolFromWatchlist: (
    watchlistId: string,
    symbol: string
  ) => PortfolioWatchlist[];
  moveSymbolInWatchlist: (
    watchlistId: string,
    symbol: string,
    direction: "up" | "down"
  ) => PortfolioWatchlist[];
  upsertIndexRule: (
    watchlistId: string,
    input: { indexId: string; mode: WatchlistRuleMode; value: number | null; preserveExclusions?: boolean }
  ) => WatchlistMutationResult;
  removeIndexRule: (watchlistId: string, indexId: string) => WatchlistMutationResult;
  convertRuleToStatic: (
    watchlistId: string,
    indexId: string,
    catalog: readonly CatalogInstrument[]
  ) => WatchlistMutationResult;
  excludeSymbolFromRule: (
    watchlistId: string,
    indexId: string,
    symbol: string
  ) => WatchlistMutationResult;
  restoreExcludedSymbol: (
    watchlistId: string,
    indexId: string,
    symbol: string
  ) => WatchlistMutationResult;
  restoreAllExcludedForRule: (
    watchlistId: string,
    indexId: string
  ) => WatchlistMutationResult;
  replaceWatchlistsSnapshot: (snapshot: readonly PortfolioWatchlist[]) => void;
  replaceFromWorkspace: (
    pinned: readonly string[] | undefined,
    custom: readonly CustomPortfolioInstrument[] | undefined,
    watchlists?: readonly PortfolioWatchlist[] | undefined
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
  const [watchlists, setWatchlists] = useState<PortfolioWatchlist[]>(() =>
    readStoredWatchlists()
  );
  const watchlistsRef = useRef(watchlists);
  watchlistsRef.current = watchlists;

  const [activeWatchlistId, setActiveWatchlistIdState] = useState<string>(() =>
    readStoredActiveWatchlistId(watchlists)
  );
  const activeIdRef = useRef(activeWatchlistId);
  activeIdRef.current = activeWatchlistId;

  const [customInstruments, setCustomInstruments] = useState<
    CustomPortfolioInstrument[]
  >(() => readStoredCustomInstruments());

  const defaultWatchlist = useMemo(
    () => findDefaultWatchlist(watchlists),
    [watchlists]
  );

  const activeWatchlist = useMemo(
    () => watchlists.find((wl) => wl.id === activeWatchlistId) ?? defaultWatchlist,
    [watchlists, activeWatchlistId, defaultWatchlist]
  );

  const pinnedSymbols = defaultWatchlist.symbols;

  useEffect(() => {
    writeStoredWatchlists(watchlists);
    writeStoredPinnedSymbols(findDefaultWatchlist(watchlists).symbols);
  }, [watchlists]);

  useEffect(() => {
    writeStoredActiveWatchlistId(activeWatchlistId);
  }, [activeWatchlistId]);

  useEffect(() => {
    writeStoredCustomInstruments(customInstruments);
  }, [customInstruments]);

  const commitWatchlists = useCallback((next: PortfolioWatchlist[]) => {
    watchlistsRef.current = next;
    setWatchlists(next);
  }, []);

  const setActiveWatchlistId = useCallback((id: string) => {
    if (watchlistsRef.current.some((wl) => wl.id === id)) {
      activeIdRef.current = id;
      setActiveWatchlistIdState(id);
    }
  }, []);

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
    (symbol: string) => {
      const clean = symbol.trim().toUpperCase();
      return findDefaultWatchlist(watchlistsRef.current).symbols.includes(clean);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [watchlists]
  );

  const isInAnyWatchlist = useCallback(
    (symbol: string) => {
      const clean = symbol.trim().toUpperCase();
      return watchlists.some((wl) => wl.symbols.includes(clean));
    },
    [watchlists]
  );

  const getWatchlistsForSymbol = useCallback(
    (symbol: string) => {
      const clean = symbol.trim().toUpperCase();
      return watchlists.filter((wl) => wl.symbols.includes(clean));
    },
    [watchlists]
  );

  const createWatchlist = useCallback(
    (name: string, seedSymbols?: readonly string[]): WatchlistMutationResult => {
      const current = watchlistsRef.current;
      if (current.length >= MAX_WATCHLISTS) {
        return {
          ok: false,
          error: `Maximum of ${MAX_WATCHLISTS} watchlists reached.`,
          watchlists: current,
        };
      }
      const cleaned = name.trim();
      if (!cleaned) {
        return {
          ok: false,
          error: "Watchlist name cannot be empty.",
          watchlists: current,
        };
      }
      if (cleaned.length > MAX_WATCHLIST_NAME_LENGTH) {
        return {
          ok: false,
          error: `Name must be at most ${MAX_WATCHLIST_NAME_LENGTH} characters.`,
          watchlists: current,
        };
      }
      if (current.some((w) => w.name.toLowerCase() === cleaned.toLowerCase())) {
        return {
          ok: false,
          error: `A watchlist named "${cleaned}" already exists.`,
          watchlists: current,
        };
      }
      const created: PortfolioWatchlist = {
        id: generateWatchlistId(),
        name: cleaned,
        symbols: seedSymbols ? dedupeSymbols(seedSymbols) : [],
        isDefault: false,
      };
      const next = [...current, created];
      commitWatchlists(next);
      return { ok: true, watchlist: created, watchlists: next };
    },
    [commitWatchlists]
  );

  const renameWatchlist = useCallback(
    (id: string, nextName: string): WatchlistMutationResult => {
      const current = watchlistsRef.current;
      const target = current.find((w) => w.id === id);
      if (!target) {
        return { ok: false, error: "Watchlist not found.", watchlists: current };
      }
      const cleaned = nextName.trim();
      if (!cleaned) {
        return {
          ok: false,
          error: "Watchlist name cannot be empty.",
          watchlists: current,
        };
      }
      if (cleaned.length > MAX_WATCHLIST_NAME_LENGTH) {
        return {
          ok: false,
          error: `Name must be at most ${MAX_WATCHLIST_NAME_LENGTH} characters.`,
          watchlists: current,
        };
      }
      if (
        current.some(
          (w) => w.id !== id && w.name.toLowerCase() === cleaned.toLowerCase()
        )
      ) {
        return {
          ok: false,
          error: `A watchlist named "${cleaned}" already exists.`,
          watchlists: current,
        };
      }
      const next = current.map((w) => (w.id === id ? { ...w, name: cleaned } : w));
      commitWatchlists(next);
      return { ok: true, watchlists: next };
    },
    [commitWatchlists]
  );

  const duplicateWatchlist = useCallback(
    (id: string): WatchlistMutationResult => {
      const current = watchlistsRef.current;
      if (current.length >= MAX_WATCHLISTS) {
        return {
          ok: false,
          error: `Maximum of ${MAX_WATCHLISTS} watchlists reached.`,
          watchlists: current,
        };
      }
      const source = current.find((w) => w.id === id);
      if (!source) {
        return { ok: false, error: "Watchlist not found.", watchlists: current };
      }
      const clonedRules = cloneWatchlistRules(source.rules);
      const copy: PortfolioWatchlist = {
        id: generateWatchlistId(),
        name: buildUniqueCopyName(source.name, current),
        symbols: [...source.symbols],
        ...(clonedRules.length > 0 ? { rules: clonedRules } : {}),
        isDefault: false,
      };
      const next = [...current, copy];
      commitWatchlists(next);
      return { ok: true, watchlist: copy, watchlists: next };
    },
    [commitWatchlists]
  );

  const deleteWatchlist = useCallback(
    (id: string): WatchlistMutationResult => {
      const current = watchlistsRef.current;
      const target = current.find((w) => w.id === id);
      if (!target) {
        return { ok: false, error: "Watchlist not found.", watchlists: current };
      }
      if (target.isDefault) {
        return {
          ok: false,
          error: "The default watchlist cannot be deleted.",
          watchlists: current,
        };
      }
      const next = current.filter((w) => w.id !== id);
      commitWatchlists(next);
      if (activeIdRef.current === id) {
        const defId = findDefaultWatchlist(next).id;
        activeIdRef.current = defId;
        setActiveWatchlistIdState(defId);
      }
      return { ok: true, watchlists: next };
    },
    [commitWatchlists]
  );

  const moveWatchlist = useCallback(
    (id: string, direction: "up" | "down"): PortfolioWatchlist[] => {
      const current = watchlistsRef.current;
      const idx = current.findIndex((w) => w.id === id);
      if (idx < 0) return current;
      const swapIdx = direction === "up" ? idx - 1 : idx + 1;
      if (swapIdx < 0 || swapIdx >= current.length) return current;
      const next = [...current];
      [next[idx], next[swapIdx]] = [next[swapIdx], next[idx]];
      commitWatchlists(next);
      return next;
    },
    [commitWatchlists]
  );

  const toggleSymbolInWatchlist = useCallback(
    (
      watchlistId: string,
      symbol: string,
      customMeta?: CatalogInstrument
    ): WatchlistMutationResult => {
      const clean = symbol.trim().toUpperCase();
      const current = watchlistsRef.current;
      if (!clean) return { ok: false, error: "Invalid symbol.", watchlists: current };
      const target = current.find((w) => w.id === watchlistId);
      if (!target) {
        return { ok: false, error: "Watchlist not found.", watchlists: current };
      }
      if (customMeta && customMeta.curated === false) {
        addCustomInstrument(customMeta);
      }
      const exists = target.symbols.includes(clean);
      if (!exists && target.symbols.length >= MAX_WATCHLIST_SYMBOLS) {
        return {
          ok: false,
          error: `Watchlist "${target.name}" is full (${MAX_WATCHLIST_SYMBOLS} symbols max).`,
          watchlists: current,
        };
      }
      const next = current.map((w) =>
        w.id === watchlistId
          ? {
              ...w,
              symbols: exists
                ? w.symbols.filter((s) => s !== clean)
                : [...w.symbols, clean],
            }
          : w
      );
      commitWatchlists(next);
      return { ok: true, watchlists: next };
    },
    [addCustomInstrument, commitWatchlists]
  );

  const addSymbolToWatchlist = useCallback(
    (
      watchlistId: string,
      symbol: string,
      customMeta?: CatalogInstrument
    ): WatchlistMutationResult => {
      const clean = symbol.trim().toUpperCase();
      const current = watchlistsRef.current;
      if (!clean) return { ok: false, error: "Invalid symbol.", watchlists: current };
      const target = current.find((w) => w.id === watchlistId);
      if (!target) {
        return { ok: false, error: "Watchlist not found.", watchlists: current };
      }
      if (customMeta && customMeta.curated === false) {
        addCustomInstrument(customMeta);
      }
      if (target.symbols.includes(clean)) {
        return { ok: true, watchlists: current };
      }
      if (target.symbols.length >= MAX_WATCHLIST_SYMBOLS) {
        return {
          ok: false,
          error: `Watchlist "${target.name}" is full (${MAX_WATCHLIST_SYMBOLS} symbols max).`,
          watchlists: current,
        };
      }
      const next = current.map((w) =>
        w.id === watchlistId ? { ...w, symbols: [...w.symbols, clean] } : w
      );
      commitWatchlists(next);
      return { ok: true, watchlists: next };
    },
    [addCustomInstrument, commitWatchlists]
  );

  const removeSymbolFromWatchlist = useCallback(
    (watchlistId: string, symbol: string): PortfolioWatchlist[] => {
      const clean = symbol.trim().toUpperCase();
      const current = watchlistsRef.current;
      const next = current.map((w) =>
        w.id === watchlistId
          ? { ...w, symbols: w.symbols.filter((s) => s !== clean) }
          : w
      );
      commitWatchlists(next);
      return next;
    },
    [commitWatchlists]
  );

  const moveSymbolInWatchlist = useCallback(
    (
      watchlistId: string,
      symbol: string,
      direction: "up" | "down"
    ): PortfolioWatchlist[] => {
      const clean = symbol.trim().toUpperCase();
      const current = watchlistsRef.current;
      const target = current.find((w) => w.id === watchlistId);
      if (!target) return current;
      const idx = target.symbols.indexOf(clean);
      if (idx < 0) return current;
      const swapIdx = direction === "up" ? idx - 1 : idx + 1;
      if (swapIdx < 0 || swapIdx >= target.symbols.length) return current;
      const nextSyms = [...target.symbols];
      [nextSyms[idx], nextSyms[swapIdx]] = [nextSyms[swapIdx], nextSyms[idx]];
      const next = current.map((w) =>
        w.id === watchlistId ? { ...w, symbols: nextSyms } : w
      );
      commitWatchlists(next);
      return next;
    },
    [commitWatchlists]
  );

  const togglePin = useCallback(
    (symbol: string, customMeta?: CatalogInstrument) => {
      const defId = findDefaultWatchlist(watchlistsRef.current).id;
      toggleSymbolInWatchlist(defId, symbol, customMeta);
    },
    [toggleSymbolInWatchlist]
  );

  const pinSymbol = useCallback(
    (symbol: string, customMeta?: CatalogInstrument) => {
      const defId = findDefaultWatchlist(watchlistsRef.current).id;
      addSymbolToWatchlist(defId, symbol, customMeta);
    },
    [addSymbolToWatchlist]
  );

  const restoreCore5 = useCallback((): PortfolioWatchlist[] => {
    const current = watchlistsRef.current;
    const defId = findDefaultWatchlist(current).id;
    const next = current.map((w) => {
      if (w.id !== defId) return w;
      const syms = [...w.symbols];
      for (const core of CORE_5_SYMBOLS) {
        if (!syms.includes(core)) {
          syms.unshift(core);
        }
      }
      return { ...w, symbols: dedupeSymbols(syms) };
    });
    commitWatchlists(next);
    return next;
  }, [commitWatchlists]);

  const replaceFromWorkspace = useCallback(
    (
      pinned: readonly string[] | undefined,
      custom: readonly CustomPortfolioInstrument[] | undefined,
      incomingWatchlists?: readonly PortfolioWatchlist[] | undefined
    ) => {
      if (incomingWatchlists && incomingWatchlists.length > 0) {
        const normalized = ensureNormalizedWatchlists(incomingWatchlists);
        commitWatchlists(normalized);
        if (!normalized.some((wl) => wl.id === activeIdRef.current)) {
          const defId = findDefaultWatchlist(normalized).id;
          activeIdRef.current = defId;
          setActiveWatchlistIdState(defId);
        }
      } else if (pinned !== undefined) {
        const deduped = dedupeSymbols(pinned);
        const current = watchlistsRef.current;
        const defId = findDefaultWatchlist(current).id;
        const next = current.map((w) =>
          w.id === defId ? { ...w, symbols: deduped } : w
        );
        commitWatchlists(next);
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
    [commitWatchlists]
  );

  const upsertIndexRule = useCallback(
    (
      watchlistId: string,
      input: {
        indexId: string;
        mode: WatchlistRuleMode;
        value: number | null;
        preserveExclusions?: boolean;
      }
    ): WatchlistMutationResult => {
      const current = watchlistsRef.current;
      const target = current.find((w) => w.id === watchlistId);
      if (!target) {
        return { ok: false, error: "Watchlist not found.", watchlists: current };
      }
      const key = input.indexId.trim().toUpperCase();
      const existingRules = cloneWatchlistRules(target.rules);
      const existingIdx = existingRules.findIndex((r) => r.indexId === key);
      if (existingIdx < 0 && existingRules.length >= MAX_WATCHLIST_RULES) {
        return {
          ok: false,
          error: `Maximum of ${MAX_WATCHLIST_RULES} live rules per watchlist reached.`,
          watchlists: current,
        };
      }
      const preservedExclusions =
        input.preserveExclusions && existingIdx >= 0
          ? existingRules[existingIdx].excludedSymbols
          : [];
      const normalized = normalizeWatchlistRule({
        indexId: key,
        mode: input.mode,
        value: input.mode === "all" ? null : input.value,
        excludedSymbols: preservedExclusions,
      });
      if (!normalized) {
        return { ok: false, error: "Invalid rule configuration.", watchlists: current };
      }
      const nextRules =
        existingIdx >= 0
          ? existingRules.map((r, i) => (i === existingIdx ? normalized : r))
          : [...existingRules, normalized];
      const next = current.map((w) =>
        w.id === watchlistId ? { ...w, rules: nextRules } : w
      );
      commitWatchlists(next);
      return {
        ok: true,
        watchlist: next.find((w) => w.id === watchlistId),
        watchlists: next,
      };
    },
    [commitWatchlists]
  );

  const removeIndexRule = useCallback(
    (watchlistId: string, indexId: string): WatchlistMutationResult => {
      const current = watchlistsRef.current;
      const key = indexId.trim().toUpperCase();
      const target = current.find((w) => w.id === watchlistId);
      if (!target) {
        return { ok: false, error: "Watchlist not found.", watchlists: current };
      }
      const nextRules = cloneWatchlistRules(target.rules).filter((r) => r.indexId !== key);
      const next = current.map((w) => {
        if (w.id !== watchlistId) return w;
        const rest: PortfolioWatchlist = {
          id: w.id,
          name: w.name,
          symbols: w.symbols,
          isDefault: w.isDefault,
        };
        return nextRules.length > 0 ? { ...rest, rules: nextRules } : rest;
      });
      commitWatchlists(next);
      return {
        ok: true,
        watchlist: next.find((w) => w.id === watchlistId),
        watchlists: next,
      };
    },
    [commitWatchlists]
  );

  const convertRuleToStatic = useCallback(
    (
      watchlistId: string,
      indexId: string,
      catalog: readonly CatalogInstrument[]
    ): WatchlistMutationResult => {
      const current = watchlistsRef.current;
      const key = indexId.trim().toUpperCase();
      const target = current.find((w) => w.id === watchlistId);
      if (!target) {
        return { ok: false, error: "Watchlist not found.", watchlists: current };
      }
      const existingRules = cloneWatchlistRules(target.rules);
      const rule = existingRules.find((r) => r.indexId === key);
      if (!rule) {
        return { ok: false, error: "Rule not found.", watchlists: current };
      }
      const resolved = resolveRuleSymbols(rule, catalog);
      const mergedSymbols = dedupeSymbols([...target.symbols, ...resolved]);
      const nextRules = existingRules.filter((r) => r.indexId !== key);
      const next = current.map((w) => {
        if (w.id !== watchlistId) return w;
        const rest: PortfolioWatchlist = {
          id: w.id,
          name: w.name,
          symbols: mergedSymbols,
          isDefault: w.isDefault,
        };
        return nextRules.length > 0 ? { ...rest, rules: nextRules } : rest;
      });
      commitWatchlists(next);
      return {
        ok: true,
        watchlist: next.find((w) => w.id === watchlistId),
        watchlists: next,
      };
    },
    [commitWatchlists]
  );

  const excludeSymbolFromRule = useCallback(
    (watchlistId: string, indexId: string, symbol: string): WatchlistMutationResult => {
      const current = watchlistsRef.current;
      const key = indexId.trim().toUpperCase();
      const sym = symbol.trim().toUpperCase();
      const target = current.find((w) => w.id === watchlistId);
      if (!target || !sym) {
        return { ok: false, error: "Watchlist or symbol not found.", watchlists: current };
      }
      const existingRules = cloneWatchlistRules(target.rules);
      const idx = existingRules.findIndex((r) => r.indexId === key);
      if (idx < 0) {
        return { ok: false, error: "Rule not found.", watchlists: current };
      }
      const rule = existingRules[idx];
      if (!rule.excludedSymbols.includes(sym)) {
        if (rule.excludedSymbols.length >= MAX_WATCHLIST_RULE_EXCLUSIONS) {
          return {
            ok: false,
            error: `Maximum of ${MAX_WATCHLIST_RULE_EXCLUSIONS} exclusions reached for ${key}.`,
            watchlists: current,
          };
        }
        existingRules[idx] = {
          ...rule,
          excludedSymbols: [...rule.excludedSymbols, sym],
        };
      }
      const next = current.map((w) =>
        w.id === watchlistId ? { ...w, rules: existingRules } : w
      );
      commitWatchlists(next);
      return {
        ok: true,
        watchlist: next.find((w) => w.id === watchlistId),
        watchlists: next,
      };
    },
    [commitWatchlists]
  );

  const restoreExcludedSymbol = useCallback(
    (watchlistId: string, indexId: string, symbol: string): WatchlistMutationResult => {
      const current = watchlistsRef.current;
      const key = indexId.trim().toUpperCase();
      const sym = symbol.trim().toUpperCase();
      const target = current.find((w) => w.id === watchlistId);
      if (!target) {
        return { ok: false, error: "Watchlist not found.", watchlists: current };
      }
      const nextRules = cloneWatchlistRules(target.rules).map((r) =>
        r.indexId === key
          ? { ...r, excludedSymbols: r.excludedSymbols.filter((x) => x !== sym) }
          : r
      );
      const next = current.map((w) =>
        w.id === watchlistId ? { ...w, rules: nextRules } : w
      );
      commitWatchlists(next);
      return {
        ok: true,
        watchlist: next.find((w) => w.id === watchlistId),
        watchlists: next,
      };
    },
    [commitWatchlists]
  );

  const restoreAllExcludedForRule = useCallback(
    (watchlistId: string, indexId: string): WatchlistMutationResult => {
      const current = watchlistsRef.current;
      const key = indexId.trim().toUpperCase();
      const target = current.find((w) => w.id === watchlistId);
      if (!target) {
        return { ok: false, error: "Watchlist not found.", watchlists: current };
      }
      const nextRules = cloneWatchlistRules(target.rules).map((r) =>
        r.indexId === key ? { ...r, excludedSymbols: [] } : r
      );
      const next = current.map((w) =>
        w.id === watchlistId ? { ...w, rules: nextRules } : w
      );
      commitWatchlists(next);
      return {
        ok: true,
        watchlist: next.find((w) => w.id === watchlistId),
        watchlists: next,
      };
    },
    [commitWatchlists]
  );

  const replaceWatchlistsSnapshot = useCallback(
    (snapshot: readonly PortfolioWatchlist[]) => {
      const normalized = ensureNormalizedWatchlists(snapshot);
      commitWatchlists(normalized);
      if (!normalized.some((wl) => wl.id === activeIdRef.current)) {
        const defId = findDefaultWatchlist(normalized).id;
        activeIdRef.current = defId;
        setActiveWatchlistIdState(defId);
      }
    },
    [commitWatchlists]
  );

  return useMemo(
    () => ({
      watchlists,
      activeWatchlistId: activeWatchlist.id,
      activeWatchlist,
      defaultWatchlist,
      pinnedSymbols,
      customInstruments,
      setActiveWatchlistId,
      isPinned,
      isInAnyWatchlist,
      getWatchlistsForSymbol,
      togglePin,
      pinSymbol,
      addCustomInstrument,
      restoreCore5,
      createWatchlist,
      renameWatchlist,
      duplicateWatchlist,
      deleteWatchlist,
      moveWatchlist,
      toggleSymbolInWatchlist,
      addSymbolToWatchlist,
      removeSymbolFromWatchlist,
      moveSymbolInWatchlist,
      upsertIndexRule,
      removeIndexRule,
      convertRuleToStatic,
      excludeSymbolFromRule,
      restoreExcludedSymbol,
      restoreAllExcludedForRule,
      replaceWatchlistsSnapshot,
      replaceFromWorkspace,
    }),
    [
      watchlists,
      activeWatchlist,
      defaultWatchlist,
      pinnedSymbols,
      customInstruments,
      setActiveWatchlistId,
      isPinned,
      isInAnyWatchlist,
      getWatchlistsForSymbol,
      togglePin,
      pinSymbol,
      addCustomInstrument,
      restoreCore5,
      createWatchlist,
      renameWatchlist,
      duplicateWatchlist,
      deleteWatchlist,
      moveWatchlist,
      toggleSymbolInWatchlist,
      addSymbolToWatchlist,
      removeSymbolFromWatchlist,
      moveSymbolInWatchlist,
      upsertIndexRule,
      removeIndexRule,
      convertRuleToStatic,
      excludeSymbolFromRule,
      restoreExcludedSymbol,
      restoreAllExcludedForRule,
      replaceWatchlistsSnapshot,
      replaceFromWorkspace,
    ]
  );
}
