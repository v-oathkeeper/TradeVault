import React from 'react';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getHouseholdAppContext } from '@/lib/auth/server-auth';
import { TopBar } from '@/components/layout/TopBar';
import { AnalyticsClient } from '@/components/analytics/AnalyticsClient';
import { mapDbTradeToDomain } from '@/lib/trades/normalize-trade';
import { measureAsync } from '@/lib/perf';

export const metadata = {
  title: 'Analytics & Reports',
  description: 'Trading performance, weekly reports, and tax exports',
};

export default async function AnalyticsPage() {
  const appContext = await getHouseholdAppContext();
  const supabase = await createSupabaseServerClient();

  const tradesData = await measureAsync('AnalyticsPage:fetchTrades', async () => {
    const { data, error } = await supabase
      .from('trades')
      .select(`
        id, household_id, portfolio_owner_id, broker_id, symbol, exchange,
        trade_type, direction, quantity, entry_price, exit_price, entry_at, exit_at,
        gross_pnl, total_charges, net_pnl, calculation_status, status,
        initial_stop_loss, current_stop_loss, initial_risk_rupees
      `)
      .eq('household_id', appContext.householdId)
      .order('entry_at', { ascending: false });

    if (error) {
      throw new Error(`Failed to load analytics trades: ${error.message}`);
    }
    return data ?? [];
  });

  const personMap = new Map(appContext.persons.map((p) => [p.id, p]));
  const trades = tradesData.map((t) => mapDbTradeToDomain(t, { personMap }));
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
