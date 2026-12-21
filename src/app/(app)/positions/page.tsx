import React from 'react';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireHouseholdMember } from '@/lib/auth/server-auth';
import { TopBar } from '@/components/layout/TopBar';
import { PositionsClient } from '@/components/positions/PositionsClient';
import { loadHouseholdTradesWithPersons } from '@/lib/trades/load-household-trades';
import { measureAsync } from '@/lib/perf';

export const metadata = {
  title: 'Open Positions',
  description: 'Manage active intraday and delivery positions',
};

export default async function PositionsPage() {
  const household = await requireHouseholdMember();
  const supabase = await createSupabaseServerClient();

  const { trades } = await measureAsync('PositionsPage:parallelDataFetch', () =>
    loadHouseholdTradesWithPersons(supabase, household.householdId)
  );

  return (
    <div className="flex flex-col min-h-screen">
      <TopBar title="Open Positions" />
      <PositionsClient initialTrades={trades} />
    </div>
  );
}
