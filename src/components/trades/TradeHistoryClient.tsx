'use client';

import React, { useState, useMemo, useDeferredValue, Suspense } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Search,
  Plus,
  History,
  Trash2,
  Edit2,
  Eye,
  UploadCloud,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { TradeCard } from '@/components/trades/TradeCard';
import { Badge } from '@/components/ui/Badge';
import { PnlDisplay } from '@/components/ui/PnlDisplay';
import { EmptyState } from '@/components/ui/EmptyState';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { ScopeFilterBar } from '@/components/filters/ScopeFilterBar';
import { useUser } from '@/components/providers/UserContext';
import { useImportModal } from '@/components/providers/ImportModalProvider';
import { useScopeFilters } from '@/lib/hooks/useScopeFilters';
import { useTradesData } from '@/lib/hooks/useTradesData';
import { filterTradesByScope } from '@/lib/filters/trade-filters';
import { formatDate, formatINR, cn } from '@/lib/utils';
import { toast } from 'sonner';
import type { Trade } from '@/types/app';

interface TradeHistoryClientProps {
  initialTrades: Trade[];
}

function TradeHistoryContent({ initialTrades }: TradeHistoryClientProps) {
  const router = useRouter();
  const { getPersonLabel, isAdmin } = useUser();
  const { openImportModal } = useImportModal();
  const { ownerId, strategy, range, updateScope } = useScopeFilters();
  const { trades, invalidateTrades } = useTradesData(initialTrades);

  // Derive visible trades from shared cache so tab switches and mutations stay instant.
  const [deletedIds, setDeletedIds] = useState<Set<string>>(() => new Set());
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearch = useDeferredValue(searchQuery);
  const [selectedBroker, setSelectedBroker] = useState('all');
  const [selectedStatus, setSelectedStatus] = useState('all');
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const PAGE_SIZE = 25;
  const [currentPage, setCurrentPage] = useState(1);

  const filteredTrades = useMemo(() => {
    const alive = trades.filter((t) => !deletedIds.has(t.id));
    const scoped = filterTradesByScope(alive, { ownerId, strategy, range });
    const query = deferredSearch.trim().toLowerCase();

    return scoped.filter((trade) => {
      if (query && !trade.symbol.toLowerCase().includes(query)) return false;
      if (selectedBroker !== 'all' && trade.broker?.code !== selectedBroker) return false;
      if (selectedStatus !== 'all' && trade.status !== selectedStatus) return false;
      return true;
    });
  }, [trades, deletedIds, ownerId, strategy, range, deferredSearch, selectedBroker, selectedStatus]);

  const totalPages = Math.max(1, Math.ceil(filteredTrades.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedTrades = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredTrades.slice(start, start + PAGE_SIZE);
  }, [filteredTrades, safePage]);

  const handleDeleteTrade = async () => {
    if (!deleteTargetId) return;
    setIsDeleting(true);
    try {
      const res = await fetch(`/api/trades/${deleteTargetId}`, { method: 'DELETE' });
      if (!res.ok) {
        const json = await res.json();
        throw new Error(json.error || 'Failed to delete trade');
      }
      setDeletedIds((prev) => {
        const next = new Set(prev);
        next.add(deleteTargetId);
        return next;
      });
      invalidateTrades(deleteTargetId);
      router.refresh();
      toast.success('Trade deleted');
    } catch (err) {
      toast.error('Could not delete trade', {
        description: err instanceof Error ? err.message : 'Unknown error',
      });
    } finally {
      setIsDeleting(false);
      setDeleteTargetId(null);
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-4 max-w-7xl mx-auto">
      {/* Header + Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <ScopeFilterBar
          ownerId={ownerId}
          onOwnerChange={(owner) => {
            updateScope({ owner });
            setCurrentPage(1);
          }}
          strategy={strategy}
          onStrategyChange={(nextStrategy) => {
            updateScope({ strategy: nextStrategy });
            setCurrentPage(1);
          }}
          range={range}
          onRangeChange={(nextRange) => {
            updateScope({ range: nextRange });
            setCurrentPage(1);
          }}
        />

        {isAdmin && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => openImportModal()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--card)] hover:bg-[var(--accent-soft)] text-xs font-medium"
            >
              <UploadCloud className="w-3.5 h-3.5 text-[var(--accent-text)]" />
              Import JSON
            </button>
            <Link
              href="/trades/new"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--primary)] hover:opacity-90 text-white text-xs font-semibold"
            >
              <Plus className="w-3.5 h-3.5" />
              New Trade
            </Link>
          </div>
        )}
      </div>

      {/* Compact Secondary Search/Filter Bar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[180px] max-w-xs">
          <Search className="w-3.5 h-3.5 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search symbol..."
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setCurrentPage(1);
            }}
            className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-[var(--card)] border border-[var(--border)] text-xs font-mono uppercase focus:outline-none focus:border-[var(--primary)]"
          />
        </div>

        <select
          value={selectedBroker}
          onChange={(e) => {
            setSelectedBroker(e.target.value);
            setCurrentPage(1);
          }}
          aria-label="Filter by broker"
          className="px-2.5 py-1.5 rounded-xl bg-[var(--card)] border border-[var(--border)] text-xs"
        >
          <option value="all">All Brokers</option>
          <option value="KITE">Zerodha</option>
          <option value="SHOONYA">Shoonya</option>
        </select>

        <select
          value={selectedStatus}
          onChange={(e) => {
            setSelectedStatus(e.target.value);
            setCurrentPage(1);
          }}
          aria-label="Filter by status"
          className="px-2.5 py-1.5 rounded-xl bg-[var(--card)] border border-[var(--border)] text-xs"
        >
          <option value="all">All Status</option>
          <option value="CLOSED">Closed</option>
          <option value="OPEN">Open</option>
        </select>

        <span className="ml-auto text-[11px] text-[var(--muted)] font-mono tabular-nums">
          {filteredTrades.length} trade{filteredTrades.length !== 1 ? 's' : ''}
        </span>
      </div>

      {filteredTrades.length === 0 ? (
        <EmptyState
          icon={History}
          title="No trades match filters"
          description="Adjust your filters or add a trade."
          actionHref={isAdmin ? '/trades/new' : undefined}
          actionLabel={isAdmin ? 'New Trade' : undefined}
        />
      ) : (
        <>
          {/* Mobile Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 lg:hidden">
            {paginatedTrades.map((trade) => (
              <TradeCard
                key={trade.id}
                trade={trade}
                onDelete={(id) => setDeleteTargetId(id)}
              />
            ))}
          </div>

          {/* Desktop Table */}
          <div className="hidden lg:block overflow-x-auto rounded-2xl border border-[var(--border)] bg-[var(--card)]">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--border)] text-[10px] text-[var(--muted)] uppercase font-medium tracking-wider">
                  <th className="py-2.5 px-4">Date</th>
                  <th className="py-2.5 px-3">Symbol</th>
                  <th className="py-2.5 px-3">Owner</th>
                  <th className="py-2.5 px-3">Type</th>
                  <th className="py-2.5 px-3 text-right">Qty</th>
                  <th className="py-2.5 px-3 text-right">Entry</th>
                  <th className="py-2.5 px-3 text-right">Exit</th>
                  <th className="py-2.5 px-3 text-right">Charges</th>
                  <th className="py-2.5 px-3 text-right">Net P&amp;L</th>
                  <th className="py-2.5 px-3 text-center">Status</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)] font-mono tabular-nums">
                {paginatedTrades.map((trade) => {
                  const brokerCode = trade.broker?.code ?? 'KITE';
                  return (
                    <tr key={trade.id} className="hover:bg-[var(--background)]/60 transition-colors">
                      <td className="py-2.5 px-4 text-[11px] text-[var(--muted)] whitespace-nowrap">
                        {formatDate(trade.entryAt)}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-[var(--foreground)] whitespace-nowrap">
                        <span>{trade.symbol}</span>
                        <span
                          className={cn(
                            'ml-1.5 text-[10px] font-medium',
                            trade.direction === 'LONG' ? 'text-emerald-500' : 'text-rose-500'
                          )}
                        >
                          {trade.direction === 'LONG' ? 'L' : 'S'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-sans text-[var(--foreground)] whitespace-nowrap">
                        {getPersonLabel(trade.portfolioOwnerId)}
                      </td>
                      <td className="py-2.5 px-3 text-[11px] text-[var(--muted)] whitespace-nowrap">
                        {trade.tradeType === 'INTRADAY' ? 'MIS' : 'CNC'} · {brokerCode}
                      </td>
                      <td className="py-2.5 px-3 text-right">{trade.quantity}</td>
                      <td className="py-2.5 px-3 text-right">{formatINR(trade.entryPrice)}</td>
                      <td className="py-2.5 px-3 text-right text-[var(--muted)]">
                        {trade.exitPrice ? formatINR(trade.exitPrice) : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right text-amber-500">
                        {formatINR(trade.totalCharges)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-semibold">
                        {trade.netPnl != null ? <PnlDisplay value={trade.netPnl} size="sm" /> : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <Badge variant={trade.status === 'OPEN' ? 'open' : 'closed'}>
                          {trade.status}
                        </Badge>
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="flex items-center justify-end gap-1">
                          <Link
                            href={`/trades/${trade.id}`}
                            className="p-1.5 rounded-lg text-[var(--muted)] hover:text-[var(--foreground)]"
                            title="View"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </Link>
                          {isAdmin && (
                            <>
                              <Link
                                href={`/trades/${trade.id}/edit`}
                                className="p-1.5 rounded-lg text-[var(--muted)] hover:text-[var(--foreground)]"
                                title="Edit"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </Link>
                              <button
                                type="button"
                                onClick={() => setDeleteTargetId(trade.id)}
                                className="p-1.5 rounded-lg text-[var(--muted)] hover:text-rose-500"
                                title="Delete"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {filteredTrades.length > PAGE_SIZE && (
            <div className="flex items-center justify-between px-4 py-2.5 rounded-xl bg-[var(--card)] border border-[var(--border)] text-xs text-[var(--muted)]">
              <span className="font-mono tabular-nums">
                {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filteredTrades.length)} of {filteredTrades.length}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setCurrentPage(Math.max(1, safePage - 1))}
                  disabled={safePage === 1}
                  className="p-1.5 rounded-lg border border-[var(--border)] disabled:opacity-40"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="font-mono text-[var(--foreground)] px-1">
                  {safePage}/{totalPages}
                </span>
                <button
                  type="button"
                  onClick={() => setCurrentPage(Math.min(totalPages, safePage + 1))}
                  disabled={safePage === totalPages}
                  className="p-1.5 rounded-lg border border-[var(--border)] disabled:opacity-40"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </>
      )}

      <ConfirmDialog
        open={Boolean(deleteTargetId)}
        onOpenChange={(open) => !open && setDeleteTargetId(null)}
        title="Delete Trade"
        description="Permanently remove this trade record from your journal?"
        confirmLabel="Delete"
        isDestructive
        isLoading={isDeleting}
        onConfirm={handleDeleteTrade}
      />
    </div>
  );
}

export function TradeHistoryClient(props: TradeHistoryClientProps) {
  return (
    <Suspense fallback={<div className="p-6 text-xs text-[var(--muted)]">Loading journal...</div>}>
      <TradeHistoryContent {...props} />
    </Suspense>
  );
}
