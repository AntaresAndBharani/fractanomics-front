import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  RefreshCw,
  ShieldAlert,
  Unlink2,
  Upload,
  X,
} from "lucide-react";
import type { PortfolioDocument, PortfolioSyncStatus } from "../types/portfolio";
import type { PortfolioMutationResult } from "../hooks/usePortfolioSync";
import { downloadPortfolioBackupJson, parsePortfolioBackupJson } from "../utils/portfolioCsv";
import { acquireBodyScrollLock } from "../utils/scrollLock";

interface PortfolioPairModalProps {
  open: boolean;
  portfolioKey: string | null;
  version: string;
  syncStatus: PortfolioSyncStatus;
  document: PortfolioDocument;
  allowedSymbols: ReadonlySet<string>;
  onClose: () => void;
  onBuildPairLink: () => string | null;
  onConnectKey: (
    rawKey: string
  ) => Promise<{ ok: boolean; isEmpty?: boolean; error?: string }>;
  onRestoreBackup: (nextDoc: PortfolioDocument) => Promise<PortfolioMutationResult>;
  onDisconnectDevice: () => void;
}

function maskKey(key: string): string {
  if (key.length <= 10) return "••••••••";
  return `••••-••••-••••-${key.slice(-6)}`;
}

export function PortfolioPairModal({
  open,
  portfolioKey,
  version,
  syncStatus,
  document: portfolioDoc,
  allowedSymbols,
  onClose,
  onBuildPairLink,
  onConnectKey,
  onRestoreBackup,
  onDisconnectDevice,
}: PortfolioPairModalProps) {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(max-width: 767px)").matches
      : false
  );
  const [revealKey, setRevealKey] = useState(false);
  const [copiedMode, setCopiedMode] = useState<"key" | "link" | null>(null);
  const [connectInput, setConnectInput] = useState("");
  const [connectBusy, setConnectBusy] = useState(false);
  const [connectFeedback, setConnectFeedback] = useState<{
    tone: "error" | "success";
    text: string;
  } | null>(null);

  const [pendingBackupDoc, setPendingBackupDoc] =
    useState<PortfolioDocument | null>(null);
  const [backupFeedback, setBackupFeedback] = useState<{
    tone: "error" | "success";
    text: string;
  } | null>(null);
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const mql = window.matchMedia("(max-width: 767px)");
    const update = () => setIsMobile(mql.matches);
    update();
    if (typeof mql.addEventListener === "function") {
      mql.addEventListener("change", update);
      return () => mql.removeEventListener("change", update);
    }
    mql.addListener?.(update);
    return () => mql.removeListener?.(update);
  }, []);

  useEffect(() => {
    if (!open) return;
    setRevealKey(false);
    setCopiedMode(null);
    setConnectInput("");
    setConnectFeedback(null);
    setPendingBackupDoc(null);
    setBackupFeedback(null);
    setConfirmDisconnect(false);
  }, [open]);

  useEffect(() => {
    if (!open || !isMobile) return;
    return acquireBodyScrollLock();
  }, [open, isMobile]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown, { capture: true });
    return () =>
      window.removeEventListener("keydown", handleKeyDown, { capture: true });
  }, [open, onClose]);

  if (!open || typeof window === "undefined" || !window.document.body) {
    return null;
  }

  const handleCopy = async (text: string | null, mode: "key" | "link") => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMode(mode);
      window.setTimeout(() => {
        setCopiedMode((curr) => (curr === mode ? null : curr));
      }, 2000);
    } catch {
      setConnectFeedback({
        tone: "error",
        text: "Clipboard access denied. Reveal the key and copy manually.",
      });
    }
  };

  const handleConnectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setConnectBusy(true);
    setConnectFeedback(null);
    const res = await onConnectKey(connectInput);
    setConnectBusy(false);
    if (!res.ok) {
      setConnectFeedback({
        tone: "error",
        text: res.error ?? "Failed to connect workspace key.",
      });
      return;
    }
    setConnectInput("");
    setConnectFeedback({
      tone: "success",
      text: res.isEmpty
        ? "Connected to key (no remote intervals saved yet)."
        : "Workspace synced successfully from server.",
    });
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBackupFeedback(null);
    setPendingBackupDoc(null);
    try {
      const text = await file.text();
      const parsed = parsePortfolioBackupJson(
        text,
        allowedSymbols.size > 0 ? allowedSymbols : undefined
      );
      if (!parsed.ok) {
        setBackupFeedback({ tone: "error", text: parsed.error });
        return;
      }
      setPendingBackupDoc(parsed.document);
    } catch {
      setBackupFeedback({
        tone: "error",
        text: "Unable to read the selected JSON backup file.",
      });
    }
  };

  const handleConfirmRestore = async () => {
    if (!pendingBackupDoc) return;
    setRestoreBusy(true);
    setBackupFeedback(null);
    const res = await onRestoreBackup(pendingBackupDoc);
    setRestoreBusy(false);
    if (!res.ok) {
      setBackupFeedback({
        tone: "error",
        text: res.error ?? "Failed to apply restored portfolio backup.",
      });
      return;
    }
    setPendingBackupDoc(null);
    setBackupFeedback({
      tone: "success",
      text: "Portfolio restored and synced cleanly.",
    });
  };

  const statusMeta: Record<
    PortfolioSyncStatus,
    { label: string; badgeClass: string }
  > = {
    idle: {
      label: "Idle",
      badgeClass:
        "bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300",
    },
    local_only: {
      label: "Not Provisioned Yet",
      badgeClass:
        "bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300",
    },
    loading: {
      label: "Loading...",
      badgeClass:
        "bg-cyan-500/15 text-cyan-800 dark:text-cyan-300 border border-cyan-500/30",
    },
    syncing: {
      label: "Syncing...",
      badgeClass:
        "bg-cyan-500/15 text-cyan-800 dark:text-cyan-300 border border-cyan-500/30",
    },
    synced: {
      label: `Synced • v${version}`,
      badgeClass:
        "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30",
    },
    conflict: {
      label: "Version Conflict",
      badgeClass:
        "bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30",
    },
    error: {
      label: "Sync Error",
      badgeClass:
        "bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30",
    },
  };

  const pairLink = onBuildPairLink();
  const inputTextClass = isMobile ? "text-base" : "text-xs";

  return createPortal(
    <div
      className="fixed inset-0 z-30 flex items-end md:items-center justify-center bg-slate-950/60 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="portfolio-pair-modal-title"
        className={`w-full md:max-w-lg max-h-[90vh] overflow-y-auto bg-white dark:bg-[#131b2b] border border-slate-200 dark:border-slate-700 shadow-2xl ${
          isMobile
            ? "rounded-t-2xl p-4 pb-6"
            : "rounded-xl p-5 mx-4"
        }`}
      >
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div>
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-amber-500" />
              <h2
                id="portfolio-pair-modal-title"
                className="text-sm font-semibold text-slate-900 dark:text-slate-100"
              >
                Workspace Sync & Device Pairing
              </h2>
            </div>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              Keyless sync hashes your 256-bit workspace key in-browser and maps it to
              cloud storage without accounts or passwords.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close device pairing modal"
            className="min-w-[36px] min-h-[36px] rounded-md flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          {/* Current Status & Key Box */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0b0f17]/70 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Current Device Key
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${statusMeta[syncStatus].badgeClass}`}
              >
                {statusMeta[syncStatus].label}
              </span>
            </div>

            {portfolioKey ? (
              <div className="mt-2 space-y-2">
                <div className="flex items-center gap-2">
                  <code className="flex-1 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] font-mono text-[11px] text-slate-800 dark:text-slate-200 break-all">
                    {revealKey ? portfolioKey : maskKey(portfolioKey)}
                  </code>
                  <button
                    type="button"
                    onClick={() => setRevealKey((v) => !v)}
                    className="min-h-[34px] px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] text-[11px] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1"
                  >
                    {revealKey ? (
                      <>
                        <EyeOff className="w-3.5 h-3.5" />
                        Hide
                      </>
                    ) : (
                      <>
                        <Eye className="w-3.5 h-3.5" />
                        Show
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopy(portfolioKey, "key")}
                    className="min-h-[34px] px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] text-[11px] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1"
                  >
                    {copiedMode === "key" ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copy Key
                      </>
                    )}
                  </button>
                </div>

                {pairLink && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => void handleCopy(pairLink, "link")}
                      className="min-h-[36px] px-3 rounded-md bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-[11px] font-medium text-amber-800 dark:text-amber-300 flex items-center gap-1.5"
                    >
                      {copiedMode === "link" ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-500" />
                          One-Time Pair Link Copied
                        </>
                      ) : (
                        <>
                          <Link2 className="w-3.5 h-3.5" />
                          Copy One-Time Pair Link
                        </>
                      )}
                    </button>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400">
                      Auto-strips <code>?pair=</code> after import on target browser.
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
                No workspace key minted yet. Add your first asset to auto-provision one,
                or connect an existing key below.
              </p>
            )}
          </div>

          {/* Connect Existing Workspace Key */}
          <form
            onSubmit={handleConnectSubmit}
            className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-2"
          >
            <label
              htmlFor="pair-existing-key-input"
              className="block text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400"
            >
              Pair / Connect Existing Key
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="pair-existing-key-input"
                type="text"
                value={connectInput}
                onChange={(e) => setConnectInput(e.target.value)}
                placeholder="Paste 32+ char workspace key..."
                className={`flex-1 px-2.5 py-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b0f17] font-mono ${inputTextClass} text-slate-900 dark:text-slate-100 focus:border-cyan-500 focus:outline-none`}
              />
              <button
                type="submit"
                disabled={connectBusy || !connectInput.trim()}
                className="min-h-[38px] px-3 rounded-md bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-xs font-medium text-white flex items-center justify-center gap-1.5"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${connectBusy ? "animate-spin" : ""}`}
                />
                {connectBusy ? "Connecting..." : "Connect Workspace"}
              </button>
            </div>
            {connectFeedback && (
              <p
                className={`text-[11px] ${
                  connectFeedback.tone === "error"
                    ? "text-rose-600 dark:text-rose-400"
                    : "text-emerald-600 dark:text-emerald-400"
                }`}
              >
                {connectFeedback.text}
              </p>
            )}
          </form>

          {/* JSON Backup & Restore */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-2.5">
            <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Portable JSON Backup & Restore
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => downloadPortfolioBackupJson(portfolioDoc)}
                className="min-h-[36px] px-3 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b0f17] hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                Download Backup ({portfolioDoc.intervals.length})
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[36px] px-3 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b0f17] hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5"
              >
                <Upload className="w-3.5 h-3.5" />
                Restore from JSON File
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={(e) => void handleFileChange(e)}
                className="hidden"
                aria-label="Upload portfolio backup JSON"
              />
            </div>

            {pendingBackupDoc && (
              <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 space-y-2">
                <div className="flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
                  <span>
                    Ready to restore{" "}
                    <strong>{pendingBackupDoc.intervals.length}</strong> interval(s) (
                    {pendingBackupDoc.intervals.filter((i) => i.status === "ACTIVE").length}{" "}
                    active,{" "}
                    {pendingBackupDoc.intervals.filter((i) => i.status === "CLOSED").length}{" "}
                    closed)
                    {pendingBackupDoc.watchlists &&
                    pendingBackupDoc.watchlists.length > 0 ? (
                      <>
                        {" "}
                        and <strong>{pendingBackupDoc.watchlists.length}</strong>{" "}
                        watchlist{pendingBackupDoc.watchlists.length === 1 ? "" : "s"}
                      </>
                    ) : null}
                    . This will replace your current workspace contents.
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={restoreBusy}
                    onClick={() => void handleConfirmRestore()}
                    className="min-h-[34px] px-3 rounded bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-xs font-semibold text-white"
                  >
                    {restoreBusy ? "Restoring..." : "Confirm & Sync Restore"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingBackupDoc(null)}
                    className="min-h-[34px] px-3 rounded border border-slate-300 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {backupFeedback && (
              <p
                className={`text-[11px] ${
                  backupFeedback.tone === "error"
                    ? "text-rose-600 dark:text-rose-400"
                    : "text-emerald-600 dark:text-emerald-400"
                }`}
              >
                {backupFeedback.text}
              </p>
            )}
          </div>

          {/* Disconnect This Browser */}
          {portfolioKey && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/5 p-3">
              {!confirmDisconnect ? (
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[11px] text-slate-600 dark:text-slate-300">
                    Unlink this browser without deleting your cloud copy.
                  </div>
                  <button
                    type="button"
                    onClick={() => setConfirmDisconnect(true)}
                    className="min-h-[34px] px-2.5 rounded border border-rose-500/40 text-[11px] font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-500/10 flex items-center gap-1"
                  >
                    <Unlink2 className="w-3.5 h-3.5" />
                    Disconnect Device
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-start gap-2 text-xs text-rose-700 dark:text-rose-300">
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      Make sure you copied your key or downloaded a JSON backup first. Clear
                      local workspace key now?
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onDisconnectDevice();
                        setConfirmDisconnect(false);
                      }}
                      className="min-h-[34px] px-3 rounded bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white"
                    >
                      Yes, Clear This Device
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDisconnect(false)}
                      className="min-h-[34px] px-3 rounded border border-slate-300 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>,
    window.document.body
  );
}
