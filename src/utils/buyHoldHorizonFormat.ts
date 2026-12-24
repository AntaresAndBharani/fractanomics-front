import type { BuyHoldHorizonResult } from "../types/market";
import {
  formatMoneyInCurrency,
  formatSignedChange,
  formatSignedPercent,
} from "./format";

export function formatAbbreviatedMoney(
  val: number,
  currencyCode: string,
  isMultiCurrency: boolean
): string {
  const abs = Math.abs(val);
  const sign = val > 0 ? "+" : val < 0 ? "-" : "";
  if (abs >= 1_000_000) {
    const scaled = (abs / 1_000_000).toFixed(abs >= 10_000_000 ? 1 : 2);
    if (isMultiCurrency) return `${sign}${scaled}M nom`;
    const clean = (currencyCode || "USD").trim().toUpperCase();
    if (clean === "USD") return `${sign}$${scaled}M`;
    if (clean === "EUR") return `${sign}€${scaled}M`;
    if (clean === "GBP") return `${sign}£${scaled}M`;
    return `${sign}${scaled}M ${clean}`;
  }
  if (isMultiCurrency) {
    return `${formatSignedChange(val, abs >= 1000 ? 0 : 2)} nom`;
  }
  return formatMoneyInCurrency(val, currencyCode, {
    signed: true,
    decimals: abs >= 1000 ? 0 : 2,
  });
}

export function formatFullMoney(
  val: number,
  currencyCode: string,
  isMultiCurrency: boolean
): string {
  if (isMultiCurrency) {
    return `${formatSignedChange(val, 2)} nom`;
  }
  return formatMoneyInCurrency(val, currencyCode, { signed: true, decimals: 2 });
}

export function isXirrSubYear(h: BuyHoldHorizonResult): boolean {
  return (
    h.capital_span_days !== null &&
    h.capital_span_days > 0 &&
    h.capital_span_days < 365
  );
}

export function formatXirrCell(h: BuyHoldHorizonResult): string {
  if (h.status !== "ready") return "—";
  if (isXirrSubYear(h)) {
    return "N/A (<1y)";
  }
  if (h.xirr_pct === null || !Number.isFinite(h.xirr_pct)) return "—";
  return `${formatSignedPercent(h.xirr_pct)}/yr`;
}

export function formatCompactSignedPercent(value: number): string {
  const rounded = Number(value.toFixed(1));
  const normalized = Object.is(rounded, -0) ? 0 : rounded;
  const sign = normalized > 0 ? "+" : "";
  return `${sign}${normalized.toFixed(1)}%`;
}

export function getProfitMetricLabel(
  currencyCode: string,
  isMultiCurrency: boolean
): string {
  if (isMultiCurrency) return "Profit";
  const clean = (currencyCode || "USD").trim().toUpperCase();
  if (clean === "USD") return "$ Profit";
  if (clean === "EUR") return "€ Profit";
  if (clean === "GBP") return "£ Profit";
  return "Profit";
}

export function getCompactProfitMetricLabel(
  currencyCode: string,
  isMultiCurrency: boolean
): string {
  if (isMultiCurrency) return "Profit";
  const clean = (currencyCode || "USD").trim().toUpperCase();
  if (clean === "USD") return "$";
  if (clean === "EUR") return "€";
  if (clean === "GBP") return "£";
  return "Profit";
}

export function formatCompactAxisMoney(
  val: number,
  currencyCode: string,
  isMultiCurrency: boolean,
  options?: { signed?: boolean }
): string {
  if (!Number.isFinite(val)) return "—";
  const signed = options?.signed ?? false;
  const normalized = Math.abs(val) < 1e-9 ? 0 : val;
  const abs = Math.abs(normalized);
  const sign = signed
    ? normalized > 0
      ? "+"
      : normalized < 0
        ? "-"
        : ""
    : normalized < 0
      ? "-"
      : "";
  const clean = (currencyCode || "USD").trim().toUpperCase();
  const prefix =
    isMultiCurrency
      ? ""
      : clean === "USD"
        ? "$"
        : clean === "EUR"
          ? "€"
          : clean === "GBP"
            ? "£"
            : "";
  const suffix = isMultiCurrency
    ? " nom"
    : prefix
      ? ""
      : ` ${clean}`;

  const formatScaled = (n: number): string => {
    if (n >= 100) return Math.round(n).toString();
    const fixed = n.toFixed(1);
    return fixed.endsWith(".0") ? fixed.slice(0, -2) : fixed;
  };

  if (abs >= 1_000_000_000) {
    return `${sign}${prefix}${formatScaled(abs / 1_000_000_000)}B${suffix}`;
  }
  if (abs >= 1_000_000) {
    return `${sign}${prefix}${formatScaled(abs / 1_000_000)}M${suffix}`;
  }
  if (abs >= 1_000) {
    return `${sign}${prefix}${formatScaled(abs / 1_000)}k${suffix}`;
  }
  return `${sign}${prefix}${Math.round(abs).toString()}${suffix}`;
}

export function formatCompactAxisPercent(
  val: number,
  options?: { signed?: boolean; suffix?: string }
): string {
  if (!Number.isFinite(val)) return "—";
  const signed = options?.signed ?? true;
  const suffix = options?.suffix ?? "%";
  const normalized = Math.abs(val) < 1e-9 ? 0 : val;
  const sign =
    signed && normalized > 0 ? "+" : normalized < 0 ? "-" : "";
  const abs = Math.abs(normalized);
  if (abs >= 1_000) {
    return `${sign}${Math.round(abs).toLocaleString("en-US")}${suffix}`;
  }
  if (abs >= 10 || Math.abs(abs - Math.round(abs)) < 1e-6) {
    return `${sign}${Math.round(abs)}${suffix}`;
  }
  return `${sign}${abs.toFixed(1)}${suffix}`;
}
