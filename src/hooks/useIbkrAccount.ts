import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ApiError,
  deleteIbkrConnection,
  fetchIbkrSnapshot,
  fetchIbkrStatus,
  importIbkrXml,
  saveIbkrConnection,
  syncIbkrAccount,
} from "../api/client";
import {
  IBKR_WATCHLIST_ID,
  IBKR_WATCHLIST_NAME,
  type IbkrAccountData,
  type IbkrConnectionStatus,
  type IbkrConnectionUpsertPayload,
  type IbkrHoldingSummary,
  type IbkrPosition,
  type IbkrPositionViewRow,
  type IbkrSnapshotDocument,
  type IbkrSyncResponse,
} from "../types/ibkr";
import type { InstrumentSummary } from "../types/market";
import type {
  CustomPortfolioInstrument,
  PortfolioWatchlist,
} from "../types/portfolio";

export const IBKR_LIVE_OVERLAY_KEY = "fractanomics.ibkr.liveOverlay";
export const IBKR_MASK_IDS_KEY = "fractanomics.ibkr.maskIds";

const DEFAULT_STATUS: IbkrConnectionStatus = {
  connected: false,
  has_snapshot: false,
  encryption_configured: false,
  token_hint: null,
  query_id: null,
  token_expires_at: null,
  token_expiring_soon: false,
  token_expired: false,
  last_synced_at: null,
  last_sync_source: null,
  last_sync_error: null,
  last_sync_error_code: null,
  account_ids: [],
};

function readBoolPref(key: string, fallback: boolean): boolean {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === "true") return true;
    if (raw === "false") return false;
  } catch {
    // Ignore storage errors
  }
  return fallback;
}

function writeBoolPref(key: string, value: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, value ? "true" : "false");
  } catch {
    // Ignore storage errors
  }
}

function isSyncResponse(
  result: IbkrConnectionStatus | IbkrSyncResponse
): result is IbkrSyncResponse {
  return "snapshot" in result && "status" in result;
}

export interface IbkrAccountValuation {
  account: IbkrAccountData;
  positions: IbkrPositionViewRow[];
  navBase: number;
  investedBase: number;
  cashBase: number;
  unrealizedBase: number | null;
  unrealizedPct: number | null;
  costBasisCoveredCount: number;
  missingCostBasisCount: number;
  realizedBase: number;
  intradayDeltaBase: number;
  liveMappedCount: number;
}

export function hasPositionCostBasis(pos: IbkrPosition): boolean {
  if (pos.cost_basis_available === false) return false;
  return Math.abs(pos.cost_basis_base) > 1e-9 || Math.abs(pos.avg_cost) > 1e-9;
}

export function normalizeCurrencyForParity(raw: string | null | undefined): string {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return "";
  if (trimmed === "GBp" || trimmed.toUpperCase() === "GBX") return "GBX";
  return trimmed.toUpperCase();
}

export function isQuoteCurrencyCompatible(
  posCurrency: string,
  quoteCurrency?: string | null
): boolean {
  const p = normalizeCurrencyForParity(posCurrency);
  const q = normalizeCurrencyForParity(quoteCurrency);
  if (!p || !q) return false;
  return p === q;
}

export function buildIbkrHoldingsBySymbol(
  snapshot: IbkrSnapshotDocument | null,
  liveOverlay: boolean,
  quotesBySymbol?: Readonly<Record<string, InstrumentSummary>>,
  preferredAccountId?: string | null
): Map<string, IbkrHoldingSummary> {
  interface Accumulator {
    symbol: string;
    valueBase: number;
    baseCurrency: string;
    costBasisAbs: number;
    unrealizedPnlBase: number;
    costBasisAvailable: boolean;
    quantity: number;
    nativeCostWeighted: number;
    absQty: number;
    avgCost: number;
    nativeCurrency: string;
    usingLive: boolean;
    accountIds: Set<string>;
  }

  const accMap = new Map<string, Accumulator>();
  const totalNavByCurrency = new Map<string, number>();
  if (!snapshot || snapshot.accounts.length === 0) {
    return new Map();
  }

  const orderedAccounts = preferredAccountId
    ? [
        ...snapshot.accounts.filter((a) => a.summary.account_id === preferredAccountId),
        ...snapshot.accounts.filter((a) => a.summary.account_id !== preferredAccountId),
      ]
    : snapshot.accounts;

  for (const acct of orderedAccounts) {
    const accountId = acct.summary.account_id;
    const baseCurrency = (acct.summary.base_currency || "USD").trim().toUpperCase() || "USD";
    let acctIntradayDeltaBase = 0;

    for (const pos of acct.positions) {
      const sym = pos.portal_symbol ? pos.portal_symbol.trim().toUpperCase() : "";
      const quote = pos.portal_symbol
        ? quotesBySymbol?.[pos.portal_symbol] ?? (sym ? quotesBySymbol?.[sym] : undefined)
        : undefined;
      const hasValidQuote =
        liveOverlay &&
        pos.mapped &&
        quote !== undefined &&
        Number.isFinite(quote.price) &&
        quote.price > 0;
      const canUseLive =
        hasValidQuote && isQuoteCurrencyCompatible(pos.currency, quote.currency);
      const mult = pos.multiplier || 1;
      const fx = pos.fx_rate_to_base || 1;
      const deltaBase = canUseLive
        ? pos.quantity * mult * (quote.price - pos.eod_price) * fx
        : 0;
      if (canUseLive) {
        acctIntradayDeltaBase += deltaBase;
      }

      if (!sym) continue;

      const valueBase = pos.position_value_base + deltaBase;
      const posHasCost = hasPositionCostBasis(pos);
      const posUnrealBase = posHasCost ? pos.unrealized_pnl_base + deltaBase : 0;
      const posCostAbs = posHasCost ? Math.abs(pos.cost_basis_base) : 0;
      const absQty = Math.abs(pos.quantity);
      const nativeCurrency = (pos.currency || baseCurrency).trim().toUpperCase() || baseCurrency;

      const existing = accMap.get(sym);
      if (!existing) {
        accMap.set(sym, {
          symbol: sym,
          valueBase,
          baseCurrency,
          costBasisAbs: posCostAbs,
          unrealizedPnlBase: posUnrealBase,
          costBasisAvailable: posHasCost,
          quantity: pos.quantity,
          nativeCostWeighted: posHasCost ? pos.avg_cost * absQty : 0,
          absQty,
          avgCost: posHasCost ? pos.avg_cost : 0,
          nativeCurrency,
          usingLive: canUseLive,
          accountIds: new Set([accountId]),
        });
        continue;
      }

      // Do not sum positions across accounts with incompatible base currencies.
      if (existing.baseCurrency !== baseCurrency) {
        continue;
      }

      existing.valueBase += valueBase;
      existing.costBasisAbs += posCostAbs;
      existing.unrealizedPnlBase += posUnrealBase;
      existing.costBasisAvailable = existing.costBasisAvailable && posHasCost;
      existing.quantity += pos.quantity;
      existing.usingLive = existing.usingLive || canUseLive;
      existing.accountIds.add(accountId);
      if (existing.nativeCurrency === nativeCurrency && posHasCost) {
        existing.nativeCostWeighted += pos.avg_cost * absQty;
        existing.absQty += absQty;
        existing.avgCost =
          existing.absQty > 1e-9 ? existing.nativeCostWeighted / existing.absQty : existing.avgCost;
      }
    }

    const acctNavBase = acct.summary.nav_base + (liveOverlay ? acctIntradayDeltaBase : 0);
    totalNavByCurrency.set(
      baseCurrency,
      (totalNavByCurrency.get(baseCurrency) ?? 0) + acctNavBase
    );
  }

  const result = new Map<string, IbkrHoldingSummary>();
  for (const [sym, acc] of accMap.entries()) {
    const unrealizedPnlBase = acc.costBasisAvailable ? acc.unrealizedPnlBase : null;
    const unrealizedPnlPct =
      acc.costBasisAvailable && acc.costBasisAbs > 1e-9
        ? (acc.unrealizedPnlBase / acc.costBasisAbs) * 100
        : null;
    const navDenom = totalNavByCurrency.get(acc.baseCurrency) ?? 0;
    const weightNavPct = navDenom > 0 ? (acc.valueBase / navDenom) * 100 : null;
    result.set(sym, {
      symbol: acc.symbol,
      valueBase: acc.valueBase,
      baseCurrency: acc.baseCurrency,
      quantity: acc.quantity,
      avgCost: acc.costBasisAvailable ? acc.avgCost : null,
      costBasisAvailable: acc.costBasisAvailable,
      nativeCurrency: acc.nativeCurrency,
      unrealizedPnlBase,
      unrealizedPnlPct,
      usingLive: acc.usingLive,
      accountCount: acc.accountIds.size,
      weightNavPct,
    });
  }
  return result;
}

export interface UseIbkrAccountResult {
  status: IbkrConnectionStatus;
  snapshot: IbkrSnapshotDocument | null;
  loading: boolean;
  syncing: boolean;
  error: string | null;
  errorCode: string | null;
  liveOverlay: boolean;
  maskIds: boolean;
  setLiveOverlay: (next: boolean) => void;
  setMaskIds: (next: boolean) => void;
  selectedAccountId: string | null;
  setSelectedAccountId: (id: string) => void;
  activeValuation: IbkrAccountValuation | null;
  ibkrHeldBySymbol: ReadonlyMap<string, IbkrPosition>;
  ibkrHoldingsBySymbol: ReadonlyMap<string, IbkrHoldingSummary>;
  ibkrHeldSymbols: string[];
  ibkrVirtualWatchlist: PortfolioWatchlist | null;
  ibkrCatalogInstruments: CustomPortfolioInstrument[];
  reload: () => Promise<void>;
  saveConnection: (
    payload: IbkrConnectionUpsertPayload
  ) => Promise<{ ok: boolean; error?: string; code?: string }>;
  disconnect: (
    deleteSnapshot?: boolean
  ) => Promise<{ ok: boolean; error?: string }>;
  syncNow: () => Promise<{ ok: boolean; error?: string; code?: string }>;
  uploadXml: (
    fileOrXml: File | string
  ) => Promise<{ ok: boolean; error?: string; code?: string }>;
  clearError: () => void;
}

export function useIbkrAccount(
  quotesBySymbol?: Readonly<Record<string, InstrumentSummary>>
): UseIbkrAccountResult {
  const [status, setStatus] = useState<IbkrConnectionStatus>(DEFAULT_STATUS);
  const [snapshot, setSnapshot] = useState<IbkrSnapshotDocument | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [syncing, setSyncing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [liveOverlay, setLiveOverlayState] = useState<boolean>(() =>
    readBoolPref(IBKR_LIVE_OVERLAY_KEY, true)
  );
  const [maskIds, setMaskIdsState] = useState<boolean>(() =>
    readBoolPref(IBKR_MASK_IDS_KEY, true)
  );
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);

  const setLiveOverlay = useCallback((next: boolean) => {
    setLiveOverlayState(next);
    writeBoolPref(IBKR_LIVE_OVERLAY_KEY, next);
  }, []);

  const setMaskIds = useCallback((next: boolean) => {
    setMaskIdsState(next);
    writeBoolPref(IBKR_MASK_IDS_KEY, next);
  }, []);

  const clearError = useCallback(() => {
    setError(null);
    setErrorCode(null);
  }, []);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const [nextStatus, nextSnapshot] = await Promise.all([
        fetchIbkrStatus(),
        fetchIbkrSnapshot().catch((err: unknown) => {
          if (err instanceof ApiError && err.status === 404) return null;
          throw err;
        }),
      ]);
      const validStatus =
        nextStatus && typeof nextStatus.connected === "boolean"
          ? nextStatus
          : DEFAULT_STATUS;
      const validSnapshot =
        nextSnapshot && Array.isArray(nextSnapshot.accounts)
          ? nextSnapshot
          : null;
      setStatus(validStatus);
      setSnapshot(validSnapshot);
      if (validStatus.last_sync_error) {
        setError(validStatus.last_sync_error);
        setErrorCode(validStatus.last_sync_error_code);
      } else {
        setError(null);
        setErrorCode(null);
      }
      if (validSnapshot && validSnapshot.accounts.length > 0) {
        setSelectedAccountId((prev) =>
          prev && validSnapshot.accounts.some((a) => a.summary.account_id === prev)
            ? prev
            : validSnapshot.accounts[0].summary.account_id
        );
      } else {
        setSelectedAccountId(null);
      }
    } catch (err) {
      // Never block Terminal / Entries if IBKR status fails to load
      if (err instanceof ApiError) {
        setError(err.message);
        setErrorCode(err.code ?? null);
      } else if (err instanceof Error) {
        setError(err.message);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const saveConnection = useCallback(
    async (payload: IbkrConnectionUpsertPayload) => {
      setSyncing(true);
      setError(null);
      setErrorCode(null);
      try {
        const res = await saveIbkrConnection(payload);
        if (isSyncResponse(res)) {
          setStatus(res.status);
          setSnapshot(res.snapshot);
          if (res.snapshot.accounts.length > 0) {
            setSelectedAccountId(res.snapshot.accounts[0].summary.account_id);
          }
        } else {
          setStatus(res);
        }
        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to save IBKR connection.";
        const code = err instanceof ApiError ? err.code : undefined;
        setError(msg);
        setErrorCode(code ?? null);
        return { ok: false, error: msg, code };
      } finally {
        setSyncing(false);
      }
    },
    []
  );

  const disconnect = useCallback(async (deleteSnapshot = false) => {
    setSyncing(true);
    setError(null);
    setErrorCode(null);
    try {
      const nextStatus = await deleteIbkrConnection(deleteSnapshot);
      setStatus(nextStatus);
      if (deleteSnapshot) {
        setSnapshot(null);
        setSelectedAccountId(null);
      }
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to disconnect IBKR account.";
      setError(msg);
      return { ok: false, error: msg };
    } finally {
      setSyncing(false);
    }
  }, []);

  const syncNow = useCallback(async () => {
    setSyncing(true);
    setError(null);
    setErrorCode(null);
    try {
      const res = await syncIbkrAccount();
      setStatus(res.status);
      setSnapshot(res.snapshot);
      if (res.snapshot.accounts.length > 0) {
        setSelectedAccountId((prev) =>
          prev && res.snapshot.accounts.some((a) => a.summary.account_id === prev)
            ? prev
            : res.snapshot.accounts[0].summary.account_id
        );
      }
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "IBKR sync failed.";
      const code = err instanceof ApiError ? err.code : undefined;
      setError(msg);
      setErrorCode(code ?? null);
      return { ok: false, error: msg, code };
    } finally {
      setSyncing(false);
    }
  }, []);

  const uploadXml = useCallback(async (fileOrXml: File | string) => {
    setSyncing(true);
    setError(null);
    setErrorCode(null);
    try {
      const res = await importIbkrXml(fileOrXml);
      setStatus(res.status);
      setSnapshot(res.snapshot);
      if (res.snapshot.accounts.length > 0) {
        setSelectedAccountId((prev) =>
          prev && res.snapshot.accounts.some((a) => a.summary.account_id === prev)
            ? prev
            : res.snapshot.accounts[0].summary.account_id
        );
      }
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to import Flex XML.";
      const code = err instanceof ApiError ? err.code : undefined;
      setError(msg);
      setErrorCode(code ?? null);
      return { ok: false, error: msg, code };
    } finally {
      setSyncing(false);
    }
  }, []);

  const activeAccount = useMemo(() => {
    if (!snapshot || snapshot.accounts.length === 0) return null;
    return (
      snapshot.accounts.find((a) => a.summary.account_id === selectedAccountId) ??
      snapshot.accounts[0]
    );
  }, [snapshot, selectedAccountId]);

  const activeValuation = useMemo<IbkrAccountValuation | null>(() => {
    if (!activeAccount) return null;
    let investedBase = 0;
    let unrealizedBaseSum = 0;
    let costTotalAbs = 0;
    let costBasisCoveredCount = 0;
    let missingCostBasisCount = 0;
    let intradayDeltaBase = 0;
    let liveMappedCount = 0;

    const rawPositions: Array<Omit<IbkrPositionViewRow, "weightNavPct">> =
      activeAccount.positions.map((pos) => {
        const normSym = pos.portal_symbol ? pos.portal_symbol.trim().toUpperCase() : "";
        const quote = pos.portal_symbol
          ? quotesBySymbol?.[pos.portal_symbol] ?? (normSym ? quotesBySymbol?.[normSym] : undefined)
          : undefined;
        const hasValidQuote =
          liveOverlay &&
          pos.mapped &&
          quote !== undefined &&
          Number.isFinite(quote.price) &&
          quote.price > 0;
        const currencyMatch =
          hasValidQuote && isQuoteCurrencyCompatible(pos.currency, quote.currency);
        const canUseLive = hasValidQuote && currencyMatch;
        const liveSkippedReason =
          hasValidQuote && !currencyMatch ? "currency_mismatch" : null;
        const liveQuoteCurrency =
          hasValidQuote && !currencyMatch ? (quote.currency || null) : null;
        const markPrice = canUseLive ? quote.price : pos.eod_price;
        const mult = pos.multiplier || 1;
        const fx = pos.fx_rate_to_base || 1;
        const deltaBase = canUseLive
          ? pos.quantity * mult * (markPrice - pos.eod_price) * fx
          : 0;
        const displayValueBase = pos.position_value_base + deltaBase;
        const costBasisAvailable = hasPositionCostBasis(pos);
        const displayUnrealizedBase = costBasisAvailable
          ? pos.unrealized_pnl_base + deltaBase
          : null;
        const displayUnrealizedPct = costBasisAvailable
          ? Math.abs(pos.cost_basis_base) > 1e-9
            ? (displayUnrealizedBase! / Math.abs(pos.cost_basis_base)) * 100
            : pos.unrealized_pnl_pct
          : null;

        investedBase += displayValueBase;
        if (costBasisAvailable && displayUnrealizedBase !== null) {
          unrealizedBaseSum += displayUnrealizedBase;
          costTotalAbs += Math.abs(pos.cost_basis_base);
          costBasisCoveredCount += 1;
        } else {
          missingCostBasisCount += 1;
        }
        intradayDeltaBase += deltaBase;
        if (canUseLive) liveMappedCount += 1;

        return {
          ...pos,
          markPrice,
          usingLive: canUseLive,
          liveSkippedReason,
          liveQuoteCurrency,
          costBasisAvailable,
          displayValueBase,
          displayUnrealizedBase,
          displayUnrealizedPct,
          intradayDeltaBase: deltaBase,
        };
      });

    const cashBase = activeAccount.summary.cash_base;
    const navBase =
      activeAccount.summary.nav_base + (liveOverlay ? intradayDeltaBase : 0);
    const positions: IbkrPositionViewRow[] = rawPositions.map((pos) => ({
      ...pos,
      weightNavPct: navBase > 0 ? (pos.displayValueBase / navBase) * 100 : null,
    }));
    const unrealizedBase = costBasisCoveredCount > 0 ? unrealizedBaseSum : null;
    const unrealizedPct =
      unrealizedBase !== null && costTotalAbs > 1e-9
        ? (unrealizedBase / costTotalAbs) * 100
        : null;

    return {
      account: activeAccount,
      positions,
      navBase,
      investedBase,
      cashBase,
      unrealizedBase,
      unrealizedPct,
      costBasisCoveredCount,
      missingCostBasisCount,
      realizedBase: activeAccount.summary.realized_pnl_base,
      intradayDeltaBase,
      liveMappedCount,
    };
  }, [activeAccount, liveOverlay, quotesBySymbol]);

  const { ibkrHeldBySymbol, ibkrHeldSymbols } = useMemo(() => {
    const map = new Map<string, IbkrPosition>();
    if (snapshot) {
      for (const acct of snapshot.accounts) {
        for (const pos of acct.positions) {
          if (pos.portal_symbol && !map.has(pos.portal_symbol)) {
            map.set(pos.portal_symbol, pos);
          }
        }
      }
    }
    return { ibkrHeldBySymbol: map, ibkrHeldSymbols: [...map.keys()] };
  }, [snapshot]);

  const ibkrHoldingsBySymbol = useMemo(
    () =>
      buildIbkrHoldingsBySymbol(
        snapshot,
        liveOverlay,
        quotesBySymbol,
        activeAccount?.summary.account_id ?? null
      ),
    [snapshot, liveOverlay, quotesBySymbol, activeAccount?.summary.account_id]
  );

  const ibkrVirtualWatchlist = useMemo<PortfolioWatchlist | null>(() => {
    if (ibkrHeldSymbols.length === 0) return null;
    return {
      id: IBKR_WATCHLIST_ID,
      name: IBKR_WATCHLIST_NAME,
      symbols: ibkrHeldSymbols,
      isDefault: false,
    };
  }, [ibkrHeldSymbols]);

  const ibkrCatalogInstruments = useMemo<CustomPortfolioInstrument[]>(() => {
    if (!snapshot) return [];
    return snapshot.resolved_instruments.map((item) => ({
      symbol: item.symbol,
      name: item.name,
      category: item.category,
      group: item.group,
      assetClass: item.asset_class,
      currency: item.currency,
      decimals: item.decimals,
      provider: item.provider,
      upstreamSymbol: item.upstream_symbol,
    }));
  }, [snapshot]);

  return {
    status,
    snapshot,
    loading,
    syncing,
    error,
    errorCode,
    liveOverlay,
    maskIds,
    setLiveOverlay,
    setMaskIds,
    selectedAccountId,
    setSelectedAccountId,
    activeValuation,
    ibkrHeldBySymbol,
    ibkrHoldingsBySymbol,
    ibkrHeldSymbols,
    ibkrVirtualWatchlist,
    ibkrCatalogInstruments,
    reload,
    saveConnection,
    disconnect,
    syncNow,
    uploadXml,
    clearError,
  };
}
