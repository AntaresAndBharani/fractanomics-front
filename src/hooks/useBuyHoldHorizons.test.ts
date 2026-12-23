import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as apiClient from "../api/client";
import { DEFAULT_NORM200_PARAMS } from "../strategies/types";
import type { BuyHoldHorizonsStreamFrame, HorizonId } from "../types/market";
import {
  clearBuyHoldHorizonsMemoryCache,
  useBuyHoldHorizons,
} from "./useBuyHoldHorizons";

const ALL_IDS: HorizonId[] = ["ytd", "y1", "y2", "y3", "y5", "y10", "y20"];

describe("useBuyHoldHorizons", () => {
  beforeEach(() => {
    clearBuyHoldHorizonsMemoryCache();
    vi.restoreAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("does NOT trigger another backend call when only params.startDate changes", async () => {
    const streamSpy = vi
      .spyOn(apiClient, "streamBuyHoldHorizons")
      .mockImplementation(async (req, onFrame) => {
        onFrame({
          type: "meta",
          request_id: "r1",
          strategy_id: "norm200_1s",
          scope_kind: req.scope_kind,
          scope_id: req.scope_id,
          reference_end_date: "2026-12-22",
          market_total_assets: req.symbols.length,
          excluded_count: 0,
          currency_code: "USD",
          is_multi_currency: false,
          distinct_currencies: ["USD"],
          buy_per_trade: req.params.allocation,
          selection_mode: "all",
          horizons: ALL_IDS.map((id) => ({
            horizon_id: id,
            horizon_label: id.toUpperCase(),
            requested_start_date: "2024-01-01",
          })),
          cache_hit: false,
          as_of_utc: "2026-12-22T03:00:00Z",
        });
        for (const id of ALL_IDS) {
          const frame: BuyHoldHorizonsStreamFrame = {
            type: "horizon",
            horizon: {
              horizon_id: id,
              horizon_label: id.toUpperCase(),
              requested_start_date: "2024-01-01",
              effective_start_date: "2024-01-02",
              end_date: "2026-12-22",
              elapsed_years: 2.9,
              capital_span_days: 900,
              status: "ready",
              return_basis: "split_adj_price_only",
              entries_count: 5,
              capital_deployed: 500,
              entry_fees: 0,
              current_value: 600,
              bh_profit: 100,
              total_return_pct: 20,
              xirr_pct: 12,
              start_year_end_date: "2024-12-31",
              start_year_entries_count: 2,
              start_year_capital_deployed: 200,
              start_year_entry_fees: 0,
              start_year_current_value: 230,
              start_year_bh_profit: 30,
              start_year_return_pct: 15,
              eligible_count: 1,
              market_total_assets: 1,
              excluded_count: 0,
              excluded_symbols: [],
              missing_data_count: 0,
              error: null,
            },
          };
          onFrame(frame);
        }
        onFrame({
          type: "done",
          completed_horizons: 7,
          failed_horizons: 0,
          duration_ms: 10,
        });
      });

    const { result, rerender } = renderHook(
      ({ startDate }) =>
        useBuyHoldHorizons({
          enabled: true,
          strategyId: "norm200_1s",
          scopeKind: "market",
          scopeId: "index:US500",
          symbols: ["AAPL"],
          excludedSymbols: new Set(),
          params: { ...DEFAULT_NORM200_PARAMS, startDate },
          refreshTick: 0,
        }),
      { initialProps: { startDate: "2024-01-01" as string | null } }
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(streamSpy).toHaveBeenCalledTimes(1);
    expect(result.current.readyCount).toBe(7);

    // Changing Start Date must trigger ZERO new backend calls!
    rerender({ startDate: "2023-01-01" });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(streamSpy).toHaveBeenCalledTimes(1);

    // Per-horizon retry passes horizon_ids filter
    await act(async () => {
      result.current.retryHorizon("y2");
      await Promise.resolve();
    });
    expect(streamSpy).toHaveBeenCalledTimes(2);
    expect(streamSpy.mock.calls[1][0].horizon_ids).toEqual(["y2"]);
  });

  it("re-enables memoryCache on subsequent scope switches after refreshTick increments", async () => {
    const streamSpy = vi
      .spyOn(apiClient, "streamBuyHoldHorizons")
      .mockImplementation(async (req, onFrame) => {
        onFrame({
          type: "meta",
          request_id: "r",
          strategy_id: "norm200_1s",
          scope_kind: req.scope_kind,
          scope_id: req.scope_id,
          reference_end_date: "2026-12-22",
          market_total_assets: req.symbols.length,
          excluded_count: 0,
          currency_code: "USD",
          is_multi_currency: false,
          distinct_currencies: ["USD"],
          buy_per_trade: req.params.allocation,
          selection_mode: "all",
          horizons: ALL_IDS.map((id) => ({
            horizon_id: id,
            horizon_label: id.toUpperCase(),
            requested_start_date: "2024-01-01",
          })),
          cache_hit: false,
          as_of_utc: "2026-12-22T03:00:00Z",
        });
        for (const id of ALL_IDS) {
          onFrame({
            type: "horizon",
            horizon: {
              horizon_id: id,
              horizon_label: id.toUpperCase(),
              requested_start_date: "2024-01-01",
              effective_start_date: "2024-01-02",
              end_date: "2026-12-22",
              elapsed_years: 2.9,
              capital_span_days: 900,
              status: "ready",
              return_basis: "split_adj_price_only",
              entries_count: 5,
              capital_deployed: 500,
              entry_fees: 0,
              current_value: 600,
              bh_profit: 100,
              total_return_pct: 20,
              xirr_pct: 12,
              start_year_end_date: "2024-12-31",
              start_year_entries_count: 2,
              start_year_capital_deployed: 200,
              start_year_entry_fees: 0,
              start_year_current_value: 230,
              start_year_bh_profit: 30,
              start_year_return_pct: 15,
              eligible_count: 1,
              market_total_assets: 1,
              excluded_count: 0,
              excluded_symbols: [],
              missing_data_count: 0,
              error: null,
            },
          });
        }
        onFrame({
          type: "done",
          completed_horizons: 7,
          failed_horizons: 0,
          duration_ms: 5,
        });
      });

    const { rerender } = renderHook(
      ({ scopeId, refreshTick }) =>
        useBuyHoldHorizons({
          enabled: true,
          strategyId: "norm200_1s",
          scopeKind: "market",
          scopeId,
          symbols: ["AAPL"],
          excludedSymbols: new Set(),
          params: DEFAULT_NORM200_PARAMS,
          refreshTick,
        }),
      { initialProps: { scopeId: "index:US500", refreshTick: 0 } }
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(streamSpy).toHaveBeenCalledTimes(1);

    // Refresh forces a new call
    rerender({ scopeId: "index:US500", refreshTick: 1 });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(streamSpy).toHaveBeenCalledTimes(2);

    // Switch to another scope (misses cache -> call 3)
    rerender({ scopeId: "index:IBEX35", refreshTick: 1 });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(streamSpy).toHaveBeenCalledTimes(3);

    // Switch back to US500 with refreshTick STILL 1 -> MUST HIT CACHE (still 3 calls!)
    rerender({ scopeId: "index:US500", refreshTick: 1 });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(streamSpy).toHaveBeenCalledTimes(3);
  });

  it("supports concurrent per-horizon retries without stranding tiles and handles unexpected EOF", async () => {
    const resolvers = new Map<string, () => void>();
    vi.spyOn(apiClient, "streamBuyHoldHorizons").mockImplementation(
      (req, onFrame) =>
        new Promise<void>((resolve) => {
          const target = req.horizon_ids?.[0];
          if (!target) {
            onFrame({
              type: "done",
              completed_horizons: 0,
              failed_horizons: 7,
              duration_ms: 1,
            });
            resolve();
            return;
          }
          resolvers.set(target, () => {
            if (target === "y2") {
              onFrame({
                type: "horizon",
                horizon: {
                  horizon_id: "y2",
                  horizon_label: "Y-2",
                  requested_start_date: "2024-01-01",
                  effective_start_date: "2024-01-02",
                  end_date: "2026-12-22",
                  elapsed_years: 2.9,
                  capital_span_days: 900,
                  status: "ready",
                  return_basis: "split_adj_price_only",
                  entries_count: 1,
                  capital_deployed: 100,
                  entry_fees: 0,
                  current_value: 150,
                  bh_profit: 50,
                  total_return_pct: 50,
                  xirr_pct: 15,
                  start_year_end_date: "2024-12-31",
                  start_year_entries_count: 1,
                  start_year_capital_deployed: 100,
                  start_year_entry_fees: 0,
                  start_year_current_value: 112,
                  start_year_bh_profit: 12,
                  start_year_return_pct: 12,
                  eligible_count: 1,
                  market_total_assets: 1,
                  excluded_count: 0,
                  excluded_symbols: [],
                  missing_data_count: 0,
                  error: null,
                },
              });
            }
            // y5 intentionally closes without emitting a horizon frame (unexpected EOF)
            resolve();
          });
        })
    );

    const { result } = renderHook(() =>
      useBuyHoldHorizons({
        enabled: true,
        strategyId: "norm200_1s",
        scopeKind: "market",
        scopeId: "index:US500",
        symbols: ["AAPL"],
        excludedSymbols: new Set(),
        params: DEFAULT_NORM200_PARAMS,
        refreshTick: 0,
      })
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });

    await act(async () => {
      result.current.retryHorizon("y2");
      result.current.retryHorizon("y5");
    });

    await act(async () => {
      resolvers.get("y2")?.();
      resolvers.get("y5")?.();
      await Promise.resolve();
      await Promise.resolve();
    });

    const y2 = result.current.horizons.find((h) => h.horizon_id === "y2");
    const y5 = result.current.horizons.find((h) => h.horizon_id === "y5");
    expect(y2?.status).toBe("ready");
    expect(y5?.status).toBe("error");
  });
});
