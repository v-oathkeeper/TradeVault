import React from 'react';
import { notFound } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireHouseholdMember } from '@/lib/auth/server-auth';
import { TopBar } from '@/components/layout/TopBar';
import { TradeDetailClient } from '@/components/trades/TradeDetailClient';
import { getTradeMilestoneHistory } from '@/lib/services/gemini-milestone-service';
import { mapDbTradeToDomain } from '@/lib/trades/normalize-trade';
import type { StopLossHistoryEntry } from '@/types/app';

interface TradeDetailPageProps {
  params: Promise<{ id: string }>;
}

export const metadata = {
  title: 'Trade Details',
  description: 'Trade execution details, milestone targets, and fee breakdown',
};

export default async function TradeDetailPage({ params }: TradeDetailPageProps) {
  const { id } = await params;
  const household = await requireHouseholdMember();
  const supabase = await createSupabaseServerClient();

  const [tradeRes, milestoneHistory] = await Promise.all([
    supabase
      .from('trades')
      .select(`
        *,
        portfolio_owner:persons(id, display_name, relationship_label),
        broker:brokers(id, code, name),
        stop_loss_history(*)
      `)
      .eq('id', id)
      .eq('household_id', household.householdId)
      .single(),
    getTradeMilestoneHistory(id),
  ]);

  const trade = tradeRes.data;
  if (tradeRes.error || !trade) notFound();

  const breakdown = (trade.charges_breakdown as Record<string, any>) || {};
  const turnover = trade.exit_price
    ? (Number(trade.entry_price) + Number(trade.exit_price)) * trade.quantity
    : Number(trade.entry_price) * trade.quantity;
  const returnPct =
    trade.gross_pnl != null && trade.entry_price && trade.quantity
      ? (Number(trade.gross_pnl) / (Number(trade.entry_price) * trade.quantity)) * 100
      : null;

  const rawHistory = ((trade as any).stop_loss_history as Record<string, any>[]) ?? [];
  const stopHistory: StopLossHistoryEntry[] = rawHistory
    .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
    .map((h) => ({
      id: h.id,
      tradeId: h.trade_id,
      previousStop: h.previous_stop != null ? Number(h.previous_stop) : null,
      newStop: Number(h.new_stop),
      stopType: h.stop_type,
      marketPriceAtUpdate: h.market_price_at_update != null ? Number(h.market_price_at_update) : null,
      floatingRAtUpdate: null,
      notes: h.notes,
      createdBy: h.created_by,
      createdAt: h.created_at,
    }));

  const latestHistory = milestoneHistory[0];
  const tradeMapped = mapDbTradeToDomain(trade as Record<string, any>, {
    fallbackTriggerLimits: latestHistory
      ? {
          milestone1_trailing_sl_trigger: latestHistory.milestone1TrailingSlTrigger ?? null,
          milestone1_trailing_sl_limit: latestHistory.milestone1TrailingSlLimit ?? null,
          milestone2_trailing_sl_trigger: latestHistory.milestone2TrailingSlTrigger ?? null,
          milestone2_trailing_sl_limit: latestHistory.milestone2TrailingSlLimit ?? null,
          milestone3_trailing_sl_trigger: latestHistory.milestone3TrailingSlTrigger ?? null,
          milestone3_trailing_sl_limit: latestHistory.milestone3TrailingSlLimit ?? null,
        }
      : undefined,
  });

  return (
    <div className="flex flex-col min-h-screen">
      <TopBar title={trade.symbol} />
      <TradeDetailClient
        trade={tradeMapped}
        stopHistory={stopHistory}
        milestoneHistory={milestoneHistory}
        isAdmin={household.isAdmin}
        breakdown={breakdown}
        turnover={turnover}
        returnPct={returnPct}
      />
    </div>
  );
}
