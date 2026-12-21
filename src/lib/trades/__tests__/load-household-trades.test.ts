import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database';
import { loadHouseholdTradesWithPersons } from '@/lib/trades/load-household-trades';

describe('loadHouseholdTradesWithPersons', () => {
  it('loads normalized trades and persons in parallel', async () => {
    const mockTradeRow = {
      id: 't-1',
      household_id: 'hh-1',
      portfolio_owner_id: 'p-1',
      broker_id: 'b-shoonya',
      symbol: 'PFC',
      exchange: 'NSE',
      trade_type: 'INTRADAY',
      direction: 'SHORT',
      quantity: 10,
      entry_price: 309.4,
      exit_price: null,
      entry_at: '2026-12-21T04:14:50.000Z',
      exit_at: null,
      gross_pnl: null,
      total_charges: 0,
      net_pnl: null,
      calculation_status: 'PENDING',
      status: 'OPEN',
      initial_stop_loss: 312.6,
      current_stop_loss: 312.6,
      initial_risk_rupees: 32,
      milestone1_target: 306.2,
      milestone1_trailing_sl: 309.05,
      milestone1_trailing_sl_trigger: 309.05,
      milestone1_trailing_sl_limit: 309.4,
    };

    const supabase = {
      from: vi.fn((table: string) => {
        if (table === 'trades') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                order: vi.fn(async () => ({ data: [mockTradeRow], error: null })),
              })),
            })),
          };
        }
        if (table === 'persons') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(async () => ({
                  data: [{ id: 'p-1', display_name: 'Me', relationship_label: 'Husband' }],
                  error: null,
                })),
              })),
            })),
          };
        }
        throw new Error(`Unexpected table ${table}`);
      }),
    } as unknown as SupabaseClient<Database>;

    const result = await loadHouseholdTradesWithPersons(supabase, 'hh-1');

    expect(result.persons).toEqual([
      { id: 'p-1', displayName: 'Me', relationshipLabel: 'Husband' },
    ]);
    expect(result.trades).toHaveLength(1);
    expect(result.trades[0]?.symbol).toBe('PFC');
    expect(result.trades[0]?.portfolioOwner?.displayName).toBe('Me');
    expect(result.trades[0]?.milestone1TrailingSlTrigger).toBe(309.05);
    expect(result.trades[0]?.milestone1TrailingSlLimit).toBe(309.4);
  });

  it('falls back to BASE_TRADES_SELECT and trade_milestone_history when migration 009 columns are missing', async () => {
    const baseRow = {
      id: 't-legacy',
      household_id: 'hh-1',
      portfolio_owner_id: 'p-1',
      broker_id: 'b-shoonya',
      symbol: 'RELIANCE',
      exchange: 'NSE',
      trade_type: 'INTRADAY',
      direction: 'LONG',
      quantity: 5,
      entry_price: 2500,
      exit_price: null,
      entry_at: '2026-12-21T04:00:00.000Z',
      exit_at: null,
      gross_pnl: null,
      total_charges: 0,
      net_pnl: null,
      calculation_status: 'PENDING',
      status: 'OPEN',
      initial_stop_loss: 2480,
      current_stop_loss: 2480,
      milestone1_target: 2520,
      milestone1_trailing_sl: 2502,
    };

    let tradesSelectCall = 0;
    const supabase = {
      from: vi.fn((table: string) => {
        if (table === 'trades') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                order: vi.fn(async () => {
                  tradesSelectCall += 1;
                  if (tradesSelectCall === 1) {
                    return {
                      data: null,
                      error: {
                        code: '42703',
                        message: 'column trades.milestone1_trailing_sl_trigger does not exist',
                      },
                    };
                  }
                  return { data: [baseRow], error: null };
                }),
              })),
            })),
          };
        }
        if (table === 'trade_milestone_history') {
          return {
            select: vi.fn(() => ({
              in: vi.fn(() => ({
                order: vi.fn(async () => ({
                  data: [
                    {
                      trade_id: 't-legacy',
                      raw_gemini_input: {
                        milestones: {
                          milestone_1: {
                            trailing_stop_loss_trigger: 2502,
                            trailing_stop_loss_limit: 2499.5,
                          },
                        },
                      },
                    },
                  ],
                  error: null,
                })),
              })),
            })),
          };
        }
        if (table === 'persons') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(async () => ({
                  data: [{ id: 'p-1', display_name: 'Me', relationship_label: 'Husband' }],
                  error: null,
                })),
              })),
            })),
          };
        }
        throw new Error(`Unexpected table ${table}`);
      }),
    } as unknown as SupabaseClient<Database>;

    const result = await loadHouseholdTradesWithPersons(supabase, 'hh-1');

    expect(tradesSelectCall).toBe(2);
    expect(result.trades[0]?.milestone1TrailingSlTrigger).toBe(2502);
    expect(result.trades[0]?.milestone1TrailingSlLimit).toBe(2499.5);
  });
});
