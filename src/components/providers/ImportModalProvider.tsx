'use client';

import React, { createContext, useContext, useState, useCallback } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import type { Trade } from '@/types/app';

const UnifiedImportModal = dynamic(
  () => import('@/components/trades/UnifiedImportModal').then((m) => m.UnifiedImportModal),
  { ssr: false }
);

interface OpenImportOptions {
  preselectedTrade?: Trade | null;
  onSuccess?: () => void;
}

interface ImportModalContextValue {
  openImportModal: (options?: OpenImportOptions) => void;
}

const ImportModalContext = createContext<ImportModalContextValue | null>(null);

export function ImportModalProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [preselectedTrade, setPreselectedTrade] = useState<Trade | null>(null);
  const [onSuccessCb, setOnSuccessCb] = useState<(() => void) | undefined>(undefined);

  const openImportModal = useCallback((options?: OpenImportOptions) => {
    setPreselectedTrade(options?.preselectedTrade ?? null);
    setOnSuccessCb(() => options?.onSuccess);
    setOpen(true);
  }, []);

  const handleClose = useCallback(() => {
    setOpen(false);
    setPreselectedTrade(null);
    setOnSuccessCb(undefined);
  }, []);

  const handleSuccess = useCallback(() => {
    onSuccessCb?.();
    router.refresh();
  }, [onSuccessCb, router]);

  return (
    <ImportModalContext.Provider value={{ openImportModal }}>
      {children}
      {open && (
        <UnifiedImportModal
          open={open}
          onClose={handleClose}
          onSuccess={handleSuccess}
          preselectedTrade={preselectedTrade}
        />
      )}
    </ImportModalContext.Provider>
  );
}

export function useImportModal(): ImportModalContextValue {
  const ctx = useContext(ImportModalContext);
  if (!ctx) {
    throw new Error('useImportModal must be used within ImportModalProvider');
  }
  return ctx;
}
