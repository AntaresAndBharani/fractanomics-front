import { useEffect } from "react";
import { createPortal } from "react-dom";
import { CalendarCheck2, RefreshCw, X } from "lucide-react";
import type { BuyHoldHorizonResult, HorizonId } from "../types/market";
import { formatMoneyInCurrency, formatPrice, formatSignedChange, formatSignedPercent } from "../utils/format";
import { computeHorizonDeltas } from "../utils/buyHoldHorizonsCsv";
import { acquireBodyScrollLock } from "../utils/scrollLock";

export interface BuyHoldHorizonSheetProps {
  open: boolean;
  horizons: readonly BuyHoldHorizonResult[];
  selectedHorizonId: HorizonId;
  onSelectHorizon: (id: HorizonId) => void;
  onClose: () => void;
  onApplyStartDate: (isoDate: string) => void;
  onRetryHorizon: (id: HorizonId) => void;
  onOpenExcluded: (horizon: BuyHoldHorizonResult) => void;
  activeStartDate: string | null;
  activeXirrPct: number | null;
  activeReturnPct: number | null;
  currencyCode: string;
  isMultiCurrency: boolean;
}

function formatMoney(
  val: number,
  currencyCode: string,
  isMultiCurrency: boolean,
  signed = true
): string {
  if (isMultiCurrency) {
    return `${signed ? formatSignedChange(val, 2) : formatPrice(val, 2)} nom`;
  }
  return formatMoneyInCurrency(val, currencyCode, { signed, decimals: 2 });
}

export function BuyHoldHorizonSheet({
  open,
  horizons,
  selectedHorizonId,
  onSelectHorizon,
  onClose,
  onApplyStartDate,
  onRetryHorizon,
  onOpenExcluded,
  activeStartDate,
  activeXirrPct,
  activeReturnPct,
  currencyCode,
  isMultiCurrency,
}: BuyHoldHorizonSheetProps) {
  useEffect(() => {
    if (!open) return;
    return acquireBodyScrollLock();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, onClose]);

  if (!open) return null;
  const active =
    horizons.find((h) => h.horizon_id === selectedHorizonId) ?? horizons[0] ?? null;
  if (!active) return null;

  const { deltaXirrPp, deltaReturnPp } = computeHorizonDeltas(
    active,
    activeXirrPct,
    activeReturnPct
  );
  const isMatched = activeStartDate === active.requested_start_date;
  const startYear = active.requested_start_date.slice(0, 4);
  const xirrLabel =
    active.status !== "ready"
      ? "—"
      : active.capital_span_days !== null &&
          active.capital_span_days > 0 &&
          active.capital_span_days < 365
        ? "N/A (<1y)"
        : active.xirr_pct !== null
          ? `${formatSignedPercent(active.xirr_pct)}/yr`
          : "—";

  const sheetNode = (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label={`${active.horizon_label} Buy and Hold Profit details`}
      data-testid="bh-horizon-sheet"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-t-2xl border-t border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] p-4 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-3 shadow-2xl max-h-[85dvh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {active.horizon_label} · Buy &amp; Hold Profit
            </h3>
            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
              Since {active.requested_start_date}
              {active.end_date ? ` → ${active.end_date}` : ""}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close horizon sheet"
            className="min-w-[44px] min-h-[44px] rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Horizon Pill Switcher */}
        <div className="flex gap-1.5 overflow-x-auto pb-1 thin-scrollbar">
          {horizons.map((h) => {
            const selected = h.horizon_id === active.horizon_id;
            return (
              <button
                key={h.horizon_id}
                type="button"
                onClick={() => onSelectHorizon(h.horizon_id)}
                className={`min-h-[36px] px-2.5 rounded-full text-xs font-mono shrink-0 border transition-colors ${
                  selected
                    ? "bg-cyan-500 text-white border-cyan-500 font-semibold"
                    : "bg-slate-50 dark:bg-[#101725] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                }`}
              >
                {h.horizon_label}
              </button>
            );
          })}
        </div>

        {active.status === "error" ? (
          <div className="rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 p-3 flex items-center justify-between gap-2 text-xs">
            <span className="text-rose-700 dark:text-rose-300">
              {active.error ?? "Unavailable for this horizon."}
            </span>
            <button
              type="button"
              onClick={() => onRetryHorizon(active.horizon_id)}
              className="min-h-[40px] px-3 rounded-lg border border-rose-400 dark:border-rose-700 bg-white dark:bg-[#131b2b] text-rose-700 dark:text-rose-300 font-medium inline-flex items-center gap-1"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Retry</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#101725] p-2.5">
              <div className="text-[10px] uppercase text-slate-500 dark:text-slate-400">
                B&amp;H Profit (Since {startYear})
              </div>
              <div
                className={`font-mono font-bold tabular-nums text-sm ${
                  active.status !== "ready"
                    ? "text-slate-500"
                    : active.bh_profit > 0
                      ? "text-emerald-600 dark:text-emerald-400"
                      : active.bh_profit < 0
                        ? "text-rose-600 dark:text-rose-400"
                        : "text-slate-900 dark:text-slate-100"
                }`}
              >
                {active.status === "ready"
                  ? formatMoney(active.bh_profit, currencyCode, isMultiCurrency, true)
                  : active.status === "zero_entries"
                    ? "0 entries"
                    : active.status === "no_eligible_assets"
                      ? "No history"
                      : "Loading…"}
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#101725] p-2.5">
              <div className="text-[10px] uppercase text-slate-500 dark:text-slate-400">
                Total Return
              </div>
              <div className="font-mono font-semibold tabular-nums text-sm text-slate-900 dark:text-slate-100">
                {active.total_return_pct !== null
                  ? formatSignedPercent(active.total_return_pct)
                  : "—"}
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#101725] p-2.5">
              <div className="text-[10px] uppercase text-slate-500 dark:text-slate-400">
                XIRR (≥365d)
              </div>
              <div className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {xirrLabel}
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#101725] p-2.5">
              <div className="text-[10px] uppercase text-slate-500 dark:text-slate-400">
                Δ vs Active
              </div>
              <div className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {deltaXirrPp !== null ? (
                  <div className="leading-tight">
                    <div>
                      {deltaXirrPp >= 0 ? "+" : ""}
                      {deltaXirrPp.toFixed(1)} pp/yr
                    </div>
                    {deltaReturnPp !== null && (
                      <div className="text-[10px] font-normal text-slate-500 dark:text-slate-400">
                        {deltaReturnPp >= 0 ? "+" : ""}
                        {deltaReturnPp.toFixed(1)} pp cum
                      </div>
                    )}
                  </div>
                ) : deltaReturnPp !== null ? (
                  `${deltaReturnPp >= 0 ? "+" : ""}${deltaReturnPp.toFixed(1)} pp`
                ) : (
                  "—"
                )}
              </div>
            </div>

            {active.status === "ready" && (
              <div
                data-testid="bh-horizon-sheet-start-year"
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#101725] p-2.5 col-span-2 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] uppercase text-slate-500 dark:text-slate-400 font-medium">
                    {startYear} Only (Standalone B&amp;H)
                  </span>
                  {active.start_year_end_date && (
                    <span className="text-[10px] font-mono text-slate-400 dark:text-slate-500">
                      {active.requested_start_date} → {active.start_year_end_date}
                    </span>
                  )}
                </div>
                {active.horizon_id === "ytd" ? (
                  <div className="text-[11px] italic text-slate-500 dark:text-slate-400">
                    Current year — standalone {startYear} matches YTD cumulative profit above.
                  </div>
                ) : typeof active.start_year_entries_count !== "number" ? (
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    —
                  </div>
                ) : active.start_year_entries_count > 0 ? (
                  <div className="flex items-baseline justify-between gap-2">
                    <span
                      className={`font-mono font-bold tabular-nums text-sm ${
                        active.start_year_bh_profit > 0
                          ? "text-emerald-600 dark:text-emerald-400"
                          : active.start_year_bh_profit < 0
                            ? "text-rose-600 dark:text-rose-400"
                            : "text-slate-900 dark:text-slate-100"
                      }`}
                    >
                      {Number.isFinite(active.start_year_bh_profit)
                        ? formatMoney(active.start_year_bh_profit, currencyCode, isMultiCurrency, true)
                        : "—"}
                    </span>
                    <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {active.start_year_return_pct != null &&
                      Number.isFinite(active.start_year_return_pct)
                        ? formatSignedPercent(active.start_year_return_pct)
                        : "—"}{" "}
                      · {active.start_year_entries_count} entries
                    </span>
                  </div>
                ) : (
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    0 entries in {startYear}
                  </div>
                )}
              </div>
            )}

            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#101725] p-2.5 col-span-2 flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">
                Eligible:{" "}
                <strong className="font-mono text-slate-900 dark:text-slate-100">
                  {active.eligible_count}/{active.market_total_assets}
                </strong>{" "}
                · {active.entries_count} entries
              </span>
              {active.excluded_symbols.length > 0 && (
                <button
                  type="button"
                  onClick={() => onOpenExcluded(active)}
                  className="text-amber-700 dark:text-amber-300 font-mono underline"
                >
                  {active.excluded_count} excl.
                </button>
              )}
            </div>
          </div>
        )}

        <div className="flex gap-2 pt-1">
          <button
            type="button"
            disabled={isMatched}
            onClick={() => {
              onApplyStartDate(active.requested_start_date);
              onClose();
            }}
            data-testid="bh-horizon-sheet-apply"
            className="flex-1 min-h-[44px] px-3 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            <CalendarCheck2 className="w-4 h-4" aria-hidden="true" />
            <span>
              {isMatched
                ? `Active (${active.requested_start_date})`
                : `Apply Start Date (${active.requested_start_date})`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(sheetNode, document.body) : sheetNode;
}
