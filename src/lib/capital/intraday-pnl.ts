import { Decimal, roundToINR, toDecimal } from '@/lib/calculations/decimal-utils';

export interface ProfitShareOwner {
  id: string;
  displayName: string;
  relationshipLabel: string;
}

/** Finds the household's husband/wife ledgers, with the existing first/second-owner fallback. */
export function findIntradayProfitShareOwners(
  persons: readonly ProfitShareOwner[]
): { husbandId: string; wifeId: string } | null {
  if (persons.length < 2) return null;

  const husband = persons.find((person) => {
    const relationship = person.relationshipLabel.toLowerCase();
    const name = person.displayName.toLowerCase();
    return relationship.includes('husband') || name.includes('husband') || relationship.includes('self');
  }) ?? persons[0];

  const wife = persons.find((person) => {
    const relationship = person.relationshipLabel.toLowerCase();
    const name = person.displayName.toLowerCase();
    return relationship.includes('wife') || name.includes('wife') || relationship.includes('spouse');
  }) ?? persons.find((person) => person.id !== husband.id);

  if (!wife || wife.id === husband.id) return null;
  return { husbandId: husband.id, wifeId: wife.id };
}

/**
 * Splits household intraday net P&L equally to paise precision. If the total
 * contains an odd paisa, the husband ledger receives that one-paisa remainder
 * so the two shares always reconcile exactly to the household total.
 */
export function splitIntradayPnl50_50(
  totalPnl: number | string | Decimal
): { husbandShare: number; wifeShare: number } {
  const total = toDecimal(totalPnl);
  const husbandShare = roundToINR(total.div(2));
  const wifeShare = roundToINR(total.minus(husbandShare));

  return {
    husbandShare: husbandShare.toNumber(),
    wifeShare: wifeShare.toNumber(),
  };
}
