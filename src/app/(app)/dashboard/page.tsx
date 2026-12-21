import React from 'react';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireHouseholdMember } from '@/lib/auth/server-auth';
import { calculateCapitalSummary } from '@/lib/services/capital-service';
import { TopBar } from '@/components/layout/TopBar';
import { DashboardClient } from '@/components/dashboard/DashboardClient';
import { loadHouseholdTradesWithPersons } from '@/lib/trades/load-household-trades';
import { measureAsync } from '@/lib/perf';
import type { CapitalTransactionRow } from '@/types/database';

export const metadata = {
  title: 'Overview',
  description: 'Family trading journal overview and performance metrics',
};

export default async function DashboardPage() {
  const household = await requireHouseholdMember();
  const supabase = await createSupabaseServerClient();

  const [{ trades, persons }, txResult] = await measureAsync(
    'DashboardPage:parallelDataFetch',
    () =>
      Promise.all([
        loadHouseholdTradesWithPersons(supabase, household.householdId),
        supabase
          .from('capital_transactions')
          .select('*')
          .eq('household_id', household.householdId),
      ])
  );

  if (txResult.error) {
    throw new Error(`Failed to load dashboard capital ledger: ${txResult.error.message}`);
  }

  const txRows = (txResult.data as CapitalTransactionRow[] | null) ?? [];
  const closedTrades = trades
    .filter((t) => t.status === 'CLOSED')
    .map((t) => ({
      portfolio_owner_id: t.portfolioOwnerId,
      trade_type: t.tradeType,
      net_pnl: t.netPnl,
    }));

  const capitalSummary = calculateCapitalSummary(
    household.householdId,
    persons,
    closedTrades,
    txRows
  );

  return (
    <div className="flex flex-col min-h-screen">
      <TopBar title="Overview" />
      <DashboardClient
        initialTrades={trades}
        capitalSummary={capitalSummary}
        isAdmin={household.isAdmin}
      />
    </div>
  );
}
