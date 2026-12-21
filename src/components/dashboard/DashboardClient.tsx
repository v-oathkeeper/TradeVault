'use client';

import React, { useMemo, useState, Suspense } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import { Wallet, Target, Clock, TrendingUp, ArrowRight } from 'lucide-react';
import { KPICard } from '@/components/dashboard/KPICard';
import { RecentTradesList } from '@/components/dashboard/RecentTradesList';
import { ScopeFilterBar } from '@/components/filters/ScopeFilterBar';
import { useUser } from '@/components/providers/UserContext';
import { useCapitalData } from '@/lib/hooks/useCapitalData';
import { useTradesData } from '@/lib/hooks/useTradesData';
import { useScopeFilters } from '@/lib/hooks/useScopeFilters';
import { calculatePortfolioCapitalMetrics } from '@/lib/capital/portfolio-metrics';
import { filterTradesByScope } from '@/lib/filters/trade-filters';
import {
  buildEquityCurve,
  buildMonthlyPnl,
  computeCoreTradeStats,
} from '@/lib/analytics/metrics';
import { formatINR } from '@/lib/utils';
import type { Trade } from '@/types/app';
import { tradeTypeToStrategyBucket } from '@/types/capital';
import type { HouseholdCapitalSummary } from '@/types/capital';

const PortfolioChart = dynamic(
  () => import('@/components/charts/PortfolioChart').then((m) => m.PortfolioChart),
  {
    ssr: false,
    loading: () => (
      <div className="h-[300px] w-full rounded-2xl bg-[var(--card)] border border-[var(--border)] animate-pulse" />
    ),
  }
);

const MonthlyBarChart = dynamic(
  () => import('@/components/charts/MonthlyBarChart').then((m) => m.MonthlyBarChart),
  {
    ssr: false,
    loading: () => (
      <div className="h-[300px] w-full rounded-2xl bg-[var(--card)] border border-[var(--border)] animate-pulse" />
    ),
  }
);

interface DashboardClientProps {
  initialTrades: Trade[];
  capitalSummary?: HouseholdCapitalSummary;
  isAdmin?: boolean;
}

function DashboardContent({
  initialTrades,
  capitalSummary,
}: DashboardClientProps) {
  const { getPersonLabel } = useUser();
  const { ownerId, strategy, range, updateScope } = useScopeFilters();
  const { summary } = useCapitalData(capitalSummary);
  const { trades } = useTradesData(initialTrades);

  const capitalPositions = useMemo(
    () =>
      trades.map((trade) => ({
        portfolioOwnerId: trade.portfolioOwnerId,
        status: trade.status,
        strategyBucket: tradeTypeToStrategyBucket(trade.tradeType),
        entryPrice: trade.entryPrice,
        quantity: trade.quantity,
      })),
    [trades]
  );

  const portfolioMetrics = useMemo(
    () => calculatePortfolioCapitalMetrics(summary?.owners ?? [], capitalPositions),
    [summary?.owners, capitalPositions]
  );

  // One consistent scope across KPIs, charts, and recent activity.
  const scopedTrades = useMemo(
    () => filterTradesByScope(trades, { ownerId, strategy, range }),
    [trades, ownerId, strategy, range]
  );

  const stats = useMemo(() => computeCoreTradeStats(scopedTrades), [scopedTrades]);
  const chartData = useMemo(() => buildEquityCurve(scopedTrades), [scopedTrades]);
  const monthlyData = useMemo(() => buildMonthlyPnl(scopedTrades), [scopedTrades]);

  const openDeployed = useMemo(
    () =>
      scopedTrades
        .filter((t) => t.status === 'OPEN')
        .reduce((sum, t) => sum + t.entryPrice * t.quantity, 0),
    [scopedTrades]
  );

  // Capital totals aligned to the selected owner & strategy.
  const activeCapital = useMemo(() => {
    const owners =
      ownerId === 'combined'
        ? portfolioMetrics.owners
        : portfolioMetrics.owners.filter((o) => o.portfolioOwnerId === ownerId);

    return owners.reduce(
      (acc, owner) => {
        if (strategy === 'INTRADAY') {
          acc.current += owner.strategyMetrics.intraday.currentCapital;
          acc.unused += owner.strategyMetrics.intraday.availableForInvestment;
        } else if (strategy === 'SWING') {
          acc.current += owner.strategyMetrics.swing.currentCapital;
          acc.unused += owner.strategyMetrics.swing.availableForInvestment;
        } else {
          acc.current += owner.currentCapital;
          acc.unused += owner.availableForInvestment;
        }
        return acc;
      },
      { current: 0, unused: 0 }
    );
  }, [portfolioMetrics.owners, ownerId, strategy]);

  const visibleOwners =
    ownerId === 'combined'
      ? portfolioMetrics.owners
      : portfolioMetrics.owners.filter((o) => o.portfolioOwnerId === ownerId);

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-4 sm:p-6 lg:p-8">
      {/* Header + Unified URL Filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-[var(--foreground)]">
            {getPersonLabel(ownerId)} Overview
          </h2>
          <p className="text-xs text-[var(--muted)]">
            Scoped performance, open exposure, and capital balances
          </p>
        </div>

        <ScopeFilterBar
          ownerId={ownerId}
          onOwnerChange={(owner) => updateScope({ owner })}
          strategy={strategy}
          onStrategyChange={(nextStrategy) => updateScope({ strategy: nextStrategy })}
          range={range}
          onRangeChange={(nextRange) => updateScope({ range: nextRange })}
        />
      </div>

      {/* Primary 4-KPI Strip (single source of truth) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KPICard
          title="Net Realized P&L"
          value={stats.netPnl}
          isCurrency
          variant={stats.netPnl > 0 ? 'positive' : stats.netPnl < 0 ? 'negative' : 'neutral'}
          subtitle={`Gross ${formatINR(stats.grossPnl, { showSign: true })} · Fees ${formatINR(stats.totalCharges)}`}
          icon={TrendingUp}
        />
        <KPICard
          title="Win Rate"
          value={`${stats.winRate.toFixed(1)}%`}
          subtitle={`${stats.winCount}W / ${stats.lossCount}L · ${stats.totalClosed} closed`}
          icon={Target}
        />
        <KPICard
          title="Open Exposure"
          value={stats.totalOpen}
          subtitle={`${formatINR(openDeployed)} deployed`}
          icon={Clock}
        />
        <KPICard
          title="Current Capital"
          value={formatINR(activeCapital.current)}
          subtitle={`Unused ${formatINR(activeCapital.unused)}`}
          variant={activeCapital.unused < 0 ? 'negative' : 'default'}
          icon={Wallet}
        />
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <PortfolioChart data={chartData} />
        <MonthlyBarChart data={monthlyData} />
      </div>

      {/* Compact Owner Capital Row */}
      {visibleOwners.length > 0 && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
              Capital by Owner
            </h3>
            <Link
              href="/capital"
              className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-text)] hover:underline"
            >
              <span>Manage ledger</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {visibleOwners.map((owner) => {
              const bucketMetrics =
                strategy === 'INTRADAY'
                  ? owner.strategyMetrics.intraday
                  : strategy === 'SWING'
                  ? owner.strategyMetrics.swing
                  : null;
              const initial = bucketMetrics ? bucketMetrics.initialCapital : owner.totalCapital;
              const current = bucketMetrics ? bucketMetrics.currentCapital : owner.currentCapital;
              const deployed = bucketMetrics ? bucketMetrics.investedAmount : owner.investedAmount;
              const free = bucketMetrics
                ? bucketMetrics.availableForInvestment
                : owner.availableForInvestment;

              return (
                <div
                  key={owner.portfolioOwnerId}
                  className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-[var(--foreground)]">
                      {getPersonLabel(owner.portfolioOwnerId)}
                    </span>
                    <span className="text-[11px] text-[var(--muted)] font-mono">
                      {strategy === 'INTRADAY'
                        ? 'MIS · 50/50 P&L'
                        : strategy === 'SWING'
                        ? 'CNC · Own P&L'
                        : 'Combined'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs font-mono tabular-nums">
                    <div>
                      <span className="block font-sans text-[10px] text-[var(--muted)]">Initial</span>
                      <span className="font-semibold text-[var(--foreground)]">{formatINR(initial)}</span>
                    </div>
                    <div>
                      <span className="block font-sans text-[10px] text-[var(--muted)]">Current</span>
                      <span className="font-semibold text-[var(--foreground)]">{formatINR(current)}</span>
                    </div>
                    <div>
                      <span className="block font-sans text-[10px] text-[var(--muted)]">Deployed</span>
                      <span className="font-semibold text-[var(--foreground)]">{formatINR(deployed)}</span>
                    </div>
                    <div>
                      <span className="block font-sans text-[10px] text-[var(--muted)]">Unused</span>
                      <span className={free < 0 ? 'font-semibold text-rose-500' : 'font-semibold text-emerald-500'}>
                        {formatINR(free)}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Recent Trades */}
      <RecentTradesList trades={scopedTrades} />
    </div>
  );
}

export function DashboardClient(props: DashboardClientProps) {
  return (
    <Suspense fallback={<div className="p-6 text-xs text-[var(--muted)]">Loading overview...</div>}>
      <DashboardContent {...props} />
    </Suspense>
  );
}
