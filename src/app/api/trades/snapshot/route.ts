import { NextResponse } from 'next/server';
import { AuthError, requireHouseholdMember } from '@/lib/auth/server-auth';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { loadHouseholdTradesWithPersons } from '@/lib/trades/load-household-trades';

export const dynamic = 'force-dynamic';

/**
 * GET /api/trades/snapshot
 * Returns the complete normalized trade list for the authenticated household
 * to keep the shared React Query client cache in sync across all app tabs.
 */
export async function GET() {
  try {
    const ctx = await requireHouseholdMember();
    const supabase = await createSupabaseServerClient();
    const { trades } = await loadHouseholdTradesWithPersons(supabase, ctx.householdId);

    return NextResponse.json(
      { trades, updatedAt: new Date().toISOString() },
      {
        headers: {
          'Cache-Control': 'private, no-cache, no-store, must-revalidate',
        },
      }
    );
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    console.error('GET /api/trades/snapshot error:', error);
    return NextResponse.json({ error: 'Failed to load trades snapshot' }, { status: 500 });
  }
}
