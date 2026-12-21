/**
 * Pure portfolio analytics, equity curve, and monthly breakdown helpers.
 * Reused across Dashboard and Analytics so metrics stay consistent and fast.
 */

import type { MonthlyPnl, Trade } from '@/types/app';
import { formatDate } from '@/lib/utils';

const monthKeyFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
});

const monthLabelFormatter = new Intl.DateTimeFormat('en-IN', {
  month: 'short',
  year: '2-digit',
  timeZone: 'Asia/Kolkata',
});

export interface EquityChartPoint {
  date: string;
  netPnl: number;
  grossPnl: number;
  charges: number;
  cumulativeNetPnl: number;
  cumulativeGrossPnl: number;
}

export interface CoreTradeStats {
  grossPnl: number;
  totalCharges: number;
  netPnl: number;
  totalClosed: number;
  totalOpen: number;
  winCount: number;
  lossCount: number;
  breakevenCount: number;
  winRate: number;
  avgWin: number;
  avgLoss: number;
  profitFactor: number | null;
  expectancy: number;
  /** Charges as % of total positive gross profits (null when no gross wins). */
  chargeDragPct: number | null;
  /** Maximum peak-to-trough realized net equity drawdown in rupees (>= 0). */
  maxDrawdown: number;
  /** Average holding duration across closed trades in minutes (null if unavailable). */
  avgHoldingMinutes: number | null;
}

export interface BrokerComparisonItem {
  code: 'KITE' | 'SHOONYA';
  name: string;
  trades: number;
  net: number;
  charges: number;
  winRate: number;
  chargeDragPct: number | null;
}

export interface StrategyComparisonItem {
  id: 'INTRADAY' | 'SWING';
  label: string;
  trades: number;
  net: number;
  charges: number;
  winRate: number;
}

export function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

export function computeCoreTradeStats(
  trades: readonly Pick<
    Trade,
    'status' | 'grossPnl' | 'totalCharges' | 'netPnl' | 'entryAt' | 'exitAt'
  >[]
): CoreTradeStats {
  const closed = trades
    .filter((t) => t.status === 'CLOSED')
    .sort((a, b) => {
      const aMs = new Date(a.exitAt ?? a.entryAt).getTime();
      const bMs = new Date(b.exitAt ?? b.entryAt).getTime();
      return aMs - bMs;
    });
  const totalOpen = trades.length - closed.length;

  let grossPnl = 0;
  let totalCharges = 0;
  let netPnl = 0;
  let winSum = 0;
  let lossSum = 0;
  let grossWinSum = 0;
  let winCount = 0;
  let lossCount = 0;
  let breakevenCount = 0;

  let cumNet = 0;
  let peakNet = 0;
  let maxDrawdown = 0;

  let totalHoldMin = 0;
  let holdCount = 0;

  for (const t of closed) {
    const gross = t.grossPnl ?? 0;
    const charges = t.totalCharges ?? 0;
    const net = t.netPnl ?? 0;

    grossPnl += gross;
    totalCharges += charges;
    netPnl += net;

    if (gross > 0) grossWinSum += gross;

    if (net > 0) {
      winSum += net;
      winCount += 1;
    } else if (net < 0) {
      lossSum += Math.abs(net);
      lossCount += 1;
    } else {
      breakevenCount += 1;
    }

    cumNet += net;
    if (cumNet > peakNet) peakNet = cumNet;
    const dd = peakNet - cumNet;
    if (dd > maxDrawdown) maxDrawdown = dd;

    if (t.exitAt && t.entryAt) {
      const durMs = new Date(t.exitAt).getTime() - new Date(t.entryAt).getTime();
      if (Number.isFinite(durMs) && durMs >= 0) {
        totalHoldMin += durMs / 60_000;
        holdCount += 1;
      }
    }
  }

  const totalResolved = winCount + lossCount;
  const winRate = totalResolved > 0 ? (winCount / totalResolved) * 100 : 0;
  const avgWin = winCount > 0 ? winSum / winCount : 0;
  const avgLoss = lossCount > 0 ? lossSum / lossCount : 0;
  const profitFactor = lossSum > 0 ? winSum / lossSum : winSum > 0 ? null : 0;
  const expectancy = closed.length > 0 ? netPnl / closed.length : 0;
  const chargeDragPct = grossWinSum > 0 ? (totalCharges / grossWinSum) * 100 : null;
  const avgHoldingMinutes = holdCount > 0 ? totalHoldMin / holdCount : null;

  return {
    grossPnl: round2(grossPnl),
    totalCharges: round2(totalCharges),
    netPnl: round2(netPnl),
    totalClosed: closed.length,
    totalOpen,
    winCount,
    lossCount,
    breakevenCount,
    winRate: round2(winRate),
    avgWin: round2(avgWin),
    avgLoss: round2(avgLoss),
    profitFactor: profitFactor != null ? round2(profitFactor) : null,
    expectancy: round2(expectancy),
    chargeDragPct: chargeDragPct != null ? round2(chargeDragPct) : null,
    maxDrawdown: round2(maxDrawdown),
    avgHoldingMinutes: avgHoldingMinutes != null ? Math.round(avgHoldingMinutes) : null,
  };
}

export function buildBrokerComparison(
  closedTrades: readonly Pick<Trade, 'broker' | 'netPnl' | 'grossPnl' | 'totalCharges'>[]
): BrokerComparisonItem[] {
  const defs: readonly { code: 'KITE' | 'SHOONYA'; name: string }[] = [
    { code: 'KITE', name: 'Zerodha Kite' },
    { code: 'SHOONYA', name: 'Shoonya' },
  ];

  return defs.map(({ code, name }) => {
    const list = closedTrades.filter((t) => t.broker?.code === code);
    const net = list.reduce((sum, t) => sum + (t.netPnl ?? 0), 0);
    const charges = list.reduce((sum, t) => sum + (t.totalCharges ?? 0), 0);
    const grossWins = list.reduce((sum, t) => sum + ((t.grossPnl ?? 0) > 0 ? t.grossPnl ?? 0 : 0), 0);
    const wins = list.filter((t) => (t.netPnl ?? 0) > 0).length;
    const losses = list.filter((t) => (t.netPnl ?? 0) < 0).length;
    const resolved = wins + losses;

    return {
      code,
      name,
      trades: list.length,
      net: round2(net),
      charges: round2(charges),
      winRate: resolved > 0 ? round2((wins / resolved) * 100) : 0,
      chargeDragPct: grossWins > 0 ? round2((charges / grossWins) * 100) : null,
    };
  });
}

export function buildStrategyComparison(
  closedTrades: readonly Pick<Trade, 'tradeType' | 'netPnl' | 'totalCharges'>[]
): StrategyComparisonItem[] {
  const groups: readonly { id: 'INTRADAY' | 'SWING'; label: string }[] = [
    { id: 'INTRADAY', label: 'Intraday (MIS)' },
    { id: 'SWING', label: 'Swing (CNC)' },
  ];

  return groups.map(({ id, label }) => {
    const list = closedTrades.filter((t) =>
      id === 'INTRADAY' ? t.tradeType === 'INTRADAY' : t.tradeType !== 'INTRADAY'
    );
    const net = list.reduce((sum, t) => sum + (t.netPnl ?? 0), 0);
    const charges = list.reduce((sum, t) => sum + (t.totalCharges ?? 0), 0);
    const wins = list.filter((t) => (t.netPnl ?? 0) > 0).length;
    const losses = list.filter((t) => (t.netPnl ?? 0) < 0).length;
    const resolved = wins + losses;

    return {
      id,
      label,
      trades: list.length,
      net: round2(net),
      charges: round2(charges),
      winRate: resolved > 0 ? round2((wins / resolved) * 100) : 0,
    };
  });
}

export function buildEquityCurve(
  trades: readonly Pick<Trade, 'status' | 'exitAt' | 'netPnl' | 'grossPnl' | 'totalCharges'>[]
): EquityChartPoint[] {
  const closed = trades
    .filter((t) => t.status === 'CLOSED' && t.exitAt)
    .sort((a, b) => new Date(a.exitAt!).getTime() - new Date(b.exitAt!).getTime());

  let cumNet = 0;
  let cumGross = 0;
  let cumCharges = 0;

  return closed.map((t) => {
    const net = t.netPnl ?? 0;
    const gross = t.grossPnl ?? 0;
    const charges = t.totalCharges ?? 0;
    cumNet += net;
    cumGross += gross;
    cumCharges += charges;

    return {
      date: formatDate(t.exitAt),
      netPnl: net,
      grossPnl: gross,
      charges: round2(cumCharges),
      cumulativeNetPnl: round2(cumNet),
      cumulativeGrossPnl: round2(cumGross),
    };
  });
}

export function buildMonthlyPnl(
  trades: readonly Pick<Trade, 'status' | 'exitAt' | 'netPnl' | 'grossPnl' | 'totalCharges'>[]
): MonthlyPnl[] {
  const monthMap = new Map<string, MonthlyPnl>();

  for (const t of trades) {
    if (t.status !== 'CLOSED' || !t.exitAt) continue;
    const date = new Date(t.exitAt);
    if (isNaN(date.getTime())) continue;

    const parts = monthKeyFormatter.formatToParts(date);
    const year = Number(parts.find((p) => p.type === 'year')?.value);
    const month = Number(parts.find((p) => p.type === 'month')?.value) - 1;
    const key = `${year}-${String(month + 1).padStart(2, '0')}`;
    const label = monthLabelFormatter.format(date);

    const existing = monthMap.get(key) ?? {
      year,
      month,
      label,
      grossPnl: 0,
      netPnl: 0,
      totalCharges: 0,
      tradeCount: 0,
      winCount: 0,
      lossCount: 0,
    };

    const net = t.netPnl ?? 0;
    existing.grossPnl += t.grossPnl ?? 0;
    existing.netPnl += net;
    existing.totalCharges += t.totalCharges ?? 0;
    existing.tradeCount += 1;
    if (net > 0) existing.winCount += 1;
    else if (net < 0) existing.lossCount += 1;

    monthMap.set(key, existing);
  }

  return Array.from(monthMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, v]) => ({
      ...v,
      grossPnl: round2(v.grossPnl),
      netPnl: round2(v.netPnl),
      totalCharges: round2(v.totalCharges),
    }));
}

export function formatHoldingDuration(minutes: number | null): string {
  if (minutes == null || !Number.isFinite(minutes)) return '—';
  if (minutes < 60) return `${Math.round(minutes)}m`;
  const hours = Math.floor(minutes / 60);
  const mins = Math.round(minutes % 60);
  if (hours >= 24) {
    return `${(minutes / 1440).toFixed(1)}d`;
  }
  return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
}
