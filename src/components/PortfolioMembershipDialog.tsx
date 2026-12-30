import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Info,
  Trash2,
  X,
} from "lucide-react";
import { useIsMobile } from "../hooks/useIsMobile";
import {
  DEFAULT_NORM200_PARAMS,
  NORM200_PARAM_LIMITS,
  type Norm200StrategyParams,
  type StrategyId,
} from "../strategies/types";
import { STRATEGIES, getStrategyById } from "../strategies/registry";
import { simulateNorm200MeanReversion } from "../strategies/norm200MeanReversion";
import type { PortfolioMutationResult } from "../hooks/usePortfolioSync";
import type { Candle, InstrumentSummary } from "../types/market";
import type {
  PortfolioInterval,
  PortfolioStrategyParams,
} from "../types/portfolio";
import {
  epochSecondsToIsoDate,
  formatAllocationChip,
  formatMoneyInCurrency,
  formatPrice,
} from "../utils/format";
import {
  defaultPortfolioStrategyParams,
  getMinAllowedStartDate,
  getUtcTodayIsoDate,
  isValidIsoCalendarDate,
} from "../utils/portfolioEngine";
import { acquireBodyScrollLock } from "../utils/scrollLock";

interface PortfolioMembershipDialogProps {
  open: boolean;
  symbol: string | null;
  instrument: InstrumentSummary | null;
  activeInterval: PortfolioInterval | null;
  allIntervals: readonly PortfolioInterval[];
  candles1D: readonly Candle[];
  candlesLoading: boolean;
  chartStrategyParams: Norm200StrategyParams;
  isSaving: boolean;
  onClose: () => void;
  onAddInterval: (input: {
    symbol: string;
    addedAt: string;
    strategyId?: StrategyId;
    strategyParams: PortfolioStrategyParams;
  }) => Promise<PortfolioMutationResult>;
  onUpdateActiveInterval: (input: {
    intervalId: string;
    addedAt: string;
    strategyParams: PortfolioStrategyParams;
  }) => Promise<PortfolioMutationResult>;
  onCloseActiveInterval: (input: {
    intervalId: string;
    removedAt: string;
    exitPriceOverride: number | null;
  }) => Promise<PortfolioMutationResult>;
  onDeleteInterval: (intervalId: string) => Promise<PortfolioMutationResult>;
}

const ALLOCATION_PRESETS = [100, 500, 1000, 5000] as const;

export function PortfolioMembershipDialog({
  open,
  symbol,
  instrument,
  activeInterval,
  allIntervals,
  candles1D,
  candlesLoading,
  chartStrategyParams,
  isSaving,
  onClose,
  onAddInterval,
  onUpdateActiveInterval,
  onCloseActiveInterval,
  onDeleteInterval,
}: PortfolioMembershipDialogProps) {
  const mode: "add" | "manage" = activeInterval ? "manage" : "add";
  const todayIso = getUtcTodayIsoDate();
  const isMobile = useIsMobile();

  const [selectedStrategyId, setSelectedStrategyId] = useState<StrategyId>("norm200_1s");
  const [allocationStr, setAllocationStr] = useState(
    String(DEFAULT_NORM200_PARAMS.allocation)
  );
  const [addedAt, setAddedAt] = useState(todayIso);
  const [feePctStr, setFeePctStr] = useState("0");
  const [slPctStr, setSlPctStr] = useState("50");
  const [timeStopStr, setTimeStopStr] = useState("252");
  const [reArmStr, setReArmStr] = useState("1.5");
  const [paramsExpanded, setParamsExpanded] = useState(false);

  const [removedAt, setRemovedAt] = useState(todayIso);
  const [confirmDeleteStep, setConfirmDeleteStep] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [submittingAction, setSubmittingAction] = useState<
    "add" | "save" | "close" | "delete" | null
  >(null);

  // Re-initialize form strictly on open or symbol/interval switch
  useEffect(() => {
    if (!open || !symbol) return;
    const base = activeInterval
      ? activeInterval.strategyParams
      : defaultPortfolioStrategyParams(chartStrategyParams);
    setSelectedStrategyId(activeInterval ? activeInterval.strategyId : "norm200_1s");
    setAllocationStr(String(base.allocation));
    setFeePctStr(String(base.feePct));
    setSlPctStr(String(base.slPct));
    setTimeStopStr(String(base.timeStopBars));
    setReArmStr(String(base.reArmDepth));
    setAddedAt(activeInterval ? activeInterval.addedAt : todayIso);
    setRemovedAt(todayIso);
    setParamsExpanded(false);
    setConfirmDeleteStep(false);
    setFormError(null);
    setSubmittingAction(null);
    // Intentionally omit chartStrategyParams from deps to decouple URL params once dialog opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, symbol, activeInterval?.intervalId]);

  useEffect(() => {
    if (!open || !isMobile) return;
    return acquireBodyScrollLock();
  }, [open, isMobile]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown, { capture: true });
    return () =>
      window.removeEventListener("keydown", handleKeyDown, { capture: true });
  }, [open, onClose]);

  const minAllowedStartDate = useMemo(() => {
    if (!symbol) return null;
    return getMinAllowedStartDate(
      allIntervals,
      symbol,
      activeInterval?.intervalId
    );
  }, [allIntervals, symbol, activeInterval?.intervalId]);

  const firstCandleIso = useMemo(() => {
    if (candles1D.length === 0) return null;
    return epochSecondsToIsoDate(candles1D[0].time);
  }, [candles1D]);

  const effectiveMinDate = useMemo(() => {
    if (minAllowedStartDate && firstCandleIso) {
      return minAllowedStartDate > firstCandleIso
        ? minAllowedStartDate
        : firstCandleIso;
    }
    return minAllowedStartDate ?? firstCandleIso ?? undefined;
  }, [firstCandleIso, minAllowedStartDate]);

  const parsedForm = useMemo((): {
    valid: boolean;
    params: PortfolioStrategyParams;
    error: string | null;
  } => {
    const alloc = Number(allocationStr);
    const feePct = Number(feePctStr);
    const slPct = Number(slPctStr);
    const timeStopBars = Number(timeStopStr);
    const reArmDepth = Number(reArmStr);

    const assetCurrency = instrument?.currency ?? "USD";
    if (
      allocationStr.trim() === "" ||
      !Number.isFinite(alloc) ||
      alloc < NORM200_PARAM_LIMITS.allocation.min ||
      alloc > NORM200_PARAM_LIMITS.allocation.max
    ) {
      return {
        valid: false,
        params: defaultPortfolioStrategyParams(),
        error: `Allocation must be between ${formatAllocationChip(NORM200_PARAM_LIMITS.allocation.min, assetCurrency)} and ${formatMoneyInCurrency(NORM200_PARAM_LIMITS.allocation.max, assetCurrency, { decimals: 0 })}.`,
      };
    }
    if (
      feePctStr.trim() === "" ||
      !Number.isFinite(feePct) ||
      feePct < NORM200_PARAM_LIMITS.feePct.min ||
      feePct > NORM200_PARAM_LIMITS.feePct.max
    ) {
      return {
        valid: false,
        params: defaultPortfolioStrategyParams(),
        error: `Fee % must be between ${NORM200_PARAM_LIMITS.feePct.min} and ${NORM200_PARAM_LIMITS.feePct.max}.`,
      };
    }
    if (
      slPctStr.trim() === "" ||
      !Number.isFinite(slPct) ||
      slPct < NORM200_PARAM_LIMITS.slPct.min ||
      slPct > NORM200_PARAM_LIMITS.slPct.max
    ) {
      return {
        valid: false,
        params: defaultPortfolioStrategyParams(),
        error: `Initial SL % must be between ${NORM200_PARAM_LIMITS.slPct.min} and ${NORM200_PARAM_LIMITS.slPct.max}.`,
      };
    }
    if (
      timeStopStr.trim() === "" ||
      !Number.isInteger(timeStopBars) ||
      timeStopBars < NORM200_PARAM_LIMITS.timeStopBars.min ||
      timeStopBars > NORM200_PARAM_LIMITS.timeStopBars.max
    ) {
      return {
        valid: false,
        params: defaultPortfolioStrategyParams(),
        error: `Time Stop must be a whole number (${NORM200_PARAM_LIMITS.timeStopBars.min}–${NORM200_PARAM_LIMITS.timeStopBars.max} bars).`,
      };
    }
    if (
      reArmStr.trim() === "" ||
      !Number.isFinite(reArmDepth) ||
      reArmDepth < NORM200_PARAM_LIMITS.reArmDepth.min ||
      reArmDepth > NORM200_PARAM_LIMITS.reArmDepth.max
    ) {
      return {
        valid: false,
        params: defaultPortfolioStrategyParams(),
        error: `Re-arm depth must be between ${NORM200_PARAM_LIMITS.reArmDepth.min} and ${NORM200_PARAM_LIMITS.reArmDepth.max}.`,
      };
    }

    if (!isValidIsoCalendarDate(addedAt)) {
      return {
        valid: false,
        params: defaultPortfolioStrategyParams(),
        error: "Enter a valid start date (YYYY-MM-DD).",
      };
    }
    if (addedAt > todayIso) {
      return {
        valid: false,
        params: defaultPortfolioStrategyParams(),
        error: `Start date cannot be in the future (max ${todayIso}).`,
      };
    }
    if (minAllowedStartDate && addedAt < minAllowedStartDate) {
      return {
        valid: false,
        params: defaultPortfolioStrategyParams(),
        error: `Cannot overlap prior closed membership; earliest start date is ${minAllowedStartDate}.`,
      };
    }

    return {
      valid: true,
      params: {
        allocation: Math.round(alloc * 100) / 100,
        feePct: Math.round(feePct * 10000) / 10000,
        slPct: Math.round(slPct * 100) / 100,
        timeStopBars,
        reArmDepth: Math.round(reArmDepth * 100) / 100,
      },
      error: null,
    };
  }, [
    addedAt,
    allocationStr,
    feePctStr,
    instrument?.currency,
    minAllowedStartDate,
    reArmStr,
    slPctStr,
    timeStopStr,
    todayIso,
  ]);

  const closePreview = useMemo(() => {
    if (mode !== "manage" || !activeInterval || !symbol) return null;
    if (!isValidIsoCalendarDate(removedAt)) {
      return { error: "Enter a valid closure date.", isLiveToday: false };
    }
    if (removedAt < activeInterval.addedAt) {
      return {
        error: `Removal date (${removedAt}) must be on or after start date (${activeInterval.addedAt}).`,
        isLiveToday: false,
      };
    }
    if (removedAt > todayIso) {
      return {
        error: `Removal date cannot be in the future (max ${todayIso}).`,
        isLiveToday: false,
      };
    }

    const isSameDayToday = removedAt === todayIso;
    const liveQuote =
      instrument && typeof instrument.price === "number" && instrument.price > 0
        ? instrument.price
        : null;
    const overridePrice = isSameDayToday && liveQuote !== null ? liveQuote : null;

    let settlementBarIso: string | null = null;
    let settlementBarClose: number | null = null;
    for (let i = candles1D.length - 1; i >= 0; i--) {
      const iso = epochSecondsToIsoDate(candles1D[i].time);
      if (iso <= removedAt) {
        settlementBarIso = iso;
        settlementBarClose = candles1D[i].close;
        break;
      }
    }

    let simulatedRealizedPnl: number | null = null;
    let liquidatedCohorts = 0;
    if (candles1D.length > 0) {
      const def = getStrategyById(activeInterval.strategyId);
      const sim = def
        ? def.simulate(
            candles1D,
            { ...activeInterval.strategyParams, startDate: null },
            {
              symbol,
              windowStartDate: activeInterval.addedAt,
              windowEndDate: removedAt,
              liquidateOnWindowEnd: true,
              liquidationPriceOverride: overridePrice,
            }
          )
        : simulateNorm200MeanReversion(
            candles1D,
            { ...activeInterval.strategyParams, startDate: null },
            {
              symbol,
              windowStartDate: activeInterval.addedAt,
              windowEndDate: removedAt,
              liquidateOnWindowEnd: true,
              liquidationPriceOverride: overridePrice,
            }
          );
      simulatedRealizedPnl = sim.kpis.realizedPnlDollars;
      liquidatedCohorts = sim.cohorts.filter(
        (c) => c.status === "closed_portfolio_exit"
      ).length;
    }

    return {
      error: null,
      isLiveToday: overridePrice !== null,
      exitPriceOverride: overridePrice,
      displayPrice: overridePrice ?? settlementBarClose,
      settlementBarIso,
      simulatedRealizedPnl,
      liquidatedCohorts,
    };
  }, [activeInterval, candles1D, instrument, mode, removedAt, symbol, todayIso]);

  if (!open || !symbol || typeof window === "undefined" || !window.document.body) {
    return null;
  }

  const busy = isSaving || submittingAction !== null;
  const inputTextClass = isMobile ? "text-base" : "text-xs";

  const handleCopyChartParams = () => {
    const copied = defaultPortfolioStrategyParams(chartStrategyParams);
    setAllocationStr(String(copied.allocation));
    setFeePctStr(String(copied.feePct));
    setSlPctStr(String(copied.slPct));
    setTimeStopStr(String(copied.timeStopBars));
    setReArmStr(String(copied.reArmDepth));
    setFormError(null);
  };

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!parsedForm.valid) {
      setFormError(parsedForm.error);
      return;
    }
    setFormError(null);
    setSubmittingAction("add");
    const res = await onAddInterval({
      symbol,
      addedAt,
      strategyId: selectedStrategyId,
      strategyParams: parsedForm.params,
    });
    setSubmittingAction(null);
    if (!res.ok) {
      setFormError(res.error ?? "Failed to add asset to portfolio.");
      return;
    }
    onClose();
  };

  const handleSaveChanges = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeInterval) return;
    if (!parsedForm.valid) {
      setFormError(parsedForm.error);
      return;
    }
    setFormError(null);
    setSubmittingAction("save");
    const res = await onUpdateActiveInterval({
      intervalId: activeInterval.intervalId,
      addedAt,
      strategyParams: parsedForm.params,
    });
    setSubmittingAction(null);
    if (!res.ok) {
      setFormError(res.error ?? "Failed to update active interval.");
      return;
    }
    onClose();
  };

  const handleCloseAndLiquidate = async () => {
    if (!activeInterval || !closePreview || closePreview.error) {
      setFormError(closePreview?.error ?? "Invalid close configuration.");
      return;
    }
    setFormError(null);
    setSubmittingAction("close");
    const res = await onCloseActiveInterval({
      intervalId: activeInterval.intervalId,
      removedAt,
      exitPriceOverride: closePreview.exitPriceOverride ?? null,
    });
    setSubmittingAction(null);
    if (!res.ok) {
      setFormError(res.error ?? "Failed to close portfolio interval.");
      return;
    }
    onClose();
  };

  const handleDelete = async () => {
    if (!activeInterval) return;
    setFormError(null);
    setSubmittingAction("delete");
    const res = await onDeleteInterval(activeInterval.intervalId);
    setSubmittingAction(null);
    if (!res.ok) {
      setFormError(res.error ?? "Failed to delete interval.");
      return;
    }
    onClose();
  };

  const decimals = instrument?.decimals ?? 2;

  return createPortal(
    <div
      className="fixed inset-0 z-40 flex items-end md:items-center justify-center bg-slate-950/60 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="portfolio-membership-dialog-title"
        data-testid="portfolio-membership-dialog"
        className={`w-full md:max-w-lg overflow-y-auto bg-white dark:bg-[#131b2b] border border-slate-200 dark:border-slate-700 shadow-2xl ${
          isMobile
            ? "rounded-t-2xl max-h-[92dvh] p-4 pb-[max(24px,env(safe-area-inset-bottom))]"
            : "rounded-xl max-h-[90vh] p-5 mx-4"
        }`}
      >
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30 font-mono text-[10px] font-semibold">
                {mode === "add" ? "NEW POSITION RULE" : "ACTIVE MEMBERSHIP"}
              </span>
              <h2
                id="portfolio-membership-dialog-title"
                className="text-sm font-semibold text-slate-900 dark:text-slate-100"
              >
                {mode === "add"
                  ? `Add ${symbol} to Portfolio`
                  : `Manage ${symbol} Membership`}
              </h2>
            </div>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              {instrument ? `${instrument.name} (${instrument.upstream_symbol})` : symbol}
              {instrument
                ? ` • Live Quote: ${formatPrice(instrument.price, decimals)} ${instrument.currency ?? "USD"}`
                : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close membership dialog"
            className="min-w-[44px] min-h-[44px] md:min-w-[36px] md:min-h-[36px] rounded-md flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form
          noValidate
          onSubmit={mode === "add" ? handleAddSubmit : handleSaveChanges}
          className="mt-4 space-y-4"
        >
          {/* Allocation per Triggered Cohort */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label
                htmlFor="portfolio-alloc-input"
                className="text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                {(instrument?.currency ?? "USD") === "USD"
                  ? "Allocation per Signal Cohort ($)"
                  : `Allocation per Signal Cohort (${instrument?.currency ?? "USD"})`}
              </label>
              <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                OPEN ×2 deploys 2× alloc
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1.5 mb-2">
              {ALLOCATION_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setAllocationStr(String(preset))}
                  className={`py-1.5 rounded-md border font-mono text-xs transition-colors ${
                    Number(allocationStr) === preset
                      ? "border-amber-500 bg-amber-500/15 text-amber-800 dark:text-amber-300 font-semibold"
                      : "border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600"
                  }`}
                >
                  {formatAllocationChip(preset, instrument?.currency ?? "USD")}
                </button>
              ))}
            </div>
            <input
              id="portfolio-alloc-input"
              type="number"
              inputMode="decimal"
              min={NORM200_PARAM_LIMITS.allocation.min}
              max={NORM200_PARAM_LIMITS.allocation.max}
              step="10"
              value={allocationStr}
              onChange={(e) => setAllocationStr(e.target.value)}
              className={`w-full px-3 py-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b0f17] font-mono tabular-nums ${inputTextClass} text-slate-900 dark:text-slate-100 focus:border-amber-500 focus:outline-none`}
            />
          </div>

          {/* Entry Start Date */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label
                htmlFor="portfolio-added-at"
                className="text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                Membership Start Date (UTC)
              </label>
              {minAllowedStartDate && (
                <span className="text-[10px] font-mono text-amber-700 dark:text-amber-400">
                  Min: {minAllowedStartDate}
                </span>
              )}
            </div>
            <input
              id="portfolio-added-at"
              type="date"
              min={effectiveMinDate}
              max={todayIso}
              value={addedAt}
              onChange={(e) => setAddedAt(e.target.value)}
              className={`w-full px-3 py-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b0f17] font-mono ${inputTextClass} text-slate-900 dark:text-slate-100 focus:border-amber-500 focus:outline-none`}
            />
            {isValidIsoCalendarDate(addedAt) && addedAt < todayIso && (
              <div className="mt-2 rounded-md border border-cyan-500/30 bg-cyan-500/10 p-2.5 flex items-start gap-2 text-[11px] text-cyan-900 dark:text-cyan-200">
                <Info className="w-4 h-4 shrink-0 mt-0.5 text-cyan-600 dark:text-cyan-400" />
                <span>
                  <strong>Backdated Start ({addedAt}):</strong> Norm200 indicators
                  still warm up across full history, while new strategy entry signals
                  only trigger on or after {addedAt}.
                </span>
              </div>
            )}
          </div>

          {/* Collapsible Norm200 Strategy Parameters */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0b0f17]/50">
            <button
              type="button"
              onClick={() => setParamsExpanded((v) => !v)}
              className="w-full px-3 py-2.5 flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-200"
            >
              <span>
                Strategy Parameters (<code>{selectedStrategyId}</code>)
              </span>
              <div className="flex items-center gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                <span>
                  Fee {feePctStr}% • SL -{slPctStr}% • {timeStopStr}b
                </span>
                {paramsExpanded ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
              </div>
            </button>
            {paramsExpanded && (
              <div className="px-3 pb-3 pt-1 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                {mode === "add" && (
                  <div>
                    <label
                      htmlFor="portfolio-strategy-select"
                      className="block text-[11px] text-slate-600 dark:text-slate-300 mb-1"
                    >
                      Strategy
                    </label>
                    <select
                      id="portfolio-strategy-select"
                      data-testid="portfolio-strategy-select"
                      value={selectedStrategyId}
                      onChange={(e) => setSelectedStrategyId(e.target.value as StrategyId)}
                      className={`w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] ${inputTextClass} text-slate-900 dark:text-slate-100`}
                    >
                      {STRATEGIES.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.shortName})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Saved per interval; decoupled from URL exploration controls.
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyChartParams}
                    className="text-[11px] font-medium text-cyan-700 dark:text-cyan-400 hover:underline shrink-0"
                  >
                    Copy from Chart Settings
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label
                      htmlFor="portfolio-fee-input"
                      className="block text-[11px] text-slate-600 dark:text-slate-300 mb-1"
                    >
                      Fee / Slippage (%)
                    </label>
                    <input
                      id="portfolio-fee-input"
                      type="number"
                      step={NORM200_PARAM_LIMITS.feePct.step}
                      min={NORM200_PARAM_LIMITS.feePct.min}
                      max={NORM200_PARAM_LIMITS.feePct.max}
                      value={feePctStr}
                      onChange={(e) => setFeePctStr(e.target.value)}
                      className={`w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] font-mono ${inputTextClass} text-slate-900 dark:text-slate-100`}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="portfolio-sl-input"
                      className="block text-[11px] text-slate-600 dark:text-slate-300 mb-1"
                    >
                      Initial Stop-Loss (%)
                    </label>
                    <input
                      id="portfolio-sl-input"
                      type="number"
                      step={NORM200_PARAM_LIMITS.slPct.step}
                      min={NORM200_PARAM_LIMITS.slPct.min}
                      max={NORM200_PARAM_LIMITS.slPct.max}
                      value={slPctStr}
                      onChange={(e) => setSlPctStr(e.target.value)}
                      className={`w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] font-mono ${inputTextClass} text-slate-900 dark:text-slate-100`}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="portfolio-tstop-input"
                      className="block text-[11px] text-slate-600 dark:text-slate-300 mb-1"
                    >
                      Time Stop (bars)
                    </label>
                    <input
                      id="portfolio-tstop-input"
                      type="number"
                      step={NORM200_PARAM_LIMITS.timeStopBars.step}
                      min={NORM200_PARAM_LIMITS.timeStopBars.min}
                      max={NORM200_PARAM_LIMITS.timeStopBars.max}
                      value={timeStopStr}
                      onChange={(e) => setTimeStopStr(e.target.value)}
                      className={`w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] font-mono ${inputTextClass} text-slate-900 dark:text-slate-100`}
                    />
                  </div>
                  {selectedStrategyId !== "ha_ma_1m" && (
                    <div>
                      <label
                        htmlFor="portfolio-rearm-input"
                        className="block text-[11px] text-slate-600 dark:text-slate-300 mb-1"
                      >
                        Re-Arm Depth (σ)
                      </label>
                      <input
                        id="portfolio-rearm-input"
                        type="number"
                        step={NORM200_PARAM_LIMITS.reArmDepth.step}
                        min={NORM200_PARAM_LIMITS.reArmDepth.min}
                        max={NORM200_PARAM_LIMITS.reArmDepth.max}
                        value={reArmStr}
                        onChange={(e) => setReArmStr(e.target.value)}
                        className={`w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] font-mono ${inputTextClass} text-slate-900 dark:text-slate-100`}
                      />
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {(formError || (!parsedForm.valid && parsedForm.error)) && (
            <div
              role="alert"
              className="rounded-md border border-rose-500/40 bg-rose-500/10 p-2.5 text-xs text-rose-700 dark:text-rose-300"
            >
              {formError ?? parsedForm.error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="min-h-[38px] px-3 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || !parsedForm.valid}
              className="min-h-[38px] px-4 rounded-md bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-xs font-semibold text-slate-950"
            >
              {submittingAction === "add"
                ? "Adding..."
                : submittingAction === "save"
                  ? "Saving & Re-Simulating..."
                  : mode === "add"
                    ? `Add ${symbol} to Portfolio`
                    : "Save Changes"}
            </button>
          </div>
        </form>

        {/* Manage Mode: Close & Liquidate + Two-Step Delete Mistaken Entry */}
        {mode === "manage" && activeInterval && (
          <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800 space-y-4">
            <div className="rounded-lg border border-amber-500/35 bg-amber-500/5 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Close & Liquidate Position
                </h3>
                {closePreview && !closePreview.error && (
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                      closePreview.isLiveToday
                        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                        : "bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
                    }`}
                  >
                    {closePreview.isLiveToday ? "Live Quote Freeze" : "1D Close Settlement"}
                  </span>
                )}
              </div>

              <div>
                <label
                  htmlFor="portfolio-removed-at"
                  className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1"
                >
                  Removal / Liquidation Date (UTC)
                </label>
                <input
                  id="portfolio-removed-at"
                  type="date"
                  min={activeInterval.addedAt}
                  max={todayIso}
                  value={removedAt}
                  onChange={(e) => setRemovedAt(e.target.value)}
                  className={`w-full px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b0f17] font-mono ${inputTextClass} text-slate-900 dark:text-slate-100`}
                />
              </div>

              {candlesLoading && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Loading 1D candle history for settlement preview...
                </p>
              )}

              {closePreview?.error ? (
                <p className="text-[11px] text-rose-600 dark:text-rose-400">
                  {closePreview.error}
                </p>
              ) : closePreview ? (
                <div className="text-[11px] text-slate-600 dark:text-slate-300 space-y-1 font-mono">
                  <div>
                    Settlement Price:{" "}
                    <strong>
                      {closePreview.displayPrice !== null
                        ? formatPrice(closePreview.displayPrice, decimals)
                        : "—"}
                    </strong>
                    {closePreview.isLiveToday
                      ? " (frozen intraday live quote)"
                      : closePreview.settlementBarIso
                        ? ` (${closePreview.settlementBarIso} bar close)`
                        : ""}
                  </div>
                  {typeof closePreview.simulatedRealizedPnl === "number" && (
                    <div>
                      Open Cohorts Settled: {closePreview.liquidatedCohorts} • Final
                      Realized P&L:{" "}
                      <strong
                        className={
                          closePreview.simulatedRealizedPnl >= 0
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-rose-600 dark:text-rose-400"
                        }
                      >
                        {formatMoneyInCurrency(
                          closePreview.simulatedRealizedPnl,
                          instrument?.currency ?? "USD",
                          { signed: true }
                        )}
                      </strong>
                    </div>
                  )}
                </div>
              ) : null}

              <button
                type="button"
                disabled={busy || Boolean(closePreview?.error)}
                onClick={() => void handleCloseAndLiquidate()}
                className="w-full min-h-[38px] px-3 rounded-md border border-amber-500/60 bg-amber-500/15 hover:bg-amber-500/25 disabled:opacity-50 text-xs font-semibold text-amber-900 dark:text-amber-200"
              >
                {submittingAction === "close"
                  ? "Closing & Liquidating..."
                  : `Close Membership & Record Realized Exit (${removedAt})`}
              </button>
            </div>

            {/* Danger Zone: Delete Mistaken Entry */}
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/5 p-3">
              {!confirmDeleteStep ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-600 dark:text-slate-300">
                    Erase mistaken interval without keeping Closed History?
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmDeleteStep(true)}
                    className="min-h-[34px] px-2.5 rounded border border-rose-500/40 text-[11px] font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-500/10 flex items-center gap-1 shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete Mistake
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-start gap-2 text-xs text-rose-700 dark:text-rose-300">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      Permanently delete {symbol} ({activeInterval.addedAt})? All trades
                      from this membership window will be removed completely.
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDelete()}
                      className="min-h-[34px] px-3 rounded bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-xs font-semibold text-white"
                    >
                      {submittingAction === "delete"
                        ? "Deleting..."
                        : "Confirm Permanent Delete"}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmDeleteStep(false)}
                      className="min-h-[34px] px-3 rounded border border-slate-300 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      Keep Entry
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>,
    window.document.body
  );
}
