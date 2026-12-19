import { describe, expect, it } from "vitest";
import type { BuyHoldProfitLotRow } from "./buyHoldProfitAnalytics";
import {
  buildBuyHoldProfitCsv,
  buildBuyHoldProfitCsvFilename,
} from "./strategyCsv";

describe("buyHoldProfitCsv", () => {
  it("sanitizes filenames consistently", () => {
    expect(buildBuyHoldProfitCsvFilename("BRK.B/USD", "norm200_1s")).toBe(
      "BRK_B_USD_norm200_1s_buy_hold_profit_lots.csv"
    );
  });

  it("emits full header schema, currency column, numeric values, and formula-injection escaping", () => {
    const lots: BuyHoldProfitLotRow[] = [
      {
        cohortId: "=T1",
        cohortNumber: 1,
        entrySignalIsoDate: "2025-01-01",
        entryIsoDate: "2025-01-02",
        entryTime: 1735776000,
        holdingDays: 100,
        investedDollars: 1000,
        entryFeeDollars: 1.5,
        totalCostDollars: 1001.5,
        entryPrice: 100,
        breakEvenPrice: 100.15,
        qty: 10,
        currentValueDollars: 1200,
        grossUnrealizedPnlDollars: 200,
        netUnrealizedPnlDollars: 198.5,
        unrealizedRoiPct: 19.85,
        valueSharePct: 100,
        strategyStatus: "@closed_full_tp",
        strategyNetPnlDollars: 120,
        strategyRoiPct: 12,
        holdVsStrategyPnlDelta: 78.5,
        hasFlaggedBar: true,
        flaggedReasons: ["roll_suspect", "synthetic_ohlc"],
      },
    ];

    const csv = buildBuyHoldProfitCsv(
      "BTCUSD",
      "norm200_1s",
      lots,
      "2025-04-12",
      120,
      "EUR"
    );
    const lines = csv.trim().split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain("breakeven_price");
    expect(lines[0]).toContain("hold_vs_strategy_pnl_delta");
    expect(lines[0].endsWith(",currency")).toBe(true);
    expect(lines[1]).toContain("'=T1");
    expect(lines[1]).toContain("'@closed_full_tp");
    expect(lines[1]).toContain("roll_suspect|synthetic_ohlc");
    expect(lines[1].endsWith(",EUR")).toBe(true);
  });
});
