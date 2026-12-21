'use client';

import React, { useState, useCallback, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  History,
  LayoutGrid,
  Settings2,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import { CapitalCards } from '@/components/capital/CapitalCards';
import { CapitalTransactionHistory } from '@/components/capital/CapitalTransactionHistory';
import { useCapitalData } from '@/lib/hooks/useCapitalData';
import { useUser } from '@/components/providers/UserContext';
import { queryKeys } from '@/lib/query/keys';
import type {
  HouseholdCapitalSummary,
  CapitalTransaction,
  CapitalStrategyView,
  StrategyBucket,
} from '@/types/capital';
import type { OpenPositionInvestment } from '@/lib/capital/portfolio-metrics';
import { suggestOpeningCapital } from '@/lib/capital/initial-capital';
import { cn } from '@/lib/utils';

const AddMoneyModal = dynamic(
  () => import('@/components/capital/AddMoneyModal').then((m) => m.AddMoneyModal),
  { ssr: false }
);
const WithdrawMoneyModal = dynamic(
  () => import('@/components/capital/WithdrawMoneyModal').then((m) => m.WithdrawMoneyModal),
  { ssr: false }
);
const SetInitialCapitalModal = dynamic(
  () => import('@/components/capital/SetInitialCapitalModal').then((m) => m.SetInitialCapitalModal),
  { ssr: false }
);

type Tab = 'overview' | 'history';

interface CapitalTransactionsPage {
  transactions: CapitalTransaction[];
  total: number;
}

interface CapitalPageClientProps {
  initialSummary: HouseholdCapitalSummary;
  initialTransactions: CapitalTransaction[];
  initialTransactionTotal: number;
  initialOpenPositions: OpenPositionInvestment[];
  isAdmin: boolean;
}

export function CapitalPageClient({
  initialSummary,
  initialTransactions,
  initialTransactionTotal,
  initialOpenPositions,
  isAdmin,
}: CapitalPageClientProps) {
  const router = useRouter();
  const { householdId } = useUser();
  const { summary, invalidateCapitalCache, husbandSummary, wifeSummary } = useCapitalData(initialSummary);

  const [activeTab, setActiveTab] = useState<Tab>('overview');
  const [strategyView, setStrategyView] = useState<CapitalStrategyView>('COMBINED');
  const [showAddMoney, setShowAddMoney] = useState(false);
  const [showWithdrawMoney, setShowWithdrawMoney] = useState(false);
  const [showSetInitialCapital, setShowSetInitialCapital] = useState(false);
  const [preselectedOwnerId, setPreselectedOwnerId] = useState<string | undefined>();
  const [defaultWithdrawalType, setDefaultWithdrawalType] = useState<'PROFIT' | 'CAPITAL'>('PROFIT');
  const [defaultStrategyBucket, setDefaultStrategyBucket] = useState<StrategyBucket | undefined>();

  const handleAddMoney = useCallback(
    (ownerId?: string, strategyBucket?: StrategyBucket) => {
      setPreselectedOwnerId(ownerId);
      setDefaultStrategyBucket(strategyBucket ?? (strategyView === 'COMBINED' ? undefined : strategyView));
      setShowAddMoney(true);
    },
    [strategyView]
  );

  const handleWithdrawMoney = useCallback(
    (ownerId?: string, type: 'PROFIT' | 'CAPITAL' = 'PROFIT', strategyBucket?: StrategyBucket) => {
      setPreselectedOwnerId(ownerId);
      setDefaultWithdrawalType(type);
      setDefaultStrategyBucket(strategyBucket ?? (strategyView === 'COMBINED' ? undefined : strategyView));
      setShowWithdrawMoney(true);
    },
    [strategyView]
  );

  const handleSuccess = useCallback(() => {
    invalidateCapitalCache();
    router.refresh();
  }, [invalidateCapitalCache, router]);

  const activeSummary = summary || initialSummary;
  const openingCapitalSuggestions = useMemo(
    () => suggestOpeningCapital(activeSummary.owners, initialOpenPositions),
    [activeSummary.owners, initialOpenPositions]
  );
  const openingSuggestionFor = (ownerId?: string) =>
    openingCapitalSuggestions.find((s) => s.portfolioOwnerId === ownerId);

  const transactionsQuery = useQuery<CapitalTransactionsPage>({
    queryKey: queryKeys.capitalTransactions(householdId, strategyView),
    queryFn: async () => {
      const params = new URLSearchParams({ limit: '50' });
      if (strategyView !== 'COMBINED') params.set('strategyBucket', strategyView);
      const response = await fetch(`/api/capital/transactions?${params.toString()}`, {
        cache: 'no-store',
      });
      if (!response.ok) throw new Error('Failed to fetch capital transactions');
      return response.json() as Promise<CapitalTransactionsPage>;
    },
    enabled: activeTab === 'history',
    initialData:
      strategyView === 'COMBINED'
        ? { transactions: initialTransactions, total: initialTransactionTotal }
        : undefined,
    staleTime: 60_000,
    gcTime: 10 * 60_000,
  });

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-5 max-w-7xl mx-auto">
      {/* Header + Single Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-[var(--foreground)]">
            Capital Ledger
          </h2>
          <p className="text-xs text-[var(--muted)]">
            Owner allocations, realized profit, and withdrawals
          </p>
        </div>

        {isAdmin && (
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setShowSetInitialCapital(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--card)] hover:bg-[var(--background)] text-xs font-medium text-[var(--foreground)]"
            >
              <Settings2 className="w-3.5 h-3.5 text-[var(--muted)]" />
              Initial Capital
            </button>
            <button
              type="button"
              onClick={() => handleAddMoney()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
            >
              <ArrowUpCircle className="w-3.5 h-3.5" />
              Add Funds
            </button>
            <button
              type="button"
              onClick={() => handleWithdrawMoney()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--card)] hover:bg-[var(--background)] text-xs font-semibold text-[var(--foreground)]"
            >
              <ArrowDownCircle className="w-3.5 h-3.5 text-amber-500" />
              Withdraw
            </button>
          </div>
        )}
      </div>

      {/* Unified Controls Row */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="inline-flex items-center p-0.5 rounded-xl border border-[var(--border)] bg-[var(--card)] text-xs">
          {([
            { id: 'overview' as const, label: 'Overview', icon: LayoutGrid },
            { id: 'history' as const, label: 'Transactions', icon: History },
          ]).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={cn(
                'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium transition-colors',
                activeTab === id
                  ? 'bg-[var(--background)] text-[var(--foreground)] font-semibold'
                  : 'text-[var(--muted)] hover:text-[var(--foreground)]'
              )}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
              {id === 'history' && (transactionsQuery.data?.total ?? 0) > 0 && (
                <span className="font-mono text-[10px] text-[var(--muted)]">
                  ({transactionsQuery.data?.total})
                </span>
              )}
            </button>
          ))}
        </div>

        <div className="inline-flex items-center p-0.5 rounded-xl border border-[var(--border)] bg-[var(--card)] text-xs">
          {([
            { id: 'COMBINED' as const, label: 'All' },
            { id: 'INTRADAY' as const, label: 'Intraday' },
            { id: 'SWING' as const, label: 'Swing' },
          ]).map((view) => (
            <button
              key={view.id}
              type="button"
              onClick={() => setStrategyView(view.id)}
              aria-pressed={strategyView === view.id}
              className={cn(
                'px-3 py-1.5 rounded-lg font-medium transition-colors',
                strategyView === view.id
                  ? 'bg-[var(--background)] text-[var(--foreground)] font-semibold'
                  : 'text-[var(--muted)] hover:text-[var(--foreground)]'
              )}
            >
              {view.label}
            </button>
          ))}
        </div>
      </div>

      {activeTab === 'overview' && (
        <CapitalCards
          summary={activeSummary}
          openPositions={initialOpenPositions}
          strategyView={strategyView}
        />
      )}

      {activeTab === 'history' && (
        transactionsQuery.isLoading ? (
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-8 text-center text-xs text-[var(--muted)]">
            Loading transactions…
          </div>
        ) : transactionsQuery.isError ? (
          <div className="rounded-2xl border border-rose-500/30 bg-rose-500/5 p-6 text-center text-xs text-rose-500">
            Could not load transaction history.
            <button
              type="button"
              onClick={() => transactionsQuery.refetch()}
              className="ml-2 font-semibold underline"
            >
              Retry
            </button>
          </div>
        ) : (
          <CapitalTransactionHistory
            transactions={transactionsQuery.data?.transactions ?? []}
            total={transactionsQuery.data?.total ?? 0}
            strategyView={strategyView}
          />
        )
      )}

      {isAdmin && (
        <>
          <AddMoneyModal
            open={showAddMoney}
            onClose={() => setShowAddMoney(false)}
            onSuccess={handleSuccess}
            preselectedOwnerId={preselectedOwnerId}
            initialStrategyBucket={defaultStrategyBucket}
          />
          <WithdrawMoneyModal
            open={showWithdrawMoney}
            onClose={() => setShowWithdrawMoney(false)}
            onSuccess={handleSuccess}
            summary={activeSummary}
            preselectedOwnerId={preselectedOwnerId}
            defaultWithdrawalType={defaultWithdrawalType}
            defaultStrategyBucket={defaultStrategyBucket}
          />
          <SetInitialCapitalModal
            open={showSetInitialCapital}
            onClose={() => setShowSetInitialCapital(false)}
            onSuccess={handleSuccess}
            husbandIntradayInitial={husbandSummary?.intraday.openingCapital ?? 0}
            husbandSwingInitial={husbandSummary?.swing.openingCapital ?? 0}
            wifeIntradayInitial={wifeSummary?.intraday.openingCapital ?? 0}
            wifeSwingInitial={wifeSummary?.swing.openingCapital ?? 0}
            husbandIntradaySuggested={openingSuggestionFor(husbandSummary?.portfolioOwnerId)?.intraday ?? 0}
            husbandSwingSuggested={openingSuggestionFor(husbandSummary?.portfolioOwnerId)?.swing ?? 0}
            wifeIntradaySuggested={openingSuggestionFor(wifeSummary?.portfolioOwnerId)?.intraday ?? 0}
            wifeSwingSuggested={openingSuggestionFor(wifeSummary?.portfolioOwnerId)?.swing ?? 0}
            husbandId={husbandSummary?.portfolioOwnerId}
            wifeId={wifeSummary?.portfolioOwnerId}
            strategyView={strategyView}
          />
        </>
      )}
    </div>
  );
}
