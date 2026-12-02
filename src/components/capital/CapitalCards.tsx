'use client';

import React from 'react';
import {
  ArrowUpCircle,
  ArrowDownCircle,
  Heart,
  User,
  Sparkles,
} from 'lucide-react';
import { formatINR } from '@/lib/utils';
import { Decimal, roundToINR, toDecimal } from '@/lib/calculations/decimal-utils';
import type { CapitalStrategyView, HouseholdCapitalSummary, StrategyBucket } from '@/types/capital';
import {
  calculatePortfolioCapitalMetrics,
  type OpenPositionInvestment,
} from '@/lib/capital/portfolio-metrics';

interface CapitalCardsProps {
  summary: HouseholdCapitalSummary;
  openPositions: OpenPositionInvestment[];
  isAdmin: boolean;
  strategyView: CapitalStrategyView;
  onAddMoney?: (ownerId?: string, strategyBucket?: StrategyBucket) => void;
  onWithdrawMoney?: (ownerId?: string, type?: 'PROFIT' | 'CAPITAL', strategyBucket?: StrategyBucket) => void;
  onSetInitialCapital?: () => void;
}

export function CapitalCards({
  summary,
  openPositions,
  isAdmin,
  strategyView,
  onAddMoney,
  onWithdrawMoney,
  onSetInitialCapital,
}: CapitalCardsProps) {
  const portfolioMetrics = calculatePortfolioCapitalMetrics(summary.owners, openPositions);
  const selectedBucket = strategyView === 'COMBINED' ? undefined : strategyView;
  const selectedBucketTitle = selectedBucket === 'INTRADAY' ? 'Intraday (MIS)' : 'Swing (CNC)';
  const getStrategySummary = (owner: HouseholdCapitalSummary['owners'][number] | undefined) =>
    !owner ? undefined : selectedBucket === 'INTRADAY' ? owner.intraday : owner.swing;
  const getStrategyMetrics = (
    owner: (typeof portfolioMetrics.owners)[number] | undefined
  ) => selectedBucket === 'INTRADAY' ? owner?.strategyMetrics.intraday : owner?.strategyMetrics.swing;
  const sumMoney = (amounts: number[]) =>
    roundToINR(amounts.reduce((sum, amount) => sum.plus(toDecimal(amount)), new Decimal(0))).toNumber();
  const selectedTotals = selectedBucket
    ? {
        initialCapital: sumMoney(summary.owners.map((owner) => getStrategySummary(owner)!.initialCapital)),
        availableProfit: sumMoney(summary.owners.map((owner) => getStrategySummary(owner)!.availableProfitForWithdrawal)),
        allTimeProfit: sumMoney(summary.owners.map((owner) => getStrategySummary(owner)!.cumulativeNetRealizedPnl)),
      }
    : undefined;
  const husbandOwner =
    summary.owners.find(
      (o) =>
        o.relationshipLabel.toLowerCase().includes('husband') ||
        o.displayName.toLowerCase().includes('husband') ||
        o.relationshipLabel.toLowerCase().includes('self')
    ) || summary.owners[0];

  const wifeOwner =
    summary.owners.find(
      (o) =>
        o.relationshipLabel.toLowerCase().includes('wife') ||
        o.displayName.toLowerCase().includes('wife') ||
        o.relationshipLabel.toLowerCase().includes('spouse')
    ) || summary.owners[1];

  return (
    <div className="space-y-6">
      {/* ── 1. Couple's Combined Overview Banner ───────────────────────── */}
      <div className="rounded-3xl border border-rose-200/60 dark:border-rose-900/40 bg-gradient-to-br from-rose-500/5 via-champagne-500/5 to-lavender-500/5 p-6 shadow-sm animate-slide-up">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[var(--border)]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-rose-500 to-rose-600 text-white flex items-center justify-center shadow-md animate-soft-glow">
              <Heart className="w-5 h-5 fill-current animate-heart-beat" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[var(--foreground)]">
                {selectedBucket ? `Combined ${selectedBucketTitle} Capital` : "Couple's Capital Overview"}
              </h3>
              <p className="text-xs text-[var(--muted)]">
                {selectedBucket === 'INTRADAY'
                  ? 'Household intraday P&L is split 50/50 between both owners.'
                  : selectedBucket === 'SWING'
                    ? 'Swing capital and P&L remain with each trade owner.'
                    : 'Joint trading portfolio summary & combined totals'}
              </p>
            </div>
          </div>

          {isAdmin && (
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={onSetInitialCapital}
                className="px-3.5 py-2 rounded-xl border border-[var(--border)] bg-[var(--card)] hover:bg-[var(--background)] text-xs font-semibold text-[var(--foreground)] transition-all shadow-sm flex items-center gap-1.5 hover:scale-105 active:scale-95 duration-150"
              >
                <Sparkles className="w-3.5 h-3.5 text-rose-500" />
                <span>Set Initial Capital</span>
              </button>
              <button
                type="button"
                onClick={() => onAddMoney?.()}
                className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-semibold shadow-sm transition-all flex items-center gap-1.5 hover:scale-105 active:scale-95 duration-150"
              >
                <ArrowUpCircle className="w-3.5 h-3.5" />
                <span>Add Money</span>
              </button>
              <button
                type="button"
                onClick={() => onWithdrawMoney?.()}
                className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white text-xs font-semibold shadow-sm transition-all flex items-center gap-1.5 hover:scale-105 active:scale-95 duration-150"
              >
                <ArrowDownCircle className="w-3.5 h-3.5" />
                <span>Withdraw Money</span>
              </button>
            </div>
          )}
        </div>

        {/* Combined Figures Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-5">
          {/* Combined Invested Capital */}
          <div className="rounded-2xl bg-[var(--card)]/90 backdrop-blur-sm border border-[var(--border)] p-4 space-y-1 shadow-sm card-hover animate-scale-in stagger-1">
            <span className="text-[11px] font-semibold text-[var(--muted)] uppercase tracking-wider block">
              {selectedBucket ? `Combined ${selectedBucketTitle} Initial Capital` : 'Combined Initial Capital'}
            </span>
            <p className="text-2xl font-bold font-mono text-[var(--foreground)] tabular-nums">
              {formatINR(selectedTotals?.initialCapital ?? portfolioMetrics.combined.totalCapital)}
            </p>
            <div className="pt-2 text-[11px] text-[var(--muted)] flex items-center justify-between border-t border-[var(--border)] mt-2">
              <span>Husband: {formatINR(selectedBucket ? getStrategySummary(husbandOwner)?.initialCapital ?? 0 : husbandOwner?.initialCapital ?? 0)}</span>
              <span>Wife: {formatINR(selectedBucket ? getStrategySummary(wifeOwner)?.initialCapital ?? 0 : wifeOwner?.initialCapital ?? 0)}</span>
            </div>
          </div>

          {/* Combined Available Profit */}
          <div className="rounded-2xl bg-[var(--card)]/90 backdrop-blur-sm border border-[var(--border)] p-4 space-y-1 shadow-sm card-hover animate-scale-in stagger-2">
            <span className="text-[11px] font-semibold text-[var(--muted)] uppercase tracking-wider block">
              Available Profit for Withdrawal
            </span>
            <p className="text-2xl font-bold font-mono text-emerald-500 dark:text-emerald-400 tabular-nums">
              {formatINR(selectedTotals?.availableProfit ?? summary.combinedAvailableProfit)}
            </p>
            <div className="pt-2 text-[11px] text-[var(--muted)] flex items-center justify-between border-t border-[var(--border)] mt-2">
              <span>Husband: {formatINR(selectedBucket ? getStrategySummary(husbandOwner)?.availableProfitForWithdrawal ?? 0 : husbandOwner?.availableProfit ?? 0)}</span>
              <span>Wife: {formatINR(selectedBucket ? getStrategySummary(wifeOwner)?.availableProfitForWithdrawal ?? 0 : wifeOwner?.availableProfit ?? 0)}</span>
            </div>
          </div>

          {/* Combined All-time Profit */}
          <div className="rounded-2xl bg-[var(--card)]/90 backdrop-blur-sm border border-[var(--border)] p-4 space-y-1 shadow-sm card-hover animate-scale-in stagger-3">
            <span className="text-[11px] font-semibold text-[var(--muted)] uppercase tracking-wider block">
              {selectedBucket ? `${selectedBucketTitle} Net Realized P&L` : 'All-Time Net Realized Profit'}
            </span>
            <p
              className={`text-2xl font-bold font-mono tabular-nums ${
                (selectedTotals?.allTimeProfit ?? summary.combinedAllTimeProfit) >= 0
                  ? 'text-emerald-500 dark:text-emerald-400'
                  : 'text-rose-500 dark:text-rose-400'
              }`}
            >
              {(selectedTotals?.allTimeProfit ?? summary.combinedAllTimeProfit) >= 0 ? '+' : ''}
              {formatINR(selectedTotals?.allTimeProfit ?? summary.combinedAllTimeProfit)}
            </p>
            <div className="pt-2 text-[11px] text-[var(--muted)] flex items-center justify-between border-t border-[var(--border)] mt-2">
              <span>Husband: {formatINR(selectedBucket ? getStrategySummary(husbandOwner)?.cumulativeNetRealizedPnl ?? 0 : husbandOwner?.allTimeProfit ?? 0)}</span>
              <span>Wife: {formatINR(selectedBucket ? getStrategySummary(wifeOwner)?.cumulativeNetRealizedPnl ?? 0 : wifeOwner?.allTimeProfit ?? 0)}</span>
            </div>
          </div>
        </div>
      </div>

      {/* ── 2. Individual Account Cards (Husband & Wife) ────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {summary.owners.map((owner, ownerIdx) => {
          const ownerMetrics = portfolioMetrics.owners.find(
            (metrics) => metrics.portfolioOwnerId === owner.portfolioOwnerId
          );
          const strategyMetrics = getStrategyMetrics(ownerMetrics);
          const accountMetrics = selectedBucket
            ? [
                { label: `${selectedBucketTitle} Initial Capital`, value: strategyMetrics?.initialCapital ?? 0, caption: 'Net deposits after capital withdrawals', available: false },
                { label: 'Invested in Open Positions', value: strategyMetrics?.investedAmount ?? 0, caption: 'Entry price × open quantity', available: false },
                { label: 'Unused Capital', value: strategyMetrics?.availableForInvestment ?? 0, caption: 'Strategy current capital − positions', available: true },
                { label: 'Current Capital', value: strategyMetrics?.currentCapital ?? 0, caption: 'Initial capital + realized P&L − profit withdrawals', available: false },
              ]
            : [
                { label: 'Initial Capital', value: ownerMetrics?.totalCapital ?? owner.initialCapital, caption: 'Net deposits after capital withdrawals', available: false },
                { label: 'Invested in Open Positions', value: ownerMetrics?.investedAmount ?? 0, caption: 'Entry price × open quantity', available: false },
                { label: 'Unused Capital', value: ownerMetrics?.availableForInvestment ?? 0, caption: 'Current capital − open positions', available: true },
                { label: 'Current Capital', value: ownerMetrics?.currentCapital ?? owner.initialCapital, caption: 'Initial capital + realized P&L − profit withdrawals', available: false },
              ];
          const strategyCards = ([
            { bucket: 'INTRADAY' as const, metrics: ownerMetrics?.strategyMetrics.intraday, title: 'Intraday (MIS)', note: 'Net P&L is shared 50/50 between both owners.' },
            { bucket: 'SWING' as const, metrics: ownerMetrics?.strategyMetrics.swing, title: 'Swing (CNC)', note: 'Net P&L stays with the trade owner.' },
          ]).filter(({ bucket }) => !selectedBucket || bucket === selectedBucket);
          const availableProfit = selectedBucket ? strategyMetrics?.profitAvailableForWithdrawal ?? 0 : owner.availableProfit;
          const profitWithdrawn = selectedBucket ? strategyMetrics?.profitWithdrawn ?? 0 : owner.profitWithdrawn;
          const allTimeProfit = selectedBucket ? strategyMetrics?.netRealizedPnl ?? 0 : owner.allTimeProfit;
          const ledgerCapital = selectedBucket ? strategyMetrics?.contributedCapital ?? 0 : owner.investedCapital;
          const additionalCapital = selectedBucket ? strategyMetrics?.additionalCapital ?? 0 : owner.additionalCapital;
          const capitalWithdrawn = selectedBucket ? strategyMetrics?.capitalWithdrawn ?? 0 : owner.capitalWithdrawn;
          const isHusband =
            owner.relationshipLabel.toLowerCase().includes('husband') ||
            owner.displayName.toLowerCase().includes('husband') ||
            owner.relationshipLabel.toLowerCase().includes('self');

          return (
            <div
              key={owner.portfolioOwnerId}
              className={`rounded-3xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-sm space-y-4 hover:border-rose-300 dark:hover:border-rose-900/50 card-hover animate-slide-up stagger-${ownerIdx + 1}`}
            >
              {/* Account Header */}
              <div className="flex items-center justify-between pb-3 border-b border-[var(--border)]">
                <div className="flex items-center gap-2.5">
                  <div
                    className={`w-9 h-9 rounded-2xl flex items-center justify-center font-bold text-sm ${
                      isHusband
                        ? 'bg-rose-500/10 text-rose-500'
                        : 'bg-lavender-500/10 text-purple-500 dark:text-purple-400'
                    }`}
                  >
                    <User className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-base font-bold text-[var(--foreground)]">
                      {owner.displayName}{' '}
                      <span className="text-xs font-normal text-[var(--muted)]">
                        ({owner.relationshipLabel})
                      </span>
                    </h4>
                    <p className="text-[11px] text-[var(--muted)]">Individual financial record</p>
                  </div>
                </div>

              </div>

              {/* Individual Metrics Grid */}
              <div className="grid grid-cols-2 gap-3">
                {!selectedBucket && accountMetrics.map((item) => (
                  <div key={item.label} className="min-w-0 rounded-2xl border border-[var(--border)] bg-[var(--background)] p-3.5 space-y-0.5">
                    <span className="block text-[10px] uppercase font-semibold text-[var(--muted)]">{item.label}</span>
                    <span className={`block break-words text-sm font-bold font-mono tabular-nums sm:text-lg ${item.available ? item.value >= 0 ? 'text-emerald-500 dark:text-emerald-400' : 'text-rose-500 dark:text-rose-400' : item.value < 0 ? 'text-rose-500 dark:text-rose-400' : 'text-[var(--foreground)]'}`}>
                      {formatINR(item.value)}
                    </span>
                    <span className="block pt-1 text-[10px] text-[var(--muted)]">{item.caption}</span>
                  </div>
                ))}

                <div className={`col-span-2 grid grid-cols-1 gap-3 ${selectedBucket ? '' : 'sm:grid-cols-2'}`}>
                  {strategyCards.map(({ bucket, metrics, title, note }) => (
                    <section key={bucket} className="rounded-2xl border border-[var(--border)] bg-[var(--background)] p-3.5 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h5 className="text-sm font-bold text-[var(--foreground)]">{title}</h5>
                          <p className="mt-0.5 text-[10px] leading-4 text-[var(--muted)]">{note}</p>
                        </div>
                        {isAdmin && (
                          <div className="flex shrink-0 gap-1">
                            <button
                              type="button"
                              onClick={() => onAddMoney?.(owner.portfolioOwnerId, bucket)}
                              aria-label={`Add funds to ${owner.displayName} ${title}`}
                              className="rounded-lg border border-emerald-500/30 p-2 text-emerald-600 hover:bg-emerald-500/10"
                            >
                              <ArrowUpCircle className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onWithdrawMoney?.(owner.portfolioOwnerId, 'PROFIT', bucket)}
                              aria-label={`Withdraw from ${owner.displayName} ${title}`}
                              className="rounded-lg border border-amber-500/30 p-2 text-amber-600 hover:bg-amber-500/10"
                            >
                              <ArrowDownCircle className="h-4 w-4" />
                            </button>
                          </div>
                        )}
                      </div>
                      <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
                        <div>
                          <dt className="text-[10px] uppercase text-[var(--muted)]">Initial capital</dt>
                          <dd className="mt-0.5 font-mono font-bold tabular-nums text-[var(--foreground)]">{formatINR(metrics?.contributedCapital ?? 0)}</dd>
                        </div>
                        <div>
                          <dt className="text-[10px] uppercase text-[var(--muted)]">Open positions</dt>
                          <dd className="mt-0.5 font-mono font-bold tabular-nums text-[var(--foreground)]">{formatINR(metrics?.investedAmount ?? 0)}</dd>
                        </div>
                        <div>
                          <dt className="text-[10px] uppercase text-[var(--muted)]">Unused capital</dt>
                          <dd className={`mt-0.5 font-mono font-bold tabular-nums ${(metrics?.availableForInvestment ?? 0) >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'}`}>
                            {formatINR(metrics?.availableForInvestment ?? 0)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[10px] uppercase text-[var(--muted)]">Current capital</dt>
                          <dd className="mt-0.5 font-mono font-bold tabular-nums text-[var(--foreground)]">{formatINR(metrics?.currentCapital ?? 0)}</dd>
                        </div>
                        <div className="col-span-2 flex items-center justify-between border-t border-[var(--border)] pt-2">
                          <dt className="text-[10px] uppercase text-[var(--muted)]">Net realized P&amp;L</dt>
                          <dd className={`font-mono font-bold tabular-nums ${(metrics?.netRealizedPnl ?? 0) >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'}`}>
                            {(metrics?.netRealizedPnl ?? 0) >= 0 ? '+' : ''}{formatINR(metrics?.netRealizedPnl ?? 0)}
                          </dd>
                        </div>
                        <div className="col-span-2 flex items-center justify-between">
                          <dt className="text-[10px] uppercase text-[var(--muted)]">Profit available to withdraw</dt>
                          <dd className="font-mono font-semibold tabular-nums text-[var(--foreground)]">{formatINR(metrics?.profitAvailableForWithdrawal ?? 0)}</dd>
                        </div>
                        <div className="col-span-2 flex justify-between border-t border-[var(--border)] pt-2 text-[10px] text-[var(--muted)]">
                          <span>Opening allocation: {formatINR(metrics?.openingCapital ?? 0)}</span>
                          <span>Added: {formatINR(metrics?.additionalCapital ?? 0)}</span>
                        </div>
                      </dl>
                    </section>
                  ))}
                </div>

                {!selectedBucket && <div className="p-3.5 rounded-2xl bg-[var(--background)] border border-[var(--border)] space-y-0.5 col-span-2">
                  <span className="text-[10px] uppercase font-semibold text-[var(--muted)] block">
                    {selectedBucket ? `${selectedBucketTitle} Profit Available for Withdrawal` : 'Available Profit for Withdrawal'}
                  </span>
                  <span className="text-lg font-bold font-mono text-emerald-500 dark:text-emerald-400 tabular-nums">
                    {formatINR(availableProfit)}
                  </span>
                  <span className="text-[10px] text-[var(--muted)] block pt-1">
                    Withdrawn: {formatINR(profitWithdrawn)}
                  </span>
                </div>}

                {!selectedBucket && <div className="p-3.5 rounded-2xl bg-[var(--background)] border border-[var(--border)] space-y-0.5 col-span-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] uppercase font-semibold text-[var(--muted)] block">
                      {selectedBucket ? `${selectedBucketTitle} Net Realized P&L` : 'All-Time Net Realized Profit'}
                    </span>
                    <span
                      className={`text-base font-bold font-mono tabular-nums ${
                        allTimeProfit >= 0
                          ? 'text-emerald-500 dark:text-emerald-400'
                          : 'text-rose-500 dark:text-rose-400'
                      }`}
                    >
                      {allTimeProfit >= 0 ? '+' : ''}
                      {formatINR(allTimeProfit)}
                    </span>
                  </div>
                  <p className="text-[10px] text-[var(--muted)]">
                    Net of closed-trade losses and charges; excludes open P&amp;L
                  </p>
                  <div className="flex items-center justify-between text-[11px] text-[var(--muted)] pt-1 border-t border-[var(--border)] mt-1">
                    <span>Capital in ledger: {formatINR(ledgerCapital)}</span>
                    <span>Additional capital: {formatINR(additionalCapital)}</span>
                    <span>Capital withdrawn: {formatINR(capitalWithdrawn)}</span>
                  </div>
                </div>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
