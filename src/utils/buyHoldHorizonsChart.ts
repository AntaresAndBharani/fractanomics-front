import type { BuyHoldHorizonResult, HorizonId } from "../types/market";
import {
  formatCompactAxisMoney,
  formatCompactAxisPercent,
  isXirrSubYear,
} from "./buyHoldHorizonFormat";

export type HorizonChartMetric = "profit" | "return_pct" | "xirr_pct";
export type HorizonChartScale = "linear" | "log";
export type HorizonBarSlotState =
  | "ready"
  | "pending"
  | "zero_entries"
  | "no_eligible_assets"
  | "error"
  | "xirr_sub_1y";

export interface ChartGeometryConfig {
  width: number;
  height: number;
  padLeft: number;
  padRight: number;
  padTop: number;
  padBottom: number;
}

export interface ChartTick {
  value: number;
  y: number;
  label: string;
  isBaseline: boolean;
}

export interface ChartBarModel {
  horizon: BuyHoldHorizonResult;
  index: number;
  colX: number;
  colWidth: number;
  cx: number;
  barX: number;
  barWidth: number;
  slotState: HorizonBarSlotState;
  slotLabel: string | null;
  value: number | null;
  isPositive: boolean;
  isPartialYtd: boolean;
  isMatched: boolean;
  yTop: number;
  barHeight: number;
  costBasisY: number | null;
  valueLabel: string | null;
  valueLabelY: number | null;
}

export interface HorizonChartModel {
  geometry: ChartGeometryConfig;
  plotTop: number;
  plotBottom: number;
  plotWidth: number;
  plotHeight: number;
  metric: HorizonChartMetric;
  requestedScale: HorizonChartScale;
  effectiveScale: HorizonChartScale;
  logDisabled: boolean;
  logDisabledReason: string | null;
  logFallbackToLinear: boolean;
  fallbackNotice: string | null;
  baselineY: number;
  ticks: ChartTick[];
  bars: ChartBarModel[];
  readyCount: number;
  isAllEmpty: boolean;
  hasMixedEligibility: boolean;
}

const REVERSE_HORIZON_PRIORITY: readonly HorizonId[] = [
  "y20",
  "y10",
  "y5",
  "y3",
  "y2",
  "y1",
  "ytd",
];

const GROWTH_MULTIPLE_PCT_CANDIDATES: readonly number[] = [
  -90, -75, -50, -25, 0, 50, 100, 200, 400, 1000, 2000, 5000, 10000, 25000,
  50000, 100000, 500000,
];

export function getChartGeometry(isMobile: boolean): ChartGeometryConfig {
  if (isMobile) {
    return {
      width: 390,
      height: 244,
      padLeft: 56,
      padRight: 12,
      padTop: 22,
      padBottom: 50,
    };
  }
  return {
    width: 700,
    height: 272,
    padLeft: 68,
    padRight: 16,
    padTop: 26,
    padBottom: 56,
  };
}

export function resolveDefaultSelectedHorizonId(
  horizons: readonly BuyHoldHorizonResult[],
  activeStartDate: string | null
): HorizonId {
  if (horizons.length === 0) return "ytd";
  if (activeStartDate) {
    const matched = horizons.find((h) => h.requested_start_date === activeStartDate);
    if (matched) return matched.horizon_id;
  }
  for (const id of REVERSE_HORIZON_PRIORITY) {
    const found = horizons.find((h) => h.horizon_id === id && h.status === "ready");
    if (found) return found.horizon_id;
  }
  return horizons[horizons.length - 1].horizon_id;
}

function niceStep(rawStep: number): number {
  if (!Number.isFinite(rawStep) || rawStep <= 0) return 1;
  const exp = Math.floor(Math.log10(rawStep));
  const base = Math.pow(10, exp);
  const frac = rawStep / base;
  if (frac <= 1) return 1 * base;
  if (frac <= 2) return 2 * base;
  if (frac <= 2.5) return 2.5 * base;
  if (frac <= 5) return 5 * base;
  return 10 * base;
}

function buildLinearTicks(
  minVal: number,
  maxVal: number,
  yToPx: (v: number) => number,
  formatTick: (v: number) => string
): ChartTick[] {
  const span = maxVal - minVal || 1;
  const step = niceStep(span / 4);
  const start = Math.ceil(minVal / step) * step;
  const ticks: ChartTick[] = [];
  for (let v = start; v <= maxVal + step * 1e-6; v += step) {
    const clean = Math.abs(v) < step * 1e-6 ? 0 : Number(v.toPrecision(10));
    ticks.push({
      value: clean,
      y: yToPx(clean),
      label: formatTick(clean),
      isBaseline: clean === 0,
    });
  }
  if (!ticks.some((t) => t.isBaseline) && minVal <= 0 && maxVal >= 0) {
    ticks.push({
      value: 0,
      y: yToPx(0),
      label: formatTick(0),
      isBaseline: true,
    });
  }
  return ticks.sort((a, b) => a.value - b.value);
}

function isHorizonXirrUnavailable(h: BuyHoldHorizonResult): boolean {
  return (
    isXirrSubYear(h) ||
    h.xirr_pct === null ||
    !Number.isFinite(h.xirr_pct)
  );
}

function formatCompactBarValue(
  metric: HorizonChartMetric,
  effectiveScale: HorizonChartScale,
  h: BuyHoldHorizonResult,
  currencyCode: string,
  isMultiCurrency: boolean
): string {
  if (metric === "profit") {
    if (effectiveScale === "log") {
      return formatCompactAxisMoney(h.current_value, currencyCode, isMultiCurrency, {
        signed: false,
      });
    }
    return formatCompactAxisMoney(h.bh_profit, currencyCode, isMultiCurrency, {
      signed: true,
    });
  }
  if (metric === "return_pct") {
    if (h.total_return_pct === null || !Number.isFinite(h.total_return_pct)) {
      return "—";
    }
    return formatCompactAxisPercent(h.total_return_pct, {
      signed: true,
      suffix: "%",
    });
  }
  if (h.xirr_pct === null || !Number.isFinite(h.xirr_pct)) return "—";
  return formatCompactAxisPercent(h.xirr_pct, {
    signed: true,
    suffix: "%",
  });
}

export function evaluateChartModel(params: {
  horizons: readonly BuyHoldHorizonResult[];
  metric: HorizonChartMetric;
  requestedScale: HorizonChartScale;
  currencyCode: string;
  isMultiCurrency: boolean;
  activeStartDate: string | null;
  loading: boolean;
  isMobile: boolean;
}): HorizonChartModel {
  const {
    horizons,
    metric,
    requestedScale,
    currencyCode,
    isMultiCurrency,
    activeStartDate,
    loading,
    isMobile,
  } = params;

  const geometry = getChartGeometry(isMobile);
  const plotTop = geometry.padTop;
  const plotBottom = geometry.height - geometry.padBottom;
  const plotWidth = geometry.width - geometry.padLeft - geometry.padRight;
  const plotHeight = plotBottom - plotTop;

  const ready = horizons.filter((h) => h.status === "ready");
  const hasPending = horizons.some((h) => h.status === "pending");
  const hasError = horizons.some((h) => h.status === "error");
  const readyCount = ready.length;
  const isAllEmpty = !loading && readyCount === 0 && !hasPending && !hasError;
  const hasMixedEligibility =
    new Set(ready.map((h) => h.excluded_count)).size > 1;

  // Determine effective scale & Log availability / fallback notice
  let effectiveScale: HorizonChartScale = requestedScale;
  let logDisabled = false;
  let logDisabledReason: string | null = null;
  let logFallbackToLinear = false;
  let fallbackNotice: string | null = null;

  if (metric === "xirr_pct") {
    effectiveScale = "linear";
    logDisabled = true;
    logDisabledReason = "Log scale is disabled for annualized XIRR %/yr rates.";
  } else if (metric === "profit") {
    const hasInvalidLog = ready.some(
      (h) => !Number.isFinite(h.current_value) || h.current_value <= 0
    );
    if (hasInvalidLog) {
      logDisabled = true;
      logDisabledReason =
        "Log Market Value requires positive Market Value on all ready horizons.";
      if (requestedScale === "log") {
        effectiveScale = "linear";
        logFallbackToLinear = true;
        fallbackNotice =
          "Log Market Value requires positive Market Value on all ready horizons; showing Linear Profit.";
      }
    }
  } else if (metric === "return_pct") {
    const hasInvalidLog = ready.some(
      (h) =>
        h.total_return_pct === null ||
        !Number.isFinite(h.total_return_pct) ||
        1 + h.total_return_pct / 100 <= 0
    );
    if (hasInvalidLog) {
      logDisabled = true;
      logDisabledReason =
        "Log Growth Multiple requires returns above -100% on all ready horizons.";
      if (requestedScale === "log") {
        effectiveScale = "linear";
        logFallbackToLinear = true;
        fallbackNotice =
          "Log Growth Multiple requires returns above -100% on all ready horizons; showing Linear % Return.";
      }
    }
  }

  let yToPx: (v: number) => number;
  let baselineY: number;
  let ticks: ChartTick[] = [];

  if (metric === "profit" && effectiveScale === "log") {
    const positives = ready.flatMap((h) =>
      [h.current_value, h.capital_deployed].filter(
        (v): v is number => Number.isFinite(v) && v > 0
      )
    );
    const minPos = positives.length > 0 ? Math.min(...positives) : 100;
    const maxPos = positives.length > 0 ? Math.max(...positives) : 10_000;

    let minExp = Math.floor(Math.log10(minPos));
    if (Math.log10(minPos) - minExp < 0.22) {
      minExp -= 0.5;
    }
    const maxExp = Math.max(minExp + 1, Math.log10(maxPos) + 0.12);
    const expSpan = maxExp - minExp;

    yToPx = (val: number) => {
      const clamped = Math.max(Math.pow(10, minExp), val);
      const exp = Math.log10(clamped);
      return plotBottom - ((exp - minExp) / expSpan) * plotHeight;
    };
    baselineY = plotBottom;

    const candidates: number[] = [];
    for (let k = Math.floor(minExp); k <= Math.ceil(maxExp); k++) {
      const decade = Math.pow(10, k);
      candidates.push(decade);
      if (expSpan <= 2.5) {
        candidates.push(3 * decade);
      }
    }
    let lastTickY = Infinity;
    for (const v of candidates) {
      const exp = Math.log10(v);
      if (exp >= minExp - 1e-6 && exp <= maxExp + 1e-6) {
        const py = yToPx(v);
        if (Math.abs(lastTickY - py) >= 24) {
          ticks.push({
            value: v,
            y: py,
            label: formatCompactAxisMoney(v, currencyCode, isMultiCurrency, {
              signed: false,
            }),
            isBaseline: Math.abs(exp - minExp) < 1e-6,
          });
          lastTickY = py;
        }
      }
    }
    if (ticks.length === 0) {
      const floorVal = Math.pow(10, minExp);
      ticks.push({
        value: floorVal,
        y: plotBottom,
        label: formatCompactAxisMoney(floorVal, currencyCode, isMultiCurrency, {
          signed: false,
        }),
        isBaseline: true,
      });
    }
  } else if (metric === "return_pct" && effectiveScale === "log") {
    const logMs = ready
      .filter((h) => h.total_return_pct !== null && Number.isFinite(h.total_return_pct))
      .map((h) => Math.log10(1 + (h.total_return_pct as number) / 100));
    const minLog = Math.min(0, ...(logMs.length > 0 ? logMs : [0])) - 0.12;
    const maxLog = Math.max(0.25, ...(logMs.length > 0 ? logMs : [0.5])) + 0.14;
    const logSpan = maxLog - minLog || 1;

    yToPx = (retPct: number) => {
      const multiple = Math.max(0.001, 1 + retPct / 100);
      const l = Math.log10(multiple);
      return plotBottom - ((l - minLog) / logSpan) * plotHeight;
    };
    baselineY = yToPx(0);

    const eligible = GROWTH_MULTIPLE_PCT_CANDIDATES.filter((pct) => {
      const l = Math.log10(1 + pct / 100);
      return l >= minLog - 0.01 && l <= maxLog + 0.01;
    });
    const zeroTick: ChartTick = {
      value: 0,
      y: baselineY,
      label: "0%",
      isBaseline: true,
    };
    const picked: ChartTick[] = [zeroTick];
    const minGap = 24;
    // Pick outward from 0% so 0% is always retained and nearby labels never overlap
    const above = eligible.filter((p) => p > 0);
    let prevAboveY = baselineY;
    for (const pct of above) {
      const py = yToPx(pct);
      if (prevAboveY - py >= minGap) {
        picked.push({
          value: pct,
          y: py,
          label: formatCompactAxisPercent(pct, { signed: true, suffix: "%" }),
          isBaseline: false,
        });
        prevAboveY = py;
      }
    }
    const below = eligible.filter((p) => p < 0).reverse();
    let prevBelowY = baselineY;
    for (const pct of below) {
      const py = yToPx(pct);
      if (py - prevBelowY >= minGap) {
        picked.push({
          value: pct,
          y: py,
          label: formatCompactAxisPercent(pct, { signed: true, suffix: "%" }),
          isBaseline: false,
        });
        prevBelowY = py;
      }
    }
    ticks = picked.sort((a, b) => a.value - b.value);
  } else {
    const vals: number[] = [];
    for (const h of ready) {
      if (metric === "profit") {
        if (Number.isFinite(h.bh_profit)) vals.push(h.bh_profit);
      } else if (metric === "return_pct") {
        if (h.total_return_pct !== null && Number.isFinite(h.total_return_pct)) {
          vals.push(h.total_return_pct);
        }
      } else if (!isHorizonXirrUnavailable(h)) {
        vals.push(h.xirr_pct as number);
      }
    }
    let minVal = Math.min(0, ...(vals.length > 0 ? vals : [0]));
    let maxVal = Math.max(0, ...(vals.length > 0 ? vals : [0]));
    if (minVal === 0 && maxVal === 0) {
      maxVal = metric === "profit" ? 100 : 10;
    } else {
      const rawSpan = maxVal - minVal || 1;
      if (minVal < 0) minVal -= rawSpan * 0.14;
      if (maxVal > 0) maxVal += rawSpan * 0.14;
    }
    const span = maxVal - minVal || 1;
    yToPx = (val: number) => plotBottom - ((val - minVal) / span) * plotHeight;
    baselineY = yToPx(0);

    ticks = buildLinearTicks(minVal, maxVal, yToPx, (v) => {
      if (metric === "profit") {
        return formatCompactAxisMoney(v, currencyCode, isMultiCurrency, {
          signed: v !== 0,
        });
      }
      if (metric === "return_pct") {
        return formatCompactAxisPercent(v, { signed: true, suffix: "%" });
      }
      return formatCompactAxisPercent(v, { signed: true, suffix: "%/yr" });
    });
  }

  const colCount = Math.max(1, horizons.length);
  const colWidth = plotWidth / colCount;
  const barWidth = Math.min(isMobile ? 30 : 48, colWidth * 0.56);

  const bars: ChartBarModel[] = horizons.map((h, index) => {
    const colX = geometry.padLeft + colWidth * index;
    const cx = colX + colWidth / 2;
    const barX = cx - barWidth / 2;
    const isMatched = activeStartDate !== null && activeStartDate === h.requested_start_date;
    const isPartialYtd = h.horizon_id === "ytd";

    if (h.status === "pending") {
      const sh = 50 + (index % 3) * 24;
      return {
        horizon: h,
        index,
        colX,
        colWidth,
        cx,
        barX,
        barWidth,
        slotState: "pending",
        slotLabel: null,
        value: null,
        isPositive: true,
        isPartialYtd,
        isMatched,
        yTop: plotBottom - sh,
        barHeight: sh,
        costBasisY: null,
        valueLabel: null,
        valueLabelY: null,
      };
    }

    if (h.status === "no_eligible_assets") {
      return {
        horizon: h,
        index,
        colX,
        colWidth,
        cx,
        barX,
        barWidth,
        slotState: "no_eligible_assets",
        slotLabel: "No hist.",
        value: null,
        isPositive: true,
        isPartialYtd,
        isMatched,
        yTop: baselineY - 22,
        barHeight: 22,
        costBasisY: null,
        valueLabel: null,
        valueLabelY: null,
      };
    }

    if (h.status === "zero_entries") {
      return {
        horizon: h,
        index,
        colX,
        colWidth,
        cx,
        barX,
        barWidth,
        slotState: "zero_entries",
        slotLabel: "0 ent.",
        value: null,
        isPositive: true,
        isPartialYtd,
        isMatched,
        yTop: baselineY - 22,
        barHeight: 22,
        costBasisY: null,
        valueLabel: null,
        valueLabelY: null,
      };
    }

    if (h.status === "error") {
      return {
        horizon: h,
        index,
        colX,
        colWidth,
        cx,
        barX,
        barWidth,
        slotState: "error",
        slotLabel: "Err",
        value: null,
        isPositive: false,
        isPartialYtd,
        isMatched,
        yTop: baselineY - 22,
        barHeight: 22,
        costBasisY: null,
        valueLabel: null,
        valueLabelY: null,
      };
    }

    if (metric === "xirr_pct" && isHorizonXirrUnavailable(h)) {
      return {
        horizon: h,
        index,
        colX,
        colWidth,
        cx,
        barX,
        barWidth,
        slotState: "xirr_sub_1y",
        slotLabel: isXirrSubYear(h) ? "<1y" : "—",
        value: null,
        isPositive: true,
        isPartialYtd,
        isMatched,
        yTop: baselineY - 22,
        barHeight: 22,
        costBasisY: null,
        valueLabel: null,
        valueLabelY: null,
      };
    }

    if (metric === "profit" && effectiveScale === "log") {
      const topYRaw = yToPx(h.current_value);
      const barHeight = Math.max(4, plotBottom - topYRaw);
      const yTop = Math.min(topYRaw, plotBottom - barHeight);
      const hasBasis = Number.isFinite(h.capital_deployed) && h.capital_deployed > 0;
      const costBasisY = hasBasis
        ? Math.max(plotTop, Math.min(plotBottom - 2, yToPx(h.capital_deployed)))
        : null;
      const isPositive = h.bh_profit >= 0;
      const valueLabel = formatCompactBarValue(
        metric,
        effectiveScale,
        h,
        currencyCode,
        isMultiCurrency
      );
      return {
        horizon: h,
        index,
        colX,
        colWidth,
        cx,
        barX,
        barWidth,
        slotState: "ready",
        slotLabel: null,
        value: h.current_value,
        isPositive,
        isPartialYtd,
        isMatched,
        yTop,
        barHeight,
        costBasisY,
        valueLabel,
        valueLabelY: Math.max(13, yTop - 6),
      };
    }

    const numericVal =
      metric === "profit"
        ? h.bh_profit
        : metric === "return_pct"
          ? h.total_return_pct
          : h.xirr_pct;

    if (numericVal === null || !Number.isFinite(numericVal)) {
      return {
        horizon: h,
        index,
        colX,
        colWidth,
        cx,
        barX,
        barWidth,
        slotState: "xirr_sub_1y",
        slotLabel: "—",
        value: null,
        isPositive: true,
        isPartialYtd,
        isMatched,
        yTop: baselineY - 22,
        barHeight: 22,
        costBasisY: null,
        valueLabel: null,
        valueLabelY: null,
      };
    }

    const yVal = yToPx(numericVal);
    const isPositive = numericVal >= 0;
    const rawHeight = Math.abs(yVal - baselineY);
    const barHeight = Math.max(3, rawHeight);
    const yTop = isPositive ? Math.min(yVal, baselineY - barHeight) : baselineY;
    const clampedTop = Math.max(plotTop, Math.min(plotBottom - barHeight, yTop));
    const valueLabel = formatCompactBarValue(
      metric,
      effectiveScale,
      h,
      currencyCode,
      isMultiCurrency
    );
    const valueLabelY = isPositive
      ? Math.max(13, clampedTop - 6)
      : Math.min(plotBottom - 3, clampedTop + barHeight + 12);

    return {
      horizon: h,
      index,
      colX,
      colWidth,
      cx,
      barX,
      barWidth,
      slotState: "ready",
      slotLabel: null,
      value: numericVal,
      isPositive,
      isPartialYtd,
      isMatched,
      yTop: clampedTop,
      barHeight,
      costBasisY: null,
      valueLabel,
      valueLabelY,
    };
  });

  return {
    geometry,
    plotTop,
    plotBottom,
    plotWidth,
    plotHeight,
    metric,
    requestedScale,
    effectiveScale,
    logDisabled,
    logDisabledReason,
    logFallbackToLinear,
    fallbackNotice,
    baselineY,
    ticks,
    bars,
    readyCount,
    isAllEmpty,
    hasMixedEligibility,
  };
}
