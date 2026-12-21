'use client';

import { useCallback, useMemo } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useUser } from '@/components/providers/UserContext';
import {
  buildScopeSearchParams,
  parseDateRangePreset,
  parseOwnerFilter,
  parseStrategyView,
  type DateRangePreset,
} from '@/lib/filters/trade-filters';
import type { CapitalStrategyView } from '@/types/capital';

export function useScopeFilters() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { persons } = useUser();

  const validOwnerIds = useMemo(() => persons.map((p) => p.id), [persons]);

  const ownerId = useMemo(
    () => parseOwnerFilter(searchParams.get('owner'), validOwnerIds),
    [searchParams, validOwnerIds]
  );

  const strategy = useMemo(
    () => parseStrategyView(searchParams.get('strategy')),
    [searchParams]
  );

  const range = useMemo(
    () => parseDateRangePreset(searchParams.get('range')),
    [searchParams]
  );

  const tab = searchParams.get('tab') ?? 'performance';

  const updateScope = useCallback(
    (updates: {
      owner?: string;
      strategy?: CapitalStrategyView;
      range?: DateRangePreset;
      tab?: string;
    }) => {
      const qs = buildScopeSearchParams(searchParams, updates);
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [pathname, router, searchParams]
  );

  return { ownerId, strategy, range, tab, updateScope };
}
