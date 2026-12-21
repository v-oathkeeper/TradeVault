'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import {
  LayoutDashboard,
  Plus,
  History,
  TrendingUp,
  BarChart3,
  Settings,
  Shield,
  LogOut,
  UploadCloud,
  Wallet,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useUser } from '@/components/providers/UserContext';
import { useImportModal } from '@/components/providers/ImportModalProvider';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import { toast } from 'sonner';

const NAV_ITEMS = [
  { title: 'Overview', href: '/dashboard', icon: LayoutDashboard },
  { title: 'Positions', href: '/positions', icon: TrendingUp },
  { title: 'Journal', href: '/trades', icon: History },
  { title: 'Capital', href: '/capital', icon: Wallet },
  { title: 'Analytics', href: '/analytics', icon: BarChart3 },
] as const;

export function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { fullName, email, isAdmin } = useUser();
  const { openImportModal } = useImportModal();
  const supabase = createSupabaseBrowserClient();

  const handleSignOut = async () => {
    try {
      await supabase.auth.signOut();
      queryClient.clear();
      router.push('/login');
      router.refresh();
    } catch {
      toast.error('Failed to sign out');
    }
  };

  return (
    <aside className="hidden lg:flex flex-col w-60 border-r border-[var(--border)] bg-[var(--card)] h-screen sticky top-0 z-30 select-none">
      {/* Brand */}
      <div className="h-14 flex items-center px-5 border-b border-[var(--border)] gap-2.5">
        <div className="w-7 h-7 rounded-lg bg-[var(--primary)] flex items-center justify-center text-white">
          <Shield className="w-4 h-4" />
        </div>
        <span className="font-semibold text-base tracking-tight text-[var(--foreground)]">
          TradeVault
        </span>
      </div>

      {/* Primary Actions */}
      {isAdmin && (
        <div className="px-3 pt-4 pb-2 space-y-1.5">
          <Link
            href="/trades/new"
            className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-[var(--primary)] hover:opacity-90 text-white font-semibold text-xs transition-opacity"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Trade</span>
          </Link>
          <button
            type="button"
            onClick={() => openImportModal()}
            className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-[var(--background)] hover:bg-[var(--accent-soft)] border border-[var(--border)] text-[var(--foreground)] font-medium text-xs transition-colors"
          >
            <UploadCloud className="w-3.5 h-3.5 text-[var(--accent-text)]" />
            <span>Import JSON</span>
          </button>
        </div>
      )}

      {/* Primary Nav (5 core destinations) */}
      <nav aria-label="Main navigation" className="flex-1 px-3 py-3 space-y-0.5 overflow-y-auto">
        {NAV_ITEMS.map((item) => {
          const isActive =
            pathname === item.href ||
            (item.href !== '/dashboard' && pathname.startsWith(item.href)) ||
            (item.href === '/analytics' &&
              (pathname.startsWith('/reports') || pathname.startsWith('/exports')));

          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                'flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium transition-colors',
                isActive
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold'
                  : 'text-[var(--muted)] hover:text-[var(--foreground)] hover:bg-[var(--background)]'
              )}
            >
              <item.icon className="w-4 h-4 shrink-0" />
              <span>{item.title}</span>
            </Link>
          );
        })}
      </nav>

      {/* Footer: Settings + Account */}
      <div className="p-3 border-t border-[var(--border)] space-y-1.5">
        <Link
          href="/settings"
          className={cn(
            'flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium transition-colors',
            pathname.startsWith('/settings')
              ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold'
              : 'text-[var(--muted)] hover:text-[var(--foreground)] hover:bg-[var(--background)]'
          )}
        >
          <Settings className="w-4 h-4 shrink-0" />
          <span>Settings</span>
        </Link>

        <div className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl bg-[var(--background)] border border-[var(--border)]">
          <div className="w-7 h-7 rounded-lg bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center font-semibold text-[11px] uppercase font-mono shrink-0">
            {(fullName || email).slice(0, 2)}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-medium text-[var(--foreground)] truncate">
              {fullName || email.split('@')[0]}
            </p>
            <p className="text-[10px] text-[var(--muted)] truncate font-mono">
              {email}
            </p>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            title="Sign out"
            aria-label="Sign out"
            className="p-1.5 text-[var(--muted)] hover:text-rose-500 rounded-lg transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </aside>
  );
}
