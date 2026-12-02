import { describe, expect, it } from 'vitest';
import type { OwnerCapitalSummary, StrategyBucket, StrategyCapitalSummary } from '@/types/capital';
import type { OpenPositionInvestment } from '../portfolio-metrics';
import { suggestOpeningCapital } from '../initial-capital';

function strategy(
  portfolioOwnerId: string,
  strategyBucket: StrategyBucket,
  overrides: Partial<StrategyCapitalSummary> = {}
): StrategyCapitalSummary {
  return {
    portfolioOwnerId,
    strategyBucket,
    initialCapital: 0,
    openingCapital: 0,
    additionalCapital: 0,
    contributedCapital: 0,
    cumulativeNetRealizedPnl: 0,
    cumulativeProfitWithdrawals: 0,
    cumulativeCapitalWithdrawals: 0,
    availableProfitForWithdrawal: 0,
    currentCapital: 0,
    closedTradeCount: 0,
    hasCapitalHistory: false,
    ...overrides,
  };
}

function owner(portfolioOwnerId: string, overrides: Partial<OwnerCapitalSummary> = {}): OwnerCapitalSummary {
  return {
    portfolioOwnerId,
    displayName: portfolioOwnerId,
    relationshipLabel: 'Member',
    investedCapital: 0,
    availableProfit: 0,
    allTimeProfit: 0,
    initialCapital: 0,
    additionalCapital: 0,
    profitWithdrawn: 0,
    capitalWithdrawn: 0,
    intraday: strategy(portfolioOwnerId, 'INTRADAY'),
    swing: strategy(portfolioOwnerId, 'SWING'),
    totalContributedCapital: 0,
    totalCurrentCapital: 0,
    totalNetRealizedPnl: 0,
    totalAvailableProfitForWithdrawal: 0,
    totalProfitWithdrawn: 0,
    totalCapitalWithdrawn: 0,
    ...overrides,
  };
}

describe('suggestOpeningCapital', () => {
  it('suggests ₹10,000 Intraday and each owner’s open Swing entry cost', () => {
    const positions: OpenPositionInvestment[] = [
      { portfolioOwnerId: 'husband', status: 'OPEN', strategyBucket: 'SWING', entryPrice: 125.5, quantity: 20 },
      { portfolioOwnerId: 'husband', status: 'CLOSED', strategyBucket: 'SWING', entryPrice: 5_000, quantity: 2 },
      { portfolioOwnerId: 'wife', status: 'OPEN', strategyBucket: 'SWING', entryPrice: '40.25', quantity: 10 },
      { portfolioOwnerId: 'wife', status: 'OPEN', strategyBucket: 'INTRADAY', entryPrice: 100, quantity: 50 },
    ];

    expect(suggestOpeningCapital([owner('husband'), owner('wife')], positions)).toEqual([
      { portfolioOwnerId: 'husband', intraday: 10_000, swing: 2_510 },
      { portfolioOwnerId: 'wife', intraday: 10_000, swing: 402.5 },
    ]);
  });

  it('does not suggest defaults for a strategy with capital history', () => {
    const husband = owner('husband', {
      intraday: strategy('husband', 'INTRADAY', {
        hasCapitalHistory: true,
        openingCapital: 10_000,
        initialCapital: 12_000,
        additionalCapital: 2_000,
      }),
    });

    expect(suggestOpeningCapital([husband], [
      { portfolioOwnerId: 'husband', status: 'OPEN', strategyBucket: 'SWING', entryPrice: 100, quantity: 10 },
    ])).toEqual([{ portfolioOwnerId: 'husband', intraday: 0, swing: 1_000 }]);
  });
});
