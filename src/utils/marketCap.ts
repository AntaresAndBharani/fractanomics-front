import type { CatalogInstrument } from "../types/market";
import { buildConstituentsByIndex, buildIndexSelectGroups } from "./stockIndices";
import { computePresetCount, rankIndexConstituents } from "./watchlistRules";

export type MarketCapTier =
  | "all"
  | "mega"
  | "large"
  | "mid"
  | "small"
  | "gte_100b"
  | "gte_50b"
  | "gte_10b";

export const MARKET_CAP_TIER_OPTIONS: {
  tiers: ReadonlyArray<{ value: Exclude<MarketCapTier, "all">; label: string }>;
  thresholds: ReadonlyArray<{ value: Exclude<MarketCapTier, "all">; label: string }>;
} = {
  tiers: [
    { value: "mega", label: "Mega (≥ $200B)" },
    { value: "large", label: "Large ($10B–$200B)" },
    { value: "mid", label: "Mid ($2B–$10B)" },
    { value: "small", label: "Small (< $2B)" },
  ],
  thresholds: [
    { value: "gte_100b", label: "≥ $100B" },
    { value: "gte_50b", label: "≥ $50B" },
    { value: "gte_10b", label: "≥ $10B" },
  ],
};

export const INDEX_TOP_PCT_OPTIONS = [1, 3, 5, 10, 25] as const;
export type IndexTopPct = (typeof INDEX_TOP_PCT_OPTIONS)[number];
export type IndexTopPctFilter = "all" | IndexTopPct;

/**
 * Static reference FX rates to convert native market cap values to approximate USD.
 * Used for cross-index sorting, tier filtering, and display normalization without
 * requiring extra upstream FX requests.
 */
export const USD_FX_RATES: Readonly<Record<string, number>> = {
  USD: 1,
  EUR: 1.08,
  GBP: 1.27,
  JPY: 0.0065,
  HKD: 0.1285,
  CNY: 0.138,
  AUD: 0.65,
  CAD: 0.72,
  CHF: 1.13,
  KRW: 0.00072,
  TWD: 0.031,
  SGD: 0.75,
  SEK: 0.095,
  NOK: 0.092,
  DKK: 0.145,
  INR: 0.0118,
  BRL: 0.17,
  MXN: 0.05,
  ZAR: 0.055,
  GBX: 0.0127,
  USX: 0.01,
};

function normalizeCurrency(currency?: string | null): string {
  const clean = (currency ?? "USD").trim().toUpperCase();
  return clean || "USD";
}

/**
 * Convert a native-currency market cap value to approximate USD.
 * Returns null if the value is invalid/non-positive or the currency is unknown.
 */
export function toUsdMarketCap(
  marketCap: number | null | undefined,
  currency?: string | null
): number | null {
  if (typeof marketCap !== "number" || !Number.isFinite(marketCap) || marketCap <= 0) {
    return null;
  }
  const ccy = normalizeCurrency(currency);
  const rate = USD_FX_RATES[ccy];
  if (typeof rate !== "number" || !Number.isFinite(rate) || rate <= 0) {
    return null;
  }
  return marketCap * rate;
}

/**
 * Format a market cap value compactly (e.g. "$5.00T", "$273B", "41.9T JPY").
 */
export function formatCompactMarketCap(
  value: number | null | undefined,
  currency = "USD"
): string {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return "—";
  }
  const ccy = normalizeCurrency(currency);
  let scaled = value;
  let suffix = "";
  if (value >= 1e12) {
    scaled = value / 1e12;
    suffix = "T";
  } else if (value >= 1e9) {
    scaled = value / 1e9;
    suffix = "B";
  } else if (value >= 1e6) {
    scaled = value / 1e6;
    suffix = "M";
  } else if (value >= 1e3) {
    scaled = value / 1e3;
    suffix = "K";
  } else {
    const intText = String(Math.round(value));
    return ccy === "USD" ? `$${intText}` : `${intText} ${ccy}`;
  }
  const decimals = scaled < 10 ? 2 : scaled < 100 ? 1 : 0;
  const text = `${scaled.toFixed(decimals)}${suffix}`;
  return ccy === "USD" ? `$${text}` : `${text} ${ccy}`;
}

export interface MarketCapDisplay {
  text: string;
  tooltip: string | null;
  usdValue: number | null;
}

/**
 * Format a market cap for table/card display using USD-equivalent values
 * with native-currency tooltips for non-USD listings.
 */
export function formatMarketCapDisplay(
  marketCap: number | null | undefined,
  currency?: string | null
): MarketCapDisplay {
  if (typeof marketCap !== "number" || !Number.isFinite(marketCap) || marketCap <= 0) {
    return { text: "—", tooltip: null, usdValue: null };
  }
  const ccy = normalizeCurrency(currency);
  if (ccy === "USD") {
    return {
      text: formatCompactMarketCap(marketCap, "USD"),
      tooltip: null,
      usdValue: marketCap,
    };
  }
  const usd = toUsdMarketCap(marketCap, ccy);
  if (usd !== null) {
    return {
      text: `~${formatCompactMarketCap(usd, "USD")}`,
      tooltip: `Native: ${formatCompactMarketCap(marketCap, ccy)} (approx. USD)`,
      usdValue: usd,
    };
  }
  return {
    text: formatCompactMarketCap(marketCap, ccy),
    tooltip: "Native currency (USD rate unavailable)",
    usdValue: null,
  };
}

/**
 * Test whether a USD-equivalent market cap satisfies the selected tier filter.
 */
export function matchesMarketCapTier(
  usdMarketCap: number | null,
  tier: MarketCapTier
): boolean {
  if (tier === "all") return true;
  if (typeof usdMarketCap !== "number" || !Number.isFinite(usdMarketCap) || usdMarketCap <= 0) {
    return false;
  }
  switch (tier) {
    case "mega":
      return usdMarketCap >= 200e9;
    case "large":
      return usdMarketCap >= 10e9 && usdMarketCap < 200e9;
    case "mid":
      return usdMarketCap >= 2e9 && usdMarketCap < 10e9;
    case "small":
      return usdMarketCap < 2e9;
    case "gte_100b":
      return usdMarketCap >= 100e9;
    case "gte_50b":
      return usdMarketCap >= 50e9;
    case "gte_10b":
      return usdMarketCap >= 10e9;
  }
}

export interface IndexSummaryMeta {
  indexId: string;
  label: string;
  country: string;
  totalCount: number;
  hasMarketCapData: boolean;
  rankBySymbol: Map<string, number>;
}

export interface IndexRankLookup {
  indices: IndexSummaryMeta[];
  byId: Map<string, IndexSummaryMeta>;
  hasAnyMarketCapData: boolean;
}

/**
 * Build full-universe index rankings from the curated catalog so Top % cutoffs
 * match Terminal Live Rules and Watchlist Strategy Stats exactly.
 */
export function buildIndexRankLookup(
  catalog: readonly CatalogInstrument[]
): IndexRankLookup {
  const constituentsByIndex = buildConstituentsByIndex(catalog);
  const groups = buildIndexSelectGroups(constituentsByIndex);
  const indices: IndexSummaryMeta[] = [];
  const byId = new Map<string, IndexSummaryMeta>();
  let hasAnyMarketCapData = false;

  for (const grp of groups) {
    for (const opt of grp.options) {
      const indexId = opt.symbol.trim().toUpperCase();
      const ranked = rankIndexConstituents(catalog, indexId);
      const rankBySymbol = new Map<string, number>();
      for (const entry of ranked.ranked) {
        rankBySymbol.set(entry.instrument.symbol.trim().toUpperCase(), entry.rank);
      }
      if (ranked.hasMarketCapData) {
        hasAnyMarketCapData = true;
      }
      const meta: IndexSummaryMeta = {
        indexId,
        label: opt.label,
        country: grp.country,
        totalCount: ranked.totalCount,
        hasMarketCapData: ranked.hasMarketCapData,
        rankBySymbol,
      };
      indices.push(meta);
      byId.set(indexId, meta);
    }
  }

  return { indices, byId, hasAnyMarketCapData };
}

/**
 * Compute how many constituents qualify for a Top % filter using canonical Math.ceil rounding.
 */
export function getIndexTopCutoff(
  totalCount: number,
  topPct: IndexTopPctFilter
): number {
  if (totalCount <= 0) return 0;
  if (topPct === "all") return totalCount;
  return computePresetCount(totalCount, "top_pct", topPct);
}

/**
 * Check whether an entry qualifies for the active Top % filter.
 * Non-index assets (e.g. Crypto, ETFs, Crypto ETFs, Commodities, Global Indices)
 * pass through unless scoped to a specific stock index (`index:<IDX>`).
 * When scoped to a specific index, checks only that index.
 * Otherwise matches if a constituent stock qualifies in at least one index.
 */
export function matchesIndexTopPct(
  symbol: string,
  itemIndices: readonly string[],
  topPct: IndexTopPctFilter,
  scope: string,
  lookup: IndexRankLookup
): boolean {
  if (topPct === "all") return true;
  const isIndexScoped = scope.startsWith("index:");
  const normalizedItemIndices = itemIndices
    .map((idx) => idx.trim().toUpperCase())
    .filter((idx) => idx.length > 0);
  if (normalizedItemIndices.length === 0) {
    return !isIndexScoped;
  }
  const sym = symbol.trim().toUpperCase();
  const targetIndices = isIndexScoped
    ? [scope.slice(6).trim().toUpperCase()]
    : normalizedItemIndices;

  for (const idx of targetIndices) {
    const meta = lookup.byId.get(idx);
    if (!meta || !meta.hasMarketCapData) continue;
    const rank = meta.rankBySymbol.get(sym);
    if (rank === undefined) continue;
    const cutoff = getIndexTopCutoff(meta.totalCount, topPct);
    if (rank <= cutoff) return true;
  }
  return false;
}

export interface EntryIndexRankBadge {
  indexId: string;
  rank: number;
  totalCount: number;
  tooltip: string;
}

/**
 * Resolve the primary index rank badge and full multi-index tooltip for an entry row.
 */
export function resolveEntryIndexRank(
  symbol: string,
  itemIndices: readonly string[],
  scope: string,
  topPct: IndexTopPctFilter,
  lookup: IndexRankLookup
): EntryIndexRankBadge | null {
  const sym = symbol.trim().toUpperCase();
  const normalizedIndices: string[] = [];
  const seen = new Set<string>();
  for (const raw of itemIndices) {
    const idx = raw.trim().toUpperCase();
    if (!idx || seen.has(idx)) continue;
    seen.add(idx);
    normalizedIndices.push(idx);
  }
  if (normalizedIndices.length === 0) return null;

  const rankedEntries: Array<{ indexId: string; rank: number; totalCount: number }> = [];
  for (const idx of normalizedIndices) {
    const meta = lookup.byId.get(idx);
    if (!meta || !meta.hasMarketCapData) continue;
    const rank = meta.rankBySymbol.get(sym);
    if (rank === undefined) continue;
    rankedEntries.push({ indexId: idx, rank, totalCount: meta.totalCount });
  }
  if (rankedEntries.length === 0) return null;

  let chosen = rankedEntries[0];
  if (scope.startsWith("index:")) {
    const scopedIdx = scope.slice(6).trim().toUpperCase();
    const scopedMatch = rankedEntries.find((r) => r.indexId === scopedIdx);
    if (scopedMatch) {
      chosen = scopedMatch;
    }
  } else if (topPct !== "all") {
    const qualifyingMatch = rankedEntries.find(
      (r) => r.rank <= getIndexTopCutoff(r.totalCount, topPct)
    );
    if (qualifyingMatch) {
      chosen = qualifyingMatch;
    }
  }

  const tooltip = rankedEntries
    .map((r) => `${r.indexId}: #${r.rank} of ${r.totalCount}`)
    .join(" · ");

  return {
    indexId: chosen.indexId,
    rank: chosen.rank,
    totalCount: chosen.totalCount,
    tooltip,
  };
}
