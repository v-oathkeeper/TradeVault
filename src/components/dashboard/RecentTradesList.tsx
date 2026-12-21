'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowRight, History } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { PnlDisplay } from '@/components/ui/PnlDisplay';
import { EmptyState } from '@/components/ui/EmptyState';
import { formatDate, formatINR } from '@/lib/utils';
import { useUser } from '@/components/providers/UserContext';
import type { Trade } from '@/types/app';

interface RecentTradesListProps {
  trades: Trade[];
}

export function RecentTradesList({ trades }: RecentTradesListProps) {
  const { getPersonLabel } = useUser();

  if (!trades || trades.length === 0) {
    return (
      <div className="p-5 rounded-2xl bg-[var(--card)] border border-[var(--border)]">
        <EmptyState
          icon={History}
          title="No trades in this range"
          description="Record a trade or adjust your filters."
          actionHref="/trades/new"
          actionLabel="New Trade"
        />
      </div>
    );
  }

  return (
    <section className="rounded-2xl bg-[var(--card)] border border-[var(--border)] overflow-hidden">
      <div className="flex items-center justify-between px-5 py-3.5 border-b border-[var(--border)]">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
          Recent Activity
        </h3>
        <Link
          href="/trades"
          className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-text)] hover:underline"
        >
          <span>View Journal</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>

      <div className="divide-y divide-[var(--border)]">
        {trades.slice(0, 5).map((trade) => {
          const brokerCode = trade.broker?.code ?? 'KITE';
          const activeStop = trade.currentTrailingSl ?? trade.currentStopLoss ?? trade.initialStopLoss;

          return (
            <Link
              key={trade.id}
              href={`/trades/${trade.id}`}
              className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-[var(--background)]/60 transition-colors"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-semibold font-mono text-sm text-[var(--foreground)] truncate">
                    {trade.symbol}
                  </span>
                  <span className="text-[10px] font-mono text-[var(--muted)]">
                    {trade.tradeType === 'INTRADAY' ? 'MIS' : 'CNC'} · {brokerCode}
                  </span>
                </div>
                <p className="text-[11px] text-[var(--muted)] mt-0.5 font-mono tabular-nums">
                  {getPersonLabel(trade.portfolioOwnerId)} · {trade.quantity} qty · {formatDate(trade.entryAt)}
                </p>
              </div>

              <div className="text-right shrink-0 font-mono tabular-nums">
                {trade.status === 'OPEN' ? (
                  <div className="flex items-center gap-2">
                    {activeStop != null && (
                      <span className="text-[11px] text-rose-500 hidden sm:inline">
                        SL {formatINR(activeStop)}
                      </span>
                    )}
                    <Badge variant="open">OPEN</Badge>
                  </div>
                ) : (
                  <PnlDisplay value={trade.netPnl} size="sm" />
                )}
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
