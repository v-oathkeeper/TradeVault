/**
 * Shared scope filters (owner, strategy, date range) for Overview, Positions,
 * Journal, and Analytics — designed for URL search params as a single source
 * of truth with IST-accurate Indian Financial Year support.
 */

import type { Trade } from '@/types/app';
import type { CapitalStrategyView } from '@/types/capital';
import { filterTradesForStrategy } from '@/lib/dashboard/strategy-trades';

export type DateRangePreset = 'all' | '1m' | '3m' | '6m' | 'fy' | '1y' | 'ytd';

export const DATE_RANGE_OPTIONS: readonly { id: DateRangePreset; label: string }[] = [
  { id: '1m', label: '1M' },
  { id: '3m', label: '3M' },
  { id: '6m', label: '6M' },
  { id: 'fy', label: 'FY' },
  { id: '1y', label: '1Y' },
  { id: 'all', label: 'All' },
];

export const STRATEGY_VIEW_OPTIONS: readonly { id: CapitalStrategyView; label: string }[] = [
  { id: 'COMBINED', label: 'All' },
  { id: 'INTRADAY', label: 'Intraday' },
  { id: 'SWING', label: 'Swing' },
];

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export interface IndianFinancialYearBounds {
  label: string;
  startDate: string; // YYYY-MM-DD (April 1)
  endDate: string;   // YYYY-MM-DD (March 31)
  start: Date;
  end: Date;
}

/** Returns the current Indian Financial Year (April 1 – March 31 IST). */
export function getCurrentIndianFY(now: Date = new Date()): IndianFinancialYearBounds {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const year = ist.getUTCFullYear();
  const month = ist.getUTCMonth(); // 0 = Jan, 3 = Apr
  const fyStartYear = month >= 3 ? year : year - 1;
  const fyEndYear = fyStartYear + 1;
  const shortEnd = String(fyEndYear).slice(-2);

  return {
    label: `FY ${fyStartYear}-${shortEnd}`,
    startDate: `${fyStartYear}-04-01`,
    endDate: `${fyEndYear}-03-31`,
    start: new Date(Date.UTC(fyStartYear, 3, 1, 0, 0, 0, 0) - IST_OFFSET_MS),
    end: new Date(Date.UTC(fyEndYear, 2, 31, 23, 59, 59, 999) - IST_OFFSET_MS),
  };
}

/** Returns IST-accurate start timestamp for a preset range (null for 'all'). */
export function getRangeStartDate(range: DateRangePreset, now: Date = new Date()): Date | null {
  if (range === 'all') return null;
  if (range === 'fy') return getCurrentIndianFY(now).start;

  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const year = ist.getUTCFullYear();

  if (range === 'ytd') {
    return new Date(Date.UTC(year, 0, 1) - IST_OFFSET_MS);
  }

  const months = range === '1m' ? 1 : range === '3m' ? 3 : range === '6m' ? 6 : 12;
  const monthIndex = ist.getUTCMonth() - months;
  const targetYear = year + Math.floor(monthIndex / 12);
  const targetMonth = ((monthIndex % 12) + 12) % 12;
  const targetDay = Math.min(
    ist.getUTCDate(),
    new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate()
  );

  return new Date(
    Date.UTC(
      targetYear,
      targetMonth,
      targetDay,
      ist.getUTCHours(),
      ist.getUTCMinutes(),
      ist.getUTCSeconds(),
      ist.getUTCMilliseconds()
    ) - IST_OFFSET_MS
  );
}

export function parseDateRangePreset(value: string | null | undefined): DateRangePreset {
  const normalized = (value ?? '').trim().toLowerCase();
  if (['all', '1m', '3m', '6m', 'fy', '1y', 'ytd'].includes(normalized)) {
    return normalized as DateRangePreset;
  }
  return 'all';
}

export function parseStrategyView(value: string | null | undefined): CapitalStrategyView {
  const normalized = (value ?? '').trim().toUpperCase();
  if (normalized === 'INTRADAY' || normalized === 'MIS') return 'INTRADAY';
  if (normalized === 'SWING' || normalized === 'DELIVERY' || normalized === 'CNC') return 'SWING';
  return 'COMBINED';
}

export function parseOwnerFilter(
  value: string | null | undefined,
  validOwnerIds: readonly string[]
): string {
  if (!value || value === 'combined' || value === 'all') return 'combined';
  return validOwnerIds.includes(value) ? value : 'combined';
}

export function filterTradesByScope<
  T extends Pick<Trade, 'portfolioOwnerId' | 'tradeType' | 'status' | 'entryAt' | 'exitAt'>
>(
  trades: readonly T[],
  scope: {
    ownerId: string;
    strategy: CapitalStrategyView;
    range: DateRangePreset;
    now?: Date;
  }
): T[] {
  const byOwner =
    scope.ownerId === 'combined' || scope.ownerId === 'all'
      ? trades
      : trades.filter((t) => t.portfolioOwnerId === scope.ownerId);

  const byStrategy = filterTradesForStrategy(byOwner, scope.strategy);

  if (scope.range === 'all') return [...byStrategy];

  const now = scope.now ?? new Date();
  const rangeStart = getRangeStartDate(scope.range, now);
  if (!rangeStart) return [...byStrategy];

  const startMs = rangeStart.getTime();
  const endMs = now.getTime();

  return byStrategy.filter((trade) => {
    const refDate = trade.status === 'CLOSED' && trade.exitAt ? trade.exitAt : trade.entryAt;
    const ms = new Date(refDate).getTime();
    return Number.isFinite(ms) && ms >= startMs && ms <= endMs;
  });
}

/** Builds a clean query string preserving non-default scope values. */
export function buildScopeSearchParams(
  current: URLSearchParams,
  updates: {
    owner?: string;
    strategy?: CapitalStrategyView;
    range?: DateRangePreset;
    tab?: string;
  }
): string {
  const next = new URLSearchParams(current.toString());

  if (updates.owner !== undefined) {
    if (!updates.owner || updates.owner === 'combined') next.delete('owner');
    else next.set('owner', updates.owner);
  }
  if (updates.strategy !== undefined) {
    if (updates.strategy === 'COMBINED') next.delete('strategy');
    else next.set('strategy', updates.strategy);
  }
  if (updates.range !== undefined) {
    if (updates.range === 'all') next.delete('range');
    else next.set('range', updates.range);
  }
  if (updates.tab !== undefined) {
    if (!updates.tab || updates.tab === 'performance') next.delete('tab');
    else next.set('tab', updates.tab);
  }

  return next.toString();
}
