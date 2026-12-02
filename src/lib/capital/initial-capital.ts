import { Decimal, roundToINR, toDecimal } from '@/lib/calculations/decimal-utils';
import type { OwnerCapitalSummary, StrategyBucket } from '@/types/capital';
import type { OpenPositionInvestment } from '@/lib/capital/portfolio-metrics';

export interface SuggestedOpeningCapital {
  portfolioOwnerId: string;
  intraday: number;
  swing: number;
}

/**
 * Suggest starting allocations only for strategy ledgers with no capital
 * history. Intraday starts at ₹10,000 per owner; Swing starts at open-position
 * entry cost. Existing ledger history is left for the user to edit explicitly.
 */
export function suggestOpeningCapital(
  owners: readonly OwnerCapitalSummary[],
  positions: readonly OpenPositionInvestment[]
): SuggestedOpeningCapital[] {
  return owners.map((owner) => {
    const suggestForStrategy = (strategyBucket: StrategyBucket): number => {
      const strategy = strategyBucket === 'INTRADAY' ? owner.intraday : owner.swing;
      if (strategy.hasCapitalHistory) return 0;

      if (strategyBucket === 'INTRADAY') return 10_000;

      const openPositionCost = positions.reduce((total, position) => {
        if (
          position.status !== 'OPEN' ||
          position.portfolioOwnerId !== owner.portfolioOwnerId ||
          position.strategyBucket !== 'SWING'
        ) {
          return total;
        }

        return total.plus(toDecimal(position.entryPrice).times(position.quantity));
      }, new Decimal(0));

      return roundToINR(openPositionCost).toNumber();
    };

    return {
      portfolioOwnerId: owner.portfolioOwnerId,
      intraday: suggestForStrategy('INTRADAY'),
      swing: suggestForStrategy('SWING'),
    };
  });
}
