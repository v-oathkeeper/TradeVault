'use client';

import React, { useState, useEffect } from 'react';
import { useTheme } from 'next-themes';
import { Sun, Moon, UploadCloud } from 'lucide-react';
import { useUser } from '@/components/providers/UserContext';
import { useImportModal } from '@/components/providers/ImportModalProvider';

interface TopBarProps {
  title?: string;
}

export function TopBar({ title }: TopBarProps) {
  const { theme, setTheme, resolvedTheme } = useTheme();
  const { isAdmin } = useUser();
  const { openImportModal } = useImportModal();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  return (
    <header className="sticky top-0 z-20 h-14 border-b border-[var(--border)] bg-[var(--card)]/90 backdrop-blur-md flex items-center justify-between px-4 sm:px-6 lg:px-8">
      <h1 className="text-sm sm:text-base font-semibold tracking-tight text-[var(--foreground)] truncate">
        {title ?? 'TradeVault'}
      </h1>

      <div className="flex items-center gap-2">
        {isAdmin && (
          <button
            type="button"
            onClick={() => openImportModal()}
            className="inline-flex lg:hidden items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--background)] text-xs font-medium text-[var(--foreground)]"
            aria-label="Import JSON"
          >
            <UploadCloud className="w-3.5 h-3.5 text-[var(--accent-text)]" />
            <span className="hidden sm:inline">Import</span>
          </button>
        )}

        <button
          type="button"
          suppressHydrationWarning
          onClick={() => setTheme((resolvedTheme || theme) === 'dark' ? 'light' : 'dark')}
          className="p-2 rounded-lg border border-[var(--border)] bg-[var(--background)] text-[var(--muted)] hover:text-[var(--foreground)] transition-colors"
          title="Toggle theme"
          aria-label="Toggle theme"
        >
          {mounted ? (
            (resolvedTheme || theme) === 'dark' ? (
              <Sun className="w-4 h-4 text-amber-500" />
            ) : (
              <Moon className="w-4 h-4 text-[var(--accent-text)]" />
            )
          ) : (
            <div className="w-4 h-4" />
          )}
        </button>
      </div>
    </header>
  );
}
