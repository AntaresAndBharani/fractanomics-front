import { describe, expect, it } from "vitest";
import fixture from "./__fixtures__/norm200_golden.json";
import { simulateNorm200MeanReversion } from "./norm200MeanReversion";
import { solveXirrPct } from "../utils/buyHoldProfitAnalytics";
import { isoDateToEpochSeconds } from "../utils/format";

const DAY_SECONDS = 86_400;

describe("Norm200 golden parity fixture", () => {
  it("matches expected B&H Profit and XIRR outputs across all golden cases", () => {
    expect(fixture.cases.length).toBeGreaterThanOrEqual(3);
    for (const tc of fixture.cases) {
      const sim = simulateNorm200MeanReversion(
        tc.candles,
        {
          allocation: tc.params.allocation,
          feePct: tc.params.fee_pct,
          slPct: tc.params.sl_pct,
          timeStopBars: tc.params.time_stop_bars,
          reArmDepth: tc.params.re_arm_depth,
          startDate: tc.params.start_date,
        },
        { nowEpochSeconds: fixture.now_epoch_seconds, symbol: tc.name }
      );
      const bhp = sim.kpis.benchmarkBuyHoldProfit;
      expect(bhp.entryCount, tc.name).toBe(tc.expected.entry_count);
      expect(bhp.startIsoDate, tc.name).toBe(tc.expected.first_entry_date);
      expect(bhp.endIsoDate, tc.name).toBe(tc.expected.end_date);
      expect(bhp.totalInvestedDollars, tc.name).toBeCloseTo(
        tc.expected.capital_deployed,
        6
      );
      expect(bhp.totalEntryFeesDollars, tc.name).toBeCloseTo(
        tc.expected.entry_fees,
        6
      );
      expect(bhp.currentValueDollars ?? 0, tc.name).toBeCloseTo(
        tc.expected.current_value,
        6
      );
      expect(bhp.netPnlDollars ?? 0, tc.name).toBeCloseTo(
        tc.expected.bh_profit,
        6
      );

      if (tc.expected.xirr_pct !== null && bhp.startIsoDate && bhp.endIsoDate) {
        const feeRate = tc.params.fee_pct / 100;
        const cfMap = new Map<string, number>();
        for (const c of sim.cohorts) {
          cfMap.set(
            c.entryIsoDate,
            (cfMap.get(c.entryIsoDate) ?? 0) -
              (c.entryAllocation + c.entryAllocation * feeRate)
          );
        }
        cfMap.set(
          bhp.endIsoDate,
          (cfMap.get(bhp.endIsoDate) ?? 0) + (bhp.currentValueDollars ?? 0)
        );
        const t0 = isoDateToEpochSeconds(bhp.startIsoDate);
        const cfs = [...cfMap.entries()].map(([iso, amount]) => ({
          years: (isoDateToEpochSeconds(iso) - t0) / (DAY_SECONDS * 365.25),
          amount,
        }));
        const xirr = solveXirrPct(cfs);
        expect(xirr, tc.name).not.toBeNull();
        expect(xirr!, tc.name).toBeCloseTo(tc.expected.xirr_pct, 4);
      }
    }
  });
});
