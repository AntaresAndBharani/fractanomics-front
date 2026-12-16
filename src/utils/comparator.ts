import type { Candle, Interval, NormPeriod, ThemeMode } from "../types/market";
import { computeRollingLogStats, type RollingLogStatsSeries } from "./bands";
import {
  epochSecondsToIsoDate,
  formatRatio,
  isoDateToEpochSeconds,
} from "./format";
import { calculateIndexNormalization } from "./indicators";

export const COMPARATOR_PERIODS: readonly NormPeriod[] = [50, 200, 1000];

export const ZOOM_RANGE_PRESETS = ["1Y", "3Y", "5Y", "10Y", "ALL"] as const;
export type ZoomRangePreset = (typeof ZOOM_RANGE_PRESETS)[number];

export interface RelativePoint {
  time: number;
  isoDate: string;
  value: number;
}

export interface SkippedAssetInfo {
  symbol: string;
  bars: number;
}

export interface PeriodComparisonData {
  period: NormPeriod;
  baseBarCount: number;
  baseHasData: boolean;
  seriesBySymbol: Record<string, RelativePoint[]>;
  lookupBySymbol: Record<string, Map<string, number>>;
  bandStatsBySymbol: Record<string, RollingLogStatsSeries>;
  skippedInsufficient: SkippedAssetInfo[];
  unionIsoDates: string[];
  minIsoDate: string | null;
  maxIsoDate: string | null;
}

export interface ComparatorDataset {
  byPeriod: Record<NormPeriod, PeriodComparisonData>;
  sharedUnionIsoDates: string[];
}

export interface RatioDeltaReadout {
  ratioText: string;
  deltaText: string | null;
  tone: "positive" | "negative" | "neutral";
}

export interface ChartSyncHandle {
  setVisibleTimeRange: (range: { from: string; to: string }) => void;
  getVisibleTimeRange: () => { from: string; to: string } | null;
  applyPreset: (preset: ZoomRangePreset) => void;
  syncCrosshair: (isoDate: string | null) => void;
}

export interface ComparatorSyncBus {
  register: (period: NormPeriod, handle: ChartSyncHandle | null) => void;
  onVisibleTimeRangeChange: (
    sourcePeriod: NormPeriod,
    range: { from: string; to: string }
  ) => void;
  onCrosshairIsoChange: (sourcePeriod: NormPeriod, isoDate: string | null) => void;
}

export interface ComparatorPreset {
  id: string;
  label: string;
  base: string;
  assets: readonly string[];
}

export const COMPARATOR_PRESETS: readonly ComparatorPreset[] = [
  {
    id: "core5",
    label: "Core 5",
    base: "US500",
    assets: ["US100", "XAUUSD", "XAGUSD", "BTCUSD"],
  },
  {
    id: "global-indices",
    label: "Global Indices",
    base: "US500",
    assets: ["IBEX35", "DAX40", "FTSE100", "NIKKEI225", "HSI", "SSEC"],
  },
  {
    id: "commodities",
    label: "Commodities",
    base: "XAUUSD",
    assets: ["XAGUSD", "WTI", "NATGAS", "COPPER", "WHEAT"],
  },
  {
    id: "crypto-etfs",
    label: "Crypto & ETFs",
    base: "BTCUSD",
    assets: ["ETHUSD", "SOLUSD", "IBIT", "ETHA", "BSOL"],
  },
];

const KNOWN_ASSET_COLORS: Readonly<Record<string, { dark: string; light: string }>> = {
  US500: { dark: "#60a5fa", light: "#2563eb" },
  US100: { dark: "#a855f7", light: "#7c3aed" },
  XAUUSD: { dark: "#f59e0b", light: "#d97706" },
  XAGUSD: { dark: "#2dd4bf", light: "#0d9488" },
  BTCUSD: { dark: "#fb923c", light: "#ea580c" },
  IBEX35: { dark: "#f43f5e", light: "#e11d48" },
  DAX40: { dark: "#ec4899", light: "#db2777" },
  NATGAS: { dark: "#38bdf8", light: "#0284c7" },
  ETHUSD: { dark: "#818cf8", light: "#4f46e5" },
  IBIT: { dark: "#34d399", light: "#059669" },
};

const FALLBACK_ASSET_COLORS: ReadonlyArray<{ dark: string; light: string }> = [
  { dark: "#f472b6", light: "#db2777" },
  { dark: "#38bdf8", light: "#0284c7" },
  { dark: "#a3e635", light: "#65a30d" },
  { dark: "#818cf8", light: "#4f46e5" },
  { dark: "#34d399", light: "#059669" },
  { dark: "#fb7185", light: "#e11d48" },
  { dark: "#c084fc", light: "#9333ea" },
  { dark: "#facc15", light: "#ca8a04" },
  { dark: "#22d3ee", light: "#0891b2" },
  { dark: "#fbbf24", light: "#b45309" },
  { dark: "#4ade80", light: "#16a34a" },
  { dark: "#e879f9", light: "#c026d3" },
];

const DENSE_COMPARATOR_INTERVALS = new Set<Interval>(["1D", "1W", "2W"]);

const PRESET_YEARS: Readonly<Record<Exclude<ZoomRangePreset, "ALL">, number>> = {
  "1Y": 1,
  "3Y": 3,
  "5Y": 5,
  "10Y": 10,
};

function compareIsoDatesAsc(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function hashSymbol(symbol: string): number {
  let hash = 0;
  for (let i = 0; i < symbol.length; i++) {
    hash = (hash * 31 + symbol.charCodeAt(i)) >>> 0;
  }
  return hash;
}

export function getAssetColor(symbol: string, theme: ThemeMode): string {
  const known = KNOWN_ASSET_COLORS[symbol.toUpperCase()];
  if (known) {
    return theme === "dark" ? known.dark : known.light;
  }
  const entry =
    FALLBACK_ASSET_COLORS[hashSymbol(symbol.toUpperCase()) % FALLBACK_ASSET_COLORS.length];
  return theme === "dark" ? entry.dark : entry.light;
}

export function formatRatioWithDelta(
  value: number | null | undefined
): RatioDeltaReadout {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return { ratioText: "—", deltaText: null, tone: "neutral" };
  }
  const ratioText = formatRatio(value, 3);
  const pct = (value - 1) * 100;
  const rounded = Number(pct.toFixed(1));
  const tone: RatioDeltaReadout["tone"] =
    rounded > 0 ? "positive" : rounded < 0 ? "negative" : "neutral";
  const sign = rounded > 0 ? "+" : "";
  const formattedPct = Object.is(rounded, -0) ? "0.0" : rounded.toFixed(1);
  return {
    ratioText,
    deltaText: `${sign}${formattedPct}%`,
    tone,
  };
}

export function getDefaultZoomPreset(interval: Interval): ZoomRangePreset {
  return DENSE_COMPARATOR_INTERVALS.has(interval) ? "5Y" : "ALL";
}

export function resolvePresetIsoRange(
  isoDates: readonly string[],
  preset: ZoomRangePreset
): { from: string; to: string } | null {
  if (isoDates.length === 0) {
    return null;
  }
  const to = isoDates[isoDates.length - 1];
  if (preset === "ALL") {
    return { from: isoDates[0], to };
  }

  const years = PRESET_YEARS[preset];
  const [yStr, mStr, dStr] = to.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  const targetEpoch = Math.floor(Date.UTC(y - years, m - 1, d) / 1000);
  const targetIso = epochSecondsToIsoDate(targetEpoch);

  let lo = 0;
  let hi = isoDates.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (isoDates[mid] >= targetIso) {
      hi = mid;
    } else {
      lo = mid + 1;
    }
  }

  // Ensure non-zero width when at least 2 points exist
  if (lo >= isoDates.length - 1 && isoDates.length >= 2) {
    lo = isoDates.length - 2;
  }

  const from = isoDates[lo];
  if (isoDateToEpochSeconds(from) > isoDateToEpochSeconds(to)) {
    return { from: isoDates[0], to };
  }
  return { from, to };
}

export function computeComparatorData(params: {
  baseSymbol: string;
  comparedSymbols: readonly string[];
  candlesBySymbol: Readonly<Record<string, readonly Candle[] | undefined>>;
}): ComparatorDataset {
  const { baseSymbol, comparedSymbols, candlesBySymbol } = params;
  const baseCandles = candlesBySymbol[baseSymbol];
  const baseBarCount = baseCandles ? baseCandles.length : 0;

  // Precompute Norm_N once per loaded symbol and period
  const baseNormMaps = new Map<NormPeriod, Map<number, number>>();
  for (const period of COMPARATOR_PERIODS) {
    const basePoints = baseCandles ? calculateIndexNormalization(baseCandles, period) : [];
    const map = new Map<number, number>();
    for (const pt of basePoints) {
      map.set(pt.time, pt.value);
    }
    baseNormMaps.set(period, map);
  }

  const sharedIsoSet = new Set<string>();
  const byPeriod = {} as Record<NormPeriod, PeriodComparisonData>;

  for (const period of COMPARATOR_PERIODS) {
    const baseMap = baseNormMaps.get(period)!;
    const baseHasData = baseMap.size > 0;
    const seriesBySymbol: Record<string, RelativePoint[]> = {};
    const lookupBySymbol: Record<string, Map<string, number>> = {};
    const bandStatsBySymbol: Record<string, RollingLogStatsSeries> = {};
    const skippedInsufficient: SkippedAssetInfo[] = [];
    const periodIsoSet = new Set<string>();

    for (const symbol of comparedSymbols) {
      if (symbol === baseSymbol) continue;
      const assetCandles = candlesBySymbol[symbol];
      if (!assetCandles) {
        // Not loaded yet or errored (handled via loading / partial-error state)
        continue;
      }
      if (assetCandles.length < period) {
        skippedInsufficient.push({ symbol, bars: assetCandles.length });
        continue;
      }

      const assetNorm = calculateIndexNormalization(assetCandles, period);
      const aligned: RelativePoint[] = [];
      const isoLookup = new Map<string, number>();

      for (const pt of assetNorm) {
        const baseVal = baseMap.get(pt.time);
        if (baseVal === undefined || baseVal <= 0 || !Number.isFinite(baseVal)) {
          continue;
        }
        const ratio = pt.value / baseVal;
        if (!Number.isFinite(ratio) || ratio <= 0) {
          continue;
        }
        const isoDate = epochSecondsToIsoDate(pt.time);
        aligned.push({ time: pt.time, isoDate, value: ratio });
        isoLookup.set(isoDate, ratio);
        periodIsoSet.add(isoDate);
        sharedIsoSet.add(isoDate);
      }

      if (aligned.length > 0) {
        seriesBySymbol[symbol] = aligned;
        lookupBySymbol[symbol] = isoLookup;
        bandStatsBySymbol[symbol] = computeRollingLogStats(aligned, period);
      }
    }

    const unionIsoDates = Array.from(periodIsoSet).sort(compareIsoDatesAsc);
    byPeriod[period] = {
      period,
      baseBarCount,
      baseHasData,
      seriesBySymbol,
      lookupBySymbol,
      bandStatsBySymbol,
      skippedInsufficient,
      unionIsoDates,
      minIsoDate: unionIsoDates.length > 0 ? unionIsoDates[0] : null,
      maxIsoDate:
        unionIsoDates.length > 0 ? unionIsoDates[unionIsoDates.length - 1] : null,
    };
  }

  const sharedUnionIsoDates = Array.from(sharedIsoSet).sort(compareIsoDatesAsc);

  return {
    byPeriod,
    sharedUnionIsoDates,
  };
}
