import {
  DEFAULT_STD_DEV_OPTION,
  STD_DEV_MULTIPLIERS,
  SUPPORTED_INTERVALS,
  type Interval,
  type PriceScaleModeOption,
  type StdDevOption,
} from "../types/market";

export type AppView = "terminal" | "comparator";

export interface ComparatorUrlState {
  base: string;
  assets: string[] | null;
  interval: Interval;
  scale: PriceScaleModeOption;
  sync: boolean;
  sd: StdDevOption;
}

export interface ParsedLocationState {
  view: AppView;
  comparator: ComparatorUrlState;
}

export const DEFAULT_COMPARATOR_URL_STATE: ComparatorUrlState = {
  base: "US500",
  assets: null,
  interval: "1D",
  scale: "linear",
  sync: true,
  sd: DEFAULT_STD_DEV_OPTION,
};

const SYMBOL_RE = /^[A-Z0-9._-]+$/;

function normalizeSymbol(raw: string | null): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().toUpperCase();
  if (!cleaned || !SYMBOL_RE.test(cleaned)) {
    return null;
  }
  return cleaned;
}

function parseIntervalParam(raw: string | null): Interval {
  if (!raw) return DEFAULT_COMPARATOR_URL_STATE.interval;
  const upper = raw.trim().toUpperCase() as Interval;
  return SUPPORTED_INTERVALS.includes(upper)
    ? upper
    : DEFAULT_COMPARATOR_URL_STATE.interval;
}

export function parseStdDevParam(raw: string | null): StdDevOption {
  if (!raw) return DEFAULT_COMPARATOR_URL_STATE.sd;
  const cleaned = raw.trim().toLowerCase();
  if (cleaned === "off" || cleaned === "0" || cleaned === "none") {
    return "off";
  }
  const parsed = Number(cleaned);
  if (Number.isFinite(parsed)) {
    for (const allowed of STD_DEV_MULTIPLIERS) {
      if (parsed === allowed) {
        return allowed;
      }
    }
  }
  return DEFAULT_COMPARATOR_URL_STATE.sd;
}

function parseAssetsParam(raw: string | null, base: string): string[] | null {
  if (raw === null) {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  if (trimmed.toLowerCase() === "none") {
    return [];
  }

  const seen = new Set<string>();
  const parsed: string[] = [];
  for (const part of trimmed.split(",")) {
    const sym = normalizeSymbol(part);
    if (sym && sym !== base && !seen.has(sym)) {
      seen.add(sym);
      parsed.push(sym);
    }
  }
  return parsed.length > 0 ? parsed : null;
}

export function parseLocationState(
  pathname: string,
  search: string
): ParsedLocationState {
  const view: AppView = /^\/comparator\/?$/i.test(pathname)
    ? "comparator"
    : "terminal";

  const params = new URLSearchParams(search);
  const base = normalizeSymbol(params.get("base")) ?? DEFAULT_COMPARATOR_URL_STATE.base;
  const assets = parseAssetsParam(params.get("assets"), base);
  const interval = parseIntervalParam(params.get("interval"));
  const scaleRaw = params.get("scale")?.trim().toLowerCase();
  const scale: PriceScaleModeOption = scaleRaw === "log" ? "log" : "linear";
  const syncRaw = params.get("sync")?.trim().toLowerCase();
  const sync = syncRaw === "0" || syncRaw === "false" ? false : true;
  const sd = parseStdDevParam(params.get("sd"));

  return {
    view,
    comparator: {
      base,
      assets,
      interval,
      scale,
      sync,
      sd,
    },
  };
}

export function resolveSelectedAssets(
  assetsParam: string[] | null,
  base: string,
  catalogSymbols: readonly string[]
): string[] {
  if (assetsParam === null) {
    return catalogSymbols.filter((sym) => sym !== base);
  }
  const seen = new Set<string>();
  const catalogSet = catalogSymbols.length > 0 ? new Set(catalogSymbols) : null;
  const resolved: string[] = [];
  for (const raw of assetsParam) {
    const sym = normalizeSymbol(raw);
    if (!sym || sym === base || seen.has(sym)) {
      continue;
    }
    if (catalogSet && !catalogSet.has(sym)) {
      continue;
    }
    seen.add(sym);
    resolved.push(sym);
  }
  return resolved;
}

export function buildLocationHref(
  view: AppView,
  comparator: ComparatorUrlState,
  catalogSymbols?: readonly string[]
): string {
  if (view === "terminal") {
    return "/";
  }

  const base = normalizeSymbol(comparator.base) ?? DEFAULT_COMPARATOR_URL_STATE.base;
  const params = new URLSearchParams();
  params.set("base", base);

  if (comparator.assets !== null) {
    const filtered: string[] = [];
    const seen = new Set<string>();
    for (const raw of comparator.assets) {
      const sym = normalizeSymbol(raw);
      if (sym && sym !== base && !seen.has(sym)) {
        seen.add(sym);
        filtered.push(sym);
      }
    }

    if (filtered.length === 0) {
      params.set("assets", "none");
    } else if (catalogSymbols && catalogSymbols.length > 0) {
      const allNonBase = catalogSymbols.filter((s) => s !== base);
      const selectedSet = new Set(filtered);
      const coversAll =
        allNonBase.length > 0 && allNonBase.every((sym) => selectedSet.has(sym));
      if (!coversAll) {
        params.set("assets", filtered.join(","));
      }
    } else {
      params.set("assets", filtered.join(","));
    }
  }

  params.set("interval", comparator.interval);
  params.set("scale", comparator.scale);
  params.set("sync", comparator.sync ? "1" : "0");
  params.set("sd", comparator.sd === "off" ? "off" : String(comparator.sd));

  return `/comparator?${params.toString()}`;
}
