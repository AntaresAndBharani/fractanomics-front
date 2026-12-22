import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowDown,
  ArrowUp,
  Copy,
  ListChecks,
  Plus,
  RotateCcw,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { useIsMobile } from "../hooks/useIsMobile";
import type { CatalogInstrument, InstrumentSummary } from "../types/market";
import {
  MAX_WATCHLISTS,
  MAX_WATCHLIST_NAME_LENGTH,
  MAX_WATCHLIST_SYMBOLS,
  type PortfolioWatchlist,
} from "../types/portfolio";
import { acquireBodyScrollLock } from "../utils/scrollLock";
import { formatWatchlistRuleLabel } from "../utils/watchlistRules";

interface WatchlistManagerModalProps {
  open: boolean;
  initialMode?: "manage" | "create";
  watchlists: readonly PortfolioWatchlist[];
  activeWatchlistId: string;
  catalog?: readonly CatalogInstrument[];
  instruments?: readonly InstrumentSummary[];
  escapeDisabled?: boolean;
  onClose: () => void;
  onSelectActive: (id: string) => void;
  onCreate: (
    name: string,
    seedSymbols?: readonly string[]
  ) => { ok: boolean; error?: string; watchlist?: PortfolioWatchlist };
  onRename: (id: string, nextName: string) => { ok: boolean; error?: string };
  onDuplicate: (id: string) => { ok: boolean; error?: string; watchlist?: PortfolioWatchlist };
  onDelete: (id: string) => { ok: boolean; error?: string };
  onMoveWatchlist: (id: string, direction: "up" | "down") => void;
  onMoveSymbol: (watchlistId: string, symbol: string, direction: "up" | "down") => void;
  onRemoveSymbol: (watchlistId: string, symbol: string) => void;
  onRemoveRule?: (watchlistId: string, indexId: string) => void;
  resolvedSymbolsByWatchlistId?: ReadonlyMap<string, readonly string[]>;
  onRestoreCore5: () => void;
}

export function WatchlistManagerModal({
  open,
  initialMode = "manage",
  watchlists,
  activeWatchlistId,
  catalog = [],
  instruments = [],
  escapeDisabled = false,
  onClose,
  onSelectActive,
  onCreate,
  onRename,
  onDuplicate,
  onDelete,
  onMoveWatchlist,
  onMoveSymbol,
  onRemoveSymbol,
  onRemoveRule,
  resolvedSymbolsByWatchlistId,
  onRestoreCore5,
}: WatchlistManagerModalProps) {
  const [selectedId, setSelectedId] = useState<string>(activeWatchlistId);
  const [newName, setNewName] = useState("");
  const [copyFromActive, setCopyFromActive] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [renameFeedback, setRenameFeedback] = useState<{
    tone: "error" | "success";
    text: string;
  } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const isMobile = useIsMobile();

  const createInputRef = useRef<HTMLInputElement | null>(null);
  const escapeDisabledRef = useRef(escapeDisabled);
  escapeDisabledRef.current = escapeDisabled;

  const metaBySymbol = useMemo(() => {
    const map = new Map<string, { name: string; currency: string }>();
    for (const item of catalog) {
      map.set(item.symbol, { name: item.name, currency: item.currency || "USD" });
    }
    for (const inst of instruments) {
      if (!map.has(inst.symbol)) {
        map.set(inst.symbol, { name: inst.name, currency: inst.currency || "USD" });
      }
    }
    return map;
  }, [catalog, instruments]);

  const activeWatchlist = useMemo(
    () => watchlists.find((w) => w.id === activeWatchlistId) ?? watchlists[0],
    [watchlists, activeWatchlistId]
  );

  const selectedWatchlist = useMemo(
    () => watchlists.find((w) => w.id === selectedId) ?? watchlists[0],
    [watchlists, selectedId]
  );

  useEffect(() => {
    if (!open) return;
    setSelectedId(activeWatchlistId);
    setNewName("");
    setCopyFromActive(false);
    setCreateError(null);
    setRenameFeedback(null);
    setConfirmDeleteId(null);
    if (initialMode === "create") {
      window.setTimeout(() => createInputRef.current?.focus(), 0);
    }
  }, [open, activeWatchlistId, initialMode]);

  useEffect(() => {
    if (!selectedWatchlist) return;
    setRenameDraft(selectedWatchlist.name);
    setRenameFeedback(null);
  }, [selectedWatchlist]);

  useEffect(() => {
    if (!open) return;
    return acquireBodyScrollLock();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !escapeDisabledRef.current && !e.defaultPrevented) {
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

  const inputTextClass = isMobile ? "text-base" : "text-xs";

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const seed = copyFromActive ? activeWatchlist?.symbols ?? [] : [];
    const res = onCreate(newName, seed);
    if (!res.ok) {
      setCreateError(res.error ?? "Failed to create watchlist.");
      return;
    }
    setNewName("");
    setCreateError(null);
    if (res.watchlist) {
      setSelectedId(res.watchlist.id);
    }
  };

  const handleRenameSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedWatchlist) return;
    const res = onRename(selectedWatchlist.id, renameDraft);
    if (!res.ok) {
      setRenameFeedback({
        tone: "error",
        text: res.error ?? "Failed to rename watchlist.",
      });
      return;
    }
    setRenameFeedback({ tone: "success", text: "Renamed." });
  };

  return createPortal(
    <div
      data-testid="watchlist-manager-backdrop"
      className="fixed inset-0 z-40 flex items-end md:items-center justify-center bg-slate-950/60 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="watchlist-manager-title"
        data-testid="watchlist-manager-modal"
        className={`w-full md:max-w-3xl bg-white dark:bg-[#131b2b] border border-slate-200 dark:border-slate-700 shadow-2xl flex flex-col overflow-hidden ${
          isMobile
            ? "rounded-t-2xl max-h-[92dvh] pb-[env(safe-area-inset-bottom)]"
            : "rounded-xl max-h-[88vh] mx-4"
        }`}
      >
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#101725] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2
              id="watchlist-manager-title"
              className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2"
            >
              <ListChecks className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
              <span>Manage Watchlists</span>
            </h2>
            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
              {watchlists.length} / {MAX_WATCHLISTS} watchlists • Up to{" "}
              {MAX_WATCHLIST_SYMBOLS} symbols each
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close watchlist manager"
            data-testid="watchlist-manager-close"
            className="min-w-[44px] min-h-[44px] md:min-w-[36px] md:min-h-[36px] rounded-md flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto grid grid-cols-1 md:grid-cols-12 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-800">
          {/* Left Column: Create + Watchlists */}
          <div className="md:col-span-5 p-4 space-y-3">
            <form
              onSubmit={handleCreateSubmit}
              className="p-3 rounded-lg bg-slate-50 dark:bg-[#0b0f17] border border-slate-200 dark:border-slate-800 space-y-2"
            >
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Create Watchlist
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  ref={createInputRef}
                  type="text"
                  data-testid="watchlist-create-input"
                  aria-label="New watchlist name"
                  value={newName}
                  maxLength={MAX_WATCHLIST_NAME_LENGTH}
                  onChange={(e) => {
                    setNewName(e.target.value);
                    if (createError) setCreateError(null);
                  }}
                  placeholder="e.g. Macro & Metals"
                  className={`flex-1 min-w-0 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-cyan-500 ${inputTextClass}`}
                />
                <button
                  type="submit"
                  data-testid="watchlist-create-submit"
                  disabled={watchlists.length >= MAX_WATCHLISTS}
                  className="px-2.5 py-1.5 rounded-md bg-cyan-600 text-white text-xs font-medium hover:bg-cyan-700 disabled:opacity-45 inline-flex items-center gap-1 shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create</span>
                </button>
              </div>
              {activeWatchlist && (
                <label className="flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={copyFromActive}
                    onChange={(e) => setCopyFromActive(e.target.checked)}
                    className="accent-cyan-600"
                  />
                  <span>Copy symbols from {activeWatchlist.name}</span>
                </label>
              )}
              {createError && (
                <p
                  data-testid="watchlist-create-error"
                  className="text-[11px] text-rose-600 dark:text-rose-400"
                >
                  {createError}
                </p>
              )}
            </form>

            <div className="space-y-1.5">
              {watchlists.map((wl, idx) => {
                const isSelected = selectedWatchlist?.id === wl.id;
                const isConfirmingDelete = confirmDeleteId === wl.id;
                return (
                  <div
                    key={wl.id}
                    data-testid={`watchlist-manager-row-${wl.id}`}
                    className={`p-2 rounded-lg border transition-colors ${
                      isSelected
                        ? "border-cyan-500 bg-cyan-50/70 dark:bg-cyan-950/30"
                        : "border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-[#0b0f17]/60"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedId(wl.id);
                          setConfirmDeleteId(null);
                        }}
                        className="text-left min-w-0 flex-1"
                      >
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {wl.name}
                          </span>
                          {wl.isDefault && (
                            <span className="px-1 py-0.2 rounded bg-slate-200 dark:bg-slate-800 text-[9px] font-medium text-slate-600 dark:text-slate-300 shrink-0">
                              Default
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                          <span>
                            {resolvedSymbolsByWatchlistId?.get(wl.id)?.length ?? wl.symbols.length}{" "}
                            assets
                          </span>
                          {(wl.rules?.length ?? 0) > 0 && (
                            <span className="inline-flex items-center gap-0.5 text-cyan-600 dark:text-cyan-400">
                              <Zap className="w-2.5 h-2.5" />
                              {wl.rules?.length} rule{wl.rules?.length === 1 ? "" : "s"}
                            </span>
                          )}
                        </div>
                      </button>

                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          aria-label={`Move ${wl.name} up`}
                          disabled={idx === 0}
                          onClick={() => onMoveWatchlist(wl.id, "up")}
                          className="p-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] text-slate-600 dark:text-slate-300 hover:border-cyan-500 disabled:opacity-35"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Move ${wl.name} down`}
                          disabled={idx === watchlists.length - 1}
                          onClick={() => onMoveWatchlist(wl.id, "down")}
                          className="p-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] text-slate-600 dark:text-slate-300 hover:border-cyan-500 disabled:opacity-35"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Duplicate ${wl.name}`}
                          data-testid={`watchlist-duplicate-${wl.id}`}
                          disabled={watchlists.length >= MAX_WATCHLISTS}
                          onClick={() => {
                            const res = onDuplicate(wl.id);
                            if (res.ok && res.watchlist) {
                              setSelectedId(res.watchlist.id);
                            } else if (!res.ok) {
                              setCreateError(res.error ?? "Failed to duplicate.");
                            }
                          }}
                          className="p-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] text-slate-600 dark:text-slate-300 hover:border-cyan-500 disabled:opacity-35"
                        >
                          <Copy className="w-3 h-3" />
                        </button>
                        {!wl.isDefault &&
                          (isConfirmingDelete ? (
                            <button
                              type="button"
                              data-testid={`watchlist-delete-confirm-${wl.id}`}
                              onClick={() => {
                                onDelete(wl.id);
                                setConfirmDeleteId(null);
                              }}
                              className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-semibold hover:bg-rose-700"
                            >
                              Delete?
                            </button>
                          ) : (
                            <button
                              type="button"
                              aria-label={`Delete ${wl.name}`}
                              data-testid={`watchlist-delete-${wl.id}`}
                              onClick={() => setConfirmDeleteId(wl.id)}
                              className="p-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] text-rose-600 dark:text-rose-400 hover:border-rose-500"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          ))}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right Column: Selected Watchlist Details */}
          <div className="md:col-span-7 p-4 space-y-3">
            {selectedWatchlist && (
              <>
                <form
                  onSubmit={handleRenameSubmit}
                  className="flex flex-wrap items-center gap-2"
                >
                  <input
                    type="text"
                    data-testid="watchlist-rename-input"
                    aria-label="Rename selected watchlist"
                    value={renameDraft}
                    maxLength={MAX_WATCHLIST_NAME_LENGTH}
                    onChange={(e) => {
                      setRenameDraft(e.target.value);
                      if (renameFeedback) setRenameFeedback(null);
                    }}
                    className={`flex-1 min-w-[140px] px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:border-cyan-500 ${inputTextClass}`}
                  />
                  <button
                    type="submit"
                    data-testid="watchlist-rename-submit"
                    className="px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-cyan-500"
                  >
                    Rename
                  </button>
                  <button
                    type="button"
                    data-testid="watchlist-open-sidebar"
                    onClick={() => {
                      onSelectActive(selectedWatchlist.id);
                      onClose();
                    }}
                    className="px-2.5 py-1.5 rounded-md bg-cyan-600 text-white text-xs font-medium hover:bg-cyan-700"
                  >
                    Open in Sidebar
                  </button>
                  {selectedWatchlist.isDefault && (
                    <button
                      type="button"
                      data-testid="watchlist-manager-restore-core5"
                      onClick={onRestoreCore5}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-cyan-500/50 text-xs font-medium text-cyan-700 dark:text-cyan-300 hover:bg-cyan-500/10"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Restore Core 5</span>
                    </button>
                  )}
                </form>

                {renameFeedback && (
                  <p
                    className={`text-[11px] ${
                      renameFeedback.tone === "error"
                        ? "text-rose-600 dark:text-rose-400"
                        : "text-emerald-600 dark:text-emerald-400"
                    }`}
                  >
                    {renameFeedback.text}
                  </p>
                )}

                {(selectedWatchlist.rules?.length ?? 0) > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-cyan-700 dark:text-cyan-400 flex items-center gap-1">
                      <Zap className="w-3 h-3" />
                      <span>Active Live Rules ({selectedWatchlist.rules?.length})</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {(selectedWatchlist.rules ?? []).map((rule) => (
                        <span
                          key={rule.indexId}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-cyan-500/50 bg-cyan-50 dark:bg-cyan-950/35 text-xs text-cyan-700 dark:text-cyan-300"
                        >
                          <span className="font-medium">{formatWatchlistRuleLabel(rule)}</span>
                          {rule.excludedSymbols.length > 0 && (
                            <span className="font-mono text-[10px] opacity-80">
                              (-{rule.excludedSymbols.length})
                            </span>
                          )}
                          {onRemoveRule && (
                            <button
                              type="button"
                              aria-label={`Remove ${rule.indexId} live rule`}
                              onClick={() => onRemoveRule(selectedWatchlist.id, rule.indexId)}
                              className="p-0.5 rounded-full hover:bg-cyan-500/20"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 pt-1">
                  Manual Symbols ({selectedWatchlist.symbols.length} / {MAX_WATCHLIST_SYMBOLS})
                </div>

                {selectedWatchlist.symbols.length === 0 ? (
                  <div className="p-6 text-center rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-xs text-slate-500 dark:text-slate-400">
                    No symbols in this watchlist yet. Star assets from any category
                    tab or use Live Search in the sidebar.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg bg-slate-50/70 dark:bg-[#0b0f17]/70 max-h-[340px] overflow-y-auto">
                    {selectedWatchlist.symbols.map((sym, idx) => {
                      const meta = metaBySymbol.get(sym);
                      return (
                        <div
                          key={sym}
                          data-testid={`watchlist-symbol-row-${sym}`}
                          className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                                {sym}
                              </span>
                              {meta && (
                                <span className="px-1 py-0.2 rounded bg-slate-200/80 dark:bg-slate-800 font-mono text-[9px] text-slate-600 dark:text-slate-400">
                                  {meta.currency}
                                </span>
                              )}
                            </div>
                            {meta && (
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                {meta.name}
                              </div>
                            )}
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              aria-label={`Move ${sym} up`}
                              disabled={idx === 0}
                              onClick={() =>
                                onMoveSymbol(selectedWatchlist.id, sym, "up")
                              }
                              className="p-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] text-slate-600 dark:text-slate-300 hover:border-cyan-500 disabled:opacity-35"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Move ${sym} down`}
                              disabled={idx === selectedWatchlist.symbols.length - 1}
                              onClick={() =>
                                onMoveSymbol(selectedWatchlist.id, sym, "down")
                              }
                              className="p-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] text-slate-600 dark:text-slate-300 hover:border-cyan-500 disabled:opacity-35"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Remove ${sym} from ${selectedWatchlist.name}`}
                              onClick={() =>
                                onRemoveSymbol(selectedWatchlist.id, sym)
                              }
                              className="p-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131b2b] text-rose-600 dark:text-rose-400 hover:border-rose-500"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>,
    window.document.body
  );
}
