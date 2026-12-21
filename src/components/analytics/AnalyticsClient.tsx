'use client';

import React, { useMemo, Suspense } from 'react';
import dynamic from 'next/dynamic';
import {
  BarChart3,
  FileBarChart,
  Download,
  Scale,
  Percent,
  TrendingUp,
  TrendingDown,
  Receipt,
  Clock,
  Activity,
} from 'lucide-react';
import { KPICard } from '@/components/dashboard/KPICard';
import { ScopeFilterBar } from '@/components/filters/ScopeFilterBar';
import { PnlDisplay } from '@/components/ui/PnlDisplay';
import { useUser } from '@/components/providers/UserContext';
import { useScopeFilters } from '@/lib/hooks/useScopeFilters';
import { useTradesData } from '@/lib/hooks/useTradesData';
import { filterTradesByScope } from '@/lib/filters/trade-filters';
import {
  buildBrokerComparison,
  buildMonthlyPnl,
  buildStrategyComparison,
  computeCoreTradeStats,
  formatHoldingDuration,
} from '@/lib/analytics/metrics';
import { cn, formatINR } from '@/lib/utils';
import type { Trade } from '@/types/app';

const MonthlyBarChart = dynamic(
  () => import('@/components/charts/MonthlyBarChart').then((mod) => mod.MonthlyBarChart),
  {
    loading: () => (
      <div className="h-[280px] rounded-2xl bg-[var(--card)] border border-[var(--border)] animate-pulse" />
    ),
    ssr: false,
  }
);

const WeeklyReportClient = dynamic(
  () => import('@/components/reports/WeeklyReportClient').then((mod) => mod.WeeklyReportClient),
  {
    loading: () => (
      <div className="h-64 rounded-2xl bg-[var(--card)] border border-[var(--border)] animate-pulse" />
    ),
    ssr: false,
  }
);

const ExportClient = dynamic(
  () => import('@/components/exports/ExportClient').then((mod) => mod.ExportClient),
  {
    loading: () => (
      <div className="h-48 rounded-2xl bg-[var(--card)] border border-[var(--border)] animate-pulse" />
    ),
    ssr: false,
  }
);

interface AnalyticsClientProps {
  initialTrades: Trade[];
  reportPersons?: { id: string; label: string }[];
  isAdmin?: boolean;
  userRole?: string;
}

const REPORT_BROKERS = [
  { code: 'ALL' as const, name: 'All Brokers' },
  { code: 'ZERODHA' as const, name: 'Zerodha Kite' },
  { code: 'SHOONYA' as const, name: 'Shoonya by Finvasia' },
];

function AnalyticsContent({
  initialTrades,
  reportPersons = [],
  isAdmin: isAdminProp,
  userRole: userRoleProp,
}: AnalyticsClientProps) {
  const { persons, getPersonLabel, isAdmin: isAdminCtx, role } = useUser();
  const { ownerId, strategy, range, tab, updateScope } = useScopeFilters();
  const { trades } = useTradesData(initialTrades);

  const isAdmin = isAdminProp ?? isAdminCtx;
  const userRole = userRoleProp ?? role;
  const activeTab =
    tab === 'weekly' && isAdmin ? 'weekly' : tab === 'exports' && isAdmin ? 'exports' : 'performance';

  const scopedTrades = useMemo(
    () => filterTradesByScope(trades, { ownerId, strategy, range }),
    [trades, ownerId, strategy, range]
  );

  const closedTrades = useMemo(
    () => scopedTrades.filter((t) => t.status === 'CLOSED'),
    [scopedTrades]
  );

  const stats = useMemo(() => computeCoreTradeStats(scopedTrades), [scopedTrades]);
  const brokerStats = useMemo(() => buildBrokerComparison(closedTrades), [closedTrades]);
  const strategyStats = useMemo(() => buildStrategyComparison(closedTrades), [closedTrades]);
  const monthlyData = useMemo(() => buildMonthlyPnl(scopedTrades), [scopedTrades]);

  const ownerComparison = useMemo(() => {
    const byRangeAndStrategy = filterTradesByScope(trades, {
      ownerId: 'combined',
      strategy,
      range,
    }).filter((t) => t.status === 'CLOSED');

    return persons.map((person) => {
      const list = byRangeAndStrategy.filter((t) => t.portfolioOwnerId === person.id);
      const net = list.reduce((sum, t) => sum + (t.netPnl ?? 0), 0);
      const charges = list.reduce((sum, t) => sum + (t.totalCharges ?? 0), 0);
      const wins = list.filter((t) => (t.netPnl ?? 0) > 0).length;
      const losses = list.filter((t) => (t.netPnl ?? 0) < 0).length;
      const resolved = wins + losses;
      return {
        id: person.id,
        label: getPersonLabel(person.id),
        trades: list.length,
        net,
        charges,
        winRate: resolved > 0 ? (wins / resolved) * 100 : 0,
      };
    });
  }, [trades, persons, strategy, range, getPersonLabel]);

  const tabs = [
    { id: 'performance', label: 'Performance', icon: BarChart3 },
    ...(isAdmin
      ? [
          { id: 'weekly', label: 'Weekly Reports', icon: FileBarChart },
          { id: 'exports', label: 'Exports', icon: Download },
        ]
      : []),
  ];

  return (
    <div className="w-full min-w-0 overflow-x-clip p-4 sm:p-6 lg:p-8 space-y-4 sm:space-y-5 max-w-7xl mx-auto">
      {/* Tabs + Header */}
      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex w-full min-w-0 max-w-full sm:w-fit items-center overflow-x-auto overscroll-x-contain p-0.5 rounded-xl border border-[var(--border)] bg-[var(--card)] text-xs">
          {tabs.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => updateScope({ tab: id })}
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg font-medium transition-colors whitespace-nowrap',
                activeTab === id
                  ? 'bg-[var(--background)] text-[var(--foreground)] font-semibold'
                  : 'text-[var(--muted)] hover:text-[var(--foreground)]'
              )}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {activeTab === 'performance' && (
          <ScopeFilterBar
            ownerId={ownerId}
            onOwnerChange={(owner) => updateScope({ owner })}
            strategy={strategy}
            onStrategyChange={(nextStrategy) => updateScope({ strategy: nextStrategy })}
            range={range}
            onRangeChange={(nextRange) => updateScope({ range: nextRange })}
          />
        )}
      </div>

      {activeTab === 'weekly' && isAdmin ? (
        <WeeklyReportClient
          isAdmin={isAdmin}
          userRole={userRole}
          persons={
            reportPersons.length > 0
              ? reportPersons
              : persons.map((p) => ({
                  id: p.id,
                  label: `${p.displayName} (${p.relationshipLabel || 'Member'})`,
                }))
          }
          brokers={REPORT_BROKERS}
        />
      ) : activeTab === 'exports' && isAdmin ? (
        <ExportClient />
      ) : (
        <div className="space-y-5">
          {/* Core Metrics Grid */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <KPICard
              title="Profit Factor"
              value={stats.profitFactor != null ? stats.profitFactor.toFixed(2) : '∞'}
              subtitle={`Expectancy ${formatINR(stats.expectancy, { showSign: true })}`}
              icon={Scale}
            />
            <KPICard
              title="Win Rate"
              value={`${stats.winRate.toFixed(1)}%`}
              subtitle={`${stats.winCount}W / ${stats.lossCount}L`}
              icon={Percent}
            />
            <KPICard
              title="Charge Drag"
              value={stats.chargeDragPct != null ? `${stats.chargeDragPct.toFixed(1)}%` : '—'}
              subtitle={`Fees ${formatINR(stats.totalCharges)}`}
              variant="neutral"
              icon={Receipt}
            />
            <KPICard
              title="Max Drawdown"
              value={formatINR(stats.maxDrawdown)}
              subtitle={`Avg hold ${formatHoldingDuration(stats.avgHoldingMinutes)}`}
              variant={stats.maxDrawdown > 0 ? 'negative' : 'neutral'}
              icon={Activity}
            />
          </div>

          {/* Secondary Win/Loss Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <KPICard
              title="Average Win"
              value={stats.avgWin}
              isCurrency
              variant="positive"
              icon={TrendingUp}
            />
            <KPICard
              title="Average Loss"
              value={stats.avgLoss > 0 ? -stats.avgLoss : 0}
              isCurrency
              variant={stats.avgLoss > 0 ? 'negative' : 'neutral'}
              icon={TrendingDown}
            />
            <KPICard
              title="Avg Holding"
              value={formatHoldingDuration(stats.avgHoldingMinutes)}
              subtitle={`${stats.totalClosed} closed trades`}
              icon={Clock}
              className="col-span-2 sm:col-span-1"
            />
          </div>

          {/* Monthly Chart */}
          <MonthlyBarChart data={monthlyData} />

          {/* Clean Comparison Tables */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* By Owner */}
            <section className="p-4 rounded-2xl bg-[var(--card)] border border-[var(--border)] space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
                By Owner
              </h3>
              <div className="divide-y divide-[var(--border)] text-xs font-mono tabular-nums">
                {ownerComparison.map((p) => (
                  <div key={p.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div>
                      <span className="font-sans font-semibold text-[var(--foreground)] block">
                        {p.label}
                      </span>
                      <span className="text-[10px] text-[var(--muted)]">
                        {p.trades} trades · {p.winRate.toFixed(0)}% WR
                      </span>
                    </div>
                    <PnlDisplay value={p.net} size="sm" />
                  </div>
                ))}
              </div>
            </section>

            {/* By Broker */}
            <section className="p-4 rounded-2xl bg-[var(--card)] border border-[var(--border)] space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
                By Broker
              </h3>
              <div className="divide-y divide-[var(--border)] text-xs font-mono tabular-nums">
                {brokerStats.map((b) => (
                  <div key={b.code} className="py-2.5 flex items-center justify-between gap-2">
                    <div>
                      <span className="font-sans font-semibold text-[var(--foreground)] block">
                        {b.name}
                      </span>
                      <span className="text-[10px] text-[var(--muted)]">
                        {b.trades} trades · Fees {formatINR(b.charges)}
                        {b.chargeDragPct != null ? ` (${b.chargeDragPct.toFixed(1)}%)` : ''}
                      </span>
                    </div>
                    <PnlDisplay value={b.net} size="sm" />
                  </div>
                ))}
              </div>
            </section>

            {/* By Strategy */}
            <section className="p-4 rounded-2xl bg-[var(--card)] border border-[var(--border)] space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
                By Strategy
              </h3>
              <div className="divide-y divide-[var(--border)] text-xs font-mono tabular-nums">
                {strategyStats.map((s) => (
                  <div key={s.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div>
                      <span className="font-sans font-semibold text-[var(--foreground)] block">
                        {s.label}
                      </span>
                      <span className="text-[10px] text-[var(--muted)]">
                        {s.trades} trades · {s.winRate.toFixed(0)}% WR · Fees {formatINR(s.charges)}
                      </span>
                    </div>
                    <PnlDisplay value={s.net} size="sm" />
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}

export function AnalyticsClient(props: AnalyticsClientProps) {
  return (
    <Suspense fallback={<div className="p-6 text-xs text-[var(--muted)]">Loading analytics...</div>}>
      <AnalyticsContent {...props} />
    </Suspense>
  );
}
