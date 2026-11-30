import { describe, expect, it } from 'vitest';
import { calculatePortfolioCapitalMetrics } from '../portfolio-metrics';
import type { CapitalOwnerBase, OpenPositionInvestment } from '../portfolio-metrics';

const husband: CapitalOwnerBase = {
  portfolioOwnerId: 'husband',
  displayName: 'Husband',
  relationshipLabel: 'Husband',
  initialCapital: 50_000,
  allTimeProfit: 1_250,
};

const wife: CapitalOwnerBase = {
  portfolioOwnerId: 'wife',
  displayName: 'Wife',
  relationshipLabel: 'Wife',
  initialCapital: 30_000,
  allTimeProfit: -500,
};

describe('calculatePortfolioCapitalMetrics', () => {
  it('shows capital, open-position investment, available investment, and current capital per owner', () => {
    const positions: OpenPositionInvestment[] = [
      { portfolioOwnerId: 'husband', status: 'OPEN', entryPrice: 125.5, quantity: 20 },
      { portfolioOwnerId: 'wife', status: 'OPEN', entryPrice: 400, quantity: 10 },
      { portfolioOwnerId: 'wife', status: 'CLOSED', entryPrice: 99, quantity: 100 },
    ];

    const result = calculatePortfolioCapitalMetrics([husband, wife], positions);

    expect(result.owners).toEqual([
      {
        ...husband,
        totalCapital: 50_000,
        investedAmount: 2_510,
        availableForInvestment: 48_740,
        currentCapital: 51_250,
      },
      {
        ...wife,
        totalCapital: 30_000,
        investedAmount: 4_000,
        availableForInvestment: 25_500,
        currentCapital: 29_500,
      },
    ]);
  });

  it('calculates available investment as current capital minus open positions, including a shortfall', () => {
    const result = calculatePortfolioCapitalMetrics(
      [{ ...wife, initialCapital: 5_000, allTimeProfit: 200 }],
      [{ portfolioOwnerId: 'wife', status: 'OPEN', entryPrice: 1_300.25, quantity: 4 }]
    );

    expect(result.owners[0].currentCapital).toBe(5_200);
    expect(result.owners[0].investedAmount).toBe(5_201);
    expect(result.owners[0].availableForInvestment).toBe(-1);
  });

  it('uses decimal-safe arithmetic and sums owner totals for the household', () => {
    const result = calculatePortfolioCapitalMetrics(
      [
        { ...husband, initialCapital: 100.1, allTimeProfit: 0.2 },
        { ...wife, initialCapital: 200.2, allTimeProfit: 0.1 },
      ],
      [
        { portfolioOwnerId: 'husband', status: 'OPEN', entryPrice: 0.1, quantity: 3 },
        { portfolioOwnerId: 'wife', status: 'OPEN', entryPrice: 10.05, quantity: 2 },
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
