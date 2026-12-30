import type {
  AssetStrategyStatus,
  AssetStrategyStatusCode,
  StrategyId,
} from "../../strategies/types";
import type { CatalogInstrument, InstrumentSummary } from "../../types/market";

export type WatchlistTab =
  | "pinned"
  | "portfolio"
  | "indices"
  | "stocks"
  | "commodities"
  | "etfs"
  | "crypto"
  | "crypto_etfs";

export type SidebarScope = "watchlists" | "positions" | "markets";

export type StockSignalFilter = "all" | AssetStrategyStatusCode;

export interface WatchlistDisplayRow {
  symbol: string;
  name: string;
  upstreamSymbol: string;
  category: string;
  currency: string;
  decimals: number;
  group: CatalogInstrument["group"];
  indices?: string[];
  quote: InstrumentSummary | null;
}

export const ALL_WATCHLIST_TABS: readonly WatchlistTab[] = [
  "pinned",
  "portfolio",
  "indices",
  "stocks",
  "commodities",
  "etfs",
  "crypto",
  "crypto_etfs",
];

export const PRIMARY_MARKET_TABS: ReadonlyArray<{
  id: WatchlistTab;
  label: string;
}> = [
  { id: "indices", label: "Indices" },
  { id: "stocks", label: "Stocks" },
  { id: "commodities", label: "Commodities" },
  { id: "crypto", label: "Crypto" },
];

export const SECONDARY_MARKET_TABS: ReadonlyArray<{
  id: WatchlistTab;
  label: string;
  shortLabel: string;
}> = [
  { id: "etfs", label: "ETFs", shortLabel: "ETFs" },
  { id: "crypto_etfs", label: "Crypto ETFs", shortLabel: "C-ETFs" },
];

export const SIGNAL_FILTER_DEFS: ReadonlyArray<{
  id: StockSignalFilter;
  label: string;
}> = [
  { id: "all", label: "All" },
  { id: "entry_signal", label: "Entry" },
  { id: "awaiting_speed", label: "Wait Spd" },
  { id: "primed", label: "Primed" },
  { id: "open", label: "Open" },
  { id: "rearm_pending", label: "Re-Arm" },
];

export const MAX_SEARCH_CURATED_ROWS = 50;

export const SIDEBAR_STATE_STORAGE_KEY = "fractanomics.sidebar.state";

export function tabToScope(tab: WatchlistTab): SidebarScope {
  if (tab === "pinned") return "watchlists";
  if (tab === "portfolio") return "positions";
  return "markets";
}

export function isValidWatchlistTab(value: unknown): value is WatchlistTab {
  return (
    typeof value === "string" &&
    (ALL_WATCHLIST_TABS as readonly string[]).includes(value)
  );
}

export function statusPillClasses(code: AssetStrategyStatusCode): string {
  switch (code) {
    case "entry_signal":
      return "bg-cyan-50 dark:bg-cyan-950/60 border-cyan-500/70 text-cyan-700 dark:text-cyan-300";
    case "awaiting_speed":
      return "bg-violet-50 dark:bg-violet-950/45 border-violet-500/60 text-violet-700 dark:text-violet-300";
    case "open":
      return "bg-emerald-50 dark:bg-emerald-950/50 border-emerald-500/70 text-emerald-700 dark:text-emerald-300";
    case "primed":
      return "bg-sky-50 dark:bg-sky-950/40 border-sky-500/60 text-sky-700 dark:text-sky-300";
    case "rearm_pending":
      return "bg-amber-50 dark:bg-amber-950/40 border-amber-500/60 text-amber-700 dark:text-amber-300";
    case "insufficient":
    case "flat":
    default:
      return "bg-slate-50 dark:bg-[#0b0f17] border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400";
  }
}

export function signalDotClass(code: AssetStrategyStatusCode): string {
  switch (code) {
    case "entry_signal":
      return "bg-cyan-500 dark:bg-cyan-400";
    case "awaiting_speed":
      return "bg-violet-500 dark:bg-violet-400";
    case "open":
      return "bg-emerald-500 dark:bg-emerald-400";
    case "primed":
      return "bg-sky-500 dark:bg-sky-400";
    case "rearm_pending":
      return "bg-amber-500 dark:bg-amber-400";
    case "insufficient":
    case "flat":
    default:
      return "bg-slate-400 dark:bg-slate-500";
  }
}

export function getSignalFilterDefs(
  strategyId?: StrategyId | null
): ReadonlyArray<{ id: StockSignalFilter; label: string }> {
  if (strategyId === "ha_ma_1m") {
    return [
      { id: "all", label: "All" },
      { id: "entry_signal", label: "Entry" },
      { id: "awaiting_speed", label: "Wait MAs" },
      { id: "primed", label: "HA Red" },
      { id: "open", label: "Open" },
    ];
  }
  return SIGNAL_FILTER_DEFS;
}

export function formatCompactSignalLabel(status: AssetStrategyStatus): string {
  const isHaMa = status.strategyId === "ha_ma_1m";
  switch (status.code) {
    case "entry_signal":
      return "ENTRY";
    case "open":
      return status.openCohortCount > 0
        ? `OPEN ×${status.openCohortCount}`
        : "OPEN";
    case "awaiting_speed":
      return isHaMa ? "WAIT MAs" : "WAIT SPD";
    case "primed":
      return isHaMa ? "HA RED" : "PRIMED";
    case "rearm_pending":
      return "RE-ARM";
    case "insufficient":
      return isHaMa ? "< 200D/2M" : "< 200D";
    case "flat":
    default:
      return "FLAT";
  }
}
