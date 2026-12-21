import { describe, it, expect } from 'vitest';
import {
  buildGeminiMilestoneDiff,
  computeTargetRMultiple,
  formatMilestoneSllCopyText,
  mapDbTradeToDomain,
} from '../normalize-trade';
import { parseAndValidateGeminiJson } from '@/lib/validation/gemini-schema';

describe('normalize-trade helpers', () => {
  it('maps DB rows to canonical camelCase Trade objects with fallback trigger/limit values', () => {
    const personMap = new Map([
      ['p1', { id: 'p1', displayName: 'Husband', relationshipLabel: 'Husband' }],
    ]);

    const mapped = mapDbTradeToDomain(
      {
        id: 't1',
        household_id: 'h1',
        portfolio_owner_id: 'p1',
        broker_id: 'a2000000-0000-0000-0000-000000000002',
        symbol: 'PFC',
        exchange: 'NSE',
        trade_type: 'INTRADAY',
        direction: 'SHORT',
        quantity: 115,
        entry_price: '309.40',
        entry_at: '2026-12-21T09:44:50+05:30',
        initial_stop_loss: '312.60',
        milestone1_target: '306.20',
        milestone1_trailing_sl: '309.05',
        status: 'OPEN',
        calculation_status: 'ESTIMATED',
        total_charges: 0,
      },
      {
        personMap,
        fallbackTriggerLimits: {
          milestone1_trailing_sl_trigger: 309.05,
          milestone1_trailing_sl_limit: 309.4,
          milestone2_trailing_sl_trigger: null,
          milestone2_trailing_sl_limit: null,
          milestone3_trailing_sl_trigger: null,
          milestone3_trailing_sl_limit: null,
        },
      }
    );

    expect(mapped.entryPrice).toBe(309.4);
    expect(mapped.milestone1Target).toBe(306.2);
    expect(mapped.milestone1TrailingSlTrigger).toBe(309.05);
    expect(mapped.milestone1TrailingSlLimit).toBe(309.4);
    expect(mapped.portfolioOwner?.displayName).toBe('Husband');
    expect(mapped.broker?.code).toBe('SHOONYA');
  });

  it('formats SL-L clipboard copy text accurately for LONG and SHORT', () => {
    expect(
      formatMilestoneSllCopyText({
        symbol: 'PFC',
        direction: 'SHORT',
        slLabel: 'SL1',
        trigger: 309.05,
        limit: 309.4,
      })
    ).toBe('PFC BUY SL-L (SL1) | Trigger: 309.05 | Limit: 309.40');

    expect(
      formatMilestoneSllCopyText({
        symbol: 'INFY',
        direction: 'LONG',
        slLabel: 'SL2',
        trigger: 1510,
        limit: null,
      })
    ).toBe('INFY SELL SL-L (SL2) | Trigger: 1510.00');
  });

  it('computes derived target R-multiples for LONG and SHORT without fabricating missing values', () => {
    expect(
      computeTargetRMultiple({
        direction: 'SHORT',
        entryPrice: 309.4,
        initialStopLoss: 312.6,
        targetPrice: 306.2,
      })
    ).toBe(1);

    expect(
      computeTargetRMultiple({
        direction: 'LONG',
        entryPrice: 200,
        initialStopLoss: 190,
        targetPrice: 225,
      })
    ).toBe(2.5);

    expect(
      computeTargetRMultiple({
        direction: 'LONG',
        entryPrice: 200,
        initialStopLoss: null,
        targetPrice: 220,
      })
    ).toBeNull();
  });

  it('computes accurate before-vs-after diff rows for Gemini milestone updates', () => {
    const incoming = parseAndValidateGeminiJson({
      milestones: {
        milestone_1: {
          target_price: 306.2,
          status: 'REACHED',
          trailing_stop_loss_trigger: 309.05,
          trailing_stop_loss_limit: 309.45,
        },
      },
      current_trailing_stop_loss: 309.05,
    });
    expect(incoming.success).toBe(true);

    const diff = buildGeminiMilestoneDiff(
      {
        milestone1Target: 306.2,
        milestone1TrailingSlTrigger: 309.05,
        milestone1TrailingSlLimit: 309.4,
        currentStopLoss: 312.6,
      },
      incoming.data!
    );

    expect(diff.find((r) => r.field === 'M1 Target')?.changed).toBe(false);
    expect(diff.find((r) => r.field === 'SL1 Limit')).toMatchObject({
      before: 309.4,
      after: 309.45,
      changed: true,
    });
    expect(diff.find((r) => r.field === 'Active Trailing SL')).toMatchObject({
      before: 312.6,
      after: 309.05,
      changed: true,
    });
  });
});
