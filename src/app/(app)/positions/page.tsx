import React from 'react';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireHouseholdMember } from '@/lib/auth/server-auth';
import { TopBar } from '@/components/layout/TopBar';
import { PositionsClient } from '@/components/positions/PositionsClient';
import { mapDbTradeToDomain } from '@/lib/trades/normalize-trade';
import { measureAsync } from '@/lib/perf';
import {
  extractMilestoneTriggerLimitsFromRawInput,
  isMissingMilestoneColumnError,
  type MilestoneTriggerLimitFields,
} from '@/lib/validation/gemini-schema';

export const metadata = {
  title: 'Open Positions',
  description: 'Manage active intraday and delivery positions',
};

const BASE_SELECT = `
  id, household_id, portfolio_owner_id, broker_id, symbol, exchange,
  trade_type, direction, quantity, entry_price, exit_price, entry_at, exit_at,
  gross_pnl, total_charges, net_pnl, calculation_status, status, notes,
  initial_stop_loss, current_stop_loss, initial_risk_rupees, initial_risk_per_share,
  planned_target, strategy_name, milestone1_target, milestone1_status, milestone1_trailing_sl,
  milestone2_target, milestone2_status, milestone2_trailing_sl,
  milestone3_target, milestone3_status, milestone3_trailing_sl,
  current_trailing_sl, last_reached_milestone, milestones_updated_at
`;
const EXTENDED_SELECT = `
  ${BASE_SELECT},
  milestone1_trailing_sl_trigger, milestone1_trailing_sl_limit,
  milestone2_trailing_sl_trigger, milestone2_trailing_sl_limit,
  milestone3_trailing_sl_trigger, milestone3_trailing_sl_limit
`;

export default async function PositionsPage() {
  const household = await requireHouseholdMember();
  const supabase = await createSupabaseServerClient();

  const [initialTradesResult, personsResult] = await measureAsync(
    'PositionsPage:parallelDataFetch',
    () =>
      Promise.all([
        supabase
          .from('trades')
          .select(EXTENDED_SELECT)
          .eq('household_id', household.householdId)
          .eq('status', 'OPEN')
          .order('entry_at', { ascending: false }),
        supabase
          .from('persons')
          .select('id, display_name, relationship_label')
          .eq('household_id', household.householdId)
          .eq('is_active', true),
      ])
  );

  let tradesResult: { data: Record<string, any>[] | null; error: unknown } = initialTradesResult;
  const fallbackMap = new Map<string, MilestoneTriggerLimitFields>();

  if (tradesResult.error && isMissingMilestoneColumnError(tradesResult.error)) {
    tradesResult = await supabase
      .from('trades')
      .select(BASE_SELECT)
      .eq('household_id', household.householdId)
      .eq('status', 'OPEN')
      .order('entry_at', { ascending: false });

    const tradeIds = (tradesResult.data ?? []).map((t) => t.id as string);
    if (!tradesResult.error && tradeIds.length > 0) {
      const { data: historyRows } = await (supabase as any)
        .from('trade_milestone_history')
        .select('trade_id, raw_gemini_input, created_at')
        .in('trade_id', tradeIds)
        .order('created_at', { ascending: false });

      for (const row of historyRows ?? []) {
        if (!fallbackMap.has(row.trade_id)) {
          fallbackMap.set(row.trade_id, extractMilestoneTriggerLimitsFromRawInput(row.raw_gemini_input));
        }
      }
    }
  }

  if (tradesResult.error) {
    const errMsg =
      tradesResult.error instanceof Error
        ? tradesResult.error.message
        : (tradesResult.error as { message?: string })?.message ?? 'Unknown error';
    throw new Error(`Failed to load open positions: ${errMsg}`);
  }
  if (personsResult.error) {
    throw new Error(`Failed to load household members: ${personsResult.error.message}`);
  }

  const personMap = new Map(
    (personsResult.data ?? []).map((p) => [
      p.id,
      { id: p.id, displayName: p.display_name, relationshipLabel: p.relationship_label },
    ])
  );

  const trades = (tradesResult.data ?? []).map((t) =>
    mapDbTradeToDomain(t, { personMap, fallbackTriggerLimits: fallbackMap.get(t.id) })
  );

  return (
    <div className="flex flex-col min-h-screen">
      <TopBar title="Open Positions" />
      <PositionsClient initialTrades={trades} />
    </div>
  );
}
