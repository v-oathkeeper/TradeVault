'use client';

import { RecordWithdrawalModal } from '@/components/capital/RecordWithdrawalModal';
import type { HouseholdCapitalSummary, OwnerCapitalSummary, StrategyBucket } from '@/types/capital';

interface WithdrawMoneyModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
  summary?: HouseholdCapitalSummary;
  preselectedOwnerId?: string;
  defaultWithdrawalType?: 'PROFIT' | 'CAPITAL';
  defaultStrategyBucket?: StrategyBucket;
}

const EMPTY_OWNERS: OwnerCapitalSummary[] = [];

export function WithdrawMoneyModal({
  open,
  onClose,
  onSuccess,
  summary,
  preselectedOwnerId,
  defaultWithdrawalType = 'PROFIT',
  defaultStrategyBucket,
}: WithdrawMoneyModalProps) {
  return (
    <RecordWithdrawalModal
      open={open}
      owners={summary?.owners ?? EMPTY_OWNERS}
      initialOwnerId={preselectedOwnerId}
      defaultWithdrawalType={defaultWithdrawalType}
      defaultStrategyBucket={defaultStrategyBucket}
      onClose={onClose}
      onSuccess={onSuccess}
    />
  );
}
