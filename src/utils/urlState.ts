import {
  CORE_5_SYMBOLS,
  DEFAULT_STD_DEV_OPTION,
  STD_DEV_MULTIPLIERS,
  SUPPORTED_INTERVALS,
  type Interval,
  type PriceScaleModeOption,
  type StdDevOption,
} from "../types/market";
import { sanitizeNorm200Params } from "../strategies/norm200MeanReversion";
import { getStrategyById } from "../strategies/registry";
import {
  DEFAULT_NORM200_PARAMS,
  type Norm200StrategyParams,
  type StrategyId,
} from "../strategies/types";

export const MAX_COMPARATOR_ASSETS = 8;

export type AppView = "terminal" | "entries" | "comparator" | "ibkr";
export type AuthRoute = "login";
export type TerminalPaneMode = "chart" | "portfolio" | "watchlist-stats";

export interface ComparatorUrlState {
  base: string;
  assets: string[] | null;
  interval: Interval;
  scale: PriceScaleModeOption;
  sync: boolean;
  sd: StdDevOption;
}

export interface TerminalStrategyUrlState {
  strategyId: StrategyId | null;
  alloc: number;
  fee: number;
  sl: number;
  tstop: number;
  rearm: number;
  start: string | null;
  ledger: boolean;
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

export const DEFAULT_TERMINAL_STRATEGY_STATE: TerminalStrategyUrlState = {
  strategyId: null,
  alloc: DEFAULT_NORM200_PARAMS.allocation,
  fee: DEFAULT_NORM200_PARAMS.feePct,
  sl: DEFAULT_NORM200_PARAMS.slPct,
  tstop: DEFAULT_NORM200_PARAMS.timeStopBars,
  rearm: DEFAULT_NORM200_PARAMS.reArmDepth,
  start: DEFAULT_NORM200_PARAMS.startDate,
  ledger: false,
};

const SYMBOL_RE = /^[A-Z0-9._^=-]{1,24}$/;

export function normalizeComparatorSymbol(raw: string | null): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().toUpperCase();
  if (!cleaned || cleaned.includes("..") || !SYMBOL_RE.test(cleaned)) {
    return null;
  }
  return cleaned;
}

function normalizeSymbol(raw: string | null): string | null {
  return normalizeComparatorSymbol(raw);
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
      if (parsed.length >= MAX_COMPARATOR_ASSETS) {
        break;
      }
    }
  }
  return parsed.length > 0 ? parsed : null;
}

function parseOptionalFiniteNumber(raw: string | null): number | undefined {
  if (raw === null || raw.trim() === "") return undefined;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function parseTerminalPaneMode(search: string): TerminalPaneMode {
  const params = new URLSearchParams(search);
  const raw = params.get("view")?.trim().toLowerCase();
  if (raw === "portfolio") {
    return "portfolio";
  }
  if (raw === "watchlist-stats") {
    return "watchlist-stats";
  }
  return "chart";
}

const VALID_STATS_MARKET_TABS = new Set([
  "indices",
  "crypto",
  "commodities",
  "etfs",
  "crypto_etfs",
]);
const STATS_SCOPE_INDEX_RE = /^[A-Z0-9._^-]{1,24}$/;

export function sanitizeStatsScope(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed === "__all__") {
    return "__all__";
  }
  const lower = trimmed.toLowerCase();
  if (lower.startsWith("tab:")) {
    const tab = lower.slice(4);
    return VALID_STATS_MARKET_TABS.has(tab) ? `tab:${tab}` : null;
  }
  if (lower.startsWith("index:")) {
    const idx = trimmed.slice(6).trim().toUpperCase();
    if (!idx || idx.includes("..") || !STATS_SCOPE_INDEX_RE.test(idx)) {
      return null;
    }
    return `index:${idx}`;
  }
  return null;
}

export function parseStatsScope(search: string): string | null {
  if (parseTerminalPaneMode(search) !== "watchlist-stats") {
    return null;
  }
  const params = new URLSearchParams(search);
  return sanitizeStatsScope(params.get("scope"));
}

export function extractAndStripPairFromUrl(
  pathname: string,
  search: string,
  hash = ""
): { pairKey: string | null; strippedHref: string | null } {
  const params = new URLSearchParams(search);
  if (!params.has("pair")) {
    return { pairKey: null, strippedHref: null };
  }
  const raw = params.get("pair");
  const pairKey = raw && raw.trim().length > 0 ? raw.trim() : null;
  params.delete("pair");
  const qs = params.toString();
  const basePath = pathname || "/";
  const strippedHref = `${basePath}${qs ? `?${qs}` : ""}${hash}`;
  return { pairKey, strippedHref };
}

export function parseTerminalStrategyParams(
  search: string
): TerminalStrategyUrlState {
  const params = new URLSearchParams(search);
  const strategy = getStrategyById(params.get("strategy"));
  const sanitized = sanitizeNorm200Params({
    allocation: parseOptionalFiniteNumber(params.get("alloc")),
    feePct: parseOptionalFiniteNumber(params.get("fee")),
    slPct: parseOptionalFiniteNumber(params.get("sl")),
    timeStopBars: parseOptionalFiniteNumber(params.get("tstop")),
    reArmDepth: parseOptionalFiniteNumber(params.get("rearm")),
    startDate: params.get("start"),
  });
  const ledgerRaw = params.get("ledger")?.trim().toLowerCase();
  const ledger = ledgerRaw === "1" || ledgerRaw === "true" || ledgerRaw === "open";

  return {
    strategyId: strategy ? strategy.id : null,
    alloc: sanitized.allocation,
    fee: sanitized.feePct,
    sl: sanitized.slPct,
    tstop: sanitized.timeStopBars,
    rearm: sanitized.reArmDepth,
    start: sanitized.startDate,
    ledger,
  };
}

export function terminalUrlStateToParams(
  state: TerminalStrategyUrlState
): Norm200StrategyParams {
  return sanitizeNorm200Params({
    allocation: state.alloc,
    feePct: state.fee,
    slPct: state.sl,
    timeStopBars: state.tstop,
    reArmDepth: state.rearm,
    startDate: state.start,
  });
}

export function buildTerminalHref(
  state: TerminalStrategyUrlState,
  terminalView: TerminalPaneMode = "chart",
  statsScope?: string | null
): string {
  const params = new URLSearchParams();
  if (terminalView === "portfolio" || terminalView === "watchlist-stats") {
    params.set("view", terminalView);
  }
  if (terminalView === "watchlist-stats") {
    const cleanScope = sanitizeStatsScope(statsScope);
    if (cleanScope) {
      params.set("scope", cleanScope);
    }
  }
  if (state.strategyId) {
    const normalized = sanitizeNorm200Params({
      allocation: state.alloc,
      feePct: state.fee,
      slPct: state.sl,
      timeStopBars: state.tstop,
      reArmDepth: state.rearm,
      startDate: state.start,
    });

    params.set("strategy", state.strategyId);
    if (normalized.allocation !== DEFAULT_NORM200_PARAMS.allocation) {
      params.set("alloc", String(normalized.allocation));
    }
    if (normalized.feePct !== DEFAULT_NORM200_PARAMS.feePct) {
      params.set("fee", String(normalized.feePct));
    }
    if (normalized.slPct !== DEFAULT_NORM200_PARAMS.slPct) {
      params.set("sl", String(normalized.slPct));
    }
    if (normalized.timeStopBars !== DEFAULT_NORM200_PARAMS.timeStopBars) {
      params.set("tstop", String(normalized.timeStopBars));
    }
    if (
      state.strategyId !== "ha_ma_1m" &&
      normalized.reArmDepth !== DEFAULT_NORM200_PARAMS.reArmDepth
    ) {
      params.set("rearm", String(normalized.reArmDepth));
    }
    if (normalized.startDate !== null) {
      params.set("start", normalized.startDate);
    }
    if (state.ledger) {
      params.set("ledger", "open");
    }
  }
  const qs = params.toString();
  return qs ? `/?${qs}` : "/";
}

export function parseLocationState(
  pathname: string,
  search: string
): ParsedLocationState {
  const view: AppView = /^\/comparator\/?$/i.test(pathname)
    ? "comparator"
    : /^\/entries\/?$/i.test(pathname)
      ? "entries"
      : /^\/ibkr\/?$/i.test(pathname)
        ? "ibkr"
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
    const coreNonBase = CORE_5_SYMBOLS.filter(
      (sym) =>
        sym !== base &&
        (catalogSymbols.length === 0 || catalogSymbols.includes(sym))
    );
    if (coreNonBase.length > 0) {
      return coreNonBase.slice(0, MAX_COMPARATOR_ASSETS);
    }
    return catalogSymbols
      .filter((sym) => sym !== base)
      .slice(0, MAX_COMPARATOR_ASSETS);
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
    if (resolved.length >= MAX_COMPARATOR_ASSETS) {
      break;
    }
  }
  return resolved;
}

export function buildLocationHref(
  view: AppView,
  comparator: ComparatorUrlState,
  catalogSymbols?: readonly string[],
  terminalStrategy?: TerminalStrategyUrlState,
  terminalView: TerminalPaneMode = "chart",
  statsScope?: string | null
): string {
  if (view === "terminal") {
    return buildTerminalHref(
      terminalStrategy ?? DEFAULT_TERMINAL_STRATEGY_STATE,
      terminalView,
      statsScope
    );
  }

  if (view === "entries") {
    return "/entries";
  }

  if (view === "ibkr") {
    return "/ibkr";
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
        if (filtered.length >= MAX_COMPARATOR_ASSETS) {
          break;
        }
      }
    }

    if (filtered.length === 0) {
      params.set("assets", "none");
    } else if (catalogSymbols && catalogSymbols.length > 0) {
      const coreDefaults = CORE_5_SYMBOLS.filter(
        (s) => s !== base && catalogSymbols.includes(s)
      );
      const defaultNonBase =
        coreDefaults.length > 0
          ? coreDefaults
          : catalogSymbols.filter((s) => s !== base).slice(0, MAX_COMPARATOR_ASSETS);
      const selectedSet = new Set(filtered);
      const coversDefault =
        defaultNonBase.length > 0 &&
        filtered.length === defaultNonBase.length &&
        defaultNonBase.every((sym) => selectedSet.has(sym));
      if (!coversDefault) {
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

export function parseAuthRoute(pathname: string): AuthRoute | null {
  if (/^\/login\/?$/i.test(pathname)) {
    return "login";
  }
  return null;
}

export function sanitizeReturnTo(raw: string | null | undefined): string {
  if (!raw) return "/";
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return "/";
  }
  // The WHATWG URL parser silently strips ASCII tab/newline and trims C0
  // controls/space, so "/\t/evil.example" would normalize to the
  // protocol-relative "//evil.example". Reject any control or whitespace char.
  // eslint-disable-next-line no-control-regex
  if (/[\u0000- \u007f]/.test(trimmed)) {
    return "/";
  }
  // Resolve against a fixed sentinel origin and require the result to stay
  // same-origin, so only a local path/query/hash is ever returned.
  const sentinelOrigin = "https://return-to.invalid";
  let resolved: URL;
  try {
    resolved = new URL(trimmed, sentinelOrigin);
  } catch {
    return "/";
  }
  if (resolved.origin !== sentinelOrigin || resolved.pathname.startsWith("//")) {
    return "/";
  }
  // Never bounce back into an auth screen (including removed legacy reset paths) after login.
  if (
    parseAuthRoute(resolved.pathname) !== null ||
    /^\/(forgot-password|reset-password)\/?$/i.test(resolved.pathname)
  ) {
    return "/";
  }
  return `${resolved.pathname}${resolved.search}${resolved.hash}`;
}

export function buildLoginHref(
  returnTo?: string | null,
  notice?: "expired" | null
): string {
  const params = new URLSearchParams();
  const safe = sanitizeReturnTo(returnTo);
  if (safe !== "/") {
    params.set("returnTo", safe);
  }
  if (notice) {
    params.set("notice", notice);
  }
  const qs = params.toString();
  return qs ? `/login?${qs}` : "/login";
}
