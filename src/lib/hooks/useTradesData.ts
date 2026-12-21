'use client';

import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useUser } from '@/components/providers/UserContext';
import { invalidateTradeQueries, queryKeys } from '@/lib/query/keys';
import type { Trade } from '@/types/app';

interface TradesSnapshotResponse {
  trades: Trade[];
  updatedAt: string;
}

export const TRADES_STALE_TIME_MS = 60 * 1000;
export const TRADES_GC_TIME_MS = 10 * 60 * 1000;

/**
 * Shared React Query cache for all household trades.
 * Hydrates from SSR `initialTrades` on first mount, then serves instant tab switches
 * across Overview, Positions, Journal, and Analytics while staying fresh after mutations.
 */
export function useTradesData(initialTrades?: Trade[]) {
  const queryClient = useQueryClient();
  const { householdId } = useUser();

  const queryKey = useMemo(() => queryKeys.trades(householdId), [householdId]);

  const query = useQuery<Trade[]>({
    queryKey,
    queryFn: async () => {
      const res = await fetch('/api/trades/snapshot', { cache: 'no-store' });
      if (!res.ok) {
        throw new Error('Failed to refresh trades');
      }
      const data = (await res.json()) as TradesSnapshotResponse;
      return data.trades;
    },
    initialData: initialTrades,
    staleTime: TRADES_STALE_TIME_MS,
    gcTime: TRADES_GC_TIME_MS,
  });

  return {
    trades: query.data ?? initialTrades ?? [],
    isFetching: query.isFetching,
    isLoading: query.isLoading,
    refetch: query.refetch,
    invalidateTrades: (tradeId?: string) => invalidateTradeQueries(queryClient, tradeId),
  };
}
