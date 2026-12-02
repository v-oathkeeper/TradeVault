import { Decimal, roundToINR, toDecimal } from '@/lib/calculations/decimal-utils';
import type { OwnerCapitalSummary, StrategyBucket, StrategyCapitalSummary } from '@/types/capital';

export type CapitalOwnerBase = Pick<
  OwnerCapitalSummary,
  | 'portfolioOwnerId'
  | 'displayName'
  | 'relationshipLabel'
  | 'initialCapital'
  | 'allTimeProfit'
  | 'profitWithdrawn'
  | 'intraday'
  | 'swing'
>;

export interface OpenPositionInvestment {
  portfolioOwnerId: string;
  status: string;
  strategyBucket: StrategyBucket;
  entryPrice: number | string;
  quantity: number;
}

export interface OwnerPortfolioCapitalMetrics extends CapitalOwnerBase {
  totalCapital: number;
  investedAmount: number;
  availableForInvestment: number;
  currentCapital: number;
  strategyMetrics: {
    intraday: StrategyAllocationMetrics;
    swing: StrategyAllocationMetrics;
  };
}

export interface StrategyAllocationMetrics {
  strategyBucket: StrategyBucket;
  initialCapital: number;
  openingCapital: number;
  additionalCapital: number;
  contributedCapital: number;
  netRealizedPnl: number;
  profitWithdrawn: number;
  capitalWithdrawn: number;
  profitAvailableForWithdrawal: number;
  currentCapital: number;
  investedAmount: number;
  availableForInvestment: number;
}

export interface HouseholdPortfolioCapitalMetrics {
  owners: OwnerPortfolioCapitalMetrics[];
  combined: Pick<
    OwnerPortfolioCapitalMetrics,
    'totalCapital' | 'investedAmount' | 'availableForInvestment' | 'currentCapital'
  >;
}

/**
 * Derives owner and strategy allocation figures from the capital ledger and
 * open trades. Current capital includes realized P&L and subtracts profit
 * withdrawals; strategy-level values follow the strategy ledger.
 * Open-position cost is entry price × quantity.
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
    const currentCapital = totalCapital
      .plus(toDecimal(owner.allTimeProfit))
      .minus(toDecimal(owner.profitWithdrawn));
    const calculateStrategyMetrics = (
      strategyBucket: StrategyBucket,
      strategy: StrategyCapitalSummary
    ): StrategyAllocationMetrics => {
      const strategyInvested = positions.reduce((total, position) => {
        if (
          position.status !== 'OPEN' ||
          position.portfolioOwnerId !== owner.portfolioOwnerId ||
          position.strategyBucket !== strategyBucket
        ) {
          return total;
        }

        return total.plus(toDecimal(position.entryPrice).times(position.quantity));
      }, new Decimal(0));
      const strategyCurrent = toDecimal(strategy.currentCapital);

      return {
        strategyBucket,
        initialCapital: strategy.initialCapital,
        openingCapital: strategy.openingCapital,
        additionalCapital: strategy.additionalCapital,
        contributedCapital: strategy.contributedCapital,
        netRealizedPnl: strategy.cumulativeNetRealizedPnl,
        profitWithdrawn: strategy.cumulativeProfitWithdrawals,
        capitalWithdrawn: strategy.cumulativeCapitalWithdrawals,
        profitAvailableForWithdrawal: strategy.availableProfitForWithdrawal,
        currentCapital: strategy.currentCapital,
        investedAmount: roundToINR(strategyInvested).toNumber(),
        availableForInvestment: roundToINR(strategyCurrent.minus(strategyInvested)).toNumber(),
      };
    };

    return {
      ...owner,
      totalCapital: roundToINR(totalCapital).toNumber(),
      investedAmount: roundToINR(investedAmount).toNumber(),
      availableForInvestment: roundToINR(currentCapital.minus(investedAmount)).toNumber(),
      currentCapital: roundToINR(currentCapital).toNumber(),
      strategyMetrics: {
        intraday: calculateStrategyMetrics('INTRADAY', owner.intraday),
        swing: calculateStrategyMetrics('SWING', owner.swing),
      },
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
