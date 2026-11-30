import { Decimal, roundToINR, toDecimal } from '@/lib/calculations/decimal-utils';
import type { OwnerCapitalSummary } from '@/types/capital';

export type CapitalOwnerBase = Pick<
  OwnerCapitalSummary,
  'portfolioOwnerId' | 'displayName' | 'relationshipLabel' | 'initialCapital' | 'allTimeProfit'
>;

export interface OpenPositionInvestment {
  portfolioOwnerId: string;
  status: string;
  entryPrice: number | string;
  quantity: number;
}

export interface OwnerPortfolioCapitalMetrics extends CapitalOwnerBase {
  totalCapital: number;
  investedAmount: number;
  availableForInvestment: number;
  currentCapital: number;
}

export interface HouseholdPortfolioCapitalMetrics {
  owners: OwnerPortfolioCapitalMetrics[];
  combined: Pick<
    OwnerPortfolioCapitalMetrics,
    'totalCapital' | 'investedAmount' | 'availableForInvestment' | 'currentCapital'
  >;
}

/**
 * Derives the dashboard's allocation figures from the capital ledger and open
 * trades. Current capital follows the requested definition: initial capital
 * plus cumulative net realized P&L. Open-position cost is entry price × quantity.
 */
export function calculatePortfolioCapitalMetrics(
  owners: readonly CapitalOwnerBase[],
  positions: readonly OpenPositionInvestment[]
): HouseholdPortfolioCapitalMetrics {
  const ownerMetrics = owners.map((owner): OwnerPortfolioCapitalMetrics => {
    const investedAmount = positions.reduce((total, position) => {
      if (position.status !== 'OPEN' || position.portfolioOwnerId !== owner.portfolioOwnerId) {
        return total;
      }

      return total.plus(toDecimal(position.entryPrice).times(position.quantity));
    }, new Decimal(0));

    const totalCapital = toDecimal(owner.initialCapital);
    const currentCapital = totalCapital.plus(toDecimal(owner.allTimeProfit));

    return {
      ...owner,
      totalCapital: roundToINR(totalCapital).toNumber(),
      investedAmount: roundToINR(investedAmount).toNumber(),
      availableForInvestment: roundToINR(currentCapital.minus(investedAmount)).toNumber(),
      currentCapital: roundToINR(currentCapital).toNumber(),
    };
  });

  const combined = ownerMetrics.reduce(
    (totals, owner) => ({
      totalCapital: totals.totalCapital.plus(owner.totalCapital),
      investedAmount: totals.investedAmount.plus(owner.investedAmount),
      availableForInvestment: totals.availableForInvestment.plus(owner.availableForInvestment),
      currentCapital: totals.currentCapital.plus(owner.currentCapital),
    }),
    {
      totalCapital: new Decimal(0),
      investedAmount: new Decimal(0),
      availableForInvestment: new Decimal(0),
      currentCapital: new Decimal(0),
    }
  );

  return {
    owners: ownerMetrics,
    combined: {
      totalCapital: roundToINR(combined.totalCapital).toNumber(),
      investedAmount: roundToINR(combined.investedAmount).toNumber(),
      availableForInvestment: roundToINR(combined.availableForInvestment).toNumber(),
      currentCapital: roundToINR(combined.currentCapital).toNumber(),
    },
  };
}
