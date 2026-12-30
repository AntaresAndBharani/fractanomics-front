import type { RecentEntriesPayload } from "../types/entries";
import {
  STRATEGY_CACHE_DB_NAME,
  STRATEGY_CACHE_DB_VERSION,
} from "./strategyCache";

export const RECENT_ENTRIES_STORE_NAME = "recent_entries";
const MAX_RECENT_ENTRIES_RECORDS = 8;

export interface CachedRecentEntriesRecord {
  key: string;
  dataDay: string;
  cachedAt: number;
  payload: RecentEntriesPayload;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;
let disabled = false;

export function resetRecentEntriesCacheDbForTests(): void {
  dbPromise = null;
  disabled = false;
}

function openDb(): Promise<IDBDatabase | null> {
  if (disabled || typeof indexedDB === "undefined" || typeof indexedDB.open !== "function") {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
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
        if (!db.objectStoreNames.contains(RECENT_ENTRIES_STORE_NAME)) {
          const store = db.createObjectStore(RECENT_ENTRIES_STORE_NAME, { keyPath: "key" });
          store.createIndex("by_cached_at", "cachedAt", { unique: false });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        disabled = true;
        resolve(null);
      };
      req.onblocked = () => {
        resolve(null);
      };
    } catch {
      disabled = true;
      resolve(null);
    }
  });
  return dbPromise;
}

export async function readRecentEntriesCache(
  key: string
): Promise<CachedRecentEntriesRecord | null> {
  const db = await openDb();
  if (!db) return null;

  return new Promise<CachedRecentEntriesRecord | null>((resolve) => {
    try {
      const tx = db.transaction(RECENT_ENTRIES_STORE_NAME, "readonly");
      const store = tx.objectStore(RECENT_ENTRIES_STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => {
        const val = req.result as CachedRecentEntriesRecord | undefined;
        resolve(val && val.payload ? val : null);
      };
      req.onerror = () => resolve(null);
      tx.onerror = () => resolve(null);
      tx.onabort = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function writeRecentEntriesCache(
  record: CachedRecentEntriesRecord
): Promise<void> {
  const db = await openDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(RECENT_ENTRIES_STORE_NAME, "readwrite");
      const store = tx.objectStore(RECENT_ENTRIES_STORE_NAME);
      store.put(record);
      const countReq = store.count();
      countReq.onsuccess = () => {
        let toDelete = countReq.result - MAX_RECENT_ENTRIES_RECORDS;
        if (toDelete <= 0) return;
        const idx = store.index("by_cached_at");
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

export async function deleteRecentEntriesCache(key: string): Promise<void> {
  const db = await openDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(RECENT_ENTRIES_STORE_NAME, "readwrite");
      tx.objectStore(RECENT_ENTRIES_STORE_NAME).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}
