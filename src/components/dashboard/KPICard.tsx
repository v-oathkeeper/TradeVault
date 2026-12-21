import React from 'react';
import { LucideIcon } from 'lucide-react';
import { cn, formatINR } from '@/lib/utils';
import { Skeleton } from '@/components/ui/LoadingSkeleton';

export type KPIVariant = 'default' | 'positive' | 'negative' | 'neutral';

interface KPICardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  isCurrency?: boolean;
  variant?: KPIVariant;
  icon?: LucideIcon;
  isLoading?: boolean;
  className?: string;
}

export function KPICard({
  title,
  value,
  subtitle,
  isCurrency = false,
  variant = 'default',
  icon: Icon,
  isLoading = false,
  className,
}: KPICardProps) {
  if (isLoading) {
    return (
      <div className="p-4 rounded-2xl bg-[var(--card)] border border-[var(--border)] space-y-2.5">
        <Skeleton className="h-3 w-20" />
        <Skeleton className="h-6 w-28" />
        <Skeleton className="h-3 w-16" />
      </div>
    );
  }

  const numVal = typeof value === 'number' ? value : parseFloat(value);
  const effectiveVariant: KPIVariant =
    variant !== 'default'
      ? variant
      : !isNaN(numVal) && isCurrency
      ? numVal > 0
        ? 'positive'
        : numVal < 0
        ? 'negative'
        : 'neutral'
      : 'default';

  const valueColorStyles: Record<KPIVariant, string> = {
    default: 'text-[var(--foreground)]',
    positive: 'text-[var(--positive)]',
    negative: 'text-[var(--negative)]',
    neutral: 'text-[var(--muted)]',
  };

  const displayValue =
    typeof value === 'number'
      ? isCurrency
        ? formatINR(value, { showSign: effectiveVariant === 'positive' || effectiveVariant === 'negative' })
        : value.toLocaleString('en-IN')
      : value;

  return (
    <div
      className={cn(
        'p-4 rounded-2xl bg-[var(--card)] border border-[var(--border)] flex flex-col justify-between gap-2',
        className
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium uppercase tracking-wider text-[var(--muted)]">
          {title}
        </span>
        {Icon && <Icon className="w-3.5 h-3.5 text-[var(--muted)] shrink-0" />}
      </div>

      <div>
        <div
          className={cn(
            'text-xl sm:text-2xl font-semibold tracking-tight font-mono tabular-nums',
            valueColorStyles[effectiveVariant]
          )}
        >
          {displayValue}
        </div>
        {subtitle && (
          <p className="mt-1 text-[11px] text-[var(--muted)] font-mono tabular-nums truncate">
            {subtitle}
          </p>
        )}
      </div>
    </div>
  );
}
