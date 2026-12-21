import React from 'react';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getHouseholdAppContext } from '@/lib/auth/server-auth';
import { TopBar } from '@/components/layout/TopBar';
import { AnalyticsClient } from '@/components/analytics/AnalyticsClient';
import { loadHouseholdTrades } from '@/lib/trades/load-household-trades';
import { measureAsync } from '@/lib/perf';

export const metadata = {
  title: 'Analytics & Reports',
  description: 'Trading performance, weekly reports, and tax exports',
};

export default async function AnalyticsPage() {
  const appContext = await getHouseholdAppContext();
  const supabase = await createSupabaseServerClient();

  const personMap = new Map(appContext.persons.map((p) => [p.id, p]));
  const trades = await measureAsync('AnalyticsPage:fetchTrades', () =>
    loadHouseholdTrades(supabase, appContext.householdId, personMap)
  );

  const reportPersons = appContext.persons.map((p) => ({
    id: p.id,
    label: `${p.displayName} (${p.relationshipLabel || 'Member'})`,
  }));

  return (
    <div className="flex flex-col w-full min-w-0 min-h-screen overflow-x-clip">
      <TopBar title="Analytics" />
      <AnalyticsClient
        initialTrades={trades}
        reportPersons={reportPersons}
        isAdmin={appContext.isAdmin}
        userRole={appContext.role}
      />
    </div>
  );
}
