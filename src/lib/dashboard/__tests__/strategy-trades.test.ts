import { describe, expect, it } from 'vitest';
import { filterTradesForStrategy } from '../strategy-trades';

const trades = [
  { id: 'intraday-1', tradeType: 'INTRADAY' as const },
  { id: 'swing-1', tradeType: 'DELIVERY' as const },
  { id: 'intraday-2', tradeType: 'INTRADAY' as const },
];

describe('filterTradesForStrategy', () => {
  it('keeps only Intraday trades for Intraday charts', () => {
    expect(filterTradesForStrategy(trades, 'INTRADAY').map((trade) => trade.id)).toEqual([
      'intraday-1',
      'intraday-2',
    ]);
  });

  it('maps Delivery trades to Swing for Swing charts', () => {
    expect(filterTradesForStrategy(trades, 'SWING').map((trade) => trade.id)).toEqual(['swing-1']);
  });

  it('keeps both strategies in Combined charts', () => {
    expect(filterTradesForStrategy(trades, 'COMBINED')).toEqual(trades);
  });
});
