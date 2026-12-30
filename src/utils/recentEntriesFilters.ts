import type { RecentEntryItem, RecentEntryTradeStatus } from "../types/entries";
import {
  getIndexTopCutoff,
  toUsdMarketCap,
  type IndexRankLookup,
  type IndexTopPctFilter,
} from "./marketCap";

export type RecentEntriesSortKey =
  | "index"
  | "asset"
  | "market_cap"
  | "entry_date"
  | "entry_price"
  | "current_price"
  | "return"
  | "strategy"
  | "status"
  | "ibkr";

export interface RecentEntriesSortState {
  key: RecentEntriesSortKey;
  dir: "asc" | "desc";
}

export type ColumnFilterKey =
  | "index"
  | "asset"
  | "market_cap"
  | "entry_date"
  | "entry_price"
  | "current_price"
  | "return"
  | "strategy"
  | "status"
  | "ibkr";

export type ColumnFilterState = Record<ColumnFilterKey, ReadonlySet<string>>;

export interface ColumnFilterOption {
  value: string;
  label: string;
  count: number;
}

export interface ColumnFilterDefinition {
  key: ColumnFilterKey;
  label: string;
  kind: "discrete" | "bucket";
  searchable?: boolean;
}

export const COLUMN_FILTER_DEFINITIONS: readonly ColumnFilterDefinition[] = [
  { key: "index", label: "Index", kind: "discrete" },
  { key: "asset", label: "Asset", kind: "discrete" },
  { key: "market_cap", label: "Market Cap", kind: "bucket" },
  { key: "entry_date", label: "Entry Date", kind: "discrete" },
  { key: "entry_price", label: "Entry Price", kind: "bucket" },
  { key: "current_price", label: "Current Price", kind: "bucket" },
  { key: "return", label: "% Since Entry", kind: "bucket" },
  { key: "strategy", label: "Strategy", kind: "discrete", searchable: false },
  { key: "status", label: "Status", kind: "discrete" },
  { key: "ibkr", label: "IBKR Portfolio", kind: "discrete", searchable: false },
];

export const ENTRY_GROUP_LABELS: Record<string, string> = {
  indices: "Global Indices",
  commodities: "Commodities",
  etfs: "ETFs",
  crypto: "Crypto",
  crypto_etfs: "Crypto ETFs",
  stocks: "Stocks",
};

export const ENTRY_DATE_SIGNAL_VALUE = "__signal__";
export const ENTRY_DATE_NONE_VALUE = "__none__";
export const STRATEGY_CONFLUENCE_OPTION_VALUE = "__both__";
export const IBKR_FILTER_HELD_VALUE = "held";
export const IBKR_FILTER_NOT_HELD_VALUE = "not_held";

/** Returns uppercased symbols that have signals/entries from >= 2 distinct strategies. */
export function computeConfluenceSymbols(
  entries: readonly RecentEntryItem[]
): Set<string> {
  const bySymbol = new Map<string, Set<string>>();
  for (const item of entries) {
    const sym = item.symbol.trim().toUpperCase();
    let set = bySymbol.get(sym);
    if (!set) {
      set = new Set<string>();
      bySymbol.set(sym, set);
    }
    set.add(item.strategy_id);
  }
  const confluence = new Set<string>();
  for (const [sym, strats] of bySymbol.entries()) {
    if (strats.size >= 2) {
      confluence.add(sym);
    }
  }
  return confluence;
}

const STATUS_ORDER: readonly RecentEntryTradeStatus[] = [
  "signal_pending",
  "open",
  "closed_tp",
  "closed_sl",
  "closed_time_stop",
];

interface NumericBucketDef {
  id: string;
  label: string;
  match: (item: RecentEntryItem) => boolean;
}

export const NUMERIC_COLUMN_BUCKETS: Record<
  "market_cap" | "entry_price" | "current_price" | "return",
  readonly NumericBucketDef[]
> = {
  market_cap: [
    {
      id: "mega",
      label: "Mega (≥ $200B)",
      match: (item) => {
        const usd = toUsdMarketCap(item.market_cap, item.currency);
        return usd !== null && usd >= 200e9;
      },
    },
    {
      id: "large",
      label: "Large ($10B–$200B)",
      match: (item) => {
        const usd = toUsdMarketCap(item.market_cap, item.currency);
        return usd !== null && usd >= 10e9 && usd < 200e9;
      },
    },
    {
      id: "mid",
      label: "Mid ($2B–$10B)",
      match: (item) => {
        const usd = toUsdMarketCap(item.market_cap, item.currency);
        return usd !== null && usd >= 2e9 && usd < 10e9;
      },
    },
    {
      id: "small",
      label: "Small (< $2B)",
      match: (item) => {
        const usd = toUsdMarketCap(item.market_cap, item.currency);
        return usd !== null && usd < 2e9;
      },
    },
    {
      id: "none",
      label: "No cap (—)",
      match: (item) => toUsdMarketCap(item.market_cap, item.currency) === null,
    },
  ],
  entry_price: [
    {
      id: "lt10",
      label: "< 10",
      match: (item) => item.entry_price !== null && item.entry_price < 10,
    },
    {
      id: "10_50",
      label: "10 – 50",
      match: (item) =>
        item.entry_price !== null && item.entry_price >= 10 && item.entry_price < 50,
    },
    {
      id: "50_200",
      label: "50 – 200",
      match: (item) =>
        item.entry_price !== null && item.entry_price >= 50 && item.entry_price < 200,
    },
    {
      id: "200_1000",
      label: "200 – 1,000",
      match: (item) =>
        item.entry_price !== null && item.entry_price >= 200 && item.entry_price < 1000,
    },
    {
      id: "gte1000",
      label: "≥ 1,000",
      match: (item) => item.entry_price !== null && item.entry_price >= 1000,
    },
    {
      id: "pending",
      label: "Pending (—)",
      match: (item) => item.entry_price === null,
    },
  ],
  current_price: [
    {
      id: "lt10",
      label: "< 10",
      match: (item) => item.current_price < 10,
    },
    {
      id: "10_50",
      label: "10 – 50",
      match: (item) => item.current_price >= 10 && item.current_price < 50,
    },
    {
      id: "50_200",
      label: "50 – 200",
      match: (item) => item.current_price >= 50 && item.current_price < 200,
    },
    {
      id: "200_1000",
      label: "200 – 1,000",
      match: (item) => item.current_price >= 200 && item.current_price < 1000,
    },
    {
      id: "gte1000",
      label: "≥ 1,000",
      match: (item) => item.current_price >= 1000,
    },
  ],
  return: [
    {
      id: "lt_neg5",
      label: "< -5%",
      match: (item) =>
        item.return_since_entry_pct !== null && item.return_since_entry_pct < -5,
    },
    {
      id: "neg5_0",
      label: "-5% to 0%",
      match: (item) =>
        item.return_since_entry_pct !== null &&
        item.return_since_entry_pct >= -5 &&
        item.return_since_entry_pct < 0,
    },
    {
      id: "0_5",
      label: "0% to +5%",
      match: (item) =>
        item.return_since_entry_pct !== null &&
        item.return_since_entry_pct >= 0 &&
        item.return_since_entry_pct <= 5,
    },
    {
      id: "gt_5",
      label: "> +5%",
      match: (item) =>
        item.return_since_entry_pct !== null && item.return_since_entry_pct > 5,
    },
    {
      id: "pending",
      label: "Pending (—)",
      match: (item) => item.return_since_entry_pct === null,
    },
  ],
};

function isNumericBucketKey(
  key: ColumnFilterKey
): key is "market_cap" | "entry_price" | "current_price" | "return" {
  return (
    key === "market_cap" ||
    key === "entry_price" ||
    key === "current_price" ||
    key === "return"
  );
}

export function getEntryAssetClassLabel(item: RecentEntryItem): string {
  const grp = (item.group ?? "").trim().toLowerCase();
  if (grp && ENTRY_GROUP_LABELS[grp]) {
    return ENTRY_GROUP_LABELS[grp];
  }
  const cat = (item.category ?? "").trim();
  return cat || "Other / Custom";
}

function getUniqueNormalizedIndices(item: RecentEntryItem): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const raw of item.indices) {
    const idx = raw.trim().toUpperCase();
    if (!idx || seen.has(idx)) continue;
    seen.add(idx);
    result.push(idx);
  }
  return result;
}

export function getEntryIndexKeys(item: RecentEntryItem): string[] {
  const indices = getUniqueNormalizedIndices(item);
  if (indices.length > 0) return indices;
  return [getEntryAssetClassLabel(item)];
}

export function getEntryDateFilterKey(item: RecentEntryItem): string {
  if (item.entry_kind === "signal") return ENTRY_DATE_SIGNAL_VALUE;
  const date = (item.entry_date ?? "").trim();
  return date || ENTRY_DATE_NONE_VALUE;
}

export function isSymbolHeldInIbkr(
  symbol: string,
  ibkrHeldSymbols?: ReadonlySet<string>
): boolean {
  if (!ibkrHeldSymbols || ibkrHeldSymbols.size === 0) return false;
  return (
    ibkrHeldSymbols.has(symbol.trim().toUpperCase()) ||
    ibkrHeldSymbols.has(symbol)
  );
}

export function createEmptyColumnFilters(): ColumnFilterState {
  return {
    index: new Set<string>(),
    asset: new Set<string>(),
    market_cap: new Set<string>(),
    entry_date: new Set<string>(),
    entry_price: new Set<string>(),
    current_price: new Set<string>(),
    return: new Set<string>(),
    strategy: new Set<string>(),
    status: new Set<string>(),
    ibkr: new Set<string>(),
  };
}

export function countActiveColumnFilters(filters: ColumnFilterState): number {
  let count = 0;
  for (const def of COLUMN_FILTER_DEFINITIONS) {
    if (filters[def.key].size > 0) count += 1;
  }
  return count;
}

export function matchesColumnFilter(
  item: RecentEntryItem,
  key: ColumnFilterKey,
  selected: ReadonlySet<string>,
  ibkrHeldSymbols?: ReadonlySet<string>,
  confluenceSymbols?: ReadonlySet<string>
): boolean {
  if (selected.size === 0) return true;
  if (isNumericBucketKey(key)) {
    const buckets = NUMERIC_COLUMN_BUCKETS[key];
    return buckets.some((b) => selected.has(b.id) && b.match(item));
  }
  switch (key) {
    case "index":
      return getEntryIndexKeys(item).some((k) => selected.has(k));
    case "asset":
      return selected.has(item.symbol.trim().toUpperCase());
    case "entry_date":
      return selected.has(getEntryDateFilterKey(item));
    case "strategy": {
      if (selected.has(item.strategy_id)) return true;
      if (selected.has(STRATEGY_CONFLUENCE_OPTION_VALUE)) {
        return Boolean(confluenceSymbols?.has(item.symbol.trim().toUpperCase()));
      }
      return false;
    }
    case "status":
      return selected.has(item.trade_status);
    case "ibkr": {
      const heldKey = isSymbolHeldInIbkr(item.symbol, ibkrHeldSymbols)
        ? IBKR_FILTER_HELD_VALUE
        : IBKR_FILTER_NOT_HELD_VALUE;
      return selected.has(heldKey);
    }
  }
}

export function matchesAllColumnFilters(
  item: RecentEntryItem,
  filters: ColumnFilterState,
  excludeKey?: ColumnFilterKey,
  ibkrHeldSymbols?: ReadonlySet<string>,
  confluenceSymbols?: ReadonlySet<string>
): boolean {
  for (const def of COLUMN_FILTER_DEFINITIONS) {
    if (def.key === excludeKey) continue;
    if (
      !matchesColumnFilter(
        item,
        def.key,
        filters[def.key],
        ibkrHeldSymbols,
        confluenceSymbols
      )
    ) {
      return false;
    }
  }
  return true;
}

function formatDiscreteOptionValueLabel(
  key: ColumnFilterKey,
  value: string,
  allEntries: readonly RecentEntryItem[],
  labelForStrategy: (strategyId: string) => string,
  statusLabels: Record<RecentEntryTradeStatus, string>
): string {
  switch (key) {
    case "entry_date":
      if (value === ENTRY_DATE_SIGNAL_VALUE) return "Next open (Signal)";
      if (value === ENTRY_DATE_NONE_VALUE) return "—";
      return value;
    case "strategy":
      if (value === STRATEGY_CONFLUENCE_OPTION_VALUE) return "Both (same asset)";
      return labelForStrategy(value);
    case "status":
      return statusLabels[value as RecentEntryTradeStatus] ?? value;
    case "ibkr":
      if (value === IBKR_FILTER_HELD_VALUE) return "In IBKR Portfolio";
      if (value === IBKR_FILTER_NOT_HELD_VALUE) return "Not in IBKR";
      return value;
    case "asset": {
      const hit = allEntries.find((e) => e.symbol.trim().toUpperCase() === value);
      return hit ? `${hit.symbol} · ${hit.name}` : value;
    }
    default:
      return value;
  }
}

export function buildColumnFilterOptions(
  key: ColumnFilterKey,
  allEntries: readonly RecentEntryItem[],
  facetPool: readonly RecentEntryItem[],
  selected: ReadonlySet<string>,
  labelForStrategy: (strategyId: string) => string,
  statusLabels: Record<RecentEntryTradeStatus, string>,
  ibkrHeldSymbols?: ReadonlySet<string>,
  confluenceSymbols?: ReadonlySet<string>,
  registeredStrategyIds?: readonly string[]
): ColumnFilterOption[] {
  if (key === "strategy") {
    const countMap = new Map<string, number>();
    const ids: string[] = [];
    const seen = new Set<string>();
    for (const sid of registeredStrategyIds ?? []) {
      if (!seen.has(sid)) {
        seen.add(sid);
        ids.push(sid);
        countMap.set(sid, 0);
      }
    }
    for (const item of allEntries) {
      if (!seen.has(item.strategy_id)) {
        seen.add(item.strategy_id);
        ids.push(item.strategy_id);
        countMap.set(item.strategy_id, 0);
      }
    }
    for (const val of selected) {
      if (val !== STRATEGY_CONFLUENCE_OPTION_VALUE && !seen.has(val)) {
        seen.add(val);
        ids.push(val);
        countMap.set(val, 0);
      }
    }
    let bothCount = 0;
    for (const item of facetPool) {
      countMap.set(item.strategy_id, (countMap.get(item.strategy_id) ?? 0) + 1);
      if (confluenceSymbols?.has(item.symbol.trim().toUpperCase())) {
        bothCount += 1;
      }
    }
    const out: ColumnFilterOption[] = ids.map((sid) => ({
      value: sid,
      label: labelForStrategy(sid),
      count: countMap.get(sid) ?? 0,
    }));
    out.push({
      value: STRATEGY_CONFLUENCE_OPTION_VALUE,
      label: "Both (same asset)",
      count: bothCount,
    });
    return out;
  }

  if (key === "ibkr") {
    let heldCount = 0;
    let notHeldCount = 0;
    for (const item of facetPool) {
      if (isSymbolHeldInIbkr(item.symbol, ibkrHeldSymbols)) {
        heldCount += 1;
      } else {
        notHeldCount += 1;
      }
    }
    return [
      { value: IBKR_FILTER_HELD_VALUE, label: "In IBKR Portfolio", count: heldCount },
      { value: IBKR_FILTER_NOT_HELD_VALUE, label: "Not in IBKR", count: notHeldCount },
    ];
  }

  if (isNumericBucketKey(key)) {
    const buckets = NUMERIC_COLUMN_BUCKETS[key];
    return buckets.map((bucket) => {
      let count = 0;
      for (const item of facetPool) {
        if (bucket.match(item)) count += 1;
      }
      return { value: bucket.id, label: bucket.label, count };
    });
  }

  const labelMap = new Map<string, string>();
  const countMap = new Map<string, number>();

  const keysFor = (item: RecentEntryItem): string[] => {
    switch (key) {
      case "index":
        return getEntryIndexKeys(item);
      case "asset":
        return [item.symbol.trim().toUpperCase()];
      case "entry_date":
        return [getEntryDateFilterKey(item)];
      case "status":
        return [item.trade_status];
    }
  };

  for (const item of allEntries) {
    for (const val of keysFor(item)) {
      if (!countMap.has(val)) countMap.set(val, 0);
      if (!labelMap.has(val)) {
        labelMap.set(
          val,
          key === "asset"
            ? `${item.symbol} · ${item.name}`
            : formatDiscreteOptionValueLabel(
                key,
                val,
                allEntries,
                labelForStrategy,
                statusLabels
              )
        );
      }
    }
  }

  for (const val of selected) {
    if (!countMap.has(val)) countMap.set(val, 0);
    if (!labelMap.has(val)) {
      labelMap.set(
        val,
        formatDiscreteOptionValueLabel(
          key,
          val,
          allEntries,
          labelForStrategy,
          statusLabels
        )
      );
    }
  }

  for (const item of facetPool) {
    for (const val of keysFor(item)) {
      countMap.set(val, (countMap.get(val) ?? 0) + 1);
    }
  }

  const options: ColumnFilterOption[] = [];
  for (const [value, count] of countMap.entries()) {
    options.push({
      value,
      label: labelMap.get(value) ?? value,
      count,
    });
  }

  if (key === "entry_date") {
    options.sort((a, b) => {
      if (a.value === ENTRY_DATE_SIGNAL_VALUE) return -1;
      if (b.value === ENTRY_DATE_SIGNAL_VALUE) return 1;
      if (a.value === ENTRY_DATE_NONE_VALUE) return 1;
      if (b.value === ENTRY_DATE_NONE_VALUE) return -1;
      return b.value.localeCompare(a.value);
    });
    return options;
  }

  if (key === "status") {
    const rankOf = (val: string) => {
      const idx = STATUS_ORDER.indexOf(val as RecentEntryTradeStatus);
      return idx === -1 ? STATUS_ORDER.length : idx;
    };
    options.sort((a, b) => rankOf(a.value) - rankOf(b.value));
    return options;
  }

  options.sort((a, b) => {
    const aHas = a.count > 0 ? 1 : 0;
    const bHas = b.count > 0 ? 1 : 0;
    if (aHas !== bHas) return bHas - aHas;
    if (a.count !== b.count) return b.count - a.count;
    return a.label.localeCompare(b.label);
  });
  return options;
}

export function formatColumnFilterChipSummary(
  key: ColumnFilterKey,
  selected: ReadonlySet<string>,
  labelForStrategy: (strategyId: string) => string,
  statusLabels: Record<RecentEntryTradeStatus, string>
): string {
  const labels: string[] = [];
  if (isNumericBucketKey(key)) {
    const bucketMap = new Map(NUMERIC_COLUMN_BUCKETS[key].map((b) => [b.id, b.label]));
    for (const val of selected) {
      labels.push(bucketMap.get(val) ?? val);
    }
  } else {
    for (const val of selected) {
      if (key === "entry_date") {
        labels.push(
          val === ENTRY_DATE_SIGNAL_VALUE
            ? "Next open (Signal)"
            : val === ENTRY_DATE_NONE_VALUE
              ? "—"
              : val
        );
      } else if (key === "strategy") {
        labels.push(
          val === STRATEGY_CONFLUENCE_OPTION_VALUE
            ? "Both (same asset)"
            : labelForStrategy(val)
        );
      } else if (key === "status") {
        labels.push(statusLabels[val as RecentEntryTradeStatus] ?? val);
      } else if (key === "ibkr") {
        labels.push(
          val === IBKR_FILTER_HELD_VALUE
            ? "In IBKR Portfolio"
            : val === IBKR_FILTER_NOT_HELD_VALUE
              ? "Not in IBKR"
              : val
        );
      } else {
        labels.push(val);
      }
    }
  }

  if (labels.length <= 2) return labels.join(", ");
  return `${labels.slice(0, 2).join(", ")} +${labels.length - 2}`;
}

export interface EntryIndexBadgeItem {
  indexId: string;
  rank: number | null;
  totalCount: number | null;
  highlighted: boolean;
}

export type EntryIndexCellData =
  | {
      kind: "asset_class";
      label: string;
      highlighted: boolean;
    }
  | {
      kind: "indices";
      badges: EntryIndexBadgeItem[];
      tooltip: string;
    };

export function resolveEntryIndexCell(
  item: RecentEntryItem,
  scope: string,
  topPct: IndexTopPctFilter,
  selectedIndexFilters: ReadonlySet<string>,
  lookup: IndexRankLookup
): EntryIndexCellData {
  const normalizedIndices = getUniqueNormalizedIndices(item);
  if (normalizedIndices.length === 0) {
    const label = getEntryAssetClassLabel(item);
    return {
      kind: "asset_class",
      label,
      highlighted: selectedIndexFilters.has(label),
    };
  }

  const sym = item.symbol.trim().toUpperCase();
  const scopedIdx = scope.startsWith("index:")
    ? scope.slice(6).trim().toUpperCase()
    : null;

  const enriched = normalizedIndices.map((indexId, origPos) => {
    const meta = lookup.byId.get(indexId);
    const hasData = Boolean(meta && meta.hasMarketCapData);
    const rank = hasData ? (meta?.rankBySymbol.get(sym) ?? null) : null;
    const totalCount = hasData ? (meta?.totalCount ?? null) : null;
    const highlighted = selectedIndexFilters.has(indexId);
    const matchesScope = scopedIdx !== null && indexId === scopedIdx;
    const matchesTopPct =
      topPct !== "all" &&
      rank !== null &&
      totalCount !== null &&
      rank <= getIndexTopCutoff(totalCount, topPct);
    return {
      indexId,
      rank,
      totalCount,
      highlighted,
      matchesScope,
      matchesTopPct,
      origPos,
    };
  });

  enriched.sort((a, b) => {
    if (a.highlighted !== b.highlighted) return a.highlighted ? -1 : 1;
    if (a.matchesScope !== b.matchesScope) return a.matchesScope ? -1 : 1;
    if (a.matchesTopPct !== b.matchesTopPct) return a.matchesTopPct ? -1 : 1;
    return a.origPos - b.origPos;
  });

  const tooltip = enriched
    .map((b) =>
      b.rank !== null && b.totalCount !== null
        ? `${b.indexId}: #${b.rank} of ${b.totalCount}`
        : b.indexId
    )
    .join(" · ");

  return {
    kind: "indices",
    badges: enriched.map(({ indexId, rank, totalCount, highlighted }) => ({
      indexId,
      rank,
      totalCount,
      highlighted,
    })),
    tooltip,
  };
}

export function compareEntriesByIndex(
  a: RecentEntryItem,
  b: RecentEntryItem,
  lookup: IndexRankLookup
): number {
  const aIndices = getUniqueNormalizedIndices(a);
  const bIndices = getUniqueNormalizedIndices(b);
  const aHasIndex = aIndices.length > 0;
  const bHasIndex = bIndices.length > 0;

  if (aHasIndex !== bHasIndex) {
    return aHasIndex ? -1 : 1;
  }

  if (!aHasIndex && !bHasIndex) {
    const classCmp = getEntryAssetClassLabel(a).localeCompare(getEntryAssetClassLabel(b));
    if (classCmp !== 0) return classCmp;
    return a.symbol.localeCompare(b.symbol);
  }

  const primaryA = aIndices[0];
  const primaryB = bIndices[0];
  const idxCmp = primaryA.localeCompare(primaryB);
  if (idxCmp !== 0) return idxCmp;

  const metaA = lookup.byId.get(primaryA);
  const metaB = lookup.byId.get(primaryB);
  const rankA = metaA?.hasMarketCapData
    ? (metaA.rankBySymbol.get(a.symbol.trim().toUpperCase()) ?? null)
    : null;
  const rankB = metaB?.hasMarketCapData
    ? (metaB.rankBySymbol.get(b.symbol.trim().toUpperCase()) ?? null)
    : null;

  if (rankA !== null && rankB !== null && rankA !== rankB) {
    return rankA - rankB;
  }
  if (rankA !== null && rankB === null) return -1;
  if (rankA === null && rankB !== null) return 1;
  return a.symbol.localeCompare(b.symbol);
}
