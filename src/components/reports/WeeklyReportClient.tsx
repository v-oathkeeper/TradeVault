'use client';

import React, { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  FileBarChart,
  Download,
  Copy,
  Check,
  Calendar,
  Filter,
  RefreshCw,
  TrendingUp,
  TrendingDown,
  AlertCircle,
  ShieldAlert,
  ChevronDown,
  ChevronUp,
  FileJson,
  Zap,
  Info,
  Clock,
  Target,
  ArrowUpRight,
  ArrowDownRight,
  User,
  Building2,
} from 'lucide-react';
import { toast } from 'sonner';
import { useUser } from '@/components/providers/UserContext';
import { queryKeys, type WeeklyReportQueryParams } from '@/lib/query/keys';
import { getWeeklyPresetsIST } from '@/lib/calculations/weekly-calendar';
import { formatDate, formatINR } from '@/lib/utils';
import type { WeeklyTradingReportJSON, ReportTradeItem } from '@/types/weekly-report';

interface PersonOption {
  id: string;
  label: string;
}

interface BrokerOption {
  code: 'ALL' | 'ZERODHA' | 'SHOONYA';
  name: string;
}

interface WeeklyReportClientProps {
  isAdmin: boolean;
  userRole: string;
  persons: PersonOption[];
  brokers: BrokerOption[];
}

type ReportTabId = 'summary' | 'intraday' | 'swing' | 'trades' | 'ai' | 'json';

export function WeeklyReportClient({
  isAdmin,
  userRole,
  persons,
}: WeeklyReportClientProps) {
  const { householdId } = useUser();
  const presets = useMemo(() => getWeeklyPresetsIST(), []);

  // Filter state (pending user edits vs applied cached query key)
  const [selectedPreset, setSelectedPreset] = useState<string>(presets[0]?.id || 'completed_week');
  const [startDate, setStartDate] = useState<string>(presets[0]?.startDate || '');
  const [endDate, setEndDate] = useState<string>(presets[0]?.endDate || '');
  const [portfolioOwner, setPortfolioOwner] = useState<string>('all');
  const [strategy, setStrategy] = useState<'BOTH' | 'INTRADAY' | 'SWING'>('BOTH');
  const [broker, setBroker] = useState<'ALL' | 'ZERODHA' | 'SHOONYA'>('ALL');
  const [appliedFilters, setAppliedFilters] = useState<WeeklyReportQueryParams>(() => ({
    startDate: presets[0]?.startDate || '',
    endDate: presets[0]?.endDate || '',
    portfolioOwner: 'all',
    strategy: 'BOTH',
    broker: 'ALL',
  }));

  // UI state
  const [copied, setCopied] = useState(false);
  const [copiedAi, setCopiedAi] = useState(false);
  const [expandedTradeId, setExpandedTradeId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ReportTabId>('summary');

  const reportQuery = useQuery<WeeklyTradingReportJSON>({
    queryKey: queryKeys.weeklyReport(householdId, appliedFilters),
    queryFn: async () => {
      const params = new URLSearchParams({
        startDate: appliedFilters.startDate,
        endDate: appliedFilters.endDate,
        portfolioOwner: appliedFilters.portfolioOwner,
        strategy: appliedFilters.strategy,
        broker: appliedFilters.broker,
      });

      const res = await fetch(`/api/reports/weekly?${params.toString()}`, {
        cache: 'no-store',
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Server returned error (${res.status})`);
      }

      return (await res.json()) as WeeklyTradingReportJSON;
    },
    enabled: isAdmin && Boolean(appliedFilters.startDate && appliedFilters.endDate),
    staleTime: 2 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
  });

  const report = reportQuery.data ?? null;
  const isInitialLoading = reportQuery.isLoading && !report;
  const isLoading = reportQuery.isFetching;

  const handlePresetChange = (presetId: string) => {
    setSelectedPreset(presetId);
    const found = presets.find((p) => p.id === presetId);
    if (found) {
      setStartDate(found.startDate);
      setEndDate(found.endDate);
    }
  };

  const handleGenerateReport = async () => {
    if (!isAdmin) {
      toast.error('Only ADMIN users can generate weekly reports.');
      return;
    }

    if (!startDate || !endDate) {
      toast.error('Please specify valid start and end dates.');
      return;
    }

    const nextFilters: WeeklyReportQueryParams = {
      startDate,
      endDate,
      portfolioOwner,
      strategy,
      broker,
    };

    const sameAsApplied =
      appliedFilters.startDate === nextFilters.startDate &&
      appliedFilters.endDate === nextFilters.endDate &&
      appliedFilters.portfolioOwner === nextFilters.portfolioOwner &&
      appliedFilters.strategy === nextFilters.strategy &&
      appliedFilters.broker === nextFilters.broker;

    if (sameAsApplied) {
      const result = await reportQuery.refetch();
      if (result.error) {
        toast.error(
          result.error instanceof Error ? result.error.message : 'Failed to generate report'
        );
      } else {
        toast.success('Weekly report refreshed');
      }
      return;
    }

    setAppliedFilters(nextFilters);
  };

  const handleExportJson = () => {
    if (!report) {
      toast.error('Please generate a report first before exporting.');
      return;
    }

    try {
      const jsonString = JSON.stringify(report, null, 2);
      const blob = new Blob([jsonString], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `tradevault-weekly-report-${report.period.start_date}-to-${report.period.end_date}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast.success('JSON report downloaded successfully');
    } catch {
      toast.error('Failed to export JSON report');
    }
  };

  const handleCopyJson = async () => {
    if (!report) {
      toast.error('Please generate a report first before copying.');
      return;
    }

    try {
      const jsonString = JSON.stringify(report, null, 2);
      await navigator.clipboard.writeText(jsonString);
      setCopied(true);
      toast.success('Full JSON report copied to clipboard');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Failed to copy to clipboard');
    }
  };

  const handleCopyAiPrompt = async () => {
    if (!report) return;

    try {
      const aiPrompt = `Here is the TradeVault Weekly Trading Performance Report (v${report.report_version}) for the period ${report.period.start_date} to ${report.period.end_date} (IST):

Summary Metrics:
- Total Trades: ${report.summary.total_trades}
- Win Rate: ${report.summary.win_rate !== null ? report.summary.win_rate.toFixed(1) + '%' : 'N/A'} (${report.summary.winning_trades}W / ${report.summary.losing_trades}L / ${report.summary.breakeven_trades}BE)
- Gross Realized P&L: ₹${report.summary.gross_realized_pnl.toFixed(2)}
- Total Broker & Statutory Charges: ₹${report.summary.total_charges.toFixed(2)}
- Net Realized P&L: ₹${report.summary.net_realized_pnl.toFixed(2)}
- Profit Factor: ${report.summary.profit_factor !== null ? report.summary.profit_factor.toFixed(2) : 'N/A'}
- Expectancy: ₹${report.summary.expectancy !== null ? report.summary.expectancy.toFixed(2) : 'N/A'} per trade

AI Review Focus:
- Losing Trades: ${report.summary.losing_trades}
- Risk Increased After Entry: ${report.ai_review.trades_where_risk_increased.length}
- Missing Rationale: ${report.ai_review.missing_rationales.length} trades
- Repeated Symbols: ${report.ai_review.repeated_symbols.map((s) => `${s.symbol} (${s.count}x)`).join(', ') || 'None'}

Please perform a thorough review of my execution discipline, risk management, stop-loss adherence, and identify actionable improvements for next week.

Full JSON Payload:
${JSON.stringify(report, null, 2)}`;

      await navigator.clipboard.writeText(aiPrompt);
      setCopiedAi(true);
      toast.success('AI Prompt with context copied to clipboard');
      setTimeout(() => setCopiedAi(false), 2000);
    } catch {
      toast.error('Failed to copy AI prompt');
    }
  };

  if (!isAdmin) {
    return (
      <div className="w-full min-w-0 max-w-2xl">
        <div className="flex items-start gap-3 rounded-2xl border border-amber-500/20 bg-amber-500/10 p-4 text-amber-600 dark:text-amber-400 sm:p-5">
          <ShieldAlert className="mt-0.5 h-6 w-6 shrink-0" />
          <div className="min-w-0">
            <h2 className="text-sm font-bold sm:text-base">Access Restricted</h2>
            <p className="mt-1 text-xs leading-relaxed text-[var(--muted)] sm:text-sm">
              Weekly trading reports and JSON exports are reserved for ADMIN users. Your current role is{' '}
              <span className="font-semibold uppercase text-amber-600 dark:text-amber-400">{userRole}</span>.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const tabs: readonly { id: ReportTabId; label: string; icon: React.ComponentType<{ className?: string }> }[] = report
    ? [
        { id: 'summary', label: 'Summary', icon: FileBarChart },
        { id: 'intraday', label: `Intraday (${report.intraday.summary.total_trades})`, icon: Zap },
        { id: 'swing', label: `Swing (${report.swing.summary.total_trades})`, icon: Target },
        { id: 'trades', label: `Trades (${report.trades.length})`, icon: Clock },
        { id: 'ai', label: 'AI', icon: AlertCircle },
        { id: 'json', label: 'JSON', icon: FileJson },
      ]
    : [];

  return (
    <div className="w-full min-w-0 max-w-full space-y-4 overflow-x-clip">
      {/* Compact Header & Export Actions */}
      <div className="flex min-w-0 flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-[var(--foreground)] sm:text-base">
            Weekly Report
          </h2>
          <p className="text-xs text-[var(--muted)] break-words">
            {report
              ? `${formatDate(report.period.start_date)} – ${formatDate(report.period.end_date)} (IST)`
              : 'IST performance summary & JSON export'}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
          <button
            type="button"
            onClick={handleCopyJson}
            disabled={!report}
            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-xs font-semibold text-[var(--foreground)] transition-colors hover:bg-[var(--background)] disabled:opacity-50"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 shrink-0 text-[var(--positive)]" />
            ) : (
              <Copy className="h-3.5 w-3.5 shrink-0 text-[var(--muted)]" />
            )}
            <span>{copied ? 'Copied' : 'Copy JSON'}</span>
          </button>

          <button
            type="button"
            onClick={handleExportJson}
            disabled={!report}
            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-[var(--primary)] px-3.5 py-2 text-xs font-semibold text-[var(--primary-foreground)] transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5 shrink-0" />
            <span>Export JSON</span>
          </button>
        </div>
      </div>

      {/* Filter & Control Bar */}
      <div className="min-w-0 space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3 sm:p-4">
        <div className="grid min-w-0 grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-3 lg:grid-cols-5">
          {/* Week Preset */}
          <div className="min-w-0">
            <label className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-[var(--muted)]">
              <Calendar className="h-3.5 w-3.5 shrink-0 text-[var(--accent-text)]" />
              <span>Trading Week</span>
            </label>
            <select
              value={selectedPreset}
              onChange={(e) => handlePresetChange(e.target.value)}
              className="block min-h-[40px] w-full min-w-0 max-w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-[13px] font-medium text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--ring)] sm:text-xs"
            >
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
              <option value="custom">Custom Date Range</option>
            </select>
          </div>

          {/* Start Date */}
          <div className="min-w-0">
            <label className="mb-1 block text-[11px] font-medium text-[var(--muted)]">
              Start Date (IST)
            </label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setSelectedPreset('custom');
              }}
              className="block min-h-[40px] w-full min-w-0 max-w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-[13px] text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--ring)] sm:text-xs"
            />
          </div>

          {/* End Date */}
          <div className="min-w-0">
            <label className="mb-1 block text-[11px] font-medium text-[var(--muted)]">
              End Date (IST)
            </label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setSelectedPreset('custom');
              }}
              className="block min-h-[40px] w-full min-w-0 max-w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-[13px] text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--ring)] sm:text-xs"
            />
          </div>

          {/* Portfolio Owner Filter */}
          <div className="min-w-0">
            <label className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-[var(--muted)]">
              <User className="h-3.5 w-3.5 shrink-0 text-[var(--accent-text)]" />
              <span>Owner</span>
            </label>
            <select
              value={portfolioOwner}
              onChange={(e) => setPortfolioOwner(e.target.value)}
              className="block min-h-[40px] w-full min-w-0 max-w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-[13px] font-medium text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--ring)] sm:text-xs"
            >
              <option value="all">Combined (All)</option>
              <option value="me">Me (Husband)</option>
              <option value="spouse">Spouse (Wife)</option>
              {persons
                .filter((p) => p.id !== 'all' && p.id !== 'me' && p.id !== 'spouse')
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
            </select>
          </div>

          {/* Strategy Filter */}
          <div className="min-w-0">
            <label className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-[var(--muted)]">
              <Filter className="h-3.5 w-3.5 shrink-0 text-[var(--positive)]" />
              <span>Strategy</span>
            </label>
            <select
              value={strategy}
              onChange={(e) => setStrategy(e.target.value as 'BOTH' | 'INTRADAY' | 'SWING')}
              className="block min-h-[40px] w-full min-w-0 max-w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-[13px] font-medium text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--ring)] sm:text-xs"
            >
              <option value="BOTH">Combined (MIS + CNC)</option>
              <option value="INTRADAY">Intraday (MIS)</option>
              <option value="SWING">Swing (CNC)</option>
            </select>
          </div>
        </div>

        {/* Broker Pills & Generate Action */}
        <div className="flex min-w-0 flex-col gap-2.5 border-t border-[var(--border)]/60 pt-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <div className="flex shrink-0 items-center gap-1.5 text-xs font-medium text-[var(--muted)]">
              <Building2 className="h-3.5 w-3.5" />
              <span>Broker:</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(['ALL', 'ZERODHA', 'SHOONYA'] as const).map((b) => (
                <button
                  key={b}
                  type="button"
                  onClick={() => setBroker(b)}
                  className={`min-h-[34px] rounded-lg px-3 text-xs font-medium transition-colors ${
                    broker === b
                      ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                      : 'border border-[var(--border)] bg-[var(--background)] text-[var(--muted)] hover:text-[var(--foreground)]'
                  }`}
                >
                  {b === 'ALL' ? 'All' : b === 'ZERODHA' ? 'Zerodha' : 'Shoonya'}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={handleGenerateReport}
            disabled={isLoading}
            className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl bg-[var(--primary)] px-4 py-2 text-xs font-semibold text-[var(--primary-foreground)] transition-opacity hover:opacity-90 disabled:opacity-50 sm:w-auto"
          >
            <RefreshCw className={`h-3.5 w-3.5 shrink-0 ${isLoading ? 'animate-spin' : ''}`} />
            <span>{isLoading ? 'Compiling...' : 'Generate Report'}</span>
          </button>
        </div>
      </div>

      {/* Main Content */}
      {isInitialLoading ? (
        <div className="flex min-w-0 flex-col items-center justify-center space-y-2.5 rounded-2xl border border-[var(--border)] bg-[var(--card)] px-4 py-12 text-center sm:py-16">
          <RefreshCw className="h-7 w-7 animate-spin text-[var(--accent-text)]" />
          <p className="text-sm font-semibold text-[var(--foreground)]">
            Compiling weekly report...
          </p>
          <p className="max-w-xs text-xs text-[var(--muted)]">
            Aggregating executions, charges, and stop-loss updates
          </p>
        </div>
      ) : reportQuery.isError && !report ? (
        <div className="flex min-w-0 flex-col items-center justify-center space-y-2.5 rounded-2xl border border-rose-500/30 bg-rose-500/5 px-4 py-10 text-center">
          <AlertCircle className="h-8 w-8 text-[var(--negative)]" />
          <p className="text-sm font-semibold text-[var(--foreground)]">
            Failed to load weekly report
          </p>
          <p className="max-w-xs text-xs text-[var(--muted)]">
            {reportQuery.error instanceof Error ? reportQuery.error.message : 'Please try again.'}
          </p>
          <button
            type="button"
            onClick={() => reportQuery.refetch()}
            className="min-h-[38px] rounded-xl bg-[var(--primary)] px-4 py-2 text-xs font-semibold text-[var(--primary-foreground)]"
          >
            Retry
          </button>
        </div>
      ) : !report ? (
        <div className="flex min-w-0 flex-col items-center justify-center space-y-2.5 rounded-2xl border border-[var(--border)] bg-[var(--card)] px-4 py-12 text-center sm:py-16">
          <FileBarChart className="h-10 w-10 text-[var(--muted)]" />
          <p className="text-sm font-semibold text-[var(--foreground)]">No report loaded</p>
          <p className="max-w-xs text-xs text-[var(--muted)]">
            Choose a trading week and tap Generate Report.
          </p>
        </div>
      ) : (
        <div className="min-w-0 space-y-4">
          {/* KPI Summary Grid */}
          <div className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-6">
            {/* Net Realized P&L */}
            <div className="min-w-0 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3 sm:p-4">
              <div className="mb-1 flex items-center justify-between gap-1 text-[var(--muted)]">
                <span className="truncate text-[11px] font-medium">Net P&L</span>
                {report.summary.net_realized_pnl >= 0 ? (
                  <TrendingUp className="h-3.5 w-3.5 shrink-0 text-[var(--positive)]" />
                ) : (
                  <TrendingDown className="h-3.5 w-3.5 shrink-0 text-[var(--negative)]" />
                )}
              </div>
              <div
                className={`min-w-0 font-mono text-[15px] font-bold tracking-tight tabular-nums [overflow-wrap:anywhere] sm:text-lg ${
                  report.summary.net_realized_pnl >= 0 ? 'text-[var(--positive)]' : 'text-[var(--negative)]'
                }`}
              >
                {formatINR(report.summary.net_realized_pnl, { showSign: true })}
              </div>
              <div className="mt-1 truncate font-mono text-[10px] tabular-nums text-[var(--muted)]">
                Gross {formatINR(report.summary.gross_realized_pnl)}
              </div>
            </div>

            {/* Total Charges */}
            <div className="min-w-0 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3 sm:p-4">
              <div className="mb-1 truncate text-[11px] font-medium text-[var(--muted)]">
                Charges
              </div>
              <div className="min-w-0 font-mono text-[15px] font-bold tracking-tight text-amber-600 tabular-nums [overflow-wrap:anywhere] dark:text-amber-400 sm:text-lg">
                {formatINR(report.summary.total_charges)}
              </div>
              <div className="mt-1 truncate text-[10px] text-[var(--muted)]">
                Brokerage & taxes
              </div>
            </div>

            {/* Win Rate */}
            <div className="min-w-0 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3 sm:p-4">
              <div className="mb-1 truncate text-[11px] font-medium text-[var(--muted)]">
                Win Rate
              </div>
              <div className="min-w-0 font-mono text-[15px] font-bold tracking-tight text-[var(--foreground)] tabular-nums sm:text-lg">
                {report.summary.win_rate !== null
                  ? `${report.summary.win_rate.toFixed(1)}%`
                  : 'N/A'}
              </div>
              <div className="mt-1 truncate font-mono text-[10px] tabular-nums text-[var(--muted)]">
                {report.summary.winning_trades}W / {report.summary.losing_trades}L / {report.summary.breakeven_trades}BE
              </div>
            </div>

            {/* Profit Factor */}
            <div className="min-w-0 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3 sm:p-4">
              <div className="mb-1 truncate text-[11px] font-medium text-[var(--muted)]">
                Profit Factor
              </div>
              <div className="min-w-0 font-mono text-[15px] font-bold tracking-tight text-[var(--foreground)] tabular-nums sm:text-lg">
                {report.summary.profit_factor !== null
                  ? report.summary.profit_factor.toFixed(2)
                  : 'N/A'}
              </div>
              <div className="mt-1 truncate font-mono text-[10px] tabular-nums text-[var(--muted)]">
                {report.summary.total_trades} closed/active
              </div>
            </div>

            {/* Expectancy */}
            <div className="min-w-0 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3 sm:p-4">
              <div className="mb-1 truncate text-[11px] font-medium text-[var(--muted)]">
                Expectancy
              </div>
              <div
                className={`min-w-0 font-mono text-[15px] font-bold tracking-tight tabular-nums [overflow-wrap:anywhere] sm:text-lg ${
                  (report.summary.expectancy ?? 0) >= 0 ? 'text-[var(--positive)]' : 'text-[var(--negative)]'
                }`}
              >
                {report.summary.expectancy !== null
                  ? formatINR(report.summary.expectancy, {
                      showSign: true,
                      minimumFractionDigits: 0,
                      maximumFractionDigits: 0,
                    })
                  : 'N/A'}
              </div>
              <div className="mt-1 truncate font-mono text-[10px] tabular-nums text-[var(--muted)]">
                Risk {formatINR(report.summary.total_initial_risk, { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
              </div>
            </div>

            {/* Open Risk & Protected Profit */}
            <div className="min-w-0 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3 sm:p-4">
              <div className="mb-1 truncate text-[11px] font-medium text-[var(--muted)]">
                Open Risk
              </div>
              <div className="min-w-0 font-mono text-[15px] font-bold tracking-tight text-[var(--foreground)] tabular-nums [overflow-wrap:anywhere] sm:text-lg">
                {formatINR(report.portfolio_risk.current_open_risk_rupees, {
                  minimumFractionDigits: 0,
                  maximumFractionDigits: 0,
                })}
              </div>
              <div className="mt-1 truncate font-mono text-[10px] font-medium tabular-nums text-[var(--positive)]">
                Lock {formatINR(report.portfolio_risk.estimated_stop_protected_profit, {
                  showSign: true,
                  minimumFractionDigits: 0,
                  maximumFractionDigits: 0,
                })}
              </div>
            </div>
          </div>

          {/* Section Tabs */}
          <div className="flex w-full min-w-0 max-w-full items-center gap-1 overflow-x-auto overscroll-x-contain border-b border-[var(--border)] pb-1.5 text-xs [-webkit-overflow-scrolling:touch]">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex min-h-[38px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-2 font-semibold transition-colors ${
                    isActive
                      ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                      : 'text-[var(--muted)] hover:bg-[var(--card)] hover:text-[var(--foreground)]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* TAB 1: SUMMARY */}
          {activeTab === 'summary' && (
            <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-2">
              {/* Key Performance Statistics */}
              <div className="min-w-0 space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3.5 sm:p-5">
                <h3 className="flex items-center gap-2 text-sm font-bold text-[var(--foreground)]">
                  <TrendingUp className="h-4 w-4 shrink-0 text-[var(--accent-text)]" />
                  <span>Performance Statistics</span>
                </h3>
                <div className="grid min-w-0 grid-cols-1 gap-x-6 gap-y-0.5 text-xs sm:grid-cols-2">
                  {[
                    { label: 'Total Trades', value: String(report.summary.total_trades), tone: '' },
                    { label: 'Trading Days', value: String(report.summary.trading_days), tone: '' },
                    {
                      label: 'Trades / Day',
                      value: report.summary.trades_per_day !== null ? report.summary.trades_per_day.toFixed(1) : 'N/A',
                      tone: '',
                    },
                    {
                      label: 'Avg Profit',
                      value:
                        report.summary.average_profit_per_trade !== null
                          ? formatINR(report.summary.average_profit_per_trade)
                          : 'N/A',
                      tone: 'text-[var(--positive)]',
                    },
                    {
                      label: 'Avg Loss',
                      value:
                        report.summary.average_loss_per_trade !== null
                          ? formatINR(report.summary.average_loss_per_trade)
                          : 'N/A',
                      tone: 'text-[var(--negative)]',
                    },
                    {
                      label: 'Largest Winner',
                      value:
                        report.summary.largest_winner !== null
                          ? `${report.summary.largest_winner.symbol} (${formatINR(report.summary.largest_winner.net_pnl, {
                              showSign: true,
                              minimumFractionDigits: 0,
                              maximumFractionDigits: 0,
                            })})`
                          : 'N/A',
                      tone: 'text-[var(--positive)]',
                    },
                    {
                      label: 'Largest Loser',
                      value:
                        report.summary.largest_loser !== null
                          ? `${report.summary.largest_loser.symbol} (${formatINR(report.summary.largest_loser.net_pnl, {
                              minimumFractionDigits: 0,
                              maximumFractionDigits: 0,
                            })})`
                          : 'N/A',
                      tone: 'text-[var(--negative)]',
                    },
                    { label: 'Max Win Streak', value: String(report.summary.max_consecutive_wins), tone: '' },
                    { label: 'Max Loss Streak', value: String(report.summary.max_consecutive_losses), tone: '' },
                    { label: 'Avg Holding', value: report.summary.average_holding_period || 'N/A', tone: '' },
                  ].map((row) => (
                    <div
                      key={row.label}
                      className="flex min-w-0 items-center justify-between gap-3 border-b border-[var(--border)]/40 py-2"
                    >
                      <span className="shrink-0 text-[var(--muted)]">{row.label}</span>
                      <span
                        className={`min-w-0 break-words text-right font-mono font-semibold tabular-nums ${
                          row.tone || 'text-[var(--foreground)]'
                        }`}
                      >
                        {row.value}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Weekly Activity Breakdown */}
              <div className="min-w-0 space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3.5 sm:p-5">
                <h3 className="flex items-center gap-2 text-sm font-bold text-[var(--foreground)]">
                  <Info className="h-4 w-4 shrink-0 text-[var(--accent-text)]" />
                  <span>Weekly Activity</span>
                </h3>
                <div className="space-y-2 text-xs">
                  {[
                    {
                      label: 'New trades opened',
                      value: report.weekly_activity.new_trades_opened_this_week,
                      badgeClass: 'bg-[var(--accent-soft)] text-[var(--accent-text)]',
                    },
                    {
                      label: 'Trades fully closed',
                      value: report.weekly_activity.trades_closed_this_week,
                      badgeClass: 'bg-emerald-500/10 text-[var(--positive)]',
                    },
                    {
                      label: 'Partial exits executed',
                      value: report.weekly_activity.partial_exits_this_week,
                      badgeClass: 'bg-[var(--background)] text-[var(--foreground)] border border-[var(--border)]',
                    },
                    {
                      label: 'Open carried forward',
                      value: report.weekly_activity.open_positions_carried_forward,
                      badgeClass: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
                    },
                    {
                      label: 'Stop-loss updates',
                      value: report.weekly_activity.stop_loss_updates_this_week,
                      badgeClass: 'bg-[var(--accent-soft)] text-[var(--accent-text)]',
                    },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="flex min-w-0 items-center justify-between gap-3 rounded-xl border border-[var(--border)]/60 bg-[var(--background)] p-2.5"
                    >
                      <span className="min-w-0 font-medium text-[var(--foreground)]">{item.label}</span>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 font-mono font-bold tabular-nums ${item.badgeClass}`}
                      >
                        {item.value}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Directional Performance */}
              <div className="min-w-0 space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3.5 sm:p-5">
                <h3 className="text-sm font-bold text-[var(--foreground)]">Directional Performance</h3>
                <div className="grid min-w-0 grid-cols-1 gap-2.5 text-xs sm:grid-cols-2">
                  <div className="min-w-0 space-y-1.5 rounded-xl border border-[var(--border)] bg-[var(--background)] p-3">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="inline-flex items-center gap-1 font-bold text-[var(--positive)]">
                        <ArrowUpRight className="h-4 w-4 shrink-0" /> LONG
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-[var(--muted)]">
                        {report.summary.long_vs_short.long.trades} trades
                      </span>
                    </div>
                    <div className="font-mono text-sm font-bold tabular-nums text-[var(--foreground)]">
                      {formatINR(report.summary.long_vs_short.long.net_pnl)}
                    </div>
                    <div className="font-mono text-[10px] tabular-nums text-[var(--muted)]">
                      WR{' '}
                      {report.summary.long_vs_short.long.win_rate !== null
                        ? `${report.summary.long_vs_short.long.win_rate.toFixed(1)}%`
                        : 'N/A'}{' '}
                      ({report.summary.long_vs_short.long.wins}W / {report.summary.long_vs_short.long.losses}L)
                    </div>
                  </div>

                  <div className="min-w-0 space-y-1.5 rounded-xl border border-[var(--border)] bg-[var(--background)] p-3">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="inline-flex items-center gap-1 font-bold text-[var(--negative)]">
                        <ArrowDownRight className="h-4 w-4 shrink-0" /> SHORT
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-[var(--muted)]">
                        {report.summary.long_vs_short.short.trades} trades
                      </span>
                    </div>
                    <div className="font-mono text-sm font-bold tabular-nums text-[var(--foreground)]">
                      {formatINR(report.summary.long_vs_short.short.net_pnl)}
                    </div>
                    <div className="font-mono text-[10px] tabular-nums text-[var(--muted)]">
                      WR{' '}
                      {report.summary.long_vs_short.short.win_rate !== null
                        ? `${report.summary.long_vs_short.short.win_rate.toFixed(1)}%`
                        : 'N/A'}{' '}
                      ({report.summary.long_vs_short.short.wins}W / {report.summary.long_vs_short.short.losses}L)
                    </div>
                  </div>
                </div>
              </div>

              {/* Broker-Wise Performance */}
              <div className="min-w-0 space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3.5 sm:p-5">
                <h3 className="text-sm font-bold text-[var(--foreground)]">Broker Performance</h3>
                <div className="grid min-w-0 grid-cols-1 gap-2.5 text-xs sm:grid-cols-2">
                  {report.summary.broker_performance.map((b) => (
                    <div
                      key={b.broker_code}
                      className="min-w-0 space-y-1.5 rounded-xl border border-[var(--border)] bg-[var(--background)] p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                        <span className="min-w-0 break-words font-bold text-[var(--accent-text)]">
                          {b.broker_name}
                        </span>
                        <span className="shrink-0 font-mono text-[11px] tabular-nums text-[var(--muted)]">
                          {b.trades} trades
                        </span>
                      </div>
                      <div className="font-mono text-sm font-bold tabular-nums text-[var(--foreground)]">
                        {formatINR(b.net_pnl)}
                      </div>
                      <div className="font-mono text-[10px] tabular-nums text-[var(--muted)]">
                        Charges {formatINR(b.total_charges)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: INTRADAY MIS */}
          {activeTab === 'intraday' && (
            <div className="min-w-0 space-y-4">
              <div className="grid min-w-0 grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
                <div className="min-w-0 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3 sm:p-4">
                  <div className="mb-1 truncate text-[11px] text-[var(--muted)]">Intraday Trades</div>
                  <div className="font-mono text-lg font-bold tabular-nums text-[var(--foreground)] sm:text-xl">
                    {report.intraday.summary.total_trades}
                  </div>
                  <div className="mt-1 truncate font-mono text-[10px] tabular-nums text-[var(--muted)]">
                    {report.intraday.summary.winning_trades}W / {report.intraday.summary.losing_trades}L / {report.intraday.summary.breakeven_trades}BE
                  </div>
                </div>
                <div className="min-w-0 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3 sm:p-4">
                  <div className="mb-1 truncate text-[11px] text-[var(--muted)]">Net P&L</div>
                  <div
                    className={`font-mono text-[15px] font-bold tabular-nums [overflow-wrap:anywhere] sm:text-xl ${
                      report.intraday.summary.net_realized_pnl >= 0
                        ? 'text-[var(--positive)]'
                        : 'text-[var(--negative)]'
                    }`}
                  >
                    {formatINR(report.intraday.summary.net_realized_pnl)}
                  </div>
                  <div className="mt-1 truncate font-mono text-[10px] tabular-nums text-[var(--muted)]">
                    Fees {formatINR(report.intraday.summary.total_charges)}
                  </div>
                </div>
                <div className="min-w-0 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3 sm:p-4">
                  <div className="mb-1 truncate text-[11px] text-[var(--muted)]">Profit Factor</div>
                  <div className="font-mono text-lg font-bold tabular-nums text-[var(--foreground)] sm:text-xl">
                    {report.intraday.summary.profit_factor !== null
                      ? report.intraday.summary.profit_factor.toFixed(2)
                      : 'N/A'}
                  </div>
                  <div className="mt-1 truncate font-mono text-[10px] tabular-nums text-[var(--muted)]">
                    WR {report.intraday.summary.win_rate !== null ? `${report.intraday.summary.win_rate.toFixed(1)}%` : 'N/A'}
                  </div>
                </div>
                <div className="min-w-0 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3 sm:p-4">
                  <div className="mb-1 truncate text-[11px] text-[var(--muted)]">Avg Hold</div>
                  <div className="font-mono text-[15px] font-bold tabular-nums text-[var(--foreground)] sm:text-xl">
                    {report.intraday.summary.average_holding_minutes !== null
                      ? `${report.intraday.summary.average_holding_minutes}m`
                      : 'N/A'}
                  </div>
                  <div className="mt-1 truncate font-mono text-[10px] tabular-nums text-[var(--muted)]">
                    {report.intraday.summary.trades_per_day !== null
                      ? `${report.intraday.summary.trades_per_day.toFixed(1)} / day`
                      : 'N/A'}
                  </div>
                </div>
              </div>

              <div className="min-w-0 space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3.5 sm:p-5">
                <h3 className="flex items-center gap-2 text-sm font-bold text-[var(--foreground)]">
                  <Clock className="h-4 w-4 shrink-0 text-[var(--accent-text)]" />
                  <span>Time-of-Day (IST)</span>
                </h3>
                <div className="grid min-w-0 grid-cols-1 gap-2.5 text-xs sm:grid-cols-3 sm:gap-3">
                  {report.intraday.summary.time_of_day_performance.map((tod) => (
                    <div
                      key={tod.period}
                      className="min-w-0 space-y-1.5 rounded-xl border border-[var(--border)] bg-[var(--background)] p-3 sm:p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 font-bold text-[var(--foreground)]">
                        <span className="min-w-0 break-words">{tod.label}</span>
                        <span className="shrink-0 font-mono text-[11px] font-medium tabular-nums text-[var(--muted)]">
                          {tod.trades} trades
                        </span>
                      </div>
                      <div
                        className={`font-mono text-base font-bold tabular-nums ${
                          tod.net_pnl >= 0 ? 'text-[var(--positive)]' : 'text-[var(--negative)]'
                        }`}
                      >
                        {formatINR(tod.net_pnl)}
                      </div>
                      <div className="font-mono text-[10px] tabular-nums text-[var(--muted)]">
                        WR {tod.win_rate !== null ? `${tod.win_rate.toFixed(1)}%` : 'N/A'}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: SWING CNC */}
          {activeTab === 'swing' && (
            <div className="min-w-0 space-y-4">
              <div className="grid min-w-0 grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
                <div className="min-w-0 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3 sm:p-4">
                  <div className="mb-1 truncate text-[11px] text-[var(--muted)]">Swing Trades</div>
                  <div className="font-mono text-lg font-bold tabular-nums text-[var(--foreground)] sm:text-xl">
                    {report.swing.summary.total_trades}
                  </div>
                  <div className="mt-1 truncate font-mono text-[10px] tabular-nums text-[var(--muted)]">
                    {report.swing.summary.winning_trades}W / {report.swing.summary.losing_trades}L / {report.swing.summary.breakeven_trades}BE
                  </div>
                </div>
                <div className="min-w-0 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3 sm:p-4">
                  <div className="mb-1 truncate text-[11px] text-[var(--muted)]">Net P&L</div>
                  <div
                    className={`font-mono text-[15px] font-bold tabular-nums [overflow-wrap:anywhere] sm:text-xl ${
                      report.swing.summary.net_realized_pnl >= 0
                        ? 'text-[var(--positive)]'
                        : 'text-[var(--negative)]'
                    }`}
                  >
                    {formatINR(report.swing.summary.net_realized_pnl)}
                  </div>
                  <div className="mt-1 truncate font-mono text-[10px] tabular-nums text-[var(--muted)]">
                    Fees {formatINR(report.swing.summary.total_charges)}
                  </div>
                </div>
                <div className="min-w-0 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3 sm:p-4">
                  <div className="mb-1 truncate text-[11px] text-[var(--muted)]">Profit Factor</div>
                  <div className="font-mono text-lg font-bold tabular-nums text-[var(--foreground)] sm:text-xl">
                    {report.swing.summary.profit_factor !== null
                      ? report.swing.summary.profit_factor.toFixed(2)
                      : 'N/A'}
                  </div>
                  <div className="mt-1 truncate font-mono text-[10px] tabular-nums text-[var(--muted)]">
                    Hold {report.swing.summary.average_holding_days !== null ? `${report.swing.summary.average_holding_days.toFixed(1)}d` : 'N/A'}
                  </div>
                </div>
                <div className="min-w-0 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3 sm:p-4">
                  <div className="mb-1 truncate text-[11px] text-[var(--muted)]">Open Risk</div>
                  <div className="font-mono text-[15px] font-bold tabular-nums text-[var(--foreground)] [overflow-wrap:anywhere] sm:text-xl">
                    {formatINR(report.swing.summary.current_open_risk, {
                      minimumFractionDigits: 0,
                      maximumFractionDigits: 0,
                    })}
                  </div>
                  <div className="mt-1 truncate font-mono text-[10px] font-medium tabular-nums text-[var(--positive)]">
                    Lock {formatINR(report.swing.summary.estimated_protected_profit, {
                      showSign: true,
                      minimumFractionDigits: 0,
                      maximumFractionDigits: 0,
                    })}
                  </div>
                </div>
              </div>

              <div className="min-w-0 space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3.5 sm:p-5">
                <h3 className="flex items-center gap-2 text-sm font-bold text-[var(--foreground)]">
                  <Check className="h-4 w-4 shrink-0 text-[var(--positive)]" />
                  <span>Stop Discipline</span>
                </h3>
                <div className="grid min-w-0 grid-cols-1 gap-2.5 text-xs sm:grid-cols-2">
                  <div className="flex min-w-0 items-center justify-between gap-3 rounded-xl border border-[var(--border)]/60 bg-[var(--background)] p-3">
                    <span className="min-w-0 font-medium text-[var(--foreground)]">
                      Stopped at breakeven / profit
                    </span>
                    <span className="shrink-0 font-mono font-bold tabular-nums text-[var(--positive)]">
                      {report.swing.summary.trades_stopped_at_breakeven_or_profit}
                    </span>
                  </div>
                  <div className="flex min-w-0 items-center justify-between gap-3 rounded-xl border border-[var(--border)]/60 bg-[var(--background)] p-3">
                    <span className="min-w-0 font-medium text-[var(--foreground)]">
                      Estimated protected profit
                    </span>
                    <span className="shrink-0 font-mono font-bold tabular-nums text-[var(--positive)]">
                      {formatINR(report.swing.summary.estimated_protected_profit, {
                        showSign: true,
                        minimumFractionDigits: 0,
                        maximumFractionDigits: 0,
                      })}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: TRADE LEDGER */}
          {activeTab === 'trades' && (
            <div className="min-w-0 space-y-3">
              <div className="flex min-w-0 flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between">
                <h3 className="text-sm font-bold text-[var(--foreground)]">
                  Trades ({report.trades.length})
                </h3>
                <span className="text-[11px] text-[var(--muted)]">
                  Tap a trade to view executions & stop-loss history
                </span>
              </div>

              <div className="min-w-0 space-y-2.5">
                {report.trades.length === 0 ? (
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-8 text-center text-xs text-[var(--muted)]">
                    No trades match the selected week and filters.
                  </div>
                ) : (
                  report.trades.map((trade: ReportTradeItem) => {
                    const isExpanded = expandedTradeId === trade.trade_id;
                    const netPnl = trade.net_realized_pnl;
                    const milestones = [
                      { label: 'M1', target: trade.milestone1_target, trailingSl: trade.milestone1_trailing_sl },
                      { label: 'M2', target: trade.milestone2_target, trailingSl: trade.milestone2_trailing_sl },
                      { label: 'M3', target: trade.milestone3_target, trailingSl: trade.milestone3_trailing_sl },
                    ];
                    const hasMilestoneData = milestones.some(
                      (milestone) => milestone.target != null || milestone.trailingSl != null
                    );

                    return (
                      <div
                        key={trade.trade_id}
                        className="min-w-0 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)]"
                      >
                        <button
                          type="button"
                          onClick={() => setExpandedTradeId(isExpanded ? null : trade.trade_id)}
                          aria-expanded={isExpanded}
                          className="flex w-full min-w-0 flex-col justify-between gap-2.5 p-3 text-left transition-colors hover:bg-[var(--background)]/60 sm:flex-row sm:items-center sm:p-4"
                        >
                          <div className="flex min-w-0 items-start gap-2.5">
                            <span
                              className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                trade.direction === 'LONG'
                                  ? 'bg-emerald-500/10 text-[var(--positive)]'
                                  : 'bg-rose-500/10 text-[var(--negative)]'
                              }`}
                            >
                              {trade.direction}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-sm font-bold text-[var(--foreground)]">
                                  {trade.symbol}
                                </span>
                                <span className="rounded border border-[var(--border)] bg-[var(--background)] px-1.5 py-0.5 text-[10px] text-[var(--muted)]">
                                  {trade.exchange}
                                </span>
                                <span className="rounded border border-[var(--border)] bg-[var(--background)] px-1.5 py-0.5 text-[10px] text-[var(--muted)]">
                                  {trade.trade_type}
                                </span>
                                <span className="min-w-0 break-words text-[10px] text-[var(--muted)]">
                                  {trade.portfolio_owner} · {trade.broker}
                                </span>
                              </div>
                              <div className="mt-1 break-words font-mono text-[11px] tabular-nums text-[var(--muted)]">
                                {formatDate(trade.entry_at)} · ₹{trade.entry_price.toFixed(2)} × {trade.quantity_entered}
                                {trade.exit_price != null && ` → ₹${trade.exit_price.toFixed(2)}`}
                              </div>
                            </div>
                          </div>

                          <div className="flex w-full min-w-0 items-center justify-between gap-3 border-t border-[var(--border)]/40 pt-2 sm:w-auto sm:justify-end sm:border-t-0 sm:pt-0">
                            <div className="min-w-0 text-left sm:text-right">
                              <div
                                className={`font-mono text-sm font-bold tabular-nums ${
                                  netPnl !== null
                                    ? netPnl >= 0
                                      ? 'text-[var(--positive)]'
                                      : 'text-[var(--negative)]'
                                    : 'text-[var(--muted)]'
                                }`}
                              >
                                {netPnl !== null ? formatINR(netPnl, { showSign: true }) : 'OPEN'}
                              </div>
                              <div className="font-mono text-[10px] tabular-nums text-[var(--muted)]">
                                Risk {formatINR(trade.initial_total_risk ?? 0, {
                                  minimumFractionDigits: 0,
                                  maximumFractionDigits: 0,
                                })}
                              </div>
                            </div>

                            <span className="shrink-0 p-1 text-[var(--muted)]">
                              {isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                            </span>
                          </div>
                        </button>

                        {hasMilestoneData && (
                          <div className="flex min-w-0 flex-wrap gap-1.5 px-3 pb-3 sm:px-4">
                            {milestones.map((milestone) => (
                              <React.Fragment key={milestone.label}>
                                {milestone.target != null && (
                                  <span className="max-w-full whitespace-nowrap rounded-lg border border-[var(--border)] bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-[var(--accent-text)]">
                                    {milestone.label} {formatINR(milestone.target)}
                                  </span>
                                )}
                                {milestone.trailingSl != null && (
                                  <span className="max-w-full whitespace-nowrap rounded-lg border border-rose-500/25 bg-rose-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-[var(--negative)]">
                                    SL{milestone.label.slice(1)} {formatINR(milestone.trailingSl)}
                                  </span>
                                )}
                              </React.Fragment>
                            ))}
                          </div>
                        )}

                        {isExpanded && (
                          <div className="min-w-0 space-y-3.5 border-t border-[var(--border)] bg-[var(--background)]/60 p-3 text-xs sm:p-4">
                            <div className="grid min-w-0 grid-cols-2 gap-2.5 sm:grid-cols-4">
                              <div className="min-w-0">
                                <span className="block text-[10px] text-[var(--muted)]">Initial SL</span>
                                <span className="font-mono font-semibold tabular-nums text-[var(--foreground)]">
                                  ₹{trade.initial_stop_loss.toFixed(2)}
                                </span>
                              </div>
                              <div className="min-w-0">
                                <span className="block text-[10px] text-[var(--muted)]">Current / Final SL</span>
                                <span className="font-mono font-semibold tabular-nums text-[var(--foreground)]">
                                  ₹{trade.current_stop_loss.toFixed(2)}
                                </span>
                              </div>
                              <div className="min-w-0">
                                <span className="block text-[10px] text-[var(--muted)]">Planned Target</span>
                                <span className="font-mono font-semibold tabular-nums text-[var(--foreground)]">
                                  {trade.target_price !== null ? `₹${trade.target_price.toFixed(2)}` : 'N/A'}
                                </span>
                              </div>
                              <div className="min-w-0">
                                <span className="block text-[10px] text-[var(--muted)]">Strategy</span>
                                <span className="break-words font-semibold text-[var(--foreground)] [overflow-wrap:anywhere]">
                                  {trade.strategy || 'N/A'}
                                </span>
                              </div>
                            </div>

                            {(trade.entry_rationale || trade.notes) && (
                              <div className="min-w-0 space-y-1.5 rounded-lg border border-[var(--border)]/70 bg-[var(--card)] p-2.5">
                                {trade.entry_rationale && (
                                  <div className="min-w-0">
                                    <span className="block text-[10px] font-semibold text-[var(--muted)]">Rationale</span>
                                    <span className="break-words text-[11px] leading-relaxed text-[var(--foreground)] [overflow-wrap:anywhere]">
                                      {trade.entry_rationale}
                                    </span>
                                  </div>
                                )}
                                {trade.notes && (
                                  <div className="min-w-0">
                                    <span className="block text-[10px] font-semibold text-[var(--muted)]">Notes</span>
                                    <span className="break-words text-[11px] leading-relaxed text-[var(--foreground)] [overflow-wrap:anywhere]">
                                      {trade.notes}
                                    </span>
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Stop-Loss History */}
                            <div className="min-w-0">
                              <div className="mb-1.5 flex min-w-0 flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between">
                                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[var(--foreground)]">
                                  <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[var(--accent-text)]" />
                                  <span>Stop-Loss History</span>
                                </span>
                                <span className="text-[10px] italic text-[var(--muted)]">
                                  Recorded management decisions
                                </span>
                              </div>
                              {trade.stop_loss_history.length === 0 ? (
                                <p className="text-[10px] text-[var(--muted)]">No stop-loss adjustments recorded.</p>
                              ) : (
                                <div className="space-y-1.5">
                                  {trade.stop_loss_history.map((sl) => (
                                    <div
                                      key={sl.id}
                                      className="flex min-w-0 flex-col gap-1 rounded-lg border border-[var(--border)]/60 bg-[var(--card)] p-2 text-[11px] sm:flex-row sm:items-start sm:justify-between"
                                    >
                                      <div className="min-w-0">
                                        <span className="font-mono font-semibold tabular-nums text-[var(--foreground)]">
                                          {sl.sl_level_label}: ₹{sl.new_stop.toFixed(2)}
                                        </span>
                                        {sl.previous_stop !== null && (
                                          <span className="ml-1.5 font-mono text-[10px] tabular-nums text-[var(--muted)]">
                                            (from ₹{sl.previous_stop.toFixed(2)})
                                          </span>
                                        )}
                                        {sl.notes && (
                                          <span className="mt-0.5 block break-words text-[10px] text-[var(--muted)] [overflow-wrap:anywhere]">
                                            {sl.notes}
                                          </span>
                                        )}
                                      </div>
                                      <span className="shrink-0 text-[10px] text-[var(--muted)] sm:text-right">
                                        {formatDate(sl.created_at)}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>

                            {/* Executions */}
                            {trade.executions.length > 0 && (
                              <div className="min-w-0">
                                <span className="mb-1.5 block text-[11px] font-bold text-[var(--foreground)]">
                                  Executions ({trade.executions.length})
                                </span>
                                <div className="space-y-1">
                                  {trade.executions.map((ex) => (
                                    <div
                                      key={ex.id}
                                      className="flex min-w-0 flex-col gap-0.5 rounded-lg border border-[var(--border)]/60 bg-[var(--card)] p-2 text-[11px] sm:flex-row sm:items-center sm:justify-between"
                                    >
                                      <div className="min-w-0 break-words font-mono tabular-nums">
                                        <span className="font-sans font-semibold">{ex.execution_type}</span>: {ex.quantity} @ ₹{ex.price.toFixed(2)}
                                      </div>
                                      <span className="shrink-0 text-[10px] text-[var(--muted)]">
                                        {formatDate(ex.executed_at, { includeTime: true })}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* TAB 5: AI REVIEW */}
          {activeTab === 'ai' && (
            <div className="min-w-0 space-y-4">
              <div className="flex min-w-0 flex-col gap-3 rounded-2xl border border-[var(--primary)]/20 bg-[var(--accent-soft)] p-3.5 sm:flex-row sm:items-center sm:justify-between sm:p-4">
                <div className="min-w-0">
                  <h3 className="flex items-center gap-2 text-sm font-bold text-[var(--accent-text)]">
                    <Zap className="h-4 w-4 shrink-0" />
                    <span>AI Review Prompt</span>
                  </h3>
                  <p className="mt-0.5 text-xs text-[var(--muted)]">
                    Copy structured summary & full JSON context for weekly coaching.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCopyAiPrompt}
                  className="inline-flex min-h-[40px] w-full shrink-0 items-center justify-center gap-2 rounded-xl bg-[var(--primary)] px-4 py-2 text-xs font-semibold text-[var(--primary-foreground)] transition-opacity hover:opacity-90 sm:w-auto"
                >
                  {copiedAi ? <Check className="h-4 w-4 shrink-0" /> : <Copy className="h-4 w-4 shrink-0" />}
                  <span>{copiedAi ? 'Copied Prompt' : 'Copy AI Prompt'}</span>
                </button>
              </div>

              <div className="grid min-w-0 grid-cols-1 gap-3 text-xs md:grid-cols-2 sm:gap-4">
                {/* Losing Trades */}
                <div className="min-w-0 space-y-2.5 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3.5 sm:p-5">
                  <h4 className="flex items-center gap-2 text-sm font-bold text-[var(--foreground)]">
                    <TrendingDown className="h-4 w-4 shrink-0 text-[var(--negative)]" />
                    <span>Losing Trades ({report.ai_review.trades_with_negative_r.length})</span>
                  </h4>
                  {report.ai_review.trades_with_negative_r.length === 0 ? (
                    <p className="text-[var(--muted)]">No closed losing trades this week.</p>
                  ) : (
                    <div className="space-y-2">
                      {report.ai_review.trades_with_negative_r.map((item) => (
                        <div
                          key={item.trade_id}
                          className="flex min-w-0 items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--background)] p-2.5"
                        >
                          <div className="min-w-0">
                            <span className="block break-words font-bold text-[var(--foreground)]">
                              {item.symbol}
                            </span>
                            <span className="text-[10px] text-[var(--muted)]">{item.direction}</span>
                          </div>
                          <span className="shrink-0 font-mono font-bold tabular-nums text-[var(--negative)]">
                            -{formatINR(Math.abs(item.net_pnl))}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Risk Increased After Entry */}
                <div className="min-w-0 space-y-2.5 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3.5 sm:p-5">
                  <h4 className="flex items-center gap-2 text-sm font-bold text-[var(--foreground)]">
                    <AlertCircle className="h-4 w-4 shrink-0 text-amber-500" />
                    <span>SL Widened ({report.ai_review.trades_where_risk_increased.length})</span>
                  </h4>
                  {report.ai_review.trades_where_risk_increased.length === 0 ? (
                    <p className="text-[var(--muted)]">No trades had stop-loss widened after entry.</p>
                  ) : (
                    <div className="space-y-2">
                      {report.ai_review.trades_where_risk_increased.map((item) => (
                        <div
                          key={item.trade_id}
                          className="min-w-0 space-y-1 rounded-xl border border-[var(--border)] bg-[var(--background)] p-2.5"
                        >
                          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                            <span className="min-w-0 break-words font-bold text-[var(--foreground)]">
                              {item.symbol}
                            </span>
                            <span className="shrink-0 font-bold text-amber-600 dark:text-amber-400">
                              SL Widened
                            </span>
                          </div>
                          <div className="break-words font-mono text-[10px] tabular-nums text-[var(--muted)] [overflow-wrap:anywhere]">
                            ₹{item.initial_stop_loss.toFixed(2)} → ₹{item.adjusted_stop_loss.toFixed(2)}
                            {item.reason && <span className="font-sans"> · {item.reason}</span>}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Repeated Symbols */}
                <div className="min-w-0 space-y-2.5 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3.5 sm:p-5">
                  <h4 className="flex items-center gap-2 text-sm font-bold text-[var(--foreground)]">
                    <RefreshCw className="h-4 w-4 shrink-0 text-[var(--accent-text)]" />
                    <span>Repeated Symbols ({report.ai_review.repeated_symbols.length})</span>
                  </h4>
                  {report.ai_review.repeated_symbols.length === 0 ? (
                    <p className="text-[var(--muted)]">No repeated symbols this week.</p>
                  ) : (
                    <div className="space-y-2">
                      {report.ai_review.repeated_symbols.map((item) => (
                        <div
                          key={item.symbol}
                          className="flex min-w-0 items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--background)] p-2.5"
                        >
                          <span className="min-w-0 break-words font-bold text-[var(--foreground)]">
                            {item.symbol}
                          </span>
                          <span className="shrink-0 font-mono tabular-nums text-[var(--muted)]">
                            {item.count}×
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Missing Rationale */}
                <div className="min-w-0 space-y-2.5 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3.5 sm:p-5">
                  <h4 className="flex items-center gap-2 text-sm font-bold text-[var(--foreground)]">
                    <Info className="h-4 w-4 shrink-0 text-amber-500" />
                    <span>Missing Rationale ({report.ai_review.missing_rationales.length})</span>
                  </h4>
                  {report.ai_review.missing_rationales.length === 0 ? (
                    <p className="text-[var(--muted)]">All trades have documented entry rationales.</p>
                  ) : (
                    <div className="space-y-2">
                      {report.ai_review.missing_rationales.map((item) => (
                        <div
                          key={item.trade_id}
                          className="flex min-w-0 items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--background)] p-2.5"
                        >
                          <span className="min-w-0 break-words font-bold text-[var(--foreground)]">
                            {item.symbol}
                          </span>
                          <span className="shrink-0 text-[10px] font-medium text-amber-600 dark:text-amber-400">
                            Missing notes
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 6: RAW JSON */}
          {activeTab === 'json' && (
            <div className="min-w-0 space-y-3">
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 break-words text-xs font-semibold text-[var(--muted)]">
                  Schema v{report.report_version} ({report.report_type})
                </span>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyJson}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-xs font-semibold text-[var(--foreground)]"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-[var(--positive)]" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copied ? 'Copied' : 'Copy'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportJson}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[var(--primary)] px-3 py-1.5 text-xs font-semibold text-[var(--primary-foreground)]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Download</span>
                  </button>
                </div>
              </div>

              <div className="max-h-[60vh] w-full min-w-0 max-w-full overflow-x-auto overscroll-x-contain rounded-2xl border border-[var(--border)] bg-[var(--background)] p-3 font-mono text-[11px] leading-relaxed text-[var(--foreground)] sm:max-h-[600px] sm:p-4">
                <pre className="w-max min-w-full whitespace-pre">{JSON.stringify(report, null, 2)}</pre>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
