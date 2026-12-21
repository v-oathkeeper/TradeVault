import { describe, expect, it, vi } from 'vitest';
import type { QueryClient } from '@tanstack/react-query';
import {
  invalidateCapitalQueries,
  invalidateTradeQueries,
  queryKeys,
} from '@/lib/query/keys';

describe('queryKeys & cache invalidation', () => {
  it('scopes trade, capital, and weekly report keys by householdId', () => {
    expect(queryKeys.trades('hh-1')).toEqual(['trades', 'hh-1']);
    expect(queryKeys.capitalSummary('hh-1')).toEqual(['capital-summary', 'hh-1']);
    expect(queryKeys.capitalTransactions('hh-1', 'INTRADAY')).toEqual([
      'capital-transactions',
      'hh-1',
      'INTRADAY',
    ]);
    expect(
      queryKeys.weeklyReport('hh-1', {
        startDate: '2026-12-14',
        endDate: '2026-12-18',
        portfolioOwner: 'all',
        strategy: 'BOTH',
        broker: 'ALL',
      })
    ).toEqual([
      'weekly-report',
      'hh-1',
      {
        startDate: '2026-12-14',
        endDate: '2026-12-18',
        portfolioOwner: 'all',
        strategy: 'BOTH',
        broker: 'ALL',
      },
    ]);
  });

  it('invalidates trades, capital summary, weekly reports, and optional trade detail on trade mutations', () => {
    const invalidateQueries = vi.fn();
    const client = { invalidateQueries } as unknown as QueryClient;

    invalidateTradeQueries(client, 'trade-42');

    expect(invalidateQueries).toHaveBeenCalledTimes(4);
    expect(invalidateQueries).toHaveBeenNthCalledWith(1, { queryKey: ['trades'] });
    expect(invalidateQueries).toHaveBeenNthCalledWith(2, { queryKey: ['capital-summary'] });
    expect(invalidateQueries).toHaveBeenNthCalledWith(3, { queryKey: ['weekly-report'] });
    expect(invalidateQueries).toHaveBeenNthCalledWith(4, { queryKey: ['trade', 'trade-42'] });
  });

  it('invalidates capital summary and transactions on capital mutations', () => {
    const invalidateQueries = vi.fn();
    const client = { invalidateQueries } as unknown as QueryClient;

    invalidateCapitalQueries(client);

    expect(invalidateQueries).toHaveBeenCalledTimes(2);
    expect(invalidateQueries).toHaveBeenNthCalledWith(1, { queryKey: ['capital-summary'] });
    expect(invalidateQueries).toHaveBeenNthCalledWith(2, { queryKey: ['capital-transactions'] });
  });
});
