import type { CreateTradeInput, UpdateTradeInput } from '@/lib/validation/schemas';

export type EditableTradeRecord = {
  id: string;
  portfolio_owner_id: string;
  broker_id: string;
  trade_type: CreateTradeInput['tradeType'];
  direction: CreateTradeInput['direction'];
  exchange: CreateTradeInput['exchange'];
  symbol: string;
  quantity: number;
  entry_price: number | string;
  exit_price: number | string | null;
  entry_at: string;
  exit_at: string | null;
  notes: string | null;
  initial_stop_loss: number | string | null;
  planned_target: number | string | null;
  strategy_name: string | null;
};

export type EditableTradeFormData = Partial<CreateTradeInput> & { id: string };

/** Maps persisted values into the edit form without dropping optional fields. */
export function mapEditableTradeToFormData(trade: EditableTradeRecord): EditableTradeFormData {
  return {
    id: trade.id,
    portfolioOwnerId: trade.portfolio_owner_id,
    brokerId: trade.broker_id,
    tradeType: trade.trade_type,
    direction: trade.direction,
    exchange: trade.exchange,
    symbol: trade.symbol,
    quantity: trade.quantity,
    entryPrice: Number(trade.entry_price),
    exitPrice: trade.exit_price == null ? null : Number(trade.exit_price),
    entryAt: trade.entry_at,
    exitAt: trade.exit_at,
    notes: trade.notes ?? '',
    initialStopLoss: trade.initial_stop_loss == null ? undefined : Number(trade.initial_stop_loss),
    plannedTarget: trade.planned_target == null ? null : Number(trade.planned_target),
    strategyName: trade.strategy_name,
  };
}

export interface ExistingTradeRiskFields {
  entry_price: number | string;
  quantity: number;
  initial_stop_loss: number | string | null;
}

/**
 * Updates the initial risk fields only when a risk input actually changed.
 * In particular, editing a trade never resets its independently trailed stop.
 */
export function buildTradeRiskUpdates(
  existing: ExistingTradeRiskFields,
  changes: Pick<UpdateTradeInput, 'entryPrice' | 'quantity' | 'initialStopLoss'>
): Record<string, number | null> {
  const oldEntry = Number(existing.entry_price);
  const oldStop = existing.initial_stop_loss == null ? null : Number(existing.initial_stop_loss);
  const nextEntry = changes.entryPrice ?? oldEntry;
  const nextStop = changes.initialStopLoss ?? oldStop;
  const nextQuantity = changes.quantity ?? existing.quantity;
  const stopChanged = changes.initialStopLoss !== undefined && changes.initialStopLoss !== oldStop;
  const entryChanged = changes.entryPrice !== undefined && changes.entryPrice !== oldEntry;
  const quantityChanged = changes.quantity !== undefined && changes.quantity !== existing.quantity;

  if (!stopChanged && !entryChanged && !quantityChanged) return {};

  const updates: Record<string, number | null> = {};
  if (stopChanged && changes.initialStopLoss !== undefined) {
    updates.initial_stop_loss = changes.initialStopLoss;
  }

  if (nextStop != null && nextEntry > 0) {
    const riskPerShare = Math.abs(nextEntry - nextStop);
    updates.initial_risk_per_share = riskPerShare;
    updates.initial_risk_rupees = riskPerShare * nextQuantity;
    updates.initial_risk_pct = (riskPerShare / nextEntry) * 100;
    updates.planned_rr = null;
    updates.r1_price = null;
    updates.r2_price = null;
    updates.r3_price = null;
  }

  return updates;
}

function sameOptionalNumber(next: number | null | undefined, current: number | string | null): boolean {
  if (next === undefined) return true;
  if (next === null || current === null) return next === null && current === null;
  return Number(next) === Number(current);
}

/** Avoid recalculating a closed trade's stored P&L when unrelated fields change. */
export function shouldRecalculateTradePnl(
  existing: {
    entry_price: number | string;
    exit_price: number | string | null;
    quantity: number;
    broker_id: string;
    exchange: string;
    trade_type: string;
    direction: string;
  },
  changes: Pick<
    UpdateTradeInput,
    'entryPrice' | 'exitPrice' | 'quantity' | 'brokerId' | 'exchange' | 'tradeType' | 'direction'
  >
): boolean {
  return (
    !sameOptionalNumber(changes.entryPrice, existing.entry_price) ||
    !sameOptionalNumber(changes.exitPrice, existing.exit_price) ||
    changes.quantity !== undefined && changes.quantity !== existing.quantity ||
    changes.brokerId !== undefined && changes.brokerId !== existing.broker_id ||
    changes.exchange !== undefined && changes.exchange !== existing.exchange ||
    changes.tradeType !== undefined && changes.tradeType !== existing.trade_type ||
    changes.direction !== undefined && changes.direction !== existing.direction
  );
}
