import type { AssetClass, CatalogGroup } from "./market";

export const IBKR_WATCHLIST_ID = "__ibkr_holdings__";
export const IBKR_WATCHLIST_NAME = "IBKR Holdings";
export const IBKR_MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export function isReadOnlyWatchlistId(id: string | null | undefined): boolean {
  return id === IBKR_WATCHLIST_ID;
}

export interface IbkrConnectionUpsertPayload {
  flex_token?: string | null;
  query_id: string;
  token_expires_at?: string | null;
  test_sync: boolean;
}

export interface IbkrConnectionStatus {
  connected: boolean;
  has_snapshot: boolean;
  encryption_configured: boolean;
  token_hint: string | null;
  query_id: string | null;
  token_expires_at: string | null;
  token_expiring_soon: boolean;
  token_expired: boolean;
  last_synced_at: string | null;
  last_sync_source: "flex_api" | "xml_upload" | null;
  last_sync_error: string | null;
  last_sync_error_code: string | null;
  account_ids: string[];
}

export interface IbkrResolvedInstrument {
  symbol: string;
  name: string;
  category: string;
  group: CatalogGroup;
  asset_class: AssetClass;
  currency: string;
  decimals: number;
  provider: string;
  upstream_symbol: string;
}

export interface IbkrPosition {
  account_id: string;
  ibkr_symbol: string;
  portal_symbol: string | null;
  mapped: boolean;
  description: string;
  asset_category: string;
  listing_exchange: string;
  isin: string;
  conid: string;
  currency: string;
  quantity: number;
  multiplier: number;
  avg_cost: number;
  eod_price: number;
  position_value_native: number;
  position_value_base: number;
  cost_basis_base: number;
  cost_basis_available?: boolean;
  unrealized_pnl_base: number;
  unrealized_pnl_pct: number;
  fx_rate_to_base: number;
  report_date: string | null;
}

export interface IbkrTrade {
  trade_id: string;
  account_id: string;
  trade_date: string;
  date_time: string;
  ibkr_symbol: string;
  portal_symbol: string | null;
  mapped: boolean;
  description: string;
  asset_category: string;
  side: "BUY" | "SELL" | "OTHER";
  quantity: number;
  trade_price: number;
  proceeds: number;
  commission: number;
  currency: string;
  realized_pnl_base: number;
  fx_rate_to_base: number;
}

export interface IbkrCashBalance {
  account_id: string;
  currency: string;
  ending_cash: number;
  fx_rate_to_base: number;
  base_value: number;
  interest_ytd: number;
  dividends_ytd: number;
}

export interface IbkrCashFlow {
  transaction_id: string;
  account_id: string;
  date: string;
  flow_type: string;
  ibkr_symbol: string | null;
  portal_symbol: string | null;
  description: string;
  currency: string;
  gross_amount: number;
  withholding_tax: number;
  net_amount_base: number;
  fx_rate_to_base: number;
}

export interface IbkrNavPoint {
  date: string;
  total_base: number;
  cash_base: number;
  stock_base: number;
}

export interface IbkrAccountSummary {
  account_id: string;
  account_alias: string;
  base_currency: string;
  report_date: string | null;
  nav_base: number;
  invested_base: number;
  cash_base: number;
  unrealized_pnl_base: number;
  unrealized_pnl_pct: number;
  realized_pnl_base: number;
  mapped_positions_count: number;
  unmapped_positions_count: number;
  cost_basis_positions_count?: number;
  missing_cost_basis_count?: number;
}

export interface IbkrAccountData {
  summary: IbkrAccountSummary;
  positions: IbkrPosition[];
  trades: IbkrTrade[];
  cash_balances: IbkrCashBalance[];
  cash_flows: IbkrCashFlow[];
  nav_history: IbkrNavPoint[];
}

export interface IbkrSnapshotDocument {
  schema_version: 1;
  synced_at: string;
  source: "flex_api" | "xml_upload";
  statement_from: string | null;
  statement_to: string | null;
  accounts: IbkrAccountData[];
  resolved_instruments: IbkrResolvedInstrument[];
}

export interface IbkrSyncResponse {
  status: IbkrConnectionStatus;
  snapshot: IbkrSnapshotDocument;
}

export interface IbkrPositionViewRow extends IbkrPosition {
  markPrice: number;
  usingLive: boolean;
  liveSkippedReason: "currency_mismatch" | null;
  liveQuoteCurrency: string | null;
  costBasisAvailable: boolean;
  displayValueBase: number;
  displayUnrealizedBase: number | null;
  displayUnrealizedPct: number | null;
  intradayDeltaBase: number;
  weightNavPct: number | null;
}

export interface IbkrHoldingSummary {
  symbol: string;
  valueBase: number;
  baseCurrency: string;
  quantity: number;
  avgCost: number | null;
  costBasisAvailable: boolean;
  nativeCurrency: string;
  unrealizedPnlBase: number | null;
  unrealizedPnlPct: number | null;
  usingLive: boolean;
  accountCount: number;
  weightNavPct?: number | null;
}

export function maskIbkrAccountId(accountId: string, masked: boolean): string {
  if (!masked) return accountId;
  const trimmed = accountId.trim();
  if (trimmed.length <= 4) return "****";
  return `${trimmed[0]}***${trimmed.slice(-4)}`;
}
