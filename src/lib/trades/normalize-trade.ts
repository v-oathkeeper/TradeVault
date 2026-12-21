/**
 * Shared server-boundary trade normalization & execution UX helpers.
 * Eliminates duplicated DB-to-domain mapping across server pages and provides
 * pure helpers for SL-L copy formatting, milestone R-ratios, and Gemini update diffs.
 */

import { getBrokerById } from '@/lib/brokers';
import type { MilestoneTriggerLimitFields } from '@/lib/validation/gemini-schema';
import type { NormalizedGeminiMilestones } from '@/lib/validation/gemini-schema';
import type { Trade } from '@/types/app';

export interface PersonLookup {
  id: string;
  displayName: string;
  relationshipLabel: string;
}

export function mapDbTradeToDomain(
  row: Record<string, any>,
  options?: {
    personMap?: Map<string, PersonLookup>;
    fallbackTriggerLimits?: MilestoneTriggerLimitFields;
  }
): Trade {
  const person = options?.personMap?.get(row.portfolio_owner_id);
  const broker = row.broker
    ? {
        id: row.broker.id,
        code: row.broker.code,
        name: row.broker.name,
      }
    : getBrokerById(row.broker_id);
  const fb = options?.fallbackTriggerLimits;

  const numOrNull = (val: unknown): number | null =>
    val != null && val !== '' && Number.isFinite(Number(val)) ? Number(val) : null;

  const m1Sl = numOrNull(row.milestone1_trailing_sl);
  const m2Sl = numOrNull(row.milestone2_trailing_sl);
  const m3Sl = numOrNull(row.milestone3_trailing_sl);

  const m1Trigger =
    numOrNull(row.milestone1_trailing_sl_trigger) ?? fb?.milestone1_trailing_sl_trigger ?? m1Sl;
  const m1Limit =
    numOrNull(row.milestone1_trailing_sl_limit) ?? fb?.milestone1_trailing_sl_limit ?? null;
  const m2Trigger =
    numOrNull(row.milestone2_trailing_sl_trigger) ?? fb?.milestone2_trailing_sl_trigger ?? m2Sl;
  const m2Limit =
    numOrNull(row.milestone2_trailing_sl_limit) ?? fb?.milestone2_trailing_sl_limit ?? null;
  const m3Trigger =
    numOrNull(row.milestone3_trailing_sl_trigger) ?? fb?.milestone3_trailing_sl_trigger ?? m3Sl;
  const m3Limit =
    numOrNull(row.milestone3_trailing_sl_limit) ?? fb?.milestone3_trailing_sl_limit ?? null;

  const m1Target = numOrNull(row.milestone1_target);
  const m2Target = numOrNull(row.milestone2_target);
  const m3Target = numOrNull(row.milestone3_target);
  const currentTrailingSl = numOrNull(row.current_trailing_sl);

  const resolvedOwner = row.portfolio_owner
    ? {
        id: row.portfolio_owner.id,
        displayName: row.portfolio_owner.display_name,
        display_name: row.portfolio_owner.display_name,
        relationshipLabel: row.portfolio_owner.relationship_label,
        relationship_label: row.portfolio_owner.relationship_label,
      }
    : person
    ? {
        id: person.id,
        displayName: person.displayName,
        display_name: person.displayName,
        relationshipLabel: person.relationshipLabel,
        relationship_label: person.relationshipLabel,
      }
    : undefined;

  return {
    id: row.id,
    householdId: row.household_id,
    portfolioOwnerId: row.portfolio_owner_id,
    brokerId: row.broker_id,
    symbol: row.symbol,
    exchange: row.exchange,
    tradeType: row.trade_type,
    direction: row.direction,
    quantity: row.quantity,
    entryPrice: Number(row.entry_price),
    exitPrice: numOrNull(row.exit_price),
    entryAt: row.entry_at,
    exitAt: row.exit_at ?? null,
    grossPnl: numOrNull(row.gross_pnl),
    totalCharges: Number(row.total_charges ?? 0),
    netPnl: numOrNull(row.net_pnl),
    chargesBreakdown: row.charges_breakdown ?? null,
    calculationStatus: row.calculation_status,
    status: row.status,
    notes: row.notes ?? null,
    createdBy: row.created_by ?? '',
    updatedBy: row.updated_by ?? null,
    createdAt: row.created_at ?? row.entry_at,
    updatedAt: row.updated_at ?? row.entry_at,
    initialStopLoss: numOrNull(row.initial_stop_loss),
    currentStopLoss: numOrNull(row.current_stop_loss),
    initialRiskRupees: numOrNull(row.initial_risk_rupees),
    initialRiskPerShare: numOrNull(row.initial_risk_per_share),
    plannedTarget: numOrNull(row.planned_target),
    strategyName: row.strategy_name ?? null,
    realizedRMultiple: null,
    // Canonical camelCase milestone fields
    milestone1Target: m1Target,
    milestone1Status: row.milestone1_status ?? null,
    milestone1TrailingSl: m1Sl,
    milestone1TrailingSlTrigger: m1Trigger,
    milestone1TrailingSlLimit: m1Limit,
    milestone2Target: m2Target,
    milestone2Status: row.milestone2_status ?? null,
    milestone2TrailingSl: m2Sl,
    milestone2TrailingSlTrigger: m2Trigger,
    milestone2TrailingSlLimit: m2Limit,
    milestone3Target: m3Target,
    milestone3Status: row.milestone3_status ?? null,
    milestone3TrailingSl: m3Sl,
    milestone3TrailingSlTrigger: m3Trigger,
    milestone3TrailingSlLimit: m3Limit,
    currentTrailingSl,
    lastReachedMilestone: row.last_reached_milestone ?? null,
    milestonesUpdatedAt: row.milestones_updated_at ?? null,
    portfolioOwner: resolvedOwner,
    broker: broker
      ? {
          id: broker.id,
          code: broker.code,
          name: broker.name,
        }
      : undefined,
  };
}

/** Formats a clean broker-ready SL-L clipboard string for quick order entry. */
export function formatMilestoneSllCopyText(params: {
  symbol: string;
  direction: 'LONG' | 'SHORT';
  slLabel: string;
  trigger: number | null;
  limit: number | null;
}): string {
  const orderSide = params.direction === 'LONG' ? 'SELL' : 'BUY';
  const parts = [`${params.symbol} ${orderSide} SL-L (${params.slLabel})`];
  if (params.trigger != null) parts.push(`Trigger: ${params.trigger.toFixed(2)}`);
  if (params.limit != null) parts.push(`Limit: ${params.limit.toFixed(2)}`);
  return parts.join(' | ');
}

/** Computes derived R-ratio for a milestone target relative to entry & initial SL. */
export function computeTargetRMultiple(params: {
  direction: 'LONG' | 'SHORT';
  entryPrice: number;
  initialStopLoss: number | null | undefined;
  targetPrice: number | null | undefined;
}): number | null {
  if (params.initialStopLoss == null || params.targetPrice == null) return null;
  const risk = Math.abs(params.entryPrice - params.initialStopLoss);
  if (!Number.isFinite(risk) || risk <= 0) return null;
  const reward =
    params.direction === 'LONG'
      ? params.targetPrice - params.entryPrice
      : params.entryPrice - params.targetPrice;
  if (!Number.isFinite(reward)) return null;
  return Math.round((reward / risk) * 10) / 10;
}

export interface MilestoneDiffRow {
  field: string;
  before: number | string | null;
  after: number | string | null;
  changed: boolean;
}

/** Computes old-vs-new diff rows when updating an existing trade from Gemini JSON. */
export function buildGeminiMilestoneDiff(
  existing: Pick<
    Trade,
    | 'milestone1Target'
    | 'milestone1Status'
    | 'milestone1TrailingSlTrigger'
    | 'milestone1TrailingSl'
    | 'milestone1TrailingSlLimit'
    | 'milestone2Target'
    | 'milestone2Status'
    | 'milestone2TrailingSlTrigger'
    | 'milestone2TrailingSl'
    | 'milestone2TrailingSlLimit'
    | 'milestone3Target'
    | 'milestone3Status'
    | 'milestone3TrailingSlTrigger'
    | 'milestone3TrailingSl'
    | 'milestone3TrailingSlLimit'
    | 'currentTrailingSl'
    | 'currentStopLoss'
  >,
  incoming: NormalizedGeminiMilestones
): MilestoneDiffRow[] {
  const rows: MilestoneDiffRow[] = [
    {
      field: 'M1 Target',
      before: existing.milestone1Target ?? null,
      after: incoming.milestone1.targetPrice,
      changed: (existing.milestone1Target ?? null) !== incoming.milestone1.targetPrice,
    },
    {
      field: 'SL1 Trigger',
      before: existing.milestone1TrailingSlTrigger ?? existing.milestone1TrailingSl ?? null,
      after: incoming.milestone1.trailingStopLossTrigger ?? incoming.milestone1.trailingStopLoss,
      changed:
        (existing.milestone1TrailingSlTrigger ?? existing.milestone1TrailingSl ?? null) !==
        (incoming.milestone1.trailingStopLossTrigger ?? incoming.milestone1.trailingStopLoss),
    },
    {
      field: 'SL1 Limit',
      before: existing.milestone1TrailingSlLimit ?? null,
      after: incoming.milestone1.trailingStopLossLimit ?? null,
      changed:
        (existing.milestone1TrailingSlLimit ?? null) !==
        (incoming.milestone1.trailingStopLossLimit ?? null),
    },
    {
      field: 'M2 Target',
      before: existing.milestone2Target ?? null,
      after: incoming.milestone2.targetPrice,
      changed: (existing.milestone2Target ?? null) !== incoming.milestone2.targetPrice,
    },
    {
      field: 'SL2 Trigger',
      before: existing.milestone2TrailingSlTrigger ?? existing.milestone2TrailingSl ?? null,
      after: incoming.milestone2.trailingStopLossTrigger ?? incoming.milestone2.trailingStopLoss,
      changed:
        (existing.milestone2TrailingSlTrigger ?? existing.milestone2TrailingSl ?? null) !==
        (incoming.milestone2.trailingStopLossTrigger ?? incoming.milestone2.trailingStopLoss),
    },
    {
      field: 'SL2 Limit',
      before: existing.milestone2TrailingSlLimit ?? null,
      after: incoming.milestone2.trailingStopLossLimit ?? null,
      changed:
        (existing.milestone2TrailingSlLimit ?? null) !==
        (incoming.milestone2.trailingStopLossLimit ?? null),
    },
    {
      field: 'M3 Target',
      before: existing.milestone3Target ?? null,
      after: incoming.milestone3.targetPrice,
      changed: (existing.milestone3Target ?? null) !== incoming.milestone3.targetPrice,
    },
    {
      field: 'SL3 Trigger',
      before: existing.milestone3TrailingSlTrigger ?? existing.milestone3TrailingSl ?? null,
      after: incoming.milestone3.trailingStopLossTrigger ?? incoming.milestone3.trailingStopLoss,
      changed:
        (existing.milestone3TrailingSlTrigger ?? existing.milestone3TrailingSl ?? null) !==
        (incoming.milestone3.trailingStopLossTrigger ?? incoming.milestone3.trailingStopLoss),
    },
    {
      field: 'SL3 Limit',
      before: existing.milestone3TrailingSlLimit ?? null,
      after: incoming.milestone3.trailingStopLossLimit ?? null,
      changed:
        (existing.milestone3TrailingSlLimit ?? null) !==
        (incoming.milestone3.trailingStopLossLimit ?? null),
    },
    {
      field: 'Active Trailing SL',
      before: existing.currentTrailingSl ?? existing.currentStopLoss ?? null,
      after: incoming.currentTrailingStopLoss,
      changed:
        (existing.currentTrailingSl ?? existing.currentStopLoss ?? null) !==
        incoming.currentTrailingStopLoss,
    },
  ];

  return rows;
}
