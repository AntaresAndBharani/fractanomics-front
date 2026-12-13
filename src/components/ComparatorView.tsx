import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, AlertTriangle } from "lucide-react";
import {
  DEFAULT_STD_DEV_OPTION,
  type Candle,
  type InfoGuideTab,
  type InstrumentSummary,
  type Interval,
  type NormPeriod,
  type PriceScaleModeOption,
  type StdDevOption,
  type ThemeMode,
} from "../types/market";
import {
  COMPARATOR_PERIODS,
  computeComparatorData,
  getDefaultZoomPreset,
  type ChartSyncHandle,
  type ComparatorDataset,
  type ComparatorSyncBus,
  type ZoomRangePreset,
} from "../utils/comparator";
import { formatUtcTimeOnly } from "../utils/format";
import { resolveSelectedAssets, type ComparatorUrlState } from "../utils/urlState";
import { ComparatorChart } from "./ComparatorChart";
import { ComparatorToolbar } from "./ComparatorToolbar";

interface ComparatorViewProps {
  instruments: readonly InstrumentSummary[];
  catalogSymbols: readonly string[];
  marketsLoading: boolean;
  marketsError: string | null;
  comparatorState: ComparatorUrlState;
  candlesBySymbol: Readonly<Record<string, readonly Candle[] | undefined>>;
  comparatorLoading: boolean;
  errorsBySymbol: Readonly<Record<string, string>>;
  latestUpdatedAt: string | null;
  theme: ThemeMode;
  dataset?: ComparatorDataset;
  escapeDisabled?: boolean;
  onUpdateComparator: (
    updater:
      | ComparatorUrlState
      | ((prev: ComparatorUrlState) => ComparatorUrlState),
    catalogSymbols?: readonly string[]
  ) => void;
  onRetryFailed: () => void;
  onRefreshAll: () => void;
  onOpenGuide?: (tab?: InfoGuideTab) => void;
}

export function ComparatorView({
  instruments,
  catalogSymbols,
  marketsLoading,
  marketsError,
  comparatorState,
  candlesBySymbol,
  comparatorLoading,
  errorsBySymbol,
  latestUpdatedAt,
  theme,
  dataset: datasetProp,
  escapeDisabled = false,
  onUpdateComparator,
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
      const nextSet = new Set(selectedAssets.filter((sym) => sym !== nextBase));
      nextSet.add(baseSymbol);
      const nextAssets = catalogSymbols.filter(
        (sym) => sym !== nextBase && nextSet.has(sym)
      );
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
      const currentSet = new Set(selectedAssets);
      if (currentSet.has(symbol)) {
        currentSet.delete(symbol);
      } else {
        currentSet.add(symbol);
      }
      const nextAssets = catalogSymbols.filter(
        (sym) => sym !== baseSymbol && currentSet.has(sym)
      );
      onUpdateComparator(
        (prev) => ({
          ...prev,
          base: baseSymbol,
          assets: nextAssets,
        }),
        catalogSymbols
      );
    },
    [selectedAssets, catalogSymbols, baseSymbol, onUpdateComparator]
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
    <main className="max-w-[1680px] mx-auto p-4 space-y-4">
      <ComparatorToolbar
        instruments={instruments}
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
        onBaseChange={handleBaseChange}
        onToggleAsset={handleToggleAsset}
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
          className="rounded-xl border border-amber-500/70 bg-amber-50 dark:bg-amber-950/30 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
        >
          <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300 font-medium">
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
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
            className="px-2.5 py-1 rounded border border-amber-500 text-amber-800 dark:text-amber-300 font-medium hover:opacity-80"
          >
            Retry failed symbols
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-500 dark:text-slate-400">
        <div className="flex flex-wrap items-center gap-2">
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
              className="text-blue-600 dark:text-blue-400 hover:underline font-medium shrink-0"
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
          className="bg-white dark:bg-[#131b2b] border border-slate-200 dark:border-slate-800 rounded-xl p-10 flex flex-col items-center justify-center text-center"
        >
          <div className="w-11 h-11 rounded-full bg-slate-100 dark:bg-slate-800 border border-rose-500 flex items-center justify-center text-rose-500 mb-3">
            <AlertCircle className="w-5 h-5" aria-hidden="true" />
          </div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1">
            Unable to load Base asset history ({baseSymbol})
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mb-4 font-mono">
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
            className="px-3.5 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium hover:opacity-90"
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
