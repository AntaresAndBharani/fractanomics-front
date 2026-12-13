import { useEffect } from "react";
import { BookOpen, X } from "lucide-react";
import type {
  InfoGuideTab,
  Interval,
  NormPeriod,
  StdDevOption,
} from "../types/market";
import { formatRatio, formatUtcTimestamp, formatZScore } from "../utils/format";
import { isoDateToEpochSeconds } from "../utils/format";
import { acquireBodyScrollLock } from "../utils/scrollLock";

export interface TerminalSnapshotPeriod {
  period: NormPeriod;
  active: boolean;
  value: number | null;
  zScore: number | null;
  breached: boolean;
  hasBandStats: boolean;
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
  { id: "comparator", label: "Comparator & σ Bands" },
  { id: "playbook", label: "Trading Playbook" },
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
      className="mx-4 mt-3 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0b0f17] space-y-2 shrink-0 text-xs"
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
        className="fixed inset-y-0 right-0 z-[70] w-full sm:max-w-md bg-white dark:bg-[#131b2b] border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col"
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
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b0f17] text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-800 text-xs font-mono transition-colors shrink-0"
          >
            <span className="hidden sm:inline">Esc</span>
            <X className="w-3.5 h-3.5" aria-hidden="true" />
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
                className={`px-3 py-2 border-b-2 font-medium transition-colors ${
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
