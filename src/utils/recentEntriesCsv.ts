import type { RecentEntryItem } from "../types/entries";
import type { IbkrHoldingSummary } from "../types/ibkr";
import { neutralizeCsvFormula } from "./csvSafety";
import { toUsdMarketCap } from "./marketCap";

const HEADERS = [
  "Symbol",
  "Name",
  "Market",
  "Strategy",
  "Kind",
  "Status",
  "Signal Date",
  "Entry Date",
  "Entry Price",
  "Current Price",
  "Return Since Entry %",
  "Exit Date",
  "Exit Price",
  "Currency",
  "Market Cap (USD)",
  "Market Cap (Native)",
  "In IBKR Portfolio",
  "IBKR Value",
  "IBKR Currency",
  "IBKR Weight (% NAV)",
  "Confluence",
] as const;

export function csvEscape(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  // Guard against spreadsheet formula injection (=, +, -, @, tab, CR triggers)
  const text = neutralizeCsvFormula(String(value));
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function buildRecentEntriesCsv(
  rows: readonly RecentEntryItem[],
  strategyLabel: (strategyId: string) => string = (id) => id,
  ibkrHoldingsBySymbol?: ReadonlyMap<string, IbkrHoldingSummary>,
  ibkrHeldSymbols?: ReadonlySet<string>,
  confluenceSymbols?: ReadonlySet<string>
): string {
  const lines = [HEADERS.join(",")];
  for (const r of rows) {
    const usdCap = toUsdMarketCap(r.market_cap, r.currency);
    const sym = r.symbol.trim().toUpperCase();
    const holding = ibkrHoldingsBySymbol?.get(sym);
    const inIbkr =
      Boolean(holding) ||
      Boolean(ibkrHeldSymbols?.has(sym) || ibkrHeldSymbols?.has(r.symbol));
    const isConfluence = Boolean(confluenceSymbols?.has(sym));
    lines.push(
      [
        r.symbol,
        r.name,
        r.indices.length > 0 ? r.indices.join("|") : (r.group ?? ""),
        strategyLabel(r.strategy_id),
        r.entry_kind,
        r.trade_status,
        r.signal_date,
        r.entry_date,
        r.entry_price,
        r.current_price,
        r.return_since_entry_pct === null
          ? null
          : r.return_since_entry_pct.toFixed(2),
        r.exit_date,
        r.exit_price,
        r.currency,
        usdCap === null ? null : Math.round(usdCap),
        r.market_cap === null ? null : Math.round(r.market_cap),
        inIbkr ? "Yes" : "No",
        holding ? holding.valueBase.toFixed(2) : null,
        holding ? holding.baseCurrency : null,
        holding?.weightNavPct != null && Number.isFinite(holding.weightNavPct)
          ? holding.weightNavPct.toFixed(2)
          : null,
        isConfluence ? "Yes" : "No",
      ]
        .map(csvEscape)
        .join(",")
    );
  }
  return `${lines.join("\r\n")}\r\n`;
}

export function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
