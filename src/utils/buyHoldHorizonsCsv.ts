import type { BuyHoldHorizonResult } from "../types/market";
import { rowToCsv } from "./strategyCsv";

export const BUY_HOLD_HORIZONS_CSV_HEADERS = [
  "horizon_id",
  "horizon_label",
  "requested_start_date",
  "effective_start_date",
  "end_date",
  "elapsed_years",
  "capital_span_days",
  "status",
  "return_basis",
  "strategy_id",
  "market_id",
  "currency_code",
  "buy_per_trade",
  "selection_mode",
  "entries_count",
  "capital_deployed",
  "bh_profit",
  "total_return_pct",
  "xirr_pct",
  "delta_xirr_vs_active_pp",
  "delta_return_vs_active_pp",
  "eligible_count",
  "market_total_assets",
  "excluded_count",
  "start_year_end_date",
  "start_year_entries_count",
  "start_year_capital_deployed",
  "start_year_bh_profit",
  "start_year_return_pct",
] as const;

export interface BuyHoldHorizonsCsvInput {
  horizons: readonly BuyHoldHorizonResult[];
  strategyId: string;
  marketId: string;
  ruleTag?: string | null;
  currencyCode: string;
  buyPerTrade: number;
  selectionMode: "all" | "custom_subset";
  activeXirrPct: number | null;
  activeReturnPct: number | null;
  asOfEndDate: string | null;
}

function sanitizeFilenameToken(raw: string, fallback: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned || fallback;
}

export function buildBuyHoldHorizonsCsvFilename({
  marketId,
  ruleTag,
  strategyId,
  buyPerTrade,
  currencyCode,
  asOfEndDate,
}: Pick<
  BuyHoldHorizonsCsvInput,
  "marketId" | "ruleTag" | "strategyId" | "buyPerTrade" | "currencyCode" | "asOfEndDate"
>): string {
  const safeMarket = sanitizeFilenameToken(marketId, "scope");
  const safeRule = ruleTag ? sanitizeFilenameToken(ruleTag, "") : "";
  const safeStrategy = sanitizeFilenameToken(strategyId, "strategy");
  const safeCcy = sanitizeFilenameToken(currencyCode, "usd");
  const safeAlloc = Number.isFinite(buyPerTrade) ? Math.round(buyPerTrade) : 0;
  const safeAsOf = sanitizeFilenameToken(asOfEndDate ?? "latest", "latest");
  const marketPart = safeRule ? `${safeMarket}_${safeRule}` : safeMarket;
  return `bh_profit_horizons_${marketPart}_${safeStrategy}_${safeAlloc}${safeCcy}_asof_${safeAsOf}.csv`;
}

export function computeHorizonDeltas(
  horizon: Pick<BuyHoldHorizonResult, "status" | "xirr_pct" | "total_return_pct">,
  activeXirrPct: number | null,
  activeReturnPct: number | null
): {
  deltaXirrPp: number | null;
  deltaReturnPp: number | null;
} {
  if (horizon.status !== "ready") {
    return { deltaXirrPp: null, deltaReturnPp: null };
  }
  const deltaXirrPp =
    horizon.xirr_pct !== null && activeXirrPct !== null && Number.isFinite(activeXirrPct)
      ? horizon.xirr_pct - activeXirrPct
      : null;
  const deltaReturnPp =
    horizon.total_return_pct !== null &&
    activeReturnPct !== null &&
    Number.isFinite(activeReturnPct)
      ? horizon.total_return_pct - activeReturnPct
      : null;
  return { deltaXirrPp, deltaReturnPp };
}

export function buildBuyHoldHorizonsCsv(input: BuyHoldHorizonsCsvInput): string {
  const cleanRuleTag = input.ruleTag?.trim() ?? "";
  const marketIdCell = cleanRuleTag ? `${input.marketId}|${cleanRuleTag}` : input.marketId;
  const lines: string[] = [rowToCsv([...BUY_HOLD_HORIZONS_CSV_HEADERS])];
  for (const h of input.horizons) {
    if (h.status === "pending") continue;
    const { deltaXirrPp, deltaReturnPp } = computeHorizonDeltas(
      h,
      input.activeXirrPct,
      input.activeReturnPct
    );
    lines.push(
      rowToCsv([
        h.horizon_id,
        h.horizon_label,
        h.requested_start_date,
        h.effective_start_date ?? "",
        h.end_date ?? "",
        h.elapsed_years ?? "",
        h.capital_span_days ?? "",
        h.status,
        h.return_basis,
        input.strategyId,
        marketIdCell,
        input.currencyCode,
        input.buyPerTrade,
        input.selectionMode,
        h.entries_count,
        h.capital_deployed,
        h.bh_profit,
        h.total_return_pct ?? "",
        h.xirr_pct ?? "",
        deltaXirrPp !== null ? Number(deltaXirrPp.toFixed(6)) : "",
        deltaReturnPp !== null ? Number(deltaReturnPp.toFixed(6)) : "",
        h.eligible_count,
        h.market_total_assets,
        h.excluded_count,
        h.start_year_end_date ?? "",
        h.start_year_entries_count,
        h.start_year_capital_deployed,
        h.start_year_bh_profit,
        h.start_year_return_pct ?? "",
      ])
    );
  }
  return lines.join("\n");
}

export function downloadBuyHoldHorizonsCsv(input: BuyHoldHorizonsCsvInput): void {
  const csv = buildBuyHoldHorizonsCsv(input);
  const filename = buildBuyHoldHorizonsCsvFilename(input);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
