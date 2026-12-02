import { describe, expect, it } from 'vitest';
import type { OwnerCapitalSummary, StrategyCapitalSummary } from '@/types/capital';
import {
  getPreferredWithdrawalBucket,
  getWithdrawalLimit,
  isValidWithdrawalAmount,
  parseWithdrawalAmount,
} from '../withdrawal';

function strategy(
  strategyBucket: 'INTRADAY' | 'SWING',
  availableProfitForWithdrawal: number,
  contributedCapital: number
): StrategyCapitalSummary {
  return {
    portfolioOwnerId: 'owner-1',
    strategyBucket,
    initialCapital: contributedCapital,
    openingCapital: contributedCapital,
    additionalCapital: 0,
    contributedCapital,
    cumulativeNetRealizedPnl: availableProfitForWithdrawal,
    cumulativeProfitWithdrawals: 0,
    cumulativeCapitalWithdrawals: 0,
    availableProfitForWithdrawal,
    currentCapital: contributedCapital + availableProfitForWithdrawal,
    closedTradeCount: 0,
    hasCapitalHistory: contributedCapital > 0,
  };
}

const owner: OwnerCapitalSummary = {
  portfolioOwnerId: 'owner-1',
  displayName: 'Owner',
  relationshipLabel: 'Self',
  investedCapital: 45_000,
  availableProfit: 1_250,
  allTimeProfit: 1_500,
  initialCapital: 40_000,
  additionalCapital: 5_000,
  profitWithdrawn: 250,
  capitalWithdrawn: 0,
  intraday: strategy('INTRADAY', 0, 20_000),
  swing: strategy('SWING', 1_250, 25_000),
  totalContributedCapital: 45_000,
  totalCurrentCapital: 46_250,
  totalNetRealizedPnl: 1_500,
  totalAvailableProfitForWithdrawal: 1_250,
  totalProfitWithdrawn: 250,
  totalCapitalWithdrawn: 0,
};

describe('withdrawal balance selection', () => {
  it('uses the selected Swing profit instead of an empty Intraday balance', () => {
    expect(getWithdrawalLimit(owner, 'PROFIT', 'SWING')).toBe(1_250);
    expect(getWithdrawalLimit(owner, 'PROFIT', 'INTRADAY')).toBe(0);
  });

  it('automatically selects Swing when profit exists only in Swing', () => {
    expect(getPreferredWithdrawalBucket(owner, 'PROFIT')).toBe('SWING');
  });

  it('selects the bucket with the larger positive available profit', () => {
    const mixed = { ...owner, intraday: strategy('INTRADAY', 900, 20_000) };
    expect(getPreferredWithdrawalBucket(mixed, 'PROFIT')).toBe('SWING');
    expect(getPreferredWithdrawalBucket({ ...mixed, swing: strategy('SWING', 1_500, 25_000) }, 'PROFIT')).toBe('SWING');
  });

  it('selects Intraday on ties for a stable default', () => {
    const tied = { ...owner, intraday: strategy('INTRADAY', 1_250, 20_000) };
    expect(getPreferredWithdrawalBucket(tied, 'PROFIT')).toBe('INTRADAY');
  });

  it('uses strategy contributed capital for capital withdrawals', () => {
    expect(getWithdrawalLimit(owner, 'CAPITAL', 'INTRADAY')).toBe(20_000);
    expect(getWithdrawalLimit(owner, 'CAPITAL', 'SWING')).toBe(25_000);
  });

  it('uses the combined owner balance only when no strategy is requested', () => {
    expect(getWithdrawalLimit(owner, 'PROFIT')).toBe(1_250);
    expect(getWithdrawalLimit(owner, 'CAPITAL')).toBe(45_000);
  });

  it('returns zero for a missing owner instead of allowing a false positive', () => {
    expect(getWithdrawalLimit(undefined, 'PROFIT', 'SWING')).toBe(0);
    expect(getPreferredWithdrawalBucket(undefined, 'CAPITAL')).toBe('INTRADAY');
  });
});

describe('withdrawal amount precision', () => {
  it.each([
    ['1', 1],
    ['0.01', 0.01],
    ['0.1', 0.1],
    ['.50', 0.5],
    ['1.', 1],
    ['123456.78', 123456.78],
    [' 25.50 ', 25.5],
  ])('parses valid two-decimal amount %s', (raw, expected) => {
    expect(parseWithdrawalAmount(raw)).toBe(expected);
  });

  it.each(['', '0', '0.00', '-1', '1.001', '1.000', '.', 'abc', '1e2'])('rejects invalid amount input %s', (raw) => {
    expect(parseWithdrawalAmount(raw)).toBeNull();
  });

  it.each([0, -0.01, 0.001, 1.001, Number.NaN, Number.POSITIVE_INFINITY])(
    'rejects invalid numeric ledger amount %s',
    (amount) => expect(isValidWithdrawalAmount(amount)).toBe(false)
  );

  it.each([0.01, 0.1, 1, 12.34, 1000000.99])('accepts exact rupee precision %s', (amount) => {
    expect(isValidWithdrawalAmount(amount)).toBe(true);
  });
});
