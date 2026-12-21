'use client';

import React, { useState } from 'react';
import { Download, FileSpreadsheet, FileText, FileJson, Shield } from 'lucide-react';
import { useUser } from '@/components/providers/UserContext';
import { getCurrentIndianFY, type DateRangePreset } from '@/lib/filters/trade-filters';
import type { CapitalStrategyView } from '@/types/capital';
import { toast } from 'sonner';

export function ExportClient() {
  const { isAdmin, persons, getPersonLabel } = useUser();
  const [selectedPerson, setSelectedPerson] = useState('all');
  const [selectedRange, setSelectedRange] = useState<DateRangePreset>('fy');
  const [selectedStrategy, setSelectedStrategy] = useState<CapitalStrategyView>('COMBINED');
  const [downloadingFormat, setDownloadingFormat] = useState<string | null>(null);

  const fy = getCurrentIndianFY();

  if (!isAdmin) {
    return (
      <div className="p-8 text-center rounded-2xl bg-[var(--card)] border border-[var(--border)] max-w-md mx-auto my-8 space-y-2">
        <Shield className="w-8 h-8 mx-auto text-amber-500" />
        <h3 className="text-sm font-semibold">Admin Access Required</h3>
        <p className="text-xs text-[var(--muted)]">Exports are restricted to the admin account.</p>
      </div>
    );
  }

  const handleDownload = async (format: 'csv' | 'xlsx' | 'json') => {
    setDownloadingFormat(format);
    try {
      const params = new URLSearchParams({
        format,
        personId: selectedPerson,
        range: selectedRange,
        strategy: selectedStrategy,
      });
      const res = await fetch(`/api/exports?${params.toString()}`);
      if (!res.ok) throw new Error('Export download failed');

      const blob = await res.blob();
      const downloadUrl = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = downloadUrl;
      a.download = `tradevault-${selectedRange}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(downloadUrl);

      toast.success(`Exported ${format.toUpperCase()}`);
    } catch (err) {
      toast.error('Export failed', {
        description: err instanceof Error ? err.message : 'Unknown error',
      });
    } finally {
      setDownloadingFormat(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Compact Scope Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4">
        <div className="space-y-1">
          <label className="text-[11px] font-medium text-[var(--muted)]">Owner</label>
          <select
            value={selectedPerson}
            onChange={(e) => setSelectedPerson(e.target.value)}
            className="w-full px-3 py-2 rounded-xl bg-[var(--background)] border border-[var(--border)] text-xs font-medium"
          >
            <option value="all">All Portfolios</option>
            {persons.map((p) => (
              <option key={p.id} value={p.id}>
                {getPersonLabel(p.id)}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label className="text-[11px] font-medium text-[var(--muted)]">Period</label>
          <select
            value={selectedRange}
            onChange={(e) => setSelectedRange(e.target.value as DateRangePreset)}
            className="w-full px-3 py-2 rounded-xl bg-[var(--background)] border border-[var(--border)] text-xs font-medium"
          >
            <option value="fy">{fy.label} (Tax Year)</option>
            <option value="all">All Time</option>
            <option value="1m">Last 1 Month</option>
            <option value="3m">Last 3 Months</option>
            <option value="6m">Last 6 Months</option>
            <option value="1y">Last 1 Year</option>
          </select>
        </div>

        <div className="space-y-1">
          <label className="text-[11px] font-medium text-[var(--muted)]">Strategy</label>
          <select
            value={selectedStrategy}
            onChange={(e) => setSelectedStrategy(e.target.value as CapitalStrategyView)}
            className="w-full px-3 py-2 rounded-xl bg-[var(--background)] border border-[var(--border)] text-xs font-medium"
          >
            <option value="COMBINED">All Strategies</option>
            <option value="INTRADAY">Intraday (MIS)</option>
            <option value="SWING">Swing / Delivery (CNC)</option>
          </select>
        </div>
      </div>

      {/* Formats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {([
          {
            format: 'xlsx' as const,
            title: 'Excel (.xlsx)',
            desc: 'Formatted sheet with frozen headers',
            icon: FileSpreadsheet,
          },
          {
            format: 'csv' as const,
            title: 'CSV (.csv)',
            desc: 'For Sheets, CA, and tax tools',
            icon: FileText,
          },
          {
            format: 'json' as const,
            title: 'JSON Backup (.json)',
            desc: 'Full archive with charge snapshots',
            icon: FileJson,
          },
        ]).map(({ format, title, desc, icon: Icon }) => (
          <div
            key={format}
            className="p-4 rounded-2xl bg-[var(--card)] border border-[var(--border)] flex flex-col justify-between gap-4"
          >
            <div className="space-y-1.5">
              <Icon className="w-5 h-5 text-[var(--accent-text)]" />
              <h3 className="font-semibold text-sm text-[var(--foreground)]">{title}</h3>
              <p className="text-xs text-[var(--muted)]">{desc}</p>
            </div>
            <button
              type="button"
              onClick={() => handleDownload(format)}
              disabled={Boolean(downloadingFormat)}
              className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-[var(--primary)] hover:opacity-90 text-white text-xs font-semibold disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              {downloadingFormat === format ? 'Exporting...' : `Download ${format.toUpperCase()}`}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
