import { describe, it, expect, vi, beforeEach } from 'vitest';

let mockSupabase: any;

vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: vi.fn(() => Promise.resolve(mockSupabase)),
}));

vi.mock('@/lib/calculations/db-fee-rates', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/calculations/db-fee-rates')>();
  return {
    ...actual,
    fetchFeeRatesSnapshot: vi.fn((_id, brokerCode, exchange, productType) =>
      Promise.resolve(actual.getHardcodedFallbackRates(brokerCode, exchange, productType))
    ),
  };
});

import {
  previewGeminiMilestones,
  applyGeminiMilestones,
  getTradeMilestoneHistory,
} from '@/lib/services/gemini-milestone-service';
import { parseAndValidateGeminiJson } from '@/lib/validation/gemini-schema';

function buildSupabaseMock(opts?: {
  trades?: any[];
  history?: any[];
  missingCols?: boolean;
}) {
  const db = {
    trades: [...(opts?.trades ?? [])],
    trade_milestone_history: [...(opts?.history ?? [])],
    stop_loss_history: [] as any[],
  };

  const hasMissingCol = (data: Record<string, unknown>) =>
    Boolean(
      opts?.missingCols &&
        Object.keys(data).some(
          (k) => k.endsWith('_trailing_sl_trigger') || k.endsWith('_trailing_sl_limit')
        )
    );

  const missingColError = (table: string) => ({
    code: 'PGRST204',
    message: `Could not find the 'milestone1_trailing_sl_trigger' column of '${table}' in the schema cache`,
  });

  const client = {
    db,
    from: vi.fn((table: string) => ({
      select: vi.fn(() => {
        const filters: Record<string, unknown> = {};
        const chain: any = {
          eq: (col: string, val: unknown) => {
            filters[col] = val;
            return chain;
          },
          order: () => chain,
          limit: () => {
            if (table === 'trades') {
              const rows = db.trades.filter((t) =>
                Object.entries(filters).every(([k, v]) => t[k] === v)
              );
              return Promise.resolve({ data: rows.slice(0, 1), error: null });
            }
            return Promise.resolve({ data: [], error: null });
          },
          maybeSingle: () => {
            if (table === 'brokers') {
              return Promise.resolve({
                data: { id: 'broker-shoonya', code: filters.code ?? 'SHOONYA' },
                error: null,
              });
            }
            return Promise.resolve({ data: null, error: null });
          },
          single: () => {
            if (table === 'trades') {
              const found = db.trades.find((t) =>
                Object.entries(filters).every(([k, v]) => t[k] === v)
              );
              return Promise.resolve({
                data: found ?? null,
                error: found ? null : { message: 'Not found' },
              });
            }
            return Promise.resolve({ data: null, error: null });
          },
          then: (resolve: any, reject: any) => {
            if (table === 'trade_milestone_history') {
              const rows = db.trade_milestone_history.filter((h) =>
                Object.entries(filters).every(([k, v]) => h[k] === v)
              );
              return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
            }
            return Promise.resolve({ data: [], error: null }).then(resolve, reject);
          },
        };
        return chain;
      }),
      insert: vi.fn((payload: any) => {
        if (table === 'trade_milestone_history') {
          if (hasMissingCol(payload)) {
            return {
              select: () => ({
                single: () =>
                  Promise.resolve({ data: null, error: missingColError(table) }),
              }),
            };
          }
          const row = { id: `hist-${db.trade_milestone_history.length + 1}`, ...payload };
          db.trade_milestone_history.push(row);
          return {
            select: () => ({
              single: () => Promise.resolve({ data: { id: row.id }, error: null }),
            }),
          };
        }
        if (table === 'stop_loss_history') {
          db.stop_loss_history.push(payload);
          return Promise.resolve({ data: payload, error: null });
        }
        return Promise.resolve({ data: null, error: null });
      }),
      update: vi.fn((payload: any) => {
        const filters: Record<string, unknown> = {};
        const chain: any = {
          eq: (col: string, val: unknown) => {
            filters[col] = val;
            if (table === 'trades' && 'id' in filters && 'household_id' in filters) {
              if (hasMissingCol(payload)) {
                return Promise.resolve({ data: null, error: missingColError(table) });
              }
              const idx = db.trades.findIndex(
                (t) => t.id === filters.id && t.household_id === filters.household_id
              );
              if (idx >= 0) db.trades[idx] = { ...db.trades[idx], ...payload };
              return Promise.resolve({ data: null, error: null });
            }
            return chain;
          },
        };
        return chain;
      }),
    })),
  };

  return client;
}

describe('gemini-milestone-service', () => {
  beforeEach(() => {
    mockSupabase = buildSupabaseMock();
  });

  it('previews intraday auto-close P&L and skips auto-close for swing trades', async () => {
    const intradayJson = JSON.stringify({
      schema_version: '1.0',
      source: 'gemini_trading_skill',
      updated_at: '2026-12-21T15:04:32+05:30',
      portfolio_owner: 'me',
      broker: 'SHOONYA',
      exchange: 'NSE',
      symbol: 'PFC',
      trade_type: 'INTRADAY',
      direction: 'SHORT',
      entry_price: 309.4,
      initial_stop_loss: 312.6,
      exit_price: 308.05,
      quantity: 115,
      milestones: {
        milestone_1: {
          target_price: 306.2,
          status: 'PENDING',
          trailing_stop_loss_trigger: 309.05,
          trailing_stop_loss_limit: 309.4,
        },
      },
    });

    const intradayRes = await previewGeminiMilestones('hh-1', intradayJson);
    expect(intradayRes.valid).toBe(true);
    expect(intradayRes.autoClosePreview).toMatchObject({
      exitPrice: 308.05,
      grossPnl: 155.25,
      totalCharges: 24.42,
      netPnl: 130.83,
    });
    expect(intradayRes.autoCloseSkippedReason).toBeNull();

    const swingJson = JSON.stringify({
      schema_version: '1.0',
      broker: 'ZERODHA',
      exchange: 'NSE',
      symbol: 'INFY',
      trade_type: 'SWING',
      direction: 'LONG',
      entry_price: 1500,
      initial_stop_loss: 1450,
      exit_price: 1600,
      quantity: 10,
      milestones: {
        milestone_1: { target_price: 1580, status: 'PENDING', trailing_stop_loss: 1510 },
      },
    });

    const swingRes = await previewGeminiMilestones('hh-1', swingJson);
    expect(swingRes.valid).toBe(true);
    expect(swingRes.autoClosePreview).toBeNull();
    expect(swingRes.autoCloseSkippedReason).toMatch(/INTRADAY trades only/i);
  });

  it('persists trigger/limit with Migration 009 fallback, parses raw JSON string, and hydrates history', async () => {
    mockSupabase = buildSupabaseMock({
      trades: [{ id: 't-1', household_id: 'hh-1', current_stop_loss: 312.6, symbol: 'PFC' }],
      missingCols: true,
    });

    const rawJsonStr = JSON.stringify({
      symbol: 'PFC',
      milestones: {
        milestone_1: {
          target_price: 306.2,
          status: 'PENDING',
          trailing_stop_loss_trigger: 309.05,
          trailing_stop_loss_limit: 309.4,
        },
        milestone_2: {
          target_price: 304.6,
          status: 'PENDING',
          trailing_stop_loss_trigger: 306.2,
          trailing_stop_loss_limit: 306.55,
        },
        milestone_3: {
          target_price: 303.0,
          status: 'PENDING',
          trailing_stop_loss_trigger: 304.6,
          trailing_stop_loss_limit: 304.95,
        },
      },
    });

    const parsed = parseAndValidateGeminiJson(rawJsonStr);
    expect(parsed.success).toBe(true);

    const res = await applyGeminiMilestones('hh-1', 'user-1', 't-1', parsed.data!, rawJsonStr);
    expect(res.success).toBe(true);
    expect(res.historyEntryId).toBe('hist-1');
    expect(mockSupabase.db.trades[0].milestone1_trailing_sl).toBe(309.05);
    expect(mockSupabase.db.trades[0]).not.toHaveProperty('milestone1_trailing_sl_trigger');
    expect(typeof mockSupabase.db.trade_milestone_history[0].raw_gemini_input).toBe('object');

    const history = await getTradeMilestoneHistory('t-1');
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      milestone1TrailingSlTrigger: 309.05,
      milestone1TrailingSlLimit: 309.4,
      milestone2TrailingSlTrigger: 306.2,
      milestone2TrailingSlLimit: 306.55,
      milestone3TrailingSlTrigger: 304.6,
      milestone3TrailingSlLimit: 304.95,
    });
  });
});
