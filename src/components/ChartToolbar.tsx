import { useState, type ReactNode } from "react";
import { SlidersHorizontal } from "lucide-react";
import { useIsMobile } from "../hooks/useIsMobile";
import {
  DEFAULT_STD_DEV_OPTION,
  MA_SPEED_AVG_LIMITS,
  MA_SPEED_AVG_PRESETS,
  SUPPORTED_INTERVALS,
  type ChartType,
  type Interval,
  type NormPeriod,
  type PriceScaleModeOption,
  type StdDevOption,
} from "../types/market";
import { ChartControlsSheet } from "./ChartControlsSheet";
import { StdDevSelector } from "./StdDevSelector";

interface ChartToolbarProps {
  interval: Interval;
  onIntervalChange: (interval: Interval) => void;
  onFitAll: () => void;
  priceScaleMode: PriceScaleModeOption;
  onPriceScaleModeChange: (mode: PriceScaleModeOption) => void;
  chartType: ChartType;
  onChartTypeChange: (type: ChartType) => void;
  showVolume: boolean;
  onToggleVolume: () => void;
  showSma20: boolean;
  onToggleSma20: () => void;
  showEma50: boolean;
  onToggleEma50: () => void;
  showSma200: boolean;
  onToggleSma200: () => void;
  showSma1000: boolean;
  onToggleSma1000: () => void;
  showIndexNorm: boolean;
  onToggleIndexNorm: () => void;
  showNorm50: boolean;
  showNorm200: boolean;
  showNorm1000: boolean;
  onToggleNormPeriod: (period: NormPeriod) => void;
  normStdDev?: StdDevOption;
  onNormStdDevChange?: (next: StdDevOption) => void;
  showMaSpeed?: boolean;
  onToggleMaSpeed?: () => void;
  showMaSpeed50?: boolean;
  showMaSpeed200?: boolean;
  showMaSpeed1000?: boolean;
  onToggleMaSpeedPeriod?: (period: NormPeriod) => void;
  maSpeedAvgOverride?: number | null;
  onMaSpeedAvgOverrideChange?: (next: number | null) => void;
  onOpenGuide?: () => void;
  onOpenMaSpeedGuide?: () => void;
  strategyControl?: ReactNode;
}

export function ChartToolbar({
  interval,
  onIntervalChange,
  onFitAll,
  priceScaleMode,
  onPriceScaleModeChange,
  chartType,
  onChartTypeChange,
  showVolume,
  onToggleVolume,
  showSma20,
  onToggleSma20,
  showEma50,
  onToggleEma50,
  showSma200,
  onToggleSma200,
  showSma1000,
  onToggleSma1000,
  showIndexNorm,
  onToggleIndexNorm,
  showNorm50,
  showNorm200,
  showNorm1000,
  onToggleNormPeriod,
  normStdDev = DEFAULT_STD_DEV_OPTION,
  onNormStdDevChange,
  showMaSpeed = false,
  onToggleMaSpeed,
  showMaSpeed50 = false,
  showMaSpeed200 = true,
  showMaSpeed1000 = false,
  onToggleMaSpeedPeriod,
  maSpeedAvgOverride = null,
  onMaSpeedAvgOverrideChange,
  onOpenGuide,
  onOpenMaSpeedGuide,
  strategyControl,
}: ChartToolbarProps) {
  const isMobile = useIsMobile();
  const [controlsOpen, setControlsOpen] = useState(false);
  const [prevAvgOverride, setPrevAvgOverride] = useState<number | null>(
    maSpeedAvgOverride
  );
  const [avgDraft, setAvgDraft] = useState<string>(() =>
    maSpeedAvgOverride !== null ? String(maSpeedAvgOverride) : ""
  );
  const [avgError, setAvgError] = useState(false);

  if (prevAvgOverride !== maSpeedAvgOverride) {
    setPrevAvgOverride(maSpeedAvgOverride);
    const trimmed = avgDraft.trim();
    const parsedDraft =
      trimmed === "" ? null : /^\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN;
    if (parsedDraft !== maSpeedAvgOverride) {
      setAvgDraft(maSpeedAvgOverride !== null ? String(maSpeedAvgOverride) : "");
      setAvgError(false);
    }
  }

  const handleAvgDraftChange = (raw: string) => {
    setAvgDraft(raw);
    const trimmed = raw.trim();
    if (trimmed === "") {
      setAvgError(false);
      setPrevAvgOverride(null);
      onMaSpeedAvgOverrideChange?.(null);
      return;
    }
    if (!/^\d+$/.test(trimmed)) {
      setAvgError(true);
      return;
    }
    const parsed = Number(trimmed);
    if (
      !Number.isInteger(parsed) ||
      parsed < MA_SPEED_AVG_LIMITS.min ||
      parsed > MA_SPEED_AVG_LIMITS.max
    ) {
      setAvgError(true);
      return;
    }
    setAvgError(false);
    setPrevAvgOverride(parsed);
    onMaSpeedAvgOverrideChange?.(parsed);
  };

  const handleSelectMatchMa = () => {
    setAvgDraft("");
    setAvgError(false);
    setPrevAvgOverride(null);
    onMaSpeedAvgOverrideChange?.(null);
  };

  const handleSelectAvgPreset = (preset: number) => {
    setAvgDraft(String(preset));
    setAvgError(false);
    setPrevAvgOverride(preset);
    onMaSpeedAvgOverrideChange?.(preset);
  };

  const normPeriods: ReadonlyArray<{
    period: NormPeriod;
    active: boolean;
    borderClass: string;
  }> = [
    { period: 50, active: showIndexNorm && showNorm50, borderClass: "border-teal-500" },
    { period: 200, active: showIndexNorm && showNorm200, borderClass: "border-orange-500" },
    { period: 1000, active: showIndexNorm && showNorm1000, borderClass: "border-indigo-500" },
  ];

  const maSpeedPeriods: ReadonlyArray<{
    period: NormPeriod;
    active: boolean;
    borderClass: string;
  }> = [
    { period: 50, active: showMaSpeed && showMaSpeed50, borderClass: "border-teal-500" },
    { period: 200, active: showMaSpeed && showMaSpeed200, borderClass: "border-orange-500" },
    { period: 1000, active: showMaSpeed && showMaSpeed1000, borderClass: "border-indigo-500" },
  ];

  const activeIndicatorCount =
    (showVolume ? 1 : 0) +
    (showSma20 ? 1 : 0) +
    (showEma50 ? 1 : 0) +
    (showSma200 ? 1 : 0) +
    (showSma1000 ? 1 : 0) +
    (showIndexNorm ? 1 : 0) +
    (showMaSpeed ? 1 : 0);

  if (isMobile) {
    return (
      <div className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#101725] divide-y divide-slate-200/70 dark:divide-slate-800/70">
        {/* Compact Row 1: Horizontally scrollable timeframes + All */}
        <div className="px-2.5 py-1.5 flex items-center gap-1.5">
          <div
            className="flex-1 min-w-0 flex items-center gap-1 overflow-x-auto whitespace-nowrap thin-scrollbar"
            role="group"
            aria-label="Timeframe selector"
          >
            {SUPPORTED_INTERVALS.map((tf) => {
              const active = tf === interval;
              return (
                <button
                  key={tf}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onIntervalChange(tf)}
                  className={`shrink-0 min-h-[38px] px-2.5 rounded-md text-xs font-medium transition-colors ${
                    active
                      ? "bg-blue-600 text-white"
                      : "text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800"
                  }`}
                >
                  {tf}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={onFitAll}
            aria-label="Fit entire asset history"
            className="shrink-0 min-h-[38px] px-3 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b0f17] text-slate-700 dark:text-slate-200 text-xs font-semibold"
          >
            All
          </button>
        </div>

        {/* Compact Row 2: Indicators Sheet Trigger + Strategy Control */}
        <div className="px-2.5 py-1.5 flex items-center gap-2">
          <button
            type="button"
            data-testid="mobile-chart-controls-btn"
            aria-haspopup="dialog"
            aria-expanded={controlsOpen}
            onClick={() => setControlsOpen(true)}
            className="flex-1 min-w-0 min-h-[44px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b0f17] text-slate-800 dark:text-slate-100 text-xs font-medium flex items-center justify-between gap-2"
          >
            <span className="inline-flex items-center gap-1.5 truncate">
              <SlidersHorizontal className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
              <span className="truncate">Indicators</span>
            </span>
            <span className="font-mono text-[11px] text-blue-600 dark:text-blue-400 shrink-0">
              {activeIndicatorCount} on
            </span>
          </button>

          {strategyControl && (
            <div className="shrink-0 flex items-center">{strategyControl}</div>
          )}
        </div>

        <ChartControlsSheet
          open={controlsOpen}
          onClose={() => setControlsOpen(false)}
          priceScaleMode={priceScaleMode}
          onPriceScaleModeChange={onPriceScaleModeChange}
          chartType={chartType}
          onChartTypeChange={onChartTypeChange}
          showVolume={showVolume}
          onToggleVolume={onToggleVolume}
          showSma20={showSma20}
          onToggleSma20={onToggleSma20}
          showEma50={showEma50}
          onToggleEma50={onToggleEma50}
          showSma200={showSma200}
          onToggleSma200={onToggleSma200}
          showSma1000={showSma1000}
          onToggleSma1000={onToggleSma1000}
          showIndexNorm={showIndexNorm}
          onToggleIndexNorm={onToggleIndexNorm}
          showNorm50={showNorm50}
          showNorm200={showNorm200}
          showNorm1000={showNorm1000}
          onToggleNormPeriod={onToggleNormPeriod}
          normStdDev={normStdDev}
          onNormStdDevChange={onNormStdDevChange}
          showMaSpeed={showMaSpeed}
          onToggleMaSpeed={onToggleMaSpeed}
          showMaSpeed50={showMaSpeed50}
          showMaSpeed200={showMaSpeed200}
          showMaSpeed1000={showMaSpeed1000}
          onToggleMaSpeedPeriod={onToggleMaSpeedPeriod}
          maSpeedAvgOverride={maSpeedAvgOverride}
          avgDraft={avgDraft}
          avgError={avgError}
          onAvgDraftChange={handleAvgDraftChange}
          onSelectMatchMa={handleSelectMatchMa}
          onSelectAvgPreset={handleSelectAvgPreset}
          onOpenGuide={onOpenGuide}
          onOpenMaSpeedGuide={onOpenMaSpeedGuide}
        />
      </div>
    );
  }

  return (
    <div className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#101725] divide-y divide-slate-200/70 dark:divide-slate-800/70">
      {/* Row 1: Timeframes + All + Lin/Log + Candles/HA/Line */}
      <div className="px-4 py-2 flex flex-wrap items-center justify-between gap-2">
        <div
          className="flex items-center gap-1 overflow-x-auto whitespace-nowrap"
          role="group"
          aria-label="Timeframe selector"
        >
          {SUPPORTED_INTERVALS.map((tf) => {
            const active = tf === interval;
            return (
              <button
                key={tf}
                type="button"
                aria-pressed={active}
                onClick={() => onIntervalChange(tf)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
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

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onFitAll}
            aria-label="Fit entire asset history"
            className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b0f17] text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-800 text-xs font-semibold transition-colors"
          >
            All
          </button>

          <div
            className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b0f17] p-0.5"
            role="group"
            aria-label="Price scale mode"
          >
            {(
              [
                { id: "linear", label: "Lin" },
                { id: "log", label: "Log" },
              ] as const
            ).map((item) => {
              const active = priceScaleMode === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onPriceScaleModeChange(item.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                    active
                      ? "bg-blue-600 text-white"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          <div
            className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b0f17] p-0.5"
            role="group"
            aria-label="Chart series type"
          >
            {(
              [
                { id: "candlestick", label: "Candles" },
                { id: "heikinAshi", label: "HA" },
                { id: "line", label: "Line" },
              ] as const
            ).map((item) => {
              const active = chartType === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onChartTypeChange(item.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                    active
                      ? "bg-blue-600 text-white"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Row 2: Price Overlays + Index Normalization */}
      <div className="px-4 py-2 flex flex-wrap items-center justify-between gap-2">
        <div
          className="inline-flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Price overlays"
        >
          <button
            type="button"
            aria-pressed={showVolume}
            onClick={onToggleVolume}
            className={`px-2.5 py-1 rounded-md border text-xs font-medium transition-colors ${
              showVolume
                ? "bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-slate-100 border-blue-500"
                : "border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400"
            }`}
          >
            Vol
          </button>
          <button
            type="button"
            aria-pressed={showSma20}
            onClick={onToggleSma20}
            className={`px-2.5 py-1 rounded-md border text-xs font-medium transition-colors ${
              showSma20
                ? "bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-slate-100 border-sky-500"
                : "border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400"
            }`}
          >
            SMA 20
          </button>
          <button
            type="button"
            aria-pressed={showEma50}
            onClick={onToggleEma50}
            className={`px-2.5 py-1 rounded-md border text-xs font-medium transition-colors ${
              showEma50
                ? "bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-slate-100 border-amber-500"
                : "border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400"
            }`}
          >
            EMA 50
          </button>
          <button
            type="button"
            aria-pressed={showSma200}
            onClick={onToggleSma200}
            className={`px-2.5 py-1 rounded-md border text-xs font-medium transition-colors ${
              showSma200
                ? "bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-slate-100 border-violet-500"
                : "border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400"
            }`}
          >
            SMA 200
          </button>
          <button
            type="button"
            aria-pressed={showSma1000}
            onClick={onToggleSma1000}
            className={`px-2.5 py-1 rounded-md border text-xs font-medium transition-colors ${
              showSma1000
                ? "bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-slate-100 border-pink-500"
                : "border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400"
            }`}
          >
            SMA 1000
          </button>
        </div>

        <div
          className="inline-flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Index normalization"
        >
          <button
            type="button"
            aria-pressed={showIndexNorm}
            onClick={onToggleIndexNorm}
            className={`px-2.5 py-1 rounded-md border text-xs font-medium transition-colors ${
              showIndexNorm
                ? "bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-slate-100 border-teal-500"
                : "border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400"
            }`}
          >
            Idx Norm
          </button>
          <div
            className={`inline-flex items-center gap-1 pl-1.5 border-l border-slate-200 dark:border-slate-700 transition-opacity ${
              showIndexNorm ? "opacity-100" : "opacity-60"
            }`}
          >
            {normPeriods.map(({ period, active, borderClass }) => (
              <button
                key={period}
                type="button"
                title={`Index Normalization ${period}`}
                aria-pressed={active}
                onClick={() => onToggleNormPeriod(period)}
                className={`px-2 py-1 rounded-md border text-xs font-mono font-medium transition-colors ${
                  active
                    ? `bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-slate-100 ${borderClass}`
                    : "border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400"
                }`}
              >
                {period}
              </button>
            ))}
          </div>
          {onNormStdDevChange && (
            <div className="inline-flex items-center pl-1.5 border-l border-slate-200 dark:border-slate-700">
              <StdDevSelector
                value={normStdDev}
                onChange={onNormStdDevChange}
                groupLabel="Index normalization standard deviation"
                testIdPrefix="terminal-sd"
                compact
                dimmed={!showIndexNorm}
                label="σ"
                onOpenInfo={onOpenGuide}
                infoLabel="Explain Normalized Index"
                infoTitle="Explain Normalized Index & ±σ bands"
              />
            </div>
          )}
          {strategyControl && (
            <div className="inline-flex items-center pl-1.5 border-l border-slate-200 dark:border-slate-700">
              {strategyControl}
            </div>
          )}
        </div>
      </div>

      {/* Row 3: MA Speed Indicator */}
      <div
        className="px-4 py-2 flex flex-wrap items-center justify-between gap-2"
        role="group"
        aria-label="MA Speed indicator"
      >
        <div className="inline-flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="ma-speed-toggle"
            aria-pressed={showMaSpeed}
            onClick={() => onToggleMaSpeed?.()}
            className={`px-2.5 py-1 rounded-md border text-xs font-medium transition-colors ${
              showMaSpeed
                ? "bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-slate-100 border-orange-500"
                : "border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400"
            }`}
          >
            MA Speed
          </button>

          <div
            className={`inline-flex items-center gap-1 pl-1.5 border-l border-slate-200 dark:border-slate-700 transition-opacity ${
              showMaSpeed ? "opacity-100" : "opacity-60"
            }`}
          >
            {maSpeedPeriods.map(({ period, active, borderClass }) => (
              <button
                key={period}
                type="button"
                data-testid={`ma-speed-period-${period}`}
                aria-label={`MA Speed ${period}`}
                title={`MA Speed ${period}`}
                aria-pressed={active}
                onClick={() => onToggleMaSpeedPeriod?.(period)}
                className={`px-2 py-1 rounded-md border text-xs font-mono font-medium transition-colors ${
                  active
                    ? `bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-slate-100 ${borderClass}`
                    : "border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400"
                }`}
              >
                {period}
              </button>
            ))}
          </div>

          <div
            className={`inline-flex flex-wrap items-center gap-1.5 pl-1.5 border-l border-slate-200 dark:border-slate-700 transition-opacity ${
              showMaSpeed ? "opacity-100" : "opacity-75 focus-within:opacity-100"
            }`}
          >
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 shrink-0">
              Avg
            </span>
            <button
              type="button"
              data-testid="ma-speed-avg-match"
              aria-label="Match MA period for MA Speed average"
              aria-pressed={maSpeedAvgOverride === null && !avgError}
              title="Average speed over the same period as each selected MA"
              onClick={handleSelectMatchMa}
              className={`px-2 py-1 rounded-md border text-xs font-mono font-medium transition-colors ${
                maSpeedAvgOverride === null && !avgError
                  ? "bg-blue-600 text-white border-blue-600"
                  : "border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b0f17] text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100"
              }`}
            >
              MA
            </button>

            <div
              className={`inline-flex items-center gap-1 rounded-md border bg-white dark:bg-[#0b0f17] px-1.5 py-0.5 ${
                avgError
                  ? "border-rose-500 focus-within:ring-1 focus-within:ring-rose-500"
                  : "border-slate-200 dark:border-slate-700 focus-within:ring-1 focus-within:ring-blue-500"
              }`}
            >
              <input
                type="text"
                inputMode="numeric"
                value={avgDraft}
                onChange={(e) => handleAvgDraftChange(e.target.value)}
                data-testid="ma-speed-avg-input"
                aria-label="MA Speed custom average period in bars"
                aria-invalid={avgError}
                placeholder="Custom K"
                className="w-16 bg-transparent text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
              />
              <span className="text-[11px] font-mono text-slate-400 dark:text-slate-500">
                bars
              </span>
            </div>

            <div
              className="hidden sm:inline-flex items-center gap-1"
              aria-label="MA Speed average presets"
            >
              {MA_SPEED_AVG_PRESETS.map((preset) => {
                const active = maSpeedAvgOverride === preset && !avgError;
                return (
                  <button
                    key={preset}
                    type="button"
                    data-testid={`ma-speed-avg-preset-${preset}`}
                    aria-label={`Set MA Speed average to ${preset} bars`}
                    aria-pressed={active}
                    onClick={() => handleSelectAvgPreset(preset)}
                    className={`px-1.5 py-0.5 rounded border text-xs font-mono transition-colors ${
                      active
                        ? "bg-blue-600 text-white border-blue-600"
                        : "border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b0f17] text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100"
                    }`}
                  >
                    {preset}
                  </button>
                );
              })}
            </div>

            {avgError && (
              <span
                data-testid="ma-speed-avg-error"
                className="text-xs font-mono text-rose-600 dark:text-rose-400"
              >
                {MA_SPEED_AVG_LIMITS.min}–{MA_SPEED_AVG_LIMITS.max}
              </span>
            )}
          </div>

          {(onOpenMaSpeedGuide || onOpenGuide) && (
            <button
              type="button"
              data-testid="ma-speed-info"
              aria-label="Explain MA Speed"
              title="Explain MA Speed & period average"
              onClick={() => (onOpenMaSpeedGuide ?? onOpenGuide)?.()}
              className="inline-flex items-center justify-center w-6 h-6 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b0f17] text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 text-xs font-mono font-bold transition-colors shrink-0"
            >
              ?
            </button>
          )}
        </div>

        <div className="hidden md:flex items-center gap-3 text-[11px] font-mono text-slate-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-4 h-0.5 bg-slate-600 dark:bg-slate-300" />
            Current
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-4 border-t border-dashed border-slate-600 dark:border-slate-300" />
            Avg
          </span>
        </div>
      </div>
    </div>
  );
}
