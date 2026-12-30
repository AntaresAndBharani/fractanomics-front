import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { useIsMobile } from "../hooks/useIsMobile";
import { useSheetBackNavigation } from "../hooks/useSheetBackNavigation";
import type { RecentEntryItem, RecentEntryTradeStatus } from "../types/entries";
import { acquireBodyScrollLock } from "../utils/scrollLock";
import {
  COLUMN_FILTER_DEFINITIONS,
  buildColumnFilterOptions,
  countActiveColumnFilters,
  formatColumnFilterChipSummary,
  matchesAllColumnFilters,
  type ColumnFilterKey,
  type ColumnFilterState,
} from "../utils/recentEntriesFilters";

export interface RecentEntriesColumnFiltersProps {
  expanded: boolean;
  allEntries: readonly RecentEntryItem[];
  windowEntries: readonly RecentEntryItem[];
  filters: ColumnFilterState;
  ibkrHeldSymbols?: ReadonlySet<string>;
  ibkrHasSnapshot?: boolean;
  confluenceSymbols?: ReadonlySet<string>;
  registeredStrategyIds?: readonly string[];
  labelForStrategy: (strategyId: string) => string;
  statusLabels: Record<RecentEntryTradeStatus, string>;
  onChangeColumnFilter: (key: ColumnFilterKey, nextSelected: ReadonlySet<string>) => void;
  onClearColumn: (key: ColumnFilterKey) => void;
  onClearAll: () => void;
}

export function RecentEntriesColumnFilters({
  expanded,
  allEntries,
  windowEntries,
  filters,
  ibkrHeldSymbols,
  ibkrHasSnapshot = false,
  confluenceSymbols,
  registeredStrategyIds,
  labelForStrategy,
  statusLabels,
  onChangeColumnFilter,
  onClearColumn,
  onClearAll,
}: RecentEntriesColumnFiltersProps) {
  const isMobile = useIsMobile();
  const [openKey, setOpenKey] = useState<ColumnFilterKey | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [coords, setCoords] = useState<{ top: number; left: number; width: number }>({
    top: 120,
    left: 24,
    width: 280,
  });

  const triggerRefs = useRef<Partial<Record<ColumnFilterKey, HTMLButtonElement | null>>>({});
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const closePopover = () => {
    setOpenKey(null);
    setSearchQuery("");
  };

  const closePopoverRef = useRef(closePopover);
  closePopoverRef.current = closePopover;

  useEffect(() => {
    if (!expanded && openKey !== null) {
      closePopoverRef.current();
    }
  }, [expanded, openKey]);

  const activeCol = useMemo(
    () => (openKey ? COLUMN_FILTER_DEFINITIONS.find((d) => d.key === openKey) ?? null : null),
    [openKey]
  );

  useSheetBackNavigation(openKey !== null && isMobile, () => closePopoverRef.current());

  useEffect(() => {
    if (!openKey) return undefined;

    const releaseLock = isMobile ? acquireBodyScrollLock() : undefined;
    const anchorEl = triggerRefs.current[openKey] ?? null;

    if (!isMobile && anchorEl && typeof anchorEl.getBoundingClientRect === "function") {
      const rect = anchorEl.getBoundingClientRect();
      const width = Math.min(280, window.innerWidth - 24);
      const estHeight = 360;
      const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
      const fitsBelow = rect.bottom + 8 + estHeight <= window.innerHeight - 12;
      const top = fitsBelow
        ? rect.bottom + 6
        : Math.max(12, rect.top - estHeight - 6);
      setCoords({ top, left, width });
    }

    const isSearchable = activeCol?.kind === "discrete" && activeCol.searchable !== false;
    const focusTimer = isSearchable
      ? window.setTimeout(() => {
          searchInputRef.current?.focus();
        }, 0)
      : undefined;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        e.preventDefault();
        e.stopPropagation();
        closePopoverRef.current();
      }
    };

    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (popoverRef.current?.contains(target)) return;
      const currentTrigger = triggerRefs.current[openKey];
      if (currentTrigger?.contains(target)) return;
      closePopoverRef.current();
    };

    window.addEventListener("keydown", handleKeyDown, { capture: true });
    window.addEventListener("mousedown", handleMouseDown);
    return () => {
      if (focusTimer !== undefined) window.clearTimeout(focusTimer);
      releaseLock?.();
      window.removeEventListener("keydown", handleKeyDown, { capture: true });
      window.removeEventListener("mousedown", handleMouseDown);
    };
  }, [openKey, isMobile, activeCol?.kind, activeCol?.searchable]);

  const facetOptions = useMemo(() => {
    if (!openKey) return [];
    const facetPool = windowEntries.filter((item) =>
      matchesAllColumnFilters(item, filters, openKey, ibkrHeldSymbols, confluenceSymbols)
    );
    return buildColumnFilterOptions(
      openKey,
      allEntries,
      facetPool,
      filters[openKey],
      labelForStrategy,
      statusLabels,
      ibkrHeldSymbols,
      confluenceSymbols,
      registeredStrategyIds
    );
  }, [
    openKey,
    windowEntries,
    allEntries,
    filters,
    labelForStrategy,
    statusLabels,
    ibkrHeldSymbols,
    confluenceSymbols,
    registeredStrategyIds,
  ]);

  const visibleOptions = useMemo(() => {
    if (!activeCol || activeCol.kind !== "discrete" || activeCol.searchable === false) {
      return facetOptions;
    }
    const q = searchQuery.trim().toLowerCase();
    if (!q) return facetOptions;
    return facetOptions.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) || opt.value.toLowerCase().includes(q)
    );
  }, [activeCol, facetOptions, searchQuery]);

  const activeCount = countActiveColumnFilters(filters);

  if (!expanded) {
    return null;
  }

  const handleToggleOption = (key: ColumnFilterKey, value: string) => {
    const next = new Set(filters[key]);
    if (next.has(value)) {
      next.delete(value);
    } else {
      next.add(value);
    }
    onChangeColumnFilter(key, next);
  };

  const handleSelectMatching = (key: ColumnFilterKey) => {
    const next = new Set(filters[key]);
    for (const opt of visibleOptions) {
      next.add(opt.value);
    }
    onChangeColumnFilter(key, next);
  };

  const popoverPanel =
    activeCol && typeof document !== "undefined" && document.body
      ? (() => {
          const selected = filters[activeCol.key];
          const isSearchable =
            activeCol.kind === "discrete" && activeCol.searchable !== false;
          const panel = (
            <div
              ref={popoverRef}
              role="dialog"
              aria-label={`Filter by ${activeCol.label}`}
              data-testid={`col-filter-popover-${activeCol.key}`}
              style={
                isMobile
                  ? undefined
                  : {
                      position: "fixed",
                      top: coords.top,
                      left: coords.left,
                      width: `${coords.width}px`,
                    }
              }
              className={`z-40 bg-white dark:bg-[#131b2b] border border-slate-200 dark:border-slate-700/90 shadow-2xl flex flex-col overflow-hidden ${
                isMobile
                  ? "w-full rounded-t-2xl max-h-[85dvh] p-4 pb-[max(24px,env(safe-area-inset-bottom))] gap-3"
                  : "rounded-xl max-h-[380px] p-3 gap-2"
              }`}
            >
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800 shrink-0">
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {activeCol.label}{" "}
                  <span className="font-normal text-slate-500 dark:text-slate-400">
                    (
                    {activeCol.kind === "bucket"
                      ? "Range Buckets"
                      : activeCol.key === "ibkr"
                        ? "Portfolio"
                        : "Multichoice"}
                    )
                  </span>
                </span>
                <button
                  type="button"
                  onClick={closePopover}
                  aria-label={`Close ${activeCol.label} filter`}
                  className="min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0 md:p-1 rounded flex items-center justify-center shrink-0 text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>

              {activeCol.key === "ibkr" && !ibkrHasSnapshot && (
                <div
                  data-testid="ibkr-filter-disconnected-note"
                  className="rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-[#0b0f17] px-2.5 py-2 text-[11px] text-slate-600 dark:text-slate-400 shrink-0"
                >
                  Connect or sync your IBKR account on the IBKR tab to match held positions.
                </div>
              )}

              {isSearchable && (
                <label className="relative block shrink-0">
                  <Search
                    className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    ref={searchInputRef}
                    type="search"
                    aria-label={`Search ${activeCol.label} values`}
                    placeholder={`Search ${activeCol.label.toLowerCase()}...`}
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] text-base md:text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-cyan-500"
                  />
                </label>
              )}

              <div className="flex items-center justify-between text-xs shrink-0">
                <button
                  type="button"
                  onClick={() => handleSelectMatching(activeCol.key)}
                  disabled={visibleOptions.length === 0}
                  className="text-cyan-700 dark:text-cyan-400 hover:underline font-medium disabled:opacity-40"
                >
                  Select matching
                </button>
                <button
                  type="button"
                  onClick={() => onClearColumn(activeCol.key)}
                  disabled={selected.size === 0}
                  className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:underline disabled:opacity-40"
                >
                  Clear
                </button>
              </div>

              <div className="space-y-1 overflow-y-auto thin-scrollbar overscroll-y-contain flex-1 pr-0.5">
                {visibleOptions.length === 0 ? (
                  <div className="py-5 text-center text-xs text-slate-500 dark:text-slate-400">
                    No matching values
                  </div>
                ) : (
                  visibleOptions.map((opt) => {
                    const checked = selected.has(opt.value);
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={checked}
                        onClick={() => handleToggleOption(activeCol.key, opt.value)}
                        className={`w-full px-2.5 ${
                          isMobile ? "min-h-[44px]" : "py-1.5"
                        } rounded-lg border text-left flex items-center justify-between gap-2 text-xs transition-colors ${
                          checked
                            ? "border-cyan-500/50 bg-cyan-50 dark:bg-cyan-950/35 text-slate-900 dark:text-slate-100"
                            : "border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0b0f17]/70 text-slate-700 dark:text-slate-300 hover:border-slate-400"
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <span
                            className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                              checked
                                ? "bg-cyan-600 border-cyan-600 text-white"
                                : "border-slate-300 dark:border-slate-600"
                            }`}
                          >
                            {checked && <Check className="w-3 h-3" aria-hidden="true" />}
                          </span>
                          <span
                            className={`truncate ${
                              opt.count === 0 && !checked ? "opacity-55" : ""
                            }`}
                          >
                            {opt.label}
                          </span>
                        </span>
                        <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                          {opt.count}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>

              {isMobile && (
                <button
                  type="button"
                  onClick={closePopover}
                  className="w-full min-h-[44px] py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold shrink-0"
                >
                  Apply
                </button>
              )}
            </div>
          );

          return createPortal(
            isMobile ? (
              <div
                className="fixed inset-0 z-40 flex items-end justify-center bg-slate-950/60 backdrop-blur-[1px]"
                onMouseDown={(e) => {
                  if (e.target === e.currentTarget) closePopover();
                }}
              >
                {panel}
              </div>
            ) : (
              panel
            ),
            document.body
          );
        })()
      : null;

  return (
    <div
      data-testid="entries-column-filters"
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131b2b] p-2.5 space-y-2"
    >
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <span className="text-slate-500 dark:text-slate-400 font-medium mr-1">
          Filter columns:
        </span>
        {COLUMN_FILTER_DEFINITIONS.map((col) => {
          const selectedCount = filters[col.key].size;
          const isOpen = openKey === col.key;
          return (
            <button
              key={col.key}
              ref={(el) => {
                triggerRefs.current[col.key] = el;
              }}
              type="button"
              data-testid={`col-filter-${col.key}`}
              aria-label={`Filter by ${col.label}${
                selectedCount > 0 ? ` (${selectedCount} selected)` : ""
              }`}
              aria-expanded={isOpen}
              aria-haspopup="dialog"
              onClick={() => {
                if (isOpen) {
                  closePopover();
                } else {
                  setSearchQuery("");
                  setOpenKey(col.key);
                }
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border font-medium transition-colors ${
                selectedCount > 0
                  ? "border-blue-600/70 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300"
                  : isOpen
                    ? "border-blue-600/70 text-slate-900 dark:text-slate-100"
                    : "border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#0b0f17]/60 text-slate-700 dark:text-slate-300 hover:border-slate-400"
              }`}
            >
              <span>{col.label}</span>
              {selectedCount > 0 && (
                <span className="px-1.5 rounded-full bg-blue-600 text-white font-mono text-[10px] leading-4">
                  {selectedCount}
                </span>
              )}
              <ChevronDown className="w-3 h-3 opacity-70" aria-hidden="true" />
            </button>
          );
        })}

        {activeCount > 0 && (
          <button
            type="button"
            onClick={onClearAll}
            className="ml-auto px-2 py-1 rounded-md text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 underline"
          >
            Clear column filters
          </button>
        )}
      </div>

      {activeCount > 0 && (
        <div
          data-testid="entries-active-column-chips"
          className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs"
        >
          <span className="text-slate-500 dark:text-slate-400">Active:</span>
          {COLUMN_FILTER_DEFINITIONS.map((col) => {
            const selected = filters[col.key];
            if (selected.size === 0) return null;
            const summary = formatColumnFilterChipSummary(
              col.key,
              selected,
              labelForStrategy,
              statusLabels
            );
            return (
              <span
                key={col.key}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-blue-500/50 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300"
              >
                <span className="opacity-80">{col.label}:</span>
                <span className="font-medium">{summary}</span>
                <button
                  type="button"
                  onClick={() => onClearColumn(col.key)}
                  aria-label={`Clear ${col.label} filter`}
                  className="ml-0.5 rounded-full hover:bg-blue-500/20 p-0.5"
                >
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              </span>
            );
          })}
        </div>
      )}

      {popoverPanel}
    </div>
  );
}
