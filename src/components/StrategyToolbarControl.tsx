import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  BookOpen,
  RotateCcw,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { STRATEGIES } from "../strategies/registry";
import {
  DEFAULT_NORM200_PARAMS,
  NORM200_PARAM_LIMITS,
  type Norm200StrategyParams,
  type StrategyId,
} from "../strategies/types";
import { formatAllocationChip } from "../utils/format";
import { acquireBodyScrollLock } from "../utils/scrollLock";
import type { StrategyLayerVisibility } from "../utils/strategyPrimitive";

interface StrategyToolbarControlProps {
  strategyId: StrategyId | null;
  currency?: string;
  params: Norm200StrategyParams;
  layers: StrategyLayerVisibility;
  isDrifted: boolean;
  driftSummary: string;
  onSelectStrategy: (next: StrategyId | null) => void;
  onUpdateParams: (patch: Partial<Norm200StrategyParams>) => void;
  onResetDefaults: () => void;
  onUpdateLayers: (patch: Partial<StrategyLayerVisibility>) => void;
  onSnapToDefaults: () => void;
  onOpenRulebook: () => void;
}

interface DraftFields {
  allocation: string;
  feePct: string;
  slPct: string;
  timeStopBars: string;
  reArmDepth: string;
  startDate: string;
}

interface DraftErrors {
  allocation?: string;
  feePct?: string;
  slPct?: string;
  timeStopBars?: string;
  reArmDepth?: string;
  startDate?: string;
}

const ALLOCATION_PRESETS = [500, 1000, 5000, 10000] as const;

function paramsToDraft(params: Norm200StrategyParams): DraftFields {
  return {
    allocation: String(params.allocation),
    feePct: String(params.feePct),
    slPct: String(params.slPct),
    timeStopBars: String(params.timeStopBars),
    reArmDepth: String(params.reArmDepth),
    startDate: params.startDate ?? "",
  };
}

function isValidIsoCalendarDate(raw: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  const [yStr, mStr, dStr] = raw.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function validateAndParseDraft(draft: DraftFields): {
  patch: Partial<Norm200StrategyParams>;
  errors: DraftErrors;
} {
  const errors: DraftErrors = {};
  const patch: Partial<Norm200StrategyParams> = {};

  const alloc = Number(draft.allocation);
  if (
    draft.allocation.trim() === "" ||
    !Number.isFinite(alloc) ||
    alloc < NORM200_PARAM_LIMITS.allocation.min ||
    alloc > NORM200_PARAM_LIMITS.allocation.max
  ) {
    errors.allocation = `Enter $${NORM200_PARAM_LIMITS.allocation.min}–$${NORM200_PARAM_LIMITS.allocation.max.toLocaleString("en-US")}`;
  } else {
    patch.allocation = Math.round(alloc * 100) / 100;
  }

  const fee = Number(draft.feePct);
  if (
    draft.feePct.trim() === "" ||
    !Number.isFinite(fee) ||
    fee < NORM200_PARAM_LIMITS.feePct.min ||
    fee > NORM200_PARAM_LIMITS.feePct.max
  ) {
    errors.feePct = `${NORM200_PARAM_LIMITS.feePct.min}–${NORM200_PARAM_LIMITS.feePct.max}%`;
  } else {
    patch.feePct = Math.round(fee * 1000) / 1000;
  }

  const sl = Number(draft.slPct);
  if (
    draft.slPct.trim() === "" ||
    !Number.isFinite(sl) ||
    sl < NORM200_PARAM_LIMITS.slPct.min ||
    sl > NORM200_PARAM_LIMITS.slPct.max
  ) {
    errors.slPct = `${NORM200_PARAM_LIMITS.slPct.min}–${NORM200_PARAM_LIMITS.slPct.max}%`;
  } else {
    patch.slPct = Math.round(sl * 100) / 100;
  }

  const tstop = Number(draft.timeStopBars);
  if (
    draft.timeStopBars.trim() === "" ||
    !Number.isFinite(tstop) ||
    !Number.isInteger(tstop) ||
    tstop < NORM200_PARAM_LIMITS.timeStopBars.min ||
    tstop > NORM200_PARAM_LIMITS.timeStopBars.max
  ) {
    errors.timeStopBars = `Int ${NORM200_PARAM_LIMITS.timeStopBars.min}–${NORM200_PARAM_LIMITS.timeStopBars.max}`;
  } else {
    patch.timeStopBars = tstop;
  }

  const rearm = Number(draft.reArmDepth);
  if (
    draft.reArmDepth.trim() === "" ||
    !Number.isFinite(rearm) ||
    rearm < NORM200_PARAM_LIMITS.reArmDepth.min ||
    rearm > NORM200_PARAM_LIMITS.reArmDepth.max
  ) {
    errors.reArmDepth = `${NORM200_PARAM_LIMITS.reArmDepth.min.toFixed(1)}–${NORM200_PARAM_LIMITS.reArmDepth.max.toFixed(1)}σ`;
  } else {
    patch.reArmDepth = Math.round(rearm * 100) / 100;
  }

  const trimmedStart = draft.startDate.trim();
  if (trimmedStart === "") {
    patch.startDate = null;
  } else if (isValidIsoCalendarDate(trimmedStart)) {
    patch.startDate = trimmedStart;
  } else {
    errors.startDate = "Use YYYY-MM-DD";
  }

  return { patch, errors };
}

export function StrategyToolbarControl({
  strategyId,
  currency = "USD",
  params,
  layers,
  isDrifted,
  driftSummary,
  onSelectStrategy,
  onUpdateParams,
  onResetDefaults,
  onUpdateLayers,
  onSnapToDefaults,
  onOpenRulebook,
}: StrategyToolbarControlProps) {
  const [open, setOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(max-width: 767px)").matches
      : false
  );
  const [coords, setCoords] = useState<{ top: number; left: number }>({
    top: 84,
    left: 24,
  });
  const [draft, setDraft] = useState<DraftFields>(() => paramsToDraft(params));
  const [errors, setErrors] = useState<DraftErrors>({});

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const debounceTimerRef = useRef<number | null>(null);
  const prevOpenRef = useRef(open);
  const prevParamsRef = useRef(params);
  const draftRef = useRef(draft);
  const paramsRef = useRef(params);
  const onUpdateParamsRef = useRef(onUpdateParams);
  const discardingRef = useRef(false);

  draftRef.current = draft;
  paramsRef.current = params;
  onUpdateParamsRef.current = onUpdateParams;

  const activeStrategy = STRATEGIES.find((s) => s.id === strategyId) ?? null;

  // Responsive breakpoint listener (<768px renders bottom sheet)
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const mql = window.matchMedia("(max-width: 767px)");
    const update = () => setIsMobile(mql.matches);
    update();
    if (typeof mql.addEventListener === "function") {
      mql.addEventListener("change", update);
      return () => mql.removeEventListener("change", update);
    }
    mql.addListener?.(update);
    return () => mql.removeListener?.(update);
  }, []);

  // Sync draft when external params change or when popover opens
  useEffect(() => {
    const justOpened = open && !prevOpenRef.current;
    const paramsChanged =
      prevParamsRef.current.allocation !== params.allocation ||
      prevParamsRef.current.feePct !== params.feePct ||
      prevParamsRef.current.slPct !== params.slPct ||
      prevParamsRef.current.timeStopBars !== params.timeStopBars ||
      prevParamsRef.current.reArmDepth !== params.reArmDepth ||
      prevParamsRef.current.startDate !== params.startDate;

    if (justOpened) {
      discardingRef.current = false;
    }
    if (justOpened || paramsChanged) {
      setDraft(paramsToDraft(params));
      setErrors({});
    }
    prevOpenRef.current = open;
    prevParamsRef.current = params;
  }, [open, params]);

  // Body scroll lock strictly on mobile sheet mode
  useEffect(() => {
    if (!open || !isMobile) return;
    return acquireBodyScrollLock();
  }, [open, isMobile]);

  const updatePopoverPosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger || typeof window === "undefined") return;
    const rect = trigger.getBoundingClientRect();
    const popoverWidth = Math.min(372, Math.max(280, window.innerWidth - 24));
    const left = Math.max(
      12,
      Math.min(window.innerWidth - popoverWidth - 12, rect.right - popoverWidth)
    );
    const maxTop = Math.max(12, window.innerHeight - 160);
    const top = Math.min(maxTop, Math.max(12, rect.bottom + 8));
    setCoords({ top, left });
  }, []);

  useEffect(() => {
    if (!open || isMobile) return;
    updatePopoverPosition();
    window.addEventListener("resize", updatePopoverPosition);
    window.addEventListener("scroll", updatePopoverPosition, true);
    return () => {
      window.removeEventListener("resize", updatePopoverPosition);
      window.removeEventListener("scroll", updatePopoverPosition, true);
    };
  }, [open, isMobile, updatePopoverPosition]);

  const closePopover = useCallback((flushPendingValid = false) => {
    if (!flushPendingValid) {
      discardingRef.current = true;
    }
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
      if (flushPendingValid) {
        const { patch } = validateAndParseDraft(draftRef.current);
        const cur = paramsRef.current;
        const diff: Partial<Norm200StrategyParams> = {};
        if (patch.allocation !== undefined && patch.allocation !== cur.allocation) {
          diff.allocation = patch.allocation;
        }
        if (patch.feePct !== undefined && patch.feePct !== cur.feePct) {
          diff.feePct = patch.feePct;
        }
        if (patch.slPct !== undefined && patch.slPct !== cur.slPct) {
          diff.slPct = patch.slPct;
        }
        if (patch.timeStopBars !== undefined && patch.timeStopBars !== cur.timeStopBars) {
          diff.timeStopBars = patch.timeStopBars;
        }
        if (patch.reArmDepth !== undefined && patch.reArmDepth !== cur.reArmDepth) {
          diff.reArmDepth = patch.reArmDepth;
        }
        if (patch.startDate !== undefined && patch.startDate !== cur.startDate) {
          diff.startDate = patch.startDate;
        }
        if (Object.keys(diff).length > 0) {
          onUpdateParamsRef.current(diff);
        }
      }
    }
    setOpen(false);
    triggerRef.current?.focus();
  }, []);

  // Outside click & Escape dismissal
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) {
        return;
      }
      closePopover(true);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        closePopover(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open, closePopover]);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  const extractChangedPatch = (
    parsed: Partial<Norm200StrategyParams>
  ): Partial<Norm200StrategyParams> => {
    const diff: Partial<Norm200StrategyParams> = {};
    if (
      parsed.allocation !== undefined &&
      parsed.allocation !== params.allocation
    ) {
      diff.allocation = parsed.allocation;
    }
    if (parsed.feePct !== undefined && parsed.feePct !== params.feePct) {
      diff.feePct = parsed.feePct;
    }
    if (parsed.slPct !== undefined && parsed.slPct !== params.slPct) {
      diff.slPct = parsed.slPct;
    }
    if (
      parsed.timeStopBars !== undefined &&
      parsed.timeStopBars !== params.timeStopBars
    ) {
      diff.timeStopBars = parsed.timeStopBars;
    }
    if (
      parsed.reArmDepth !== undefined &&
      parsed.reArmDepth !== params.reArmDepth
    ) {
      diff.reArmDepth = parsed.reArmDepth;
    }
    if (
      parsed.startDate !== undefined &&
      parsed.startDate !== params.startDate
    ) {
      diff.startDate = parsed.startDate;
    }
    return diff;
  };

  const commitDraftImmediate = (nextDraft: DraftFields) => {
    if (discardingRef.current) {
      return;
    }
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    const { patch, errors: nextErrors } = validateAndParseDraft(nextDraft);
    setErrors(nextErrors);
    const changed = extractChangedPatch(patch);
    if (Object.keys(changed).length > 0) {
      onUpdateParams(changed);
    }
  };

  const handleFieldChange = (field: keyof DraftFields, value: string) => {
    const nextDraft = { ...draft, [field]: value };
    setDraft(nextDraft);
    const { patch, errors: nextErrors } = validateAndParseDraft(nextDraft);
    setErrors(nextErrors);
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    const changed = extractChangedPatch(patch);
    if (Object.keys(changed).length > 0) {
      debounceTimerRef.current = window.setTimeout(() => {
        debounceTimerRef.current = null;
        onUpdateParams(changed);
      }, 150);
    }
  };

  const triggerClass =
    strategyId === null
      ? "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 bg-white dark:bg-[#0b0f17] hover:text-slate-900 dark:hover:text-slate-100"
      : isDrifted
        ? "bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-500"
        : "bg-cyan-50 dark:bg-cyan-950/50 text-cyan-700 dark:text-cyan-300 border-cyan-500";

  const popoverBody = (
    <div
      ref={popoverRef}
      role="dialog"
      aria-label="Strategy configuration"
      data-testid="strategy-config-popover"
      style={
        isMobile
          ? undefined
          : {
              position: "fixed",
              top: coords.top,
              left: coords.left,
              width: "min(372px, calc(100vw - 24px))",
            }
      }
      className={
        isMobile
          ? "fixed inset-x-0 bottom-0 z-30 rounded-t-2xl border-t border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] shadow-2xl max-h-[85dvh] overflow-y-auto p-4 pb-[max(16px,env(safe-area-inset-bottom))]"
          : "z-30 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] shadow-2xl max-h-[min(640px,calc(100vh-24px))] overflow-y-auto p-3.5"
      }
    >
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Trading Strategies
          </span>
        </div>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => closePopover(false)}
          aria-label="Close strategy configuration"
          className="p-1 rounded-md text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Strategy Selector Cards */}
      <div className="mt-3 space-y-1.5" role="radiogroup" aria-label="Select strategy">
        <button
          type="button"
          role="radio"
          aria-checked={strategyId === null}
          data-testid="strategy-option-off"
          onClick={() => onSelectStrategy(null)}
          className={`w-full text-left px-3 py-2 rounded-lg border text-xs transition-colors ${
            strategyId === null
              ? "border-blue-600 bg-blue-50/70 dark:bg-blue-950/30 text-slate-900 dark:text-slate-100"
              : "border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900/60 text-slate-700 dark:text-slate-300"
          }`}
        >
          <div className="flex items-center justify-between font-medium">
            <span>Off (Market Exploration Only)</span>
            {strategyId === null && (
              <span className="text-[11px] font-mono text-blue-600 dark:text-blue-400">
                Active
              </span>
            )}
          </div>
        </button>

        {STRATEGIES.map((strat) => {
          const selected = strategyId === strat.id;
          return (
            <button
              key={strat.id}
              type="button"
              role="radio"
              aria-checked={selected}
              data-testid={`strategy-option-${strat.id}`}
              onClick={() => onSelectStrategy(strat.id)}
              className={`w-full text-left px-3 py-2 rounded-lg border text-xs transition-colors ${
                selected
                  ? "border-cyan-500 bg-cyan-50/70 dark:bg-cyan-950/35 text-slate-900 dark:text-slate-100"
                  : "border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900/60 text-slate-700 dark:text-slate-300"
              }`}
            >
              <div className="flex items-center justify-between gap-2 font-semibold">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-cyan-500" aria-hidden="true" />
                  <span>{strat.name}</span>
                </span>
                {selected && (
                  <span className="text-[11px] font-mono text-cyan-700 dark:text-cyan-300">
                    Active
                  </span>
                )}
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                {strat.summary}
              </p>
            </button>
          );
        })}

        <div
          aria-disabled="true"
          className="px-3 py-1.5 rounded-lg border border-dashed border-slate-200 dark:border-slate-800 text-[11px] text-slate-400 dark:text-slate-500"
        >
          More strategies coming soon (SMA Trend, Vol Breakout)
        </div>
      </div>

      {/* Active Strategy Settings */}
      {activeStrategy && (
        <div className="mt-3 space-y-3">
          {isDrifted && (
            <div
              data-testid="strategy-popover-drift-warning"
              className="p-2.5 rounded-lg border border-amber-500/60 bg-amber-50 dark:bg-amber-950/30 text-[11px] text-amber-800 dark:text-amber-200 space-y-1.5"
            >
              <div className="flex items-start gap-1.5 font-medium">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-500" />
                <span>{driftSummary}</span>
              </div>
              <button
                type="button"
                data-testid="strategy-snap-btn"
                onClick={onSnapToDefaults}
                className="px-2 py-1 rounded bg-amber-600 hover:bg-amber-700 text-white font-medium text-[11px] transition-colors"
              >
                Snap to 1D • Norm200 • 1σ
              </button>
            </div>
          )}

          {/* Read-only rule summary pills */}
          <div className="flex flex-wrap gap-1" aria-label="Fixed strategy rules">
            {activeStrategy.fixedRules.map((rule) => (
              <span
                key={rule}
                className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#0b0f17] border border-slate-200 dark:border-slate-800 text-[10px] font-mono text-slate-600 dark:text-slate-400"
              >
                {rule}
              </span>
            ))}
          </div>

          {/* Allocation presets + inputs */}
          <div className="space-y-2.5">
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label
                  htmlFor="strat-param-allocation"
                  className="text-[11px] font-medium text-slate-700 dark:text-slate-300"
                >
                  {currency === "USD"
                    ? "Allocation / Signal ($)"
                    : `Allocation / Signal (${currency})`}
                </label>
                <div className="flex items-center gap-1">
                  {ALLOCATION_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        const next = { ...draft, allocation: String(preset) };
                        setDraft(next);
                        commitDraftImmediate(next);
                      }}
                      className={`px-1.5 py-0.5 rounded text-[10px] font-mono border transition-colors ${
                        params.allocation === preset
                          ? "border-cyan-500 bg-cyan-50 dark:bg-cyan-950/40 text-cyan-700 dark:text-cyan-300"
                          : "border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                      }`}
                    >
                      {formatAllocationChip(preset, currency)}
                    </button>
                  ))}
                </div>
              </div>
              <input
                id="strat-param-allocation"
                type="number"
                inputMode="decimal"
                min={NORM200_PARAM_LIMITS.allocation.min}
                max={NORM200_PARAM_LIMITS.allocation.max}
                step={NORM200_PARAM_LIMITS.allocation.step}
                value={draft.allocation}
                aria-invalid={Boolean(errors.allocation)}
                onChange={(e) => handleFieldChange("allocation", e.target.value)}
                onBlur={() => commitDraftImmediate(draft)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitDraftImmediate(draft);
                }}
                className={`w-full px-2.5 py-1.5 rounded-md border bg-white dark:bg-[#0b0f17] font-mono tabular-nums ${
                  isMobile ? "text-base" : "text-xs"
                } text-slate-900 dark:text-slate-100 ${
                  errors.allocation
                    ? "border-rose-500 focus:outline-none"
                    : "border-slate-200 dark:border-slate-700 focus:border-cyan-500 focus:outline-none"
                }`}
              />
              {errors.allocation && (
                <p className="mt-0.5 text-[10px] text-rose-500">{errors.allocation}</p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label
                  htmlFor="strat-param-fee"
                  className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Fee / Slippage (%)
                </label>
                <input
                  id="strat-param-fee"
                  type="number"
                  inputMode="decimal"
                  min={NORM200_PARAM_LIMITS.feePct.min}
                  max={NORM200_PARAM_LIMITS.feePct.max}
                  step={NORM200_PARAM_LIMITS.feePct.step}
                  value={draft.feePct}
                  aria-invalid={Boolean(errors.feePct)}
                  onChange={(e) => handleFieldChange("feePct", e.target.value)}
                  onBlur={() => commitDraftImmediate(draft)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") commitDraftImmediate(draft);
                  }}
                  className={`w-full px-2 py-1.5 rounded-md border bg-white dark:bg-[#0b0f17] font-mono tabular-nums ${
                    isMobile ? "text-base" : "text-xs"
                  } text-slate-900 dark:text-slate-100 ${
                    errors.feePct
                      ? "border-rose-500 focus:outline-none"
                      : "border-slate-200 dark:border-slate-700 focus:border-cyan-500 focus:outline-none"
                  }`}
                />
                {errors.feePct && (
                  <p className="mt-0.5 text-[10px] text-rose-500">{errors.feePct}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="strat-param-sl"
                  className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Initial SL (%)
                </label>
                <input
                  id="strat-param-sl"
                  type="number"
                  inputMode="decimal"
                  min={NORM200_PARAM_LIMITS.slPct.min}
                  max={NORM200_PARAM_LIMITS.slPct.max}
                  step={NORM200_PARAM_LIMITS.slPct.step}
                  value={draft.slPct}
                  aria-invalid={Boolean(errors.slPct)}
                  onChange={(e) => handleFieldChange("slPct", e.target.value)}
                  onBlur={() => commitDraftImmediate(draft)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") commitDraftImmediate(draft);
                  }}
                  className={`w-full px-2 py-1.5 rounded-md border bg-white dark:bg-[#0b0f17] font-mono tabular-nums ${
                    isMobile ? "text-base" : "text-xs"
                  } text-slate-900 dark:text-slate-100 ${
                    errors.slPct
                      ? "border-rose-500 focus:outline-none"
                      : "border-slate-200 dark:border-slate-700 focus:border-cyan-500 focus:outline-none"
                  }`}
                />
                {errors.slPct && (
                  <p className="mt-0.5 text-[10px] text-rose-500">{errors.slPct}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="strat-param-tstop"
                  className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Time Stop (bars)
                </label>
                <input
                  id="strat-param-tstop"
                  type="number"
                  inputMode="numeric"
                  min={NORM200_PARAM_LIMITS.timeStopBars.min}
                  max={NORM200_PARAM_LIMITS.timeStopBars.max}
                  step={NORM200_PARAM_LIMITS.timeStopBars.step}
                  value={draft.timeStopBars}
                  aria-invalid={Boolean(errors.timeStopBars)}
                  onChange={(e) => handleFieldChange("timeStopBars", e.target.value)}
                  onBlur={() => commitDraftImmediate(draft)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") commitDraftImmediate(draft);
                  }}
                  className={`w-full px-2 py-1.5 rounded-md border bg-white dark:bg-[#0b0f17] font-mono tabular-nums ${
                    isMobile ? "text-base" : "text-xs"
                  } text-slate-900 dark:text-slate-100 ${
                    errors.timeStopBars
                      ? "border-rose-500 focus:outline-none"
                      : "border-slate-200 dark:border-slate-700 focus:border-cyan-500 focus:outline-none"
                  }`}
                />
                {errors.timeStopBars && (
                  <p className="mt-0.5 text-[10px] text-rose-500">{errors.timeStopBars}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="strat-param-rearm"
                  className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Re-arm Depth (σ)
                </label>
                <input
                  id="strat-param-rearm"
                  type="number"
                  inputMode="decimal"
                  min={NORM200_PARAM_LIMITS.reArmDepth.min}
                  max={NORM200_PARAM_LIMITS.reArmDepth.max}
                  step={NORM200_PARAM_LIMITS.reArmDepth.step}
                  value={draft.reArmDepth}
                  aria-invalid={Boolean(errors.reArmDepth)}
                  onChange={(e) => handleFieldChange("reArmDepth", e.target.value)}
                  onBlur={() => commitDraftImmediate(draft)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") commitDraftImmediate(draft);
                  }}
                  className={`w-full px-2 py-1.5 rounded-md border bg-white dark:bg-[#0b0f17] font-mono tabular-nums ${
                    isMobile ? "text-base" : "text-xs"
                  } text-slate-900 dark:text-slate-100 ${
                    errors.reArmDepth
                      ? "border-rose-500 focus:outline-none"
                      : "border-slate-200 dark:border-slate-700 focus:border-cyan-500 focus:outline-none"
                  }`}
                />
                {errors.reArmDepth && (
                  <p className="mt-0.5 text-[10px] text-rose-500">{errors.reArmDepth}</p>
                )}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label
                  htmlFor="strat-param-start"
                  className="text-[11px] font-medium text-slate-700 dark:text-slate-300"
                >
                  Start Date (optional UTC)
                </label>
                {draft.startDate !== "" && (
                  <button
                    type="button"
                    onClick={() => {
                      const next = { ...draft, startDate: "" };
                      setDraft(next);
                      commitDraftImmediate(next);
                    }}
                    className="text-[10px] text-cyan-700 dark:text-cyan-400 hover:underline"
                  >
                    Full History
                  </button>
                )}
              </div>
              <input
                id="strat-param-start"
                type="date"
                placeholder="YYYY-MM-DD"
                value={draft.startDate}
                aria-invalid={Boolean(errors.startDate)}
                onChange={(e) => handleFieldChange("startDate", e.target.value)}
                onBlur={() => commitDraftImmediate(draft)}
                className={`w-full px-2 py-1.5 rounded-md border bg-white dark:bg-[#0b0f17] font-mono tabular-nums ${
                  isMobile ? "text-base" : "text-xs"
                } text-slate-900 dark:text-slate-100 ${
                  errors.startDate
                    ? "border-rose-500 focus:outline-none"
                    : "border-slate-200 dark:border-slate-700 focus:border-cyan-500 focus:outline-none"
                }`}
              />
              {errors.startDate && (
                <p className="mt-0.5 text-[10px] text-rose-500">{errors.startDate}</p>
              )}
            </div>
          </div>

          {/* Chart Layer Visibility */}
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
            <div className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
              Chart Overlays
            </div>
            <div className="flex flex-wrap gap-3 text-[11px] text-slate-600 dark:text-slate-300">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={layers.showMarkers}
                  onChange={(e) => onUpdateLayers({ showMarkers: e.target.checked })}
                  className="rounded border-slate-300 dark:border-slate-600 text-cyan-600"
                />
                <span>Markers</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={layers.showSlLines}
                  onChange={(e) => onUpdateLayers({ showSlLines: e.target.checked })}
                  className="rounded border-slate-300 dark:border-slate-600 text-cyan-600"
                />
                <span>SL Step-Lines</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={layers.showGuides}
                  onChange={(e) => onUpdateLayers({ showGuides: e.target.checked })}
                  className="rounded border-slate-300 dark:border-slate-600 text-cyan-600"
                />
                <span>+7d/+14d Guides</span>
              </label>
            </div>
          </div>

          {/* Footer actions */}
          <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <button
              type="button"
              data-testid="strategy-reset-defaults"
              onClick={() => {
                setDraft(paramsToDraft(DEFAULT_NORM200_PARAMS));
                setErrors({});
                onResetDefaults();
              }}
              className="inline-flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset Defaults</span>
            </button>
            <button
              type="button"
              data-testid="strategy-open-rulebook"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                closePopover(false);
                onOpenRulebook();
              }}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-cyan-700 dark:text-cyan-400 hover:underline"
            >
              <BookOpen className="w-3 h-3" />
              <span>Rulebook ↗</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        data-testid="strategy-trigger-button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ${triggerClass}`}
      >
        {strategyId !== null ? (
          isDrifted ? (
            <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
          ) : (
            <span className="w-1.5 h-1.5 rounded-full bg-cyan-500 shrink-0" aria-hidden="true" />
          )
        ) : (
          <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
        )}
        <span>
          {activeStrategy ? `Strat: ${activeStrategy.shortName}` : "Strategies"}
        </span>
      </button>

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <>
            {isMobile && (
              <div
                aria-hidden="true"
                onClick={() => closePopover(true)}
                className="fixed inset-0 z-30 bg-slate-950/50 backdrop-blur-[1px]"
              />
            )}
            {popoverBody}
          </>,
          document.body
        )}
    </>
  );
}
