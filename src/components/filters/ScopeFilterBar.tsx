'use client';

import React from 'react';
import { cn } from '@/lib/utils';
import { useUser } from '@/components/providers/UserContext';
import {
  DATE_RANGE_OPTIONS,
  STRATEGY_VIEW_OPTIONS,
  type DateRangePreset,
} from '@/lib/filters/trade-filters';
import type { CapitalStrategyView } from '@/types/capital';

interface ScopeFilterBarProps {
  ownerId: string;
  onOwnerChange: (ownerId: string) => void;
  strategy?: CapitalStrategyView;
  onStrategyChange?: (strategy: CapitalStrategyView) => void;
  range?: DateRangePreset;
  onRangeChange?: (range: DateRangePreset) => void;
  className?: string;
}

export function ScopeFilterBar({
  ownerId,
  onOwnerChange,
  strategy,
  onStrategyChange,
  range,
  onRangeChange,
  className,
}: ScopeFilterBarProps) {
  const { persons, getPersonLabel } = useUser();

  return (
    <div className={cn('flex flex-wrap items-center gap-2', className)}>
      {/* Owner selector */}
      <div
        role="group"
        aria-label="Filter by portfolio owner"
        className="inline-flex items-center p-0.5 rounded-xl bg-[var(--card)] border border-[var(--border)] text-xs"
      >
        <button
          type="button"
          onClick={() => onOwnerChange('combined')}
          aria-pressed={ownerId === 'combined'}
          className={cn(
            'px-2.5 py-1.5 rounded-lg transition-colors font-medium',
            ownerId === 'combined'
              ? 'bg-[var(--background)] text-[var(--foreground)] font-semibold'
              : 'text-[var(--muted)] hover:text-[var(--foreground)]'
          )}
        >
          All
        </button>
        {persons.map((p) => {
          const active = ownerId === p.id;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => onOwnerChange(p.id)}
              aria-pressed={active}
              className={cn(
                'px-2.5 py-1.5 rounded-lg transition-colors font-medium',
                active
                  ? 'bg-[var(--background)] text-[var(--foreground)] font-semibold'
                  : 'text-[var(--muted)] hover:text-[var(--foreground)]'
              )}
            >
              {getPersonLabel(p.id)}
            </button>
          );
        })}
      </div>

      {/* Strategy selector */}
      {strategy && onStrategyChange && (
        <div
          role="group"
          aria-label="Filter by strategy"
          className="inline-flex items-center p-0.5 rounded-xl bg-[var(--card)] border border-[var(--border)] text-xs"
        >
          {STRATEGY_VIEW_OPTIONS.map((opt) => {
            const active = strategy === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onStrategyChange(opt.id)}
                aria-pressed={active}
                className={cn(
                  'px-2.5 py-1.5 rounded-lg transition-colors font-medium',
                  active
                    ? 'bg-[var(--background)] text-[var(--foreground)] font-semibold'
                    : 'text-[var(--muted)] hover:text-[var(--foreground)]'
                )}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Range selector */}
      {range && onRangeChange && (
        <div
          role="group"
          aria-label="Filter by date range"
          className="inline-flex items-center p-0.5 rounded-xl bg-[var(--card)] border border-[var(--border)] text-xs overflow-x-auto max-w-full"
        >
          {DATE_RANGE_OPTIONS.map((opt) => {
            const active = range === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onRangeChange(opt.id)}
                aria-pressed={active}
                className={cn(
                  'px-2.5 py-1.5 rounded-lg transition-colors font-medium whitespace-nowrap',
                  active
                    ? 'bg-[var(--background)] text-[var(--foreground)] font-semibold'
                    : 'text-[var(--muted)] hover:text-[var(--foreground)]'
                )}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
