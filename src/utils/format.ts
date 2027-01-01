import type { Interval } from "../types/market";

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const DAY_SECONDS = 86400;

export function formatPrice(value: number | null | undefined, decimals = 2): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "—";
  }
  return value.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatMoneyInCurrency(
  value: number,
  currency = "USD",
  options?: { signed?: boolean; decimals?: number }
): string {
  if (!Number.isFinite(value)) return "—";
  const rawCcy = (currency || "USD").trim() || "USD";
  const cleanCcy = rawCcy === "GBp" ? "GBp" : rawCcy.toUpperCase();
  const decimals = options?.decimals ?? 2;
  const signed = options?.signed ?? false;
  const threshold = 0.5 * Math.pow(10, -decimals);
  const cleanVal = Math.abs(value) < threshold ? 0 : value;
  const absFormatted = formatPrice(Math.abs(cleanVal), decimals);
  const sign = signed
    ? cleanVal > 0
      ? "+"
      : cleanVal < 0
        ? "-"
        : ""
    : cleanVal < 0
      ? "-"
      : "";
  if (cleanCcy === "USD") {
    return `${sign}$${absFormatted}`;
  }
  return `${sign}${absFormatted} ${cleanCcy}`;
}

export function formatAllocationChip(amount: number, currency = "USD"): string {
  const cleanCcy = (currency || "USD").trim().toUpperCase() || "USD";
  const numText = amount.toLocaleString("en-US");
  return cleanCcy === "USD" ? `$${numText}` : `${numText} ${cleanCcy}`;
}

export function formatRatio(value: number | null | undefined, decimals = 3): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "—";
  }
  return value.toFixed(decimals);
}

export function formatZScore(value: number | null | undefined): string | null {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return null;
  }
  const rounded = Number(value.toFixed(1));
  const clean = Object.is(rounded, -0) ? 0 : rounded;
  const sign = clean > 0 ? "+" : "";
  return `${sign}${clean.toFixed(1)}σ`;
}

export function formatSignedChange(value: number, decimals = 2): string {
  const sign = value >= 0 ? "+" : "-";
  return `${sign}${formatPrice(Math.abs(value), decimals)}`;
}

export function formatSignedSpeed(
  value: number | null | undefined,
  decimals = 2
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "—";
  }
  const precision = Math.min(8, Math.max(0, decimals + 1));
  const rounded = Number(value.toFixed(precision));
  const clean = Object.is(rounded, -0) ? 0 : rounded;
  const formatted = Math.abs(clean).toLocaleString("en-US", {
    minimumFractionDigits: precision,
    maximumFractionDigits: precision,
  });
  if (clean > 0) return `+${formatted}`;
  if (clean < 0) return `-${formatted}`;
  return formatted;
}

export function formatSignedPercent(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const clean = Math.abs(value) < 0.005 ? 0 : value;
  const sign = clean >= 0 ? "+" : "";
  return `${sign}${clean.toFixed(2)}%`;
}

export function formatVolume(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}

export function epochSecondsToIsoDate(epochSeconds: number): string {
  const date = new Date(epochSeconds * 1000);
  const year = String(date.getUTCFullYear()).padStart(4, "0");
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function isoDateToEpochSeconds(isoDate: string): number {
  const [yStr, mStr, dStr] = isoDate.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  return Math.floor(Date.UTC(y, m - 1, d) / 1000);
}

export function formatIsoDateReadable(isoDate: string | null | undefined): string {
  if (!isoDate) return "";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return isoDate;
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  if (monthIdx < 0 || monthIdx > 11 || day < 1) {
    return isoDate;
  }
  // Reject calendar-invalid dates (e.g. 2025-02-31) instead of rendering them.
  const daysInMonth = new Date(Date.UTC(year, monthIdx + 1, 0)).getUTCDate();
  if (day > daysInMonth) {
    return isoDate;
  }
  return `${MONTHS[monthIdx]} ${day}, ${year}`;
}

export function formatUtcTimestamp(epochSeconds: number, interval: Interval): string {
  const date = new Date(epochSeconds * 1000);
  const year = date.getUTCFullYear();
  const monthIdx = date.getUTCMonth();
  const mon = MONTHS[monthIdx];
  const day = String(date.getUTCDate()).padStart(2, "0");

  switch (interval) {
    case "1D":
      return `${mon} ${day}, ${year}`;
    case "1W":
      return `Wk ${mon} ${day}, ${year}`;
    case "2W": {
      const endDate = new Date((epochSeconds + 13 * DAY_SECONDS) * 1000);
      const endYear = endDate.getUTCFullYear();
      const endMon = MONTHS[endDate.getUTCMonth()];
      const endDay = String(endDate.getUTCDate()).padStart(2, "0");
      return year === endYear
        ? `${mon} ${day} – ${endMon} ${endDay}, ${year}`
        : `${mon} ${day}, ${year} – ${endMon} ${endDay}, ${endYear}`;
    }
    case "1M":
      return `${mon} ${year}`;
    case "2M": {
      const startMonth = Math.floor(monthIdx / 2) * 2;
      return `${MONTHS[startMonth]}–${MONTHS[startMonth + 1]} ${year}`;
    }
    case "3M":
      return `Q${Math.floor(monthIdx / 3) + 1} ${year}`;
    case "1Y":
      return `${year}`;
    case "2Y": {
      const startYear = year - (((year % 2) + 2) % 2);
      return `${startYear}–${startYear + 1}`;
    }
    case "3Y": {
      const startYear = year - (((year % 3) + 3) % 3);
      return `${startYear}–${startYear + 2}`;
    }
  }
}

export function formatHistorySpan(candles: readonly { time: number }[]): string | null {
  if (!candles.length) {
    return null;
  }
  const firstYear = new Date(candles[0].time * 1000).getUTCFullYear();
  const lastYear = new Date(candles[candles.length - 1].time * 1000).getUTCFullYear();
  return firstYear === lastYear ? `${firstYear}` : `${firstYear}–${lastYear}`;
}

export function formatUtcTimeOnly(isoTimestamp: string | null): string {
  if (!isoTimestamp) {
    return "—";
  }
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  return `${date.toISOString().slice(11, 19)} UTC`;
}
