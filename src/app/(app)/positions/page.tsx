import React from 'react';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireHouseholdMember } from '@/lib/auth/server-auth';
import { TopBar } from '@/components/layout/TopBar';
import { PositionsClient } from '@/components/positions/PositionsClient';
import { getBrokerById } from '@/lib/brokers';
import { measureAsync } from '@/lib/perf';
import {
  extractMilestoneTriggerLimitsFromRawInput,
  isMissingMilestoneColumnError,
  type MilestoneTriggerLimitFields,
} from '@/lib/validation/gemini-schema';
import type { Trade } from '@/types/app';

export const metadata = {
  title: 'Open Positions',
  description: 'Manage active intraday and delivery positions',
};

export default async function PositionsPage() {
  const household = await requireHouseholdMember();

  const supabase = await createSupabaseServerClient();

  const BASE_SELECT = `
        id, household_id, portfolio_owner_id, broker_id, symbol, exchange,
        trade_type, direction, quantity, entry_price, exit_price, entry_at, exit_at,
        gross_pnl, total_charges, net_pnl, calculation_status, status, notes,
        initial_stop_loss, current_stop_loss, initial_risk_rupees, initial_risk_per_share,
        planned_target, milestone1_target, milestone1_status, milestone1_trailing_sl,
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

  // Load active positions and owner labels in parallel instead of serially.
  const [initialTradesResult, personsResult] = await measureAsync('PositionsPage:parallelDataFetch', () =>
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

  let tradesResult: { data: any[] | null; error: any } = initialTradesResult;
  const fallbackTriggerLimitsByTradeId = new Map<string, MilestoneTriggerLimitFields>();

  if (tradesResult.error && isMissingMilestoneColumnError(tradesResult.error)) {
    tradesResult = await supabase
      .from('trades')
      .select(BASE_SELECT)
      .eq('household_id', household.householdId)
      .eq('status', 'OPEN')
      .order('entry_at', { ascending: false });

    const tradeIds = (tradesResult.data ?? []).map((t) => t.id);
    if (!tradesResult.error && tradeIds.length > 0) {
      const { data: historyRows } = await (supabase as any)
        .from('trade_milestone_history')
        .select('trade_id, raw_gemini_input, created_at')
        .in('trade_id', tradeIds)
        .order('created_at', { ascending: false });

      for (const row of historyRows ?? []) {
        if (!fallbackTriggerLimitsByTradeId.has(row.trade_id)) {
          fallbackTriggerLimitsByTradeId.set(
            row.trade_id,
            extractMilestoneTriggerLimitsFromRawInput(row.raw_gemini_input)
          );
        }
      }
    }
  }

  if (tradesResult.error) {
    throw new Error(`Failed to load open positions: ${tradesResult.error.message}`);
  }
  if (personsResult.error) {
    throw new Error(`Failed to load household members: ${personsResult.error.message}`);
  }

  const personMap = new Map(
    (personsResult.data ?? []).map((person) => [person.id, {
      id: person.id,
      displayName: person.display_name,
      relationshipLabel: person.relationship_label,
    }])
  );

  const trades: Trade[] = (tradesResult.data ?? []).map((t) => {
    const person = personMap.get(t.portfolio_owner_id);
    const broker = getBrokerById(t.broker_id);
    const fallbackLimits = fallbackTriggerLimitsByTradeId.get(t.id);
    const m1Sl = t.milestone1_trailing_sl != null ? Number(t.milestone1_trailing_sl) : null;
    const m2Sl = t.milestone2_trailing_sl != null ? Number(t.milestone2_trailing_sl) : null;
    const m3Sl = t.milestone3_trailing_sl != null ? Number(t.milestone3_trailing_sl) : null;
    const m1Trigger =
      t.milestone1_trailing_sl_trigger != null
        ? Number(t.milestone1_trailing_sl_trigger)
        : fallbackLimits?.milestone1_trailing_sl_trigger ?? m1Sl;
    const m1Limit =
      t.milestone1_trailing_sl_limit != null
        ? Number(t.milestone1_trailing_sl_limit)
        : fallbackLimits?.milestone1_trailing_sl_limit ?? null;
    const m2Trigger =
      t.milestone2_trailing_sl_trigger != null
        ? Number(t.milestone2_trailing_sl_trigger)
        : fallbackLimits?.milestone2_trailing_sl_trigger ?? m2Sl;
    const m2Limit =
      t.milestone2_trailing_sl_limit != null
        ? Number(t.milestone2_trailing_sl_limit)
        : fallbackLimits?.milestone2_trailing_sl_limit ?? null;
    const m3Trigger =
      t.milestone3_trailing_sl_trigger != null
        ? Number(t.milestone3_trailing_sl_trigger)
        : fallbackLimits?.milestone3_trailing_sl_trigger ?? m3Sl;
    const m3Limit =
      t.milestone3_trailing_sl_limit != null
        ? Number(t.milestone3_trailing_sl_limit)
        : fallbackLimits?.milestone3_trailing_sl_limit ?? null;

    return {
      id: t.id,
      householdId: t.household_id,
      portfolioOwnerId: t.portfolio_owner_id,
      brokerId: t.broker_id,
      symbol: t.symbol,
      exchange: t.exchange,
      tradeType: t.trade_type,
      direction: t.direction,
      quantity: t.quantity,
      entryPrice: Number(t.entry_price),
      exitPrice: t.exit_price != null ? Number(t.exit_price) : null,
      entryAt: t.entry_at,
      exitAt: t.exit_at,
      grossPnl: t.gross_pnl != null ? Number(t.gross_pnl) : null,
      totalCharges: Number(t.total_charges ?? 0),
      netPnl: t.net_pnl != null ? Number(t.net_pnl) : null,
      chargesBreakdown: null,
      calculationStatus: t.calculation_status,
      status: t.status,
      notes: t.notes,
      createdBy: '',
      updatedBy: null,
      createdAt: t.entry_at,
      updatedAt: t.entry_at,
      initialStopLoss: t.initial_stop_loss != null ? Number(t.initial_stop_loss) : null,
      currentStopLoss: t.current_stop_loss != null ? Number(t.current_stop_loss) : null,
      initialRiskRupees: t.initial_risk_rupees != null ? Number(t.initial_risk_rupees) : null,
      initialRiskPerShare: t.initial_risk_per_share != null ? Number(t.initial_risk_per_share) : null,
      plannedTarget: t.planned_target != null ? Number(t.planned_target) : null,
      milestone1_target: t.milestone1_target != null ? Number(t.milestone1_target) : null,
      milestone1_status: t.milestone1_status ?? null,
      milestone1_trailing_sl: m1Sl,
      milestone1_trailing_sl_trigger: m1Trigger,
      milestone1_trailing_sl_limit: m1Limit,
      milestone2_target: t.milestone2_target != null ? Number(t.milestone2_target) : null,
      milestone2_status: t.milestone2_status ?? null,
      milestone2_trailing_sl: m2Sl,
      milestone2_trailing_sl_trigger: m2Trigger,
      milestone2_trailing_sl_limit: m2Limit,
      milestone3_target: t.milestone3_target != null ? Number(t.milestone3_target) : null,
      milestone3_status: t.milestone3_status ?? null,
      milestone3_trailing_sl: m3Sl,
      milestone3_trailing_sl_trigger: m3Trigger,
      milestone3_trailing_sl_limit: m3Limit,
      current_trailing_sl: t.current_trailing_sl != null ? Number(t.current_trailing_sl) : null,
      last_reached_milestone: t.last_reached_milestone ?? null,
      milestones_updated_at: t.milestones_updated_at ?? null,
      portfolioOwner: person
        ? {
            id: person.id,
            displayName: person.displayName,
            display_name: person.displayName,
            relationshipLabel: person.relationshipLabel,
            relationship_label: person.relationshipLabel,
          }
        : undefined,
      broker: broker
        ? {
            id: broker.id,
            code: broker.code,
            name: broker.name,
          }
        : undefined,
    };
  });

  return (
    <div className="flex flex-col min-h-screen">
      <TopBar title="Open Positions" />
      <PositionsClient initialTrades={trades} />
    </div>
  );
}
