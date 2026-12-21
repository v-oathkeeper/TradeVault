'use client';

import React from 'react';
import Link from 'next/link';
import { useTheme } from 'next-themes';
import { Sun, Moon, Laptop, Building2, ChevronRight } from 'lucide-react';
import { useUser } from '@/components/providers/UserContext';
import { cn } from '@/lib/utils';

export function SettingsClient() {
  const { theme, setTheme, resolvedTheme } = useTheme();
  const [mounted, setMounted] = React.useState(false);
  const { email, fullName, role, isAdmin, householdId } = useUser();

  React.useEffect(() => {
    setMounted(true);
  }, []);

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-4 max-w-3xl mx-auto">
      {/* Account */}
      <section className="p-5 rounded-2xl bg-[var(--card)] border border-[var(--border)] flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center font-semibold text-sm font-mono shrink-0">
            {(fullName || email).slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0">
            <h2 className="font-semibold text-sm text-[var(--foreground)] truncate">
              {fullName || email.split('@')[0]}
            </h2>
            <p className="text-xs text-[var(--muted)] font-mono truncate">{email}</p>
          </div>
        </div>
        <span className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-[var(--background)] border border-[var(--border)] text-[var(--muted)] shrink-0">
          {isAdmin ? 'Admin' : 'Viewer'} · {role}
        </span>
      </section>

      {/* Appearance & Locale */}
      <section className="p-5 rounded-2xl bg-[var(--card)] border border-[var(--border)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[var(--foreground)]">Theme</h3>
            <p className="text-xs text-[var(--muted)]">Choose light, dark, or system appearance</p>
          </div>
          <div
            className="inline-flex items-center p-0.5 rounded-xl bg-[var(--background)] border border-[var(--border)] text-xs"
            suppressHydrationWarning
          >
            {([
              { id: 'light', label: 'Light', icon: Sun, active: mounted && (resolvedTheme || theme) === 'light' && theme !== 'system' },
              { id: 'dark', label: 'Dark', icon: Moon, active: mounted && (resolvedTheme || theme) === 'dark' && theme !== 'system' },
              { id: 'system', label: 'System', icon: Laptop, active: mounted && theme === 'system' },
            ]).map(({ id, label, icon: Icon, active }) => (
              <button
                key={id}
                type="button"
                onClick={() => setTheme(id)}
                className={cn(
                  'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium transition-colors',
                  active
                    ? 'bg-[var(--card)] text-[var(--foreground)] font-semibold'
                    : 'text-[var(--muted)] hover:text-[var(--foreground)]'
                )}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="pt-3 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--muted)]">
          <span>Locale &amp; Accounting</span>
          <span className="font-mono text-[var(--foreground)]">INR (₹) · Asia/Kolkata (IST)</span>
        </div>
      </section>

      {/* Broker Tariffs */}
      <Link
        href="/settings/brokers"
        className="flex items-center justify-between p-5 rounded-2xl bg-[var(--card)] border border-[var(--border)] hover:border-[var(--primary)]/40 transition-colors group"
      >
        <div className="flex items-center gap-3">
          <Building2 className="w-5 h-5 text-[var(--accent-text)]" />
          <div>
            <h3 className="font-semibold text-sm text-[var(--foreground)]">
              Broker Fee Schedules
            </h3>
            <p className="text-xs text-[var(--muted)]">
              Zerodha Kite and Shoonya statutory tariff rules
            </p>
          </div>
        </div>
        <ChevronRight className="w-4 h-4 text-[var(--muted)] group-hover:translate-x-0.5 transition-transform" />
      </Link>

      {/* Advanced (progressive disclosure hides raw UUID) */}
      <details className="p-4 rounded-2xl bg-[var(--card)] border border-[var(--border)]">
        <summary className="cursor-pointer text-xs font-medium text-[var(--muted)] hover:text-[var(--foreground)]">
          Advanced details
        </summary>
        <div className="mt-2 pt-2 border-t border-[var(--border)] flex items-center justify-between text-xs gap-2">
          <span className="text-[var(--muted)]">Household ID</span>
          <code className="font-mono text-[11px] text-[var(--muted)] truncate">{householdId}</code>
        </div>
      </details>
    </div>
  );
}
