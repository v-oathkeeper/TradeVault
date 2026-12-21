'use client';

import React, { useState, useMemo, useCallback, Suspense } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Clock,
  CheckCircle,
  Copy,
  Check,
  TrendingDown,
  Shield,
  Sparkles,
  ArrowRight,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { ClosePositionModal } from '@/components/positions/ClosePositionModal';
import { ScopeFilterBar } from '@/components/filters/ScopeFilterBar';
import { useUser } from '@/components/providers/UserContext';
import { useImportModal } from '@/components/providers/ImportModalProvider';
import { useScopeFilters } from '@/lib/hooks/useScopeFilters';
import { useTradesData } from '@/lib/hooks/useTradesData';
import { filterTradesByScope } from '@/lib/filters/trade-filters';
import {
  computeTargetRMultiple,
  formatMilestoneSllCopyText,
} from '@/lib/trades/normalize-trade';
import { formatINR, formatDate, cn } from '@/lib/utils';
import type { Trade } from '@/types/app';

interface PositionsClientProps {
  initialTrades: Trade[];
}

export interface PositionMilestoneView {
  label: 'M1' | 'M2' | 'M3';
  slLabel: 'SL1' | 'SL2' | 'SL3';
  target: number | null;
  trigger: number | null;
  limit: number | null;
  status: string;
}

/** Builds normalized M1/M2/M3 display rows with SL trigger and limit values. */
export function buildOpenPositionMilestones(pos: Trade): PositionMilestoneView[] {
  const pick = (a: number | null | undefined, b: number | null | undefined): number | null =>
    a != null ? a : b != null ? b : null;

  const m1Sl = pick(pos.milestone1TrailingSl, pos.milestone1_trailing_sl);
  const m2Sl = pick(pos.milestone2TrailingSl, pos.milestone2_trailing_sl);
  const m3Sl = pick(pos.milestone3TrailingSl, pos.milestone3_trailing_sl);

  return [
    {
      label: 'M1',
      slLabel: 'SL1',
      target: pick(pos.milestone1Target, pos.milestone1_target),
      trigger: pick(pos.milestone1TrailingSlTrigger, pos.milestone1_trailing_sl_trigger) ?? m1Sl,
      limit: pick(pos.milestone1TrailingSlLimit, pos.milestone1_trailing_sl_limit),
      status: pos.milestone1Status ?? pos.milestone1_status ?? 'PENDING',
    },
    {
      label: 'M2',
      slLabel: 'SL2',
      target: pick(pos.milestone2Target, pos.milestone2_target),
      trigger: pick(pos.milestone2TrailingSlTrigger, pos.milestone2_trailing_sl_trigger) ?? m2Sl,
      limit: pick(pos.milestone2TrailingSlLimit, pos.milestone2_trailing_sl_limit),
      status: pos.milestone2Status ?? pos.milestone2_status ?? 'PENDING',
    },
    {
      label: 'M3',
      slLabel: 'SL3',
      target: pick(pos.milestone3Target, pos.milestone3_target),
      trigger: pick(pos.milestone3TrailingSlTrigger, pos.milestone3_trailing_sl_trigger) ?? m3Sl,
      limit: pick(pos.milestone3TrailingSlLimit, pos.milestone3_trailing_sl_limit),
      status: pos.milestone3Status ?? pos.milestone3_status ?? 'PENDING',
    },
  ];
}

function PositionsContent({ initialTrades }: PositionsClientProps) {
  const router = useRouter();
  const { getPersonLabel, isAdmin } = useUser();
  const { openImportModal } = useImportModal();
  const { ownerId, strategy, updateScope } = useScopeFilters();
  const { trades, invalidateTrades } = useTradesData(initialTrades);

  // Derive visible trades without mirroring props in useEffect (zero cascading renders).
  const [closedIds, setClosedIds] = useState<Set<string>>(() => new Set());
  const [stopOverrides, setStopOverrides] = useState<Record<string, number>>({});
  const [activeClosingTrade, setActiveClosingTrade] = useState<Trade | null>(null);
  const [trailTarget, setTrailTarget] = useState<Trade | null>(null);
  const [trailValue, setTrailValue] = useState('');
  const [trailNote, setTrailNote] = useState('');
  const [isUpdatingTrail, setIsUpdatingTrail] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleTradeClosed = useCallback((tradeId: string) => {
    setClosedIds((prev) => {
      const next = new Set(prev);
      next.add(tradeId);
      return next;
    });
  }, []);

  const handleRollback = useCallback((tradeToRestore: Trade) => {
    setClosedIds((prev) => {
      const next = new Set(prev);
      next.delete(tradeToRestore.id);
      return next;
    });
  }, []);

  const openPositions = useMemo(() => {
    const stillOpen = trades.filter(
      (t) => t.status === 'OPEN' && !closedIds.has(t.id)
    );
    return filterTradesByScope(stillOpen, { ownerId, strategy, range: 'all' });
  }, [trades, closedIds, ownerId, strategy]);

  const totalInvested = useMemo(
    () => openPositions.reduce((sum, p) => sum + Number(p.entryPrice) * p.quantity, 0),
    [openPositions]
  );

  const totalRiskAtStake = useMemo(
    () => openPositions.reduce((sum, p) => sum + (p.initialRiskRupees ?? 0), 0),
    [openPositions]
  );

  const handleCopySll = useCallback(
    async (pos: Trade, milestone: PositionMilestoneView) => {
      const key = `${pos.id}-${milestone.label}`;
      const text = formatMilestoneSllCopyText({
        symbol: pos.symbol,
        direction: pos.direction,
        slLabel: milestone.slLabel,
        trigger: milestone.trigger,
        limit: milestone.limit,
      });
      try {
        await navigator.clipboard.writeText(text);
        setCopiedKey(key);
        toast.success(`Copied ${milestone.slLabel}`, { description: text });
        setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1500);
      } catch {
        toast.error('Clipboard unavailable');
      }
    },
    []
  );

  const openTrailDialog = useCallback(
    (pos: Trade) => {
      const activeStop =
        stopOverrides[pos.id] ??
        pos.currentTrailingSl ??
        pos.current_trailing_sl ??
        pos.currentStopLoss ??
        pos.initialStopLoss;
      setTrailTarget(pos);
      setTrailValue(activeStop != null ? String(activeStop) : '');
      setTrailNote('');
    },
    [stopOverrides]
  );

  const handleSaveTrail = async () => {
    if (!trailTarget) return;
    const newStopLoss = Number(trailValue);
    if (!Number.isFinite(newStopLoss) || newStopLoss <= 0) {
      toast.error('Enter a valid positive stop-loss price');
      return;
    }

    const tradeId = trailTarget.id;
    const prevOverride = stopOverrides[tradeId];
    setStopOverrides((prev) => ({ ...prev, [tradeId]: newStopLoss }));
    setIsUpdatingTrail(true);

    try {
      const res = await fetch(`/api/trades/${tradeId}/stop-loss`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          newStopLoss,
          stopType: newStopLoss === trailTarget.entryPrice ? 'BREAKEVEN' : 'TRAIL',
          notes: trailNote.trim() || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to update stop-loss');
      toast.success(`${trailTarget.symbol} SL updated to ${formatINR(newStopLoss)}`);
      setTrailTarget(null);
      invalidateTrades(tradeId);
      router.refresh();
    } catch (err) {
      setStopOverrides((prev) => {
        const next = { ...prev };
        if (prevOverride != null) next[tradeId] = prevOverride;
        else delete next[tradeId];
        return next;
      });
      toast.error('Could not update stop-loss', {
        description: err instanceof Error ? err.message : 'Unknown error',
      });
    } finally {
      setIsUpdatingTrail(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-5 max-w-7xl mx-auto">
      {/* Header & Risk Strip */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <ScopeFilterBar
          ownerId={ownerId}
          onOwnerChange={(owner) => updateScope({ owner })}
          strategy={strategy}
          onStrategyChange={(nextStrategy) => updateScope({ strategy: nextStrategy })}
        />

        <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums">
          <div>
            <span className="font-sans text-[10px] uppercase text-[var(--muted)] block">Open</span>
            <span className="font-semibold text-[var(--foreground)]">{openPositions.length}</span>
          </div>
          <div>
            <span className="font-sans text-[10px] uppercase text-[var(--muted)] block">Deployed</span>
            <span className="font-semibold text-[var(--foreground)]">{formatINR(totalInvested)}</span>
          </div>
          {totalRiskAtStake > 0 && (
            <div>
              <span className="font-sans text-[10px] uppercase text-rose-500 flex items-center gap-1">
                <Shield className="w-3 h-3" /> Risk
              </span>
              <span className="font-semibold text-rose-500">{formatINR(totalRiskAtStake)}</span>
            </div>
          )}
          <Link
            href="/capital"
            className="hidden sm:inline-flex items-center gap-1 font-sans text-xs font-medium text-[var(--accent-text)] hover:underline"
          >
            Capital <ArrowRight className="w-3 h-3" />
          </Link>
        </div>
      </div>

      {openPositions.length === 0 ? (
        <EmptyState
          icon={Clock}
          title="No open positions"
          description="Open trades appear here with stop-loss trigger and limit plans."
          actionHref={isAdmin ? '/trades/new' : undefined}
          actionLabel={isAdmin ? 'New Trade' : undefined}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {openPositions.map((pos) => {
            const personLabel = getPersonLabel(pos.portfolioOwnerId);
            const brokerCode = pos.broker?.code ?? 'KITE';
            const invested = pos.entryPrice * pos.quantity;
            const currentStop =
              stopOverrides[pos.id] ??
              pos.currentTrailingSl ??
              pos.current_trailing_sl ??
              pos.currentStopLoss ??
              pos.initialStopLoss;
            const milestones = buildOpenPositionMilestones(pos);
            const hasMilestoneValues = milestones.some(
              (m) => m.target != null || m.trigger != null || m.limit != null
            );
            const stopMoved =
              pos.initialStopLoss != null &&
              currentStop != null &&
              currentStop !== pos.initialStopLoss;
            const distancePct =
              currentStop != null
                ? Math.abs(((pos.entryPrice - currentStop) / pos.entryPrice) * 100)
                : null;

            return (
              <article
                key={pos.id}
                className="p-4 sm:p-5 rounded-2xl bg-[var(--card)] border border-[var(--border)] space-y-3.5"
              >
                {/* Header */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-base font-mono text-[var(--foreground)]">
                        {pos.symbol}
                      </span>
                      <Badge variant={pos.direction === 'LONG' ? 'long' : 'short'}>
                        {pos.direction}
                      </Badge>
                      <span className="text-[11px] text-[var(--muted)] font-mono">
                        {brokerCode} · {pos.tradeType}
                      </span>
                    </div>
                    <p className="text-[11px] text-[var(--muted)] mt-0.5 truncate">
                      {personLabel} · {formatDate(pos.entryAt)}
                      {pos.strategyName ? ` · ${pos.strategyName}` : ''}
                    </p>
                  </div>
                  <Badge variant="open">OPEN</Badge>
                </div>

                {/* Key Metrics Row */}
                <div className="grid grid-cols-4 gap-2 py-2.5 border-y border-[var(--border)] text-xs font-mono tabular-nums">
                  <div>
                    <span className="font-sans text-[10px] text-[var(--muted)] block">Qty</span>
                    <span className="font-semibold">{pos.quantity}</span>
                  </div>
                  <div>
                    <span className="font-sans text-[10px] text-[var(--muted)] block">Entry</span>
                    <span className="font-semibold">{formatINR(pos.entryPrice)}</span>
                  </div>
                  <div>
                    <span className="font-sans text-[10px] text-[var(--muted)] block">Deployed</span>
                    <span className="font-semibold">{formatINR(invested)}</span>
                  </div>
                  <div>
                    <span className="font-sans text-[10px] text-[var(--muted)] block">
                      {stopMoved ? 'Active SL ✓' : 'Active SL'}
                    </span>
                    <span className={stopMoved ? 'font-semibold text-emerald-500' : 'font-semibold text-rose-500'}>
                      {currentStop != null ? formatINR(currentStop) : '—'}
                    </span>
                    {distancePct != null && (
                      <span className="block text-[9px] text-[var(--muted)]">
                        {distancePct.toFixed(1)}% away
                      </span>
                    )}
                  </div>
                </div>

                {/* M1 / M2 / M3 Trigger & Limit Plan */}
                {hasMilestoneValues ? (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 font-mono tabular-nums">
                    {milestones.map((ms) => {
                      const isReached = ms.status === 'REACHED';
                      const rMultiple = computeTargetRMultiple({
                        direction: pos.direction,
                        entryPrice: pos.entryPrice,
                        initialStopLoss: pos.initialStopLoss,
                        targetPrice: ms.target,
                      });
                      const copyKey = `${pos.id}-${ms.label}`;
                      const canCopy = ms.trigger != null || ms.limit != null;

                      return (
                        <div
                          key={ms.label}
                          className={cn(
                            'rounded-xl border p-2.5 space-y-1.5',
                            isReached
                              ? 'bg-emerald-500/5 border-emerald-500/30'
                              : 'bg-[var(--background)] border-[var(--border)]'
                          )}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className={cn('text-[10px] font-bold', isReached ? 'text-emerald-500' : 'text-[var(--foreground)]')}>
                              {ms.label}
                              {rMultiple != null && (
                                <span className="ml-1 font-normal text-[var(--muted)]">
                                  ({rMultiple}R)
                                </span>
                              )}
                            </span>
                            <div className="flex items-center gap-1">
                              {isReached && (
                                <span className="font-sans text-[9px] font-semibold text-emerald-500">
                                  HIT
                                </span>
                              )}
                              {canCopy && (
                                <button
                                  type="button"
                                  onClick={() => handleCopySll(pos, ms)}
                                  title={`Copy ${ms.slLabel} Trigger/Limit`}
                                  aria-label={`Copy ${ms.slLabel} trigger and limit for ${pos.symbol}`}
                                  className="p-0.5 rounded text-[var(--muted)] hover:text-[var(--foreground)]"
                                >
                                  {copiedKey === copyKey ? (
                                    <Check className="w-3 h-3 text-emerald-500" />
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="text-xs font-semibold text-[var(--foreground)]">
                            {ms.target != null ? formatINR(ms.target) : '—'}
                          </div>

                          <div className="pt-1 border-t border-[var(--border)] space-y-0.5 text-[10px]">
                            <div className="flex justify-between gap-1">
                              <span className="font-sans text-[var(--muted)]">{ms.slLabel} Trig</span>
                              <span className="font-semibold text-rose-500">
                                {ms.trigger != null ? formatINR(ms.trigger) : '—'}
                              </span>
                            </div>
                            <div className="flex justify-between gap-1">
                              <span className="font-sans text-[var(--muted)]">Limit</span>
                              <span className="text-rose-400">
                                {ms.limit != null ? formatINR(ms.limit) : '—'}
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  pos.plannedTarget != null && (
                    <div className="text-xs font-mono text-[var(--muted)]">
                      Target: <span className="font-semibold text-[var(--foreground)]">{formatINR(pos.plannedTarget)}</span>
                    </div>
                  )
                )}

                {/* Quick Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <Link
                    href={`/trades/${pos.id}`}
                    className="text-xs text-[var(--muted)] hover:text-[var(--foreground)] transition-colors"
                  >
                    Details →
                  </Link>

                  {isAdmin && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openTrailDialog(pos)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--background)] hover:bg-[var(--accent-soft)] text-[11px] font-medium"
                      >
                        <TrendingDown className="w-3 h-3 text-rose-500" />
                        Trail SL
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          openImportModal({
                            preselectedTrade: pos,
                            onSuccess: () => router.refresh(),
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--background)] hover:bg-[var(--accent-soft)] text-[11px] font-medium"
                      >
                        <Sparkles className="w-3 h-3 text-[var(--accent-text)]" />
                        Milestones
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveClosingTrade(pos)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--primary)] hover:opacity-90 text-white text-[11px] font-semibold"
                      >
                        <CheckCircle className="w-3 h-3" />
                        Close
                      </button>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Lightweight Inline Trail SL Modal */}
      {trailTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[var(--card)] border border-[var(--border)] rounded-2xl p-5 w-full max-w-xs space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--foreground)]">
                Trail SL · {trailTarget.symbol}
              </h3>
              <button
                type="button"
                onClick={() => setTrailTarget(null)}
                aria-label="Close"
                className="p-1 text-[var(--muted)] hover:text-[var(--foreground)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2">
              <label className="text-[11px] font-medium text-[var(--muted)]">
                New Stop-Loss (₹)
              </label>
              <input
                type="number"
                step="0.05"
                value={trailValue}
                onChange={(e) => setTrailValue(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[var(--background)] border border-[var(--border)] font-mono text-sm font-semibold"
              />
              <button
                type="button"
                onClick={() => setTrailValue(String(trailTarget.entryPrice))}
                className="text-[11px] font-medium text-[var(--accent-text)] hover:underline"
              >
                Set to breakeven ({formatINR(trailTarget.entryPrice)})
              </button>
            </div>
            <input
              type="text"
              placeholder="Note (optional)"
              value={trailNote}
              onChange={(e) => setTrailNote(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[var(--background)] border border-[var(--border)] text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTrailTarget(null)}
                className="px-3 py-1.5 rounded-lg border border-[var(--border)] text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isUpdatingTrail}
                onClick={handleSaveTrail}
                className="px-3.5 py-1.5 rounded-lg bg-[var(--primary)] text-white text-xs font-semibold disabled:opacity-50"
              >
                {isUpdatingTrail ? 'Saving...' : 'Save SL'}
              </button>
            </div>
          </div>
        </div>
      )}

      <ClosePositionModal
        trade={activeClosingTrade}
        open={Boolean(activeClosingTrade)}
        onClose={() => setActiveClosingTrade(null)}
        onTradeClosed={handleTradeClosed}
        onRollback={handleRollback}
      />
    </div>
  );
}

export function PositionsClient(props: PositionsClientProps) {
  return (
    <Suspense fallback={<div className="p-6 text-xs text-[var(--muted)]">Loading positions...</div>}>
      <PositionsContent {...props} />
    </Suspense>
  );
}
