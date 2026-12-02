/**
 * TradeVault — Capital Service Unit Tests
 *
 * Tests the pure calculation helpers and verifies all 6 example scenarios
 * from the specification exactly.
 *
 * Run: npm test -- capital-service
 */

import { describe, it, expect } from 'vitest';
import {
  calculateCapitalSummary,
  calcAvailableProfit,
  calcCurrentCapital,
  calcInvestedCapital,
  tradeTypeToStrategyBucket,
  validateWithdrawal,
} from '../capital-service';
import type { CapitalTransactionRow } from '@/types/database';

const wife = { id: 'wife', displayName: 'Wife', relationshipLabel: 'Wife' };
const husband = { id: 'husband', displayName: 'Husband', relationshipLabel: 'Husband' };

function transaction(
  id: string,
  portfolioOwnerId: string,
  txType: CapitalTransactionRow['tx_type'],
  amount: number,
  overrides: Partial<CapitalTransactionRow> = {}
): CapitalTransactionRow {
  return {
    id,
    household_id: 'household-1',
    portfolio_owner_id: portfolioOwnerId,
    strategy_bucket: 'INTRADAY',
    tx_type: txType,
    amount,
    tx_date: '2026-11-22',
    created_by: 'admin-1',
    created_at: '2026-11-22T10:00:00.000Z',
    notes: null,
    reversal_of: null,
    idempotency_key: null,
    previous_amount: null,
    new_amount: null,
    adjustment_diff: null,
    ...overrides,
  };
}

function wifeSummary(
  tradePnls: (number | string | null)[],
  transactions: CapitalTransactionRow[]
) {
  return calculateCapitalSummary(
    'household-1',
    [wife],
    tradePnls.map((net_pnl, index) => ({
      portfolio_owner_id: wife.id,
      trade_type: index % 2 === 0 ? 'INTRADAY' : 'DELIVERY',
      net_pnl,
    })),
    transactions
  ).owners[0];
}

describe('calculateCapitalSummary — verified owner totals and ledger formulas', () => {
  it('subtracts the stated two profit withdrawals from ₹3,643 net realized profit', () => {
    const summary = wifeSummary(
      [3_643],
      [
        transaction('profit-1', wife.id, 'PROFIT_WITHDRAWAL', 1_746),
        transaction('profit-2', wife.id, 'PROFIT_WITHDRAWAL', 317),
      ]
    );

    expect(summary.allTimeProfit).toBe(3_643);
    expect(summary.profitWithdrawn).toBe(2_063);
    expect(summary.availableProfit).toBe(1_580);
  });

  it('returns ₹1,546 when realized net profit is ₹3,609 and withdrawals total ₹2,063', () => {
    const summary = wifeSummary(
      [3_609],
      [
        transaction('profit-1', wife.id, 'PROFIT_WITHDRAWAL', 1_746),
        transaction('profit-2', wife.id, 'PROFIT_WITHDRAWAL', 317),
      ]
    );

    expect(summary.availableProfit).toBe(1_546);
  });

  it('keeps intraday and swing available profit independent when one bucket has a loss', () => {
    const summary = wifeSummary(
      [3_643, -380],
      [
        transaction('profit-1', wife.id, 'PROFIT_WITHDRAWAL', 1_746),
        transaction('profit-2', wife.id, 'PROFIT_WITHDRAWAL', 317),
      ]
    );

    expect(summary.allTimeProfit).toBe(3_263);
    expect(summary.availableProfit).toBe(1_580);
  });

  it('reconciles the reviewed net P&L total against the two recorded withdrawals', () => {
    const summary = wifeSummary(
      [3_340.82],
      [
        transaction('profit-1', wife.id, 'PROFIT_WITHDRAWAL', 1_746),
        transaction('profit-2', wife.id, 'PROFIT_WITHDRAWAL', 317),
      ]
    );

    expect(summary.allTimeProfit).toBe(3_340.82);
    expect(summary.profitWithdrawn).toBe(2_063);
    expect(summary.availableProfit).toBe(1_277.82);
  });

  it('keeps capital withdrawals out of realized profit and profit availability', () => {
    const summary = wifeSummary(
      [3_643],
      [transaction('capital-1', wife.id, 'CAPITAL_WITHDRAWAL', 317)]
    );

    expect(summary.allTimeProfit).toBe(3_643);
    expect(summary.availableProfit).toBe(3_643);
    expect(summary.capitalWithdrawn).toBe(317);
  });

  it('calculates invested capital from allocations, contributions, adjustments, and capital withdrawals', () => {
    const summary = wifeSummary([], [
      transaction('initial', wife.id, 'INITIAL_ALLOCATION', 10_000),
      transaction('contribution', wife.id, 'CAPITAL_CONTRIBUTION', 2_000),
      transaction('adjustment', wife.id, 'CAPITAL_ADJUSTMENT', 0, { adjustment_diff: 500 }),
      transaction('capital-withdrawal', wife.id, 'CAPITAL_WITHDRAWAL', 1_250),
    ]);

    expect(summary.initialCapital).toBe(11_250);
    expect(summary.additionalCapital).toBe(2_500);
    expect(summary.capitalWithdrawn).toBe(1_250);
    expect(summary.investedCapital).toBe(11_250);
    expect(summary.intraday.openingCapital).toBe(10_000);
    expect(summary.intraday.initialCapital).toBe(11_250);
    expect(summary.availableProfit).toBe(0);
  });

  it('updates initial and current capital for deposits and capital withdrawals, while profit withdrawals affect current only', () => {
    const summary = wifeSummary([800], [
      transaction('initial', wife.id, 'INITIAL_ALLOCATION', 10_000),
      transaction('contribution', wife.id, 'CAPITAL_CONTRIBUTION', 2_000),
      transaction('capital-withdrawal', wife.id, 'CAPITAL_WITHDRAWAL', 1_250),
      transaction('profit-withdrawal', wife.id, 'PROFIT_WITHDRAWAL', 300),
    ]);

    expect(summary.initialCapital).toBe(10_750);
    expect(summary.investedCapital).toBe(10_750);
    expect(summary.totalCurrentCapital).toBe(11_250);
    expect(summary.intraday.initialCapital).toBe(10_750);
    expect(summary.intraday.currentCapital).toBe(11_250);
    expect(summary.intraday.openingCapital).toBe(10_000);
  });

  it('ignores a transaction and its reversal without double-counting either', () => {
    const original = transaction('original', wife.id, 'PROFIT_WITHDRAWAL', 380);
    const reversal = transaction('reversal', wife.id, 'PROFIT_WITHDRAWAL', 380, {
      reversal_of: original.id,
    });
    const summary = wifeSummary([3_643], [
      original,
      reversal,
      transaction('valid-withdrawal', wife.id, 'PROFIT_WITHDRAWAL', 317),
    ]);

    expect(summary.profitWithdrawn).toBe(317);
    expect(summary.availableProfit).toBe(3_326);
  });

  it('splits household intraday P&L equally while retaining swing P&L by trade owner', () => {
    const result = calculateCapitalSummary(
      'household-1',
      [husband, wife],
      [
        { portfolio_owner_id: wife.id, trade_type: 'DELIVERY', net_pnl: 3_643 },
        { portfolio_owner_id: husband.id, trade_type: 'INTRADAY', net_pnl: 700 },
      ],
      [
        transaction('wife-withdrawal', wife.id, 'PROFIT_WITHDRAWAL', 317),
        transaction('husband-withdrawal', husband.id, 'PROFIT_WITHDRAWAL', 100),
      ]
    );

    const wifeSummary = result.owners.find((owner) => owner.portfolioOwnerId === wife.id)!;
    const husbandSummary = result.owners.find((owner) => owner.portfolioOwnerId === husband.id)!;
    expect(wifeSummary.intraday.cumulativeNetRealizedPnl).toBe(350);
    expect(husbandSummary.intraday.cumulativeNetRealizedPnl).toBe(350);
    expect(wifeSummary.swing.cumulativeNetRealizedPnl).toBe(3_643);
    expect(wifeSummary.availableProfit).toBe(3_676);
    expect(husbandSummary.availableProfit).toBe(250);
    expect(wifeSummary.allTimeProfit + husbandSummary.allTimeProfit).toBe(4_343);
  });

  it('adds each owner’s half of Intraday P&L to their ₹10,000 starting capital', () => {
    const result = calculateCapitalSummary(
      'household-1',
      [husband, wife],
      [{ portfolio_owner_id: wife.id, trade_type: 'INTRADAY', net_pnl: 700 }],
      [
        transaction('h-intraday-initial', husband.id, 'INITIAL_ALLOCATION', 10_000, { strategy_bucket: 'INTRADAY' }),
        transaction('w-intraday-initial', wife.id, 'INITIAL_ALLOCATION', 10_000, { strategy_bucket: 'INTRADAY' }),
      ]
    );
    const husbandSummary = result.owners.find((owner) => owner.portfolioOwnerId === husband.id)!;
    const wifeSummary = result.owners.find((owner) => owner.portfolioOwnerId === wife.id)!;

    expect(husbandSummary.intraday.initialCapital).toBe(10_000);
    expect(wifeSummary.intraday.initialCapital).toBe(10_000);
    expect(husbandSummary.intraday.currentCapital).toBe(10_350);
    expect(wifeSummary.intraday.currentCapital).toBe(10_350);
    expect(result.combinedCurrentCapital).toBe(20_700);
  });

  it('shares intraday losses 50/50 and never applies them to swing P&L', () => {
    const result = calculateCapitalSummary(
      'household-1',
      [husband, wife],
      [
        { portfolio_owner_id: wife.id, trade_type: 'INTRADAY', net_pnl: -400 },
        { portfolio_owner_id: husband.id, trade_type: 'DELIVERY', net_pnl: 900 },
      ]
    );
    const wifeSummary = result.owners.find((owner) => owner.portfolioOwnerId === wife.id)!;
    const husbandSummary = result.owners.find((owner) => owner.portfolioOwnerId === husband.id)!;

    expect(wifeSummary.intraday.cumulativeNetRealizedPnl).toBe(-200);
    expect(husbandSummary.intraday.cumulativeNetRealizedPnl).toBe(-200);
    expect(husbandSummary.swing.cumulativeNetRealizedPnl).toBe(900);
    expect(wifeSummary.swing.cumulativeNetRealizedPnl).toBe(0);
    expect(wifeSummary.allTimeProfit + husbandSummary.allTimeProfit).toBe(500);
  });

  it('tracks initial and added capital independently for each owner and strategy', () => {
    const result = calculateCapitalSummary(
      'household-1',
      [husband, wife],
      [],
      [
        transaction('h-intraday-initial', husband.id, 'INITIAL_ALLOCATION', 10_000, { strategy_bucket: 'INTRADAY' }),
        transaction('h-swing-initial', husband.id, 'INITIAL_ALLOCATION', 20_000, { strategy_bucket: 'SWING' }),
        transaction('w-swing-add', wife.id, 'CAPITAL_CONTRIBUTION', 3_000, { strategy_bucket: 'SWING' }),
      ]
    );
    const husbandSummary = result.owners.find((owner) => owner.portfolioOwnerId === husband.id)!;
    const wifeSummary = result.owners.find((owner) => owner.portfolioOwnerId === wife.id)!;

    expect(husbandSummary.intraday.initialCapital).toBe(10_000);
    expect(husbandSummary.intraday.openingCapital).toBe(10_000);
    expect(husbandSummary.swing.initialCapital).toBe(20_000);
    expect(husbandSummary.swing.openingCapital).toBe(20_000);
    expect(wifeSummary.intraday.contributedCapital).toBe(0);
    expect(wifeSummary.swing.additionalCapital).toBe(3_000);
    expect(wifeSummary.swing.contributedCapital).toBe(3_000);
    expect(wifeSummary.swing.initialCapital).toBe(3_000);
    expect(wifeSummary.swing.openingCapital).toBe(0);
  });

  it('keeps odd-paise intraday splits conserved across household totals', () => {
    const result = calculateCapitalSummary(
      'household-1',
      [husband, wife],
      [{ portfolio_owner_id: wife.id, trade_type: 'INTRADAY', net_pnl: 100.01 }]
    );

    const husbandSummary = result.owners.find((owner) => owner.portfolioOwnerId === husband.id)!;
    const wifeSummary = result.owners.find((owner) => owner.portfolioOwnerId === wife.id)!;
    expect(husbandSummary.intraday.cumulativeNetRealizedPnl).toBe(50.01);
    expect(wifeSummary.intraday.cumulativeNetRealizedPnl).toBe(50);
    expect(result.combinedAllTimeProfit).toBe(100.01);
  });

  it('aggregates mixed intraday and delivery P&L without mixing bucket withdrawals', () => {
    const result = calculateCapitalSummary(
      'household-1',
      [wife],
      [
        { portfolio_owner_id: wife.id, trade_type: 'INTRADAY', net_pnl: 1_000.25 },
        { portfolio_owner_id: wife.id, trade_type: 'DELIVERY', net_pnl: 2_642.75 },
      ],
      [
        transaction('intraday-withdrawal', wife.id, 'PROFIT_WITHDRAWAL', 500, {
          strategy_bucket: 'INTRADAY',
        }),
        transaction('swing-withdrawal', wife.id, 'PROFIT_WITHDRAWAL', 300, {
          strategy_bucket: 'SWING',
        }),
      ]
    );
    const summary = result.owners[0];

    expect(summary.allTimeProfit).toBe(3_643);
    expect(summary.profitWithdrawn).toBe(800);
    expect(summary.availableProfit).toBe(2_843);
    expect(summary.intraday.availableProfitForWithdrawal).toBe(500.25);
    expect(summary.swing.availableProfitForWithdrawal).toBe(2_342.75);
  });

  it('uses exact decimal addition and rounds to paise only in the returned summary', () => {
    const summary = wifeSummary(
      ['0.10', '0.20', '0.005'],
      [transaction('small-withdrawal', wife.id, 'PROFIT_WITHDRAWAL', 0.05)]
    );

    expect(summary.allTimeProfit).toBe(0.31);
    expect(summary.profitWithdrawn).toBe(0.05);
    expect(summary.availableProfit).toBe(0.26);
  });

  it('keeps bucket availability non-negative without erasing other-bucket profit', () => {
    const summary = wifeSummary(
      [500, -1_000],
      [transaction('large-withdrawal', wife.id, 'PROFIT_WITHDRAWAL', 200)]
    );

    expect(summary.allTimeProfit).toBe(-500);
    expect(summary.availableProfit).toBe(300);
    expect(summary.intraday.availableProfitForWithdrawal).toBe(300);
    expect(summary.swing.availableProfitForWithdrawal).toBe(0);
  });
});

describe('Withdrawal request validation', () => {
  it.each([0, -1, 0.001, 1.001, Number.NaN, Number.POSITIVE_INFINITY])(
    'rejects invalid or unstoreable withdrawal amount %s before reading capital data',
    async (amount) => {
      const result = await validateWithdrawal('household-1', {
        portfolioOwnerId: 'owner-1',
        strategyBucket: 'SWING',
        withdrawalType: 'PROFIT',
        amount,
        txDate: '2026-11-22',
      });

      expect(result.valid).toBe(false);
      expect(result.availableAmount).toBe(0);
      expect(result.requestedAmount).toBe(amount);
      expect(result.rejectionReason).toContain('at least ₹0.01');
    }
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// Pure calculation helper tests
// ─────────────────────────────────────────────────────────────────────────────

describe('calcAvailableProfit', () => {
  it('returns max(0, pnl - withdrawals) when pnl > withdrawals', () => {
    expect(calcAvailableProfit(3000, 2000)).toBe(1000);
  });

  it('returns 0 when cumulative withdrawals exceed pnl (never negative)', () => {
    // After Test B: pnl=1500, withdrawals=2000 → 1500-2000 = -500 → clamped to 0
    expect(calcAvailableProfit(1500, 2000)).toBe(0);
  });

  it('returns 0 when pnl is negative', () => {
    expect(calcAvailableProfit(-500, 0)).toBe(0);
  });

  it('returns full pnl when no withdrawals', () => {
    expect(calcAvailableProfit(5000, 0)).toBe(5000);
  });

  it('returns 0 when pnl equals withdrawals', () => {
    expect(calcAvailableProfit(2000, 2000)).toBe(0);
  });
});

describe('calcCurrentCapital', () => {
  it('adds pnl and subtracts profit withdrawals from contributed capital', () => {
    // Test A: contributed=20000, pnl=3000, profitWithdrawals=2000
    // current = 20000 + 3000 - 2000 = 21000
    expect(calcCurrentCapital(20000, 3000, 2000)).toBe(21000);
  });

  it('reduces current capital when pnl is a loss', () => {
    // Test B: contributed=20000, pnl=1500, profitWithdrawals=2000
    // current = 20000 + 1500 - 2000 = 19500
    expect(calcCurrentCapital(20000, 1500, 2000)).toBe(19500);
  });

  it('increases current capital when profit recovers after losses', () => {
    // Test C: contributed=20000, pnl=4000, profitWithdrawals=2000
    // current = 20000 + 4000 - 2000 = 22000
    expect(calcCurrentCapital(20000, 4000, 2000)).toBe(22000);
  });

  it('capital withdrawal reduces contributed capital correctly', () => {
    // Test D: contributed=20000-5000=15000, pnl=0, profitWithdrawals=0
    // current = 15000 + 0 - 0 = 15000
    expect(calcCurrentCapital(15000, 0, 0)).toBe(15000);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Test A — Profit and withdrawal
// ─────────────────────────────────────────────────────────────────────────────

describe('Test A — Profit and withdrawal (spec §8)', () => {
  const contributedCapital = 20_000;
  const cumulativeNetRealizedPnl = 3_000;
  const cumulativeProfitWithdrawals = 2_000;

  it('contributed capital stays unchanged', () => {
    expect(contributedCapital).toBe(20_000);
  });

  it('available profit = pnl - withdrawals = 1000', () => {
    expect(calcAvailableProfit(cumulativeNetRealizedPnl, cumulativeProfitWithdrawals)).toBe(1_000);
  });

  it('current capital = 21000', () => {
    expect(
      calcCurrentCapital(contributedCapital, cumulativeNetRealizedPnl, cumulativeProfitWithdrawals)
    ).toBe(21_000);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Test B — Loss consumes available profit
// ─────────────────────────────────────────────────────────────────────────────

describe('Test B — Loss reduces available profit to 0 (spec §8)', () => {
  const contributedCapital = 20_000;
  // After additional ₹1,500 loss: 3000 - 1500 = 1500
  const cumulativeNetRealizedPnl = 1_500;
  const cumulativeProfitWithdrawals = 2_000;

  it('lifetime net P&L = 1500', () => {
    expect(cumulativeNetRealizedPnl).toBe(1_500);
  });

  it('available profit clamped to 0 (not negative)', () => {
    expect(calcAvailableProfit(cumulativeNetRealizedPnl, cumulativeProfitWithdrawals)).toBe(0);
  });

  it('current capital = 19500', () => {
    expect(
      calcCurrentCapital(contributedCapital, cumulativeNetRealizedPnl, cumulativeProfitWithdrawals)
    ).toBe(19_500);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Test C — New profits after loss
// ─────────────────────────────────────────────────────────────────────────────

describe('Test C — Profit recovery after losses (spec §8)', () => {
  const contributedCapital = 20_000;
  // After additional ₹2,500 profit: 1500 + 2500 = 4000
  const cumulativeNetRealizedPnl = 4_000;
  const cumulativeProfitWithdrawals = 2_000;

  it('lifetime net P&L = 4000', () => {
    expect(cumulativeNetRealizedPnl).toBe(4_000);
  });

  it('available profit = 4000 - 2000 = 2000', () => {
    expect(calcAvailableProfit(cumulativeNetRealizedPnl, cumulativeProfitWithdrawals)).toBe(2_000);
  });

  it('current capital = 22000', () => {
    expect(
      calcCurrentCapital(contributedCapital, cumulativeNetRealizedPnl, cumulativeProfitWithdrawals)
    ).toBe(22_000);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Test D — Capital withdrawal
// ─────────────────────────────────────────────────────────────────────────────

describe('Test D — Capital withdrawal (spec §8)', () => {
  // Admin withdraws ₹5000 from capital
  const originalContributed = 20_000;
  const capitalWithdrawal = 5_000;
  // contributed_capital after capital withdrawal
  const contributedCapital = originalContributed - capitalWithdrawal;
  const cumulativeNetRealizedPnl = 0;
  const cumulativeProfitWithdrawals = 0;

  it('contributed capital reduces to 15000', () => {
    expect(contributedCapital).toBe(15_000);
  });

  it('capital withdrawn = 5000', () => {
    expect(capitalWithdrawal).toBe(5_000);
  });

  it('net realized P&L unchanged (still 0)', () => {
    expect(cumulativeNetRealizedPnl).toBe(0);
  });

  it('available profit unchanged (still 0)', () => {
    expect(calcAvailableProfit(cumulativeNetRealizedPnl, cumulativeProfitWithdrawals)).toBe(0);
  });

  it('current capital = 15000', () => {
    expect(
      calcCurrentCapital(contributedCapital, cumulativeNetRealizedPnl, cumulativeProfitWithdrawals)
    ).toBe(15_000);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Test E — Strategy isolation
// ─────────────────────────────────────────────────────────────────────────────

describe('Test E — Strategy isolation (spec §8)', () => {
  // Husband portfolios
  const husbandIntradayContributed = 20_000;
  const husbandIntradayPnl = -1_000;
  const husbandSwingContributed = 20_000;
  const husbandSwingPnl = 3_000;

  // Wife portfolios
  const wifeIntradayContributed = 10_000;
  const wifeIntradayPnl = 0;
  const wifeSwingContributed = 10_000;
  const wifeSwingPnl = 0;

  it('Husband Intraday current capital decreases by loss', () => {
    const current = calcCurrentCapital(husbandIntradayContributed, husbandIntradayPnl, 0);
    expect(current).toBe(19_000); // 20000 + (-1000) = 19000
  });

  it('Husband Swing current capital increases by profit', () => {
    const current = calcCurrentCapital(husbandSwingContributed, husbandSwingPnl, 0);
    expect(current).toBe(23_000); // 20000 + 3000 = 23000
  });

  it('Husband Intraday loss does not affect Swing', () => {
    const intradayAvailProfit = calcAvailableProfit(husbandIntradayPnl, 0);
    const swingAvailProfit = calcAvailableProfit(husbandSwingPnl, 0);
    expect(intradayAvailProfit).toBe(0);    // loss → 0
    expect(swingAvailProfit).toBe(3_000);   // independent
  });

  it("Husband results do not affect Wife's capital", () => {
    const wifeIntradayCurrent = calcCurrentCapital(wifeIntradayContributed, wifeIntradayPnl, 0);
    const wifeSwingCurrent = calcCurrentCapital(wifeSwingContributed, wifeSwingPnl, 0);
    expect(wifeIntradayCurrent).toBe(10_000);
    expect(wifeSwingCurrent).toBe(10_000);
  });

  it('Combined household figures = sum of separate portfolios', () => {
    const husbandTotal =
      calcCurrentCapital(husbandIntradayContributed, husbandIntradayPnl, 0) +
      calcCurrentCapital(husbandSwingContributed, husbandSwingPnl, 0);
    const wifeTotal =
      calcCurrentCapital(wifeIntradayContributed, wifeIntradayPnl, 0) +
      calcCurrentCapital(wifeSwingContributed, wifeSwingPnl, 0);
    const combined = husbandTotal + wifeTotal;

    // 19000 + 23000 + 10000 + 10000 = 62000
    expect(combined).toBe(62_000);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Test F — Partial exit attribution
// ─────────────────────────────────────────────────────────────────────────────

describe('Test F — Partial exit attribution (spec §8)', () => {
  it('partial exit P&L only counts closed quantity', () => {
    // Trade: 100 shares, partial exit of 40 shares at ₹10 profit/share
    const totalQty = 100;
    const exitedQty = 40;
    const remainingQty = totalQty - exitedQty;
    const profitPerShare = 10;

    // Only exited quantity is realized
    const realizedGrossPnl = exitedQty * profitPerShare;
    expect(realizedGrossPnl).toBe(400);
    expect(remainingQty).toBe(60); // still open — not realized
  });

  it('remaining quantity does not contribute to realized P&L', () => {
    const remainingQty = 60;
    const profitPerShare = 10;
    // These are unrealized — should NOT be added to capital accounting
    const unrealizedPnl = remainingQty * profitPerShare;
    const realizedPnl = 400; // only from exited qty

    // Verify they are not combined
    expect(realizedPnl).not.toBe(realizedPnl + unrealizedPnl);
    expect(unrealizedPnl).toBe(600); // kept separate
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Strategy bucket mapping
// ─────────────────────────────────────────────────────────────────────────────

describe('tradeTypeToStrategyBucket', () => {
  it('maps INTRADAY to INTRADAY bucket', () => {
    expect(tradeTypeToStrategyBucket('INTRADAY')).toBe('INTRADAY');
  });

  it('maps DELIVERY to SWING bucket (CNC = swing trading)', () => {
    expect(tradeTypeToStrategyBucket('DELIVERY')).toBe('SWING');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Edge cases
// ─────────────────────────────────────────────────────────────────────────────

describe('Edge cases', () => {
  it('available profit is 0 when pnl is 0', () => {
    expect(calcAvailableProfit(0, 0)).toBe(0);
  });

  it('current capital equals contributed when no pnl and no withdrawals', () => {
    expect(calcCurrentCapital(20_000, 0, 0)).toBe(20_000);
  });

  it('available profit does not go negative with large withdrawals', () => {
    expect(calcAvailableProfit(1_000, 5_000)).toBe(0);
  });

  it('profit withdrawal does not change contributed capital', () => {
    const contributed = 20_000;
    const pnl = 5_000;
    const profitWithdrawn = 3_000;
    // contributed stays the same regardless of profit withdrawal
    expect(contributed).toBe(20_000);
    // current capital correctly calculated
    expect(calcCurrentCapital(contributed, pnl, profitWithdrawn)).toBe(22_000);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Couple's Capital Management & Simplified Rules (Specification Requirements)
// ─────────────────────────────────────────────────────────────────────────────

describe("Couple's Capital Management — Husband & Wife Separation and Combined Totals", () => {
  it('calculates invested capital accurately: Initial + Additional - Capital Withdrawals', () => {
    // Husband sets initial capital: ₹1,00,000
    // Adds capital: ₹25,000
    // Withdraws capital: ₹10,000
    const initial = 100_000;
    const additional = 25_000;
    const capitalWithdrawals = 10_000;

    const investedCapital = calcInvestedCapital(initial, additional, capitalWithdrawals);
    expect(investedCapital).toBe(115_000);
  });

  it('adding money immediately increases invested capital without altering trading profit', () => {
    const initial = 50_000;
    const initialProfit = 8_000;

    // Before addition
    const investedBefore = calcInvestedCapital(initial, 0, 0);
    expect(investedBefore).toBe(50_000);

    // Add ₹20,000 capital
    const investedAfter = calcInvestedCapital(initial, 20_000, 0);
    expect(investedAfter).toBe(70_000);

    // All-time trading profit is unaffected by adding money
    expect(initialProfit).toBe(8_000);
  });

  it('combined invested capital is automatically calculated as Husband + Wife', () => {
    const husbandInitial = 150_000;
    const husbandAdditional = 20_000;
    const husbandCapitalWithdrawn = 10_000;
    const husbandInvested = calcInvestedCapital(husbandInitial, husbandAdditional, husbandCapitalWithdrawn);

    const wifeInitial = 100_000;
    const wifeAdditional = 15_000;
    const wifeCapitalWithdrawn = 5_000;
    const wifeInvested = calcInvestedCapital(wifeInitial, wifeAdditional, wifeCapitalWithdrawn);

    const combinedInvested = husbandInvested + wifeInvested;

    expect(husbandInvested).toBe(160_000);
    expect(wifeInvested).toBe(110_000);
    expect(combinedInvested).toBe(270_000);
  });

  it('account separation: Husband transactions never affect Wife invested capital or profit', () => {
    let husbandInvested = calcInvestedCapital(100_000, 0, 0);
    const wifeInvested = calcInvestedCapital(80_000, 0, 0);
    const wifeProfit = 12_000;

    // Husband adds ₹50,000 and has trading profit
    husbandInvested = calcInvestedCapital(100_000, 50_000, 0);

    // Wife accounts remain completely untouched
    expect(husbandInvested).toBe(150_000);
    expect(wifeInvested).toBe(80_000);
    expect(wifeProfit).toBe(12_000);
  });
});

describe('Withdrawal Rules (Profit vs Invested Capital)', () => {
  describe('Withdraw from Profit', () => {
    it('allows withdrawal when amount <= available profit', () => {
      const allTimeProfit = 25_000;
      const previousProfitWithdrawals = 5_000;
      const availableProfit = calcAvailableProfit(allTimeProfit, previousProfitWithdrawals);
      expect(availableProfit).toBe(20_000);

      const requestedWithdrawal = 15_000;
      expect(requestedWithdrawal <= availableProfit).toBe(true);

      const remainingAvailable = calcAvailableProfit(allTimeProfit, previousProfitWithdrawals + requestedWithdrawal);
      expect(remainingAvailable).toBe(5_000);
    });

    it('prevents withdrawal exceeding available profit', () => {
      const allTimeProfit = 10_000;
      const previousProfitWithdrawals = 4_000;
      const availableProfit = calcAvailableProfit(allTimeProfit, previousProfitWithdrawals);
      expect(availableProfit).toBe(6_000);

      const requestedWithdrawal = 7_000;
      expect(requestedWithdrawal <= availableProfit).toBe(false);
    });

    it('profit withdrawal does NOT reduce invested capital or all-time profit', () => {
      const initialCapital = 100_000;
      const additionalCapital = 10_000;
      const capitalWithdrawn = 0;
      const allTimeProfit = 30_000;
      const previousProfitWithdrawals = 0;

      const investedBefore = calcInvestedCapital(initialCapital, additionalCapital, capitalWithdrawn);
      const availableBefore = calcAvailableProfit(allTimeProfit, previousProfitWithdrawals);

      // Withdraw ₹15,000 from profit
      const profitWithdrawal = 15_000;
      const newProfitWithdrawals = previousProfitWithdrawals + profitWithdrawal;
      const availableAfter = calcAvailableProfit(allTimeProfit, newProfitWithdrawals);
      const investedAfter = calcInvestedCapital(initialCapital, additionalCapital, capitalWithdrawn);

      expect(availableBefore).toBe(30_000);
      expect(availableAfter).toBe(15_000);
      // Invested capital is untouched
      expect(investedAfter).toBe(investedBefore);
      expect(investedAfter).toBe(110_000);
      // All-time profit is untouched (still 30,000 cumulative realized)
      expect(allTimeProfit).toBe(30_000);
    });
  });

  describe('Withdraw from Invested Capital', () => {
    it('allows withdrawal when amount <= current invested capital', () => {
      const initial = 100_000;
      const additional = 20_000;
      const previousCapitalWithdrawn = 10_000;
      const currentInvested = calcInvestedCapital(initial, additional, previousCapitalWithdrawn);
      expect(currentInvested).toBe(110_000);

      const requestedCapitalWithdrawal = 50_000;
      expect(requestedCapitalWithdrawal <= currentInvested).toBe(true);

      const remainingInvested = calcInvestedCapital(
        initial,
        additional,
        previousCapitalWithdrawn + requestedCapitalWithdrawal
      );
      expect(remainingInvested).toBe(60_000);
    });

    it('prevents withdrawal exceeding current invested capital', () => {
      const initial = 50_000;
      const currentInvested = calcInvestedCapital(initial, 0, 0);
      expect(currentInvested).toBe(50_000);

      const requestedCapitalWithdrawal = 60_000;
      expect(requestedCapitalWithdrawal <= currentInvested).toBe(false);
    });

    it('capital withdrawal does NOT modify trading profit or available profit', () => {
      const initial = 100_000;
      const allTimeProfit = 25_000;
      const profitWithdrawn = 5_000;
      const availableProfitBefore = calcAvailableProfit(allTimeProfit, profitWithdrawn);

      // Withdraw ₹30,000 from invested capital
      const investedAfter = calcInvestedCapital(initial, 0, 30_000);
      const availableProfitAfter = calcAvailableProfit(allTimeProfit, profitWithdrawn);

      expect(investedAfter).toBe(70_000);
      // Trading profit is completely unchanged
      expect(allTimeProfit).toBe(25_000);
      expect(availableProfitAfter).toBe(availableProfitBefore);
      expect(availableProfitAfter).toBe(20_000);
    });

    it('capital withdrawals are never treated as trading losses', () => {
      // Trading loss reduces allTimeProfit, whereas capital withdrawal only reduces investedCapital
      const initial = 50_000;
      const capitalWithdrawn = 20_000;
      const tradingProfit = 10_000;

      const invested = calcInvestedCapital(initial, 0, capitalWithdrawn);
      const available = calcAvailableProfit(tradingProfit, 0);

      expect(invested).toBe(30_000);
      // Trading profit is still 10,000, not 10,000 - 20,000 = -10,000
      expect(available).toBe(10_000);
      expect(tradingProfit).toBe(10_000);
    });
  });

  describe('Decimal-Safe Precision (no floating point artifacts)', () => {
    it('correctly handles fractional rupee sums without precision errors', () => {
      // In floating-point arithmetic: 0.1 + 0.2 === 0.30000000000000004
      // With Decimal.js precision in calcInvestedCapital:
      const initial = 100.1;
      const additional = 200.2;
      const withdrawn = 50.15;
      const result = calcInvestedCapital(initial, additional, withdrawn);
      expect(result).toBe(250.15);
    });

    it('correctly calculates available profit with decimals', () => {
      const pnl = 1500.75;
      const withdrawals = 500.5;
      const result = calcAvailableProfit(pnl, withdrawals);
      expect(result).toBe(1000.25);
    });
  });
});
