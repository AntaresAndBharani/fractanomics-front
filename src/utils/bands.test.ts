import { describe, expect, it } from "vitest";
import {
  computeRollingLogStats,
  hexToRgba,
  materializeBandPoints,
} from "./bands";

describe("rolling log-space standard deviation bands", () => {
  it("applies expanding warmup from bar 20 up to period N and rolls thereafter", () => {
    const start = 1700000000;
    const shortInput = Array.from({ length: 19 }, (_, i) => ({
      time: start + i * 86400,
      value: 1 + i * 0.01,
    }));
    expect(computeRollingLogStats(shortInput, 50).points).toEqual([]);

    const input70 = Array.from({ length: 70 }, (_, i) => ({
      time: start + i * 86400,
      value: 1 + 0.1 * Math.sin(i / 4) + i * 0.002,
    }));
    const stats = computeRollingLogStats(input70, 50);

    // Bars 0..18 skipped -> 70 - 19 = 51 output points
    expect(stats.points).toHaveLength(51);
    expect(stats.points[0].time).toBe(input70[19].time);
    expect(stats.points[0].windowSize).toBe(20);
    expect(stats.points[30].time).toBe(input70[49].time);
    expect(stats.points[30].windowSize).toBe(50);
    expect(stats.points[50].time).toBe(input70[69].time);
    expect(stats.points[50].windowSize).toBe(50);

    // Verify rolling window at index 69 uses exactly input[20..69], not earlier bars
    const sliceLast50 = computeRollingLogStats(input70.slice(20), 50);
    const lastFromFull = stats.points[stats.points.length - 1];
    const lastFromSlice = sliceLast50.points[sliceLast50.points.length - 1];
    expect(lastFromFull.meanLn).toBeCloseTo(lastFromSlice.meanLn, 12);
    expect(lastFromFull.stdLn).toBeCloseTo(lastFromSlice.stdLn, 12);
    expect(lastFromFull.zScore).toBeCloseTo(lastFromSlice.zScore, 12);
  });

  it("keeps lower bands strictly positive even on extreme high-volatility regimes at 3σ", () => {
    const start = 1700000000;
    const volatile = Array.from({ length: 60 }, (_, i) => ({
      time: start + i * 86400,
      value: i % 2 === 0 ? 4.5 : 0.2,
    }));
    const stats = computeRollingLogStats(volatile, 50);
    const bands = materializeBandPoints(stats, 3);
    expect(bands.length).toBeGreaterThan(0);

    for (const pt of bands) {
      expect(Number.isFinite(pt.lower)).toBe(true);
      expect(Number.isFinite(pt.upper)).toBe(true);
      expect(pt.lower).toBeGreaterThan(0);
      expect(pt.upper).toBeGreaterThan(pt.mean);
      expect(pt.mean).toBeGreaterThan(pt.lower);
    }
  });

  it("preserves exact Base ↔ Asset reciprocal mirror symmetry in log-ratio space", () => {
    const start = 1700000000;
    const forward = Array.from({ length: 80 }, (_, i) => ({
      time: start + i * 86400,
      value: Math.exp(0.18 * Math.sin(i / 6) + 0.05 * Math.cos(i / 3)),
    }));
    const inverse = forward.map((pt) => ({
      time: pt.time,
      value: 1 / pt.value,
    }));

    const fwdStats = computeRollingLogStats(forward, 50);
    const invStats = computeRollingLogStats(inverse, 50);
    const fwdBands = materializeBandPoints(fwdStats, 1.5);
    const invBands = materializeBandPoints(invStats, 1.5);

    expect(fwdBands).toHaveLength(invBands.length);
    for (let i = 0; i < fwdBands.length; i++) {
      expect(invStats.points[i].meanLn).toBeCloseTo(-fwdStats.points[i].meanLn, 12);
      expect(invStats.points[i].stdLn).toBeCloseTo(fwdStats.points[i].stdLn, 12);
      expect(invBands[i].zScore).toBeCloseTo(-fwdBands[i].zScore, 12);
      expect(invBands[i].upper).toBeCloseTo(1 / fwdBands[i].lower, 10);
      expect(invBands[i].lower).toBeCloseTo(1 / fwdBands[i].upper, 10);
    }
  });

  it("handles zero-variance constant series and 'off' multiplier safely", () => {
    const start = 1700000000;
    const flat = Array.from({ length: 30 }, (_, i) => ({
      time: start + i * 86400,
      value: 1.25,
    }));
    const stats = computeRollingLogStats(flat, 50);
    expect(stats.points).toHaveLength(11);
    for (const pt of stats.points) {
      expect(pt.stdLn).toBe(0);
      expect(pt.zScore).toBe(0);
    }

    const bands15 = materializeBandPoints(stats, 1.5);
    expect(bands15).toHaveLength(11);
    expect(bands15[0].upper).toBeCloseTo(1.25, 10);
    expect(bands15[0].lower).toBeCloseTo(1.25, 10);

    expect(materializeBandPoints(stats, "off")).toEqual([]);
    expect(materializeBandPoints(undefined, 1.5)).toEqual([]);
    expect(hexToRgba("#60a5fa", 0.25)).toBe("rgba(96, 165, 250, 0.25)");
    expect(hexToRgba("#abc", 0.5)).toBe("rgba(170, 187, 204, 0.5)");
  });
});
