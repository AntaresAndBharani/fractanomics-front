import { useEffect, useRef, useState } from "react";
import { RotateCcw, Trash2, Unlink, X, Zap } from "lucide-react";
import type { WatchlistIndexRule } from "../../types/portfolio";
import { formatWatchlistRuleLabel } from "../../utils/watchlistRules";

interface ActiveRulesStripProps {
  rules: readonly WatchlistIndexRule[];
  indexTotals: ReadonlyMap<string, number>;
  onJumpToIndex: (indexId: string) => void;
  onRemoveRule: (indexId: string) => void;
  onConvertRuleToStatic: (indexId: string) => void;
  onRestoreExcluded: (indexId: string) => void;
}

export function ActiveRulesStrip({
  rules,
  indexTotals,
  onJumpToIndex,
  onRemoveRule,
  onConvertRuleToStatic,
  onRestoreExcluded,
}: ActiveRulesStripProps) {
  const [menuIndexId, setMenuIndexId] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuIndexId) return;
    const onPointerDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setMenuIndexId(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuIndexId(null);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [menuIndexId]);

  if (rules.length === 0) return null;

  return (
    <div
      ref={rootRef}
      className="relative px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0f1726] space-y-1.5"
    >
      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
        Active Live Rules
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {rules.map((rule) => {
          const total = indexTotals.get(rule.indexId);
          const exclCount = rule.excludedSymbols.length;
          const isOpen = menuIndexId === rule.indexId;
          return (
            <div key={rule.indexId} className="relative inline-flex items-center">
              <div className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-full border border-cyan-500/60 bg-cyan-50 dark:bg-cyan-950/35 text-[11px] font-medium text-cyan-700 dark:text-cyan-300">
                <button
                  type="button"
                  onClick={() => setMenuIndexId(isOpen ? null : rule.indexId)}
                  className="inline-flex items-center gap-1 hover:underline"
                  title="Manage live rule"
                >
                  <Zap className="w-3 h-3 shrink-0" />
                  <span>{formatWatchlistRuleLabel(rule, total)}</span>
                  {exclCount > 0 && (
                    <span className="font-mono text-[10px] opacity-80">(-{exclCount})</span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveRule(rule.indexId)}
                  aria-label={`Remove ${rule.indexId} live rule`}
                  className="p-0.5 rounded-full hover:bg-cyan-500/20"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>

              {isOpen && (
                <div
                  role="menu"
                  className="absolute left-0 top-full mt-1 z-40 min-w-[190px] rounded-xl bg-white dark:bg-[#131b2b] border border-slate-200 dark:border-slate-700 shadow-2xl p-1.5 space-y-0.5 text-xs"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuIndexId(null);
                      onJumpToIndex(rule.indexId);
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/70"
                  >
                    <Zap className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
                    <span>Edit in {rule.indexId}…</span>
                  </button>
                  {exclCount > 0 && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuIndexId(null);
                        onRestoreExcluded(rule.indexId);
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/70"
                    >
                      <RotateCcw className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      <span>Restore {exclCount} excluded</span>
                    </button>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuIndexId(null);
                      onConvertRuleToStatic(rule.indexId);
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/70"
                  >
                    <Unlink className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
                    <span>Convert to static</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuIndexId(null);
                      onRemoveRule(rule.indexId);
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                  >
                    <Trash2 className="w-3.5 h-3.5 shrink-0" />
                    <span>Remove rule</span>
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
