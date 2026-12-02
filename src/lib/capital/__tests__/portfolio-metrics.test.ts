import { describe, expect, it } from 'vitest';
import { calculatePortfolioCapitalMetrics } from '../portfolio-metrics';
import type { CapitalOwnerBase, OpenPositionInvestment } from '../portfolio-metrics';
import type { StrategyBucket, StrategyCapitalSummary } from '@/types/capital';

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

const husband: CapitalOwnerBase = {
  portfolioOwnerId: 'husband',
  displayName: 'Husband',
  relationshipLabel: 'Husband',
  initialCapital: 50_000,
  allTimeProfit: 1_250,
  profitWithdrawn: 0,
  intraday: strategy('husband', 'INTRADAY', { initialCapital: 40_000, contributedCapital: 40_000, cumulativeNetRealizedPnl: 1_000, currentCapital: 41_000 }),
  swing: strategy('husband', 'SWING', { initialCapital: 10_000, contributedCapital: 10_000, cumulativeNetRealizedPnl: 250, currentCapital: 10_250 }),
};

const wife: CapitalOwnerBase = {
  portfolioOwnerId: 'wife',
  displayName: 'Wife',
  relationshipLabel: 'Wife',
  initialCapital: 30_000,
  allTimeProfit: -500,
  profitWithdrawn: 0,
  intraday: strategy('wife', 'INTRADAY', { initialCapital: 20_000, contributedCapital: 20_000, cumulativeNetRealizedPnl: -250, currentCapital: 19_750 }),
  swing: strategy('wife', 'SWING', { initialCapital: 10_000, contributedCapital: 10_000, cumulativeNetRealizedPnl: -250, currentCapital: 9_750 }),
};

describe('calculatePortfolioCapitalMetrics', () => {
  it('shows capital, open-position investment, available investment, and current capital per owner', () => {
    const positions: OpenPositionInvestment[] = [
      { portfolioOwnerId: 'husband', status: 'OPEN', strategyBucket: 'INTRADAY', entryPrice: 125.5, quantity: 20 },
      { portfolioOwnerId: 'wife', status: 'OPEN', strategyBucket: 'SWING', entryPrice: 400, quantity: 10 },
      { portfolioOwnerId: 'wife', status: 'CLOSED', strategyBucket: 'SWING', entryPrice: 99, quantity: 100 },
    ];

    const result = calculatePortfolioCapitalMetrics([husband, wife], positions);

    expect(result.owners[0]).toMatchObject({
      totalCapital: 50_000,
      investedAmount: 2_510,
      availableForInvestment: 48_740,
      currentCapital: 51_250,
      strategyMetrics: {
        intraday: { investedAmount: 2_510, availableForInvestment: 38_490 },
        swing: { investedAmount: 0, availableForInvestment: 10_250 },
      },
    });
    expect(result.owners[1]).toMatchObject({
      totalCapital: 30_000,
      investedAmount: 4_000,
      availableForInvestment: 25_500,
      currentCapital: 29_500,
      strategyMetrics: {
        intraday: { investedAmount: 0, availableForInvestment: 19_750 },
        swing: { investedAmount: 4_000, availableForInvestment: 5_750 },
      },
    });
  });

  it('calculates available investment as current capital minus open positions, including a shortfall', () => {
    const result = calculatePortfolioCapitalMetrics(
      [{ ...wife, initialCapital: 5_000, allTimeProfit: 200 }],
      [{ portfolioOwnerId: 'wife', status: 'OPEN', strategyBucket: 'SWING', entryPrice: 1_300.25, quantity: 4 }]
    );

    expect(result.owners[0].currentCapital).toBe(5_200);
    expect(result.owners[0].investedAmount).toBe(5_201);
    expect(result.owners[0].availableForInvestment).toBe(-1);
  });

  it('subtracts withdrawn profit from current and unused capital without changing initial capital', () => {
    const result = calculatePortfolioCapitalMetrics(
      [{ ...wife, profitWithdrawn: 1_000 }],
      [{ portfolioOwnerId: 'wife', status: 'OPEN', strategyBucket: 'SWING', entryPrice: 400, quantity: 10 }]
    );

    expect(result.owners[0].totalCapital).toBe(30_000);
    expect(result.owners[0].currentCapital).toBe(28_500);
    expect(result.owners[0].investedAmount).toBe(4_000);
    expect(result.owners[0].availableForInvestment).toBe(24_500);
  });

  it('uses decimal-safe arithmetic and sums owner totals for the household', () => {
    const result = calculatePortfolioCapitalMetrics(
      [
        { ...husband, initialCapital: 100.1, allTimeProfit: 0.2 },
        { ...wife, initialCapital: 200.2, allTimeProfit: 0.1 },
      ],
      [
        { portfolioOwnerId: 'husband', status: 'OPEN', strategyBucket: 'INTRADAY', entryPrice: 0.1, quantity: 3 },
        { portfolioOwnerId: 'wife', status: 'OPEN', strategyBucket: 'SWING', entryPrice: 10.05, quantity: 2 },
      ]
    );

    expect(result.owners[0].investedAmount).toBe(0.3);
    expect(result.owners[0].availableForInvestment).toBe(100);
    expect(result.combined).toEqual({
      totalCapital: 300.3,
      investedAmount: 20.4,
      availableForInvestment: 280.2,
      currentCapital: 300.6,
    });
  });

  it('returns zeros for owners with no capital or open positions', () => {
    const result = calculatePortfolioCapitalMetrics(
      [{ ...husband, initialCapital: 0, allTimeProfit: 0 }],
      []
    );

    expect(result.owners[0].investedAmount).toBe(0);
    expect(result.owners[0].availableForInvestment).toBe(0);
    expect(result.combined.currentCapital).toBe(0);
  });
});
