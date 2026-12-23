import type { CatalogInstrument } from "../types/market";
import {
  MAX_WATCHLIST_RULES,
  MAX_WATCHLIST_RULE_EXCLUSIONS,
  MAX_WATCHLIST_SYMBOLS,
  type PortfolioWatchlist,
  type WatchlistIndexRule,
  type WatchlistRuleMode,
} from "../types/portfolio";

const DYNAMIC_SYMBOL_RE = /^[A-Z0-9^=._-]{1,24}$/;
const INDEX_ID_RE = /^[A-Z0-9_-]{1,32}$/;

export interface RankedIndexConstituent {
  instrument: CatalogInstrument;
  rank: number; // 1-based rank within the index
}

export interface RankedIndexResult {
  indexId: string;
  ranked: RankedIndexConstituent[];
  hasMarketCapData: boolean;
  totalCount: number;
}

export interface ResolvedWatchlistMembership {
  /** Deduplicated union of manual symbols + active rule-resolved symbols (capped at MAX_WATCHLIST_SYMBOLS). */
  resolvedSymbols: string[];
  /** Symbols explicitly stored in watchlist.symbols. */
  manualSet: Set<string>;
  /** For each symbol matched by a live rule (and not excluded), the matching rule. */
  ruleSourceBySymbol: Map<string, WatchlistIndexRule>;
  /** Resolved non-excluded count contributed by each rule indexId. */
  ruleResolvedCounts: Map<string, number>;
}

/**
 * Compute how many constituents a live preset selects using Math.ceil rounding.
 */
export function computePresetCount(
  total: number,
  mode: WatchlistRuleMode,
  value: number | null
): number {
  if (total <= 0) return 0;
  if (mode === "all") return total;
  if (value === null || !Number.isFinite(value) || value <= 0) return 0;
  if (mode === "top_n") {
    return Math.min(total, Math.max(1, Math.floor(value)));
  }
  return Math.min(total, Math.max(1, Math.ceil((total * value) / 100)));
}

/**
 * Normalize and deduplicate a single WatchlistIndexRule. Returns null if invalid.
 */
export function normalizeWatchlistRule(raw: WatchlistIndexRule): WatchlistIndexRule | null {
  const indexId = raw.indexId.trim().toUpperCase();
  if (!indexId || !INDEX_ID_RE.test(indexId)) return null;

  let mode: WatchlistRuleMode;
  let value: number | null = null;
  if (raw.mode === "all") {
    mode = "all";
    value = null;
  } else if (raw.mode === "top_pct") {
    if (raw.value === null || !Number.isFinite(raw.value)) return null;
    const clamped = Math.round(raw.value);
    if (clamped < 1 || clamped > 100) return null;
    mode = "top_pct";
    value = clamped;
  } else if (raw.mode === "top_n") {
    if (raw.value === null || !Number.isFinite(raw.value)) return null;
    const clamped = Math.round(raw.value);
    if (clamped < 1 || clamped > MAX_WATCHLIST_SYMBOLS) return null;
    mode = "top_n";
    value = clamped;
  } else {
    return null;
  }

  const seen = new Set<string>();
  const excludedSymbols: string[] = [];
  for (const rawSym of raw.excludedSymbols ?? []) {
    if (typeof rawSym !== "string") continue;
    const sym = rawSym.trim().toUpperCase();
    if (!sym || sym.includes("..") || !DYNAMIC_SYMBOL_RE.test(sym) || seen.has(sym)) continue;
    seen.add(sym);
    excludedSymbols.push(sym);
    if (excludedSymbols.length >= MAX_WATCHLIST_RULE_EXCLUSIONS) break;
  }

  return { indexId, mode, value, excludedSymbols };
}

/**
 * Normalize an array of watchlist rules ensuring unique indexId per watchlist.
 */
export function normalizeWatchlistRules(
  rules: readonly WatchlistIndexRule[] | undefined
): WatchlistIndexRule[] {
  if (!rules || rules.length === 0) return [];
  const seen = new Set<string>();
  const out: WatchlistIndexRule[] = [];
  for (const raw of rules) {
    const clean = normalizeWatchlistRule(raw);
    if (!clean || seen.has(clean.indexId)) continue;
    seen.add(clean.indexId);
    out.push(clean);
    if (out.length >= MAX_WATCHLIST_RULES) break;
  }
  return out;
}

/**
 * Deep-clone a watchlist's rules array.
 */
export function cloneWatchlistRules(
  rules: readonly WatchlistIndexRule[] | undefined
): WatchlistIndexRule[] {
  if (!rules || rules.length === 0) return [];
  return rules.map((r) => ({
    indexId: r.indexId,
    mode: r.mode,
    value: r.value,
    excludedSymbols: [...r.excludedSymbols],
  }));
}

/**
 * Return constituents of `indexId` sorted by market_cap descending (nulls last, alpha tie-break).
 * Dual-class tickers are kept and ranked individually.
 */
export function rankIndexConstituents(
  catalog: readonly CatalogInstrument[],
  indexId: string
): RankedIndexResult {
  const key = indexId.trim().toUpperCase();
  const members = catalog.filter(
    (item) =>
      item.group === "stocks" &&
      Array.isArray(item.indices) &&
      item.indices.some((idx) => idx.trim().toUpperCase() === key)
  );
  const hasMarketCapData = members.some(
    (m) => typeof m.market_cap === "number" && Number.isFinite(m.market_cap) && m.market_cap > 0
  );

  const sorted = [...members].sort((a, b) => {
    const am =
      typeof a.market_cap === "number" && Number.isFinite(a.market_cap) && a.market_cap >= 0
        ? a.market_cap
        : -1;
    const bm =
      typeof b.market_cap === "number" && Number.isFinite(b.market_cap) && b.market_cap >= 0
        ? b.market_cap
        : -1;
    if (am !== bm) return bm - am;
    return a.symbol.localeCompare(b.symbol);
  });

  return {
    indexId: key,
    ranked: sorted.map((instrument, idx) => ({ instrument, rank: idx + 1 })),
    hasMarketCapData,
    totalCount: sorted.length,
  };
}

/**
 * Format a concise rule label without the index prefix (e.g. "All", "Top 5", "Top 25%").
 */
export function formatWatchlistRuleShortLabel(
  rule: Pick<WatchlistIndexRule, "mode" | "value">
): string {
  if (rule.mode === "all") return "All";
  if (rule.mode === "top_n") return `Top ${rule.value ?? 0}`;
  return `Top ${rule.value ?? 0}%`;
}

/**
 * Format a filesystem/CSV-safe slug for a WatchlistIndexRule (e.g. "all", "top_5", "top_25pct").
 */
export function formatWatchlistRuleFilenameTag(
  rule: Pick<WatchlistIndexRule, "mode" | "value" | "excludedSymbols">
): string {
  const base =
    rule.mode === "all"
      ? "all"
      : rule.mode === "top_n"
        ? `top_${rule.value ?? 0}`
        : `top_${rule.value ?? 0}pct`;
  const exclCount = rule.excludedSymbols?.length ?? 0;
  return exclCount > 0 ? `${base}_excl${exclCount}` : base;
}

/**
 * Format a human-readable compact label for a WatchlistIndexRule.
 */
export function formatWatchlistRuleLabel(
  rule: WatchlistIndexRule,
  indexTotalCount?: number
): string {
  if (rule.mode === "all") {
    return indexTotalCount !== undefined
      ? `${rule.indexId} · All (${indexTotalCount})`
      : `${rule.indexId} · All`;
  }
  if (rule.mode === "top_n") {
    return `${rule.indexId} · Top ${rule.value ?? 0}`;
  }
  if (indexTotalCount !== undefined && rule.value !== null) {
    return `${rule.indexId} · Top ${rule.value}% (${computePresetCount(
      indexTotalCount,
      "top_pct",
      rule.value
    )})`;
  }
  return `${rule.indexId} · Top ${rule.value ?? 0}%`;
}

/**
 * Resolve a watchlist's full effective symbol membership combining manual symbols and live rules.
 * Unavailable feeds are NOT stripped here — callers filter/disable them when calculating pooled PnL.
 */
export function resolveWatchlistMembership(
  watchlist: PortfolioWatchlist,
  catalog: readonly CatalogInstrument[],
  rankedCache?: Map<string, RankedIndexResult>
): ResolvedWatchlistMembership {
  const manualSet = new Set<string>();
  const resolvedSet = new Set<string>();
  const resolvedSymbols: string[] = [];
  const ruleSourceBySymbol = new Map<string, WatchlistIndexRule>();
  const ruleResolvedCounts = new Map<string, number>();

  for (const rawSym of watchlist.symbols) {
    const sym = rawSym.trim().toUpperCase();
    if (!sym || manualSet.has(sym)) continue;
    manualSet.add(sym);
    if (!resolvedSet.has(sym) && resolvedSymbols.length < MAX_WATCHLIST_SYMBOLS) {
      resolvedSet.add(sym);
      resolvedSymbols.push(sym);
    }
  }

  const rules = watchlist.rules ?? [];
  for (const rule of rules) {
    const key = rule.indexId.trim().toUpperCase();
    let rankedResult = rankedCache?.get(key);
    if (!rankedResult) {
      rankedResult = rankIndexConstituents(catalog, key);
      rankedCache?.set(key, rankedResult);
    }
    const excludedSet = new Set(rule.excludedSymbols.map((s) => s.trim().toUpperCase()));
    // If market_cap data is missing for an index, only "all" is safe to resolve.
    const count =
      !rankedResult.hasMarketCapData && rule.mode !== "all"
        ? 0
        : computePresetCount(rankedResult.totalCount, rule.mode, rule.value);

    let contributed = 0;
    for (let i = 0; i < count && i < rankedResult.ranked.length; i++) {
      const sym = rankedResult.ranked[i].instrument.symbol.toUpperCase();
      if (excludedSet.has(sym)) continue;
      contributed++;
      if (!ruleSourceBySymbol.has(sym)) {
        ruleSourceBySymbol.set(sym, rule);
      }
      if (!resolvedSet.has(sym) && resolvedSymbols.length < MAX_WATCHLIST_SYMBOLS) {
        resolvedSet.add(sym);
        resolvedSymbols.push(sym);
      }
    }
    ruleResolvedCounts.set(key, contributed);
  }

  return {
    resolvedSymbols,
    manualSet,
    ruleSourceBySymbol,
    ruleResolvedCounts,
  };
}

/**
 * Convenience helper to compute the resolved symbols for every watchlist using a shared index rank cache.
 */
export function resolveAllWatchlists(
  watchlists: readonly PortfolioWatchlist[],
  catalog: readonly CatalogInstrument[]
): Map<string, ResolvedWatchlistMembership> {
  const rankedCache = new Map<string, RankedIndexResult>();
  const out = new Map<string, ResolvedWatchlistMembership>();
  for (const wl of watchlists) {
    out.set(wl.id, resolveWatchlistMembership(wl, catalog, rankedCache));
  }
  return out;
}

/**
 * Helper to resolve symbols for a single rule directly (e.g. for "Convert to static").
 */
export function resolveRuleSymbols(
  rule: WatchlistIndexRule,
  catalog: readonly CatalogInstrument[]
): string[] {
  const ranked = rankIndexConstituents(catalog, rule.indexId);
  if (!ranked.hasMarketCapData && rule.mode !== "all") return [];
  const excludedSet = new Set(rule.excludedSymbols.map((s) => s.trim().toUpperCase()));
  const count = computePresetCount(ranked.totalCount, rule.mode, rule.value);
  const out: string[] = [];
  for (let i = 0; i < count && i < ranked.ranked.length; i++) {
    const sym = ranked.ranked[i].instrument.symbol.toUpperCase();
    if (!excludedSet.has(sym)) {
      out.push(sym);
    }
  }
  return out;
}
