import type { ExecutionLeg, StrategySimulationResult, TradeCohort } from "../strategies/types";

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) {
    return "";
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : "";
  }
  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }
  const str = value;
  // Guard against spreadsheet formula injection on string cells starting with =, @, tab, or CR
  const safe = /^[=@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function rowToCsv(cells: ReadonlyArray<string | number | boolean | null | undefined>): string {
  return cells.map(escapeCsvCell).join(",");
}

const CSV_HEADERS = [
  "record_type",
  "symbol",
  "strategy_id",
  "cohort_number",
  "cohort_id",
  "cohort_status",
  "overlaps_other",
  "overlapping_count_at_entry",
  "entry_allocation_usd",
  "initial_stop_price",
  "active_stop_price",
  "remaining_pct",
  "leg_type",
  "leg_status",
  "leg_label",
  "signal_date",
  "target_date",
  "exec_date",
  "fill_price",
  "qty",
  "pct_of_initial",
  "fee_usd",
  "gross_pnl_usd",
  "net_pnl_usd",
  "roi_pct",
  "bar_flags",
  "note",
] as const;

function buildCohortRow(
  sim: StrategySimulationResult,
  cohort: TradeCohort
): string {
  return rowToCsv([
    "COHORT",
    sim.symbol,
    sim.strategyId,
    cohort.cohortNumber,
    cohort.id,
    cohort.status,
    cohort.overlapsAnyOther,
    cohort.overlappingCountAtEntry,
    cohort.entryAllocation,
    cohort.initialStopPrice,
    cohort.activeStopPrice,
    cohort.remainingPct,
    "",
    "",
    `Cohort #T${cohort.cohortNumber}`,
    cohort.entrySignalIsoDate,
    "",
    cohort.entryIsoDate,
    cohort.entryPrice,
    cohort.initialQty,
    100,
    cohort.totalFeesDollars,
    cohort.totalPnlDollars + cohort.totalFeesDollars,
    cohort.totalPnlDollars,
    cohort.roiPct,
    cohort.flaggedReasons.join("|"),
    cohort.exitIsoDate ? `Exited ${cohort.exitIsoDate}` : "Open cohort",
  ]);
}

function buildLegRow(
  sim: StrategySimulationResult,
  cohort: TradeCohort,
  leg: ExecutionLeg
): string {
  return rowToCsv([
    "LEG",
    sim.symbol,
    sim.strategyId,
    cohort.cohortNumber,
    cohort.id,
    cohort.status,
    cohort.overlapsAnyOther,
    cohort.overlappingCountAtEntry,
    cohort.entryAllocation,
    cohort.initialStopPrice,
    cohort.activeStopPrice,
    cohort.remainingPct,
    leg.type,
    leg.status,
    leg.label,
    leg.signalIsoDate,
    leg.targetIsoDate,
    leg.execIsoDate,
    leg.price,
    leg.qty,
    leg.pctOfInitial,
    leg.feeDollars,
    leg.grossPnlDollars,
    leg.netPnlDollars,
    leg.returnPct,
    leg.barFlags.join("|"),
    leg.note || leg.triggerReason,
  ]);
}

export function buildStrategyCsvFilename(sim: StrategySimulationResult): string {
  const safeSymbol = sim.symbol.replace(/[^A-Za-z0-9_-]/g, "_");
  return `${safeSymbol}_${sim.strategyId}_trades.csv`;
}

export function buildStrategyCsv(
  sim: StrategySimulationResult,
  currency = "USD"
): string {
  const lines: string[] = [rowToCsv([...CSV_HEADERS, "currency"])];
  for (const cohort of sim.cohorts) {
    lines.push(`${buildCohortRow(sim, cohort)},${escapeCsvCell(currency)}`);
    for (const leg of cohort.legs) {
      lines.push(`${buildLegRow(sim, cohort, leg)},${escapeCsvCell(currency)}`);
    }
  }
  return `${lines.join("\n")}\n`;
}

export function downloadStrategyCsv(
  sim: StrategySimulationResult,
  currency = "USD"
): void {
  if (typeof document === "undefined" || typeof URL === "undefined") {
    return;
  }
  const csv = buildStrategyCsv(sim, currency);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = buildStrategyCsvFilename(sim);
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(objectUrl);
}
