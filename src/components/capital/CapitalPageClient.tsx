'use client';

import React, { useState, useCallback, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  PlusCircle,
  ArrowDownCircle,
  ArrowUpCircle,
  History,
  LayoutGrid,
  Heart,
  Sparkles,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import { CapitalCards } from '@/components/capital/CapitalCards';
import { CapitalTransactionHistory } from '@/components/capital/CapitalTransactionHistory';
import { useCapitalData } from '@/lib/hooks/useCapitalData';
import type { HouseholdCapitalSummary, CapitalTransaction, CapitalStrategyView, StrategyBucket } from '@/types/capital';
import type { OpenPositionInvestment } from '@/lib/capital/portfolio-metrics';
import { suggestOpeningCapital } from '@/lib/capital/initial-capital';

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
  const { summary, invalidateCapitalCache, husbandSummary, wifeSummary } = useCapitalData(initialSummary);

  const [activeTab, setActiveTab] = useState<Tab>('overview');
  const [strategyView, setStrategyView] = useState<CapitalStrategyView>('COMBINED');
  const [showAddMoney, setShowAddMoney] = useState(false);
  const [showWithdrawMoney, setShowWithdrawMoney] = useState(false);
  const [showSetInitialCapital, setShowSetInitialCapital] = useState(false);
  const [preselectedOwnerId, setPreselectedOwnerId] = useState<string | undefined>();
  const [defaultWithdrawalType, setDefaultWithdrawalType] = useState<'PROFIT' | 'CAPITAL'>('PROFIT');
  const [defaultStrategyBucket, setDefaultStrategyBucket] = useState<StrategyBucket | undefined>();

  const handleAddMoney = useCallback((ownerId?: string, strategyBucket?: StrategyBucket) => {
    setPreselectedOwnerId(ownerId);
    setDefaultStrategyBucket(strategyBucket ?? (strategyView === 'COMBINED' ? undefined : strategyView));
    setShowAddMoney(true);
  }, [strategyView]);

  const handleWithdrawMoney = useCallback((
    ownerId?: string,
    type: 'PROFIT' | 'CAPITAL' = 'PROFIT',
    strategyBucket?: StrategyBucket
  ) => {
    setPreselectedOwnerId(ownerId);
    setDefaultWithdrawalType(type);
    setDefaultStrategyBucket(strategyBucket ?? (strategyView === 'COMBINED' ? undefined : strategyView));
    setShowWithdrawMoney(true);
  }, [strategyView]);

  const handleSetInitialCapital = useCallback(() => {
    setShowSetInitialCapital(true);
  }, []);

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
    openingCapitalSuggestions.find((suggestion) => suggestion.portfolioOwnerId === ownerId);
  const transactionsQuery = useQuery<CapitalTransactionsPage>({
    queryKey: ['capital-transactions', strategyView],
    queryFn: async () => {
      const params = new URLSearchParams({ limit: '50' });
      if (strategyView !== 'COMBINED') params.set('strategyBucket', strategyView);
      const response = await fetch(`/api/capital/transactions?${params.toString()}`);
      if (!response.ok) throw new Error('Failed to fetch capital transactions');
      return response.json() as Promise<CapitalTransactionsPage>;
    },
    enabled: activeTab === 'history',
    initialData: strategyView === 'COMBINED'
      ? { transactions: initialTransactions, total: initialTransactionTotal }
      : undefined,
    staleTime: 60_000,
  });
  const strategyViews: { id: CapitalStrategyView; label: string }[] = [
    { id: 'COMBINED', label: 'Combined' },
    { id: 'INTRADAY', label: 'Intraday' },
    { id: 'SWING', label: 'Swing' },
  ];

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl mx-auto">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[var(--border)] pb-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="text-rose-500 font-semibold text-xs tracking-wider uppercase flex items-center gap-1">
              <Heart className="w-3.5 h-3.5 fill-current" />
              Couple's Finance
            </span>
          </div>
          <h2 className="text-2xl font-bold tracking-tight text-[var(--foreground)]">
            Capital &amp; Profit Management
          </h2>
          <p className="text-xs text-[var(--muted)]">
            Manage Husband &amp; Wife capital records, add money, and withdraw profits or capital
          </p>
        </div>

        {isAdmin && (
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleSetInitialCapital}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-2xl bg-[var(--card)] hover:bg-[var(--background)] border border-[var(--border)] text-[var(--foreground)] font-semibold text-xs transition-colors shadow-sm"
            >
              <Sparkles className="w-4 h-4 text-rose-500" />
              <span>Initial Capital</span>
            </button>
            <button
              type="button"
              onClick={() => handleAddMoney()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-2xl bg-emerald-500 hover:bg-emerald-600 text-white font-semibold text-xs shadow-sm transition-all"
            >
              <ArrowUpCircle className="w-4 h-4" />
              <span>Add Money</span>
            </button>
            <button
              type="button"
              onClick={() => handleWithdrawMoney()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-2xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white font-semibold text-xs shadow-sm transition-all"
            >
              <ArrowDownCircle className="w-4 h-4" />
              <span>Withdraw Money</span>
            </button>
          </div>
        )}
      </div>

      {/* Tabs */}
      <div className="grid w-full grid-cols-3 gap-1 rounded-2xl border border-[var(--border)] bg-[var(--background)] p-1 text-xs font-semibold sm:w-fit">
        {strategyViews.map((view) => (
          <button
            key={view.id}
            type="button"
            onClick={() => setStrategyView(view.id)}
            aria-pressed={strategyView === view.id}
            className={`min-h-10 rounded-xl px-3 py-2 transition-all sm:px-5 ${
              strategyView === view.id
                ? 'border border-[var(--border)] bg-[var(--card)] font-bold text-rose-500 shadow-sm'
                : 'text-[var(--muted)] hover:text-[var(--foreground)]'
            }`}
          >
            {view.label}
          </button>
        ))}
      </div>

      <div className="flex w-full items-center gap-1 rounded-2xl border border-[var(--border)] bg-[var(--background)] p-1 text-xs font-semibold sm:w-fit">
        <button
          type="button"
          onClick={() => setActiveTab('overview')}
          className={`flex items-center gap-1.5 px-4 py-2 rounded-xl transition-all ${
            activeTab === 'overview'
              ? 'bg-[var(--card)] text-rose-500 font-bold shadow-sm border border-[var(--border)]'
              : 'text-[var(--muted)] hover:text-[var(--foreground)]'
          }`}
        >
          <LayoutGrid className="w-3.5 h-3.5" />
          <span>Capital Overview</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('history')}
          className={`flex items-center gap-1.5 px-4 py-2 rounded-xl transition-all ${
            activeTab === 'history'
              ? 'bg-[var(--card)] text-rose-500 font-bold shadow-sm border border-[var(--border)]'
              : 'text-[var(--muted)] hover:text-[var(--foreground)]'
          }`}
        >
          <History className="w-3.5 h-3.5" />
          <span>Transaction History</span>
          {(transactionsQuery.data?.total ?? 0) > 0 && (
            <span className="ml-1 px-1.5 py-0.5 rounded-full bg-rose-500/10 text-rose-500 text-[10px] font-bold">
              {transactionsQuery.data?.total ?? 0}
            </span>
          )}
        </button>
      </div>

      {/* Content */}
      {activeTab === 'overview' && (
        <CapitalCards
          summary={activeSummary}
          openPositions={initialOpenPositions}
          isAdmin={isAdmin}
          strategyView={strategyView}
          onAddMoney={handleAddMoney}
          onWithdrawMoney={handleWithdrawMoney}
          onSetInitialCapital={handleSetInitialCapital}
        />
      )}

      {activeTab === 'history' && (
        transactionsQuery.isLoading ? (
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-8 text-center text-sm text-[var(--muted)]">
            Loading transactions…
          </div>
        ) : transactionsQuery.isError ? (
          <div className="rounded-2xl border border-rose-500/30 bg-rose-500/5 p-6 text-center text-sm text-rose-600 dark:text-rose-400">
            Could not load transaction history. Please try again.
            <button type="button" onClick={() => transactionsQuery.refetch()} className="ml-2 font-semibold underline">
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

      {/* Admin Modals */}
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
