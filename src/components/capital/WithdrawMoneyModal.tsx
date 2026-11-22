'use client';

import { RecordWithdrawalModal } from '@/components/capital/RecordWithdrawalModal';
import type { HouseholdCapitalSummary, OwnerCapitalSummary } from '@/types/capital';

interface WithdrawMoneyModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
  summary?: HouseholdCapitalSummary;
  preselectedOwnerId?: string;
  defaultWithdrawalType?: 'PROFIT' | 'CAPITAL';
}

const EMPTY_OWNERS: OwnerCapitalSummary[] = [];

export function WithdrawMoneyModal({
  open,
  onClose,
  onSuccess,
  summary,
  preselectedOwnerId,
  defaultWithdrawalType = 'PROFIT',
}: WithdrawMoneyModalProps) {
  return (
    <RecordWithdrawalModal
      open={open}
      owners={summary?.owners ?? EMPTY_OWNERS}
      initialOwnerId={preselectedOwnerId}
      defaultWithdrawalType={defaultWithdrawalType}
      onClose={onClose}
      onSuccess={onSuccess}
    />
  );
}
