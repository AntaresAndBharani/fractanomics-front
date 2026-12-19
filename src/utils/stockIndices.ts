import type { CatalogInstrument } from "../types/market";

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
