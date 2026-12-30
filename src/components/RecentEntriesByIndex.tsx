import { useMemo, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight } from "lucide-react";
import type { RecentEntryItem } from "../types/entries";
import type { CatalogInstrument } from "../types/market";
import {
  formatMarketCapDisplay,
  getIndexTopCutoff,
  type IndexRankLookup,
  type IndexTopPctFilter,
} from "../utils/marketCap";
import { formatPrice, formatSignedPercent } from "../utils/format";
import {
  ASSET_CLASS_MARKET_DEFS,
  countMarketGroups,
  formatIndexDisplayLabel,
} from "../utils/stockIndices";

const EMPTY_CATALOG: readonly CatalogInstrument[] = [];
const ASSET_CLASS_TABS = new Set<string>(ASSET_CLASS_MARKET_DEFS.map((d) => d.tab));

export type RecentEntriesSortKey =
  | "asset"
  | "market_cap"
  | "entry_date"
  | "entry_price"
  | "current_price"
  | "return"
  | "strategy"
  | "status";

export interface RecentEntriesSortState {
  key: RecentEntriesSortKey;
  dir: "asc" | "desc";
}

interface IndexSectionData {
  id: string;
  testIdSuffix: string;
  kind: "index" | "asset_class" | "custom";
  title: string;
  emptyLabel: string;
  subtitle: string;
  totalCount: number | null;
  hasMarketCapData: boolean;
  cutoff: number | null;
  matched: Array<{ item: RecentEntryItem; rank: number | null }>;
}

export interface RecentEntriesByIndexProps {
  rows: readonly RecentEntryItem[];
  catalog?: readonly CatalogInstrument[];
  scope: string;
  topPct: IndexTopPctFilter;
  sort: RecentEntriesSortState | null;
  lookup: IndexRankLookup;
  isMobile: boolean;
  hasFilters: boolean;
  onResetFilters: () => void;
  labelFor: (strategyId: string) => string;
  onInspectEntry: (symbol: string, strategyId: string) => void;
  onToggleSort: (key: RecentEntriesSortKey) => void;
  compareEntries: (
    sort: RecentEntriesSortState,
    a: RecentEntryItem,
    b: RecentEntryItem
  ) => number;
  renderEntryDateCell: (item: RecentEntryItem) => ReactNode;
  renderStatusBadge: (item: RecentEntryItem) => ReactNode;
  renderWatchlistButton: (item: RecentEntryItem) => ReactNode;
  returnClass: (value: number | null) => string;
}

export function RecentEntriesByIndex({
  rows,
  catalog = EMPTY_CATALOG,
  scope,
  topPct,
  sort,
  lookup,
  isMobile,
  hasFilters,
  onResetFilters,
  labelFor,
  onInspectEntry,
  onToggleSort,
  compareEntries,
  renderEntryDateCell,
  renderStatusBadge,
  renderWatchlistButton,
  returnClass,
}: RecentEntriesByIndexProps) {
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());
  const [showEmpty, setShowEmpty] = useState(false);

  const { activeSections, emptySections } = useMemo(() => {
    const scopedIndexId = scope.startsWith("index:")
      ? scope.slice(6).trim().toUpperCase()
      : null;
    const scopedClass = scope.startsWith("class:")
      ? scope.slice(6).trim().toLowerCase()
      : null;

    const includeStockIndices = !scopedClass || scopedClass === "stocks";
    const includeAssetClasses =
      !scopedIndexId && (!scopedClass || scopedClass !== "stocks");

    const sortMatched = (
      matched: Array<{ item: RecentEntryItem; rank: number | null }>
    ) => {
      if (sort !== null) {
        matched.sort((a, b) => compareEntries(sort, a.item, b.item));
      } else {
        matched.sort((a, b) => {
          if (a.rank === null && b.rank === null) {
            return a.item.symbol.localeCompare(b.item.symbol);
          }
          if (a.rank === null) return 1;
          if (b.rank === null) return -1;
          if (a.rank !== b.rank) return a.rank - b.rank;
          return a.item.symbol.localeCompare(b.item.symbol);
        });
      }
    };

    const active: IndexSectionData[] = [];
    const empty: IndexSectionData[] = [];

    if (includeStockIndices) {
      let candidates: Array<{
        indexId: string;
        country: string;
        totalCount: number | null;
        hasMarketCapData: boolean;
        rankBySymbol: Map<string, number> | null;
      }>;

      if (lookup.indices.length > 0) {
        const filtered = scopedIndexId
          ? lookup.indices.filter((m) => m.indexId === scopedIndexId)
          : lookup.indices;
        candidates = filtered.map((m) => ({
          indexId: m.indexId,
          country: m.country,
          totalCount: m.totalCount,
          hasMarketCapData: m.hasMarketCapData,
          rankBySymbol: m.rankBySymbol,
        }));
      } else {
        const seen = new Set<string>();
        for (const item of rows) {
          for (const raw of item.indices) {
            const idx = raw.trim().toUpperCase();
            if (!idx) continue;
            if (scopedIndexId && idx !== scopedIndexId) continue;
            seen.add(idx);
          }
        }
        candidates = [...seen].sort().map((idx) => ({
          indexId: idx,
          country: "",
          totalCount: null,
          hasMarketCapData: false,
          rankBySymbol: null,
        }));
      }

      for (const meta of candidates) {
        const cutoff =
          meta.totalCount !== null && meta.hasMarketCapData && topPct !== "all"
            ? getIndexTopCutoff(meta.totalCount, topPct)
            : null;

        const matched: Array<{ item: RecentEntryItem; rank: number | null }> = [];
        for (const item of rows) {
          if (!item.indices.some((raw) => raw.trim().toUpperCase() === meta.indexId)) {
            continue;
          }
          const rank = meta.rankBySymbol?.get(item.symbol.trim().toUpperCase()) ?? null;
          if (topPct !== "all") {
            if (!meta.hasMarketCapData || cutoff === null || rank === null || rank > cutoff) {
              continue;
            }
          }
          matched.push({ item, rank });
        }

        sortMatched(matched);

        const section: IndexSectionData = {
          id: meta.indexId,
          testIdSuffix: meta.indexId,
          kind: "index",
          title: formatIndexDisplayLabel(meta.indexId),
          emptyLabel: meta.indexId,
          subtitle: meta.country,
          totalCount: meta.totalCount,
          hasMarketCapData: meta.hasMarketCapData,
          cutoff,
          matched,
        };
        if (matched.length > 0) {
          active.push(section);
        } else {
          empty.push(section);
        }
      }
    }

    if (includeAssetClasses) {
      const groupCounts = catalog.length > 0 ? countMarketGroups(catalog) : null;
      const rowGroupSet = new Set<string>();
      for (const item of rows) {
        if (item.indices.length > 0) continue;
        const grp = item.group?.trim().toLowerCase();
        if (grp) rowGroupSet.add(grp);
      }

      for (const def of ASSET_CLASS_MARKET_DEFS) {
        if (scopedClass && scopedClass !== def.tab) continue;
        const catalogCount = groupCounts ? (groupCounts[def.tab] ?? 0) : 0;
        if (catalogCount === 0 && !rowGroupSet.has(def.tab) && scopedClass !== def.tab) {
          continue;
        }
        const matched: Array<{ item: RecentEntryItem; rank: number | null }> = [];
        for (const item of rows) {
          if (item.indices.length > 0) continue;
          if ((item.group ?? "").trim().toLowerCase() !== def.tab) continue;
          matched.push({ item, rank: null });
        }
        sortMatched(matched);

        const subtitle = def.fullLabel.includes(" · ")
          ? def.fullLabel.split(" · ")[1]
          : "Asset Class";
        const section: IndexSectionData = {
          id: `class:${def.tab}`,
          testIdSuffix: `class-${def.tab}`,
          kind: "asset_class",
          title: def.label,
          emptyLabel: def.label,
          subtitle,
          totalCount: catalogCount > 0 ? catalogCount : null,
          hasMarketCapData: false,
          cutoff: null,
          matched,
        };
        if (matched.length > 0) {
          active.push(section);
        } else {
          empty.push(section);
        }
      }
    }

    if (!scopedIndexId && !scopedClass) {
      const customMatched: Array<{ item: RecentEntryItem; rank: number | null }> = [];
      for (const item of rows) {
        if (item.indices.length > 0) continue;
        const grp = (item.group ?? "").trim().toLowerCase();
        if (grp && ASSET_CLASS_TABS.has(grp)) continue;
        customMatched.push({ item, rank: null });
      }
      if (customMatched.length > 0) {
        sortMatched(customMatched);
        active.push({
          id: "custom",
          testIdSuffix: "custom",
          kind: "custom",
          title: "Other / Custom",
          emptyLabel: "Other / Custom",
          subtitle: "Watchlist",
          totalCount: null,
          hasMarketCapData: false,
          cutoff: null,
          matched: customMatched,
        });
      }
    }

    // Sort active groups by matching entry count desc (preserving canonical tie-break order).
    active.sort((a, b) => b.matched.length - a.matched.length);

    return { activeSections: active, emptySections: empty };
  }, [rows, catalog, scope, topPct, sort, lookup, compareEntries]);

  const toggleCollapse = (indexId: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(indexId)) {
        next.delete(indexId);
      } else {
        next.add(indexId);
      }
      return next;
    });
  };

  const renderSortHeader = (
    key: RecentEntriesSortKey,
    label: string,
    align = "text-left"
  ) => (
    <th scope="col" className={`px-3 py-1.5 ${align} font-semibold`}>
      <button
        type="button"
        onClick={() => onToggleSort(key)}
        className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100"
        aria-label={`Sort by ${label}`}
      >
        {label}
        {sort?.key === key &&
          (sort.dir === "asc" ? (
            <ArrowUp className="w-3 h-3" aria-hidden="true" />
          ) : (
            <ArrowDown className="w-3 h-3" aria-hidden="true" />
          ))}
      </button>
    </th>
  );

  const renderSection = (section: IndexSectionData) => {
    const collapsed = collapsedIds.has(section.id);
    const tierBadge =
      section.totalCount !== null
        ? topPct !== "all" && section.cutoff !== null
          ? `Top ${topPct}% · top ${section.cutoff} of ${section.totalCount}`
          : `All · ${section.totalCount}`
        : null;
    const countLabel = `${section.matched.length} ${
      section.matched.length === 1 ? "entry" : "entries"
    }`;

    return (
      <section
        key={section.id}
        data-testid={`index-section-${section.testIdSuffix}`}
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131b2b] overflow-hidden"
      >
        <button
          type="button"
          aria-expanded={!collapsed}
          onClick={() => toggleCollapse(section.id)}
          className="w-full px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40"
        >
          <div className="flex flex-wrap items-center gap-2 text-xs min-w-0">
            {collapsed ? (
              <ChevronRight
                className="w-4 h-4 text-slate-400 shrink-0"
                aria-hidden="true"
              />
            ) : (
              <ChevronDown
                className="w-4 h-4 text-slate-400 shrink-0"
                aria-hidden="true"
              />
            )}
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {section.title}
            </span>
            {section.subtitle && (
              <span className="text-slate-500 dark:text-slate-400">
                {section.subtitle}
              </span>
            )}
            {tierBadge && (
              <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                {tierBadge}
              </span>
            )}
          </div>
          <span
            className={`px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold shrink-0 ${
              section.matched.length > 0
                ? "bg-blue-600 text-white"
                : "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400"
            }`}
          >
            {countLabel}
          </span>
        </button>

        {!collapsed &&
          (section.matched.length === 0 ? (
            <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
              No matching entries in {section.emptyLabel} for the active filters.
            </div>
          ) : isMobile ? (
            <ul className="border-t border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800/60">
              {section.matched.map(({ item, rank }) => {
                const mc = formatMarketCapDisplay(item.market_cap, item.currency);
                return (
                  <li key={`${section.id}:${item.symbol}:${item.strategy_id}:${item.signal_date}`}>
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => onInspectEntry(item.symbol, item.strategy_id)}
                      onKeyDown={(e) => {
                        if (e.target !== e.currentTarget) return;
                        if (e.key === "Enter") {
                          onInspectEntry(item.symbol, item.strategy_id);
                        }
                      }}
                      className="p-3 space-y-1.5 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            {rank !== null && (
                              <span className="font-mono font-semibold text-cyan-700 dark:text-cyan-300 shrink-0">
                                #{rank}
                              </span>
                            )}
                            <span className="font-semibold truncate">{item.symbol}</span>
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">
                            {item.name}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className="font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300"
                            title={mc.tooltip ?? undefined}
                          >
                            {mc.text}
                          </span>
                          {renderWatchlistButton(item)}
                        </div>
                      </div>
                      <div className="flex items-center justify-between">
                        {renderEntryDateCell(item)}
                        {renderStatusBadge(item)}
                      </div>
                      <div className="flex items-center justify-between font-mono tabular-nums">
                        <span>
                          {formatPrice(item.entry_price, item.decimals)} →{" "}
                          {formatPrice(item.current_price, item.decimals)}
                        </span>
                        <span className={returnClass(item.return_since_entry_pct)}>
                          {item.return_since_entry_pct === null
                            ? "—"
                            : formatSignedPercent(item.return_since_entry_pct)}
                        </span>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="border-t border-slate-200 dark:border-slate-800 overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th scope="col" className="px-3 py-1.5 text-left font-semibold w-14">
                      Rank
                    </th>
                    {renderSortHeader("asset", "Asset")}
                    {renderSortHeader("market_cap", "Market Cap", "text-right")}
                    {renderSortHeader("entry_date", "Entry Date")}
                    {renderSortHeader("entry_price", "Entry Price", "text-right")}
                    {renderSortHeader("current_price", "Current Price", "text-right")}
                    {renderSortHeader("return", "% Since Entry", "text-right")}
                    {renderSortHeader("strategy", "Strategy")}
                    {renderSortHeader("status", "Status")}
                    <th scope="col" className="px-3 py-1.5 w-10">
                      <span className="sr-only">Watchlist</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {section.matched.map(({ item, rank }) => {
                    const mc = formatMarketCapDisplay(item.market_cap, item.currency);
                    return (
                      <tr
                        key={`${section.id}:${item.symbol}:${item.strategy_id}:${item.signal_date}`}
                        tabIndex={0}
                        onClick={() => onInspectEntry(item.symbol, item.strategy_id)}
                        onKeyDown={(e) => {
                          if (e.target !== e.currentTarget) return;
                          if (e.key === "Enter") {
                            onInspectEntry(item.symbol, item.strategy_id);
                          }
                        }}
                        className="border-b border-slate-100 dark:border-slate-800/60 last:border-b-0 hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                      >
                        <td className="px-3 py-2 font-mono font-semibold text-cyan-700 dark:text-cyan-300">
                          {rank !== null ? `#${rank}` : "—"}
                        </td>
                        <td className="px-3 py-2">
                          <div className="font-semibold">{item.symbol}</div>
                          <div className="text-[11px] text-slate-500 truncate max-w-[220px]">
                            {item.name}
                          </div>
                        </td>
                        <td
                          className="px-3 py-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-200"
                          title={mc.tooltip ?? undefined}
                        >
                          {mc.text}
                        </td>
                        <td className="px-3 py-2">{renderEntryDateCell(item)}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {formatPrice(item.entry_price, item.decimals)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {formatPrice(item.current_price, item.decimals)}
                        </td>
                        <td
                          className={`px-3 py-2 text-right font-mono tabular-nums ${returnClass(
                            item.return_since_entry_pct
                          )}`}
                        >
                          {item.return_since_entry_pct === null
                            ? "—"
                            : formatSignedPercent(item.return_since_entry_pct)}
                        </td>
                        <td className="px-3 py-2">
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px]">
                            {labelFor(item.strategy_id)}
                          </span>
                        </td>
                        <td className="px-3 py-2">{renderStatusBadge(item)}</td>
                        <td className="px-3 py-2">{renderWatchlistButton(item)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ))}
      </section>
    );
  };

  if (activeSections.length === 0) {
    return (
      <div className="space-y-3" data-testid="entries-by-index">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131b2b] p-8 text-center text-sm text-slate-500 dark:text-slate-400">
          <p>
            No matching entries in this window{hasFilters ? " for the current filters" : ""}.
          </p>
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            {hasFilters && (
              <button
                type="button"
                onClick={onResetFilters}
                className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium"
              >
                Reset filters
              </button>
            )}
            {emptySections.length > 0 && (
              <button
                type="button"
                data-testid="toggle-empty-indices"
                onClick={() => setShowEmpty((prev) => !prev)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                {showEmpty
                  ? `Hide empty groups (${emptySections.length})`
                  : `Show empty groups (${emptySections.length})`}
              </button>
            )}
          </div>
        </div>
        {showEmpty && emptySections.map(renderSection)}
      </div>
    );
  }

  return (
    <div className="space-y-3" data-testid="entries-by-index">
      {activeSections.map(renderSection)}

      {emptySections.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
          <span className="text-slate-500 dark:text-slate-400">
            {activeSections.length} active{" "}
            {activeSections.length === 1 ? "group" : "groups"} ·{" "}
            {emptySections.length} with no matching entries
          </span>
          <button
            type="button"
            data-testid="toggle-empty-indices"
            onClick={() => setShowEmpty((prev) => !prev)}
            className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/40"
          >
            {showEmpty
              ? `Hide empty groups (${emptySections.length})`
              : `Show empty groups (${emptySections.length})`}
          </button>
        </div>
      )}

      {showEmpty && emptySections.map(renderSection)}
    </div>
  );
}
