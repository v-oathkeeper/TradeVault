import React from 'react';
import { redirect, notFound } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getHouseholdAppContext } from '@/lib/auth/server-auth';
import { TopBar } from '@/components/layout/TopBar';
import { TradeForm } from '@/components/trades/TradeForm';
import { mapEditableTradeToFormData } from '@/lib/trades/edit-trade';

interface EditTradePageProps {
  params: Promise<{ id: string }>;
}

export const metadata = {
  title: 'Edit Trade',
};

export default async function EditTradePage({ params }: EditTradePageProps) {
  const { id } = await params;
  const appContext = await getHouseholdAppContext();
  if (!appContext.isAdmin) redirect('/trades');

  const supabase = await createSupabaseServerClient();

  const { data: trade, error } = await supabase
    .from('trades')
    .select('*')
    .eq('id', id)
    .eq('household_id', appContext.householdId)
    .single();

  if (error || !trade) {
    notFound();
  }

  const { data: brokersData, error: brokersError } = await supabase
    .from('brokers')
    .select('id, code, name')
    .eq('is_active', true);

  if (brokersError) {
    throw new Error(`Failed to load brokers: ${brokersError.message}`);
  }

  const brokers = (brokersData ?? []).map((b) => ({
          id: b.id,
          code: b.code as 'KITE' | 'SHOONYA',
          name: b.name,
        }));

  const initialData = mapEditableTradeToFormData(trade);

  return (
    <div className="flex flex-col min-h-screen">
      <TopBar title={`Edit ${trade.symbol}`} />
      <TradeForm brokers={brokers} initialData={initialData} isEditing />
    </div>
  );
}
