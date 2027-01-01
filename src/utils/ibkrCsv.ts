import type {
  IbkrCashBalance,
  IbkrCashFlow,
  IbkrPositionViewRow,
  IbkrTrade,
} from "../types/ibkr";
import { neutralizeCsvFormula } from "./csvSafety";

export type IbkrTabKey = "positions" | "trades" | "cash" | "flows";

function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  const safe = neutralizeCsvFormula(String(value));
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function triggerDownload(filename: string, csv: string): void {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function buildIbkrTabCsv(
  tab: IbkrTabKey,
  accountLabel: string,
  baseCurrency: string,
  data: {
    positions: readonly IbkrPositionViewRow[];
    trades: readonly IbkrTrade[];
    cashBalances: readonly IbkrCashBalance[];
    cashFlows: readonly IbkrCashFlow[];
  }
): string {
  const rows: Array<Array<string | number | null | undefined>> = [];

  if (tab === "positions") {
    rows.push([
      "Account",
      "Symbol",
      "IBKR Symbol",
      "Asset Class",
      "Currency",
      "Quantity",
      "Avg Cost",
      "Mark Price",
      "Price Source",
      `Value (${baseCurrency})`,
      "Weight (% NAV)",
      `Unrealized P&L (${baseCurrency})`,
      "Unrealized %",
    ]);
    for (const p of data.positions) {
      const hasCost = p.costBasisAvailable && p.displayUnrealizedBase !== null;
      rows.push([
        accountLabel,
        p.portal_symbol ?? p.ibkr_symbol,
        p.ibkr_symbol,
        p.asset_category,
        p.currency,
        p.quantity,
        hasCost ? p.avg_cost.toFixed(4) : "",
        p.markPrice.toFixed(4),
        p.usingLive ? "LIVE" : "EOD",
        p.displayValueBase.toFixed(2),
        p.weightNavPct !== null && Number.isFinite(p.weightNavPct)
          ? p.weightNavPct.toFixed(2)
          : "",
        hasCost ? p.displayUnrealizedBase!.toFixed(2) : "",
        hasCost && p.displayUnrealizedPct !== null
          ? p.displayUnrealizedPct.toFixed(2)
          : "",
      ]);
    }
  } else if (tab === "trades") {
    rows.push([
      "Account",
      "Date (UTC)",
      "Symbol",
      "Side",
      "Quantity",
      "Price",
      "Currency",
      "Commission",
      `Realized P&L (${baseCurrency})`,
    ]);
    for (const t of data.trades) {
      rows.push([
        accountLabel,
        t.date_time,
        t.portal_symbol ?? t.ibkr_symbol,
        t.side,
        t.quantity,
        t.trade_price.toFixed(4),
        t.currency,
        t.commission.toFixed(2),
        t.realized_pnl_base.toFixed(2),
      ]);
    }
  } else if (tab === "cash") {
    rows.push([
      "Account",
      "Currency",
      "Ending Cash",
      `FX Rate to ${baseCurrency}`,
      `Base Value (${baseCurrency})`,
      "YTD Interest",
      "YTD Dividends",
    ]);
    for (const c of data.cashBalances) {
      rows.push([
        accountLabel,
        c.currency,
        c.ending_cash.toFixed(2),
        c.fx_rate_to_base.toFixed(4),
        c.base_value.toFixed(2),
        c.interest_ytd.toFixed(2),
        c.dividends_ytd.toFixed(2),
      ]);
    }
  } else {
    rows.push([
      "Account",
      "Date",
      "Type",
      "Symbol",
      "Description",
      "Currency",
      "Gross",
      "Withholding Tax",
      `Net (${baseCurrency})`,
    ]);
    for (const f of data.cashFlows) {
      rows.push([
        accountLabel,
        f.date,
        f.flow_type,
        f.portal_symbol ?? f.ibkr_symbol ?? "",
        f.description,
        f.currency,
        f.gross_amount.toFixed(2),
        f.withholding_tax.toFixed(2),
        f.net_amount_base.toFixed(2),
      ]);
    }
  }

  return rows.map((r) => r.map(escapeCsvCell).join(",")).join("\n") + "\n";
}

export function downloadIbkrTabCsv(
  tab: IbkrTabKey,
  accountLabel: string,
  baseCurrency: string,
  data: {
    positions: readonly IbkrPositionViewRow[];
    trades: readonly IbkrTrade[];
    cashBalances: readonly IbkrCashBalance[];
    cashFlows: readonly IbkrCashFlow[];
  }
): void {
  const dateStamp = new Date().toISOString().slice(0, 10);
  const csv = buildIbkrTabCsv(tab, accountLabel, baseCurrency, data);
  triggerDownload(`ibkr-${tab}-${dateStamp}.csv`, csv);
}
