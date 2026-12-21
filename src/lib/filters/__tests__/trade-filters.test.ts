import { describe, it, expect } from 'vitest';
import {
  buildScopeSearchParams,
  filterTradesByScope,
  getCurrentIndianFY,
  parseDateRangePreset,
  parseOwnerFilter,
  parseStrategyView,
} from '../trade-filters';

describe('trade-filters', () => {
  it('computes Indian Financial Year boundaries accurately across March/April IST', () => {
    const dec2026 = new Date('2026-12-21T10:00:00+05:30');
    expect(getCurrentIndianFY(dec2026)).toMatchObject({
      label: 'FY 2026-27',
      startDate: '2026-04-01',
      endDate: '2027-03-31',
    });

    const feb2027 = new Date('2027-02-15T10:00:00+05:30');
    expect(getCurrentIndianFY(feb2027)).toMatchObject({
      label: 'FY 2026-27',
      startDate: '2026-04-01',
      endDate: '2027-03-31',
    });

    const apr2027 = new Date('2027-04-01T00:05:00+05:30');
    expect(getCurrentIndianFY(apr2027)).toMatchObject({
      label: 'FY 2027-28',
      startDate: '2027-04-01',
      endDate: '2028-03-31',
    });
  });

  it('parses URL parameters safely with sensible defaults', () => {
    expect(parseDateRangePreset('FY')).toBe('fy');
    expect(parseDateRangePreset('invalid')).toBe('all');
    expect(parseStrategyView('MIS')).toBe('INTRADAY');
    expect(parseStrategyView('CNC')).toBe('SWING');
    expect(parseStrategyView('unknown')).toBe('COMBINED');
    expect(parseOwnerFilter('owner-1', ['owner-1', 'owner-2'])).toBe('owner-1');
    expect(parseOwnerFilter('bad-id', ['owner-1'])).toBe('combined');
  });

  it('builds clean query strings omitting default values', () => {
    const initial = new URLSearchParams('owner=owner-1&strategy=INTRADAY&range=fy&tab=weekly');
    expect(
      buildScopeSearchParams(initial, { owner: 'combined', strategy: 'COMBINED', range: 'all', tab: 'performance' })
    ).toBe('');
    expect(buildScopeSearchParams(new URLSearchParams(), { strategy: 'SWING', range: 'fy' })).toBe(
      'strategy=SWING&range=fy'
    );
  });

  it('filters trades consistently by owner, strategy, and FY date range', () => {
    const now = new Date('2026-12-21T15:30:00+05:30');
    const trades = [
      {
        id: 'in-fy-intraday',
        portfolioOwnerId: 'h',
        tradeType: 'INTRADAY' as const,
        status: 'CLOSED' as const,
        entryAt: '2026-12-21T09:30:00+05:30',
        exitAt: '2026-12-21T15:00:00+05:30',
      },
      {
        id: 'prev-fy-intraday',
        portfolioOwnerId: 'h',
        tradeType: 'INTRADAY' as const,
        status: 'CLOSED' as const,
        entryAt: '2026-03-31T09:30:00+05:30',
        exitAt: '2026-03-31T15:00:00+05:30',
      },
      {
        id: 'in-fy-swing-wife',
        portfolioOwnerId: 'w',
        tradeType: 'DELIVERY' as const,
        status: 'OPEN' as const,
        entryAt: '2026-11-10T10:00:00+05:30',
        exitAt: null,
      },
    ];

    expect(
      filterTradesByScope(trades, { ownerId: 'h', strategy: 'INTRADAY', range: 'fy', now }).map((t) => t.id)
    ).toEqual(['in-fy-intraday']);

    expect(
      filterTradesByScope(trades, { ownerId: 'combined', strategy: 'SWING', range: 'fy', now }).map((t) => t.id)
    ).toEqual(['in-fy-swing-wife']);

    expect(
      filterTradesByScope(trades, { ownerId: 'h', strategy: 'COMBINED', range: 'all', now })
    ).toHaveLength(2);
  });
});
