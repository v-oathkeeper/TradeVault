'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import {
  LayoutDashboard,
  History,
  Plus,
  TrendingUp,
  Menu,
  X,
  BarChart3,
  Settings,
  LogOut,
  Sun,
  Moon,
  UploadCloud,
  Wallet,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useUser } from '@/components/providers/UserContext';
import { useImportModal } from '@/components/providers/ImportModalProvider';
import { useTheme } from 'next-themes';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import { toast } from 'sonner';

export function MobileNav() {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { isAdmin, fullName, email } = useUser();
  const { openImportModal } = useImportModal();
  const { theme, setTheme, resolvedTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const supabase = createSupabaseBrowserClient();

  useEffect(() => {
    setMounted(true);
  }, []);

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

  const navTabs = [
    { title: 'Home', href: '/dashboard', icon: LayoutDashboard },
    { title: 'Positions', href: '/positions', icon: TrendingUp },
    ...(isAdmin ? [{ title: 'New', href: '/trades/new', icon: Plus, isPrimary: true as const }] : []),
    { title: 'Journal', href: '/trades', icon: History },
  ];

  return (
    <>
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-[var(--card)]/95 backdrop-blur-md border-t border-[var(--border)] pb-safe"
      >
        <div className="flex items-center justify-around h-16 px-2">
          {navTabs.map((tab) => {
            const isActive =
              pathname === tab.href ||
              (tab.href !== '/dashboard' && pathname.startsWith(tab.href));

            if ('isPrimary' in tab && tab.isPrimary) {
              return (
                <Link
                  key={tab.href}
                  href={tab.href}
                  className="flex flex-col items-center justify-center -mt-4"
                >
                  <div className="w-11 h-11 rounded-full bg-[var(--primary)] text-white flex items-center justify-center shadow-md active:scale-95 transition-transform">
                    <Plus className="w-5 h-5" />
                  </div>
                  <span className="text-[10px] font-medium text-[var(--muted)] mt-0.5">
                    {tab.title}
                  </span>
                </Link>
              );
            }

            return (
              <Link
                key={tab.href}
                href={tab.href}
                className={cn(
                  'flex flex-col items-center justify-center flex-1 py-1 transition-colors',
                  isActive
                    ? 'text-[var(--accent-text)] font-semibold'
                    : 'text-[var(--muted)]'
                )}
              >
                <tab.icon className="w-5 h-5" />
                <span className="text-[10px] mt-1">{tab.title}</span>
              </Link>
            );
          })}

          <button
            type="button"
            onClick={() => setShowMoreMenu(true)}
            className="flex flex-col items-center justify-center flex-1 py-1 text-[var(--muted)]"
          >
            <Menu className="w-5 h-5" />
            <span className="text-[10px] mt-1">More</span>
          </button>
        </div>
      </nav>

      {showMoreMenu && (
        <div className="lg:hidden fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex flex-col justify-end">
          <div className="bg-[var(--card)] border-t border-[var(--border)] rounded-t-2xl p-5 space-y-4 max-h-[80vh] overflow-y-auto pb-safe">
            <div className="flex items-center justify-between pb-2 border-b border-[var(--border)]">
              <div>
                <h3 className="font-semibold text-sm text-[var(--foreground)]">
                  {fullName || 'Account'}
                </h3>
                <p className="text-[11px] text-[var(--muted)] font-mono">{email}</p>
              </div>
              <button
                type="button"
                onClick={() => setShowMoreMenu(false)}
                aria-label="Close menu"
                className="p-2 rounded-lg text-[var(--muted)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <Link
                href="/capital"
                onClick={() => setShowMoreMenu(false)}
                className="flex items-center gap-2.5 p-3 rounded-xl bg-[var(--background)] border border-[var(--border)] text-xs font-medium"
              >
                <Wallet className="w-4 h-4 text-[var(--accent-text)]" />
                Capital
              </Link>
              <Link
                href="/analytics"
                onClick={() => setShowMoreMenu(false)}
                className="flex items-center gap-2.5 p-3 rounded-xl bg-[var(--background)] border border-[var(--border)] text-xs font-medium"
              >
                <BarChart3 className="w-4 h-4 text-[var(--accent-text)]" />
                Analytics
              </Link>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setShowMoreMenu(false);
                    openImportModal();
                  }}
                  className="flex items-center gap-2.5 p-3 rounded-xl bg-[var(--background)] border border-[var(--border)] text-xs font-medium text-left"
                >
                  <UploadCloud className="w-4 h-4 text-[var(--accent-text)]" />
                  Import JSON
                </button>
              )}
              <Link
                href="/settings"
                onClick={() => setShowMoreMenu(false)}
                className="flex items-center gap-2.5 p-3 rounded-xl bg-[var(--background)] border border-[var(--border)] text-xs font-medium"
              >
                <Settings className="w-4 h-4 text-[var(--muted)]" />
                Settings
              </Link>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-[var(--border)]">
              <button
                type="button"
                suppressHydrationWarning
                onClick={() => setTheme((resolvedTheme || theme) === 'dark' ? 'light' : 'dark')}
                className="flex items-center gap-2 px-3 py-2 rounded-lg border border-[var(--border)] text-xs font-medium"
              >
                {mounted ? (
                  (resolvedTheme || theme) === 'dark' ? (
                    <>
                      <Sun className="w-4 h-4 text-amber-500" />
                      Light
                    </>
                  ) : (
                    <>
                      <Moon className="w-4 h-4 text-[var(--accent-text)]" />
                      Dark
                    </>
                  )
                ) : (
                  <div className="w-4 h-4" />
                )}
              </button>

              <button
                type="button"
                onClick={handleSignOut}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-rose-500/10 text-rose-500 text-xs font-medium"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
