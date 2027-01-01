import { describe, expect, it } from "vitest";
import {
  epochSecondsToIsoDate,
  formatAllocationChip,
  formatHistorySpan,
  formatIsoDateReadable,
  formatMoneyInCurrency,
  formatPrice,
  formatRatio,
  formatSignedChange,
  formatSignedPercent,
  formatSignedSpeed,
  formatUtcTimeOnly,
  formatUtcTimestamp,
  formatVolume,
  formatZScore,
  isoDateToEpochSeconds,
} from "./format";

describe("format utilities", () => {
  it("formats prices with requested decimals and null fallback", () => {
    expect(formatPrice(6084.5, 2)).toBe("6,084.50");
    expect(formatPrice(31.845, 3)).toBe("31.845");
    expect(formatPrice(null, 2)).toBe("—");
  });

  it("formats normalization ratios with 3 decimals and non-finite fallback", () => {
    expect(formatRatio(1)).toBe("1.000");
    expect(formatRatio(1.0419)).toBe("1.042");
    expect(formatRatio(0.95, 3)).toBe("0.950");
    expect(formatRatio(null)).toBe("—");
    expect(formatRatio(undefined)).toBe("—");
    expect(formatRatio(Number.NaN)).toBe("—");
    expect(formatRatio(Number.POSITIVE_INFINITY)).toBe("—");
  });

  it("formats signed z-scores with 1 decimal and safe zero/non-finite handling", () => {
    expect(formatZScore(1.84)).toBe("+1.8σ");
    expect(formatZScore(-2.16)).toBe("-2.2σ");
    expect(formatZScore(0)).toBe("0.0σ");
    expect(formatZScore(-0.04)).toBe("0.0σ");
    expect(formatZScore(null)).toBeNull();
    expect(formatZScore(undefined)).toBeNull();
    expect(formatZScore(Number.NaN)).toBeNull();
  });

  it("formats signed change and percentage values", () => {
    expect(formatSignedChange(38.75, 2)).toBe("+38.75");
    expect(formatSignedChange(-0.265, 3)).toBe("-0.265");
    expect(formatSignedPercent(2.384)).toBe("+2.38%");
    expect(formatSignedPercent(-0.83)).toBe("-0.83%");
  });

  it("hardens signed percent against non-finite values and negative-zero rounding", () => {
    expect(formatSignedPercent(Number.NaN)).toBe("—");
    expect(formatSignedPercent(Number.POSITIVE_INFINITY)).toBe("—");
    expect(formatSignedPercent(-0.001)).toBe("+0.00%");
    expect(formatSignedPercent(0)).toBe("+0.00%");
  });

  it("formats signed MA speed with decimals + 1 precision and safe zero/non-finite handling", () => {
    expect(formatSignedSpeed(1234.5678, 2)).toBe("+1,234.568");
    expect(formatSignedSpeed(-0.8124, 2)).toBe("-0.812");
    expect(formatSignedSpeed(0.01234, 3)).toBe("+0.0123");
    expect(formatSignedSpeed(0, 2)).toBe("0.000");
    expect(formatSignedSpeed(-0, 2)).toBe("0.000");
    expect(formatSignedSpeed(-0.0001, 2)).toBe("0.000");
    expect(formatSignedSpeed(null, 2)).toBe("—");
    expect(formatSignedSpeed(undefined, 2)).toBe("—");
    expect(formatSignedSpeed(Number.NaN, 2)).toBe("—");
    expect(formatSignedSpeed(Number.POSITIVE_INFINITY, 2)).toBe("—");
  });

  it("converts pre-1970 and modern epoch timestamps to ISO dates cleanly", () => {
    // 1927-12-30T00:00:00Z = -1325635200
    expect(epochSecondsToIsoDate(-1325635200)).toBe("1927-12-30");
    expect(isoDateToEpochSeconds("1927-12-30")).toBe(-1325635200);
    // 2026-12-10T00:00:00Z = 1796860800
    expect(epochSecondsToIsoDate(1796860800)).toBe("2026-12-10");
    expect(isoDateToEpochSeconds("2026-12-10")).toBe(1796860800);
  });

  it("formats volume and UTC labels across all 1D..3Y intervals including pre-1970", () => {
    expect(formatVolume(48210.4)).toBe("48,210");
    expect(formatUtcTimestamp(-1325635200, "1D")).toBe("Dec 30, 1927");
    expect(formatUtcTimestamp(1796860800, "1D")).toBe("Dec 10, 2026");

    // 2026-12-07T00:00:00Z = 1796601600 (Monday)
    expect(formatUtcTimestamp(1796601600, "1W")).toBe("Wk Dec 07, 2026");
    expect(formatUtcTimestamp(1796601600, "2W")).toBe("Dec 07 – Dec 20, 2026");
    // Cross-year 2W block starting 2026-12-21 -> 2027-01-03
    expect(formatUtcTimestamp(isoDateToEpochSeconds("2026-12-21"), "2W")).toBe(
      "Dec 21, 2026 – Jan 03, 2027"
    );

    expect(formatUtcTimestamp(isoDateToEpochSeconds("2026-12-01"), "1M")).toBe("Dec 2026");
    expect(formatUtcTimestamp(isoDateToEpochSeconds("2026-11-01"), "2M")).toBe("Nov–Dec 2026");
    expect(formatUtcTimestamp(isoDateToEpochSeconds("2026-10-01"), "3M")).toBe("Q4 2026");
    expect(formatUtcTimestamp(isoDateToEpochSeconds("2026-01-01"), "1Y")).toBe("2026");
    expect(formatUtcTimestamp(isoDateToEpochSeconds("2026-01-01"), "2Y")).toBe("2026–2027");
    expect(formatUtcTimestamp(isoDateToEpochSeconds("2025-01-01"), "3Y")).toBe("2025–2027");
    expect(formatUtcTimestamp(isoDateToEpochSeconds("1926-01-01"), "3Y")).toBe("1926–1928");

    expect(formatHistorySpan([{ time: -1325635200 }, { time: 1796860800 }])).toBe("1927–2026");
    expect(formatHistorySpan([{ time: 1796860800 }])).toBe("2026");
    expect(formatHistorySpan([])).toBeNull();

    expect(formatUtcTimeOnly("2026-12-10T19:05:12Z")).toBe("19:05:12 UTC");
    expect(formatUtcTimeOnly("invalid")).toBe("—");
  });

  it("formats native currency amounts and allocation chips cleanly", () => {
    expect(formatMoneyInCurrency(1234.56, "USD")).toBe("$1,234.56");
    expect(formatMoneyInCurrency(1234.56, "USD", { signed: true })).toBe("+$1,234.56");
    expect(formatMoneyInCurrency(-45, "USD", { signed: true })).toBe("-$45.00");
    expect(formatMoneyInCurrency(1234.56, "EUR")).toBe("1,234.56 EUR");
    expect(formatMoneyInCurrency(-88.5, "EUR", { signed: true })).toBe("-88.50 EUR");
    expect(formatMoneyInCurrency(15000, "JPY", { decimals: 0 })).toBe("15,000 JPY");
    expect(formatMoneyInCurrency(Number.NaN, "EUR")).toBe("—");
    expect(formatMoneyInCurrency(-0.001, "USD", { signed: true })).toBe("$0.00");
    expect(formatMoneyInCurrency(-0.001, "EUR")).toBe("0.00 EUR");
    expect(formatMoneyInCurrency(123.45, "GBp")).toBe("123.45 GBp");
    expect(formatMoneyInCurrency(123.45, "gbp")).toBe("123.45 GBP");

    expect(formatAllocationChip(5000, "USD")).toBe("$5,000");
    expect(formatAllocationChip(5000, "EUR")).toBe("5,000 EUR");
    expect(formatAllocationChip(1000, "JPY")).toBe("1,000 JPY");
  });

  it("formats ISO dates as readable UTC-safe labels and passes through invalid input", () => {
    expect(formatIsoDateReadable("2024-08-14")).toBe("Aug 14, 2024");
    expect(formatIsoDateReadable(" 2026-06-01 ")).toBe("Jun 1, 2026");
    expect(formatIsoDateReadable("2024-02-29")).toBe("Feb 29, 2024");
    expect(formatIsoDateReadable("2025-02-31")).toBe("2025-02-31");
    expect(formatIsoDateReadable("2025-13-01")).toBe("2025-13-01");
    expect(formatIsoDateReadable("not-a-date")).toBe("not-a-date");
    expect(formatIsoDateReadable("")).toBe("");
    expect(formatIsoDateReadable(null)).toBe("");
    expect(formatIsoDateReadable(undefined)).toBe("");
  });
});
