import type {
  PortfolioAnalyticsResult,
  PortfolioDocument,
} from "../types/portfolio";
import {
  getUtcTodayIsoDate,
  parsePortfolioDocumentWire,
  toPortfolioDocumentWire,
} from "./portfolioEngine";
import { neutralizeCsvFormula } from "./csvSafety";

export type PortfolioTabKey = "active" | "closed" | "lots";

function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  const str = String(value);
  const formulaSafe = neutralizeCsvFormula(str);
  if (/[",\n\r]/.test(formulaSafe)) {
    return `"${formulaSafe.replace(/"/g, '""')}"`;
  }
  return formulaSafe;
}

function toCsvLine(cells: readonly (string | number | null | undefined)[]): string {
  return cells.map(escapeCsvCell).join(",");
}

export function buildPortfolioTabCsv(
  tab: PortfolioTabKey,
  analytics: PortfolioAnalyticsResult
): string {
  if (tab === "active") {
    const header = toCsvLine([
      "Interval ID",
      "Symbol",
      "Strategy ID",
      "Added Date",
      "Alloc per Signal ($)",
      "Fee (%)",
      "Initial SL (%)",
      "Time Stop (bars)",
      "Re-Arm Depth (σ)",
      "Regime Status",
      "Open Cohorts",
      "Active Invested ($)",
      "Market Value ($)",
      "Valuation Source",
      "Unrealized P&L ($)",
      "Realized P&L ($)",
      "Total Net P&L ($)",
      "Fees Paid ($)",
    ]);
    const rows = analytics.activeRows.map((row) => {
      const iv = row.interval;
      return toCsvLine([
        iv.intervalId,
        iv.symbol,
        iv.strategyId,
        iv.addedAt,
        iv.strategyParams.allocation.toFixed(2),
        iv.strategyParams.feePct.toFixed(4),
        iv.strategyParams.slPct.toFixed(2),
        iv.strategyParams.timeStopBars,
        iv.strategyParams.reArmDepth.toFixed(2),
        row.simulation?.status.label ?? (row.hasFailedLoad ? "LOAD ERROR" : "LOADING"),
        row.openCohorts.length,
        row.openCostBasisDollars.toFixed(2),
        row.marketValueDollars.toFixed(2),
        row.openCohorts.length === 0
          ? "N/A"
          : row.usingLivePrice
            ? "LIVE QUOTE"
            : "1D CLOSE",
        row.unrealizedPnlDollars.toFixed(2),
        row.realizedPnlDollars.toFixed(2),
        row.totalNetPnlDollars.toFixed(2),
        row.totalFeesDollars.toFixed(2),
      ]);
    });
    return [header, ...rows].join("\n");
  }

  if (tab === "closed") {
    const header = toCsvLine([
      "Interval ID",
      "Symbol",
      "Added Date",
      "Removed Date",
      "Duration (days)",
      "Liquidation Source",
      "Exit Quote Override",
      "Alloc per Signal ($)",
      "Closed Cohorts",
      "Win Rate (%)",
      "Realized P&L ($)",
      "Fees Paid ($)",
      "Return on Peak Capital (%)",
    ]);
    const rows = analytics.closedRows.map((row) => {
      const iv = row.interval;
      return toCsvLine([
        iv.intervalId,
        iv.symbol,
        iv.addedAt,
        iv.removedAt ?? "",
        row.durationDays,
        row.liquidationType,
        iv.exitPriceOverride !== null ? iv.exitPriceOverride.toString() : "",
        iv.strategyParams.allocation.toFixed(2),
        row.totalTrades,
        row.winRatePct.toFixed(2),
        row.realizedPnlDollars.toFixed(2),
        row.totalFeesDollars.toFixed(2),
        row.returnOnPeakCapitalPct.toFixed(2),
      ]);
    });
    return [header, ...rows].join("\n");
  }

  const header = toCsvLine([
    "Interval ID",
    "Symbol",
    "Membership Status",
    "Cohort ID",
    "Cohort Status",
    "Entry Date",
    "Entry Price",
    "Exit Date",
    "Allocation ($)",
    "Open Remaining (%)",
    "Remaining Qty",
    "Live Valuation Price",
    "Realized P&L ($)",
    "Unrealized P&L ($)",
    "Total Net P&L ($)",
    "ROI (%)",
    "Fees Paid ($)",
    "Executed Legs",
    "Data Flags",
  ]);
  const rows = analytics.executionLots.map((lot) =>
    toCsvLine([
      lot.intervalId,
      lot.symbol,
      lot.intervalStatus,
      lot.cohortId,
      lot.cohortStatus,
      lot.entryIsoDate,
      lot.entryPrice.toFixed(6),
      lot.exitIsoDate ?? "",
      lot.allocationDollars.toFixed(2),
      lot.remainingPct.toFixed(2),
      lot.remainingQty.toFixed(6),
      lot.liveValuationPrice !== null ? lot.liveValuationPrice.toFixed(6) : "",
      lot.realizedPnlDollars.toFixed(2),
      lot.unrealizedPnlDollars.toFixed(2),
      lot.totalPnlDollars.toFixed(2),
      lot.roiPct.toFixed(2),
      lot.totalFeesDollars.toFixed(2),
      lot.legs.filter((l) => l.status === "executed").length,
      lot.flags.join("|"),
    ])
  );
  return [header, ...rows].join("\n");
}

function triggerBlobDownload(
  content: string,
  mimeType: string,
  filename: string
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function downloadPortfolioTabCsv(
  tab: PortfolioTabKey,
  analytics: PortfolioAnalyticsResult
): string {
  const csv = buildPortfolioTabCsv(tab, analytics);
  const filename = `fractanomics-portfolio-${tab}-${getUtcTodayIsoDate()}.csv`;
  triggerBlobDownload(csv, "text/csv;charset=utf-8", filename);
  return filename;
}

export function serializePortfolioBackupJson(
  document: PortfolioDocument
): string {
  return `${JSON.stringify(toPortfolioDocumentWire(document), null, 2)}\n`;
}

export function downloadPortfolioBackupJson(
  document: PortfolioDocument
): string {
  const json = serializePortfolioBackupJson(document);
  const filename = `fractanomics-portfolio-backup-${getUtcTodayIsoDate()}.json`;
  triggerBlobDownload(json, "application/json;charset=utf-8", filename);
  return filename;
}

export function parsePortfolioBackupJson(
  rawText: string,
  allowedSymbols?: ReadonlySet<string>
):
  | { ok: true; document: PortfolioDocument }
  | { ok: false; error: string } {
  let decoded: unknown;
  try {
    decoded = JSON.parse(rawText);
  } catch {
    return {
      ok: false,
      error: "Selected file is not valid JSON.",
    };
  }

  try {
    const document = parsePortfolioDocumentWire(decoded, allowedSymbols);
    return { ok: true, document };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : "Backup file failed portfolio schema validation.",
    };
  }
}
