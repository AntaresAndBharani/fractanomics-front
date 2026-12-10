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

export function formatPrice(value: number | null | undefined, decimals = 2): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "—";
  }
  return value.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatSignedChange(value: number, decimals = 2): string {
  const sign = value >= 0 ? "+" : "-";
  return `${sign}${formatPrice(Math.abs(value), decimals)}`;
}

export function formatSignedPercent(value: number): string {
  const sign = value >= 0 ? "+" : "";
  return `${sign}${value.toFixed(2)}%`;
}

export function formatVolume(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}

export function formatUtcTimestamp(epochSeconds: number, interval: Interval): string {
  const date = new Date(epochSeconds * 1000);
  const mon = MONTHS[date.getUTCMonth()];
  const day = String(date.getUTCDate()).padStart(2, "0");
  if (interval === "1D" || interval === "1W") {
    return `${mon} ${day}, ${date.getUTCFullYear()}`;
  }
  const hh = String(date.getUTCHours()).padStart(2, "0");
  const mm = String(date.getUTCMinutes()).padStart(2, "0");
  return `${mon} ${day} ${hh}:${mm} UTC`;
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
