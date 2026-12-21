import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, AlertTriangle } from "lucide-react";
import {
  DEFAULT_STD_DEV_OPTION,
  type Candle,
  type CatalogInstrument,
  type InfoGuideTab,
  type InstrumentSummary,
  type Interval,
  type NormPeriod,
  type PriceScaleModeOption,
  type SearchResultItem,
  type StdDevOption,
  type ThemeMode,
} from "../types/market";
import {
  COMPARATOR_PERIODS,
  computeComparatorData,
  getDefaultZoomPreset,
  type ChartSyncHandle,
  type ComparatorDataset,
  type ComparatorPreset,
  type ComparatorSyncBus,
  type ZoomRangePreset,
} from "../utils/comparator";
import { formatUtcTimeOnly } from "../utils/format";
import {
  MAX_COMPARATOR_ASSETS,
  resolveSelectedAssets,
  type ComparatorUrlState,
} from "../utils/urlState";
import type { PortfolioWatchlist } from "../types/portfolio";
import { ComparatorChart } from "./ComparatorChart";
import { ComparatorToolbar } from "./ComparatorToolbar";

interface ComparatorViewProps {
  instruments: readonly InstrumentSummary[];
  catalog?: readonly CatalogInstrument[];
  catalogSymbols: readonly string[];
  marketsLoading: boolean;
  marketsError: string | null;
  comparatorState: ComparatorUrlState;
  candlesBySymbol: Readonly<Record<string, readonly Candle[] | undefined>>;
  comparatorLoading: boolean;
  errorsBySymbol: Readonly<Record<string, string>>;
  latestUpdatedAt: string | null;
  theme: ThemeMode;
  watchlists?: readonly PortfolioWatchlist[];
  dataset?: ComparatorDataset;
  escapeDisabled?: boolean;
  onUpdateComparator: (
    updater:
      | ComparatorUrlState
      | ((prev: ComparatorUrlState) => ComparatorUrlState),
    catalogSymbols?: readonly string[]
  ) => void;
  onSelectSearchResult?: (item: CatalogInstrument | SearchResultItem) => void;
  onRetryFailed: () => void;
  onRefreshAll: () => void;
  onOpenGuide?: (tab?: InfoGuideTab) => void;
}

export function ComparatorView({
  instruments,
  catalog = [],
  catalogSymbols,
  marketsLoading,
  marketsError,
  comparatorState,
  candlesBySymbol,
  comparatorLoading,
  errorsBySymbol,
  latestUpdatedAt,
  theme,
  watchlists,
  dataset: datasetProp,
  escapeDisabled = false,
  onUpdateComparator,
  onSelectSearchResult,
  onRetryFailed,
  onRefreshAll,
  onOpenGuide,
}: ComparatorViewProps) {
  const baseSymbol = useMemo(() => {
    if (catalogSymbols.includes(comparatorState.base)) {
      return comparatorState.base;
    }
    if (catalogSymbols.includes("US500")) {
      return "US500";
    }
    return catalogSymbols[0] ?? comparatorState.base;
  }, [catalogSymbols, comparatorState.base]);

  const selectedAssets = useMemo(
    () =>
      resolveSelectedAssets(
        comparatorState.assets,
        baseSymbol,
        catalogSymbols
      ),
    [comparatorState.assets, baseSymbol, catalogSymbols]
  );

  const stdDev = comparatorState.sd ?? DEFAULT_STD_DEV_OPTION;

  const [activePreset, setActivePreset] = useState<ZoomRangePreset | null>(() =>
    getDefaultZoomPreset(comparatorState.interval)
  );
  const [maximizedPeriod, setMaximizedPeriod] = useState<NormPeriod | null>(
    null
  );
  const [hoveredIsoByPeriod, setHoveredIsoByPeriod] = useState<
    Record<NormPeriod, string | null>
  >({
    50: null,
    200: null,
    1000: null,
  });

  const handlesRef = useRef<Partial<Record<NormPeriod, ChartSyncHandle>>>({});
  const syncEnabledRef = useRef(comparatorState.sync);
  const timeRangeLockRef = useRef<NormPeriod | null>(null);
  const lastSyncedRangeRef = useRef<{ from: string; to: string } | null>(null);
  const crosshairLockRef = useRef<NormPeriod | null>(null);
  const lastIntervalRef = useRef<Interval>(comparatorState.interval);

  syncEnabledRef.current = comparatorState.sync;

  // Reset active zoom preset when timeframe changes (e.g. via browser Back/Forward or toolbar)
  useEffect(() => {
    if (lastIntervalRef.current !== comparatorState.interval) {
      lastIntervalRef.current = comparatorState.interval;
      lastSyncedRangeRef.current = null;
      setActivePreset(getDefaultZoomPreset(comparatorState.interval));
      setHoveredIsoByPeriod({ 50: null, 200: null, 1000: null });
    }
  }, [comparatorState.interval]);

  const dataset = useMemo(
    () =>
      datasetProp ??
      computeComparatorData({
        baseSymbol,
        comparedSymbols: selectedAssets,
        candlesBySymbol,
      }),
    [datasetProp, baseSymbol, selectedAssets, candlesBySymbol]
  );

  const syncBus = useMemo<ComparatorSyncBus>(
    () => ({
      register: (period, handle) => {
        if (handle) {
          handlesRef.current[period] = handle;
        } else {
          delete handlesRef.current[period];
        }
      },
      onVisibleTimeRangeChange: (sourcePeriod, range) => {
        if (timeRangeLockRef.current !== null) {
          return;
        }
        const prevSynced = lastSyncedRangeRef.current;
        if (
          prevSynced &&
          prevSynced.from === range.from &&
          prevSynced.to === range.to
        ) {
          return;
        }
        setActivePreset(null);
        if (!syncEnabledRef.current) {
          return;
        }
        lastSyncedRangeRef.current = range;
        timeRangeLockRef.current = sourcePeriod;
        try {
          for (const targetPeriod of COMPARATOR_PERIODS) {
            if (targetPeriod === sourcePeriod) continue;
            handlesRef.current[targetPeriod]?.setVisibleTimeRange(range);
          }
        } finally {
          timeRangeLockRef.current = null;
        }
      },
      onCrosshairIsoChange: (sourcePeriod, isoDate) => {
        if (crosshairLockRef.current !== null) {
          return;
        }
        if (syncEnabledRef.current) {
          setHoveredIsoByPeriod({
            50: isoDate,
            200: isoDate,
            1000: isoDate,
          });
          crosshairLockRef.current = sourcePeriod;
          try {
            for (const targetPeriod of COMPARATOR_PERIODS) {
              if (targetPeriod === sourcePeriod) continue;
              handlesRef.current[targetPeriod]?.syncCrosshair(isoDate);
            }
          } finally {
            crosshairLockRef.current = null;
          }
        } else {
          setHoveredIsoByPeriod((prev) =>
            prev[sourcePeriod] === isoDate
              ? prev
              : { ...prev, [sourcePeriod]: isoDate }
          );
        }
      },
    }),
    []
  );

  const handleBaseChange = useCallback(
    (nextBase: string) => {
      if (nextBase === baseSymbol) return;
      const nextAssets = [
        baseSymbol,
        ...selectedAssets.filter((sym) => sym !== nextBase && sym !== baseSymbol),
      ].slice(0, MAX_COMPARATOR_ASSETS);
      onUpdateComparator(
        (prev) => ({
          ...prev,
          base: nextBase,
          assets: nextAssets,
        }),
        catalogSymbols
      );
    },
    [baseSymbol, selectedAssets, catalogSymbols, onUpdateComparator]
  );

  const handleToggleAsset = useCallback(
    (symbol: string) => {
      if (symbol === baseSymbol) return;
      const currentSet = new Set(selectedAssets);
      if (currentSet.has(symbol)) {
        const nextAssets = selectedAssets.filter((sym) => sym !== symbol);
        onUpdateComparator(
          (prev) => ({
            ...prev,
            base: baseSymbol,
            assets: nextAssets,
          }),
          catalogSymbols
        );
        return;
      }
      if (selectedAssets.length >= MAX_COMPARATOR_ASSETS) {
        return;
      }
      const nextAssets = [...selectedAssets, symbol];
      onUpdateComparator(
        (prev) => ({
          ...prev,
          base: baseSymbol,
          assets: nextAssets,
        }),
        catalogSymbols.includes(symbol) ? catalogSymbols : [...catalogSymbols, symbol]
      );
    },
    [selectedAssets, catalogSymbols, baseSymbol, onUpdateComparator]
  );

  const handlePickerSelect = useCallback(
    (item: CatalogInstrument | SearchResultItem) => {
      onSelectSearchResult?.(item);
      handleToggleAsset(item.symbol);
    },
    [onSelectSearchResult, handleToggleAsset]
  );

  const handleApplyPreset = useCallback(
    (preset: ComparatorPreset) => {
      const nextBase = catalogSymbols.includes(preset.base)
        ? preset.base
        : baseSymbol;
      const nextAssets = preset.assets
        .filter((sym) => sym !== nextBase && catalogSymbols.includes(sym))
        .slice(0, MAX_COMPARATOR_ASSETS);
      onUpdateComparator(
        (prev) => ({
          ...prev,
          base: nextBase,
          assets: nextAssets,
        }),
        catalogSymbols
      );
    },
    [baseSymbol, catalogSymbols, onUpdateComparator]
  );

  const handleSelectAllAssets = useCallback(() => {
    onUpdateComparator(
      (prev) => ({
        ...prev,
        base: baseSymbol,
        assets: null,
      }),
      catalogSymbols
    );
  }, [baseSymbol, catalogSymbols, onUpdateComparator]);

  const handleClearAssets = useCallback(() => {
    onUpdateComparator(
      (prev) => ({
        ...prev,
        base: baseSymbol,
        assets: [],
      }),
      catalogSymbols
    );
  }, [baseSymbol, catalogSymbols, onUpdateComparator]);

  const handleIntervalChange = useCallback(
    (nextInterval: Interval) => {
      if (nextInterval === comparatorState.interval) return;
      lastSyncedRangeRef.current = null;
      setHoveredIsoByPeriod({ 50: null, 200: null, 1000: null });
      setActivePreset(getDefaultZoomPreset(nextInterval));
      onUpdateComparator(
        (prev) => ({
          ...prev,
          base: baseSymbol,
          interval: nextInterval,
        }),
        catalogSymbols
      );
    },
    [comparatorState.interval, baseSymbol, catalogSymbols, onUpdateComparator]
  );

  const handleSelectZoomPreset = useCallback((preset: ZoomRangePreset) => {
    lastSyncedRangeRef.current = null;
    setActivePreset(preset);
    for (const period of COMPARATOR_PERIODS) {
      handlesRef.current[period]?.applyPreset(preset);
    }
  }, []);

  const handleScaleChange = useCallback(
    (nextScale: PriceScaleModeOption) => {
      if (nextScale === comparatorState.scale) return;
      onUpdateComparator(
        (prev) => ({
          ...prev,
          base: baseSymbol,
          scale: nextScale,
        }),
        catalogSymbols
      );
    },
    [comparatorState.scale, baseSymbol, catalogSymbols, onUpdateComparator]
  );

  const handleStdDevChange = useCallback(
    (nextSd: StdDevOption) => {
      if (nextSd === stdDev) return;
      onUpdateComparator(
        (prev) => ({
          ...prev,
          base: baseSymbol,
          sd: nextSd,
        }),
        catalogSymbols
      );
    },
    [stdDev, baseSymbol, catalogSymbols, onUpdateComparator]
  );

  const handleToggleSync = useCallback(() => {
    const nextSync = !comparatorState.sync;
    lastSyncedRangeRef.current = null;
    onUpdateComparator(
      (prev) => ({
        ...prev,
        base: baseSymbol,
        sync: nextSync,
      }),
      catalogSymbols
    );

    if (nextSync) {
      // Align all visible charts to the leading active chart's time range
      let anchorPeriod: NormPeriod | null = null;
      let anchorRange: { from: string; to: string } | null = null;
      for (const period of COMPARATOR_PERIODS) {
        const range = handlesRef.current[period]?.getVisibleTimeRange() ?? null;
        if (range) {
          anchorPeriod = period;
          anchorRange = range;
          break;
        }
      }
      if (anchorPeriod && anchorRange) {
        timeRangeLockRef.current = anchorPeriod;
        try {
          for (const period of COMPARATOR_PERIODS) {
            if (period === anchorPeriod) continue;
            handlesRef.current[period]?.setVisibleTimeRange(anchorRange);
          }
        } finally {
          timeRangeLockRef.current = null;
        }
      }
    }
  }, [comparatorState.sync, baseSymbol, catalogSymbols, onUpdateComparator]);

  const handleToggleMaximize = useCallback((period: NormPeriod) => {
    setMaximizedPeriod((prev) => (prev === period ? null : period));
  }, []);

  const hasBaseCandles = Boolean(candlesBySymbol[baseSymbol]);
  const baseError = errorsBySymbol[baseSymbol] ?? null;
  const nonBaseErrors = useMemo(
    () =>
      Object.entries(errorsBySymbol).filter(([sym]) => sym !== baseSymbol),
    [errorsBySymbol, baseSymbol]
  );
  const showGlobalError =
    !comparatorLoading &&
    !hasBaseCandles &&
    (Boolean(baseError) ||
      (!marketsLoading && Boolean(marketsError) && instruments.length === 0));

  return (
    <main className="max-w-[1680px] mx-auto p-3 md:p-4 space-y-3 md:space-y-4">
      <ComparatorToolbar
        instruments={instruments}
        catalog={catalog}
        catalogSymbols={catalogSymbols}
        baseSymbol={baseSymbol}
        selectedAssets={selectedAssets}
        errorsBySymbol={errorsBySymbol}
        interval={comparatorState.interval}
        activePreset={activePreset}
        scale={comparatorState.scale}
        syncEnabled={comparatorState.sync}
        stdDev={stdDev}
        theme={theme}
        watchlists={watchlists}
        onBaseChange={handleBaseChange}
        onToggleAsset={handleToggleAsset}
        onSelectSearchResult={handlePickerSelect}
        onApplyPreset={handleApplyPreset}
        onSelectAllAssets={handleSelectAllAssets}
        onClearAssets={handleClearAssets}
        onIntervalChange={handleIntervalChange}
        onSelectZoomPreset={handleSelectZoomPreset}
        onScaleChange={handleScaleChange}
        onToggleSync={handleToggleSync}
        onStdDevChange={handleStdDevChange}
        onOpenGuide={onOpenGuide}
      />

      {!showGlobalError && nonBaseErrors.length > 0 && (
        <div
          role="status"
          data-testid="comparator-partial-error"
          className="rounded-xl border border-amber-500/70 bg-amber-50 dark:bg-amber-950/30 px-3 md:px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
        >
          <div className="flex items-start sm:items-center gap-2 text-amber-800 dark:text-amber-300 font-medium min-w-0 flex-1">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
            <span className="break-words min-w-0">
              Partial load:{" "}
              {nonBaseErrors
                .map(([sym, msg]) => `${sym} (${msg})`)
                .join("; ")}
              . Plotting remaining assets.
            </span>
          </div>
          <button
            type="button"
            onClick={onRetryFailed}
            className="min-h-[44px] md:min-h-0 px-3 md:px-2.5 py-1 rounded border border-amber-500 text-amber-800 dark:text-amber-300 font-medium hover:opacity-80 shrink-0"
          >
            Retry failed symbols
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-500 dark:text-slate-400">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="font-mono text-slate-800 dark:text-slate-200">
            Ratio = Norm(Asset, N) / Norm(Base, N)
          </span>
          <span>•</span>
          <span>
            {stdDev === "off"
              ? "Exact UTC date intersection (no weekend forward-fill)"
              : `Rolling log-space ±${stdDev}σ bands (window N, expanding warmup ≥20)`}
          </span>
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden lg:inline">
            Scroll wheel to zoom • Drag horizontally to pan • Maximize any chart for fullscreen
          </span>
          {onOpenGuide && (
            <button
              type="button"
              onClick={() => onOpenGuide("playbook")}
              data-testid="comparator-formula-guide"
              className="min-h-[44px] md:min-h-0 inline-flex items-center text-blue-600 dark:text-blue-400 hover:underline font-medium shrink-0"
            >
              How to read &amp; trade?
            </button>
          )}
        </div>
      </div>

      {showGlobalError ? (
        <section
          role="alert"
          data-testid="comparator-error"
          className="bg-white dark:bg-[#131b2b] border border-slate-200 dark:border-slate-800 rounded-xl p-6 sm:p-10 flex flex-col items-center justify-center text-center"
        >
          <div className="w-11 h-11 rounded-full bg-slate-100 dark:bg-slate-800 border border-rose-500 flex items-center justify-center text-rose-500 mb-3">
            <AlertCircle className="w-5 h-5" aria-hidden="true" />
          </div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1">
            Unable to load Base asset history ({baseSymbol})
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mb-4 font-mono break-words">
            {baseError ?? marketsError ?? "Market data unavailable"}
          </p>
          <button
            type="button"
            onClick={() => {
              onRetryFailed();
              if (marketsError) {
                onRefreshAll();
              }
            }}
            className="min-h-[44px] md:min-h-0 px-4 md:px-3.5 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium hover:opacity-90"
          >
            Retry Request
          </button>
        </section>
      ) : (
        <div className="space-y-5">
          {COMPARATOR_PERIODS.map((period) => (
            <ComparatorChart
              key={period}
              period={period}
              baseSymbol={baseSymbol}
              selectedAssetCount={selectedAssets.length}
              data={dataset.byPeriod[period]}
              sharedUnionIsoDates={dataset.sharedUnionIsoDates}
              interval={comparatorState.interval}
              scale={comparatorState.scale}
              stdDev={stdDev}
              theme={theme}
              loading={comparatorLoading}
              hoveredIsoDate={hoveredIsoByPeriod[period]}
              isMaximized={maximizedPeriod === period}
              escapeDisabled={escapeDisabled}
              syncBus={syncBus}
              onToggleMaximize={handleToggleMaximize}
              onSwitchDaily={() => handleIntervalChange("1D")}
              onSelectAllAssets={handleSelectAllAssets}
            />
          ))}
        </div>
      )}

      <footer className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#101725] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
        <div className="flex flex-wrap items-center gap-3">
          <span>
            Base: <strong className="font-mono text-slate-800 dark:text-slate-200">{baseSymbol}</strong>{" "}
            ({selectedAssets.length} compared)
          </span>
          <span>•</span>
          <span className="font-mono tabular-nums">
            Updated: {formatUtcTimeOnly(latestUpdatedAt)}
          </span>
        </div>
        <div className="font-mono">TradingView Lightweight Charts • FastAPI</div>
      </footer>
    </main>
  );
}
