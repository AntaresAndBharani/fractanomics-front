export type RecentEntryWindow = "today" | "3d" | "1w" | "2w";
export const RECENT_ENTRY_WINDOWS: readonly RecentEntryWindow[] = [
  "today",
  "3d",
  "1w",
  "2w",
];
export type RecentEntryKind = "signal" | "executed";
export type RecentEntryTradeStatus =
  | "signal_pending"
  | "open"
  | "closed_tp"
  | "closed_sl"
  | "closed_time_stop";

export interface RecentEntryStrategyDescriptor {
  strategy_id: string;
  name: string;
  short_name: string;
}

export interface RecentEntryItem {
  symbol: string;
  name: string;
  group: string | null;
  category: string | null;
  indices: string[];
  currency: string;
  decimals: number;
  market_cap: number | null;
  curated: boolean;
  strategy_id: string;
  entry_kind: RecentEntryKind;
  signal_date: string;
  entry_date: string | null;
  entry_price: number | null;
  current_price: number;
  return_since_entry_pct: number | null;
  trade_status: RecentEntryTradeStatus;
  exit_date: string | null;
  exit_price: number | null;
  z_score: number | null;
  norm_value: number | null;
  last_closed_date: string;
  age_calendar_days: number;
  windows: RecentEntryWindow[];
  earliest_window: RecentEntryWindow;
}

export interface RecentEntriesPayload {
  as_of_date: string;
  built_at: string;
  cached: boolean;
  scanned_count: number;
  missing_data_count: number;
  total_universe_count: number;
  strategies: RecentEntryStrategyDescriptor[];
  counts: {
    by_window: Record<string, number>;
    by_strategy: Record<string, number>;
    total_entries: number;
    unique_assets: number;
  };
  entries: RecentEntryItem[];
}

export interface RecentEntriesStreamRequest {
  strategy_ids?: string[];
  extra_symbols?: string[];
  refresh?: boolean;
}

export type RecentEntriesStreamFrame =
  | {
      type: "meta";
      request_id: string;
      as_of_date: string;
      total_universe_count: number;
      strategies: Array<{ strategy_id: string; name: string; short_name?: string }>;
    }
  | { type: "progress"; loaded: number; total: number; stage: string }
  | { type: "result"; payload: RecentEntriesPayload }
  | { type: "done"; cached: boolean; duration_ms: number }
  | { type: "error"; code: string; message: string };
