import {
  MIN_STD_DEV_WARMUP,
  type NormPeriod,
  type StdDevOption,
} from "../types/market";
import { epochSecondsToIsoDate } from "./format";

export interface RatioInputPoint {
  time: number;
  isoDate?: string;
  value: number;
}

export interface RollingLogStatPoint {
  time: number;
  isoDate: string;
  value: number;
  meanLn: number;
  stdLn: number;
  mean: number;
  zScore: number;
  windowSize: number;
}

export interface RollingLogStatsSeries {
  period: NormPeriod;
  points: RollingLogStatPoint[];
  byTime: Map<number, RollingLogStatPoint>;
  byIsoDate: Map<string, RollingLogStatPoint>;
}

export interface RollingLogBandPoint {
  time: number;
  isoDate: string;
  value: number;
  mean: number;
  upper: number;
  lower: number;
  zScore: number;
  windowSize: number;
}

const ZERO_STD_EPSILON = 1e-7;

export function computeRollingLogStats(
  input: readonly RatioInputPoint[],
  period: NormPeriod,
  minWarmup = MIN_STD_DEV_WARMUP
): RollingLogStatsSeries {
  const byTime = new Map<number, RollingLogStatPoint>();
  const byIsoDate = new Map<string, RollingLogStatPoint>();

  if (period <= 0 || minWarmup <= 0 || input.length === 0) {
    return { period, points: [], byTime, byIsoDate };
  }

  const validPoints: Array<{ time: number; isoDate: string; value: number }> = [];
  for (const pt of input) {
    if (pt.value > 0 && Number.isFinite(pt.value) && Number.isFinite(pt.time)) {
      validPoints.push({
        time: pt.time,
        isoDate: pt.isoDate ?? epochSecondsToIsoDate(pt.time),
        value: pt.value,
      });
    }
  }

  const n = validPoints.length;
  if (n < minWarmup) {
    return { period, points: [], byTime, byIsoDate };
  }

  const logs = new Float64Array(n);
  const prefixX = new Float64Array(n + 1);
  const prefixX2 = new Float64Array(n + 1);

  for (let i = 0; i < n; i++) {
    const x = Math.log(validPoints[i].value);
    logs[i] = x;
    prefixX[i + 1] = prefixX[i] + x;
    prefixX2[i + 1] = prefixX2[i] + x * x;
  }

  const points: RollingLogStatPoint[] = [];
  for (let i = 0; i < n; i++) {
    const windowStart = Math.max(0, i + 1 - period);
    const windowSize = i + 1 - windowStart;
    if (windowSize < minWarmup) {
      continue;
    }

    const meanLn = (prefixX[i + 1] - prefixX[windowStart]) / windowSize;
    const meanSq = (prefixX2[i + 1] - prefixX2[windowStart]) / windowSize;
    const variance = Math.max(0, meanSq - meanLn * meanLn);
    const rawStdLn = Math.sqrt(variance);
    const stdLn = rawStdLn <= ZERO_STD_EPSILON ? 0 : rawStdLn;
    const zScore = stdLn > 0 ? (logs[i] - meanLn) / stdLn : 0;

    const pt = validPoints[i];
    const stat: RollingLogStatPoint = {
      time: pt.time,
      isoDate: pt.isoDate,
      value: pt.value,
      meanLn,
      stdLn,
      mean: Math.exp(meanLn),
      zScore,
      windowSize,
    };

    points.push(stat);
    byTime.set(pt.time, stat);
    byIsoDate.set(pt.isoDate, stat);
  }

  return { period, points, byTime, byIsoDate };
}

export function materializeBandPoints(
  stats: RollingLogStatsSeries | undefined,
  sigma: StdDevOption
): RollingLogBandPoint[] {
  if (!stats || sigma === "off" || stats.points.length === 0) {
    return [];
  }

  return stats.points.map((pt) => ({
    time: pt.time,
    isoDate: pt.isoDate,
    value: pt.value,
    mean: pt.mean,
    upper: Math.exp(pt.meanLn + sigma * pt.stdLn),
    lower: Math.exp(pt.meanLn - sigma * pt.stdLn),
    zScore: pt.zScore,
    windowSize: pt.windowSize,
  }));
}

export function hexToRgba(hex: string, alpha: number): string {
  const cleaned = hex.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    const r = Number.parseInt(cleaned[0] + cleaned[0], 16);
    const g = Number.parseInt(cleaned[1] + cleaned[1], 16);
    const b = Number.parseInt(cleaned[2] + cleaned[2], 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    const r = Number.parseInt(cleaned.slice(0, 2), 16);
    const g = Number.parseInt(cleaned.slice(2, 4), 16);
    const b = Number.parseInt(cleaned.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return `rgba(148, 163, 184, ${alpha})`;
}
