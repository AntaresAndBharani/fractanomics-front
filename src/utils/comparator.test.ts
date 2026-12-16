import { describe, expect, it } from "vitest";
import { CORE_5_SYMBOLS, type Candle } from "../types/market";
import {
  COMPARATOR_PRESETS,
  computeComparatorData,
  formatRatioWithDelta,
  getAssetColor,
  getDefaultZoomPreset,
  resolvePresetIsoRange,
} from "./comparator";
import { calculateIndexNormalization } from "./indicators";

function makeConstantOhlc4Candles(
  epochs: number[],
  values: number[]
): Candle[] {
  return epochs.map((time, idx) => {
    const v = values[idx];
    return {
      time,
      open: v,
      high: v,
      low: v,
      close: v,
      volume: 100,
    };
  });
}

describe("comparator utilities", () => {
  it("computes Norm(Asset)/Norm(Base) ratios accurately across 50, 200, and 1000 windows", () => {
    // 1050 daily UTC midnight bars starting 2020-01-01
    const baseStart = 1577836800;
    const epochs = Array.from({ length: 1050 }, (_, i) => baseStart + i * 86400);
    const basePrices = epochs.map((_, i) => 100 + i * 0.5);
    const assetPrices = epochs.map((_, i) => 200 + i * 1.2 + Math.sin(i / 20) * 15);

    const baseCandles = makeConstantOhlc4Candles(epochs, basePrices);
    const assetCandles = makeConstantOhlc4Candles(epochs, assetPrices);

    const dataset = computeComparatorData({
      baseSymbol: "US500",
      comparedSymbols: ["US100"],
      candlesBySymbol: {
        US500: baseCandles,
        US100: assetCandles,
      },
    });

    for (const period of [50, 200, 1000] as const) {
      const baseNorm = calculateIndexNormalization(baseCandles, period);
      const assetNorm = calculateIndexNormalization(assetCandles, period);
      const expectedLast =
        assetNorm[assetNorm.length - 1].value /
        baseNorm[baseNorm.length - 1].value;

      const periodData = dataset.byPeriod[period];
      expect(periodData.baseHasData).toBe(true);
      expect(periodData.skippedInsufficient).toEqual([]);
      const series = periodData.seriesBySymbol.US100;
      expect(series).toHaveLength(1050 - period + 1);
      expect(series[series.length - 1].value).toBeCloseTo(expectedLast, 10);
      expect(
        periodData.lookupBySymbol.US100.get(series[series.length - 1].isoDate)
      ).toBeCloseTo(expectedLast, 10);
    }
  });

  it("intersects exact UTC dates without forward-filling weekends or clipping longer asset histories", () => {
    // Base US500: 65 weekday-only bars starting 2020-01-06 (Monday)
    const weekdays: number[] = [];
    let cursor = Date.UTC(2020, 0, 6) / 1000;
    while (weekdays.length < 70) {
      const day = new Date(cursor * 1000).getUTCDay();
      if (day !== 0 && day !== 6) {
        weekdays.push(cursor);
      }
      cursor += 86400;
    }

    // BTCUSD: all 7 calendar days/week starting later (shorter history + weekends)
    const allDays: number[] = [];
    const btcStart = weekdays[30];
    const lastWeekday = weekdays[weekdays.length - 1];
    for (let t = btcStart; t <= lastWeekday; t += 86400) {
      allDays.push(t);
    }

    // US100: starts earlier with US500 (70 weekdays)
    const dataset = computeComparatorData({
      baseSymbol: "US500",
      comparedSymbols: ["US100", "BTCUSD"],
      candlesBySymbol: {
        US500: makeConstantOhlc4Candles(
          weekdays,
          weekdays.map((_, i) => 100 + i)
        ),
        US100: makeConstantOhlc4Candles(
          weekdays,
          weekdays.map((_, i) => 200 + i * 2)
        ),
        BTCUSD: makeConstantOhlc4Candles(
          allDays,
          allDays.map((_, i) => 500 + i * 3)
        ),
      },
    });

    const p50 = dataset.byPeriod[50];
    // US100 has 70 - 50 + 1 = 21 points (not clipped to BTCUSD's shorter range)
    expect(p50.seriesBySymbol.US100).toHaveLength(21);
    expect(p50.seriesBySymbol.US100[0].time).toBe(weekdays[49]);

    // BTCUSD Norm50 includes weekends internally, then drops weekend points lacking US500 Base bars
    for (const pt of p50.seriesBySymbol.BTCUSD) {
      const utcDay = new Date(pt.time * 1000).getUTCDay();
      expect(utcDay).not.toBe(0);
      expect(utcDay).not.toBe(6);
    }
    expect(p50.seriesBySymbol.BTCUSD.length).toBeLessThan(p50.seriesBySymbol.US100.length);
  });

  it("tracks partial insufficient bars and Base insufficient bars while guarding zero denominators", () => {
    const start = 1700006400;
    const baseEpochs = Array.from({ length: 220 }, (_, i) => start + i * 86400);
    const shortEpochs = Array.from({ length: 80 }, (_, i) => start + i * 86400);

    const zeroBase = makeConstantOhlc4Candles(
      baseEpochs,
      baseEpochs.map(() => 0)
    );
    const validBase = makeConstantOhlc4Candles(
      baseEpochs,
      baseEpochs.map((_, i) => 100 + i)
    );
    const shortAsset = makeConstantOhlc4Candles(
      shortEpochs,
      shortEpochs.map((_, i) => 50 + i)
    );

    const partial = computeComparatorData({
      baseSymbol: "US500",
      comparedSymbols: ["US100", "BTCUSD"],
      candlesBySymbol: {
        US500: validBase,
        US100: validBase,
        BTCUSD: shortAsset,
      },
    });

    // Period 200: US500 & US100 plot, BTCUSD (80 bars) reported as skippedInsufficient
    expect(partial.byPeriod[200].baseHasData).toBe(true);
    expect(partial.byPeriod[200].seriesBySymbol.US100).toHaveLength(21);
    expect(partial.byPeriod[200].seriesBySymbol.BTCUSD).toBeUndefined();
    expect(partial.byPeriod[200].skippedInsufficient).toEqual([
      { symbol: "BTCUSD", bars: 80 },
    ]);

    // Period 1000: Base has < 1000 bars -> baseHasData false
    expect(partial.byPeriod[1000].baseHasData).toBe(false);
    expect(partial.byPeriod[1000].seriesBySymbol).toEqual({});

    // Zero base prices safely skipped
    const zeroResult = computeComparatorData({
      baseSymbol: "US500",
      comparedSymbols: ["US100"],
      candlesBySymbol: {
        US500: zeroBase,
        US100: validBase,
      },
    });
    expect(zeroResult.byPeriod[50].baseHasData).toBe(false);
    expect(zeroResult.byPeriod[50].seriesBySymbol).toEqual({});
  });

  it("formats ratio deltas, resolves deterministic colors, and computes UTC zoom ranges including pre-1970 dates", () => {
    expect(formatRatioWithDelta(1.142)).toEqual({
      ratioText: "1.142",
      deltaText: "+14.2%",
      tone: "positive",
    });
    expect(formatRatioWithDelta(0.9154)).toEqual({
      ratioText: "0.915",
      deltaText: "-8.5%",
      tone: "negative",
    });
    expect(formatRatioWithDelta(1.0)).toEqual({
      ratioText: "1.000",
      deltaText: "0.0%",
      tone: "neutral",
    });
    expect(formatRatioWithDelta(null)).toEqual({
      ratioText: "—",
      deltaText: null,
      tone: "neutral",
    });

    expect(getAssetColor("US500", "dark")).toBe(getAssetColor("us500", "dark"));
    expect(getAssetColor("CUSTOM_NEW", "light")).toBe(
      getAssetColor("CUSTOM_NEW", "light")
    );
    expect(getDefaultZoomPreset("1D")).toBe("5Y");
    expect(getDefaultZoomPreset("1W")).toBe("5Y");
    expect(getDefaultZoomPreset("1M")).toBe("ALL");
    expect(getDefaultZoomPreset("3Y")).toBe("ALL");

    const pre1970Dates = [
      "1927-12-30",
      "1930-06-15",
      "1935-01-01",
      "2020-01-01",
      "2024-06-01",
      "2026-12-10",
    ];
    expect(resolvePresetIsoRange(pre1970Dates, "ALL")).toEqual({
      from: "1927-12-30",
      to: "2026-12-10",
    });
    expect(resolvePresetIsoRange(pre1970Dates, "5Y")).toEqual({
      from: "2024-06-01",
      to: "2026-12-10",
    });
    expect(resolvePresetIsoRange(pre1970Dates, "10Y")).toEqual({
      from: "2020-01-01",
      to: "2026-12-10",
    });
    expect(resolvePresetIsoRange([], "5Y")).toBeNull();
  });

  it("defines COMPARATOR_PRESETS strictly from valid canonical curated symbols", () => {
    const CURATED_PRESET_SYMBOLS = new Set([
      ...CORE_5_SYMBOLS,
      "IBEX35",
      "DAX40",
      "FTSE100",
      "NIKKEI225",
      "HSI",
      "SSEC",
      "WTI",
      "NATGAS",
      "COPPER",
      "WHEAT",
      "IBIT",
      "FBTC",
      "ETHA",
      "BSOL",
      "BTCUSD",
      "ETHUSD",
      "SOLUSD",
    ]);

    const core5Preset = COMPARATOR_PRESETS.find((p) => p.id === "core5");
    expect([core5Preset?.base, ...(core5Preset?.assets ?? [])]).toEqual([
      ...CORE_5_SYMBOLS,
    ]);

    const allPresetSymbols = COMPARATOR_PRESETS.flatMap((p) => [
      p.base,
      ...p.assets,
    ]);
    for (const sym of allPresetSymbols) {
      expect(sym).toMatch(/^[A-Z0-9][A-Z0-9._-]{0,31}$/);
      expect(CURATED_PRESET_SYMBOLS.has(sym)).toBe(true);
    }

    for (const legacyBroken of ["GDAXI", "FTSE", "N225", "USOIL", "ZW"]) {
      expect(allPresetSymbols).not.toContain(legacyBroken);
    }
  });
});
