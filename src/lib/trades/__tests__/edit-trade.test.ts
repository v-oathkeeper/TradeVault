import { describe, expect, it } from 'vitest';
import {
  buildTradeRiskUpdates,
  mapEditableTradeToFormData,
  shouldRecalculateTradePnl,
} from '../edit-trade';
import type { EditableTradeRecord } from '../edit-trade';

const trade: EditableTradeRecord = {
  id: 'trade-1',
  portfolio_owner_id: 'owner-1',
  broker_id: 'broker-1',
  trade_type: 'DELIVERY',
  direction: 'LONG',
  exchange: 'NSE',
  symbol: 'ABC',
  quantity: 12,
  entry_price: '125.50',
  exit_price: null,
  entry_at: '2026-11-28T10:00:00.000Z',
  exit_at: null,
  notes: 'Keep this note',
  initial_stop_loss: '118.25',
  planned_target: '140.00',
  strategy_name: 'Breakout',
};

describe('mapEditableTradeToFormData', () => {
  it('hydrates all persisted editable values, including initial stop-loss', () => {
    expect(mapEditableTradeToFormData(trade)).toEqual({
      id: 'trade-1',
      portfolioOwnerId: 'owner-1',
      brokerId: 'broker-1',
      tradeType: 'DELIVERY',
      direction: 'LONG',
      exchange: 'NSE',
      symbol: 'ABC',
      quantity: 12,
      entryPrice: 125.5,
      exitPrice: null,
      entryAt: '2026-11-28T10:00:00.000Z',
      exitAt: null,
      notes: 'Keep this note',
      initialStopLoss: 118.25,
      plannedTarget: 140,
      strategyName: 'Breakout',
    });
  });

  it('leaves a genuinely missing initial stop-loss unset instead of fabricating a value', () => {
    expect(mapEditableTradeToFormData({ ...trade, initial_stop_loss: null }).initialStopLoss)
      .toBeUndefined();
  });
});

describe('trade edit side effects', () => {
  it('does not reset the current trailing stop or rewrite unchanged risk inputs', () => {
    const updates = buildTradeRiskUpdates(
      { entry_price: '125.50', quantity: 12, initial_stop_loss: '118.25' },
      { entryPrice: 125.5, quantity: 12, initialStopLoss: 118.25 }
    );

    expect(updates).toEqual({});
    expect(updates).not.toHaveProperty('current_stop_loss');
  });

  it('recalculates initial risk only when a risk input changes and preserves the current trailing stop', () => {
    const updates = buildTradeRiskUpdates(
      { entry_price: 125.5, quantity: 12, initial_stop_loss: 118.25 },
      { entryPrice: 126, quantity: 12, initialStopLoss: 118.25 }
    );

    expect(updates).toMatchObject({
      initial_risk_per_share: 7.75,
      initial_risk_rupees: 93,
    });
    expect(updates).not.toHaveProperty('current_stop_loss');
  });

  it('does not recalculate closed-trade P&L when only notes or strategy fields change', () => {
    expect(shouldRecalculateTradePnl(
      {
        entry_price: '125.50',
        exit_price: '130.00',
        quantity: 12,
        broker_id: 'broker-1',
        exchange: 'NSE',
        trade_type: 'DELIVERY',
        direction: 'LONG',
      },
      { entryPrice: 125.5, exitPrice: 130, quantity: 12, brokerId: 'broker-1', exchange: 'NSE', tradeType: 'DELIVERY', direction: 'LONG' }
    )).toBe(false);
  });

  it('recalculates closed-trade P&L when a value that determines it changes', () => {
    expect(shouldRecalculateTradePnl(
      {
        entry_price: 125.5,
        exit_price: 130,
        quantity: 12,
        broker_id: 'broker-1',
        exchange: 'NSE',
        trade_type: 'DELIVERY',
        direction: 'LONG',
      },
      { entryPrice: 125.5, exitPrice: 130, quantity: 10 }
    )).toBe(true);
  });
});
