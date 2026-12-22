import { useEffect, useRef, useState } from "react";
import { ArrowDownWideNarrow, Check, SlidersHorizontal, Trash2, Unlink, Zap } from "lucide-react";
import type { WatchlistIndexRule, WatchlistRuleMode } from "../../types/portfolio";
import { computePresetCount } from "../../utils/watchlistRules";
import { CustomPresetPopover } from "./CustomPresetPopover";

export type StockSortMode = "market_cap" | "alpha";

interface LivePresetBarProps {
  indexId: string;
  indexLabel: string;
  totalCount: number;
  hasMarketCapData: boolean;
  targetWatchlistName: string;
  activeRule: WatchlistIndexRule | null;
  sortMode: StockSortMode;
  onChangeSortMode: (mode: StockSortMode) => void;
  onApplyPreset: (mode: WatchlistRuleMode, value: number | null) => void;
  onRemoveRule: () => void;
  onConvertRuleToStatic: () => void;
  compact?: boolean;
}

const PRESETS: ReadonlyArray<{
  key: string;
  label: string;
  mode: WatchlistRuleMode;
  value: number | null;
}> = [
  { key: "top_n:3", label: "3", mode: "top_n", value: 3 },
  { key: "top_n:5", label: "5", mode: "top_n", value: 5 },
  { key: "top_n:10", label: "10", mode: "top_n", value: 10 },
  { key: "top_pct:25", label: "25%", mode: "top_pct", value: 25 },
  { key: "top_pct:50", label: "50%", mode: "top_pct", value: 50 },
  { key: "all", label: "All", mode: "all", value: null },
];

export function LivePresetBar({
  indexId,
  indexLabel,
  totalCount,
  hasMarketCapData,
  targetWatchlistName,
  activeRule,
  sortMode,
  onChangeSortMode,
  onApplyPreset,
  onRemoveRule,
  onConvertRuleToStatic,
  compact = false,
}: LivePresetBarProps) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const confirmRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!confirmOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (!confirmRef.current?.contains(e.target as Node)) setConfirmOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setConfirmOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [confirmOpen]);

  const isPresetActive = (mode: WatchlistRuleMode, value: number | null): boolean => {
    if (!activeRule) return false;
    if (activeRule.mode !== mode) return false;
    return mode === "all" || activeRule.value === value;
  };

  const isCustomActive =
    activeRule !== null &&
    !PRESETS.some((p) => isPresetActive(p.mode, p.value));

  return (
    <div className="relative px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-[#0f1726] space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="inline-flex items-center gap-1 font-semibold text-slate-800 dark:text-slate-100 min-w-0 truncate">
          <Zap className="w-3 h-3 text-cyan-600 dark:text-cyan-400 shrink-0" />
          <span>Live Rule</span>
          <span className="text-slate-500 dark:text-slate-400 font-normal truncate">
            {hasMarketCapData ? "· Market Cap" : "· All only"}
          </span>
        </span>
        <button
          type="button"
          onClick={() => onChangeSortMode(sortMode === "market_cap" ? "alpha" : "market_cap")}
          disabled={!hasMarketCapData && sortMode !== "market_cap"}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:text-cyan-600 dark:hover:text-cyan-400 disabled:opacity-50 shrink-0"
          title="Toggle stock list ordering (presets always follow Market Cap)"
        >
          <ArrowDownWideNarrow className="w-3 h-3" />
          <span>{sortMode === "market_cap" && hasMarketCapData ? "MCap ↓" : "A–Z"}</span>
        </button>
      </div>

      <div
        role="group"
        aria-label="Live index watchlist presets"
        className="flex flex-wrap items-center gap-1"
      >
        {PRESETS.map((preset) => {
          const disabled = preset.mode !== "all" && !hasMarketCapData;
          const active = isPresetActive(preset.mode, preset.value);
          const count = computePresetCount(totalCount, preset.mode, preset.value);
          return (
            <button
              key={preset.key}
              type="button"
              disabled={disabled}
              aria-pressed={active}
              title={
                disabled
                  ? "Market cap data unavailable for this index — only All is supported"
                  : active
                    ? `Active rule in ${targetWatchlistName} (${count} stocks) — click to remove or detach`
                    : `Subscribe ${targetWatchlistName} to live ${
                        preset.mode === "all" ? `All (${count})` : `Top ${preset.label} (${count})`
                      } by Market Cap`
              }
              onClick={() => {
                if (active) {
                  setConfirmOpen((prev) => !prev);
                } else {
                  setConfirmOpen(false);
                  onApplyPreset(preset.mode, preset.value);
                }
              }}
              className={`inline-flex items-center gap-1 px-2 ${
                compact ? "py-1" : "py-1.5"
              } rounded-md font-mono text-[11px] font-medium border transition-colors touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 ${
                active
                  ? "border-cyan-500 bg-cyan-50 dark:bg-cyan-950/40 text-cyan-700 dark:text-cyan-300 font-semibold"
                  : disabled
                    ? "border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-600 cursor-not-allowed"
                    : "border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-cyan-500/60"
              }`}
            >
              {active && <Check className="w-3 h-3 shrink-0" />}
              <span>{preset.label}</span>
            </button>
          );
        })}

        <button
          type="button"
          disabled={!hasMarketCapData}
          aria-pressed={isCustomActive}
          title={
            hasMarketCapData
              ? "Configure a custom live count or percentage rule"
              : "Market cap data unavailable for this index"
          }
          onClick={() => setCustomOpen(true)}
          className={`inline-flex items-center gap-1 px-2 ${
            compact ? "py-1" : "py-1.5"
          } rounded-md text-[11px] font-medium border transition-colors touch-manipulation ${
            isCustomActive
              ? "border-cyan-500 bg-cyan-50 dark:bg-cyan-950/40 text-cyan-700 dark:text-cyan-300 font-semibold"
              : !hasMarketCapData
                ? "border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-600 cursor-not-allowed"
                : "border-dashed border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-cyan-500/60"
          }`}
        >
          <SlidersHorizontal className="w-3 h-3 shrink-0" />
          <span>
            {isCustomActive && activeRule
              ? activeRule.mode === "top_pct"
                ? `${activeRule.value}%`
                : `Top ${activeRule.value}`
              : "Custom"}
          </span>
        </button>
      </div>

      {!hasMarketCapData && (
        <p className="text-[11px] text-amber-600 dark:text-amber-400">
          Market cap data unavailable — only “All” live rule supported.
        </p>
      )}

      {confirmOpen && activeRule && (
        <div
          ref={confirmRef}
          role="menu"
          className="absolute left-3 right-3 top-full mt-1 z-40 rounded-xl bg-white dark:bg-[#131b2b] border border-slate-200 dark:border-slate-700 shadow-2xl p-1.5 space-y-0.5 text-xs"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setConfirmOpen(false);
              onConvertRuleToStatic();
            }}
            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/70"
          >
            <Unlink className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
            <span>Convert to static symbols</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setConfirmOpen(false);
              onRemoveRule();
            }}
            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30"
          >
            <Trash2 className="w-3.5 h-3.5 shrink-0" />
            <span>Remove {indexId} live rule</span>
          </button>
        </div>
      )}

      <CustomPresetPopover
        open={customOpen}
        indexId={indexId}
        indexLabel={indexLabel}
        totalCount={totalCount}
        targetWatchlistName={targetWatchlistName}
        initialRule={activeRule}
        onApply={(mode, value) => onApplyPreset(mode, value)}
        onClose={() => setCustomOpen(false)}
      />
    </div>
  );
}
