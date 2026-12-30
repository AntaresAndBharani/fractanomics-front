import { useEffect } from "react";
import { BookOpen, X } from "lucide-react";
import type {
  InfoGuideTab,
  Interval,
  NormPeriod,
  StdDevOption,
} from "../types/market";
import {
  formatRatio,
  formatSignedSpeed,
  formatUtcTimestamp,
  formatZScore,
  isoDateToEpochSeconds,
} from "../utils/format";
import { acquireBodyScrollLock } from "../utils/scrollLock";

export interface TerminalSnapshotPeriod {
  period: NormPeriod;
  active: boolean;
  value: number | null;
  zScore: number | null;
  breached: boolean;
  hasBandStats: boolean;
}

export interface TerminalMaSpeedSnapshotPeriod {
  period: NormPeriod;
  active: boolean;
  speed: number | null;
  avgSpeed: number | null;
  effectiveAvgPeriod: number;
}

export interface TerminalMaSpeedSnapshot {
  showMaSpeed: boolean;
  decimals: number;
  avgOverride: number | null;
  periods: TerminalMaSpeedSnapshotPeriod[];
}

export interface TerminalStrategySnapshot {
  active: boolean;
  strategyName: string;
  drifted: boolean;
  statusLabel: string;
  latestZScore: number | null;
  openCohortCount: number;
}

export interface TerminalLiveSnapshot {
  mode: "terminal";
  symbol: string;
  interval: Interval;
  loading: boolean;
  error: string | null;
  empty: boolean;
  showIndexNorm: boolean;
  stdDev: StdDevOption;
  latestIsoDate: string | null;
  periods: TerminalSnapshotPeriod[];
  maSpeed?: TerminalMaSpeedSnapshot | null;
  strategy?: TerminalStrategySnapshot | null;
}

export interface ComparatorSnapshotItem {
  symbol: string;
  color: string;
  ratio: number | null;
  zScore: number | null;
  breached: boolean;
  hasBandStats: boolean;
}

export interface ComparatorSnapshotPeriod {
  period: NormPeriod;
  baseHasData: boolean;
  items: ComparatorSnapshotItem[];
}

export interface ComparatorLiveSnapshot {
  mode: "comparator";
  baseSymbol: string;
  interval: Interval;
  loading: boolean;
  error: string | null;
  empty: boolean;
  stdDev: StdDevOption;
  selectedCount: number;
  latestIsoDate: string | null;
  periods: ComparatorSnapshotPeriod[];
}

export type GuideLiveSnapshot = TerminalLiveSnapshot | ComparatorLiveSnapshot;

interface InfoGuideDrawerProps {
  open: boolean;
  activeTab: InfoGuideTab;
  onTabChange: (tab: InfoGuideTab) => void;
  onClose: () => void;
  snapshot: GuideLiveSnapshot;
}

const TABS: ReadonlyArray<{ id: InfoGuideTab; label: string }> = [
  { id: "normalized", label: "Normalized Index" },
  { id: "maSpeed", label: "MA Speed" },
  { id: "comparator", label: "Comparator & σ Bands" },
  { id: "playbook", label: "Trading Playbook" },
  { id: "strategy", label: "Strategy Rulebook" },
];

function describeRegime(
  stdDev: StdDevOption,
  zScore: number | null,
  hasBandStats: boolean,
  breached: boolean
): string {
  if (!hasBandStats) {
    return "Warmup (<20 bars)";
  }
  if (stdDev === "off") {
    return "Bands off";
  }
  if (breached && zScore !== null) {
    return zScore > 0 ? `Above +${stdDev}σ` : `Below -${stdDev}σ`;
  }
  return "Inside band";
}

function LiveSnapshotCard({ snapshot }: { snapshot: GuideLiveSnapshot }) {
  const sigmaBadge =
    snapshot.stdDev === "off" ? "Bands Off" : `±${snapshot.stdDev}σ`;
  const timestampLabel = snapshot.latestIsoDate
    ? formatUtcTimestamp(
        isoDateToEpochSeconds(snapshot.latestIsoDate),
        snapshot.interval
      )
    : null;

  const title =
    snapshot.mode === "terminal"
      ? `Live Snapshot — ${snapshot.symbol} (${snapshot.interval})`
      : `Live Snapshot — vs ${snapshot.baseSymbol} (${snapshot.interval})`;

  return (
    <section
      data-testid="guide-live-snapshot"
      aria-label="Live chart statistical snapshot"
      className="mx-4 mt-3 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0b0f17] space-y-2 shrink-0 max-h-56 overflow-y-auto text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-semibold text-slate-900 dark:text-slate-100">
          {title}
        </div>
        <div className="flex items-center gap-1.5">
          {timestampLabel && (
            <span className="font-mono text-slate-500 dark:text-slate-400">
              {timestampLabel}
            </span>
          )}
          <span className="px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] font-mono text-slate-800 dark:text-slate-200">
            {sigmaBadge}
          </span>
        </div>
      </div>

      {snapshot.loading ? (
        <p className="text-slate-500 dark:text-slate-400 font-mono">
          Loading latest normalized values and ±σ regimes…
        </p>
      ) : snapshot.error ? (
        <p className="text-rose-600 dark:text-rose-400">
          Live snapshot unavailable ({snapshot.error}). Static trading guide
          tabs below remain active.
        </p>
      ) : snapshot.empty ? (
        <p className="text-slate-500 dark:text-slate-400">
          No active series available on this view/timeframe. Select an asset or
          switch to 1D to view live z-scores.
        </p>
      ) : snapshot.mode === "terminal" ? (
        <div className="space-y-1.5">
          {!snapshot.showIndexNorm && (
            <p className="text-slate-500 dark:text-slate-400">
              Idx Norm sub-pane is currently hidden; latest readings for{" "}
              <span className="font-mono">{snapshot.symbol}</span>:
            </p>
          )}
          {snapshot.periods.map((item) => {
            const zText = formatZScore(item.zScore);
            const regime =
              item.value === null
                ? `Needs ≥${item.period} bars`
                : describeRegime(
                    snapshot.stdDev,
                    item.zScore,
                    item.hasBandStats,
                    item.breached
                  );

            return (
              <div
                key={item.period}
                className="flex items-center justify-between gap-2 font-mono tabular-nums"
              >
                <span className="text-slate-800 dark:text-slate-200">
                  Norm {item.period}
                  {!item.active && snapshot.showIndexNorm ? " (off)" : ""}
                </span>
                <span className="flex items-center gap-2">
                  <span className="text-slate-900 dark:text-slate-100">
                    {formatRatio(item.value, 3)}
                  </span>
                  {zText !== null && snapshot.stdDev !== "off" && (
                    <span
                      className={
                        item.breached
                          ? "px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-700 dark:text-amber-300 font-semibold"
                          : "text-slate-500 dark:text-slate-400"
                      }
                    >
                      {zText}
                    </span>
                  )}
                  <span className="font-sans text-slate-500 dark:text-slate-400">
                    {regime}
                  </span>
                </span>
              </div>
            );
          })}
          {snapshot.maSpeed && (
            <div
              data-testid="guide-live-ma-speed"
              className="mt-1.5 pt-1.5 border-t border-slate-200 dark:border-slate-800 space-y-1"
            >
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  MA Speed (ΔSMA OHLC4)
                </span>
                <span className="font-mono text-slate-500 dark:text-slate-400">
                  {snapshot.maSpeed.avgOverride === null
                    ? "Avg: Match MA"
                    : `Avg: ${snapshot.maSpeed.avgOverride} bars`}
                </span>
              </div>
              {snapshot.maSpeed.periods.map((item) => {
                const avgBadge =
                  snapshot.maSpeed!.avgOverride !== null
                    ? `Avg(${item.effectiveAvgPeriod})`
                    : `Avg${item.period}`;
                return (
                  <div
                    key={`speed-${item.period}`}
                    className="flex items-center justify-between gap-2 font-mono tabular-nums"
                  >
                    <span className="text-slate-800 dark:text-slate-200">
                      Speed {item.period}
                      {!item.active && snapshot.maSpeed!.showMaSpeed ? " (off)" : ""}
                    </span>
                    <span className="flex items-center gap-2">
                      {item.speed === null ? (
                        <span className="font-sans text-slate-500 dark:text-slate-400">
                          Needs ≥{item.period + 1} bars
                        </span>
                      ) : (
                        <>
                          <span className="text-slate-900 dark:text-slate-100">
                            {formatSignedSpeed(item.speed, snapshot.maSpeed!.decimals)}
                          </span>
                          <span className="text-slate-500 dark:text-slate-400">
                            {item.avgSpeed !== null
                              ? `${avgBadge} ${formatSignedSpeed(item.avgSpeed, snapshot.maSpeed!.decimals)}`
                              : `Warmup (<${item.effectiveAvgPeriod} bars)`}
                          </span>
                        </>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
          {snapshot.strategy?.active && (
            <div
              data-testid="guide-live-strategy"
              className="mt-1.5 pt-1.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-[11px]"
            >
              <span className="font-semibold text-cyan-700 dark:text-cyan-300">
                Strategy: {snapshot.strategy.strategyName}
                {snapshot.strategy.drifted ? " (1D sim)" : ""}
              </span>
              <span className="font-mono text-slate-700 dark:text-slate-200">
                {snapshot.strategy.statusLabel}
              </span>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-2 max-h-36 overflow-y-auto pr-1">
          {snapshot.periods.map((periodBlock) => (
            <div key={periodBlock.period} className="space-y-1">
              <div className="text-xs font-mono font-semibold text-slate-500 dark:text-slate-400">
                Norm {periodBlock.period}
              </div>
              {!periodBlock.baseHasData ? (
                <div className="text-slate-500 dark:text-slate-400 font-mono">
                  Needs ≥{periodBlock.period} bars on {snapshot.baseSymbol}
                </div>
              ) : periodBlock.items.length === 0 ? (
                <div className="text-slate-500 dark:text-slate-400 font-mono">
                  No overlapping assets meet ≥{periodBlock.period} bars
                </div>
              ) : (
                periodBlock.items.map((item) => {
                  const zText = formatZScore(item.zScore);
                  const regime = describeRegime(
                    snapshot.stdDev,
                    item.zScore,
                    item.hasBandStats,
                    item.breached
                  );
                  return (
                    <div
                      key={`${periodBlock.period}-${item.symbol}`}
                      className="flex items-center justify-between gap-2 font-mono tabular-nums"
                    >
                      <span className="inline-flex items-center gap-1.5 text-slate-900 dark:text-slate-100">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: item.color }}
                          aria-hidden="true"
                        />
                        <span>
                          {item.symbol}/{snapshot.baseSymbol}
                        </span>
                      </span>
                      <span className="flex items-center gap-2">
                        <span className="text-slate-800 dark:text-slate-200">
                          {formatRatio(item.ratio, 3)}
                        </span>
                        {zText !== null && snapshot.stdDev !== "off" && (
                          <span
                            className={
                              item.breached
                                ? "px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-700 dark:text-amber-300 font-semibold"
                                : "text-slate-500 dark:text-slate-400"
                            }
                          >
                            {zText}
                          </span>
                        )}
                        <span className="font-sans text-slate-500 dark:text-slate-400">
                          {regime}
                        </span>
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export function InfoGuideDrawer({
  open,
  activeTab,
  onTabChange,
  onClose,
  snapshot,
}: InfoGuideDrawerProps) {
  useEffect(() => {
    if (!open) return;

    const releaseScroll = acquireBodyScrollLock();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);

    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
      releaseScroll();
    };
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  return (
    <>
      <div
        data-testid="info-guide-backdrop"
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 z-[60] bg-slate-950/60 backdrop-blur-[1px]"
      />

      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="info-guide-drawer-title"
        data-testid="info-guide-drawer"
        className="fixed inset-y-0 right-0 z-[70] w-full sm:max-w-md bg-white dark:bg-[#131b2b] border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col pb-[env(safe-area-inset-bottom)]"
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#101725] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <BookOpen
              className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0"
              aria-hidden="true"
            />
            <div className="min-w-0">
              <h2
                id="info-guide-drawer-title"
                className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate"
              >
                Trading Guide &amp; σ Reference
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                Normalized Index, Relative Comparison &amp; Standard Deviation
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close trading guide"
            className="inline-flex items-center justify-center gap-1 min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 sm:px-2.5 sm:py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b0f17] text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-800 text-xs font-mono transition-colors shrink-0"
          >
            <span className="hidden sm:inline">Esc</span>
            <X className="w-4 h-4 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* Live Snapshot Card */}
        <LiveSnapshotCard snapshot={snapshot} />

        {/* Tabs */}
        <div
          role="tablist"
          aria-label="Trading guide sections"
          className="px-4 pt-3 border-b border-slate-200 dark:border-slate-800 flex gap-1 overflow-x-auto whitespace-nowrap shrink-0 text-xs"
        >
          {TABS.map((tab) => {
            const active = tab.id === activeTab;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`guide-tab-${tab.id}`}
                onClick={() => onTabChange(tab.id)}
                className={`min-h-[44px] sm:min-h-0 px-3 py-2 border-b-2 font-medium transition-colors ${
                  active
                    ? "border-blue-600 text-slate-900 dark:text-slate-100"
                    : "border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Tab Body */}
        <div
          role="tabpanel"
          className="flex-1 overflow-y-auto p-4 space-y-4 text-xs leading-relaxed text-slate-700 dark:text-slate-300"
        >
          {activeTab === "normalized" && (
            <>
              <section className="space-y-1.5">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  What Is the Normalized Index?
                </h3>
                <p>
                  The Normalized Index removes absolute dollar scale so assets and
                  timeframes can be compared purely by how far price is stretched
                  above or below its moving equilibrium:
                </p>
                <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0b0f17] font-mono text-slate-900 dark:text-slate-100">
                  Norm(N) = OHLC4 / SMA(OHLC4, N)
                </div>
                <p>
                  <strong className="font-mono text-slate-900 dark:text-slate-100">
                    1.000
                  </strong>{" "}
                  marks exact equilibrium where the bar&apos;s average price equals
                  its N-bar simple moving average. A reading of{" "}
                  <strong className="font-mono">1.200</strong> means +20% above
                  trend; <strong className="font-mono">0.800</strong> means −20%
                  below trend.
                </p>
              </section>

              <section className="space-y-2">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Three Cycle Horizons
                </h3>
                <div className="space-y-2">
                  <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0b0f17]">
                    <div className="font-mono font-semibold text-teal-700 dark:text-teal-400">
                      Norm 50 — Short-to-Medium Cycle
                    </div>
                    <p className="mt-1">
                      Captures tactical swing extensions, pullbacks inside a trend,
                      and near-term momentum exhaustion.
                    </p>
                  </div>
                  <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0b0f17]">
                    <div className="font-mono font-semibold text-orange-700 dark:text-orange-400">
                      Norm 200 — Primary Trend Cycle
                    </div>
                    <p className="mt-1">
                      Tracks intermediate bull/bear expansions and cyclical
                      drawdowns relative to the dominant 200-bar baseline.
                    </p>
                  </div>
                  <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0b0f17]">
                    <div className="font-mono font-semibold text-indigo-600 dark:text-indigo-400">
                      Norm 1000 — Secular Multi-Year Regime
                    </div>
                    <p className="mt-1">
                      Measures structural over- or under-valuation against a
                      long-horizon equilibrium across full macro cycles.
                    </p>
                  </div>
                </div>
              </section>
            </>
          )}

          {activeTab === "maSpeed" && (
            <section data-testid="guide-ma-speed-section" className="space-y-3">
              <div className="space-y-1.5">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  What Is MA Speed? (Position vs. Velocity)
                </h3>
                <p>
                  In physics, position tracks where an object is while velocity
                  tracks how fast and in what direction that position is changing.
                  Similarly, while the moving average{" "}
                  <span className="font-mono text-slate-900 dark:text-slate-100">
                    SMA(OHLC4, N)
                  </span>{" "}
                  acts as the trend baseline, <strong>MA Speed</strong> measures
                  its bar-to-bar slope in price units per bar:
                </p>
                <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0b0f17] font-mono text-slate-900 dark:text-slate-100 space-y-1">
                  <div>Speed(N)[t] = MA(N)[t] − MA(N)[t−1]</div>
                  <div>AvgSpeed(N, K)[t] = SMA(Speed(N), K)[t]</div>
                </div>
              </div>

              <div className="space-y-1.5">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  How to Read Current vs. Period Average Speed
                </h3>
                <ul className="list-disc pl-4 space-y-1.5">
                  <li>
                    <strong>Above / Below 0 Baseline:</strong> Positive readings mean{" "}
                    <span className="font-mono">SMA(OHLC4, N)</span> is rising;
                    negative readings mean the baseline is falling;{" "}
                    <span className="font-mono">0</span> marks a flat turning point.
                  </li>
                  <li>
                    <strong>Solid vs. Dashed Line:</strong> The{" "}
                    <strong>solid line</strong> shows instantaneous bar-to-bar MA
                    Speed, while the <strong>dashed line</strong> shows its rolling{" "}
                    <span className="font-mono">K</span>-bar average speed. When
                    Current Speed holds above Average Speed, baseline momentum is
                    accelerating; crossing below signals deceleration before the MA
                    itself turns down.
                  </li>
                  <li>
                    <strong>Default Avg = Match MA (K = N):</strong> Each horizon
                    defaults to averaging over its own MA period (
                    <span className="font-mono">50</span>,{" "}
                    <span className="font-mono">200</span>, or{" "}
                    <span className="font-mono">1000</span> bars) using a strict{" "}
                    <span className="font-mono">K</span>-bar warmup, or you can
                    type any custom integer <span className="font-mono">K</span>{" "}
                    (1–2000 bars) in Row 3.
                  </li>
                </ul>
              </div>
            </section>
          )}

          {activeTab === "comparator" && (
            <>
              <section className="space-y-1.5">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Relative Normalized Ratio
                </h3>
                <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0b0f17] font-mono text-slate-900 dark:text-slate-100">
                  Ratio = Norm(Asset, N) / Norm(Base, N)
                </div>
                <p>
                  Divides each asset&apos;s N-bar cycle stretch by the selected{" "}
                  <strong>Base</strong> asset&apos;s stretch on exact UTC date
                  intersections (without synthetic weekend forward-filling). Above{" "}
                  <strong className="font-mono">1.000</strong>, the asset is more
                  stretched than Base; below{" "}
                  <strong className="font-mono">1.000</strong>, it is relatively
                  compressed.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Rolling Log-Space ±kσ Bands
                </h3>
                <p>
                  Standard deviation bands are computed over a rolling{" "}
                  <strong>N-bar</strong> window (50, 200, or 1000, using an
                  expanding warmup starting at bar 20) in natural log space and
                  exponentiated back:
                </p>
                <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0b0f17] font-mono text-slate-900 dark:text-slate-100">
                  Upper / Lower = exp(μ_ln ± k · σ_ln)
                </div>
                <ul className="list-disc pl-4 space-y-1">
                  <li>
                    <strong>Strictly positive (&gt; 0):</strong> safe on both Linear
                    and Logarithmic scales, even for high-beta assets like BTCUSD.
                  </li>
                  <li>
                    <strong>Exact Base ↔ Asset symmetry:</strong> swapping Base and
                    Asset produces the exact mirror image of every z-score and band
                    breach (<span className="font-mono">z(B/A) = −z(A/B)</span>).
                  </li>
                  <li>
                    <strong>Visual zones:</strong> the soft shaded corridor covers
                    normal dispersion inside <span className="font-mono">±kσ</span>,
                    while brighter shaded excursion pockets highlight bars that break
                    outside the band.
                  </li>
                </ul>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Choosing a σ Multiplier
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                        <th className="py-1.5 pr-2 font-mono">Multiplier</th>
                        <th className="py-1.5">How Traders Use It</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      <tr>
                        <td className="py-1.5 pr-2 font-mono font-semibold">1.0σ</td>
                        <td>Early swing stretch &amp; short-term momentum cues</td>
                      </tr>
                      <tr>
                        <td className="py-1.5 pr-2 font-mono font-semibold">
                          1.5σ (Default)
                        </td>
                        <td>Balanced stretch filter &amp; rotation watchlist</td>
                      </tr>
                      <tr>
                        <td className="py-1.5 pr-2 font-mono font-semibold">2.0σ</td>
                        <td>Classic Bollinger dispersion envelope</td>
                      </tr>
                      <tr>
                        <td className="py-1.5 pr-2 font-mono font-semibold">
                          2.5σ – 3.0σ
                        </td>
                        <td>Rare macro dislocations, blow-offs &amp; capitulation</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}

          {activeTab === "playbook" && (
            <section className="space-y-2.5">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Using Normalized Indices &amp; σ Bands for Conclusions
              </h3>

              <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0b0f17] space-y-1">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  1. Multi-Horizon Confluence (50 / 200 / 1000)
                </div>
                <p>
                  When <strong>Norm 50</strong> drops into a shaded pocket below{" "}
                  <span className="font-mono">−1.5σ</span> while{" "}
                  <strong>Norm 200</strong> and <strong>Norm 1000</strong> remain
                  constructive, it typically reflects a tactical dip inside a
                  larger uptrend. Simultaneous breaches across all three horizons
                  flag rare structural extremes.
                </p>
              </div>

              <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0b0f17] space-y-1">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  2. Relative Rotation &amp; Pair Extremes (Comparator)
                </div>
                <p>
                  Set your portfolio benchmark (e.g.,{" "}
                  <span className="font-mono">US500</span> or{" "}
                  <span className="font-mono">XAUUSD</span>) as Base. Assets
                  forming highlighted pockets above{" "}
                  <span className="font-mono">+2.0σ</span> are relatively crowded;
                  assets below <span className="font-mono">−2.0σ</span> are
                  compressed laggards to watch for capital rotation once momentum
                  turns.
                </p>
              </div>

              <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0b0f17] space-y-1">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  3. Mean Reversion vs. Regime Breaks
                </div>
                <p>
                  Do not treat a <span className="font-mono">±1.5σ</span> breach as
                  an automatic reversal signal — strong breakouts often &ldquo;walk
                  the band&rdquo; while the rolling mean drifts in the trend
                  direction. Look for price re-entering inside{" "}
                  <span className="font-mono">±kσ</span>, waning z-scores on{" "}
                  <strong>Norm 50</strong>, and confirmation from price structure on
                  Terminal before acting.
                </p>
              </div>
            </section>
          )}

          {activeTab === "strategy" && (
            <section data-testid="guide-strategy-rulebook" className="space-y-2.5">
              <div className="p-2.5 rounded-lg border border-amber-500/40 bg-amber-50/50 dark:bg-amber-950/20 space-y-1">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  Monthly HA + MA Stack (<span className="font-mono">HA MA 1M</span>) — Strategy Rulebook
                </div>
                <p>
                  Evaluates strictly on closed UTC monthly (<span className="font-mono">1M</span>)
                  Heikin Ashi candles paired with closed daily (<span className="font-mono">1D</span>)
                  Simple Moving Averages (<span className="font-mono">SMA 21 / 50 / 100 / 200</span>)
                  with zero lookahead into in-progress months.
                </p>
                <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                  <li>
                    <strong>Entry Trigger:</strong> Closed monthly HA candle turns{" "}
                    <strong>Green</strong> after one or more <strong>Red</strong> months (exact-float
                    dojis are neutral).
                  </li>
                  <li>
                    <strong>Entry Confirmation:</strong> Daily <span className="font-mono">SMA 21</span>,{" "}
                    <span className="font-mono">50</span>, and <span className="font-mono">100</span>{" "}
                    all strictly above <span className="font-mono">SMA 200</span> (waits until aligned;
                    canceled if monthly HA flips Red). Fills next daily open.
                  </li>
                  <li>
                    <strong>Mirror Exit:</strong> Closed monthly HA flips <strong>Red</strong> after{" "}
                    <strong>Green</strong>, followed by daily <span className="font-mono">21/50/100</span>{" "}
                    all below <span className="font-mono">SMA 200</span> (plus Initial SL and Time Stop).
                  </li>
                </ul>
              </div>

              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 pt-1">
                Norm200 ±1σ Mean Reversion — Strategy Rulebook
              </h3>

              <div className="p-2.5 rounded-lg border border-cyan-500/40 bg-cyan-50/50 dark:bg-cyan-950/25 space-y-1">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  1. Signal Timeframe, Real OHLC &amp; Closed-Bar Integrity
                </div>
                <p>
                  All backtests and live statuses evaluate strictly on{" "}
                  <strong>closed daily (1D UTC) real OHLC bars</strong> — never
                  Heikin Ashi candles and never unclosed intraday bars. Entries and
                  mirror exits trigger at bar close{" "}
                  <span className="font-mono">i</span> (or confirmation bar{" "}
                  <span className="font-mono">k</span>) and execute at{" "}
                  <span className="font-mono">Open[k+1]</span>. Live statuses surface{" "}
                  <span className="font-mono">WAIT SPEED200</span>,{" "}
                  <span className="font-mono">ENTRY NEXT OPEN</span>,{" "}
                  <span className="font-mono">OPEN ×N • WAIT EXIT SPD</span>, and{" "}
                  <span className="font-mono">OPEN ×N • EXIT NEXT OPEN</span>.
                </p>
              </div>

              <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0b0f17] space-y-1.5">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  2. Entry Gate (Norm200 −1σ + MA Speed 200), Invalidations &amp; Re-Arm
                </div>
                <p>
                  Using rolling 200-bar log-space bands on{" "}
                  <span className="font-mono">Norm200 = OHLC4 / SMA(OHLC4, 200)</span>{" "}
                  and 200-bar <strong>MA Speed</strong> (
                  <span className="font-mono">Speed200 = SMA200[t] − SMA200[t−1]</span>),
                  when an armed state crosses up across{" "}
                  <span className="font-mono">−1.0σ</span> (
                  <span className="font-mono">z[i−1] &lt; −1</span> and{" "}
                  <span className="font-mono">z[i] ≥ −1</span>), entry also requires{" "}
                  <strong>
                    <span className="font-mono">Speed200 &gt; SMA(Speed200, 20)</span>
                  </strong>
                  . If already true on bar <span className="font-mono">i</span>, entry
                  schedules immediately; otherwise the setup enters{" "}
                  <span className="font-mono">WAIT SPEED200</span> until confirmed on a
                  subsequent closed bar <span className="font-mono">k</span>.
                </p>
                <ul className="list-disc pl-4 space-y-1">
                  <li>
                    <strong>&lt; −1.0σ Invalidation:</strong> Closing below{" "}
                    <span className="font-mono">−1.0σ</span> before{" "}
                    <span className="font-mono">Speed200 &gt; Avg20</span> cancels the
                    setup.
                  </li>
                  <li>
                    <strong>+1.0σ → &lt; +1.0σ Invalidation:</strong> Crossing{" "}
                    <span className="font-mono">≥ +1.0σ</span> before{" "}
                    <span className="font-mono">Speed200 &gt; Avg20</span> and then
                    closing <span className="font-mono">&lt; +1.0σ</span> cancels the
                    setup. Confirming while still{" "}
                    <span className="font-mono">≥ +1.0σ</span> remains valid (cohort
                    opens and exits on a future{" "}
                    <span className="font-mono">+1.0σ</span> cross-down confirmed by{" "}
                    <span className="font-mono">Speed200 &lt; Avg20</span>).
                  </li>
                  <li>
                    <strong>Re-Arm &amp; Overlap:</strong>{" "}
                    <span className="font-mono">armed</span> resets to{" "}
                    <span className="font-mono">false</span> only when an entry triggers
                    (requiring <span className="font-mono">&lt; −reArmDepth</span>,
                    default <span className="font-mono">1.5σ</span>, before next
                    entry); invalidated setups stay armed. Independent cohorts may overlap
                    concurrently.
                  </li>
                </ul>
              </div>

              <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0b0f17] space-y-1.5">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  3. Symmetric 100% Mirror Exit (+1.0σ Cross-Down + Speed200 &lt; Avg20)
                </div>
                <p>
                  While one or more cohorts are open, exiting applies the exact mirror
                  of entry: any downward cross of{" "}
                  <span className="font-mono">+1.0σ</span> (
                  <span className="font-mono">z[i−1] &gt; +1</span> and{" "}
                  <span className="font-mono">z[i] ≤ +1</span>, no{" "}
                  <span className="font-mono">+reArmDepth</span> prerequisite) confirmed
                  by{" "}
                  <strong>
                    <span className="font-mono">Speed200 &lt; SMA(Speed200, 20)</span>
                  </strong>{" "}
                  closes <strong>100% of all open cohorts</strong> at{" "}
                  <span className="font-mono">Open[k+1]</span>. If{" "}
                  <span className="font-mono">Speed200 ≥ Avg20</span> on the cross-down
                  bar, the exit enters{" "}
                  <span className="font-mono">WAIT EXIT SPD</span>.
                </p>
                <ul className="list-disc pl-4 space-y-1">
                  <li>
                    <strong>&gt; +1.0σ Invalidation:</strong> Closing back above{" "}
                    <span className="font-mono">+1.0σ</span> before{" "}
                    <span className="font-mono">Speed200 &lt; Avg20</span> cancels the
                    pending exit setup (cohorts stay open).
                  </li>
                  <li>
                    <strong>−1.0σ → &gt; −1.0σ Invalidation:</strong> Touching{" "}
                    <span className="font-mono">≤ −1.0σ</span> before{" "}
                    <span className="font-mono">Speed200 &lt; Avg20</span> and then
                    closing <span className="font-mono">&gt; −1.0σ</span> cancels the
                    pending exit setup.
                  </li>
                </ul>
              </div>

              <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0b0f17] space-y-1">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  4. Protective Stops, Conservative Precedence &amp; Time Stop
                </div>
                <p>
                  Initial Stop Loss (<span className="font-mono">slPct</span>, default
                  50% below entry) executes intrabar on{" "}
                  <span className="font-mono">Low ≤ stop</span> at{" "}
                  <span className="font-mono">min(Open, stop)</span> to model
                  overnight gaps. <strong>SL always beats the mirror exit</strong> when
                  both occur on the same daily bar. If the mirror exit has not triggered
                  after <span className="font-mono">timeStopBars</span> (default 252
                  trading bars), the cohort closes 100% at{" "}
                  <span className="font-mono">Open[i+1]</span>.
                </p>
              </div>

              <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0b0f17] space-y-1">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  5. Fees, Benchmark Basis &amp; Historical Data Caveats
                </div>
                <p>
                  Configured <span className="font-mono">Fee %</span> deducts on every
                  entry and exit fill. The <strong>Buy &amp; Hold Bench</strong> invests
                  the exact <span className="font-mono">Peak Capital Deployed</span> (
                  <span className="font-mono">maxConcurrentCohorts × allocation</span>)
                  as a single lump sum from the first triggered entry through the final
                  closed bar (gross of fees). The{" "}
                  <strong>Buy &amp; Hold Profit</strong> benchmark invests a fresh{" "}
                  <span className="font-mono">allocation</span> on every executed
                  confirmed entry and holds all units without selling through the final
                  closed bar, deducting configured entry{" "}
                  <span className="font-mono">Fee %</span> per buy (no exit fees); its
                  return % divides net profit by total invested capital (
                  <span className="font-mono">N × allocation</span>), and{" "}
                  <span className="font-mono">Val</span> displays gross holdings value.
                  Clicking the <strong>Buy &amp; Hold Profit</strong> card opens a
                  drill-down modal with per-entry lot attribution, cash-flow-adjusted
                  TWR, XIRR (<span className="font-mono">365.25d</span> calendar basis),
                  and risk-adjusted ratios (<span className="font-mono">Rf = 0%</span>,
                  annualized by <span className="font-mono">365</span> for crypto or{" "}
                  <span className="font-mono">252</span> for TradFi).
                  Bars marked <span className="font-mono">roll_suspect</span> (continuous
                  futures contract rolls on Gold/Silver) or{" "}
                  <span className="font-mono">synthetic_ohlc</span> (pre-1962 flat
                  US500 quotes) surface informational badges without altering fills.
                </p>
              </div>
            </section>
          )}
        </div>

        {/* Disclaimer Footer */}
        <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#101725] text-xs text-slate-500 dark:text-slate-400 shrink-0">
          Informational &amp; analytical reference only — statistical bands measure
          historical dispersion, not guaranteed reversals or financial advice.
        </div>
      </aside>
    </>
  );
}
