import React from 'react';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireHouseholdMember } from '@/lib/auth/server-auth';
import { TopBar } from '@/components/layout/TopBar';
import { TradeHistoryClient } from '@/components/trades/TradeHistoryClient';
import { loadHouseholdTradesWithPersons } from '@/lib/trades/load-household-trades';
import { measureAsync } from '@/lib/perf';

export const metadata = {
  title: 'Journal',
  description: 'Complete log of trading executions and broker fee breakdowns',
};

export default async function TradesPage() {
  const household = await requireHouseholdMember();
  const supabase = await createSupabaseServerClient();

  const { trades } = await measureAsync('TradesPage:parallelDataFetch', () =>
    loadHouseholdTradesWithPersons(supabase, household.householdId)
  );

  return (
    <div className="flex flex-col min-h-screen">
      <TopBar title="Journal" />
      <TradeHistoryClient initialTrades={trades} />
    </div>
  );
}
