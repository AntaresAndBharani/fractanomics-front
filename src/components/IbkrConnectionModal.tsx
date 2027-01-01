import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  KeyRound,
  Loader2,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  IBKR_MAX_UPLOAD_BYTES,
  type IbkrConnectionStatus,
  type IbkrConnectionUpsertPayload,
} from "../types/ibkr";
import { describeIbkrError } from "../utils/ibkrErrors";
import { acquireBodyScrollLock } from "../utils/scrollLock";

interface IbkrConnectionModalProps {
  open: boolean;
  initialTab?: "flex" | "xml";
  status: IbkrConnectionStatus;
  syncing: boolean;
  onClose: () => void;
  onSaveConnection: (
    payload: IbkrConnectionUpsertPayload
  ) => Promise<{ ok: boolean; error?: string; code?: string }>;
  onDisconnect: (deleteSnapshot?: boolean) => Promise<{ ok: boolean; error?: string }>;
  onUploadXml: (file: File) => Promise<{ ok: boolean; error?: string; code?: string }>;
}

export function IbkrConnectionModal({
  open,
  initialTab = "flex",
  status,
  syncing,
  onClose,
  onSaveConnection,
  onDisconnect,
  onUploadXml,
}: IbkrConnectionModalProps) {
  const [tab, setTab] = useState<"flex" | "xml">(initialTab);
  const [flexToken, setFlexToken] = useState("");
  const [queryId, setQueryId] = useState(status.query_id ?? "");
  const [tokenExpiry, setTokenExpiry] = useState(status.token_expires_at ?? "");
  const [localError, setLocalError] = useState<string | null>(null);
  const [localErrorCode, setLocalErrorCode] = useState<string | null>(null);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [deleteSnapOnDisconnect, setDeleteSnapOnDisconnect] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return undefined;
    setTab(initialTab);
    setFlexToken("");
    setQueryId(status.query_id ?? "");
    setTokenExpiry(status.token_expires_at ?? "");
    setLocalError(null);
    setLocalErrorCode(null);
    setConfirmDisconnect(false);
    setDeleteSnapOnDisconnect(false);
    return acquireBodyScrollLock();
  }, [open, initialTab, status.query_id, status.token_expires_at]);

  useEffect(() => {
    if (!open) return undefined;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !syncing) {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKey, { capture: true });
    return () => window.removeEventListener("keydown", handleKey, { capture: true });
  }, [open, syncing, onClose]);

  if (!open) return null;

  const handleFlexSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setLocalError(null);
    setLocalErrorCode(null);
    const cleanedQuery = queryId.trim();
    if (!/^\d+$/.test(cleanedQuery)) {
      setLocalError("IBKR Activity Flex Query ID must contain digits only.");
      return;
    }
    const cleanedToken = flexToken.trim();
    if (!status.connected && cleanedToken.length < 4) {
      setLocalError("Paste your read-only Flex Web Service Token to connect.");
      return;
    }
    const res = await onSaveConnection({
      flex_token: cleanedToken || undefined,
      query_id: cleanedQuery,
      token_expires_at: tokenExpiry.trim() || null,
      test_sync: true,
    });
    if (res.ok) {
      onClose();
    } else {
      setLocalError(res.error ?? "Could not connect to IBKR Flex Web Service.");
      setLocalErrorCode(res.code ?? null);
    }
  };

  const handleFileSelected = async (file: File | null | undefined) => {
    if (!file) return;
    setLocalError(null);
    setLocalErrorCode(null);
    if (file.size > IBKR_MAX_UPLOAD_BYTES) {
      setLocalError("Flex XML file exceeds the 10 MiB limit.");
      return;
    }
    const res = await onUploadXml(file);
    if (res.ok) {
      onClose();
    } else {
      setLocalError(res.error ?? "Could not import Flex XML file.");
      setLocalErrorCode(res.code ?? null);
    }
  };

  const handleDisconnect = async () => {
    setLocalError(null);
    setLocalErrorCode(null);
    const res = await onDisconnect(deleteSnapOnDisconnect);
    if (res.ok) {
      onClose();
    } else {
      setLocalError(res.error ?? "Failed to disconnect IBKR account.");
    }
  };

  const errorMeta = localError && localErrorCode
    ? describeIbkrError(localErrorCode, localError)
    : null;
  const isWarningError = errorMeta?.tone === "warning";

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="IBKR Connection and Import"
      data-testid="ibkr-connection-modal"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm p-0 sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !syncing) {
          onClose();
        }
      }}
    >
      <div className="w-full sm:max-w-xl rounded-t-2xl sm:rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              IBKR Connection &amp; Import
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Read-only Flex Web Service v3 or manual Activity Flex XML upload
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={syncing}
            aria-label="Close IBKR connection dialog"
            className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-5 pt-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-4 text-xs">
          <button
            type="button"
            onClick={() => {
              setTab("flex");
              setLocalError(null);
              setLocalErrorCode(null);
            }}
            className={`pb-2.5 border-b-2 font-medium transition-colors flex items-center gap-1.5 ${
              tab === "flex"
                ? "border-blue-600 text-blue-600 dark:text-blue-400"
                : "border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>Flex Web Service</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTab("xml");
              setLocalError(null);
              setLocalErrorCode(null);
            }}
            className={`pb-2.5 border-b-2 font-medium transition-colors flex items-center gap-1.5 ${
              tab === "xml"
                ? "border-blue-600 text-blue-600 dark:text-blue-400"
                : "border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Upload Flex XML</span>
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 text-xs">
          {localError && (
            <div
              role="alert"
              className={`rounded-lg border p-3 flex items-start gap-2 ${
                isWarningError
                  ? "border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200"
                  : "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300"
              }`}
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-1 min-w-0">
                {errorMeta ? (
                  <>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{errorMeta.title}</span>
                      {localErrorCode && (
                        <span
                          className={`font-mono text-[10px] px-1.5 py-0.5 rounded border ${
                            isWarningError
                              ? "border-amber-500/30 bg-amber-500/10"
                              : "border-rose-500/30 bg-rose-500/10"
                          }`}
                        >
                          {localErrorCode}
                        </span>
                      )}
                    </div>
                    <p>{errorMeta.description}</p>
                    {errorMeta.hint && <p className="opacity-90">{errorMeta.hint}</p>}
                  </>
                ) : (
                  <span>{localError}</span>
                )}
              </div>
            </div>
          )}

          {tab === "flex" ? (
            <form onSubmit={(e) => void handleFlexSubmit(e)} className="space-y-4">
              {!status.encryption_configured && (
                <div className="rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 text-amber-900 dark:text-amber-200 space-y-1">
                  <div className="font-semibold">
                    Server token encryption key is not configured yet
                  </div>
                  <p>
                    Use the <strong>Upload Flex XML</strong> tab right now with zero
                    setup, or ask the operator to configure{" "}
                    <span className="font-mono">IBKR_ENCRYPTION_KEY</span> in GCP Secret
                    Manager to enable saved Flex Tokens.
                  </p>
                </div>
              )}

              <details
                open={!status.connected}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] p-3"
              >
                <summary className="font-semibold text-slate-800 dark:text-slate-100 cursor-pointer">
                  How to get your read-only IBKR Flex Token &amp; Query ID (no local app needed)
                </summary>
                <ol className="mt-2 space-y-1.5 list-decimal list-inside text-slate-600 dark:text-slate-400 leading-relaxed">
                  <li>
                    Sign in to <strong>IBKR Client Portal</strong> &rarr;{" "}
                    <strong>Performance &amp; Reports</strong> &rarr;{" "}
                    <strong>Flex Queries</strong>.
                  </li>
                  <li>
                    Enable <strong>Flex Web Service Configuration</strong>, generate a
                    read-only token (valid up to 1 year), leave{" "}
                    <strong>Valid For IP Address</strong> blank, and copy the{" "}
                    <strong>Current Token</strong>.
                  </li>
                  <li>
                    Create an <strong>Activity Flex Query</strong> in{" "}
                    <strong>XML</strong> format enabling:
                    <ul className="mt-1 ml-4 list-disc space-y-0.5 text-slate-600 dark:text-slate-400">
                      <li>
                        <strong>Account Information</strong> (<em>Currency</em>,{" "}
                        <em>Account Alias</em> — ensures your true base currency such as
                        EUR is reported)
                      </li>
                      <li>
                        <strong>Open Positions</strong> (<em>Summary</em>:{" "}
                        <em>Quantity</em>, <em>Mark Price</em>, <em>Position Value</em>,{" "}
                        <em>Cost Basis Price</em>, <em>Cost Basis Money</em>,{" "}
                        <em>FIFO Unrealized PNL</em>, <em>FX Rate to Base</em>,{" "}
                        <em>ISIN</em>, <em>Listing Exchange</em> — or click{" "}
                        <em>Select All</em>)
                      </li>
                      <li>
                        <strong>Trades</strong>, <strong>Cash Report</strong>,{" "}
                        <strong>Equity Summary in Base</strong>, and{" "}
                        <strong>Cash Transactions</strong>
                      </li>
                    </ul>
                  </li>
                  <li>
                    Save the query and paste its numeric <strong>Query ID</strong> below.
                  </li>
                </ol>
              </details>

              <div className="space-y-3">
                <label className="block space-y-1">
                  <span className="font-medium text-slate-700 dark:text-slate-200">
                    Flex Web Service Token (read-only)
                    {status.token_hint && (
                      <span className="ml-2 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        Saved: {status.token_hint}
                      </span>
                    )}
                  </span>
                  <input
                    type="password"
                    autoComplete="off"
                    spellCheck={false}
                    value={flexToken}
                    onChange={(e) => setFlexToken(e.target.value)}
                    disabled={syncing}
                    placeholder={
                      status.connected
                        ? "Leave blank to keep saved token, or paste new token"
                        : "Paste IBKR Flex Token"
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0b0f17] font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="font-medium text-slate-700 dark:text-slate-200">
                      Activity Flex Query ID
                    </span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={queryId}
                      onChange={(e) => setQueryId(e.target.value)}
                      disabled={syncing}
                      placeholder="e.g. 1048291"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0b0f17] font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="font-medium text-slate-700 dark:text-slate-200">
                      Token Expiry Date (optional reminder)
                    </span>
                    <input
                      type="date"
                      value={tokenExpiry}
                      onChange={(e) => setTokenExpiry(e.target.value)}
                      disabled={syncing}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0b0f17] font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </label>
                </div>
              </div>

              <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span>
                  Read-only reporting scope • Encrypted at rest • Never sent back to the
                  browser
                </span>
              </div>

              {confirmDisconnect ? (
                <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 space-y-2.5">
                  <div className="font-semibold text-rose-700 dark:text-rose-300">
                    Disconnect IBKR and delete stored Flex token?
                  </div>
                  <label className="flex items-center gap-2 text-slate-700 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={deleteSnapOnDisconnect}
                      onChange={(e) => setDeleteSnapOnDisconnect(e.target.checked)}
                    />
                    <span>Also delete the last synced IBKR account snapshot</span>
                  </label>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmDisconnect(false)}
                      disabled={syncing}
                      className="px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 font-medium"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDisconnect()}
                      disabled={syncing}
                      className="px-3 py-1.5 rounded-md bg-rose-600 hover:bg-rose-500 text-white font-semibold flex items-center gap-1.5 disabled:opacity-60"
                    >
                      {syncing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>Confirm Disconnect</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                  {status.connected ? (
                    <button
                      type="button"
                      onClick={() => setConfirmDisconnect(true)}
                      disabled={syncing}
                      className="px-3 py-2 rounded-lg border border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 font-medium flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Disconnect</span>
                    </button>
                  ) : (
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Runs 100% cloud-to-cloud — no TWS/Gateway required
                    </span>
                  )}

                  <button
                    type="submit"
                    disabled={syncing || !status.encryption_configured}
                    className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {syncing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>
                      {syncing
                        ? "Syncing with IBKR…"
                        : status.connected
                          ? "Save & Sync Now"
                          : "Test & Connect"}
                    </span>
                  </button>
                </div>
              )}
            </form>
          ) : (
            <div className="space-y-4">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  void handleFileSelected(e.dataTransfer.files?.[0]);
                }}
                onClick={() => fileInputRef.current?.click()}
                className={`cursor-pointer rounded-xl border-2 border-dashed p-8 text-center space-y-2 transition-colors ${
                  isDragging
                    ? "border-blue-500 bg-blue-500/10"
                    : "border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] hover:border-blue-500/60"
                }`}
              >
                <Upload className="w-7 h-7 mx-auto text-blue-600 dark:text-blue-400" />
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {syncing
                    ? "Importing Flex XML…"
                    : "Drop IBKR Activity Flex XML here"}
                </div>
                <p className="text-slate-500 dark:text-slate-400">
                  Supports <span className="font-mono">&lt;FlexQueryResponse&gt;</span>{" "}
                  XML up to 10 MiB. No Flex Token is saved when uploading manually.
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xml,application/xml,text/xml"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    void handleFileSelected(file);
                  }}
                />
                <button
                  type="button"
                  disabled={syncing}
                  className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold disabled:opacity-50"
                >
                  {syncing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Choose XML File</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
