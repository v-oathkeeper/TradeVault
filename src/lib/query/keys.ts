import type { QueryClient } from '@tanstack/react-query';

export interface WeeklyReportQueryParams {
  startDate: string;
  endDate: string;
  portfolioOwner: string;
  strategy: 'BOTH' | 'INTRADAY' | 'SWING';
  broker: 'ALL' | 'ZERODHA' | 'SHOONYA';
}

export const queryKeys = {
  tradesRoot: ['trades'] as const,
  trades: (householdId: string) => ['trades', householdId] as const,
  trade: (tradeId: string) => ['trade', tradeId] as const,
  capitalSummaryRoot: ['capital-summary'] as const,
  capitalSummary: (householdId: string) => ['capital-summary', householdId] as const,
  capitalTransactionsRoot: ['capital-transactions'] as const,
  capitalTransactions: (householdId: string, strategyView: string) =>
    ['capital-transactions', householdId, strategyView] as const,
  weeklyReportsRoot: ['weekly-report'] as const,
  weeklyReport: (householdId: string, params: WeeklyReportQueryParams) =>
    ['weekly-report', householdId, params] as const,
};

/** Invalidates trade lists, derived capital summary, and weekly reports after any trade mutation. */
export function invalidateTradeQueries(queryClient: QueryClient, tradeId?: string): void {
  queryClient.invalidateQueries({ queryKey: queryKeys.tradesRoot });
  queryClient.invalidateQueries({ queryKey: queryKeys.capitalSummaryRoot });
  queryClient.invalidateQueries({ queryKey: queryKeys.weeklyReportsRoot });
  if (tradeId) {
    queryClient.invalidateQueries({ queryKey: queryKeys.trade(tradeId) });
  }
}

/** Invalidates capital summary and ledger transaction lists after capital mutations. */
export function invalidateCapitalQueries(queryClient: QueryClient): void {
  queryClient.invalidateQueries({ queryKey: queryKeys.capitalSummaryRoot });
  queryClient.invalidateQueries({ queryKey: queryKeys.capitalTransactionsRoot });
}
