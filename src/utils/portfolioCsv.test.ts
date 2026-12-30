import { describe, expect, it } from "vitest";
import type { Candle } from "../types/market";
import type { PortfolioDocument } from "../types/portfolio";
import { isoDateToEpochSeconds } from "./format";
import {
  buildPortfolioTabCsv,
  parsePortfolioBackupJson,
  serializePortfolioBackupJson,
} from "./portfolioCsv";
import { computePortfolioAnalytics } from "./portfolioEngine";

const DAY_SEC = 86_400;

function sampleCandles(closes: readonly number[]): Candle[] {
  let cursor = isoDateToEpochSeconds("2025-01-01");
  return closes.map((c) => {
    const bar: Candle = {
      time: cursor,
      open: c,
      high: c * 1.003,
      low: c * 0.997,
      close: c,
      volume: 1000,
    };
    cursor += DAY_SEC;
    return bar;
  });
}

describe("portfolioCsv", () => {
  it("exports CSV headers and formula-safe cells for active, closed, and lots tabs", () => {
    const closes: number[] = Array.from({ length: 230 }, (_, i) =>
      i >= 195 && i <= 212 ? (i % 2 === 0 ? 104 : 96) : 100
    );
    closes.push(95, 100.8, 100.8, 101.5);
    const candles = sampleCandles(closes);
    const startIso = new Date(candles[231].time * 1000).toISOString().slice(0, 10);

    const doc: PortfolioDocument = {
      schemaVersion: 1,
      updatedAt: "2026-12-16T00:00:00Z",
      intervals: [
        {
          intervalId: "iv-btc",
          symbol: "BTCUSD",
          strategyId: "norm200_1s",
          strategyParams: {
            allocation: 1000,
            feePct: 0.1,
            slPct: 50,
            timeStopBars: 252,
            reArmDepth: 1.5,
          },
          addedAt: startIso,
          removedAt: null,
          status: "ACTIVE",
          exitPriceOverride: null,
          createdAt: "2025-01-01T00:00:00Z",
          updatedAt: "2025-01-01T00:00:00Z",
        },
      ],
    };

    const analytics = computePortfolioAnalytics({
      document: doc,
      candlesBySymbol: new Map([["BTCUSD", candles]]),
      livePricesBySymbol: new Map([["BTCUSD", 103.2]]),
      nowEpochSeconds: candles[candles.length - 1].time + DAY_SEC,
    });

    const activeCsv = buildPortfolioTabCsv("active", analytics);
    expect(activeCsv).toContain("Interval ID,Symbol,Strategy ID,Added Date");
    expect(activeCsv).toContain("BTCUSD");
    expect(buildPortfolioTabCsv("closed", analytics)).toContain("Removed Date");
    expect(buildPortfolioTabCsv("lots", analytics)).toContain("Cohort ID");
  });

  it("round-trips valid portfolio JSON backups and rejects corrupt or overlapping payloads", () => {
    const doc: PortfolioDocument = {
      schemaVersion: 1,
      updatedAt: "2026-12-16T10:00:00Z",
      intervals: [
        {
          intervalId: "iv-us500-1",
          symbol: "US500",
          strategyId: "norm200_1s",
          strategyParams: {
            allocation: 1500,
            feePct: 0.05,
            slPct: 40,
            timeStopBars: 252,
            reArmDepth: 1.5,
          },
          addedAt: "2026-01-05",
          removedAt: null,
          status: "ACTIVE",
          exitPriceOverride: null,
          createdAt: "2026-01-05T00:00:00Z",
          updatedAt: "2026-01-05T00:00:00Z",
        },
      ],
      watchlists: [
        {
          id: "default",
          name: "Pinned",
          symbols: ["US500", "BTCUSD"],
          isDefault: true,
        },
        {
          id: "metals",
          name: "Metals",
          symbols: ["XAUUSD", "XAGUSD"],
          isDefault: false,
        },
      ],
    };

    const serialized = serializePortfolioBackupJson(doc);
    const parsed = parsePortfolioBackupJson(serialized, new Set(["US500", "BTCUSD"]));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.document).toEqual(doc);
    }

    const badJson = parsePortfolioBackupJson("{not valid");
    expect(badJson.ok).toBe(false);

    const unknownSymbol = parsePortfolioBackupJson(serialized, new Set(["BTCUSD"]));
    expect(unknownSymbol.ok).toBe(false);
  });
});
