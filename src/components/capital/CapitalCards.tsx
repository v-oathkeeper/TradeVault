'use client';

import React from 'react';
import { ChevronDown } from 'lucide-react';
import { formatINR } from '@/lib/utils';
import { useUser } from '@/components/providers/UserContext';
import { Decimal, roundToINR, toDecimal } from '@/lib/calculations/decimal-utils';
import type { CapitalStrategyView, HouseholdCapitalSummary } from '@/types/capital';
import {
  calculatePortfolioCapitalMetrics,
  type OpenPositionInvestment,
} from '@/lib/capital/portfolio-metrics';

interface CapitalCardsProps {
  summary: HouseholdCapitalSummary;
  openPositions: OpenPositionInvestment[];
  strategyView: CapitalStrategyView;
}

export function CapitalCards({
  summary,
  openPositions,
  strategyView,
}: CapitalCardsProps) {
  const { getPersonLabel } = useUser();
  const portfolioMetrics = calculatePortfolioCapitalMetrics(summary.owners, openPositions);
  const selectedBucket = strategyView === 'COMBINED' ? undefined : strategyView;

  const sumMoney = (amounts: number[]) =>
    roundToINR(
      amounts.reduce((sum, amount) => sum.plus(toDecimal(amount)), new Decimal(0))
    ).toNumber();

  const combinedInitial = selectedBucket
    ? sumMoney(
        portfolioMetrics.owners.map((o) =>
          selectedBucket === 'INTRADAY'
            ? o.strategyMetrics.intraday.initialCapital
            : o.strategyMetrics.swing.initialCapital
        )
      )
    : portfolioMetrics.combined.totalCapital;

  const combinedProfitAvailable = selectedBucket
    ? sumMoney(
        summary.owners.map((o) =>
          selectedBucket === 'INTRADAY'
            ? o.intraday.availableProfitForWithdrawal
            : o.swing.availableProfitForWithdrawal
        )
      )
    : summary.combinedAvailableProfit;

  const combinedRealized = selectedBucket
    ? sumMoney(
        summary.owners.map((o) =>
          selectedBucket === 'INTRADAY'
            ? o.intraday.cumulativeNetRealizedPnl
            : o.swing.cumulativeNetRealizedPnl
        )
      )
    : summary.combinedAllTimeProfit;

  return (
    <div className="space-y-4">
      {/* Combined 3-Number Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4 space-y-1">
          <span className="text-[11px] font-medium uppercase tracking-wider text-[var(--muted)]">
            {selectedBucket === 'INTRADAY'
              ? 'Intraday Initial'
              : selectedBucket === 'SWING'
              ? 'Swing Initial'
              : 'Combined Initial'}
          </span>
          <p className="text-2xl font-semibold font-mono tabular-nums text-[var(--foreground)]">
            {formatINR(combinedInitial)}
          </p>
        </div>

        <div className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4 space-y-1">
          <span className="text-[11px] font-medium uppercase tracking-wider text-[var(--muted)]">
            Withdrawable Profit
          </span>
          <p className="text-2xl font-semibold font-mono tabular-nums text-[var(--positive)]">
            {formatINR(combinedProfitAvailable)}
          </p>
        </div>

        <div className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4 space-y-1">
          <span className="text-[11px] font-medium uppercase tracking-wider text-[var(--muted)]">
            Realized Net P&amp;L
          </span>
          <p
            className={`text-2xl font-semibold font-mono tabular-nums ${
              combinedRealized >= 0 ? 'text-[var(--positive)]' : 'text-[var(--negative)]'
            }`}
          >
            {formatINR(combinedRealized, { showSign: true })}
          </p>
        </div>
      </div>

      {/* Per-Owner Minimal Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {summary.owners.map((owner) => {
          const metrics = portfolioMetrics.owners.find(
            (m) => m.portfolioOwnerId === owner.portfolioOwnerId
          );
          const sm = selectedBucket
            ? selectedBucket === 'INTRADAY'
              ? metrics?.strategyMetrics.intraday
              : metrics?.strategyMetrics.swing
            : null;

          const initial = sm ? sm.initialCapital : metrics?.totalCapital ?? owner.initialCapital;
          const current = sm ? sm.currentCapital : metrics?.currentCapital ?? owner.initialCapital;
          const deployed = sm ? sm.investedAmount : metrics?.investedAmount ?? 0;
          const unused = sm ? sm.availableForInvestment : metrics?.availableForInvestment ?? 0;
          const realized = sm ? sm.netRealizedPnl : owner.allTimeProfit;
          const profitAvailable = sm ? sm.profitAvailableForWithdrawal : owner.availableProfit;
          const opening = sm ? sm.openingCapital : owner.initialCapital;
          const added = sm ? sm.additionalCapital : owner.additionalCapital;
          const capWithdrawn = sm ? sm.capitalWithdrawn : owner.capitalWithdrawn;
          const profWithdrawn = sm ? sm.profitWithdrawn : owner.profitWithdrawn;

          const ownerLabel = getPersonLabel(owner.portfolioOwnerId);
          const subRows = [
            {
              label: 'Intraday (MIS)',
              note: '50/50 P&L',
              data: metrics?.strategyMetrics.intraday,
            },
            {
              label: 'Swing (CNC)',
              note: 'Own P&L',
              data: metrics?.strategyMetrics.swing,
            },
          ].filter((r) => !selectedBucket || r.label.startsWith(selectedBucket === 'INTRADAY' ? 'Intraday' : 'Swing'));

          return (
            <article
              key={owner.portfolioOwnerId}
              className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[var(--foreground)]">
                    {ownerLabel}{' '}
                    <span className="font-normal text-[var(--muted)]">
                      · {owner.relationshipLabel}
                    </span>
                  </h3>
                </div>
                <span
                  className={`font-mono text-sm font-semibold tabular-nums ${
                    realized >= 0 ? 'text-[var(--positive)]' : 'text-[var(--negative)]'
                  }`}
                >
                  {formatINR(realized, { showSign: true })}
                </span>
              </div>

              {/* 4 Key Figures */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono tabular-nums">
                <div>
                  <span className="block font-sans text-[10px] uppercase tracking-wider text-[var(--muted)]">
                    Initial
                  </span>
                  <span className="text-sm font-semibold text-[var(--foreground)]">
                    {formatINR(initial)}
                  </span>
                </div>
                <div>
                  <span className="block font-sans text-[10px] uppercase tracking-wider text-[var(--muted)]">
                    Current
                  </span>
                  <span className="text-sm font-semibold text-[var(--foreground)]">
                    {formatINR(current)}
                  </span>
                </div>
                <div>
                  <span className="block font-sans text-[10px] uppercase tracking-wider text-[var(--muted)]">
                    Deployed
                  </span>
                  <span className="text-sm font-semibold text-[var(--foreground)]">
                    {formatINR(deployed)}
                  </span>
                </div>
                <div>
                  <span className="block font-sans text-[10px] uppercase tracking-wider text-[var(--muted)]">
                    Unused
                  </span>
                  <span
                    className={`text-sm font-semibold ${
                      unused < 0 ? 'text-[var(--negative)]' : 'text-[var(--positive)]'
                    }`}
                  >
                    {formatINR(unused)}
                  </span>
                </div>
              </div>

              {/* Compact Strategy Table */}
              {!selectedBucket && (
                <div className="border-t border-[var(--border)] pt-3 space-y-2 text-xs font-mono tabular-nums">
                  {subRows.map((row) => (
                    <div
                      key={row.label}
                      className="flex flex-wrap items-center justify-between gap-2"
                    >
                      <span className="font-sans text-[var(--foreground)] font-medium">
                        {row.label}{' '}
                        <span className="text-[10px] text-[var(--muted)] font-normal">
                          ({row.note})
                        </span>
                      </span>
                      <div className="flex items-center gap-3 text-[11px]">
                        <span className="text-[var(--muted)]">
                          Free {formatINR(row.data?.availableForInvestment ?? 0)}
                        </span>
                        <span
                          className={
                            (row.data?.netRealizedPnl ?? 0) >= 0
                              ? 'text-[var(--positive)] font-semibold'
                              : 'text-[var(--negative)] font-semibold'
                          }
                        >
                          {formatINR(row.data?.netRealizedPnl ?? 0, { showSign: true })}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Progressive Disclosure: Full Ledger Breakdown */}
              <details className="border-t border-[var(--border)] pt-2.5 group">
                <summary className="flex cursor-pointer list-none items-center justify-between text-[11px] font-medium text-[var(--muted)] hover:text-[var(--foreground)]">
                  <span>Ledger details</span>
                  <ChevronDown className="w-3.5 h-3.5 transition-transform group-open:rotate-180" />
                </summary>
                <dl className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-1.5 text-[11px] font-mono tabular-nums">
                  <div className="flex justify-between">
                    <dt className="font-sans text-[var(--muted)]">Opening</dt>
                    <dd>{formatINR(opening)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="font-sans text-[var(--muted)]">Added</dt>
                    <dd>{formatINR(added)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="font-sans text-[var(--muted)]">Cap. Withdrawn</dt>
                    <dd>{formatINR(capWithdrawn)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="font-sans text-[var(--muted)]">Prof. Withdrawn</dt>
                    <dd>{formatINR(profWithdrawn)}</dd>
                  </div>
                  <div className="flex justify-between col-span-2 pt-1 border-t border-[var(--border)]">
                    <dt className="font-sans text-[var(--muted)]">Profit Available</dt>
                    <dd className="font-semibold text-[var(--positive)]">
                      {formatINR(profitAvailable)}
                    </dd>
                  </div>
                </dl>
              </details>
            </article>
          );
        })}
      </div>
    </div>
  );
}
