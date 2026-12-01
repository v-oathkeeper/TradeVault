/**
 * POST /api/capital/initial
 * Sets or updates the initial invested capital for an account owner (Husband or Wife).
 * ADMIN only.
 */

import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin, withAuthError } from '@/lib/auth/server-auth';
import { setInitialCapital } from '@/lib/services/capital-service';
import type { StrategyBucket } from '@/types/capital';

export const POST = withAuthError(async (req: NextRequest) => {
  const ctx = await requireAdmin();

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON' }, { status: 400 });
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'Request body must be an object' }, { status: 400 });
  }
  const allocations: unknown[] = Array.isArray(body.allocations) ? body.allocations : [body];
  const resolvedAllocations = allocations.map((item: any) => ({
    ...item,
    strategyBucket: item?.strategyBucket ?? 'INTRADAY',
  }));

  if (
    resolvedAllocations.length === 0 ||
    resolvedAllocations.length > 20 ||
    resolvedAllocations.some(
      (item: any) =>
        typeof item?.portfolioOwnerId !== 'string' ||
        !item.portfolioOwnerId ||
        !['INTRADAY', 'SWING'].includes(item.strategyBucket) ||
        typeof item.amount !== 'number' ||
        !Number.isFinite(item.amount) ||
        item.amount < 0 ||
        (item.notes != null && typeof item.notes !== 'string')
    )
  ) {
    return NextResponse.json(
      { error: 'Each allocation needs an owner and a finite non-negative amount' },
      { status: 400 }
    );
  }

  const allocationKeys = resolvedAllocations.map(
    (item: { portfolioOwnerId: string; strategyBucket: StrategyBucket }) =>
      `${item.portfolioOwnerId}:${item.strategyBucket}`
  );
  if (new Set(allocationKeys).size !== allocationKeys.length) {
    return NextResponse.json(
      { error: 'Each owner and strategy can only be included once' },
      { status: 400 }
    );
  }
  const ownerIds = [
    ...new Set(
      resolvedAllocations.map((item: { portfolioOwnerId: string }) => item.portfolioOwnerId)
    ),
  ];

  // Validate all owners in one query before writing any allocations.
  const { createSupabaseServerClient } = await import('@/lib/supabase/server');
  const supabase = await createSupabaseServerClient();
  const { data: people, error: peopleError } = await supabase
    .from('persons')
    .select('id')
    .eq('household_id', ctx.householdId)
    .eq('is_active', true)
    .in('id', ownerIds);

  if (peopleError) {
    return NextResponse.json({ error: 'Unable to verify portfolio owners' }, { status: 503 });
  }
  if ((people ?? []).length !== ownerIds.length) {
    return NextResponse.json(
      { error: 'One or more portfolio owners are invalid for this household' },
      { status: 403 }
    );
  }

  try {
    const transactions = await Promise.all(
      resolvedAllocations.map((item: { portfolioOwnerId: string; strategyBucket: StrategyBucket; amount: number; notes?: string }) =>
        setInitialCapital(
          ctx.householdId,
          ctx.user.id,
          item.portfolioOwnerId,
          item.strategyBucket,
          item.amount,
          item.notes
        )
      )
    );
    return NextResponse.json({ transactions }, { status: 200 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to set initial capital';
    return NextResponse.json({ error: message }, { status: 422 });
  }
});
