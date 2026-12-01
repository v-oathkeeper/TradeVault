import { describe, expect, it } from 'vitest';
import { toDecimal } from '@/lib/calculations/decimal-utils';
import { findIntradayProfitShareOwners, splitIntradayPnl50_50 } from '../intraday-pnl';

describe('splitIntradayPnl50_50', () => {
  it.each([
    [1_000, 500, 500],
    [-1_000, -500, -500],
    [100.01, 50.01, 50],
    [-100.01, -50.01, -50],
    [0.01, 0.01, 0],
  ])('splits household P&L %s between the two owners without losing paise', (total, husband, wife) => {
    const shares = splitIntradayPnl50_50(total);
    expect(shares).toEqual({ husbandShare: husband, wifeShare: wife });
    expect(toDecimal(shares.husbandShare).plus(shares.wifeShare).toNumber()).toBe(total);
  });
});

describe('findIntradayProfitShareOwners', () => {
  it('identifies husband and wife by relationship regardless of array order', () => {
    expect(findIntradayProfitShareOwners([
      { id: 'wife', displayName: 'Wife', relationshipLabel: 'Spouse' },
      { id: 'husband', displayName: 'Me', relationshipLabel: 'Self' },
    ])).toEqual({ husbandId: 'husband', wifeId: 'wife' });
  });

  it('uses the household owner order only when relationship labels are not available', () => {
    expect(findIntradayProfitShareOwners([
      { id: 'first', displayName: 'A', relationshipLabel: 'Member' },
      { id: 'second', displayName: 'B', relationshipLabel: 'Member' },
    ])).toEqual({ husbandId: 'first', wifeId: 'second' });
  });

  it('does not fabricate a 50/50 pair when only one owner exists', () => {
    expect(findIntradayProfitShareOwners([
      { id: 'only', displayName: 'Only', relationshipLabel: 'Owner' },
    ])).toBeNull();
  });
});
