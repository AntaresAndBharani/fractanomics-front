import type {
  CatalogGroup,
  CatalogInstrument,
  InstrumentSummary,
} from "../types/market";

export const STOCK_PAGE_SIZE = 40;

export interface CuratedIndexGroupMeta {
  country: string;
  indices: ReadonlyArray<{ symbol: string; label: string }>;
}

export const STOCK_INDEX_COUNTRY_GROUPS: readonly CuratedIndexGroupMeta[] = [
  {
    country: "United States",
    indices: [
      { symbol: "US500", label: "S&P 500" },
      { symbol: "US100", label: "Nasdaq 100" },
      { symbol: "US30", label: "Dow Jones 30" },
    ],
  },
  {
    country: "Spain",
    indices: [{ symbol: "IBEX35", label: "IBEX 35" }],
  },
  {
    country: "Germany",
    indices: [{ symbol: "DAX40", label: "DAX 40" }],
  },
  {
    country: "United Kingdom",
    indices: [{ symbol: "FTSE100", label: "FTSE 100" }],
  },
  {
    country: "China / Hong Kong",
    indices: [
      { symbol: "HSI", label: "Hang Seng" },
      { symbol: "HSCEI", label: "Hang Seng China Ent." },
      { symbol: "HSTECH", label: "Hang Seng TECH" },
      { symbol: "CSI300", label: "CSI 300" },
    ],
  },
  {
    country: "Japan",
    indices: [{ symbol: "NIKKEI225", label: "Nikkei 225" }],
  },
  {
    country: "Australia",
    indices: [{ symbol: "ASX200", label: "S&P/ASX 200" }],
  },
];

export interface IndexSelectGroup {
  country: string;
  options: Array<{ symbol: string; label: string; count: number }>;
}

export function buildConstituentsByIndex(
  catalog: readonly CatalogInstrument[]
): Map<string, CatalogInstrument[]> {
  const map = new Map<string, CatalogInstrument[]>();
  for (const item of catalog) {
    if (!item.indices || item.indices.length === 0) continue;
    for (const rawIdx of item.indices) {
      const key = rawIdx.trim().toUpperCase();
      if (!key) continue;
      const list = map.get(key) ?? [];
      list.push(item);
      map.set(key, list);
    }
  }
  return map;
}

export function buildIndexSelectGroups(
  constituentsByIndex: ReadonlyMap<string, readonly CatalogInstrument[]>
): IndexSelectGroup[] {
  const known = new Set<string>();
  const groups: IndexSelectGroup[] = [];

  for (const grp of STOCK_INDEX_COUNTRY_GROUPS) {
    const options: IndexSelectGroup["options"] = [];
    for (const idx of grp.indices) {
      const count = constituentsByIndex.get(idx.symbol)?.length ?? 0;
      if (count > 0) {
        known.add(idx.symbol);
        options.push({ symbol: idx.symbol, label: idx.label, count });
      }
    }
    if (options.length > 0) {
      groups.push({ country: grp.country, options });
    }
  }

  // Dynamically include any future curated indices returned by backend catalog
  const extras: IndexSelectGroup["options"] = [];
  for (const [sym, list] of constituentsByIndex.entries()) {
    if (!known.has(sym) && list.length > 0) {
      extras.push({ symbol: sym, label: sym, count: list.length });
    }
  }
  if (extras.length > 0) {
    extras.sort((a, b) => a.symbol.localeCompare(b.symbol));
    groups.push({ country: "Other", options: extras });
  }

  return groups;
}

export interface MarketDirectoryItem {
  id: string;
  section: "asset_classes" | "stocks_by_index";
  shortCode: string;
  label: string;
  fullLabel: string;
  count: number;
  country?: string;
  indexSymbol?: string;
}

export type AssetClassMarketTab =
  | "indices"
  | "crypto"
  | "commodities"
  | "etfs"
  | "crypto_etfs";

export const ASSET_CLASS_MARKET_DEFS: ReadonlyArray<{
  id: `tab:${AssetClassMarketTab}`;
  tab: AssetClassMarketTab;
  shortCode: string;
  label: string;
  fullLabel: string;
}> = [
  {
    id: "tab:indices",
    tab: "indices",
    shortCode: "Indices",
    label: "Global Indices",
    fullLabel: "Indices · Global Benchmarks",
  },
  {
    id: "tab:crypto",
    tab: "crypto",
    shortCode: "Crypto",
    label: "Crypto",
    fullLabel: "Crypto · Spot Pairs",
  },
  {
    id: "tab:commodities",
    tab: "commodities",
    shortCode: "Commodities",
    label: "Commodities",
    fullLabel: "Commodities · Futures",
  },
  {
    id: "tab:etfs",
    tab: "etfs",
    shortCode: "ETFs",
    label: "ETFs",
    fullLabel: "ETFs · Index & Sector",
  },
  {
    id: "tab:crypto_etfs",
    tab: "crypto_etfs",
    shortCode: "Crypto ETFs",
    label: "Crypto ETFs",
    fullLabel: "Crypto ETFs · Spot ETPs",
  },
];

const ASSET_CLASS_TAB_SET = new Set<string>(
  ASSET_CLASS_MARKET_DEFS.map((d) => d.tab)
);

const INDEX_LABEL_MAP: Record<string, { label: string; country: string }> = (() => {
  const map: Record<string, { label: string; country: string }> = {};
  for (const grp of STOCK_INDEX_COUNTRY_GROUPS) {
    for (const idx of grp.indices) {
      map[idx.symbol.toUpperCase()] = { label: idx.label, country: grp.country };
    }
  }
  return map;
})();

export function formatIndexDisplayLabel(indexSymbol: string): string {
  const key = indexSymbol.trim().toUpperCase();
  const meta = INDEX_LABEL_MAP[key];
  return meta ? `${key} · ${meta.label}` : key;
}

export function getIndexShortLabel(indexSymbol: string): string {
  return indexSymbol.trim().toUpperCase();
}

export function buildStockIndexDirectoryItems(
  constituentsByIndex: ReadonlyMap<string, readonly CatalogInstrument[]>
): MarketDirectoryItem[] {
  const groups = buildIndexSelectGroups(constituentsByIndex);
  const items: MarketDirectoryItem[] = [];
  for (const grp of groups) {
    for (const opt of grp.options) {
      items.push({
        id: `index:${opt.symbol}`,
        section: "stocks_by_index",
        shortCode: opt.symbol,
        label: opt.label,
        fullLabel: `${opt.symbol} · ${opt.label}`,
        count: opt.count,
        country: grp.country,
        indexSymbol: opt.symbol,
      });
    }
  }
  return items;
}

export function countMarketGroups(
  catalog: readonly CatalogInstrument[],
  instruments: readonly InstrumentSummary[] = []
): Record<CatalogGroup, number> {
  const counts: Record<CatalogGroup, number> = {
    indices: 0,
    stocks: 0,
    commodities: 0,
    etfs: 0,
    crypto: 0,
    crypto_etfs: 0,
  };
  const seen = new Set<string>();
  for (const item of catalog) {
    const sym = item.symbol.trim().toUpperCase();
    if (!sym || seen.has(sym)) continue;
    seen.add(sym);
    counts[item.group] = (counts[item.group] ?? 0) + 1;
  }
  for (const inst of instruments) {
    const sym = inst.symbol.trim().toUpperCase();
    if (!sym || seen.has(sym)) continue;
    seen.add(sym);
    const grp = inst.group ?? "indices";
    counts[grp] = (counts[grp] ?? 0) + 1;
  }
  return counts;
}

export function buildMarketDirectoryItems(
  constituentsByIndex: ReadonlyMap<string, readonly CatalogInstrument[]>,
  groupCounts: Readonly<Partial<Record<CatalogGroup, number>>>
): MarketDirectoryItem[] {
  const stockItems = buildStockIndexDirectoryItems(constituentsByIndex);
  const assetClassItems: MarketDirectoryItem[] = ASSET_CLASS_MARKET_DEFS.map(
    (def) => ({
      id: def.id,
      section: "asset_classes",
      shortCode: def.shortCode,
      label: def.label,
      fullLabel: def.fullLabel,
      count: groupCounts[def.tab] ?? 0,
    })
  );
  return [...stockItems, ...assetClassItems];
}

export function isMarketScopeId(
  scopeId: string | null | undefined
): scopeId is string {
  if (!scopeId) return false;
  return scopeId.startsWith("tab:") || scopeId.startsWith("index:");
}

export function getActiveMarketScopeId(
  tab: string,
  selectedStockIndex: string
): string | null {
  if (tab === "stocks") {
    const clean = selectedStockIndex.trim().toUpperCase();
    return clean ? `index:${clean}` : null;
  }
  if (ASSET_CLASS_TAB_SET.has(tab)) {
    return `tab:${tab}`;
  }
  return null;
}

export function resolveMarketScopeSymbols(
  scopeId: string,
  catalog: readonly CatalogInstrument[],
  constituentsByIndex: ReadonlyMap<string, readonly CatalogInstrument[]>,
  instruments: readonly InstrumentSummary[] = []
): string[] {
  if (scopeId.startsWith("index:")) {
    const indexKey = scopeId.slice(6).trim().toUpperCase();
    if (!indexKey) return [];
    const members = constituentsByIndex.get(indexKey) ?? [];
    const sorted = [...members].sort((a, b) => {
      const am =
        typeof a.market_cap === "number" &&
        Number.isFinite(a.market_cap) &&
        a.market_cap >= 0
          ? a.market_cap
          : -1;
      const bm =
        typeof b.market_cap === "number" &&
        Number.isFinite(b.market_cap) &&
        b.market_cap >= 0
          ? b.market_cap
          : -1;
      if (am !== bm) return bm - am;
      return a.symbol.localeCompare(b.symbol);
    });
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of sorted) {
      const sym = item.symbol.trim().toUpperCase();
      if (sym && !seen.has(sym)) {
        seen.add(sym);
        out.push(sym);
      }
    }
    return out;
  }

  if (scopeId.startsWith("tab:")) {
    const tab = scopeId.slice(4).trim().toLowerCase();
    if (!ASSET_CLASS_TAB_SET.has(tab)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of catalog) {
      if (item.group !== tab) continue;
      const sym = item.symbol.trim().toUpperCase();
      if (sym && !seen.has(sym)) {
        seen.add(sym);
        out.push(sym);
      }
    }
    for (const inst of instruments) {
      const grp = inst.group ?? "indices";
      if (grp !== tab) continue;
      const sym = inst.symbol.trim().toUpperCase();
      if (sym && !seen.has(sym)) {
        seen.add(sym);
        out.push(sym);
      }
    }
    return out;
  }

  return [];
}
