import { useCallback, useMemo, useRef, useState } from "react";
import { AlertTriangle, ChevronDown, ChevronUp, Link2, Plus, Star, Unlink2 } from "lucide-react";
import {
  CORE_5_SYMBOLS,
  DEFAULT_STD_DEV_OPTION,
  SUPPORTED_INTERVALS,
  type CatalogGroup,
  type CatalogInstrument,
  type InfoGuideTab,
  type InstrumentSummary,
  type Interval,
  type PriceScaleModeOption,
  type SearchResultItem,
  type StdDevOption,
  type ThemeMode,
} from "../types/market";
import type { PortfolioWatchlist } from "../types/portfolio";
import {
  COMPARATOR_PRESETS,
  ZOOM_RANGE_PRESETS,
  getAssetColor,
  type ComparatorPreset,
  type ZoomRangePreset,
} from "../utils/comparator";
import { MAX_COMPARATOR_ASSETS } from "../utils/urlState";
import { resolveWatchlistMembership } from "../utils/watchlistRules";
import { AssetPickerPopover } from "./AssetPickerPopover";
import { StdDevSelector } from "./StdDevSelector";

interface ComparatorToolbarProps {
  instruments: readonly InstrumentSummary[];
  catalog?: readonly CatalogInstrument[];
  catalogSymbols: readonly string[];
  baseSymbol: string;
  selectedAssets: readonly string[];
  errorsBySymbol: Readonly<Record<string, string>>;
  interval: Interval;
  activePreset: ZoomRangePreset | null;
  scale: PriceScaleModeOption;
  syncEnabled: boolean;
  stdDev?: StdDevOption;
  theme: ThemeMode;
  watchlists?: readonly PortfolioWatchlist[];
  onBaseChange: (nextBase: string) => void;
  onToggleAsset: (symbol: string) => void;
  onSelectSearchResult?: (item: CatalogInstrument | SearchResultItem) => void;
  onApplyPreset?: (preset: ComparatorPreset) => void;
  onSelectAllAssets: () => void;
  onClearAssets: () => void;
  onIntervalChange: (interval: Interval) => void;
  onSelectZoomPreset: (preset: ZoomRangePreset) => void;
  onScaleChange: (scale: PriceScaleModeOption) => void;
  onToggleSync: () => void;
  onStdDevChange?: (next: StdDevOption) => void;
  onOpenGuide?: (tab?: InfoGuideTab) => void;
}

const PRESET_LABELS: Readonly<Record<ZoomRangePreset, string>> = {
  "1Y": "1Y",
  "3Y": "3Y",
  "5Y": "5Y",
  "10Y": "10Y",
  ALL: "All",
};

const BASE_GROUP_ORDER: readonly { group: CatalogGroup; label: string }[] = [
  { group: "indices", label: "Indices" },
  { group: "stocks", label: "Stocks" },
  { group: "commodities", label: "Commodities" },
  { group: "etfs", label: "ETFs" },
  { group: "crypto", label: "Crypto" },
  { group: "crypto_etfs", label: "Crypto ETFs" },
];

export function ComparatorToolbar({
  instruments,
  catalog = [],
  catalogSymbols,
  baseSymbol,
  selectedAssets,
  errorsBySymbol,
  interval,
  activePreset,
  scale,
  syncEnabled,
  stdDev = DEFAULT_STD_DEV_OPTION,
  theme,
  watchlists,
  onBaseChange,
  onToggleAsset,
  onSelectSearchResult,
  onApplyPreset,
  onSelectAllAssets,
  onClearAssets,
  onIntervalChange,
  onSelectZoomPreset,
  onScaleChange,
  onToggleSync,
  onStdDevChange,
  onOpenGuide,
}: ComparatorToolbarProps) {
  const [mobileControlsOpen, setMobileControlsOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const addAssetButtonRef = useRef<HTMLButtonElement | null>(null);
  const handleClosePicker = useCallback(() => setPickerOpen(false), []);

  const instrumentBySymbol = useMemo(
    () => new Map(instruments.map((inst) => [inst.symbol, inst])),
    [instruments]
  );

  const catalogBySymbol = useMemo(
    () => new Map(catalog.map((item) => [item.symbol, item])),
    [catalog]
  );

  const effectiveCatalog = useMemo<CatalogInstrument[]>(() => {
    if (catalog.length > 0) return [...catalog];
    return catalogSymbols.map((sym) => {
      const inst = instrumentBySymbol.get(sym);
      return {
        symbol: sym,
        name: inst?.name ?? sym,
        category: inst?.category ?? "Market",
        group: inst?.group ?? "indices",
        asset_class: inst?.asset_class ?? "equity_index",
        currency: inst?.currency ?? "USD",
        decimals: inst?.decimals ?? 2,
        provider: inst?.provider ?? "market",
        upstream_symbol: inst?.upstream_symbol ?? sym,
        curated: true,
      };
    });
  }, [catalog, catalogSymbols, instrumentBySymbol]);

  const selectedSet = useMemo(() => new Set(selectedAssets), [selectedAssets]);

  const baseGroups = useMemo(() => {
    if (catalog.length === 0) return null;
    const grouped = new Map<CatalogGroup, string[]>();
    const knownInGroup = new Set<string>();
    for (const sym of catalogSymbols) {
      const cat = catalogBySymbol.get(sym) ?? instrumentBySymbol.get(sym);
      const grp = cat?.group;
      if (grp) {
        if (
          grp === "stocks" &&
          sym !== baseSymbol &&
          !selectedSet.has(sym) &&
          catalogBySymbol.get(sym)?.curated !== false
        ) {
          knownInGroup.add(sym);
          continue;
        }
        const list = grouped.get(grp) ?? [];
        list.push(sym);
        grouped.set(grp, list);
        knownInGroup.add(sym);
      }
    }
    const ungrouped = catalogSymbols.filter((s) => !knownInGroup.has(s));
    return { grouped, ungrouped };
  }, [catalog.length, catalogSymbols, catalogBySymbol, instrumentBySymbol, baseSymbol, selectedSet]);
  const isExpandedUniverse = catalogSymbols.length > 6;

  const visibleChipSymbols = useMemo(() => {
    if (!isExpandedUniverse) {
      return catalogSymbols.filter((sym) => sym !== baseSymbol);
    }
    const out: string[] = [];
    const seen = new Set<string>();
    const pushIfCandidate = (sym: string) => {
      if (sym === baseSymbol || seen.has(sym)) return;
      seen.add(sym);
      out.push(sym);
    };
    for (const sym of selectedAssets) pushIfCandidate(sym);
    for (const sym of CORE_5_SYMBOLS) {
      if (catalogSymbols.includes(sym)) pushIfCandidate(sym);
    }
    for (const sym of Object.keys(errorsBySymbol)) {
      pushIfCandidate(sym);
    }
    return out;
  }, [isExpandedUniverse, catalogSymbols, baseSymbol, selectedAssets, errorsBySymbol]);

  const defaultResetCovered = useMemo(() => {
    if (!isExpandedUniverse) {
      const candidates = catalogSymbols.filter((s) => s !== baseSymbol);
      return candidates.length > 0 && candidates.every((s) => selectedSet.has(s));
    }
    const coreNonBase = CORE_5_SYMBOLS.filter(
      (s) => s !== baseSymbol && catalogSymbols.includes(s)
    );
    return (
      coreNonBase.length > 0 &&
      selectedAssets.length === coreNonBase.length &&
      coreNonBase.every((s) => selectedSet.has(s))
    );
  }, [isExpandedUniverse, catalogSymbols, baseSymbol, selectedAssets.length, selectedSet]);

  return (
    <section
      aria-label="Asset comparator controls"
      className="md:sticky md:top-0 md:z-20 bg-white dark:bg-[#131b2b] border border-slate-200 dark:border-slate-800 rounded-xl shadow-sm overflow-hidden"
    >
      {/* Row 1: Base selector + compact mobile toggle + color-coded asset toggle chips */}
      <div
        className={`px-3 md:px-4 py-3 flex flex-wrap items-center justify-between gap-2.5 md:gap-3 ${
          mobileControlsOpen ? "border-b" : "md:border-b"
        } border-slate-200 dark:border-slate-800`}
      >
        <div className="flex flex-wrap items-center gap-2.5 md:gap-3 min-w-0 flex-1">
          <div className="flex items-center gap-2 min-w-0 flex-1 md:flex-initial md:w-auto md:shrink-0">
            <label
              htmlFor="comparator-base-select"
              className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 shrink-0"
            >
              <span className="hidden sm:inline">Base (1.000)</span>
              <span className="sm:hidden">Base</span>
            </label>
            <select
              id="comparator-base-select"
              aria-label="Base asset"
              value={baseSymbol}
              onChange={(e) => onBaseChange(e.target.value)}
              className="min-w-0 flex-1 md:flex-initial max-w-full md:max-w-[230px] min-h-[44px] md:min-h-0 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] text-slate-900 dark:text-slate-100 text-base md:text-xs font-mono font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {baseGroups ? (
                <>
                  {BASE_GROUP_ORDER.map(({ group, label }) => {
                    const syms = baseGroups.grouped.get(group);
                    if (!syms || syms.length === 0) return null;
                    return (
                      <optgroup key={group} label={label}>
                        {syms.map((sym) => {
                          const meta = catalogBySymbol.get(sym) ?? instrumentBySymbol.get(sym);
                          return (
                            <option key={sym} value={sym}>
                              {meta ? `${sym} — ${meta.name}` : sym}
                            </option>
                          );
                        })}
                      </optgroup>
                    );
                  })}
                  {baseGroups.ungrouped.length > 0 && (
                    <optgroup label="Custom">
                      {baseGroups.ungrouped.map((sym) => {
                        const meta = catalogBySymbol.get(sym) ?? instrumentBySymbol.get(sym);
                        return (
                          <option key={sym} value={sym}>
                            {meta ? `${sym} — ${meta.name}` : sym}
                          </option>
                        );
                      })}
                    </optgroup>
                  )}
                </>
              ) : (
                catalogSymbols.map((sym) => {
                  const inst = instrumentBySymbol.get(sym);
                  return (
                    <option key={sym} value={sym}>
                      {inst ? `${sym} — ${inst.name}` : sym}
                    </option>
                  );
                })
              )}
            </select>
          </div>

          <button
            type="button"
            onClick={() => setMobileControlsOpen((open) => !open)}
            aria-expanded={mobileControlsOpen}
            className="md:hidden min-h-[44px] inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] text-xs font-medium text-slate-800 dark:text-slate-200 shrink-0"
          >
            <span>Controls ({selectedAssets.length})</span>
            {mobileControlsOpen ? (
              <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </button>

          <div className="h-5 w-px bg-slate-200 dark:bg-slate-800 hidden md:block" />

          <div
            className={`${
              mobileControlsOpen ? "flex" : "hidden"
            } md:flex flex-wrap items-center gap-1.5 min-w-0 w-full md:w-auto`}
            role="group"
            aria-label="Compared assets"
          >
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mr-1">
              Compare
              {isExpandedUniverse ? ` (${selectedAssets.length}/${MAX_COMPARATOR_ASSETS})` : ""}
            </span>
            {visibleChipSymbols.map((sym) => {
              const active = selectedSet.has(sym);
              const color = getAssetColor(sym, theme);
              const errorMsg = errorsBySymbol[sym];
              const instName =
                catalogBySymbol.get(sym)?.name ?? instrumentBySymbol.get(sym)?.name;
              return (
                <button
                  key={sym}
                  type="button"
                  data-testid={`comparator-chip-${sym}`}
                  aria-pressed={active}
                  title={
                    errorMsg
                      ? `${sym}: ${errorMsg}`
                      : instName
                        ? `Toggle ${sym} (${instName})`
                        : `Toggle ${sym}`
                  }
                  onClick={() => onToggleAsset(sym)}
                  style={active ? { borderColor: color } : undefined}
                  className={`inline-flex items-center gap-1.5 min-h-[44px] md:min-h-0 px-3 md:px-2.5 py-1 rounded-md border text-xs font-medium transition-colors ${
                    active
                      ? "bg-slate-200/80 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                      : "border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 opacity-70 hover:opacity-100"
                  }`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: color }}
                    aria-hidden="true"
                  />
                  <span className="font-mono">{sym}</span>
                  {errorMsg && (
                    <AlertTriangle
                      className="w-3.5 h-3.5 text-amber-500 shrink-0"
                      aria-label={`${sym} failed to load`}
                    />
                  )}
                </button>
              );
            })}

            {isExpandedUniverse && (
              <button
                ref={addAssetButtonRef}
                type="button"
                data-testid="comparator-add-asset"
                onClick={() => setPickerOpen((prev) => !prev)}
                className="inline-flex items-center gap-1 min-h-[44px] md:min-h-0 px-3 md:px-2.5 py-1 rounded-md border border-dashed border-cyan-500/70 bg-cyan-50/60 dark:bg-cyan-950/30 text-cyan-800 dark:text-cyan-200 hover:bg-cyan-100/70 dark:hover:bg-cyan-900/40 text-xs font-medium transition-colors"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Add Asset</span>
              </button>
            )}

            <button
              type="button"
              onClick={onSelectAllAssets}
              disabled={defaultResetCovered}
              aria-label="Select all compared assets"
              className="min-h-[44px] md:min-h-0 px-3 md:px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 disabled:opacity-45 text-xs font-medium transition-colors"
            >
              {isExpandedUniverse ? "Core 5" : "All"}
            </button>
            <button
              type="button"
              onClick={onClearAssets}
              disabled={selectedAssets.length === 0}
              aria-label="Clear compared assets"
              className="min-h-[44px] md:min-h-0 px-3 md:px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 disabled:opacity-45 text-xs font-medium transition-colors"
            >
              Clear
            </button>

            {isExpandedUniverse && onApplyPreset && (
              <div className="flex flex-wrap items-center gap-1.5 md:gap-1 min-w-0 md:ml-1 w-full md:w-auto">
                {COMPARATOR_PRESETS.filter((p) => p.id !== "core5").map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onApplyPreset(preset)}
                    className="min-h-[44px] md:min-h-0 px-3 md:px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] text-slate-600 dark:text-slate-300 hover:border-cyan-500 text-xs md:text-[11px] font-medium transition-colors"
                  >
                    {preset.label}
                  </button>
                ))}
                {(watchlists ?? [])
                  .map((wl) => ({
                    wl,
                    symbols: resolveWatchlistMembership(wl, effectiveCatalog).resolvedSymbols,
                  }))
                  .filter(({ symbols }) => symbols.length > 0)
                  .map(({ wl, symbols }) => (
                    <button
                      key={wl.id}
                      type="button"
                      data-testid={`comparator-watchlist-preset-${wl.id}`}
                      title={`Apply watchlist "${wl.name}" (${symbols.length > MAX_COMPARATOR_ASSETS ? `first ${MAX_COMPARATOR_ASSETS} assets` : `${symbols.length} assets`} vs ${baseSymbol})`}
                      onClick={() =>
                        onApplyPreset({
                          id: `wl:${wl.id}`,
                          label: wl.name,
                          base: baseSymbol,
                          assets: symbols
                            .filter((sym) => sym !== baseSymbol)
                            .slice(0, MAX_COMPARATOR_ASSETS),
                        })
                      }
                      className="inline-flex items-center gap-1 min-h-[44px] md:min-h-0 max-w-full px-3 md:px-2 py-1 rounded-md border border-cyan-500/40 bg-cyan-50/70 dark:bg-cyan-950/35 text-cyan-800 dark:text-cyan-200 hover:border-cyan-500 text-xs md:text-[11px] font-medium transition-colors"
                    >
                      <Star className="w-2.5 h-2.5 shrink-0" fill="currentColor" />
                      <span className="truncate max-w-[160px]">{wl.name}</span>
                    </button>
                  ))}
              </div>
            )}
          </div>
        </div>

        <AssetPickerPopover
          open={pickerOpen}
          onClose={handleClosePicker}
          anchorEl={addAssetButtonRef.current}
          catalog={effectiveCatalog}
          selectedSymbols={selectedAssets}
          excludedSymbols={[baseSymbol]}
          maxSelected={MAX_COMPARATOR_ASSETS}
          onSelectSymbol={(item) => {
            if (onSelectSearchResult) {
              onSelectSearchResult(item);
            } else {
              onToggleAsset(item.symbol);
            }
          }}
        />
      </div>

      {/* Row 2: Timeframes, Quick Zoom Presets, Lin/Log Scale, Sync Toggle */}
      <div
        className={`${
          mobileControlsOpen ? "flex" : "hidden"
        } md:flex flex-wrap items-center justify-between gap-3 px-3 md:px-4 py-2.5 bg-slate-50 dark:bg-[#101725]`}
      >
        <div className="flex items-center gap-2 min-w-0 max-w-full overflow-x-auto whitespace-nowrap">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400 shrink-0">
            Interval
          </span>
          <div
            className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b0f17] p-0.5 shrink-0"
            role="group"
            aria-label="Comparator timeframe"
          >
            {SUPPORTED_INTERVALS.map((tf) => {
              const active = tf === interval;
              return (
                <button
                  key={tf}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onIntervalChange(tf)}
                  className={`min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 px-2.5 py-1 rounded-md text-xs font-mono font-medium transition-colors ${
                    active
                      ? "bg-blue-600 text-white"
                      : "text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100"
                  }`}
                >
                  {tf}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 min-w-0 max-w-full">
          <div className="flex items-center gap-1.5 min-w-0 max-w-full overflow-x-auto">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 shrink-0">
              Zoom
            </span>
            <div
              className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b0f17] p-0.5 shrink-0"
              role="group"
              aria-label="Quick zoom range"
            >
              {ZOOM_RANGE_PRESETS.map((preset) => {
                const active = activePreset === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    aria-label={`Zoom ${PRESET_LABELS[preset]}`}
                    aria-pressed={active}
                    onClick={() => onSelectZoomPreset(preset)}
                    className={`min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 px-2 py-1 rounded-md text-xs font-mono font-medium transition-colors ${
                      active
                        ? "bg-blue-600 text-white"
                        : "text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100"
                    }`}
                  >
                    {PRESET_LABELS[preset]}
                  </button>
                );
              })}
            </div>
          </div>

          {onStdDevChange && (
            <>
              <div className="h-4 w-px bg-slate-200 dark:bg-slate-700 hidden md:block" />
              <div className="min-w-0 max-w-full overflow-x-auto">
                <StdDevSelector
                  value={stdDev}
                  onChange={onStdDevChange}
                  groupLabel="Comparator standard deviation"
                  testIdPrefix="comparator-sd"
                  label="Std Dev"
                  mobileTouch
                  onOpenInfo={
                    onOpenGuide ? () => onOpenGuide("comparator") : undefined
                  }
                  infoLabel="Explain Comparator and standard deviation bands"
                  infoTitle="Explain Comparator & ±σ bands"
                />
              </div>
            </>
          )}

          <div className="h-4 w-px bg-slate-200 dark:bg-slate-700 hidden md:block" />

          <div
            className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b0f17] p-0.5"
            role="group"
            aria-label="Comparator Y scale"
          >
            {(
              [
                { id: "linear", label: "Lin" },
                { id: "log", label: "Log" },
              ] as const
            ).map((opt) => {
              const active = scale === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onScaleChange(opt.id)}
                  className={`min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                    active
                      ? "bg-blue-600 text-white"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            aria-pressed={syncEnabled}
            aria-label="Synchronize charts"
            onClick={onToggleSync}
            className={`inline-flex items-center gap-1.5 min-h-[44px] md:min-h-0 px-3 md:px-2.5 py-1 rounded-md border text-xs font-medium transition-colors ${
              syncEnabled
                ? "bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-slate-100 border-blue-500"
                : "border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b0f17] text-slate-500 dark:text-slate-400"
            }`}
          >
            {syncEnabled ? (
              <Link2 className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
            ) : (
              <Unlink2 className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{syncEnabled ? "Sync: ON" : "Sync: OFF"}</span>
          </button>
        </div>
      </div>
    </section>
  );
}
