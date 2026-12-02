'use client';

import React, { useState, useEffect } from 'react';
import { X, Sparkles, CheckCircle2, AlertCircle, Heart } from 'lucide-react';
import { formatINR } from '@/lib/utils';
import { useUser } from '@/components/providers/UserContext';
import { toast } from 'sonner';
import type { CapitalStrategyView } from '@/types/capital';

interface SetInitialCapitalModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
  husbandIntradayInitial?: number;
  husbandSwingInitial?: number;
  wifeIntradayInitial?: number;
  wifeSwingInitial?: number;
  husbandIntradaySuggested?: number;
  husbandSwingSuggested?: number;
  wifeIntradaySuggested?: number;
  wifeSwingSuggested?: number;
  husbandId?: string;
  wifeId?: string;
  strategyView: CapitalStrategyView;
}

export function SetInitialCapitalModal({
  open,
  onClose,
  onSuccess,
  husbandIntradayInitial = 0,
  husbandSwingInitial = 0,
  wifeIntradayInitial = 0,
  wifeSwingInitial = 0,
  husbandIntradaySuggested = 0,
  husbandSwingSuggested = 0,
  wifeIntradaySuggested = 0,
  wifeSwingSuggested = 0,
  husbandId,
  wifeId,
  strategyView,
}: SetInitialCapitalModalProps) {
  const { persons } = useUser();

  const husband = persons.find(
    (p) =>
      p.relationshipLabel.toLowerCase().includes('husband') ||
      p.displayName.toLowerCase().includes('husband') ||
      p.relationshipLabel.toLowerCase().includes('self')
  ) || persons[0];

  const wife = persons.find(
    (p) =>
      p.relationshipLabel.toLowerCase().includes('wife') ||
      p.displayName.toLowerCase().includes('wife') ||
      p.relationshipLabel.toLowerCase().includes('spouse')
  ) || persons[1];

  const [amounts, setAmounts] = useState({
    husbandIntraday: '',
    husbandSwing: '',
    wifeIntraday: '',
    wifeSwing: '',
  });
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      const initialFieldValue = (openingAmount: number, suggestedAmount: number) => {
        if (openingAmount > 0) return String(openingAmount);
        return suggestedAmount > 0 ? String(suggestedAmount) : '';
      };

      setAmounts({
        husbandIntraday: initialFieldValue(husbandIntradayInitial, husbandIntradaySuggested),
        husbandSwing: initialFieldValue(husbandSwingInitial, husbandSwingSuggested),
        wifeIntraday: initialFieldValue(wifeIntradayInitial, wifeIntradaySuggested),
        wifeSwing: initialFieldValue(wifeSwingInitial, wifeSwingSuggested),
      });
      setError('');
    }
  }, [
    open,
    husbandIntradayInitial,
    husbandSwingInitial,
    wifeIntradayInitial,
    wifeSwingInitial,
    husbandIntradaySuggested,
    husbandSwingSuggested,
    wifeIntradaySuggested,
    wifeSwingSuggested,
  ]);

  if (!open) return null;

  const allocationsDraft = [
    { key: 'husbandIntraday', ownerId: husbandId || husband?.id, ownerName: husband?.displayName || 'Husband', strategyBucket: 'INTRADAY' as const, amount: amounts.husbandIntraday },
    { key: 'husbandSwing', ownerId: husbandId || husband?.id, ownerName: husband?.displayName || 'Husband', strategyBucket: 'SWING' as const, amount: amounts.husbandSwing },
    { key: 'wifeIntraday', ownerId: wifeId || wife?.id, ownerName: wife?.displayName || 'Wife', strategyBucket: 'INTRADAY' as const, amount: amounts.wifeIntraday },
    { key: 'wifeSwing', ownerId: wifeId || wife?.id, ownerName: wife?.displayName || 'Wife', strategyBucket: 'SWING' as const, amount: amounts.wifeSwing },
  ];
  const enteredAmounts = allocationsDraft.filter((allocation) =>
    allocation.amount !== '' && (strategyView === 'COMBINED' || allocation.strategyBucket === strategyView)
  );
  const combinedTotal = enteredAmounts.reduce((sum, allocation) => sum + Number(allocation.amount), 0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (enteredAmounts.some((allocation) => !Number.isFinite(Number(allocation.amount)) || Number(allocation.amount) < 0)) {
      setError('Capital amounts must be finite and cannot be negative.');
      return;
    }
    if (enteredAmounts.length === 0) {
      setError('Enter an amount for at least one owner and strategy.');
      return;
    }
    if (enteredAmounts.some((allocation) => !allocation.ownerId)) {
      setError('A selected capital amount is missing its portfolio owner.');
      return;
    }

    setLoading(true);
    setError('');

    try {
      const allocations = enteredAmounts.map((allocation) => ({
        portfolioOwnerId: allocation.ownerId!,
        strategyBucket: allocation.strategyBucket,
        amount: Number(allocation.amount),
        notes: notes || `${allocation.ownerName} ${allocation.strategyBucket.toLowerCase()} initial allocation`,
      }));

      const res = await fetch('/api/capital/initial', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ allocations }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Failed to set initial capital');
      }

      toast.success('Strategy capital allocations saved.');
      onSuccess();
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
      <div className="max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-[var(--card)] border border-[var(--border)] shadow-2xl p-5 sm:p-6 space-y-5 animate-scale-in">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-[var(--border)]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-rose-500/10 text-rose-500 flex items-center justify-center animate-soft-glow">
              <Heart className="w-4 h-4 fill-current animate-heart-beat" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[var(--foreground)]">
                {strategyView === 'COMBINED' ? 'Set Strategy Capital' : `Set ${strategyView === 'INTRADAY' ? 'Intraday' : 'Swing'} Capital`}
              </h3>
              <p className="text-xs text-[var(--muted)]">
                {strategyView === 'COMBINED'
                    ? 'Set each owner’s opening allocation separately for Intraday and Swing.'
                    : `Set each owner’s opening ${strategyView === 'INTRADAY' ? 'Intraday' : 'Swing'} allocation.`}
              </p>
                <p className="mt-1 max-w-xl text-[11px] leading-4 text-[var(--muted)]">
                  Initial capital includes later additions and adjustments, less capital withdrawals. For strategies with no capital history, suggestions are prefilled with ₹10,000 per owner for Intraday and open Swing position cost. Review and save the suggestions.
                </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl hover:bg-[var(--background)] text-[var(--muted)] hover:text-[var(--foreground)] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-xs text-rose-500 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {[
              { id: husbandId || husband?.id, name: husband?.displayName || 'Husband', keys: ['husbandIntraday', 'husbandSwing'] as const },
              { id: wifeId || wife?.id, name: wife?.displayName || 'Wife', keys: ['wifeIntraday', 'wifeSwing'] as const },
            ].map((owner) => (
              <section key={owner.id ?? owner.name} className="rounded-2xl border border-[var(--border)] bg-[var(--background)] p-3.5 space-y-3">
                <h4 className="text-sm font-bold text-[var(--foreground)]">{owner.name}</h4>
                {owner.keys
                  .filter((key) => strategyView === 'COMBINED' || (key.toLowerCase().endsWith('intraday') ? 'INTRADAY' : 'SWING') === strategyView)
                  .map((key) => {
                  const strategy = key.toLowerCase().endsWith('intraday') ? 'INTRADAY' : 'SWING';
                  const value = amounts[key];
                  return (
                    <div key={key} className="space-y-1.5">
                      <label htmlFor={`initial-capital-${key}`} className="flex items-center justify-between text-xs font-semibold text-[var(--muted)]">
                        <span>{strategy === 'INTRADAY' ? 'Intraday (MIS)' : 'Swing (CNC)'}</span>
                        {value !== '' && Number(value) > 0 && <span className="font-mono text-rose-500">{formatINR(Number(value))}</span>}
                      </label>
                      <input
                        id={`initial-capital-${key}`}
                        type="number"
                        inputMode="decimal"
                        step="0.01"
                        min="0"
                        placeholder="Enter starting capital"
                        value={value}
                        onChange={(event) => setAmounts((current) => ({ ...current, [key]: event.target.value }))}
                        className="w-full rounded-xl border border-[var(--border)] bg-[var(--card)] px-3 py-2.5 text-sm font-mono text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-rose-500/30"
                      />
                    </div>
                  );
                })}
              </section>
            ))}
          </div>

          {/* Combined initial capital: automatically calculated, non-editable */}
          <div className="p-4 rounded-2xl bg-gradient-to-br from-rose-500/5 via-champagne-500/5 to-lavender-500/5 border border-rose-500/20 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold text-[var(--muted)] uppercase tracking-wider">
                Combined Opening Allocations
              </p>
              <p className="text-xs text-[var(--muted)]">Sum of the opening allocations entered above</p>
            </div>
            <div className="text-right">
              <span className="text-lg font-bold font-mono text-rose-600 dark:text-rose-400">
                {formatINR(combinedTotal)}
              </span>
            </div>
          </div>

          {/* Optional notes */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--muted)]">Optional Note</label>
            <input
              type="text"
              placeholder="e.g. Initial deposit from joint savings"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3.5 py-2 rounded-2xl bg-[var(--background)] border border-[var(--border)] text-xs text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-rose-500/30"
            />
          </div>

          {/* Buttons */}
          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[var(--border)]">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="px-4 py-2.5 rounded-2xl border border-[var(--border)] text-xs font-semibold hover:bg-[var(--background)] transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-5 py-2.5 rounded-2xl bg-gradient-to-r from-rose-500 to-rose-600 hover:from-rose-600 hover:to-rose-700 text-white font-semibold text-xs shadow-md hover:shadow-lg transition-all disabled:opacity-50"
            >
              {loading ? 'Saving...' : 'Save Initial Capital'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
