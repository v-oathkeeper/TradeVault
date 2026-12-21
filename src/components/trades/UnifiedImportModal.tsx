'use client';

import React, { useState, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import {
  X,
  UploadCloud,
  ClipboardPaste,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Loader2,
  ArrowRight,
  FileJson,
} from 'lucide-react';
import { formatINR, cn } from '@/lib/utils';
import { buildGeminiMilestoneDiff } from '@/lib/trades/normalize-trade';
import { toast } from 'sonner';
import type { ImportValidationResult } from '@/lib/validation/import-schema';
import type { MilestonePreviewResult } from '@/lib/services/gemini-milestone-service';
import type { Trade } from '@/types/app';

export interface UnifiedImportModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess?: () => void;
  preselectedTrade?: Trade | null;
}

const EXAMPLE_JSON = `{
  "schema_version": "1.0",
  "source": "gemini_trading_skill",
  "updated_at": "2026-12-21T15:04:32+05:30",
  "portfolio_owner": "me",
  "broker": "SHOONYA",
  "exchange": "NSE",
  "symbol": "PFC",
  "trade_type": "INTRADAY",
  "direction": "SHORT",
  "entry_price": 309.40,
  "initial_stop_loss": 312.60,
  "exit_price": 308.05,
  "quantity": 115,
  "strategy": "Morning Short",
  "milestones": {
    "milestone_1": {
      "target_price": 306.20,
      "status": "PENDING",
      "trailing_stop_loss": 309.05,
      "trailing_stop_loss_trigger": 309.05,
      "trailing_stop_loss_limit": 309.40
    },
    "milestone_2": {
      "target_price": 304.60,
      "status": "PENDING",
      "trailing_stop_loss": 306.20,
      "trailing_stop_loss_trigger": 306.20,
      "trailing_stop_loss_limit": 306.55
    },
    "milestone_3": {
      "target_price": 303.00,
      "status": "PENDING",
      "trailing_stop_loss": 304.60,
      "trailing_stop_loss_trigger": 304.60,
      "trailing_stop_loss_limit": 304.95
    }
  },
  "last_reached_milestone": null,
  "current_trailing_stop_loss": null,
  "notes": "CLOSED via 3:08 PM time-stop rule."
}`;

type PreviewMode = 'TRADE_IMPORT' | 'MILESTONE_UPDATE' | null;

export function UnifiedImportModal({
  open,
  onClose,
  onSuccess,
  preselectedTrade,
}: UnifiedImportModalProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [jsonText, setJsonText] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [isValidating, setIsValidating] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [mode, setMode] = useState<PreviewMode>(null);
  const [tradePreview, setTradePreview] = useState<ImportValidationResult | null>(null);
  const [milestonePreview, setMilestonePreview] = useState<MilestonePreviewResult | null>(null);
  const [error, setError] = useState('');
  const [doneSummary, setDoneSummary] = useState<{
    heading: string;
    detail: string;
    items: { id: string; symbol: string; status?: 'OPEN' | 'CLOSED'; exitPrice?: number | null; netPnl?: number | null }[];
  } | null>(null);

  if (!open) return null;

  const resetPreview = () => {
    setMode(null);
    setTradePreview(null);
    setMilestonePreview(null);
    setError('');
  };

  const handleClose = () => {
    setJsonText('');
    resetPreview();
    setDoneSummary(null);
    onClose();
  };

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard?.readText();
      if (text) {
        setJsonText(text);
        resetPreview();
        toast.success('Pasted JSON');
      }
    } catch {
      toast.error('Clipboard unavailable — paste manually');
    }
  };

  const handleFile = (file?: File) => {
    if (!file) return;
    if (!file.name.endsWith('.json') && file.type !== 'application/json') {
      toast.error('Please select a .json file');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setJsonText(String(reader.result ?? ''));
      resetPreview();
    };
    reader.readAsText(file);
  };

  const shouldUseMilestoneMode = (rawText: string): boolean => {
    if (preselectedTrade) return true;
    try {
      const clean = rawText
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
      const parsed = JSON.parse(clean);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed.trades)) {
        const hasMilestones = Boolean(
          parsed.milestones || parsed.milestone1 || parsed.milestone_1 || parsed.m1_target
        );
        const missingEntryOrSl =
          parsed.entry_price == null || parsed.initial_stop_loss == null;
        return hasMilestones && missingEntryOrSl;
      }
    } catch {
      // Let server validator report syntax error
    }
    return false;
  };

  const handleValidate = async () => {
    if (!jsonText.trim()) {
      setError('Paste Gemini JSON or drop a .json file first.');
      return;
    }
    setIsValidating(true);
    resetPreview();

    try {
      if (shouldUseMilestoneMode(jsonText)) {
        const res = await fetch('/api/trades/milestones/preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            jsonText,
            tradeId: preselectedTrade?.id,
          }),
        });
        const data: MilestonePreviewResult = await res.json();
        if (!res.ok || !data.valid) {
          throw new Error(data.error || 'Milestone validation failed');
        }
        setMilestonePreview(data);
        setMode('MILESTONE_UPDATE');
        return;
      }

      const res = await fetch('/api/trades/import/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonText }),
      });
      const data: ImportValidationResult = await res.json();
      if (!res.ok && !data.globalErrors?.length) {
        throw new Error((data as unknown as { error?: string }).error || 'Validation failed');
      }
      setTradePreview(data);
      setMode('TRADE_IMPORT');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Validation failed');
    } finally {
      setIsValidating(false);
    }
  };

  const handleImportTrades = async () => {
    setIsSubmitting(true);
    setError('');
    try {
      const res = await fetch('/api/trades/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonText }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Import failed');

      const items = data.summary?.successful || [];
      const closedCount = items.filter((s: { status?: string }) => s.status === 'CLOSED').length;
      setDoneSummary({
        heading: closedCount > 0 ? 'Imported & Closed' : 'Import Complete',
        detail:
          closedCount > 0
            ? `${data.importedCount} trade(s) processed (${closedCount} intraday auto-closed).`
            : `${data.importedCount} trade(s) saved to your journal.`,
        items,
      });

      queryClient.invalidateQueries({ queryKey: ['trades'] });
      queryClient.invalidateQueries({ queryKey: ['capital-summary'] });
      toast.success(`Imported ${data.importedCount} trade${data.importedCount > 1 ? 's' : ''}`);
      onSuccess?.();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleApplyMilestones = async () => {
    const targetId = preselectedTrade?.id ?? milestonePreview?.matchedTrade?.id;
    if (!targetId || !milestonePreview?.milestones) {
      setError('No matching trade selected.');
      return;
    }
    setIsSubmitting(true);
    setError('');
    try {
      const res = await fetch(`/api/trades/${targetId}/milestones`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          milestones: milestonePreview.milestones,
          jsonText,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update milestones');

      queryClient.invalidateQueries({ queryKey: ['trades'] });
      queryClient.invalidateQueries({ queryKey: ['trade', targetId] });
      toast.success('Milestones updated');
      onSuccess?.();
      router.refresh();
      handleClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed');
    } finally {
      setIsSubmitting(false);
    }
  };

  const validCount = tradePreview?.validTradesCount ?? 0;
  const autoCloseCount =
    tradePreview?.trades.filter((t) => t.isValid && t.willAutoClose).length ?? 0;
  const diffRows =
    mode === 'MILESTONE_UPDATE' && preselectedTrade && milestonePreview?.milestones
      ? buildGeminiMilestoneDiff(preselectedTrade, milestonePreview.milestones)
      : [];

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
      <div className="bg-[var(--card)] border border-[var(--border)] rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border)]">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)]">
              <UploadCloud className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-semibold text-sm text-[var(--foreground)]">
                {preselectedTrade
                  ? `Update ${preselectedTrade.symbol} Milestones`
                  : 'Import Trade JSON'}
              </h3>
              <p className="text-[11px] text-[var(--muted)]">
                {preselectedTrade
                  ? 'Paste Gemini JSON to preview changes before updating'
                  : 'Auto-detects new trades, intraday auto-close, or milestone updates'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close import dialog"
            className="p-1.5 rounded-lg hover:bg-[var(--background)] text-[var(--muted)] hover:text-[var(--foreground)] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {doneSummary ? (
            <div className="py-8 text-center space-y-4">
              <div className="w-12 h-12 mx-auto rounded-full bg-emerald-500/10 text-emerald-500 flex items-center justify-center">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h4 className="text-lg font-semibold text-[var(--foreground)]">
                  {doneSummary.heading}
                </h4>
                <p className="text-xs text-[var(--muted)]">{doneSummary.detail}</p>
              </div>
              <div className="flex flex-wrap justify-center gap-2">
                {doneSummary.items.map((item) => (
                  <span
                    key={item.id}
                    className={cn(
                      'inline-flex items-center gap-1.5 px-3 py-1 rounded-full border font-mono text-xs font-medium tabular-nums',
                      item.status === 'CLOSED' && item.netPnl != null && item.netPnl < 0
                        ? 'bg-rose-500/10 border-rose-500/20 text-rose-500'
                        : 'bg-emerald-500/10 border-emerald-500/20 text-emerald-500'
                    )}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{item.symbol}</span>
                    {item.status === 'CLOSED' && item.netPnl != null && (
                      <span className="text-[11px]">
                        · {formatINR(item.netPnl, { showSign: true })}
                      </span>
                    )}
                  </span>
                ))}
              </div>
              <button
                type="button"
                onClick={handleClose}
                className="px-5 py-2 rounded-xl bg-[var(--primary)] hover:opacity-90 text-white text-xs font-semibold transition-opacity"
              >
                Done
              </button>
            </div>
          ) : (
            <>
              {/* Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--muted)]">
                  Paste JSON or drop a <code className="font-mono">.json</code> file
                </span>
                <div className="flex items-center gap-1.5">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json,application/json"
                    className="hidden"
                    onChange={(e) => handleFile(e.target.files?.[0])}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--background)] hover:bg-[var(--card)] text-[11px] font-medium"
                  >
                    <FileJson className="w-3.5 h-3.5 text-[var(--muted)]" />
                    File
                  </button>
                  <button
                    type="button"
                    onClick={handlePaste}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--background)] hover:bg-[var(--card)] text-[11px] font-medium"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                    Paste
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setJsonText(EXAMPLE_JSON);
                      resetPreview();
                    }}
                    className="px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--background)] hover:bg-[var(--card)] text-[11px] font-medium"
                  >
                    Example
                  </button>
                  {jsonText && (
                    <button
                      type="button"
                      onClick={() => {
                        setJsonText('');
                        resetPreview();
                      }}
                      aria-label="Clear JSON"
                      className="p-1.5 rounded-lg border border-[var(--border)] text-[var(--muted)] hover:text-rose-500"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Input Area */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  handleFile(e.dataTransfer.files?.[0]);
                }}
                className={cn(
                  'rounded-xl border transition-colors',
                  isDragging
                    ? 'border-[var(--primary)] bg-[var(--accent-soft)]'
                    : 'border-[var(--border)] bg-[var(--background)]'
                )}
              >
                <textarea
                  rows={6}
                  value={jsonText}
                  onChange={(e) => {
                    setJsonText(e.target.value);
                    if (mode || error) resetPreview();
                  }}
                  placeholder='{ "schema_version": "1.0", "symbol": "PFC", "trade_type": "INTRADAY", ... }'
                  className="w-full p-3 rounded-xl bg-transparent font-mono text-xs text-[var(--foreground)] focus:outline-none resize-y leading-relaxed"
                />
              </div>

              {error && (
                <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs text-rose-500">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {tradePreview?.globalErrors && tradePreview.globalErrors.length > 0 && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs text-rose-500 space-y-1">
                  {tradePreview.globalErrors.map((err, i) => (
                    <p key={i}>{err}</p>
                  ))}
                </div>
              )}

              {/* ── Milestone Update Preview (with diff when preselected) ── */}
              {mode === 'MILESTONE_UPDATE' && milestonePreview?.milestones && (
                <div className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--background)] p-4">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[var(--foreground)]">
                      Milestone Update Preview
                    </span>
                    <span className="font-mono text-[11px] text-[var(--muted)]">
                      Target: {preselectedTrade?.symbol ?? milestonePreview.matchedTrade?.symbol ?? 'Unmatched'}
                    </span>
                  </div>

                  {milestonePreview.autoClosePreview && (
                    <div className="grid grid-cols-3 gap-2 text-center font-mono text-xs tabular-nums">
                      <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-2">
                        <span className="block font-sans text-[10px] text-[var(--muted)]">Gross</span>
                        <span className={milestonePreview.autoClosePreview.grossPnl >= 0 ? 'font-semibold text-emerald-500' : 'font-semibold text-rose-500'}>
                          {formatINR(milestonePreview.autoClosePreview.grossPnl, { showSign: true })}
                        </span>
                      </div>
                      <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-2">
                        <span className="block font-sans text-[10px] text-[var(--muted)]">Charges</span>
                        <span className="font-semibold text-amber-500">
                          {formatINR(milestonePreview.autoClosePreview.totalCharges)}
                        </span>
                      </div>
                      <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-2">
                        <span className="block font-sans text-[10px] text-[var(--muted)]">Net P&amp;L</span>
                        <span className={milestonePreview.autoClosePreview.netPnl >= 0 ? 'font-semibold text-emerald-500' : 'font-semibold text-rose-500'}>
                          {formatINR(milestonePreview.autoClosePreview.netPnl, { showSign: true })}
                        </span>
                      </div>
                    </div>
                  )}

                  {diffRows.length > 0 ? (
                    <div className="divide-y divide-[var(--border)] text-xs font-mono tabular-nums">
                      {diffRows.map((row) => (
                        <div
                          key={row.field}
                          className={cn(
                            'flex items-center justify-between py-1.5 px-2 rounded',
                            row.changed && 'bg-[var(--accent-soft)]'
                          )}
                        >
                          <span className="font-sans text-[11px] text-[var(--muted)]">{row.field}</span>
                          <div className="flex items-center gap-2 text-[11px]">
                            <span className="text-[var(--muted)]">
                              {typeof row.before === 'number' ? formatINR(row.before) : '—'}
                            </span>
                            <ArrowRight className="w-3 h-3 text-[var(--muted)]" />
                            <span className={row.changed ? 'font-semibold text-[var(--foreground)]' : 'text-[var(--muted)]'}>
                              {typeof row.after === 'number' ? formatINR(row.after) : '—'}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 font-mono text-[11px] tabular-nums">
                      {[
                        { label: 'M1', sl: 'SL1', m: milestonePreview.milestones.milestone1 },
                        { label: 'M2', sl: 'SL2', m: milestonePreview.milestones.milestone2 },
                        { label: 'M3', sl: 'SL3', m: milestonePreview.milestones.milestone3 },
                      ].map(({ label, sl, m }) => (
                        <div key={label} className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-2.5 space-y-1">
                          <div className="flex justify-between font-sans text-[10px]">
                            <span className="font-semibold text-[var(--foreground)]">{label}</span>
                            <span className="text-[var(--muted)]">{m.status}</span>
                          </div>
                          <div className="font-semibold text-[var(--foreground)]">
                            {m.targetPrice != null ? formatINR(m.targetPrice) : '—'}
                          </div>
                          <div className="text-[10px] text-rose-500">
                            {sl} Trig {(m.trailingStopLossTrigger ?? m.trailingStopLoss) != null ? formatINR((m.trailingStopLossTrigger ?? m.trailingStopLoss)!) : '—'}
                          </div>
                          <div className="text-[10px] text-[var(--muted)]">
                            Lmt {m.trailingStopLossLimit != null ? formatINR(m.trailingStopLossLimit) : '—'}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* ── Trade Import Preview ── */}
              {mode === 'TRADE_IMPORT' && tradePreview && tradePreview.trades.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-[11px] text-[var(--muted)]">
                    <span className="font-semibold uppercase tracking-wider">Preview</span>
                    <span className="font-mono">
                      {tradePreview.validTradesCount}/{tradePreview.totalTrades} valid
                      {tradePreview.duplicateCount > 0 ? ` · ${tradePreview.duplicateCount} duplicate warning` : ''}
                    </span>
                  </div>

                  {tradePreview.trades.map((item) => (
                    <div
                      key={item.index}
                      className={cn(
                        'rounded-xl border p-3.5 space-y-2.5 text-xs',
                        item.isValid
                          ? 'border-[var(--border)] bg-[var(--background)]'
                          : 'border-rose-500/30 bg-rose-500/5'
                      )}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-bold font-mono text-sm text-[var(--foreground)]">
                            {item.symbol || 'UNKNOWN'}
                          </span>
                          <span className="text-[10px] font-mono text-[var(--muted)]">
                            {item.exchange} · {item.direction} · {item.tradeType}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {item.isDuplicate && (
                            <span className="inline-flex items-center gap-1 text-[10px] text-amber-500 font-medium">
                              <AlertTriangle className="w-3 h-3" />
                              Duplicate
                            </span>
                          )}
                          {item.willAutoClose && item.isValid && (
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)]">
                              Auto-Close
                            </span>
                          )}
                          <span
                            className={cn(
                              'text-[10px] font-semibold',
                              item.isValid ? 'text-emerald-500' : 'text-rose-500'
                            )}
                          >
                            {item.isValid ? 'Valid' : 'Invalid'}
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[11px] tabular-nums">
                        <div>
                          <span className="block font-sans text-[10px] text-[var(--muted)]">Owner</span>
                          <span className="font-sans font-medium text-[var(--foreground)]">
                            {item.portfolioOwnerLabel || item.portfolioOwnerRaw}
                          </span>
                        </div>
                        <div>
                          <span className="block font-sans text-[10px] text-[var(--muted)]">Broker</span>
                          <span className="font-sans font-medium text-[var(--foreground)]">
                            {item.brokerCode || item.brokerRaw}
                          </span>
                        </div>
                        <div>
                          <span className="block font-sans text-[10px] text-[var(--muted)]">Entry × Qty</span>
                          <span className="font-medium text-[var(--foreground)]">
                            {item.entryPrice > 0 ? formatINR(item.entryPrice) : '—'} × {item.quantity || '—'}
                          </span>
                        </div>
                        <div>
                          <span className="block font-sans text-[10px] text-[var(--muted)]">Initial SL</span>
                          <span className="font-medium text-rose-500">
                            {item.initialStopLoss > 0 ? formatINR(item.initialStopLoss) : '—'}
                          </span>
                        </div>
                      </div>

                      {/* Intraday Auto-Close P&L Preview */}
                      {item.willAutoClose && item.exitPrice != null && item.estimatedNetPnl != null && (
                        <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[var(--border)] font-mono text-xs tabular-nums text-center">
                          <div>
                            <span className="block font-sans text-[10px] text-[var(--muted)]">Gross P&amp;L</span>
                            <span className={(item.estimatedGrossPnl ?? 0) >= 0 ? 'font-semibold text-emerald-500' : 'font-semibold text-rose-500'}>
                              {formatINR(item.estimatedGrossPnl ?? 0, { showSign: true })}
                            </span>
                          </div>
                          <div>
                            <span className="block font-sans text-[10px] text-[var(--muted)]">Est. Charges</span>
                            <span className="font-semibold text-amber-500">
                              {formatINR(item.estimatedTotalCharges ?? 0)}
                            </span>
                          </div>
                          <div>
                            <span className="block font-sans text-[10px] text-[var(--muted)]">
                              Net @ {formatINR(item.exitPrice)}
                            </span>
                            <span className={item.estimatedNetPnl >= 0 ? 'font-bold text-emerald-500' : 'font-bold text-rose-500'}>
                              {formatINR(item.estimatedNetPnl, { showSign: true })}
                            </span>
                          </div>
                        </div>
                      )}

                      {item.autoCloseSkippedReason && (
                        <p className="text-[11px] text-amber-500">{item.autoCloseSkippedReason}</p>
                      )}

                      {/* Compact M1 / M2 / M3 SL-L Preview */}
                      {(item.milestone1_target != null ||
                        item.milestone1_trailing_sl_trigger != null ||
                        item.milestone1_trailing_sl_limit != null ||
                        item.milestone2_target != null ||
                        item.milestone3_target != null) && (
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-[var(--border)] font-mono text-[11px] tabular-nums">
                          {[
                            {
                              label: 'M1',
                              sl: 'SL1',
                              target: item.milestone1_target,
                              trigger: item.milestone1_trailing_sl_trigger ?? item.milestone1_trailing_sl,
                              limit: item.milestone1_trailing_sl_limit,
                            },
                            {
                              label: 'M2',
                              sl: 'SL2',
                              target: item.milestone2_target,
                              trigger: item.milestone2_trailing_sl_trigger ?? item.milestone2_trailing_sl,
                              limit: item.milestone2_trailing_sl_limit,
                            },
                            {
                              label: 'M3',
                              sl: 'SL3',
                              target: item.milestone3_target,
                              trigger: item.milestone3_trailing_sl_trigger ?? item.milestone3_trailing_sl,
                              limit: item.milestone3_trailing_sl_limit,
                            },
                          ].map((ms) => (
                            <div key={ms.label} className="rounded-lg bg-[var(--card)] border border-[var(--border)] px-2.5 py-2 space-y-0.5">
                              <div className="flex justify-between font-sans text-[10px]">
                                <span className="font-semibold text-[var(--muted)]">{ms.label}</span>
                                <span className="font-mono font-semibold text-[var(--foreground)]">
                                  {ms.target != null ? formatINR(ms.target) : '—'}
                                </span>
                              </div>
                              <div className="flex justify-between text-[10px]">
                                <span className="font-sans text-[var(--muted)]">{ms.sl} Trig</span>
                                <span className="text-rose-500">{ms.trigger != null ? formatINR(ms.trigger) : '—'}</span>
                              </div>
                              <div className="flex justify-between text-[10px]">
                                <span className="font-sans text-[var(--muted)]">Limit</span>
                                <span className="text-[var(--muted)]">{ms.limit != null ? formatINR(ms.limit) : '—'}</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {item.duplicateWarning && (
                        <p className="text-[11px] text-amber-500">{item.duplicateWarning}</p>
                      )}

                      {item.errors.length > 0 && (
                        <ul className="list-disc pl-4 text-[11px] text-rose-500 space-y-0.5">
                          {item.errors.map((err, i) => (
                            <li key={i}>{err}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        {!doneSummary && (
          <div className="flex items-center justify-between gap-2 px-5 py-3.5 border-t border-[var(--border)] bg-[var(--background)]/50">
            <button
              type="button"
              onClick={handleClose}
              disabled={isValidating || isSubmitting}
              className="px-3.5 py-2 rounded-xl border border-[var(--border)] text-xs font-medium text-[var(--muted)] hover:text-[var(--foreground)]"
            >
              Cancel
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleValidate}
                disabled={isValidating || isSubmitting || !jsonText.trim()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--border)] bg-[var(--card)] hover:bg-[var(--background)] text-xs font-semibold disabled:opacity-40"
              >
                {isValidating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Validate</span>
              </button>

              {mode === 'MILESTONE_UPDATE' && milestonePreview?.milestones && (
                <>
                  {milestonePreview.tradeDetails?.entryPrice != null && !preselectedTrade && (
                    <button
                      type="button"
                      onClick={handleImportTrades}
                      disabled={isSubmitting}
                      className="px-4 py-2 rounded-xl border border-[var(--border)] bg-[var(--card)] text-xs font-semibold hover:bg-[var(--background)] disabled:opacity-40"
                    >
                      {milestonePreview.autoClosePreview ? 'Import & Close' : 'Import New'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleApplyMilestones}
                    disabled={isSubmitting || (!preselectedTrade?.id && !milestonePreview.matchedTrade?.id)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--primary)] hover:opacity-90 text-white text-xs font-semibold disabled:opacity-40"
                  >
                    {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Apply Update</span>
                  </button>
                </>
              )}

              {mode === 'TRADE_IMPORT' && (
                <button
                  type="button"
                  onClick={handleImportTrades}
                  disabled={isSubmitting || !tradePreview?.isValid || validCount === 0}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--primary)] hover:opacity-90 text-white text-xs font-semibold disabled:opacity-40"
                >
                  {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>
                    {autoCloseCount > 0 && autoCloseCount === validCount
                      ? `Import & Close (${validCount})`
                      : autoCloseCount > 0
                      ? `Import ${validCount} (${autoCloseCount} close)`
                      : validCount > 0
                      ? `Import ${validCount}`
                      : 'Import'}
                  </span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
