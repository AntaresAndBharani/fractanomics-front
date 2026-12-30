import {
  DEFAULT_NORM200_PARAMS,
  NORM200_PARAM_LIMITS,
  type Norm200StrategyParams,
  type StrategyDailyPoint,
  type StrategySimulationResult,
} from "../strategies/types";
import { getStrategyById } from "../strategies/registry";
import { simulateNorm200MeanReversion } from "../strategies/norm200MeanReversion";
import type { AssetClass, Candle, CatalogGroup } from "../types/market";
import {
  MAX_WATCHLISTS,
  MAX_WATCHLIST_NAME_LENGTH,
  MAX_WATCHLIST_SYMBOLS,
  PORTFOLIO_MAX_INTERVALS,
  PORTFOLIO_SCHEMA_VERSION,
  type CustomPortfolioInstrument,
  type CustomPortfolioInstrumentWire,
  type PortfolioActiveIntervalRow,
  type PortfolioAnalyticsResult,
  type PortfolioChartMarker,
  type PortfolioChartPoint,
  type PortfolioClosedIntervalRow,
  type PortfolioDocument,
  type PortfolioDocumentWire,
  type PortfolioEnvelope,
  type PortfolioEnvelopeResponseWire,
  type PortfolioExecutionLotRow,
  type PortfolioInterval,
  type PortfolioIntervalWire,
  type PortfolioKpis,
  type PortfolioOpenCohort,
  type PortfolioStrategyParams,
  type PortfolioStrategyParamsWire,
  type PortfolioWatchlist,
  type PortfolioWatchlistWire,
  type WatchlistIndexRule,
  type WatchlistIndexRuleWire,
  type WatchlistRuleMode,
} from "../types/portfolio";
import { normalizeWatchlistRules } from "./watchlistRules";
import {
  epochSecondsToIsoDate,
  isoDateToEpochSeconds,
} from "./format";
import { computeIndicators, type ComputedIndicators } from "./indicators";

const DAY_SECONDS = 86_400;
const INTERVAL_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DYNAMIC_SYMBOL_RE = /^[A-Z0-9._^=-]{1,24}$/;
const VALID_CATALOG_GROUPS = new Set<CatalogGroup>([
  "indices",
  "stocks",
  "commodities",
  "etfs",
  "crypto",
  "crypto_etfs",
]);
const VALID_ASSET_CLASSES = new Set<AssetClass>([
  "equity_index",
  "equity",
  "continuous_futures",
  "crypto_spot",
  "etf",
]);

function floorUtcDay(epochSeconds: number): number {
  return Math.floor(epochSeconds / DAY_SECONDS) * DAY_SECONDS;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function clampFinite(value: number, min: number, max: number, decimals: number): number {
  if (!Number.isFinite(value)) return min;
  const bounded = Math.min(max, Math.max(min, value));
  return Number(bounded.toFixed(decimals));
}

export function isValidIsoCalendarDate(raw: unknown): raw is string {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (!ISO_DATE_RE.test(trimmed)) return false;
  const epoch = isoDateToEpochSeconds(trimmed);
  if (!Number.isFinite(epoch)) return false;
  return epochSecondsToIsoDate(epoch) === trimmed;
}

export function addIsoDays(isoDate: string, deltaDays: number): string {
  const epoch = isoDateToEpochSeconds(isoDate);
  if (!Number.isFinite(epoch)) return isoDate;
  return epochSecondsToIsoDate(epoch + deltaDays * DAY_SECONDS);
}

export function getUtcTodayIsoDate(nowEpochSeconds?: number): string {
  const nowSec = nowEpochSeconds ?? Math.floor(Date.now() / 1000);
  return epochSecondsToIsoDate(floorUtcDay(nowSec));
}

export function normalizePortfolioStrategyParams(
  raw?: Partial<PortfolioStrategyParams>
): PortfolioStrategyParams {
  return {
    allocation: clampFinite(
      raw?.allocation ?? DEFAULT_NORM200_PARAMS.allocation,
      NORM200_PARAM_LIMITS.allocation.min,
      NORM200_PARAM_LIMITS.allocation.max,
      2
    ),
    feePct: clampFinite(
      raw?.feePct ?? 0,
      NORM200_PARAM_LIMITS.feePct.min,
      NORM200_PARAM_LIMITS.feePct.max,
      4
    ),
    slPct: clampFinite(
      raw?.slPct ?? 50,
      NORM200_PARAM_LIMITS.slPct.min,
      NORM200_PARAM_LIMITS.slPct.max,
      2
    ),
    timeStopBars: Math.round(
      clampFinite(
        raw?.timeStopBars ?? 252,
        NORM200_PARAM_LIMITS.timeStopBars.min,
        NORM200_PARAM_LIMITS.timeStopBars.max,
        0
      )
    ),
    reArmDepth: clampFinite(
      raw?.reArmDepth ?? 1.5,
      NORM200_PARAM_LIMITS.reArmDepth.min,
      NORM200_PARAM_LIMITS.reArmDepth.max,
      2
    ),
  };
}

export function defaultPortfolioStrategyParams(
  strategyParams?: Partial<Norm200StrategyParams>
): PortfolioStrategyParams {
  return normalizePortfolioStrategyParams({
    allocation: strategyParams?.allocation,
    feePct: strategyParams?.feePct,
    slPct: strategyParams?.slPct,
    timeStopBars: strategyParams?.timeStopBars,
    reArmDepth: strategyParams?.reArmDepth,
  });
}

export function createEmptyPortfolioDocument(nowIso?: string): PortfolioDocument {
  return {
    schemaVersion: PORTFOLIO_SCHEMA_VERSION,
    updatedAt: nowIso ?? new Date().toISOString(),
    intervals: [],
  };
}

export function generateIntervalId(symbol: string): string {
  const clean = symbol.replace(/[^A-Za-z0-9]/g, "").toLowerCase() || "asset";
  const rand =
    typeof globalThis.crypto !== "undefined" &&
    typeof globalThis.crypto.randomUUID === "function"
      ? globalThis.crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `iv-${clean}-${Date.now().toString(36)}-${rand}`.slice(0, 64);
}

export function getMinAllowedStartDate(
  intervals: readonly PortfolioInterval[],
  symbol: string,
  excludeIntervalId?: string
): string | null {
  const target = symbol.trim().toUpperCase();
  let maxRemovedAt: string | null = null;
  for (const iv of intervals) {
    if (iv.intervalId === excludeIntervalId) continue;
    if (iv.symbol !== target || iv.status !== "CLOSED" || !iv.removedAt) continue;
    if (maxRemovedAt === null || iv.removedAt > maxRemovedAt) {
      maxRemovedAt = iv.removedAt;
    }
  }
  return maxRemovedAt ? addIsoDays(maxRemovedAt, 1) : null;
}

export function getActiveIntervalForSymbol(
  intervals: readonly PortfolioInterval[],
  symbol: string
): PortfolioInterval | null {
  const target = symbol.trim().toUpperCase();
  return (
    intervals.find((iv) => iv.symbol === target && iv.status === "ACTIVE") ?? null
  );
}

export function toPortfolioStrategyParamsWire(
  params: PortfolioStrategyParams
): PortfolioStrategyParamsWire {
  return {
    allocation: params.allocation,
    fee_pct: params.feePct,
    sl_pct: params.slPct,
    time_stop_bars: params.timeStopBars,
    re_arm_depth: params.reArmDepth,
  };
}

export function toPortfolioIntervalWire(
  interval: PortfolioInterval
): PortfolioIntervalWire {
  return {
    interval_id: interval.intervalId,
    symbol: interval.symbol,
    strategy_id: interval.strategyId,
    strategy_params: toPortfolioStrategyParamsWire(interval.strategyParams),
    added_at: interval.addedAt,
    removed_at: interval.removedAt,
    status: interval.status,
    exit_price_override: interval.exitPriceOverride,
    created_at: interval.createdAt,
    updated_at: interval.updatedAt,
  };
}

export function toCustomPortfolioInstrumentWire(
  inst: CustomPortfolioInstrument
): CustomPortfolioInstrumentWire {
  return {
    symbol: inst.symbol.trim().toUpperCase().slice(0, 24),
    name: (inst.name.trim() || inst.symbol).slice(0, 120),
    category: (inst.category.trim() || "Market").slice(0, 60),
    group: inst.group,
    asset_class: inst.assetClass,
    currency: (inst.currency.trim().toUpperCase() || "USD").slice(0, 12),
    decimals: Math.max(0, Math.min(8, Math.round(inst.decimals))),
    provider: (inst.provider.trim() || "yahoo").slice(0, 24),
    upstream_symbol: (inst.upstreamSymbol.trim() || inst.symbol).slice(0, 32),
  };
}

export function toPortfolioDocumentWire(
  document: PortfolioDocument
): PortfolioDocumentWire {
  const wire: PortfolioDocumentWire = {
    schema_version: document.schemaVersion,
    updated_at: document.updatedAt,
    intervals: document.intervals.map(toPortfolioIntervalWire),
  };
  if (document.pinnedSymbols !== undefined) {
    wire.pinned_symbols = document.pinnedSymbols.slice(0, 200);
  }
  if (document.customInstruments !== undefined) {
    wire.custom_instruments = document.customInstruments
      .slice(0, 200)
      .map(toCustomPortfolioInstrumentWire);
  }
  if (document.watchlists !== undefined) {
    wire.watchlists = document.watchlists.slice(0, MAX_WATCHLISTS).map(
      (wl): PortfolioWatchlistWire => {
        const seenSyms = new Set<string>();
        const cleanSyms: string[] = [];
        for (const rawSym of wl.symbols) {
          const sym = rawSym.trim().toUpperCase();
          if (sym && !sym.includes("..") && DYNAMIC_SYMBOL_RE.test(sym) && !seenSyms.has(sym)) {
            seenSyms.add(sym);
            cleanSyms.push(sym);
            if (cleanSyms.length >= MAX_WATCHLIST_SYMBOLS) break;
          }
        }
        const cleanRules = normalizeWatchlistRules(wl.rules);
        const wireWl: PortfolioWatchlistWire = {
          id: wl.id.trim().slice(0, 64),
          name: (wl.name.trim() || "Watchlist").slice(0, MAX_WATCHLIST_NAME_LENGTH),
          symbols: cleanSyms,
          is_default: Boolean(wl.isDefault),
        };
        if (cleanRules.length > 0) {
          wireWl.rules = cleanRules.map(
            (r): WatchlistIndexRuleWire => ({
              index_id: r.indexId,
              mode: r.mode,
              value: r.mode === "all" ? null : r.value,
              excluded_symbols: [...r.excludedSymbols],
            })
          );
        }
        return wireWl;
      }
    );
  }
  return wire;
}

export function validatePortfolioIntervalsInvariant(
  intervals: readonly PortfolioInterval[],
  allowedSymbols?: ReadonlySet<string>
): string | null {
  if (intervals.length > PORTFOLIO_MAX_INTERVALS) {
    return `Portfolio supports at most ${PORTFOLIO_MAX_INTERVALS} intervals.`;
  }

  const seenIds = new Set<string>();
  const bySymbol = new Map<string, PortfolioInterval[]>();

  for (const iv of intervals) {
    if (!INTERVAL_ID_RE.test(iv.intervalId)) {
      return `Invalid interval ID '${iv.intervalId}'.`;
    }
    if (seenIds.has(iv.intervalId)) {
      return `Duplicate interval ID '${iv.intervalId}'.`;
    }
    seenIds.add(iv.intervalId);

    if (allowedSymbols && !allowedSymbols.has(iv.symbol)) {
      return `Unsupported portfolio symbol '${iv.symbol}'.`;
    }
    if (!isValidIsoCalendarDate(iv.addedAt)) {
      return `Invalid added_at date '${iv.addedAt}'.`;
    }
    if (iv.status === "ACTIVE") {
      if (iv.removedAt !== null) {
        return `ACTIVE interval '${iv.intervalId}' cannot set removed_at.`;
      }
      if (iv.exitPriceOverride !== null) {
        return `ACTIVE interval '${iv.intervalId}' cannot set exit_price_override.`;
      }
    } else {
      if (!iv.removedAt || !isValidIsoCalendarDate(iv.removedAt)) {
        return `CLOSED interval '${iv.intervalId}' requires a valid removed_at date.`;
      }
      if (iv.removedAt < iv.addedAt) {
        return `Interval '${iv.intervalId}' removed_at (${iv.removedAt}) must be >= added_at (${iv.addedAt}).`;
      }
      if (
        iv.exitPriceOverride !== null &&
        (!Number.isFinite(iv.exitPriceOverride) || iv.exitPriceOverride <= 0)
      ) {
        return `Interval '${iv.intervalId}' exit_price_override must be > 0.`;
      }
    }

    const bucket = bySymbol.get(iv.symbol);
    if (bucket) {
      bucket.push(iv);
    } else {
      bySymbol.set(iv.symbol, [iv]);
    }
  }

  for (const [sym, items] of bySymbol.entries()) {
    const active = items.filter((i) => i.status === "ACTIVE");
    if (active.length > 1) {
      return `Symbol '${sym}' cannot have more than one ACTIVE interval.`;
    }
    const closed = items
      .filter((i) => i.status === "CLOSED")
      .sort((a, b) =>
        a.addedAt !== b.addedAt
          ? a.addedAt.localeCompare(b.addedAt)
          : (a.removedAt ?? "").localeCompare(b.removedAt ?? "")
      );

    for (let i = 1; i < closed.length; i++) {
      const prev = closed[i - 1];
      const curr = closed[i];
      if ((prev.removedAt ?? "") >= curr.addedAt) {
        return `Overlapping closed intervals for '${sym}': ${prev.addedAt}..${prev.removedAt} vs ${curr.addedAt}.`;
      }
    }
    if (active.length === 1 && closed.length > 0) {
      const lastClosed = closed[closed.length - 1];
      if ((lastClosed.removedAt ?? "") >= active[0].addedAt) {
        return `Active interval for '${sym}' (${active[0].addedAt}) overlaps prior closed interval ending ${lastClosed.removedAt}.`;
      }
    }
  }

  return null;
}

export function parsePortfolioDocumentWire(
  raw: unknown,
  allowedSymbols?: ReadonlySet<string>
): PortfolioDocument {
  if (!isRecord(raw)) {
    throw new Error("Portfolio payload must be a JSON object.");
  }
  if (raw.schema_version !== PORTFOLIO_SCHEMA_VERSION) {
    throw new Error(`Unsupported portfolio schema_version '${String(raw.schema_version)}'.`);
  }
  if (typeof raw.updated_at !== "string" || Number.isNaN(Date.parse(raw.updated_at))) {
    throw new Error("Portfolio updated_at must be a valid ISO-8601 timestamp.");
  }
  if (!Array.isArray(raw.intervals)) {
    throw new Error("Portfolio intervals must be an array.");
  }

  const parsedIntervals: PortfolioInterval[] = raw.intervals.map((item, idx) => {
    if (!isRecord(item)) {
      throw new Error(`Interval #${idx + 1} must be an object.`);
    }
    if (typeof item.interval_id !== "string" || !INTERVAL_ID_RE.test(item.interval_id)) {
      throw new Error(`Interval #${idx + 1} has invalid interval_id.`);
    }
    if (typeof item.symbol !== "string" || item.symbol.trim().length === 0) {
      throw new Error(`Interval #${idx + 1} has invalid symbol.`);
    }
    const symbol = item.symbol.trim().toUpperCase();
    if (symbol.includes("..") || !DYNAMIC_SYMBOL_RE.test(symbol)) {
      throw new Error(`Interval #${idx + 1} has invalid symbol '${symbol}'.`);
    }
    if (item.strategy_id !== "norm200_1s" && item.strategy_id !== "ha_ma_1m") {
      throw new Error(`Unsupported strategy_id '${String(item.strategy_id)}'.`);
    }
    if (!isRecord(item.strategy_params)) {
      throw new Error(`Interval '${symbol}' missing strategy_params.`);
    }

    const sp = item.strategy_params;
    const reqNum = (val: unknown, name: string, min: number, max: number): number => {
      if (typeof val !== "number" || !Number.isFinite(val) || val < min || val > max) {
        throw new Error(
          `Interval '${symbol}' strategy_params.${name} must be between ${min} and ${max}.`
        );
      }
      return val;
    };

    const allocation = reqNum(
      sp.allocation,
      "allocation",
      NORM200_PARAM_LIMITS.allocation.min,
      NORM200_PARAM_LIMITS.allocation.max
    );
    const feePct = reqNum(
      sp.fee_pct,
      "fee_pct",
      NORM200_PARAM_LIMITS.feePct.min,
      NORM200_PARAM_LIMITS.feePct.max
    );
    const slPct = reqNum(
      sp.sl_pct,
      "sl_pct",
      NORM200_PARAM_LIMITS.slPct.min,
      NORM200_PARAM_LIMITS.slPct.max
    );
    const timeStopBars = reqNum(
      sp.time_stop_bars,
      "time_stop_bars",
      NORM200_PARAM_LIMITS.timeStopBars.min,
      NORM200_PARAM_LIMITS.timeStopBars.max
    );
    if (!Number.isInteger(timeStopBars)) {
      throw new Error(`Interval '${symbol}' strategy_params.time_stop_bars must be an integer.`);
    }
    const reArmDepth = reqNum(
      sp.re_arm_depth,
      "re_arm_depth",
      NORM200_PARAM_LIMITS.reArmDepth.min,
      NORM200_PARAM_LIMITS.reArmDepth.max
    );

    if (!isValidIsoCalendarDate(item.added_at)) {
      throw new Error(`Interval '${symbol}' has invalid added_at date.`);
    }
    const status = item.status;
    if (status !== "ACTIVE" && status !== "CLOSED") {
      throw new Error(`Interval '${symbol}' has invalid status '${String(status)}'.`);
    }

    let removedAt: string | null = null;
    if (item.removed_at !== null && item.removed_at !== undefined) {
      if (!isValidIsoCalendarDate(item.removed_at)) {
        throw new Error(`Interval '${symbol}' has invalid removed_at date.`);
      }
      removedAt = item.removed_at.trim();
    }

    let exitPriceOverride: number | null = null;
    if (item.exit_price_override !== null && item.exit_price_override !== undefined) {
      if (
        typeof item.exit_price_override !== "number" ||
        !Number.isFinite(item.exit_price_override) ||
        item.exit_price_override <= 0
      ) {
        throw new Error(`Interval '${symbol}' exit_price_override must be > 0.`);
      }
      exitPriceOverride = item.exit_price_override;
    }

    if (typeof item.created_at !== "string" || Number.isNaN(Date.parse(item.created_at))) {
      throw new Error(`Interval '${symbol}' has invalid created_at timestamp.`);
    }
    if (typeof item.updated_at !== "string" || Number.isNaN(Date.parse(item.updated_at))) {
      throw new Error(`Interval '${symbol}' has invalid updated_at timestamp.`);
    }

    return {
      intervalId: item.interval_id,
      symbol,
      strategyId: item.strategy_id,
      strategyParams: {
        allocation,
        feePct,
        slPct,
        timeStopBars,
        reArmDepth,
      },
      addedAt: item.added_at.trim(),
      removedAt,
      status,
      exitPriceOverride,
      createdAt: item.created_at,
      updatedAt: item.updated_at,
    };
  });

  const invariantError = validatePortfolioIntervalsInvariant(
    parsedIntervals,
    allowedSymbols
  );
  if (invariantError) {
    throw new Error(invariantError);
  }

  let pinnedSymbols: string[] | undefined;
  if (raw.pinned_symbols !== undefined && raw.pinned_symbols !== null) {
    if (!Array.isArray(raw.pinned_symbols)) {
      throw new Error("Portfolio pinned_symbols must be an array.");
    }
    const seenPins = new Set<string>();
    const nextPins: string[] = [];
    for (const symRaw of raw.pinned_symbols) {
      if (typeof symRaw !== "string") continue;
      const sym = symRaw.trim().toUpperCase();
      if (!sym || sym.includes("..") || !DYNAMIC_SYMBOL_RE.test(sym) || seenPins.has(sym)) {
        continue;
      }
      seenPins.add(sym);
      nextPins.push(sym);
    }
    pinnedSymbols = nextPins;
  }

  let customInstruments: CustomPortfolioInstrument[] | undefined;
  if (raw.custom_instruments !== undefined && raw.custom_instruments !== null) {
    if (!Array.isArray(raw.custom_instruments)) {
      throw new Error("Portfolio custom_instruments must be an array.");
    }
    const seenCustom = new Set<string>();
    const nextCustom: CustomPortfolioInstrument[] = [];
    for (const entry of raw.custom_instruments) {
      if (!isRecord(entry) || typeof entry.symbol !== "string") continue;
      const symbol = entry.symbol.trim().toUpperCase();
      if (!symbol || symbol.includes("..") || !DYNAMIC_SYMBOL_RE.test(symbol) || seenCustom.has(symbol)) {
        continue;
      }
      const group =
        typeof entry.group === "string" && VALID_CATALOG_GROUPS.has(entry.group as CatalogGroup)
          ? (entry.group as CatalogGroup)
          : "etfs";
      const assetClass =
        typeof entry.asset_class === "string" &&
        VALID_ASSET_CLASSES.has(entry.asset_class as AssetClass)
          ? (entry.asset_class as AssetClass)
          : "etf";
      const decimals =
        typeof entry.decimals === "number" && Number.isInteger(entry.decimals)
          ? Math.max(0, Math.min(8, entry.decimals))
          : 2;
      seenCustom.add(symbol);
      nextCustom.push({
        symbol,
        name: typeof entry.name === "string" && entry.name.trim() ? entry.name.trim() : symbol,
        category:
          typeof entry.category === "string" && entry.category.trim()
            ? entry.category.trim()
            : "ETF",
        group,
        assetClass,
        currency:
          typeof entry.currency === "string" && entry.currency.trim()
            ? entry.currency.trim().toUpperCase()
            : "USD",
        decimals,
        provider:
          typeof entry.provider === "string" && entry.provider.trim()
            ? entry.provider.trim()
            : "yahoo",
        upstreamSymbol:
          typeof entry.upstream_symbol === "string" && entry.upstream_symbol.trim()
            ? entry.upstream_symbol.trim()
            : symbol,
      });
    }
    customInstruments = nextCustom;
  }

  let watchlists: PortfolioWatchlist[] | undefined;
  if (raw.watchlists !== undefined && raw.watchlists !== null) {
    if (!Array.isArray(raw.watchlists)) {
      throw new Error("Portfolio watchlists must be an array.");
    }
    const idRe = /^[A-Za-z0-9_-]{1,64}$/;
    const seenIds = new Set<string>();
    const seenNames = new Set<string>();
    let hasDefault = false;
    const nextWatchlists: PortfolioWatchlist[] = [];
    for (const entry of raw.watchlists) {
      if (!isRecord(entry)) continue;
      if (typeof entry.id !== "string" || typeof entry.name !== "string") continue;
      const id = entry.id.trim();
      const name = entry.name.trim().slice(0, MAX_WATCHLIST_NAME_LENGTH);
      if (!id || !idRe.test(id) || seenIds.has(id)) continue;
      if (!name || seenNames.has(name.toLowerCase())) continue;
      const rawSyms = Array.isArray(entry.symbols) ? entry.symbols : [];
      const seenSyms = new Set<string>();
      const cleanSyms: string[] = [];
      for (const symRaw of rawSyms) {
        if (typeof symRaw !== "string") continue;
        const sym = symRaw.trim().toUpperCase();
        if (!sym || sym.includes("..") || !DYNAMIC_SYMBOL_RE.test(sym) || seenSyms.has(sym)) {
          continue;
        }
        seenSyms.add(sym);
        cleanSyms.push(sym);
        if (cleanSyms.length >= MAX_WATCHLIST_SYMBOLS) break;
      }
      const rawRules = Array.isArray(entry.rules) ? entry.rules : [];
      const candidateRules: WatchlistIndexRule[] = [];
      for (const rr of rawRules) {
        if (!isRecord(rr)) continue;
        if (typeof rr.index_id !== "string" || typeof rr.mode !== "string") continue;
        const mode = rr.mode as WatchlistRuleMode;
        const val =
          typeof rr.value === "number" && Number.isFinite(rr.value) ? rr.value : null;
        const excl = Array.isArray(rr.excluded_symbols)
          ? rr.excluded_symbols.filter((x): x is string => typeof x === "string")
          : [];
        candidateRules.push({
          indexId: rr.index_id,
          mode,
          value: val,
          excludedSymbols: excl,
        });
      }
      const cleanRules = normalizeWatchlistRules(candidateRules);
      const wantsDefault = Boolean(entry.is_default);
      const isDefault = wantsDefault && !hasDefault;
      if (isDefault) hasDefault = true;
      seenIds.add(id);
      seenNames.add(name.toLowerCase());
      nextWatchlists.push({
        id,
        name,
        symbols: cleanSyms,
        ...(cleanRules.length > 0 ? { rules: cleanRules } : {}),
        isDefault,
      });
      if (nextWatchlists.length >= MAX_WATCHLISTS) break;
    }
    watchlists = nextWatchlists;
  }

  const parsedDoc: PortfolioDocument = {
    schemaVersion: PORTFOLIO_SCHEMA_VERSION,
    updatedAt: raw.updated_at,
    intervals: parsedIntervals,
  };
  if (pinnedSymbols !== undefined) {
    parsedDoc.pinnedSymbols = pinnedSymbols;
  }
  if (customInstruments !== undefined) {
    parsedDoc.customInstruments = customInstruments;
  }
  if (watchlists !== undefined) {
    parsedDoc.watchlists = watchlists;
  }
  return parsedDoc;
}

export function fromPortfolioEnvelopeWire(
  wire: PortfolioEnvelopeResponseWire,
  allowedSymbols?: ReadonlySet<string>
): PortfolioEnvelope {
  return {
    version: wire.version,
    portfolio: parsePortfolioDocumentWire(wire.portfolio, allowedSymbols),
  };
}

export interface ComputePortfolioAnalyticsInput {
  document: PortfolioDocument;
  candlesBySymbol: ReadonlyMap<string, readonly Candle[]>;
  candleErrorsBySymbol?: ReadonlyMap<string, string>;
  livePricesBySymbol: ReadonlyMap<string, number>;
  nowEpochSeconds?: number;
}

interface SimulatedIntervalEntry {
  interval: PortfolioInterval;
  sim: StrategySimulationResult | null;
  lastClosedPrice: number | null;
  lastClosedBarTime: number | null;
  lastClosedBarIso: string | null;
  errorMessage: string | null;
  dailyByDate: Map<string, StrategyDailyPoint>;
  sortedDaily: StrategyDailyPoint[];
}

export function computePortfolioAnalytics({
  document,
  candlesBySymbol,
  candleErrorsBySymbol,
  livePricesBySymbol,
  nowEpochSeconds,
}: ComputePortfolioAnalyticsInput): PortfolioAnalyticsResult {
  const nowSec = nowEpochSeconds ?? Math.floor(Date.now() / 1000);
  const todayUtcMidnight = floorUtcDay(nowSec);
  const todayIso = epochSecondsToIsoDate(todayUtcMidnight);

  // Deduplicate candle filtering & indicator warmup per distinct symbol in the portfolio.
  const closedCandlesBySymbol = new Map<string, Candle[]>();
  const indicatorsBySymbol = new Map<string, ComputedIndicators>();

  for (const iv of document.intervals) {
    if (closedCandlesBySymbol.has(iv.symbol)) continue;
    const raw = candlesBySymbol.get(iv.symbol);
    if (!raw || raw.length === 0) continue;
    const closed = raw.filter((c) => floorUtcDay(c.time) < todayUtcMidnight);
    closedCandlesBySymbol.set(iv.symbol, closed);
    if (closed.length > 0) {
      indicatorsBySymbol.set(iv.symbol, computeIndicators(closed));
    }
  }

  const simulatedEntries: SimulatedIntervalEntry[] = document.intervals.map(
    (interval) => {
      const errorMessage = candleErrorsBySymbol?.get(interval.symbol) ?? null;
      if (errorMessage) {
        return {
          interval,
          sim: null,
          lastClosedPrice: null,
          lastClosedBarTime: null,
          lastClosedBarIso: null,
          errorMessage,
          dailyByDate: new Map(),
          sortedDaily: [],
        };
      }
      const closed = closedCandlesBySymbol.get(interval.symbol);
      if (!closed) {
        return {
          interval,
          sim: null,
          lastClosedPrice: null,
          lastClosedBarTime: null,
          lastClosedBarIso: null,
          errorMessage: null,
          dailyByDate: new Map(),
          sortedDaily: [],
        };
      }
      const indicators =
        interval.strategyId === "norm200_1s"
          ? indicatorsBySymbol.get(interval.symbol)
          : undefined;
      const strategyDef = getStrategyById(interval.strategyId);
      const sim = strategyDef
        ? strategyDef.simulate(
            closed,
            {
              ...interval.strategyParams,
              startDate: null,
            },
            {
              symbol: interval.symbol,
              nowEpochSeconds: nowSec,
              indicators,
              windowStartDate: interval.addedAt,
              windowEndDate:
                interval.status === "CLOSED" ? interval.removedAt : null,
              liquidateOnWindowEnd: interval.status === "CLOSED",
              liquidationPriceOverride:
                interval.status === "CLOSED" ? interval.exitPriceOverride : null,
              includeDailySeries: true,
            }
          )
        : simulateNorm200MeanReversion(
            closed,
            {
              ...interval.strategyParams,
              startDate: null,
            },
            {
              symbol: interval.symbol,
              nowEpochSeconds: nowSec,
              indicators,
              windowStartDate: interval.addedAt,
              windowEndDate:
                interval.status === "CLOSED" ? interval.removedAt : null,
              liquidateOnWindowEnd: interval.status === "CLOSED",
              liquidationPriceOverride:
                interval.status === "CLOSED" ? interval.exitPriceOverride : null,
              includeDailySeries: true,
            }
          );

      const lastClosedBar = closed.length > 0 ? closed[closed.length - 1] : null;
      const dailyByDate = new Map<string, StrategyDailyPoint>();
      const sortedDaily = sim.dailySeries ?? [];
      for (const pt of sortedDaily) {
        dailyByDate.set(pt.isoDate, pt);
      }

      return {
        interval,
        sim,
        lastClosedPrice: lastClosedBar ? lastClosedBar.close : null,
        lastClosedBarTime: lastClosedBar ? lastClosedBar.time : null,
        lastClosedBarIso: lastClosedBar ? epochSecondsToIsoDate(lastClosedBar.time) : null,
        errorMessage: null,
        dailyByDate,
        sortedDaily,
      };
    }
  );

  const activeRows: PortfolioActiveIntervalRow[] = [];
  const closedRows: PortfolioClosedIntervalRow[] = [];
  const executionLots: PortfolioExecutionLotRow[] = [];
  const activeSymbolsSet = new Set<string>();
  const failedSymbolsMap = new Map<string, string>();
  const markerAccumulator = new Map<
    string,
    {
      time: number;
      isoDate: string;
      kind: PortfolioChartMarker["kind"];
      symbol: string;
      count: number;
    }
  >();

  let isUsingFallbackCloseCount = 0;

  for (const entry of simulatedEntries) {
    const { interval, sim, lastClosedPrice, errorMessage } = entry;
    if (errorMessage) {
      failedSymbolsMap.set(interval.symbol, errorMessage);
    }

    const liveQuoteRaw = livePricesBySymbol.get(interval.symbol);
    const hasLiveQuote =
      typeof liveQuoteRaw === "number" &&
      Number.isFinite(liveQuoteRaw) &&
      liveQuoteRaw > 0;
    const livePrice = hasLiveQuote ? liveQuoteRaw : null;

    if (sim && !sim.insufficientHistory) {
      for (const ev of sim.events) {
        const markerKind: PortfolioChartMarker["kind"] =
          ev.kind === "entry"
            ? "entry"
            : ev.kind === "tp"
              ? "tp"
              : ev.kind === "time_stop"
                ? "time_stop"
                : ev.kind === "portfolio_exit"
                  ? "portfolio_exit"
                  : "sl";
        const key = `${ev.isoDate}:${markerKind}:${interval.symbol}`;
        const existing = markerAccumulator.get(key);
        if (existing) {
          existing.count++;
        } else {
          markerAccumulator.set(key, {
            time: ev.time,
            isoDate: ev.isoDate,
            kind: markerKind,
            symbol: interval.symbol,
            count: 1,
          });
        }
      }
    }

    if (interval.status === "ACTIVE") {
      activeSymbolsSet.add(interval.symbol);

      const allCohorts = sim ? sim.cohorts : [];
      const openCohortObjs = allCohorts.filter((c) => c.status === "open");
      const closedCohortsInInterval = allCohorts.filter((c) => c.status !== "open");

      const valuationPrice =
        livePrice !== null ? livePrice : lastClosedPrice;
      const usingLivePrice = livePrice !== null;
      if (!usingLivePrice && openCohortObjs.length > 0 && lastClosedPrice !== null) {
        isUsingFallbackCloseCount++;
      }

      const openCohorts: PortfolioOpenCohort[] = openCohortObjs.map((cohort) => {
        const openCostBasisDollars = cohort.remainingQty * cohort.entryPrice;
        const cohortCurrentValueDollars =
          valuationPrice !== null
            ? cohort.remainingQty * valuationPrice
            : openCostBasisDollars;
        const liveUnrealizedPnlDollars =
          valuationPrice !== null
            ? (valuationPrice - cohort.entryPrice) * cohort.remainingQty
            : cohort.unrealizedPnlDollars;
        const liveTotalPnlDollars =
          cohort.realizedPnlDollars + liveUnrealizedPnlDollars;
        const liveRoiPct =
          cohort.entryAllocation > 0
            ? (liveTotalPnlDollars / cohort.entryAllocation) * 100
            : 0;

        return {
          intervalId: interval.intervalId,
          symbol: interval.symbol,
          addedAt: interval.addedAt,
          cohort,
          openCostBasisDollars,
          cohortCurrentValueDollars,
          livePrice,
          lastClosedPrice,
          usingLivePrice,
          liveUnrealizedPnlDollars,
          liveTotalPnlDollars,
          liveRoiPct,
        };
      });

      const openCostBasisDollars = openCohorts.reduce(
        (sum, c) => sum + c.openCostBasisDollars,
        0
      );
      const marketValueDollars = openCohorts.reduce(
        (sum, c) => sum + c.cohortCurrentValueDollars,
        0
      );
      const realizedPnlDollars = sim ? sim.kpis.realizedPnlDollars : 0;
      const unrealizedPnlDollars = openCohorts.reduce(
        (sum, c) => sum + c.liveUnrealizedPnlDollars,
        0
      );
      const totalNetPnlDollars = realizedPnlDollars + unrealizedPnlDollars;
      const totalFeesDollars = sim ? sim.kpis.totalFeesDollars : 0;
      const committedCapitalDollars =
        interval.strategyParams.allocation * Math.max(1, openCohorts.length);

      activeRows.push({
        interval,
        simulation: sim,
        openCohorts,
        closedCohortsInInterval,
        livePrice,
        lastClosedPrice,
        usingLivePrice,
        openCostBasisDollars,
        marketValueDollars,
        committedCapitalDollars,
        realizedPnlDollars,
        unrealizedPnlDollars,
        totalNetPnlDollars,
        totalFeesDollars,
        closedCount: closedCohortsInInterval.length,
        winRatePct: sim ? sim.kpis.winRatePct : 0,
        insufficientHistory: Boolean(sim?.insufficientHistory),
        hasFailedLoad: Boolean(errorMessage),
        errorMessage,
      });

      for (const cohort of allCohorts) {
        const isOpen = cohort.status === "open";
        const effectiveUnrealized = isOpen
          ? valuationPrice !== null
            ? (valuationPrice - cohort.entryPrice) * cohort.remainingQty
            : cohort.unrealizedPnlDollars
          : 0;
        const effectiveTotal = cohort.realizedPnlDollars + effectiveUnrealized;
        const effectiveRoi =
          cohort.entryAllocation > 0
            ? (effectiveTotal / cohort.entryAllocation) * 100
            : 0;

        executionLots.push({
          rowKey: `${interval.intervalId}-${cohort.id}`,
          intervalId: interval.intervalId,
          symbol: interval.symbol,
          intervalStatus: "ACTIVE",
          addedAt: interval.addedAt,
          removedAt: null,
          cohort,
          cohortId: cohort.id,
          cohortNumber: cohort.cohortNumber,
          cohortStatus: cohort.status,
          entryIsoDate: cohort.entryIsoDate,
          exitIsoDate: cohort.exitIsoDate,
          entryPrice: cohort.entryPrice,
          allocationDollars: cohort.entryAllocation,
          remainingPct: cohort.remainingPct,
          remainingQty: cohort.remainingQty,
          liveValuationPrice: isOpen ? valuationPrice : null,
          realizedPnlDollars: cohort.realizedPnlDollars,
          unrealizedPnlDollars: effectiveUnrealized,
          totalPnlDollars: effectiveTotal,
          roiPct: effectiveRoi,
          totalFeesDollars: cohort.totalFeesDollars,
          legs: cohort.legs,
          flags: cohort.flaggedReasons,
        });
      }
    } else {
      const removedAt = interval.removedAt ?? interval.addedAt;
      const startEpoch = isoDateToEpochSeconds(interval.addedAt);
      const endEpoch = isoDateToEpochSeconds(removedAt);
      const durationDays =
        Number.isFinite(startEpoch) && Number.isFinite(endEpoch)
          ? Math.max(1, Math.round((endEpoch - startEpoch) / DAY_SECONDS) + 1)
          : 1;

      const cohorts = sim ? sim.cohorts : [];
      const hadPortfolioExit = cohorts.some(
        (c) => c.status === "closed_portfolio_exit"
      );
      const liquidationType: PortfolioClosedIntervalRow["liquidationType"] =
        hadPortfolioExit
          ? interval.exitPriceOverride !== null
            ? "live_override"
            : "bar_close"
          : "none";

      closedRows.push({
        interval,
        simulation: sim,
        durationDays,
        totalTrades: sim ? sim.kpis.totalCohorts : 0,
        winRatePct: sim ? sim.kpis.winRatePct : 0,
        realizedPnlDollars: sim ? sim.kpis.realizedPnlDollars : 0,
        totalFeesDollars: sim ? sim.kpis.totalFeesDollars : 0,
        peakCapitalDeployedDollars: sim ? sim.kpis.peakCapitalDeployed : 0,
        returnOnPeakCapitalPct: sim ? sim.kpis.returnOnPeakCapitalPct : 0,
        liquidationType,
        cohorts,
        insufficientHistory: Boolean(sim?.insufficientHistory),
        hasFailedLoad: Boolean(errorMessage),
        errorMessage,
      });

      for (const cohort of cohorts) {
        executionLots.push({
          rowKey: `${interval.intervalId}-${cohort.id}`,
          intervalId: interval.intervalId,
          symbol: interval.symbol,
          intervalStatus: "CLOSED",
          addedAt: interval.addedAt,
          removedAt,
          cohort,
          cohortId: cohort.id,
          cohortNumber: cohort.cohortNumber,
          cohortStatus: cohort.status,
          entryIsoDate: cohort.entryIsoDate,
          exitIsoDate: cohort.exitIsoDate,
          entryPrice: cohort.entryPrice,
          allocationDollars: cohort.entryAllocation,
          remainingPct: cohort.remainingPct,
          remainingQty: cohort.remainingQty,
          liveValuationPrice: null,
          realizedPnlDollars: cohort.realizedPnlDollars,
          unrealizedPnlDollars: cohort.unrealizedPnlDollars,
          totalPnlDollars: cohort.totalPnlDollars,
          roiPct: cohort.roiPct,
          totalFeesDollars: cohort.totalFeesDollars,
          legs: cohort.legs,
          flags: cohort.flaggedReasons,
        });
      }
    }
  }

  // Sort tables cleanly
  activeRows.sort((a, b) => a.interval.symbol.localeCompare(b.interval.symbol));
  closedRows.sort((a, b) =>
    (b.interval.removedAt ?? "").localeCompare(a.interval.removedAt ?? "")
  );
  executionLots.sort((a, b) => {
    const byDate = b.entryIsoDate.localeCompare(a.entryIsoDate);
    if (byDate !== 0) return byDate;
    return a.symbol.localeCompare(b.symbol);
  });

  // Aggregate headline KPIs from active + closed rows
  const activeInvestedDollars = activeRows.reduce(
    (sum, r) => sum + r.openCostBasisDollars,
    0
  );
  const committedCapitalDollars = activeRows.reduce(
    (sum, r) => sum + r.committedCapitalDollars,
    0
  );
  const idleCashDollars = Math.max(
    0,
    committedCapitalDollars - activeInvestedDollars
  );
  const unrealizedPnlDollars = activeRows.reduce(
    (sum, r) => sum + r.unrealizedPnlDollars,
    0
  );
  const realizedPnlDollars =
    activeRows.reduce((sum, r) => sum + r.realizedPnlDollars, 0) +
    closedRows.reduce((sum, r) => sum + r.realizedPnlDollars, 0);
  const totalNetPnlDollars = realizedPnlDollars + unrealizedPnlDollars;
  const totalFeesDollars =
    activeRows.reduce((sum, r) => sum + r.totalFeesDollars, 0) +
    closedRows.reduce((sum, r) => sum + r.totalFeesDollars, 0);
  const portfolioValueDollars = committedCapitalDollars + totalNetPnlDollars;

  let closedCohortsCount = 0;
  let profitableClosedCount = 0;
  for (const r of activeRows) {
    closedCohortsCount += r.closedCohortsInInterval.length;
    profitableClosedCount += r.closedCohortsInInterval.filter(
      (c) => c.totalPnlDollars > 0
    ).length;
  }
  for (const r of closedRows) {
    closedCohortsCount += r.cohorts.length;
    profitableClosedCount += r.cohorts.filter((c) => c.totalPnlDollars > 0).length;
  }
  const winRatePct =
    closedCohortsCount > 0 ? (profitableClosedCount / closedCohortsCount) * 100 : 0;

  const unrealizedPnlPct =
    activeInvestedDollars > 0
      ? (unrealizedPnlDollars / activeInvestedDollars) * 100
      : 0;
  const closedPlusActiveCommitted =
    committedCapitalDollars +
    closedRows.reduce(
      (sum, r) =>
        sum +
        Math.max(
          r.peakCapitalDeployedDollars,
          r.totalTrades > 0 ? r.interval.strategyParams.allocation : 0
        ),
      0
    );
  const realizedPnlPct =
    closedPlusActiveCommitted > 0
      ? (realizedPnlDollars / closedPlusActiveCommitted) * 100
      : 0;
  const totalNetPnlPct =
    committedCapitalDollars > 0
      ? (totalNetPnlDollars / committedCapitalDollars) * 100
      : realizedPnlPct;

  // Cross-Asset Calendar Alignment + Weekend Forward-Fill + Cash-Flow-Adjusted TWR
  const allDatesSet = new Set<string>();
  for (const entry of simulatedEntries) {
    for (const pt of entry.sortedDaily) {
      allDatesSet.add(pt.isoDate);
    }
  }

  // Append live intraday observation on todayIso if active intervals have live quotes
  // beyond their latest closed candle bar so KPI Card #5 matches the curve right edge.
  const activeWithLiveQuotes = activeRows.some(
    (r) =>
      r.usingLivePrice &&
      r.simulation &&
      !r.simulation.insufficientHistory &&
      r.interval.addedAt <= todayIso &&
      (r.simulation.dailySeries?.at(-1)?.isoDate ?? "") < todayIso
  );
  if (activeWithLiveQuotes) {
    allDatesSet.add(todayIso);
  }

  const sortedDates = [...allDatesSet].sort();
  const activeRowByIntervalId = new Map(
    activeRows.map((row) => [row.interval.intervalId, row])
  );

  // Per-interval carryover tracking across sorted calendar dates
  interface IntervalSeriesState {
    started: boolean;
    closedOutAfterPriorDay: boolean;
    lastPoint: StrategyDailyPoint | null;
    priorWorkingEquity: number;
    priorCommitted: number;
  }
  const intervalStates = new Map<string, IntervalSeriesState>();
  for (const entry of simulatedEntries) {
    intervalStates.set(entry.interval.intervalId, {
      started: false,
      closedOutAfterPriorDay: false,
      lastPoint: null,
      priorWorkingEquity: 0,
      priorCommitted: 0,
    });
  }

  const dailySeries: PortfolioChartPoint[] = [];
  let twrIndex = 1;
  let peakTwrIndex = 1;
  let prevTotalNetPnl = 0;
  let prevTotalWorkingEquity = 0;
  let peakNetPnlDollars = 0;
  let maxDrawdownDollars = 0;
  let maxDrawdownPct = 0;
  let hasWeekendCarryoverOnLastBar = false;

  for (let dIdx = 0; dIdx < sortedDates.length; dIdx++) {
    const isoDate = sortedDates[dIdx];
    const dateTime = isoDateToEpochSeconds(isoDate);
    const isLiveTodayPoint = activeWithLiveQuotes && isoDate === todayIso;

    let dayTotalRealized = 0;
    let dayTotalUnrealized = 0;
    let dayTotalNetPnl = 0;
    let dayOpenCostBasis = 0;
    let dayCommittedForDisplay = 0;
    let dayOpenCohorts = 0;
    let dayActiveAssets = 0;
    let dayPositiveCommittedInflow = 0;
    let dayEndWorkingEquity = 0;
    let isSyntheticWeekend = false;

    for (const entry of simulatedEntries) {
      const { interval, sim, dailyByDate, sortedDaily } = entry;
      if (!sim || sim.insufficientHistory) {
        continue;
      }
      const state = intervalStates.get(interval.intervalId)!;
      if (sortedDaily.length === 0 && !(isLiveTodayPoint && interval.status === "ACTIVE")) {
        continue;
      }

      const firstDate = sortedDaily[0]?.isoDate ?? interval.addedAt;
      const closedDate =
        interval.status === "CLOSED" ? (interval.removedAt ?? firstDate) : null;
      const hasStarted = isoDate >= firstDate;

      if (!hasStarted) {
        continue;
      }

      const exactPt = dailyByDate.get(isoDate);
      let pointForDay: StrategyDailyPoint | null = exactPt ?? null;

      if (pointForDay === null && isLiveTodayPoint && interval.status === "ACTIVE") {
        const activeRow = activeRowByIntervalId.get(interval.intervalId);
        if (activeRow) {
          pointForDay = {
            isoDate,
            time: dateTime,
            realizedNetPnl: activeRow.realizedPnlDollars,
            unrealizedPnl: activeRow.unrealizedPnlDollars,
            netPnl: activeRow.totalNetPnlDollars,
            openCostBasis: activeRow.openCostBasisDollars,
            openCohortCount: activeRow.openCohorts.length,
            totalFeesPaid: activeRow.totalFeesDollars,
          };
        }
      }

      const stillWithinWindow =
        closedDate === null ? true : isoDate <= closedDate;

      if (pointForDay !== null) {
        state.started = true;
        state.lastPoint = pointForDay;
      } else if (state.started && state.lastPoint !== null) {
        // Carry forward prior trading bar (e.g. TradFi skipped over crypto weekend)
        pointForDay = state.lastPoint;
        if (stillWithinWindow) {
          isSyntheticWeekend = true;
        }
      } else if (sortedDaily.length > 0 && closedDate !== null && isoDate > closedDate) {
        state.started = true;
        state.lastPoint = sortedDaily[sortedDaily.length - 1];
        pointForDay = state.lastPoint;
      } else {
        continue;
      }

      dayTotalRealized += pointForDay.realizedNetPnl;
      dayTotalUnrealized += stillWithinWindow ? pointForDay.unrealizedPnl : 0;
      dayTotalNetPnl += pointForDay.netPnl;

      if (stillWithinWindow) {
        const isClosingDay = closedDate !== null && isoDate === closedDate;
        const intervalCommittedOnBar =
          interval.strategyParams.allocation *
          Math.max(1, pointForDay.openCohortCount);

        dayOpenCostBasis += isClosingDay ? 0 : pointForDay.openCostBasis;
        dayCommittedForDisplay += isClosingDay ? 0 : intervalCommittedOnBar;
        dayOpenCohorts += isClosingDay ? 0 : pointForDay.openCohortCount;
        if (!isClosingDay) {
          dayActiveAssets++;
        }

        if (intervalCommittedOnBar > state.priorCommitted) {
          dayPositiveCommittedInflow +=
            intervalCommittedOnBar - state.priorCommitted;
        }

        if (isClosingDay) {
          // Liquidated on closing day: settled capital leaves active working pool at EOD.
          state.closedOutAfterPriorDay = true;
          state.priorCommitted = 0;
          state.priorWorkingEquity = 0;
        } else {
          const workingEq = Math.max(
            0,
            intervalCommittedOnBar + pointForDay.netPnl
          );
          state.priorCommitted = intervalCommittedOnBar;
          state.priorWorkingEquity = workingEq;
          dayEndWorkingEquity += workingEq;
        }
      } else {
        state.closedOutAfterPriorDay = true;
        state.priorCommitted = 0;
        state.priorWorkingEquity = 0;
      }
    }

    const pnlDelta = dayTotalNetPnl - prevTotalNetPnl;
    const denom = prevTotalWorkingEquity + dayPositiveCommittedInflow;
    const dailyReturn =
      denom > 0 && pnlDelta !== 0 ? pnlDelta / denom : 0;

    twrIndex = Math.max(0, twrIndex * (1 + dailyReturn));
    const twrPct = (twrIndex - 1) * 100;
    if (twrIndex > peakTwrIndex) {
      peakTwrIndex = twrIndex;
    }
    const drawdownPct =
      peakTwrIndex > 0 ? ((twrIndex - peakTwrIndex) / peakTwrIndex) * 100 : 0;
    if (drawdownPct < maxDrawdownPct) {
      maxDrawdownPct = drawdownPct;
    }

    if (dayTotalNetPnl > peakNetPnlDollars) {
      peakNetPnlDollars = dayTotalNetPnl;
    }
    const dollarDd = dayTotalNetPnl - peakNetPnlDollars;
    if (dollarDd < maxDrawdownDollars) {
      maxDrawdownDollars = dollarDd;
    }

    if (dIdx === sortedDates.length - 1) {
      hasWeekendCarryoverOnLastBar = isSyntheticWeekend;
    }

    dailySeries.push({
      isoDate,
      time: dateTime,
      twrPct,
      netPnlDollars: dayTotalNetPnl,
      drawdownPct,
      committedCapitalDollars: dayCommittedForDisplay,
      openCostBasisDollars: dayOpenCostBasis,
      activeAssetCount: dayActiveAssets,
      totalOpenCohorts: dayOpenCohorts,
      realizedPnlDollars: dayTotalRealized,
      unrealizedPnlDollars: dayTotalUnrealized,
      dailyReturnPct: dailyReturn * 100,
      isSyntheticWeekend,
    });

    prevTotalNetPnl = dayTotalNetPnl;
    prevTotalWorkingEquity = dayEndWorkingEquity;
  }

  const latestSeriesPoint =
    dailySeries.length > 0 ? dailySeries[dailySeries.length - 1] : null;
  const twrPct = latestSeriesPoint ? latestSeriesPoint.twrPct : 0;

  const markerLabelByKind: Record<PortfolioChartMarker["kind"], string> = {
    entry: "Entry",
    tp: "TP Exit",
    sl: "SL",
    time_stop: "Time Stop",
    portfolio_exit: "Portfolio Exit",
  };
  const markers: PortfolioChartMarker[] = [...markerAccumulator.values()]
    .sort((a, b) => a.time - b.time)
    .map((m) => ({
      ...m,
      summary: `${m.symbol} ${markerLabelByKind[m.kind]}${m.count > 1 ? ` ×${m.count}` : ""}`,
    }));

  const openCohortsCount = activeRows.reduce(
    (sum, r) => sum + r.openCohorts.length,
    0
  );

  const kpis: PortfolioKpis = {
    activeInvestedDollars,
    committedCapitalDollars,
    idleCashDollars,
    portfolioValueDollars,
    unrealizedPnlDollars,
    unrealizedPnlPct,
    realizedPnlDollars,
    realizedPnlPct,
    totalNetPnlDollars,
    totalNetPnlPct,
    twrPct,
    maxDrawdownPct,
    maxDrawdownDollars,
    totalFeesDollars,
    closedCohortsCount,
    winRatePct,
    activeAssetCount: activeRows.length,
    openCohortsCount,
  };

  return {
    kpis,
    activeRows,
    closedRows,
    executionLots,
    dailySeries,
    markers,
    activeSymbolsSet,
    latestDateIso: latestSeriesPoint?.isoDate ?? null,
    isUsingFallbackCloseCount,
    failedSymbols: [...failedSymbolsMap.entries()].map(([symbol, error]) => ({
      symbol,
      error,
    })),
    hasWeekendCarryoverOnLastBar,
  };
}
