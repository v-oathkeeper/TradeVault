import type { OwnerCapitalSummary, StrategyBucket } from '@/types/capital';

type WithdrawalOwner = Pick<
  OwnerCapitalSummary,
  'availableProfit' | 'investedCapital' | 'intraday' | 'swing'
>;

export type WithdrawalType = 'PROFIT' | 'CAPITAL';

/** Returns the amount that can be withdrawn for the requested owner and strategy. */
export function getWithdrawalLimit(
  owner: WithdrawalOwner | undefined,
  type: WithdrawalType,
  strategyBucket?: StrategyBucket
): number {
  if (!owner) return 0;

  const strategy = strategyBucket === 'INTRADAY'
    ? owner.intraday
    : strategyBucket === 'SWING'
      ? owner.swing
      : undefined;

  if (type === 'PROFIT') {
    return Number(strategy?.availableProfitForWithdrawal ?? owner.availableProfit ?? 0);
  }

  return Number(strategy?.contributedCapital ?? owner.investedCapital ?? 0);
}

/** Pick the bucket with the larger available balance when opening/changing a withdrawal. */
export function getPreferredWithdrawalBucket(
  owner: WithdrawalOwner | undefined,
  type: WithdrawalType
): StrategyBucket {
  const intraday = getWithdrawalLimit(owner, type, 'INTRADAY');
  const swing = getWithdrawalLimit(owner, type, 'SWING');
  return swing > intraday ? 'SWING' : 'INTRADAY';
}

/** Parse user-entered rupee amounts without accepting values the ledger would round away. */
export function parseWithdrawalAmount(value: string): number | null {
  const normalized = value.trim();
  if (!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(normalized)) return null;

  const amount = Number(normalized);
  return isValidWithdrawalAmount(amount) ? amount : null;
}

/** The database stores money to two decimal places; reject zero, NaN, and excess precision. */
export function isValidWithdrawalAmount(amount: number): boolean {
  return Number.isFinite(amount) && amount >= 0.01 && Number(amount.toFixed(2)) === amount;
}
