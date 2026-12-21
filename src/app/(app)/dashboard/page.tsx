import React from 'react';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireHouseholdMember } from '@/lib/auth/server-auth';
import { calculateCapitalSummary } from '@/lib/services/capital-service';
import { TopBar } from '@/components/layout/TopBar';
import { DashboardClient } from '@/components/dashboard/DashboardClient';
import { mapDbTradeToDomain } from '@/lib/trades/normalize-trade';
import { measureAsync } from '@/lib/perf';
import type { CapitalTransactionRow } from '@/types/database';

export const metadata = {
  title: 'Overview',
  description: 'Family trading journal overview and performance metrics',
};

export default async function DashboardPage() {
  const household = await requireHouseholdMember();
  const supabase = await createSupabaseServerClient();

  const [tradesResult, txResult, personsResult] = await measureAsync(
    'DashboardPage:parallelDataFetch',
    () =>
      Promise.all([
        supabase
          .from('trades')
          .select(`
            id, household_id, portfolio_owner_id, broker_id, symbol, exchange,
            trade_type, direction, quantity, entry_price, exit_price, entry_at, exit_at,
            gross_pnl, total_charges, net_pnl, calculation_status, status, strategy_name,
            initial_stop_loss, current_stop_loss, initial_risk_rupees
          `)
          .eq('household_id', household.householdId)
          .order('entry_at', { ascending: false }),
        supabase
          .from('capital_transactions')
          .select('*')
          .eq('household_id', household.householdId),
        supabase
          .from('persons')
          .select('id, display_name, relationship_label')
          .eq('household_id', household.householdId)
          .eq('is_active', true),
      ])
  );

  if (tradesResult.error) {
    throw new Error(`Failed to load dashboard trades: ${tradesResult.error.message}`);
  }
  if (txResult.error) {
    throw new Error(`Failed to load dashboard capital ledger: ${txResult.error.message}`);
  }
  if (personsResult.error) {
    throw new Error(`Failed to load household members: ${personsResult.error.message}`);
  }

  const tradesData = tradesResult.data ?? [];
  const txRows = (txResult.data as CapitalTransactionRow[] | null) ?? [];
  const persons = (personsResult.data ?? []).map((p) => ({
    id: p.id,
    displayName: p.display_name,
    relationshipLabel: p.relationship_label,
  }));

  const closedTrades = tradesData
    .filter((t) => t.status === 'CLOSED')
    .map((t) => ({
      portfolio_owner_id: t.portfolio_owner_id,
      trade_type: t.trade_type,
      net_pnl: t.net_pnl,
    }));

  const capitalSummary = calculateCapitalSummary(
    household.householdId,
    persons,
    closedTrades,
    txRows
  );

  const personMap = new Map(persons.map((p) => [p.id, p]));
  const trades = tradesData.map((t) => mapDbTradeToDomain(t, { personMap }));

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
