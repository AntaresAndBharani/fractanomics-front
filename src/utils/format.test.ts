import { describe, expect, it } from "vitest";
import {
  formatPrice,
  formatSignedChange,
  formatSignedPercent,
  formatUtcTimeOnly,
  formatUtcTimestamp,
  formatVolume,
} from "./format";

describe("format utilities", () => {
  it("formats prices with requested decimals and null fallback", () => {
    expect(formatPrice(6084.5, 2)).toBe("6,084.50");
    expect(formatPrice(31.845, 3)).toBe("31.845");
    expect(formatPrice(null, 2)).toBe("—");
  });

  it("formats signed change and percentage values", () => {
    expect(formatSignedChange(38.75, 2)).toBe("+38.75");
    expect(formatSignedChange(-0.265, 3)).toBe("-0.265");
    expect(formatSignedPercent(2.384)).toBe("+2.38%");
    expect(formatSignedPercent(-0.83)).toBe("-0.83%");
  });

  it("formats volume and UTC timestamps", () => {
    expect(formatVolume(48210.4)).toBe("48,210");
    // 2026-12-10T19:00:00Z = 1796929200
    expect(formatUtcTimestamp(1796929200, "1H")).toBe("Dec 10 19:00 UTC");
    expect(formatUtcTimestamp(1796929200, "1D")).toBe("Dec 10, 2026");
    expect(formatUtcTimeOnly("2026-12-10T19:05:12Z")).toBe("19:05:12 UTC");
    expect(formatUtcTimeOnly("invalid")).toBe("—");
  });
});
