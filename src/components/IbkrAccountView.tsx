import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Landmark,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Upload,
  X,
} from "lucide-react";
import type { UseIbkrAccountResult } from "../hooks/useIbkrAccount";
import {
  maskIbkrAccountId,
  type IbkrConnectionUpsertPayload,
} from "../types/ibkr";
import type { ThemeMode } from "../types/market";
import {
  formatMoneyInCurrency,
  formatPrice,
  formatSignedPercent,
} from "../utils/format";
import { downloadIbkrTabCsv, type IbkrTabKey } from "../utils/ibkrCsv";
import { describeIbkrError } from "../utils/ibkrErrors";
import { IbkrConnectionModal } from "./IbkrConnectionModal";
import { IbkrNavChart } from "./IbkrNavChart";

interface IbkrAccountViewProps {
  theme: ThemeMode;
  ibkr: UseIbkrAccountResult;
  onInspectSymbol: (symbol: string) => void;
}

function formatSyncTimestamp(iso: string | null): string {
  if (!iso) return "Never";
  return iso.replace("T", " ").slice(0, 16) + " UTC";
}

export function IbkrAccountView({
  theme,
  ibkr,
  onInspectSymbol,
}: IbkrAccountViewProps) {
  const [activeTab, setActiveTab] = useState<IbkrTabKey>("positions");
  const [tradeSymbolFilter, setTradeSymbolFilter] = useState<string>("ALL");
  const [modalOpen, setModalOpen] = useState(false);
  const [modalTab, setModalTab] = useState<"flex" | "xml">("flex");

  const {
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
    syncNow,
    clearError,
  } = ibkr;

  const openModal = (targetTab: "flex" | "xml") => {
    setModalTab(targetTab);
    setModalOpen(true);
  };

  const renderSyncErrorBanner = (hasSnapshot: boolean) => {
    if (!error) return null;
    const meta = describeIbkrError(errorCode, error);
    const isWarning = meta.tone === "warning";
    const containerClasses = isWarning
      ? "rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 flex flex-wrap items-start justify-between gap-3 text-xs text-amber-900 dark:text-amber-200"
      : "rounded-xl border border-rose-500/40 bg-rose-500/10 p-3.5 flex flex-wrap items-start justify-between gap-3 text-xs text-rose-700 dark:text-rose-300";
    const badgeClasses = isWarning
      ? "px-1.5 py-0.5 rounded border border-amber-500/30 bg-amber-500/10 font-mono text-[10px]"
      : "px-1.5 py-0.5 rounded border border-rose-500/30 bg-rose-500/10 font-mono text-[10px]";
    const primaryBtnClasses = isWarning
      ? "px-3 py-1.5 rounded-lg bg-amber-600 text-white font-medium hover:bg-amber-500 disabled:opacity-60 inline-flex items-center gap-1.5"
      : "px-3 py-1.5 rounded-lg bg-rose-600 text-white font-medium hover:bg-rose-500";
    const secondaryBtnClasses = isWarning
      ? "px-3 py-1.5 rounded-lg border border-amber-500/40 font-medium hover:bg-amber-500/10"
      : "px-3 py-1.5 rounded-lg border border-rose-500/40 font-medium hover:bg-rose-500/10";
    const dismissBtnClasses = isWarning
      ? "p-1.5 rounded-lg hover:bg-amber-500/15"
      : "p-1.5 rounded-lg hover:bg-rose-500/15";

    return (
      <div role="alert" className={containerClasses}>
        <div className="flex items-start gap-2 min-w-0 flex-1">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">{meta.title}</span>
              {errorCode && <span className={badgeClasses}>{errorCode}</span>}
            </div>
            <p>
              {meta.description}
              {hasSnapshot && snapshot ? (
                <>
                  {" "}
                  Showing last successful snapshot from{" "}
                  <span className="font-mono">{formatSyncTimestamp(snapshot.synced_at)}</span>.
                </>
              ) : null}
            </p>
            {meta.hint && <p className="opacity-90">{meta.hint}</p>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {meta.primaryAction === "retry" && status.connected ? (
            <button
              type="button"
              disabled={syncing}
              onClick={() => void syncNow()}
              className={primaryBtnClasses}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? "animate-spin" : ""}`} />
              <span>{syncing ? "Syncing…" : "Retry Sync"}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => openModal("flex")}
              className={primaryBtnClasses}
            >
              {meta.primaryAction === "token" ? "Update Flex Token" : "Connect Flex API"}
            </button>
          )}
          <button
            type="button"
            onClick={() => openModal("xml")}
            className={secondaryBtnClasses}
          >
            Upload XML Fallback
          </button>
          <button
            type="button"
            onClick={clearError}
            aria-label="Dismiss error"
            title="Dismiss"
            className={dismissBtnClasses}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  };

  const tradeSymbols = useMemo(() => {
    if (!activeValuation) return [];
    const set = new Set<string>();
    for (const tr of activeValuation.account.trades) {
      set.add(tr.portal_symbol ?? tr.ibkr_symbol);
    }
    return [...set].sort();
  }, [activeValuation]);

  const filteredTrades = useMemo(() => {
    if (!activeValuation) return [];
    if (tradeSymbolFilter === "ALL") return activeValuation.account.trades;
    return activeValuation.account.trades.filter(
      (tr) => (tr.portal_symbol ?? tr.ibkr_symbol) === tradeSymbolFilter
    );
  }, [activeValuation, tradeSymbolFilter]);

  const handleSaveConnection = async (payload: IbkrConnectionUpsertPayload) => {
    return ibkr.saveConnection(payload);
  };

  const modalNode = (
    <IbkrConnectionModal
      open={modalOpen}
      initialTab={modalTab}
      status={status}
      syncing={syncing}
      onClose={() => setModalOpen(false)}
      onSaveConnection={handleSaveConnection}
      onDisconnect={ibkr.disconnect}
      onUploadXml={ibkr.uploadXml}
    />
  );

  // Initial loading skeleton when no snapshot is loaded yet
  if (loading && !snapshot) {
    return (
      <section
        aria-label="IBKR Account"
        data-testid="ibkr-account-view"
        className="space-y-4"
      >
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131b2b] p-4 flex items-center gap-3 text-xs text-slate-600 dark:text-slate-300">
          <Loader2 className="w-4 h-4 animate-spin text-blue-600 dark:text-blue-400" />
          <span>Loading IBKR account status and snapshot…</span>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          {Array.from({ length: 5 }).map((_, idx) => (
            <div
              key={idx}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131b2b] p-4 space-y-2 animate-pulse"
            >
              <div className="h-3 w-20 rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-6 w-28 rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-3 w-24 rounded bg-slate-200 dark:bg-slate-800" />
            </div>
          ))}
        </div>
        {modalNode}
      </section>
    );
  }

  // Empty onboarding state (no synced snapshot yet)
  if (!snapshot || !activeValuation) {
    return (
      <section
        aria-label="IBKR Account"
        data-testid="ibkr-account-view"
        className="space-y-4"
      >
        {renderSyncErrorBanner(false)}

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131b2b] p-5 sm:p-8 space-y-6">
          <div className="max-w-2xl space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
                <Landmark className="w-4 h-4" />
              </div>
              <span className="px-2.5 py-0.5 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] font-mono text-[11px] text-slate-600 dark:text-slate-300">
                Read-Only • Flex Web Service v3 • Cloud-to-Cloud
              </span>
            </div>
            <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Connect your Interactive Brokers account
            </h1>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              View real IBKR positions, multi-currency cash balances, executed trades,
              dividends, and your NAV equity curve right alongside Fractanomics charts.
              No local TWS or IB Gateway daemon is required—your simulated Norm200
              Portfolio stays completely separate.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-xl border border-blue-500/50 bg-slate-50 dark:bg-[#0b0f17] p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    Automated Flex Web Service
                  </h2>
                  <span className="px-2 py-0.5 rounded-full bg-blue-600 text-white text-[10px] font-semibold">
                    Recommended
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Paste a read-only Flex Token and Activity Flex Query ID from IBKR Client
                  Portal. Refresh on demand in one click with token-expiry reminders.
                </p>
                <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-400">
                  <li className="flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    Read-only reporting scope (cannot place orders)
                  </li>
                  <li className="flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    Encrypted at rest in isolated private storage
                  </li>
                  <li className="flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    Auto-maintains your &ldquo;IBKR Holdings&rdquo; watchlist
                  </li>
                </ul>
              </div>
              <button
                type="button"
                data-testid="ibkr-open-flex-setup"
                onClick={() => openModal("flex")}
                className="w-full py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-colors"
              >
                {status.connected ? "Manage Flex Connection" : "Set Up Flex Connection"}
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2.5">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Upload className="w-4 h-4 text-slate-600 dark:text-slate-300" />
                  Manual Flex XML Upload
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Prefer not to save a token? Export an Activity Flex Query XML from IBKR
                  Client Portal and upload it whenever you want to refresh your view.
                </p>
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => openModal("xml")}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") openModal("xml");
                  }}
                  className="rounded-lg border-2 border-dashed border-slate-300 dark:border-slate-700 p-4 text-center cursor-pointer hover:border-blue-500/60 transition-colors space-y-1"
                >
                  <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
                    Drop Activity Flex XML here
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Max 10 MiB • Zero credentials stored
                  </div>
                </div>
              </div>
              <button
                type="button"
                data-testid="ibkr-open-xml-upload"
                onClick={() => openModal("xml")}
                className="w-full py-2.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#131b2b] hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-semibold transition-colors"
              >
                Upload Flex XML File
              </button>
            </div>
          </div>
        </div>
        {modalNode}
      </section>
    );
  }

  const {
    account,
    positions,
    navBase,
    investedBase,
    cashBase,
    unrealizedBase,
    unrealizedPct,
    costBasisCoveredCount,
    missingCostBasisCount,
    realizedBase,
    intradayDeltaBase,
    liveMappedCount,
  } = activeValuation;
  const baseCur = account.summary.base_currency;
  const displayAcctId = maskIbkrAccountId(account.summary.account_id, maskIds);
  const tabs: Array<{ id: IbkrTabKey; label: string }> = [
    { id: "positions", label: `Positions (${positions.length})` },
    { id: "trades", label: `Trades (${account.trades.length})` },
    { id: "cash", label: `Cash & FX (${account.cash_balances.length})` },
    { id: "flows", label: `Dividends & Flows (${account.cash_flows.length})` },
  ];

  return (
    <section
      aria-label="IBKR Account"
      data-testid="ibkr-account-view"
      className="min-w-0 space-y-4"
    >
      {/* Syncing banner */}
      {syncing && (
        <div className="rounded-xl border border-blue-500/40 bg-blue-500/10 px-4 py-2.5 flex items-center gap-2.5 text-xs text-blue-800 dark:text-blue-200">
          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
          <span>Syncing with IBKR Flex Web Service…</span>
        </div>
      )}

      {/* Token expiry warning */}
      {(status.token_expired || status.token_expiring_soon) && (
        <div
          role="alert"
          className={`rounded-xl border p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs ${
            status.token_expired
              ? "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300"
              : "border-amber-500/50 bg-amber-500/15 text-amber-900 dark:text-amber-200"
          }`}
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <strong>
                {status.token_expired
                  ? "IBKR Flex Token Expired:"
                  : "IBKR Flex Token Expiring Soon:"}
              </strong>{" "}
              {status.token_expires_at
                ? `Configured expiry date is ${status.token_expires_at}.`
                : "Generate a fresh token in IBKR Client Portal."}
            </div>
          </div>
          <button
            type="button"
            onClick={() => openModal("flex")}
            className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-medium"
          >
            Renew Token
          </button>
        </div>
      )}

      {/* Sync error banner (preserving last snapshot below) */}
      {renderSyncErrorBanner(true)}

      {/* Missing cost basis guidance banner */}
      {missingCostBasisCount > 0 && (
        <div
          role="status"
          data-testid="ibkr-missing-cost-basis-banner"
          className="rounded-xl border border-amber-500/50 bg-amber-500/15 p-3.5 flex flex-wrap items-start justify-between gap-3 text-xs text-amber-900 dark:text-amber-200"
        >
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="space-y-1.5 min-w-0">
              <div className="font-semibold">
                {missingCostBasisCount >= positions.length
                  ? "Cost basis is missing from your IBKR Flex statement — Unrealized P&L is hidden"
                  : `Cost basis is missing for ${missingCostBasisCount} of ${positions.length} open positions`}
              </div>
              <p className="leading-relaxed">
                Avg Cost and Unrealized P&amp;L show{" "}
                <span className="font-mono font-semibold">—</span> instead of misleading
                gains when cost-basis fields are not exported. In{" "}
                <strong>IBKR Client Portal &rarr; Performance &amp; Reports &rarr; Flex Queries</strong>,
                edit your Activity Flex Query and enable:
              </p>
              <div className="flex flex-wrap gap-1.5 font-mono text-[11px]">
                <span className="px-2 py-0.5 rounded border border-amber-500/40 bg-white/60 dark:bg-[#0b0f17]/60">
                  Open Positions: Cost Basis Price
                </span>
                <span className="px-2 py-0.5 rounded border border-amber-500/40 bg-white/60 dark:bg-[#0b0f17]/60">
                  Cost Basis Money
                </span>
                <span className="px-2 py-0.5 rounded border border-amber-500/40 bg-white/60 dark:bg-[#0b0f17]/60">
                  Open Price
                </span>
                <span className="px-2 py-0.5 rounded border border-amber-500/40 bg-white/60 dark:bg-[#0b0f17]/60">
                  FIFO Unrealized PNL
                </span>
                <span className="px-2 py-0.5 rounded border border-amber-500/40 bg-white/60 dark:bg-[#0b0f17]/60">
                  Account Information (Currency)
                </span>
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {status.connected && (
              <button
                type="button"
                disabled={syncing}
                onClick={() => void ibkr.syncNow()}
                className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold disabled:opacity-50"
              >
                Sync Now
              </button>
            )}
            <button
              type="button"
              onClick={() => openModal("flex")}
              className="px-3 py-1.5 rounded-lg border border-amber-600/40 bg-white/70 dark:bg-[#0b0f17]/70 hover:bg-white dark:hover:bg-[#0b0f17] font-medium"
            >
              Open Flex Setup
            </button>
          </div>
        </div>
      )}

      {/* Top Toolbar */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131b2b] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shrink-0">
            <Landmark className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                IBKR Account
              </h1>
              {snapshot.accounts.length > 1 ? (
                <select
                  aria-label="Select IBKR account"
                  value={selectedAccountId ?? account.summary.account_id}
                  onChange={(e) => setSelectedAccountId(e.target.value)}
                  className="px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] font-mono text-xs text-slate-800 dark:text-slate-100"
                >
                  {snapshot.accounts.map((a) => (
                    <option key={a.summary.account_id} value={a.summary.account_id}>
                      {maskIbkrAccountId(a.summary.account_id, maskIds)}
                      {a.summary.account_alias ? ` (${a.summary.account_alias})` : ""}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="px-2 py-0.5 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] font-mono text-[11px] text-slate-700 dark:text-slate-300">
                  {displayAcctId} • {baseCur} Base
                </span>
              )}
              <button
                type="button"
                onClick={() => setMaskIds(!maskIds)}
                aria-label={maskIds ? "Show full account ID" : "Mask account ID"}
                title={maskIds ? "Show full account ID" : "Mask account ID"}
                className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                {maskIds ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                data-testid="ibkr-live-toggle"
                aria-pressed={liveOverlay}
                title="Toggle live intraday quote overlay (requires matching quote currency)"
                onClick={() => setLiveOverlay(!liveOverlay)}
                className={`px-2 py-0.5 rounded-full border font-mono text-[10px] font-semibold transition-colors ${
                  liveOverlay
                    ? "border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300"
                    : "border-slate-300 dark:border-slate-600 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                }`}
              >
                {liveOverlay ? "LIVE OVERLAY" : "IBKR EOD ONLY"}
              </button>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Flex EOD as of{" "}
              <span className="font-mono text-slate-700 dark:text-slate-200">
                {account.summary.report_date ?? snapshot.statement_to ?? "—"}
              </span>{" "}
              • Last synced{" "}
              <span className="font-mono">{formatSyncTimestamp(snapshot.synced_at)}</span>{" "}
              • {account.summary.mapped_positions_count} of {positions.length} mapped
              {liveOverlay && liveMappedCount > 0 ? ` (${liveMappedCount} live)` : ""}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {status.connected && (
            <button
              type="button"
              disabled={syncing}
              onClick={() => void ibkr.syncNow()}
              className="min-h-[36px] px-3 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center gap-1.5 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? "animate-spin" : ""}`} />
              <span>Sync Now</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => openModal("xml")}
            className="min-h-[36px] px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5"
          >
            <Upload className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Upload XML</span>
          </button>
          <button
            type="button"
            onClick={() => openModal("flex")}
            className="min-h-[36px] px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Connection</span>
          </button>
          <button
            type="button"
            onClick={() =>
              downloadIbkrTabCsv(activeTab, displayAcctId, baseCur, {
                positions,
                trades: filteredTrades,
                cashBalances: account.cash_balances,
                cashFlows: account.cash_flows,
              })
            }
            className="min-h-[36px] px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Export CSV</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 xl:grid-cols-5 gap-2.5 sm:gap-3">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131b2b] p-3.5 space-y-1">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Net Asset Value (NAV)
          </div>
          <div className="text-base sm:text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {formatMoneyInCurrency(navBase, baseCur, { decimals: 2 })}
          </div>
          <div
            className={`text-[11px] font-mono tabular-nums ${
              !liveOverlay || liveMappedCount === 0
                ? "text-slate-500 dark:text-slate-400"
                : intradayDeltaBase >= 0
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-rose-600 dark:text-rose-400"
            }`}
          >
            {liveOverlay && liveMappedCount > 0
              ? `${formatMoneyInCurrency(intradayDeltaBase, baseCur, { signed: true, decimals: 2 })} vs EOD`
              : "Official IBKR EOD"}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131b2b] p-3.5 space-y-1">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Invested Positions
          </div>
          <div className="text-base sm:text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {formatMoneyInCurrency(investedBase, baseCur, { decimals: 2 })}
          </div>
          <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {navBase > 0 ? `${((investedBase / navBase) * 100).toFixed(1)}% of NAV` : "—"}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131b2b] p-3.5 space-y-1">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Cash Balance ({account.cash_balances.length} FX)
          </div>
          <div className="text-base sm:text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {formatMoneyInCurrency(cashBase, baseCur, { decimals: 2 })}
          </div>
          <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {navBase > 0 ? `${((cashBase / navBase) * 100).toFixed(1)}% of NAV` : "—"}
          </div>
        </div>

        <div
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131b2b] p-3.5 space-y-1"
          data-testid="ibkr-kpi-unrealized"
        >
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Unrealized P&amp;L
          </div>
          {unrealizedBase === null ? (
            <>
              <div className="text-base sm:text-lg font-bold font-mono tabular-nums text-slate-400 dark:text-slate-500">
                —
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Cost basis missing in Flex XML
              </div>
            </>
          ) : (
            <>
              <div
                className={`text-base sm:text-lg font-bold font-mono tabular-nums ${
                  unrealizedBase >= 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-rose-600 dark:text-rose-400"
                }`}
              >
                {formatMoneyInCurrency(unrealizedBase, baseCur, { signed: true, decimals: 2 })}
              </div>
              <div
                className={`text-[11px] font-mono tabular-nums ${
                  unrealizedBase >= 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-rose-600 dark:text-rose-400"
                }`}
              >
                {unrealizedPct !== null ? formatSignedPercent(unrealizedPct) : "—"} on cost
                {missingCostBasisCount > 0
                  ? ` (${costBasisCoveredCount} of ${positions.length} with cost)`
                  : ""}
              </div>
            </>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131b2b] p-3.5 space-y-1 col-span-2 xl:col-span-1">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Realized P&amp;L (Statement)
          </div>
          <div
            className={`text-base sm:text-lg font-bold font-mono tabular-nums ${
              realizedBase >= 0
                ? "text-emerald-600 dark:text-emerald-400"
                : "text-rose-600 dark:text-rose-400"
            }`}
          >
            {formatMoneyInCurrency(realizedBase, baseCur, { signed: true, decimals: 2 })}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {account.trades.length} trade(s) in statement
          </div>
        </div>
      </div>

      {/* NAV Equity Curve */}
      <IbkrNavChart
        theme={theme}
        baseCurrency={baseCur}
        history={account.nav_history}
      />

      {/* 4-Tab Ledger */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131b2b] overflow-hidden">
        <div className="px-3 pt-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div
            role="tablist"
            aria-label="IBKR account sections"
            className="flex items-center gap-1 overflow-x-auto whitespace-nowrap"
          >
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={activeTab === t.id}
                onClick={() => setActiveTab(t.id)}
                className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors ${
                  activeTab === t.id
                    ? "border-blue-600 text-slate-900 dark:text-slate-100 font-semibold"
                    : "border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {activeTab === "trades" && tradeSymbols.length > 0 && (
            <select
              aria-label="Filter trades by symbol"
              value={tradeSymbolFilter}
              onChange={(e) => setTradeSymbolFilter(e.target.value)}
              className="mb-1.5 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] text-xs font-mono text-slate-700 dark:text-slate-200"
            >
              <option value="ALL">All Symbols</option>
              {tradeSymbols.map((sym) => (
                <option key={sym} value={sym}>
                  {sym}
                </option>
              ))}
            </select>
          )}
        </div>

        {activeTab === "positions" && (
          <div className="overflow-x-auto">
            {positions.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No open positions found in this Flex statement.
              </div>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                    <th scope="col" className="py-2.5 px-3 font-medium">Instrument</th>
                    <th scope="col" className="py-2.5 px-3 font-medium text-right">Qty</th>
                    <th scope="col" className="py-2.5 px-3 font-medium text-right">Avg Cost</th>
                    <th scope="col" className="py-2.5 px-3 font-medium text-right">
                      {liveOverlay ? "Mark Price" : "IBKR EOD"}
                    </th>
                    <th scope="col" className="py-2.5 px-3 font-medium text-right">
                      Value ({baseCur})
                    </th>
                    <th
                      scope="col"
                      className="py-2.5 px-3 font-medium text-right"
                      title="Position value as a percentage of total account NAV (positions + cash)"
                    >
                      Weight
                    </th>
                    <th scope="col" className="py-2.5 px-3 font-medium text-right">
                      Unrealized P&amp;L ({baseCur})
                    </th>
                    <th scope="col" className="py-2.5 px-3 font-medium text-right">Chart</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {positions.map((pos, idx) => {
                    const hasCost = pos.costBasisAvailable && pos.displayUnrealizedBase !== null;
                    const positive = hasCost && (pos.displayUnrealizedBase ?? 0) >= 0;
                    const displaySym = pos.portal_symbol ?? pos.ibkr_symbol;
                    const w = pos.weightNavPct;
                    const hasWeight = w !== null && Number.isFinite(w);
                    const barWidth = hasWeight ? Math.min(100, Math.abs(w)) : 0;
                    const isShort = hasWeight && w < 0;
                    const weightTitle = hasWeight
                      ? `${w.toFixed(2)}% of ${formatMoneyInCurrency(navBase, baseCur, { decimals: 2 })} NAV`
                      : "Weight unavailable (NAV ≤ 0)";
                    const badgeTitle =
                      pos.liveSkippedReason === "currency_mismatch"
                        ? `Live quote currency (${pos.liveQuoteCurrency ?? "unknown"}) differs from IBKR holding currency (${pos.currency}) — showing official IBKR EOD price.`
                        : pos.usingLive
                          ? "Live intraday quote"
                          : "Official IBKR EOD price";
                    return (
                      <tr
                        key={`${pos.account_id}-${pos.conid || pos.ibkr_symbol}-${idx}`}
                        className="hover:bg-slate-50 dark:hover:bg-[#0b0f17]/60"
                      >
                        <td className="py-2.5 px-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                              {displaySym}
                            </span>
                            <span className="px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                              {pos.currency}
                            </span>
                            <span
                              title={badgeTitle}
                              className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-semibold ${
                                pos.usingLive
                                  ? "bg-blue-500/10 text-blue-700 dark:text-blue-300"
                                  : "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400"
                              }`}
                            >
                              {pos.usingLive ? "LIVE" : "EOD"}
                            </span>
                            {!pos.mapped && (
                              <span className="px-1.5 py-0.5 rounded border border-amber-500/50 text-amber-700 dark:text-amber-300 font-mono text-[10px]">
                                IBKR-only
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[260px]">
                            {pos.description || pos.ibkr_symbol}
                            {pos.listing_exchange ? ` • ${pos.listing_exchange}` : ""}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-200">
                          {formatPrice(pos.quantity, Number.isInteger(pos.quantity) ? 0 : 4)}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-mono tabular-nums ${
                            hasCost
                              ? "text-slate-600 dark:text-slate-300"
                              : "text-slate-400 dark:text-slate-500"
                          }`}
                          title={hasCost ? undefined : "Cost basis not included in IBKR Flex XML"}
                        >
                          {hasCost
                            ? formatMoneyInCurrency(pos.avg_cost, pos.currency, { decimals: 2 })
                            : "—"}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800 dark:text-slate-100">
                          {formatMoneyInCurrency(pos.markPrice, pos.currency, { decimals: 2 })}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                          {formatMoneyInCurrency(pos.displayValueBase, baseCur, {
                            decimals: 2,
                          })}
                        </td>
                        <td
                          className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap"
                          title={weightTitle}
                          data-testid={`ibkr-position-weight-${displaySym}`}
                        >
                          <div className="inline-flex flex-col items-end gap-1 min-w-[56px]">
                            <span
                              className={
                                !hasWeight
                                  ? "text-slate-400"
                                  : isShort
                                    ? "font-medium text-rose-600 dark:text-rose-400"
                                    : "font-medium text-indigo-700 dark:text-indigo-300"
                              }
                            >
                              {hasWeight ? `${w.toFixed(1)}%` : "—"}
                            </span>
                            <div
                              className="w-14 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"
                              aria-hidden="true"
                            >
                              <div
                                className={`h-full rounded-full ${
                                  isShort
                                    ? "bg-rose-500/80 dark:bg-rose-400/80"
                                    : "bg-indigo-500/80 dark:bg-indigo-400/80"
                                }`}
                                style={{ width: `${barWidth.toFixed(1)}%` }}
                              />
                            </div>
                          </div>
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-mono tabular-nums ${
                            !hasCost
                              ? "text-slate-400 dark:text-slate-500"
                              : positive
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-rose-600 dark:text-rose-400"
                          }`}
                          title={hasCost ? undefined : "Unavailable without cost basis in Flex XML"}
                        >
                          {hasCost ? (
                            <>
                              <div>
                                {formatMoneyInCurrency(pos.displayUnrealizedBase!, baseCur, {
                                  signed: true,
                                  decimals: 2,
                                })}
                              </div>
                              <div className="text-[11px]">
                                {pos.displayUnrealizedPct !== null
                                  ? formatSignedPercent(pos.displayUnrealizedPct)
                                  : "—"}
                              </div>
                            </>
                          ) : (
                            <div>—</div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {pos.mapped && pos.portal_symbol ? (
                            <button
                              type="button"
                              onClick={() => onInspectSymbol(pos.portal_symbol!)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] text-slate-700 dark:text-slate-200 hover:border-blue-500 text-xs font-medium"
                            >
                              <span>Chart</span>
                              <ArrowUpRight className="w-3 h-3" />
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-400">No feed</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {activeTab === "trades" && (
          <div className="overflow-x-auto">
            {filteredTrades.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No executed trades found in this Flex statement.
              </div>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-3 font-medium">Date (UTC)</th>
                    <th className="py-2.5 px-3 font-medium">Symbol</th>
                    <th className="py-2.5 px-3 font-medium">Side</th>
                    <th className="py-2.5 px-3 font-medium text-right">Qty</th>
                    <th className="py-2.5 px-3 font-medium text-right">Price</th>
                    <th className="py-2.5 px-3 font-medium text-right">Commission</th>
                    <th className="py-2.5 px-3 font-medium text-right">
                      Realized P&amp;L ({baseCur})
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {filteredTrades.map((tr) => {
                    const displaySym = tr.portal_symbol ?? tr.ibkr_symbol;
                    return (
                      <tr
                        key={tr.trade_id}
                        className="hover:bg-slate-50 dark:hover:bg-[#0b0f17]/60"
                      >
                        <td className="py-2.5 px-3 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {tr.date_time}
                        </td>
                        <td className="py-2.5 px-3">
                          {tr.mapped && tr.portal_symbol ? (
                            <button
                              type="button"
                              onClick={() => onInspectSymbol(tr.portal_symbol!)}
                              className="font-mono font-semibold text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
                            >
                              {displaySym}
                              <ArrowUpRight className="w-3 h-3" />
                            </button>
                          ) : (
                            <span className="font-mono font-semibold text-slate-800 dark:text-slate-100">
                              {displaySym}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`px-2 py-0.5 rounded font-mono text-[10px] font-semibold border ${
                              tr.side === "BUY"
                                ? "border-emerald-500/40 text-emerald-700 dark:text-emerald-300 bg-emerald-500/10"
                                : tr.side === "SELL"
                                  ? "border-rose-500/40 text-rose-700 dark:text-rose-300 bg-rose-500/10"
                                  : "border-slate-300 dark:border-slate-600 text-slate-600 dark:text-slate-300"
                            }`}
                          >
                            {tr.side}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {formatPrice(tr.quantity, Number.isInteger(tr.quantity) ? 0 : 4)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {formatMoneyInCurrency(tr.trade_price, tr.currency, { decimals: 2 })}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {formatMoneyInCurrency(tr.commission, tr.currency, { decimals: 2 })}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-mono tabular-nums ${
                            tr.realized_pnl_base > 0
                              ? "text-emerald-600 dark:text-emerald-400"
                              : tr.realized_pnl_base < 0
                                ? "text-rose-600 dark:text-rose-400"
                                : "text-slate-400"
                          }`}
                        >
                          {Math.abs(tr.realized_pnl_base) < 1e-6
                            ? "—"
                            : formatMoneyInCurrency(tr.realized_pnl_base, baseCur, {
                                signed: true,
                                decimals: 2,
                              })}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {activeTab === "cash" && (
          <div className="overflow-x-auto">
            {account.cash_balances.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No cash balances found in this Flex statement.
              </div>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-3 font-medium">Currency</th>
                    <th className="py-2.5 px-3 font-medium text-right">Ending Balance</th>
                    <th className="py-2.5 px-3 font-medium text-right">
                      FX Rate to {baseCur}
                    </th>
                    <th className="py-2.5 px-3 font-medium text-right">
                      Base Value ({baseCur})
                    </th>
                    <th className="py-2.5 px-3 font-medium text-right">YTD Interest</th>
                    <th className="py-2.5 px-3 font-medium text-right">YTD Dividends</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {account.cash_balances.map((cb) => (
                    <tr
                      key={`${cb.account_id}-${cb.currency}`}
                      className="hover:bg-slate-50 dark:hover:bg-[#0b0f17]/60"
                    >
                      <td className="py-2.5 px-3 font-mono font-semibold text-slate-900 dark:text-slate-100">
                        {cb.currency}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {formatMoneyInCurrency(cb.ending_cash, cb.currency, { decimals: 2 })}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {cb.fx_rate_to_base.toFixed(4)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                        {formatMoneyInCurrency(cb.base_value, baseCur, { decimals: 2 })}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                        {Math.abs(cb.interest_ytd) < 1e-6
                          ? "—"
                          : formatMoneyInCurrency(cb.interest_ytd, cb.currency, {
                              signed: true,
                              decimals: 2,
                            })}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                        {Math.abs(cb.dividends_ytd) < 1e-6
                          ? "—"
                          : formatMoneyInCurrency(cb.dividends_ytd, cb.currency, {
                              signed: true,
                              decimals: 2,
                            })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {activeTab === "flows" && (
          <div className="overflow-x-auto">
            {account.cash_flows.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No dividends, deposits, withdrawals, or interest entries found in this
                Flex statement.
              </div>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-3 font-medium">Date</th>
                    <th className="py-2.5 px-3 font-medium">Type</th>
                    <th className="py-2.5 px-3 font-medium">Symbol</th>
                    <th className="py-2.5 px-3 font-medium text-right">Gross</th>
                    <th className="py-2.5 px-3 font-medium text-right">Tax</th>
                    <th className="py-2.5 px-3 font-medium text-right">
                      Net ({baseCur})
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {account.cash_flows.map((cf) => (
                    <tr
                      key={cf.transaction_id}
                      className="hover:bg-slate-50 dark:hover:bg-[#0b0f17]/60"
                    >
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {cf.date}
                      </td>
                      <td className="py-2.5 px-3 font-medium text-slate-800 dark:text-slate-100">
                        {cf.flow_type}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-700 dark:text-slate-200">
                        {cf.portal_symbol ?? cf.ibkr_symbol ?? "—"}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {Math.abs(cf.gross_amount) < 1e-6
                          ? "—"
                          : formatMoneyInCurrency(cf.gross_amount, cf.currency, {
                              signed: true,
                              decimals: 2,
                            })}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {Math.abs(cf.withholding_tax) < 1e-6
                          ? "—"
                          : formatMoneyInCurrency(cf.withholding_tax, cf.currency, {
                              decimals: 2,
                            })}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono tabular-nums font-medium ${
                          cf.net_amount_base >= 0
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-rose-600 dark:text-rose-400"
                        }`}
                      >
                        {formatMoneyInCurrency(cf.net_amount_base, baseCur, {
                          signed: true,
                          decimals: 2,
                        })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>

      {modalNode}
    </section>
  );
}
