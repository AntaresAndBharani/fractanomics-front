import { NORM200_MEAN_REVERSION_STRATEGY } from "./norm200MeanReversion";
import type { Norm200StrategyParams, StrategyDefinition, StrategyId } from "./types";

export const STRATEGIES: readonly StrategyDefinition<Norm200StrategyParams>[] = [
  NORM200_MEAN_REVERSION_STRATEGY,
];

export const DEFAULT_STRATEGY_ID: StrategyId = "norm200_1s";

export function getStrategyById(
  id: string | null | undefined
): StrategyDefinition<Norm200StrategyParams> | null {
  if (!id) return null;
  const cleaned = id.trim().toLowerCase();
  return STRATEGIES.find((s) => s.id === cleaned) ?? null;
}
