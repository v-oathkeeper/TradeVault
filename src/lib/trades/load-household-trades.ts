import type { SupabaseClient } from '@supabase/supabase-js';
import {
  extractMilestoneTriggerLimitsFromRawInput,
  isMissingMilestoneColumnError,
  type MilestoneTriggerLimitFields,
} from '@/lib/validation/gemini-schema';
import { mapDbTradeToDomain, type PersonLookup } from '@/lib/trades/normalize-trade';
import type { Database } from '@/types/database';
import type { Trade } from '@/types/app';

const BASE_TRADES_SELECT = `
  id, household_id, portfolio_owner_id, broker_id, symbol, exchange,
  trade_type, direction, quantity, entry_price, exit_price, entry_at, exit_at,
  gross_pnl, total_charges, net_pnl, calculation_status, status, notes,
  initial_stop_loss, current_stop_loss, initial_risk_rupees, initial_risk_per_share,
  planned_target, strategy_name, milestone1_target, milestone1_status, milestone1_trailing_sl,
  milestone2_target, milestone2_status, milestone2_trailing_sl,
  milestone3_target, milestone3_status, milestone3_trailing_sl,
  current_trailing_sl, last_reached_milestone, milestones_updated_at
`;

const EXTENDED_TRADES_SELECT = `
  ${BASE_TRADES_SELECT},
  milestone1_trailing_sl_trigger, milestone1_trailing_sl_limit,
  milestone2_trailing_sl_trigger, milestone2_trailing_sl_limit,
  milestone3_trailing_sl_trigger, milestone3_trailing_sl_limit
`;

type DbRow = Record<string, unknown>;

async function fetchHouseholdTradeRows(
  supabase: SupabaseClient<Database>,
  householdId: string
): Promise<{ rows: DbRow[]; fallbackMap: Map<string, MilestoneTriggerLimitFields> }> {
  const initialResult = await supabase
    .from('trades')
    .select(EXTENDED_TRADES_SELECT)
    .eq('household_id', householdId)
    .order('entry_at', { ascending: false });

  let rows = initialResult.data as DbRow[] | null;
  let error: unknown = initialResult.error;
  const fallbackMap = new Map<string, MilestoneTriggerLimitFields>();

  if (error && isMissingMilestoneColumnError(error)) {
    const fallbackResult = await supabase
      .from('trades')
      .select(BASE_TRADES_SELECT)
      .eq('household_id', householdId)
      .order('entry_at', { ascending: false });

    rows = fallbackResult.data as DbRow[] | null;
    error = fallbackResult.error;

    const tradeIds = (rows ?? [])
      .map((t) => t.id)
      .filter((id): id is string => typeof id === 'string' && id.length > 0);

    if (!error && tradeIds.length > 0) {
      const { data: historyRows } = await (supabase as unknown as {
        from: (table: string) => {
          select: (cols: string) => {
            in: (col: string, ids: string[]) => {
              order: (col: string, opts: { ascending: boolean }) => Promise<{
                data: { trade_id: string; raw_gemini_input: unknown }[] | null;
              }>;
            };
          };
        };
      })
        .from('trade_milestone_history')
        .select('trade_id, raw_gemini_input, created_at')
        .in('trade_id', tradeIds)
        .order('created_at', { ascending: false });

      for (const row of historyRows ?? []) {
        if (!fallbackMap.has(row.trade_id)) {
          fallbackMap.set(
            row.trade_id,
            extractMilestoneTriggerLimitsFromRawInput(row.raw_gemini_input)
          );
        }
      }
    }
  }

  if (error) {
    const errMsg =
      error instanceof Error
        ? error.message
        : (error as { message?: string })?.message ?? 'Unknown error';
    throw new Error(`Failed to load trades: ${errMsg}`);
  }

  return { rows: rows ?? [], fallbackMap };
}

/** Loads all normalized household trades using an existing person map. */
export async function loadHouseholdTrades(
  supabase: SupabaseClient<Database>,
  householdId: string,
  personMap?: Map<string, PersonLookup>
): Promise<Trade[]> {
  const { rows, fallbackMap } = await fetchHouseholdTradeRows(supabase, householdId);
  return rows.map((row) =>
    mapDbTradeToDomain(row, {
      personMap,
      fallbackTriggerLimits:
        typeof row.id === 'string' ? fallbackMap.get(row.id) : undefined,
    })
  );
}

/** Fetches household trades and active persons in parallel in one roundtrip. */
export async function loadHouseholdTradesWithPersons(
  supabase: SupabaseClient<Database>,
  householdId: string
): Promise<{ trades: Trade[]; persons: PersonLookup[] }> {
  const [tradePayload, personsResult] = await Promise.all([
    fetchHouseholdTradeRows(supabase, householdId),
    supabase
      .from('persons')
      .select('id, display_name, relationship_label')
      .eq('household_id', householdId)
      .eq('is_active', true),
  ]);

  if (personsResult.error) {
    throw new Error(`Failed to load household members: ${personsResult.error.message}`);
  }

  const persons: PersonLookup[] = (personsResult.data ?? []).map((p) => ({
    id: p.id,
    displayName: p.display_name,
    relationshipLabel: p.relationship_label,
  }));
  const personMap = new Map(persons.map((p) => [p.id, p]));

  const trades = tradePayload.rows.map((row) =>
    mapDbTradeToDomain(row, {
      personMap,
      fallbackTriggerLimits:
        typeof row.id === 'string' ? tradePayload.fallbackMap.get(row.id) : undefined,
    })
  );

  return { trades, persons };
}
