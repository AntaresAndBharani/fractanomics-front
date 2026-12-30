import {
  bundleAssetToCandlesResponse,
  compactCandleTuples,
  fetchCandlesBundle,
} from "../api/client";
import { STRATEGY_CACHE_VERSION } from "../strategies/registry";
import type { Norm200StrategyParams, StrategyId } from "../strategies/types";
import type {
  CandleBundleResponse,
  CandlesResponse,
  CompactCandleTuple,
} from "../types/market";
import type { WatchlistAssetStatSummary } from "./watchlistStatsEngine";

export const STRATEGY_CACHE_DB_NAME = "fractanomics-cache-v1";
export const STRATEGY_CACHE_DB_VERSION = 2;
export const MEMORY_SUMMARY_MAX_ENTRIES = 600;
export const MEMORY_STATUS_MAX_ENTRIES = 2_400;
export const IDB_SUMMARY_MAX_ENTRIES = 6_000;
export const IDB_CANDLES_MAX_ENTRIES = 2_000;
export const SYNC_WINDOW_END_HOUR_UTC = 2;
export const SYNC_WINDOW_TTL_MS = 30 * 60 * 1_000;

export interface CachedSummaryRecord {
  key: string;
  symbol: string;
  strategyId: StrategyId;
  strategyVersion: number;
  cachedAt: number;
  accessedAt: number;
  summary: WatchlistAssetStatSummary;
}

export interface CachedStatusRecord {
  key: string;
  symbol: string;
  strategyId: StrategyId;
  strategyVersion: number;
  cachedAt: number;
  accessedAt: number;
  status: NonNullable<WatchlistAssetStatSummary["status"]>;
}

export interface CachedCandleRecord {
  symbol: string;
  name: string;
  category: string;
  provider: string;
  upstream_symbol: string;
  decimals: number;
  currency: string;
  updated_at: string;
  cachedAt: number;
  accessedAt: number;
  c: CompactCandleTuple[];
}

export interface StrategyCacheStorage {
  getSummaries: (keys: readonly string[]) => Promise<Map<string, CachedSummaryRecord>>;
  putSummaries: (records: readonly CachedSummaryRecord[]) => Promise<void>;
  getCandles: (symbols: readonly string[]) => Promise<Map<string, CachedCandleRecord>>;
  putCandles: (records: readonly CachedCandleRecord[]) => Promise<void>;
  deleteSymbols: (symbols: readonly string[]) => Promise<void>;
  clearAll: () => Promise<void>;
}

export function buildStrategyParamsKey(
  params: Norm200StrategyParams,
  strategyId?: StrategyId
): string {
  if (strategyId === "ha_ma_1m") {
    return `${params.allocation}:${params.feePct}:${params.slPct}:${params.timeStopBars}:${params.startDate ?? ""}`;
  }
  return `${params.allocation}:${params.feePct}:${params.slPct}:${params.timeStopBars}:${params.reArmDepth}:${params.startDate ?? ""}`;
}

export function buildSummaryCacheKey(
  symbol: string,
  strategyId: StrategyId,
  paramsKey: string
): string {
  const ver = STRATEGY_CACHE_VERSION[strategyId] ?? 1;
  return `${symbol.trim().toUpperCase()}|${strategyId}|v${ver}|${paramsKey}`;
}

/**
 * Matches backend `is_bundle_fresh`:
 * - After 02:00 UTC: fresh iff cached at or after today's 02:00 UTC cutoff.
 * - During 00:00–01:59 UTC sync window: fresh for 30 minutes.
 */
export function isCacheTimestampFresh(cachedAtMs: number, nowMs = Date.now()): boolean {
  if (!Number.isFinite(cachedAtMs) || cachedAtMs <= 0) return false;
  const now = new Date(nowMs);
  const cutoffTodayMs = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
    SYNC_WINDOW_END_HOUR_UTC,
    0,
    0,
    0
  );
  if (nowMs >= cutoffTodayMs) {
    return cachedAtMs >= cutoffTodayMs;
  }
  return nowMs - cachedAtMs < SYNC_WINDOW_TTL_MS;
}

export function formatUtcDateIso(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function candleRecordToResponse(record: CachedCandleRecord): CandlesResponse {
  return bundleAssetToCandlesResponse(record.symbol, {
    name: record.name,
    category: record.category,
    provider: record.provider,
    upstream_symbol: record.upstream_symbol,
    decimals: record.decimals,
    currency: record.currency,
    updated_at: record.updated_at,
    c: record.c,
  });
}

export function candlesResponseToRecord(
  response: CandlesResponse,
  cachedAtMs = Date.now()
): CachedCandleRecord {
  const cleanSym = response.symbol.trim().toUpperCase();
  return {
    symbol: cleanSym,
    name: response.name,
    category: response.category,
    provider: response.provider,
    upstream_symbol: response.upstream_symbol,
    decimals: response.decimals,
    currency: (response.currency || "USD").trim().toUpperCase() || "USD",
    updated_at: response.updated_at,
    cachedAt: cachedAtMs,
    accessedAt: cachedAtMs,
    c: compactCandleTuples(response.candles),
  };
}

function isQuotaError(err: unknown): boolean {
  return (
    err instanceof DOMException &&
    (err.name === "QuotaExceededError" || err.name === "NS_ERROR_DOM_QUOTA_REACHED")
  );
}

class IndexedDbStrategyStorage implements StrategyCacheStorage {
  private dbPromise: Promise<IDBDatabase | null> | null = null;
  private disabled = false;

  private open(): Promise<IDBDatabase | null> {
    if (this.disabled || typeof indexedDB === "undefined") {
      return Promise.resolve(null);
    }
    if (this.dbPromise) return this.dbPromise;

    this.dbPromise = new Promise<IDBDatabase | null>((resolve) => {
      try {
        const req = indexedDB.open(STRATEGY_CACHE_DB_NAME, STRATEGY_CACHE_DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains("stat_summaries")) {
            const store = db.createObjectStore("stat_summaries", { keyPath: "key" });
            store.createIndex("by_symbol", "symbol", { unique: false });
            store.createIndex("by_accessed_at", "accessedAt", { unique: false });
          }
          if (!db.objectStoreNames.contains("candles_1d")) {
            const store = db.createObjectStore("candles_1d", { keyPath: "symbol" });
            store.createIndex("by_accessed_at", "accessedAt", { unique: false });
          }
          if (!db.objectStoreNames.contains("recent_entries")) {
            const store = db.createObjectStore("recent_entries", { keyPath: "key" });
            store.createIndex("by_cached_at", "cachedAt", { unique: false });
          }
        };
        req.onsuccess = () => {
          const db = req.result;
          db.onversionchange = () => {
            db.close();
            this.dbPromise = null;
          };
          resolve(db);
        };
        req.onerror = () => {
          this.disabled = true;
          resolve(null);
        };
        req.onblocked = () => {
          resolve(null);
        };
      } catch {
        this.disabled = true;
        resolve(null);
      }
    });
    return this.dbPromise;
  }

  private async pruneStore(
    db: IDBDatabase,
    storeName: "stat_summaries" | "candles_1d",
    maxEntries: number,
    extraTrimRatio = 0
  ): Promise<void> {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(storeName, "readwrite");
        const store = tx.objectStore(storeName);
        const countReq = store.count();
        countReq.onsuccess = () => {
          const total = countReq.result;
          const targetCap =
            extraTrimRatio > 0
              ? Math.floor(Math.min(total, maxEntries) * (1 - extraTrimRatio))
              : maxEntries;
          let toDelete = total - targetCap;
          if (toDelete <= 0) return;

          const idx = store.index("by_accessed_at");
          const cursorReq = idx.openKeyCursor();
          cursorReq.onsuccess = () => {
            const cursor = cursorReq.result;
            if (!cursor || toDelete <= 0) return;
            store.delete(cursor.primaryKey);
            toDelete -= 1;
            cursor.continue();
          };
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  async getSummaries(keys: readonly string[]): Promise<Map<string, CachedSummaryRecord>> {
    const out = new Map<string, CachedSummaryRecord>();
    if (keys.length === 0) return out;
    const db = await this.open();
    if (!db) return out;

    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction("stat_summaries", "readonly");
        const store = tx.objectStore("stat_summaries");
        for (const key of keys) {
          const req = store.get(key);
          req.onsuccess = () => {
            const val = req.result as CachedSummaryRecord | undefined;
            if (val) out.set(key, val);
          };
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
    return out;
  }

  private writeBatch(
    db: IDBDatabase,
    storeName: "stat_summaries" | "candles_1d",
    records: readonly (CachedSummaryRecord | CachedCandleRecord)[]
  ): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      try {
        const tx = db.transaction(storeName, "readwrite");
        const store = tx.objectStore(storeName);
        for (const rec of records) {
          store.put(rec);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error("IndexedDB write failed"));
        tx.onabort = () => reject(tx.error ?? new Error("IndexedDB write aborted"));
      } catch (err) {
        reject(err);
      }
    });
  }

  async putSummaries(records: readonly CachedSummaryRecord[]): Promise<void> {
    if (records.length === 0) return;
    const db = await this.open();
    if (!db) return;
    try {
      await this.writeBatch(db, "stat_summaries", records);
      await this.pruneStore(db, "stat_summaries", IDB_SUMMARY_MAX_ENTRIES);
    } catch (err) {
      if (isQuotaError(err)) {
        await this.pruneStore(db, "stat_summaries", IDB_SUMMARY_MAX_ENTRIES, 0.25);
        await this.pruneStore(db, "candles_1d", IDB_CANDLES_MAX_ENTRIES, 0.25);
        try {
          await this.writeBatch(db, "stat_summaries", records);
        } catch {
          // Best-effort cache; silently degrade when quota remains full.
        }
      }
    }
  }

  async getCandles(symbols: readonly string[]): Promise<Map<string, CachedCandleRecord>> {
    const out = new Map<string, CachedCandleRecord>();
    if (symbols.length === 0) return out;
    const db = await this.open();
    if (!db) return out;

    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction("candles_1d", "readonly");
        const store = tx.objectStore("candles_1d");
        for (const sym of symbols) {
          const clean = sym.trim().toUpperCase();
          const req = store.get(clean);
          req.onsuccess = () => {
            const val = req.result as CachedCandleRecord | undefined;
            if (val) out.set(clean, val);
          };
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
    return out;
  }

  async putCandles(records: readonly CachedCandleRecord[]): Promise<void> {
    if (records.length === 0) return;
    const db = await this.open();
    if (!db) return;
    try {
      await this.writeBatch(db, "candles_1d", records);
      await this.pruneStore(db, "candles_1d", IDB_CANDLES_MAX_ENTRIES);
    } catch (err) {
      if (isQuotaError(err)) {
        await this.pruneStore(db, "candles_1d", IDB_CANDLES_MAX_ENTRIES, 0.25);
        await this.pruneStore(db, "stat_summaries", IDB_SUMMARY_MAX_ENTRIES, 0.25);
        try {
          await this.writeBatch(db, "candles_1d", records);
        } catch {
          // Best-effort cache; ignore residual quota failure.
        }
      }
    }
  }

  async deleteSymbols(symbols: readonly string[]): Promise<void> {
    if (symbols.length === 0) return;
    const db = await this.open();
    if (!db) return;
    const cleanSet = new Set(symbols.map((s) => s.trim().toUpperCase()).filter(Boolean));
    if (cleanSet.size === 0) return;

    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(["candles_1d", "stat_summaries"], "readwrite");
        const candleStore = tx.objectStore("candles_1d");
        const summaryStore = tx.objectStore("stat_summaries");
        const bySymbol = summaryStore.index("by_symbol");

        for (const sym of cleanSet) {
          candleStore.delete(sym);
          const keysReq = bySymbol.getAllKeys(IDBKeyRange.only(sym));
          keysReq.onsuccess = () => {
            for (const key of keysReq.result) {
              summaryStore.delete(key);
            }
          };
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  async clearAll(): Promise<void> {
    const db = await this.open();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(["candles_1d", "stat_summaries"], "readwrite");
        tx.objectStore("candles_1d").clear();
        tx.objectStore("stat_summaries").clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  }
}

export interface StrategyCacheOptions {
  storage?: StrategyCacheStorage;
  memoryMaxEntries?: number;
  now?: () => number;
  bundleFetcher?: typeof fetchCandlesBundle;
}

export class StrategyCacheManager {
  private readonly storage: StrategyCacheStorage;
  private readonly memoryMaxEntries: number;
  private readonly now: () => number;
  private readonly bundleFetcher: typeof fetchCandlesBundle;
  private readonly memorySummaries = new Map<string, CachedSummaryRecord>();
  private readonly memoryStatuses = new Map<string, CachedStatusRecord>();
  private readonly inflightBundles = new Map<
    string,
    {
      promise: Promise<CandleBundleResponse>;
      controller: AbortController;
    }
  >();

  constructor(options: StrategyCacheOptions = {}) {
    this.storage = options.storage ?? new IndexedDbStrategyStorage();
    this.memoryMaxEntries = Math.max(1, options.memoryMaxEntries ?? MEMORY_SUMMARY_MAX_ENTRIES);
    this.now = options.now ?? (() => Date.now());
    this.bundleFetcher = options.bundleFetcher ?? fetchCandlesBundle;
  }

  private setMemoryLru(record: CachedSummaryRecord): void {
    if (this.memorySummaries.has(record.key)) {
      this.memorySummaries.delete(record.key);
    }
    this.memorySummaries.set(record.key, record);
    while (this.memorySummaries.size > this.memoryMaxEntries) {
      const oldest = this.memorySummaries.keys().next().value;
      if (oldest === undefined) break;
      this.memorySummaries.delete(oldest);
    }
    if (record.summary.status) {
      this.setMemoryStatusLru({
        key: record.key,
        symbol: record.symbol,
        strategyId: record.strategyId,
        strategyVersion: record.strategyVersion,
        cachedAt: record.cachedAt,
        accessedAt: record.accessedAt,
        status: record.summary.status,
      });
    }
  }

  private setMemoryStatusLru(record: CachedStatusRecord): void {
    if (this.memoryStatuses.has(record.key)) {
      this.memoryStatuses.delete(record.key);
    }
    this.memoryStatuses.set(record.key, record);
    while (this.memoryStatuses.size > MEMORY_STATUS_MAX_ENTRIES) {
      const oldest = this.memoryStatuses.keys().next().value;
      if (oldest === undefined) break;
      this.memoryStatuses.delete(oldest);
    }
  }

  getMemoryStatus(
    symbol: string,
    strategyId: StrategyId,
    paramsKey: string
  ): CachedStatusRecord | null {
    const key = buildSummaryCacheKey(symbol, strategyId, paramsKey);
    const entry = this.memoryStatuses.get(key);
    if (!entry) return null;
    const expectedVer = STRATEGY_CACHE_VERSION[strategyId] ?? 1;
    if (
      entry.strategyVersion !== expectedVer ||
      !isCacheTimestampFresh(entry.cachedAt, this.now())
    ) {
      this.memoryStatuses.delete(key);
      return null;
    }
    this.memoryStatuses.delete(key);
    entry.accessedAt = this.now();
    this.memoryStatuses.set(key, entry);
    return entry;
  }

  putMemoryStatus(
    symbol: string,
    strategyId: StrategyId,
    paramsKey: string,
    status: NonNullable<WatchlistAssetStatSummary["status"]>,
    cachedAtMs?: number
  ): void {
    const nowMs = this.now();
    this.setMemoryStatusLru({
      key: buildSummaryCacheKey(symbol, strategyId, paramsKey),
      symbol: symbol.trim().toUpperCase(),
      strategyId,
      strategyVersion: STRATEGY_CACHE_VERSION[strategyId] ?? 1,
      cachedAt: cachedAtMs ?? nowMs,
      accessedAt: nowMs,
      status,
    });
  }

  getMemorySummary(
    symbol: string,
    strategyId: StrategyId,
    paramsKey: string
  ): CachedSummaryRecord | null {
    const key = buildSummaryCacheKey(symbol, strategyId, paramsKey);
    const entry = this.memorySummaries.get(key);
    if (!entry) return null;

    const expectedVer = STRATEGY_CACHE_VERSION[strategyId] ?? 1;
    if (
      entry.strategyVersion !== expectedVer ||
      !isCacheTimestampFresh(entry.cachedAt, this.now())
    ) {
      this.memorySummaries.delete(key);
      return null;
    }

    // Refresh recency for LRU eviction
    this.memorySummaries.delete(key);
    entry.accessedAt = this.now();
    this.memorySummaries.set(key, entry);
    return entry;
  }

  async getPersistedSummariesBatch(
    symbols: readonly string[],
    strategyId: StrategyId,
    paramsKey: string,
    options?: { retainSummaries?: boolean }
  ): Promise<Map<string, CachedSummaryRecord>> {
    const out = new Map<string, CachedSummaryRecord>();
    if (symbols.length === 0) return out;
    // Sidebar callers pass `retainSummaries: false` so heavy `dailySeries` summaries are not
    // promoted into the 600-entry summary LRU (only the lightweight status LRU is warmed).
    const retainSummaries = options?.retainSummaries ?? true;
    const expectedVer = STRATEGY_CACHE_VERSION[strategyId] ?? 1;
    const keys = symbols.map((sym) => buildSummaryCacheKey(sym, strategyId, paramsKey));
    const records = await this.storage.getSummaries(keys);
    const nowMs = this.now();

    for (const record of records.values()) {
      if (
        record.strategyVersion !== expectedVer ||
        !isCacheTimestampFresh(record.cachedAt, nowMs)
      ) {
        continue;
      }
      const touched = { ...record, accessedAt: nowMs };
      if (retainSummaries) {
        this.setMemoryLru(touched);
      } else if (record.summary.status) {
        this.setMemoryStatusLru({
          key: record.key,
          symbol: record.symbol,
          strategyId: record.strategyId,
          strategyVersion: record.strategyVersion,
          cachedAt: record.cachedAt,
          accessedAt: nowMs,
          status: record.summary.status,
        });
      }
      out.set(record.symbol.toUpperCase(), touched);
    }
    return out;
  }

  putSummaryMemoryAndPersist(
    symbol: string,
    strategyId: StrategyId,
    paramsKey: string,
    summary: WatchlistAssetStatSummary,
    cachedAtMs?: number
  ): void {
    // Never cache loading or failed summaries so Retry always re-fetches errors.
    if (summary.loading || summary.error) return;
    const nowMs = this.now();
    const record: CachedSummaryRecord = {
      key: buildSummaryCacheKey(symbol, strategyId, paramsKey),
      symbol: symbol.trim().toUpperCase(),
      strategyId,
      strategyVersion: STRATEGY_CACHE_VERSION[strategyId] ?? 1,
      cachedAt: cachedAtMs ?? nowMs,
      accessedAt: nowMs,
      summary,
    };
    this.setMemoryLru(record);
    void this.storage.putSummaries([record]);
  }

  async putSummariesBatch(
    entries: readonly {
      symbol: string;
      strategyId: StrategyId;
      paramsKey: string;
      summary: WatchlistAssetStatSummary;
      cachedAtMs?: number;
    }[]
  ): Promise<void> {
    const nowMs = this.now();
    const valid: CachedSummaryRecord[] = [];
    for (const item of entries) {
      if (item.summary.loading || item.summary.error) continue;
      const record: CachedSummaryRecord = {
        key: buildSummaryCacheKey(item.symbol, item.strategyId, item.paramsKey),
        symbol: item.symbol.trim().toUpperCase(),
        strategyId: item.strategyId,
        strategyVersion: STRATEGY_CACHE_VERSION[item.strategyId] ?? 1,
        cachedAt: item.cachedAtMs ?? nowMs,
        accessedAt: nowMs,
        summary: item.summary,
      };
      this.setMemoryLru(record);
      valid.push(record);
    }
    if (valid.length > 0) {
      await this.storage.putSummaries(valid);
    }
  }

  async getCandlesBatchWithMeta(
    symbols: readonly string[]
  ): Promise<Map<string, { response: CandlesResponse; cachedAtMs: number }>> {
    const out = new Map<string, { response: CandlesResponse; cachedAtMs: number }>();
    if (symbols.length === 0) return out;
    const raw = await this.storage.getCandles(symbols);
    const nowMs = this.now();
    for (const [sym, rec] of raw.entries()) {
      if (!isCacheTimestampFresh(rec.cachedAt, nowMs)) continue;
      out.set(sym, { response: candleRecordToResponse(rec), cachedAtMs: rec.cachedAt });
    }
    return out;
  }

  async getCandlesBatch(symbols: readonly string[]): Promise<Map<string, CandlesResponse>> {
    const withMeta = await this.getCandlesBatchWithMeta(symbols);
    const out = new Map<string, CandlesResponse>();
    for (const [sym, entry] of withMeta.entries()) {
      out.set(sym, entry.response);
    }
    return out;
  }

  async putCandle(response: CandlesResponse, cachedAtMs?: number): Promise<void> {
    if (!response.candles || response.candles.length === 0) return;
    await this.storage.putCandles([
      candlesResponseToRecord(response, cachedAtMs ?? this.now()),
    ]);
  }

  async putCandlesBatch(
    responses: readonly CandlesResponse[],
    cachedAtMs?: number
  ): Promise<void> {
    const ts = cachedAtMs ?? this.now();
    const records = responses
      .filter((r) => r.candles && r.candles.length > 0)
      .map((r) => candlesResponseToRecord(r, ts));
    if (records.length > 0) {
      await this.storage.putCandles(records);
    }
  }

  async invalidateSymbols(symbols: readonly string[]): Promise<void> {
    if (symbols.length === 0) return;
    const cleanSet = new Set(symbols.map((s) => s.trim().toUpperCase()).filter(Boolean));
    for (const [key, rec] of this.memorySummaries.entries()) {
      if (cleanSet.has(rec.symbol)) {
        this.memorySummaries.delete(key);
      }
    }
    for (const [key, rec] of this.memoryStatuses.entries()) {
      if (cleanSet.has(rec.symbol)) {
        this.memoryStatuses.delete(key);
      }
    }
    await this.storage.deleteSymbols(Array.from(cleanSet));
  }

  async clearAll(): Promise<void> {
    this.memorySummaries.clear();
    this.memoryStatuses.clear();
    for (const req of this.inflightBundles.values()) {
      req.controller.abort();
    }
    this.inflightBundles.clear();
    await this.storage.clearAll();
  }

  fetchBundleShared(
    scope: string,
    options?: { part?: number; refresh?: boolean; signal?: AbortSignal }
  ): Promise<CandleBundleResponse> {
    const callerSignal = options?.signal;
    if (callerSignal?.aborted) {
      return Promise.reject(new DOMException("Aborted", "AbortError"));
    }

    const cleanScope = scope.trim();
    const part = typeof options?.part === "number" && options.part > 0 ? options.part : 0;
    const inflightKey = `${cleanScope}|p${part}|${options?.refresh ? 1 : 0}`;
    let inflight = this.inflightBundles.get(inflightKey);
    if (!inflight) {
      const controller = new AbortController();
      const fetchOpts: { part?: number; refresh?: boolean; signal?: AbortSignal } = {
        refresh: options?.refresh,
        signal: controller.signal,
      };
      if (part > 0) {
        fetchOpts.part = part;
      }
      const promise = this.bundleFetcher(cleanScope, fetchOpts).finally(() => {
        const current = this.inflightBundles.get(inflightKey);
        if (current && current.promise === promise) {
          this.inflightBundles.delete(inflightKey);
        }
      });
      inflight = { promise, controller };
      this.inflightBundles.set(inflightKey, inflight);
    }

    if (!callerSignal) {
      return inflight.promise;
    }

    return new Promise<CandleBundleResponse>((resolve, reject) => {
      const onAbort = () => {
        reject(new DOMException("Aborted", "AbortError"));
      };
      if (callerSignal.aborted) {
        onAbort();
        return;
      }
      callerSignal.addEventListener("abort", onAbort, { once: true });
      inflight!.promise.then(
        (res) => {
          callerSignal.removeEventListener("abort", onAbort);
          resolve(res);
        },
        (err) => {
          callerSignal.removeEventListener("abort", onAbort);
          reject(err);
        }
      );
    });
  }

  /**
   * Fetches part 0 of a scope bundle and, if `total_parts > 1`, streams the remaining
   * parts with bounded concurrency (2) so large indices like US500 never hit Cloud Run's
   * 32 MiB HTTP/1.1 or 1Gi RAM limits.
   */
  async fetchBundleScopeParts(
    scope: string,
    onPart: (bundle: CandleBundleResponse) => Promise<void> | void,
    options?: { refresh?: boolean; signal?: AbortSignal; partConcurrency?: number }
  ): Promise<void> {
    const first = await this.fetchBundleShared(scope, {
      part: 0,
      refresh: options?.refresh,
      signal: options?.signal,
    });
    if (options?.signal?.aborted) return;
    await onPart(first);

    const totalParts = Math.max(1, first.total_parts ?? 1);
    if (totalParts <= 1 || options?.signal?.aborted) return;

    const remainingParts = Array.from({ length: totalParts - 1 }, (_, i) => i + 1);
    const workerCount = Math.min(options?.partConcurrency ?? 2, remainingParts.length);
    const errors: unknown[] = [];

    const runWorker = async () => {
      while (remainingParts.length > 0 && !options?.signal?.aborted) {
        const part = remainingParts.shift();
        if (part === undefined) break;
        try {
          const bundle = await this.fetchBundleShared(scope, {
            part,
            refresh: options?.refresh,
            signal: options?.signal,
          });
          if (options?.signal?.aborted) return;
          await onPart(bundle);
        } catch (err) {
          if (err instanceof DOMException && err.name === "AbortError") return;
          errors.push(err);
        }
      }
    };

    await Promise.allSettled(Array.from({ length: workerCount }, () => runWorker()));
    if (errors.length > 0 && !options?.signal?.aborted) {
      throw errors[0];
    }
  }
}

export function createStrategyCache(options: StrategyCacheOptions = {}): StrategyCacheManager {
  return new StrategyCacheManager(options);
}

export const strategyCache = new StrategyCacheManager();
