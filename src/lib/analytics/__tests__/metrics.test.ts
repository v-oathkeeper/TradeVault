import { describe, it, expect } from 'vitest';
import {
  buildBrokerComparison,
  buildEquityCurve,
  buildMonthlyPnl,
  buildStrategyComparison,
  computeCoreTradeStats,
  formatHoldingDuration,
} from '../metrics';

describe('analytics metrics', () => {
  const sampleTrades = [
    {
      status: 'CLOSED' as const,
      tradeType: 'INTRADAY' as const,
      broker: { id: 'b1', code: 'SHOONYA' as const, name: 'Shoonya' },
      grossPnl: 200,
      totalCharges: 20,
      netPnl: 180,
      entryAt: '2026-11-01T09:30:00+05:30',
      exitAt: '2026-11-01T11:30:00+05:30', // 120m
    },
    {
      status: 'CLOSED' as const,
      tradeType: 'DELIVERY' as const,
      broker: { id: 'b2', code: 'KITE' as const, name: 'Zerodha Kite' },
      grossPnl: -80,
      totalCharges: 40,
      netPnl: -120,
      entryAt: '2026-11-02T10:00:00+05:30',
      exitAt: '2026-11-02T14:00:00+05:30', // 240m
    },
    {
      status: 'CLOSED' as const,
      tradeType: 'INTRADAY' as const,
      broker: { id: 'b1', code: 'SHOONYA' as const, name: 'Shoonya' },
      grossPnl: 100,
      totalCharges: 10,
      netPnl: 90,
      entryAt: '2026-12-05T09:45:00+05:30',
      exitAt: '2026-12-05T10:45:00+05:30', // 60m
    },
    {
      status: 'OPEN' as const,
      tradeType: 'DELIVERY' as const,
      broker: { id: 'b2', code: 'KITE' as const, name: 'Zerodha Kite' },
      grossPnl: null,
      totalCharges: 0,
      netPnl: null,
      entryAt: '2026-12-10T10:00:00+05:30',
      exitAt: null,
    },
  ];

  it('computes profit factor, expectancy, charge drag %, max drawdown, and holding time', () => {
    const stats = computeCoreTradeStats(sampleTrades);
    expect(stats).toEqual({
      grossPnl: 220,
      totalCharges: 70,
      netPnl: 150,
      totalClosed: 3,
      totalOpen: 1,
      winCount: 2,
      lossCount: 1,
      breakevenCount: 0,
      winRate: 66.67,
      avgWin: 135,
      avgLoss: 120,
      profitFactor: 2.25,
      expectancy: 50,
      chargeDragPct: 23.33, // 70 / (200 + 100) * 100
      maxDrawdown: 120, // Peak 180 -> trough 60
      avgHoldingMinutes: 140, // (120 + 240 + 60) / 3
    });
  });

  it('builds broker and strategy comparisons with charge drag', () => {
    const closed = sampleTrades.filter((t) => t.status === 'CLOSED');
    const brokers = buildBrokerComparison(closed);
    expect(brokers.find((b) => b.code === 'SHOONYA')).toMatchObject({
      trades: 2,
      net: 270,
      charges: 30,
      winRate: 100,
      chargeDragPct: 10,
    });
    expect(brokers.find((b) => b.code === 'KITE')).toMatchObject({
      trades: 1,
      net: -120,
      charges: 40,
      chargeDragPct: null,
    });

    const strategies = buildStrategyComparison(closed);
    expect(strategies.find((s) => s.id === 'INTRADAY')).toMatchObject({
      trades: 2,
      net: 270,
      winRate: 100,
    });
    expect(strategies.find((s) => s.id === 'SWING')).toMatchObject({
      trades: 1,
      net: -120,
      winRate: 0,
    });
  });

  it('builds cumulative equity curve (including cumulative charges) and monthly bars', () => {
    const curve = buildEquityCurve(sampleTrades);
    expect(curve).toHaveLength(3);
    expect(curve[2]).toMatchObject({
      cumulativeNetPnl: 150,
      cumulativeGrossPnl: 220,
      charges: 70,
    });

    const monthly = buildMonthlyPnl(sampleTrades);
    expect(monthly).toHaveLength(2);
    expect(monthly[0]).toMatchObject({ year: 2026, month: 10, netPnl: 60, totalCharges: 60, tradeCount: 2 });
    expect(monthly[1]).toMatchObject({ year: 2026, month: 11, netPnl: 90, totalCharges: 10, tradeCount: 1 });
  });

  it('formats holding duration cleanly', () => {
    expect(formatHoldingDuration(null)).toBe('—');
    expect(formatHoldingDuration(45)).toBe('45m');
    expect(formatHoldingDuration(120)).toBe('2h');
    expect(formatHoldingDuration(150)).toBe('2h 30m');
    expect(formatHoldingDuration(2880)).toBe('2.0d');
  });
});
