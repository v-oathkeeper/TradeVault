import type { TradeType } from '@/types/app';
import { tradeTypeToStrategyBucket, type CapitalStrategyView } from '@/types/capital';

/** Filter dashboard chart trades by the selected capital strategy. */
export function filterTradesForStrategy<T extends { tradeType: TradeType }>(
  trades: readonly T[],
  strategyView: CapitalStrategyView
): T[] {
  if (strategyView === 'COMBINED') return [...trades];

  return trades.filter((trade) => tradeTypeToStrategyBucket(trade.tradeType) === strategyView);
}
