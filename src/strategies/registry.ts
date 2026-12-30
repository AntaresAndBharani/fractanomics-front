import { HA_MA_STACK_STRATEGY } from "./haMaStack";
import { NORM200_MEAN_REVERSION_STRATEGY } from "./norm200MeanReversion";
import type { Norm200StrategyParams, StrategyDefinition, StrategyId } from "./types";

export const STRATEGIES: readonly StrategyDefinition<Norm200StrategyParams>[] = [
  NORM200_MEAN_REVERSION_STRATEGY,
  HA_MA_STACK_STRATEGY,
];

export const DEFAULT_STRATEGY_ID: StrategyId = "norm200_1s";

/** Bump when a strategy's simulation math changes to invalidate cached summaries. */
export const STRATEGY_CACHE_VERSION: Readonly<Record<StrategyId, number>> = {
  norm200_1s: 2,
  ha_ma_1m: 1,
};

export function getStrategyById(
  id: string | null | undefined
): StrategyDefinition<Norm200StrategyParams> | null {
  if (!id) return null;
  const cleaned = id.trim().toLowerCase();
  return STRATEGIES.find((s) => s.id === cleaned) ?? null;
}
