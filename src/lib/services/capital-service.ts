/**
 * TradeVault — Capital Service
 *
 * Server-side service for the Capital & Profit Management module.
 *
 * Key invariants:
 * - Realized net P&L is derived from trades.net_pnl (single source of truth).
 * - capital_transactions is append-only; corrections via reversal records.
 * - Monetary calculations use Decimal; values are stored as NUMERIC(16,2).
 * - Strategy bucket mapping: INTRADAY → 'INTRADAY', DELIVERY → 'SWING'
 *
 * Formulas (per owner + strategy bucket):
 *   contributed_capital = Σ(INITIAL + CONTRIBUTION) + Σ(adjustment_diff) - Σ(CAPITAL_WITHDRAWAL)
 *   available_profit = max(0, net_realized_pnl - profit_withdrawals)
 *   current_capital = contributed_capital + net_realized_pnl - profit_withdrawals
 */

import { createSupabaseServerClient } from '@/lib/supabase/server';
import { measureAsync } from '@/lib/perf';
import { Decimal, toDecimal, roundToINR } from '@/lib/calculations/decimal-utils';
import type {
  StrategyBucket,
  CapitalTxType,
  CapitalTransaction,
  StrategyCapitalSummary,
  OwnerCapitalSummary,
  HouseholdCapitalSummary,
  CreateCapitalTransactionInput,
  RecordWithdrawalInput,
  WithdrawalValidation,
} from '@/types/capital';
import { tradeTypeToStrategyBucket } from '@/types/capital';
import { getWithdrawalLimit, isValidWithdrawalAmount } from '@/lib/capital/withdrawal';
import type { OpenPositionInvestment } from '@/lib/capital/portfolio-metrics';
import { findIntradayProfitShareOwners, splitIntradayPnl50_50 } from '@/lib/capital/intraday-pnl';
import type { CapitalTransactionRow } from '@/types/database';

// ─────────────────────────────────────────────────────────────────────────────
// Row mapper
// ─────────────────────────────────────────────────────────────────────────────

function mapRow(row: CapitalTransactionRow): CapitalTransaction {
  return {
    id: row.id,
    householdId: row.household_id,
    portfolioOwnerId: row.portfolio_owner_id,
    strategyBucket: row.strategy_bucket as StrategyBucket,
    txType: row.tx_type as CapitalTxType,
    amount: Number(row.amount),
    txDate: row.tx_date,
    createdBy: row.created_by,
    createdAt: row.created_at,
    notes: row.notes,
    reversalOf: row.reversal_of,
    idempotencyKey: row.idempotency_key,
    previousAmount: row.previous_amount != null ? Number(row.previous_amount) : null,
    newAmount: row.new_amount != null ? Number(row.new_amount) : null,
    adjustmentDiff: row.adjustment_diff != null ? Number(row.adjustment_diff) : null,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Empty strategy summary (for owners with no transactions yet)
// ─────────────────────────────────────────────────────────────────────────────

function emptyStrategySummary(
  portfolioOwnerId: string,
  strategyBucket: StrategyBucket
): StrategyCapitalSummary {
  return {
    portfolioOwnerId,
    strategyBucket,
    initialCapital: 0,
    openingCapital: 0,
    additionalCapital: 0,
    contributedCapital: 0,
    cumulativeNetRealizedPnl: 0,
    cumulativeProfitWithdrawals: 0,
    cumulativeCapitalWithdrawals: 0,
    availableProfitForWithdrawal: 0,
    currentCapital: 0,
    closedTradeCount: 0,
    hasCapitalHistory: false,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Pure In-Memory Capital Summary Calculation
// ─────────────────────────────────────────────────────────────────────────────

export function calculateCapitalSummary(
  householdId: string,
  persons: { id: string; displayName: string; relationshipLabel: string }[],
  closedTrades: { portfolio_owner_id: string; trade_type: string; net_pnl: number | string | null }[],
  txRows?: CapitalTransactionRow[] | null
): HouseholdCapitalSummary {
  // Aggregate trade P&L in memory: key = `${ownerId}_${strategyBucket}`.
  const pnlMap = new Map<string, { netPnl: Decimal; count: number }>();
  const ownerPnlMap = new Map<string, Decimal>();
  const intradayShareOwners = findIntradayProfitShareOwners(persons);
  let householdIntradayPnl = new Decimal(0);
  let householdIntradayTradeCount = 0;

  for (const t of closedTrades) {
    if (t.net_pnl != null) {
      const bucket = tradeTypeToStrategyBucket(t.trade_type as 'INTRADAY' | 'DELIVERY');
      const tradePnl = toDecimal(t.net_pnl);

      if (bucket === 'INTRADAY' && intradayShareOwners) {
        householdIntradayPnl = householdIntradayPnl.plus(tradePnl);
        householdIntradayTradeCount += 1;
        continue;
      }

      const key = `${t.portfolio_owner_id}_${bucket}`;
      const existing = pnlMap.get(key) ?? { netPnl: new Decimal(0), count: 0 };
      existing.netPnl = existing.netPnl.plus(tradePnl);
      existing.count += 1;
      pnlMap.set(key, existing);

      const ownerTotal = ownerPnlMap.get(t.portfolio_owner_id) ?? new Decimal(0);
      ownerPnlMap.set(t.portfolio_owner_id, ownerTotal.plus(tradePnl));
    }
  }

  if (intradayShareOwners) {
    const shares = splitIntradayPnl50_50(householdIntradayPnl);
    for (const [ownerId, share] of [
      [intradayShareOwners.husbandId, shares.husbandShare],
      [intradayShareOwners.wifeId, shares.wifeShare],
    ] as const) {
      const key = `${ownerId}_INTRADAY`;
      pnlMap.set(key, {
        netPnl: toDecimal(share),
        count: householdIntradayTradeCount,
      });
      const ownerTotal = ownerPnlMap.get(ownerId) ?? new Decimal(0);
      ownerPnlMap.set(ownerId, ownerTotal.plus(toDecimal(share)));
    }
  }

  // Aggregate Capital Transactions (ledger)
  interface LedgerTotals {
    contributedCapital: Decimal;
    profitWithdrawals: Decimal;
    capitalWithdrawals: Decimal;
    initialCapital: Decimal;
    additionalCapital: Decimal;
  }
  const ledgerMap = new Map<string, LedgerTotals>();
  const ownerLedgerMap = new Map<string, LedgerTotals>();
  const capitalHistoryKeys = new Set<string>();

  for (const tx of txRows ?? []) {
    const bucket = tx.strategy_bucket || 'INTRADAY';
    capitalHistoryKeys.add(`${tx.portfolio_owner_id}_${bucket}`);
  }

  const initLedger = (): LedgerTotals => ({
    contributedCapital: new Decimal(0),
    profitWithdrawals: new Decimal(0),
    capitalWithdrawals: new Decimal(0),
    initialCapital: new Decimal(0),
    additionalCapital: new Decimal(0),
  });

  if (txRows && txRows.length > 0) {
    // Collect reversed IDs so we exclude nullified transactions
    const reversedIds = new Set<string>();
    txRows.forEach((r) => {
      if (r.reversal_of) reversedIds.add(r.reversal_of);
    });

    for (const tx of txRows) {
      if (reversedIds.has(tx.id) || tx.reversal_of) continue; // skip reversed source records and reversal audit records

      const bucket = tx.strategy_bucket || 'INTRADAY';
      const key = `${tx.portfolio_owner_id}_${bucket}`;
      const current = ledgerMap.get(key) ?? initLedger();
      const ownerCurrent = ownerLedgerMap.get(tx.portfolio_owner_id) ?? initLedger();

      const amt = toDecimal(tx.amount);
      switch (tx.tx_type) {
        case 'INITIAL_ALLOCATION':
          current.initialCapital = current.initialCapital.plus(amt);
          current.contributedCapital = current.contributedCapital.plus(amt);
          ownerCurrent.initialCapital = ownerCurrent.initialCapital.plus(amt);
          ownerCurrent.contributedCapital = ownerCurrent.contributedCapital.plus(amt);
          break;
        case 'CAPITAL_CONTRIBUTION':
          current.additionalCapital = current.additionalCapital.plus(amt);
          current.contributedCapital = current.contributedCapital.plus(amt);
          ownerCurrent.additionalCapital = ownerCurrent.additionalCapital.plus(amt);
          ownerCurrent.contributedCapital = ownerCurrent.contributedCapital.plus(amt);
          break;
        case 'CAPITAL_ADJUSTMENT': {
          const diff = toDecimal(tx.adjustment_diff ?? 0);
          if (diff.greaterThan(0)) {
            current.additionalCapital = current.additionalCapital.plus(diff);
            ownerCurrent.additionalCapital = ownerCurrent.additionalCapital.plus(diff);
          }
          current.contributedCapital = current.contributedCapital.plus(diff);
          ownerCurrent.contributedCapital = ownerCurrent.contributedCapital.plus(diff);
          break;
        }
        case 'CAPITAL_WITHDRAWAL':
          current.contributedCapital = current.contributedCapital.minus(amt);
          current.capitalWithdrawals = current.capitalWithdrawals.plus(amt);
          ownerCurrent.contributedCapital = ownerCurrent.contributedCapital.minus(amt);
          ownerCurrent.capitalWithdrawals = ownerCurrent.capitalWithdrawals.plus(amt);
          break;
        case 'PROFIT_WITHDRAWAL':
          current.profitWithdrawals = current.profitWithdrawals.plus(amt);
          ownerCurrent.profitWithdrawals = ownerCurrent.profitWithdrawals.plus(amt);
          break;
      }
      ledgerMap.set(key, current);
      ownerLedgerMap.set(tx.portfolio_owner_id, ownerCurrent);
    }
  }

  // Build per-owner summaries
  const ownerSummaries: OwnerCapitalSummary[] = persons.map((person) => {
    const buildBucket = (bucket: StrategyBucket): StrategyCapitalSummary => {
      const key = `${person.id}_${bucket}`;
      const pnl = pnlMap.get(key) ?? { netPnl: new Decimal(0), count: 0 };
      const ledger = ledgerMap.get(key) ?? initLedger();

      const availableProfit = Decimal.max(0, pnl.netPnl.minus(ledger.profitWithdrawals));
      const currentCapital = ledger.contributedCapital.plus(pnl.netPnl).minus(ledger.profitWithdrawals);

      return {
        portfolioOwnerId: person.id,
        strategyBucket: bucket,
        initialCapital: roundToINR(ledger.contributedCapital).toNumber(),
        openingCapital: roundToINR(ledger.initialCapital).toNumber(),
        additionalCapital: roundToINR(ledger.additionalCapital).toNumber(),
        contributedCapital: roundToINR(ledger.contributedCapital).toNumber(),
        cumulativeNetRealizedPnl: roundToINR(pnl.netPnl).toNumber(),
        cumulativeProfitWithdrawals: roundToINR(ledger.profitWithdrawals).toNumber(),
        cumulativeCapitalWithdrawals: roundToINR(ledger.capitalWithdrawals).toNumber(),
        availableProfitForWithdrawal: roundToINR(availableProfit).toNumber(),
        currentCapital: roundToINR(currentCapital).toNumber(),
        closedTradeCount: pnl.count,
        hasCapitalHistory: capitalHistoryKeys.has(key),
      };
    };

    const intraday = buildBucket('INTRADAY');
    const swing = buildBucket('SWING');

    const ownerLedger = ownerLedgerMap.get(person.id) ?? initLedger();
    const ownerPnl = ownerPnlMap.get(person.id) ?? new Decimal(0);

    // Couple's Capital Management Definitions:
    // Invested Capital = Initial Capital + Additional Capital - Capital Withdrawals
    const investedCapitalDec = ownerLedger.contributedCapital;
    // All-time Profit = Lifetime cumulative net realized P&L from completed trades
    const allTimeProfitDec = ownerPnl;
    // Keep withdrawal limits isolated by strategy, then total available balances.
    const availableProfitDec = toDecimal(intraday.availableProfitForWithdrawal)
      .plus(toDecimal(swing.availableProfitForWithdrawal));
    // Current total capital / equity
    const currentCapitalDec = investedCapitalDec.plus(allTimeProfitDec).minus(ownerLedger.profitWithdrawals);

    const investedCapital = roundToINR(investedCapitalDec).toNumber();
    const allTimeProfit = roundToINR(allTimeProfitDec).toNumber();
    const availableProfit = roundToINR(availableProfitDec).toNumber();
    const currentCapital = roundToINR(currentCapitalDec).toNumber();
    const initialCapital = roundToINR(ownerLedger.contributedCapital).toNumber();
    const additionalCapital = roundToINR(ownerLedger.additionalCapital).toNumber();
    const profitWithdrawn = roundToINR(ownerLedger.profitWithdrawals).toNumber();
    const capitalWithdrawn = roundToINR(ownerLedger.capitalWithdrawals).toNumber();

    return {
      portfolioOwnerId: person.id,
      displayName: person.displayName,
      relationshipLabel: person.relationshipLabel,
      investedCapital,
      availableProfit,
      allTimeProfit,
      initialCapital,
      additionalCapital,
      profitWithdrawn,
      capitalWithdrawn,
      intraday,
      swing,
      totalContributedCapital: investedCapital,
      totalCurrentCapital: currentCapital,
      totalNetRealizedPnl: allTimeProfit,
      totalAvailableProfitForWithdrawal: availableProfit,
      totalProfitWithdrawn: profitWithdrawn,
      totalCapitalWithdrawn: capitalWithdrawn,
    };
  });

  const combinedInvestedCapitalDec = ownerSummaries.reduce(
    (sum, o) => sum.plus(toDecimal(o.investedCapital)),
    new Decimal(0)
  );
  const combinedAllTimeProfitDec = ownerSummaries.reduce(
    (sum, o) => sum.plus(toDecimal(o.allTimeProfit)),
    new Decimal(0)
  );
  const combinedAvailableProfitDec = ownerSummaries.reduce(
    (sum, o) => sum.plus(toDecimal(o.availableProfit)),
    new Decimal(0)
  );
  const combinedCurrentCapitalDec = ownerSummaries.reduce(
    (sum, o) => sum.plus(toDecimal(o.totalCurrentCapital)),
    new Decimal(0)
  );

  const combinedInvestedCapital = roundToINR(combinedInvestedCapitalDec).toNumber();
  const combinedAllTimeProfit = roundToINR(combinedAllTimeProfitDec).toNumber();
  const combinedAvailableProfit = roundToINR(combinedAvailableProfitDec).toNumber();
  const combinedCurrentCapital = roundToINR(combinedCurrentCapitalDec).toNumber();

  return {
    householdId,
    owners: ownerSummaries,
    combinedInvestedCapital,
    combinedAvailableProfit,
    combinedAllTimeProfit,
    combinedContributedCapital: combinedInvestedCapital,
    combinedCurrentCapital,
    combinedNetRealizedPnl: combinedAllTimeProfit,
    combinedAvailableProfitForWithdrawal: combinedAvailableProfit,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Fetch household capital summary (Fast, In-Memory Reconciled Calculation)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Fetches the complete capital accounting summary for a household.
 * Can reuse pre-fetched `persons` and `trades` from page components to eliminate
 * redundant network round trips, or queries them cleanly.
 *
 * All figures are derived from canonical `trades` and `capital_transactions` rows.
 */
export async function getHouseholdCapitalSummary(
  householdId: string,
  options?: {
    persons?: { id: string; displayName: string; relationshipLabel: string }[];
    closedTrades?: { portfolioOwnerId: string; tradeType: 'INTRADAY' | 'DELIVERY'; netPnl: number | null }[];
  }
): Promise<HouseholdCapitalSummary> {
  return measureAsync('getHouseholdCapitalSummary', async () => {
    const supabase = await createSupabaseServerClient();

    // 1. Resolve Persons
    let persons = options?.persons;
    if (!persons || persons.length === 0) {
      const { data: personsData, error: personsError } = await supabase
        .from('persons')
        .select('id, display_name, relationship_label')
        .eq('household_id', householdId)
        .eq('is_active', true);

      if (personsError) {
        throw new Error(`Failed to fetch persons: ${personsError.message}`);
      }

      persons = (personsData ?? []).map((p) => ({
        id: p.id,
        displayName: p.display_name,
        relationshipLabel: p.relationship_label,
      }));
    }

    // 2. Parallel fetch for trades & transactions if not provided
    type TradeItem = { portfolio_owner_id: string; trade_type: string; net_pnl: number | null };
    let closedTrades: TradeItem[] = [];
    let txRows: CapitalTransactionRow[] | null = null;

    if (options?.closedTrades) {
      closedTrades = options.closedTrades.map((t) => ({
        portfolio_owner_id: t.portfolioOwnerId,
        trade_type: t.tradeType,
        net_pnl: t.netPnl,
      }));

      const { data, error } = await supabase
        .from('capital_transactions')
        .select('*')
        .eq('household_id', householdId);
      if (error) {
        throw new Error(`Failed to fetch capital transactions: ${error.message}`);
      }
      txRows = (data as CapitalTransactionRow[]) ?? null;
    } else {
      const [tradesRes, txRes] = await Promise.all([
        supabase
          .from('trades')
          .select('portfolio_owner_id, trade_type, net_pnl')
          .eq('household_id', householdId)
          .eq('status', 'CLOSED'),
        supabase
          .from('capital_transactions')
          .select('*')
          .eq('household_id', householdId),
      ]);

      if (tradesRes.error) {
        throw new Error(`Failed to fetch closed trades: ${tradesRes.error.message}`);
      }
      if (txRes.error) {
        throw new Error(`Failed to fetch capital transactions: ${txRes.error.message}`);
      }

      closedTrades = (tradesRes.data ?? []) as TradeItem[];
      txRows = (txRes.data as CapitalTransactionRow[]) ?? null;
    }

    return calculateCapitalSummary(householdId, persons, closedTrades, txRows);
  });
}

/** Fetch the capital page's summary, open positions, and recent ledger history. */
export async function getCapitalPageData(
  householdId: string,
  persons: { id: string; displayName: string; relationshipLabel: string }[]
): Promise<{
  summary: HouseholdCapitalSummary;
  transactions: CapitalTransaction[];
  total: number;
  openPositions: OpenPositionInvestment[];
}> {
  return measureAsync('getCapitalPageData', async () => {
    const supabase = await createSupabaseServerClient();
    const [tradesResult, ledgerResult] = await Promise.all([
      supabase
        .from('trades')
        .select('portfolio_owner_id, trade_type, net_pnl, status, entry_price, quantity')
        .eq('household_id', householdId),
      supabase
        .from('capital_transactions')
        .select('*')
        .eq('household_id', householdId)
        .order('tx_date', { ascending: false })
        .order('created_at', { ascending: false }),
    ]);

    if (tradesResult.error) {
      throw new Error(`Failed to fetch trades: ${tradesResult.error.message}`);
    }
    if (ledgerResult.error) {
      throw new Error(`Failed to fetch capital transactions: ${ledgerResult.error.message}`);
    }

    const tradeRows = tradesResult.data ?? [];
    const closedTrades = tradeRows
      .filter((trade) => trade.status === 'CLOSED')
      .map((trade) => ({
        portfolio_owner_id: trade.portfolio_owner_id,
        trade_type: trade.trade_type,
        net_pnl: trade.net_pnl,
      }));
    const openPositions: OpenPositionInvestment[] = tradeRows
      .filter((trade) => trade.status === 'OPEN')
      .map((trade) => ({
        portfolioOwnerId: trade.portfolio_owner_id,
        status: 'OPEN',
        strategyBucket: tradeTypeToStrategyBucket(trade.trade_type),
        entryPrice: Number(trade.entry_price),
        quantity: trade.quantity,
      }));
    const ledgerRows = (ledgerResult.data ?? []) as CapitalTransactionRow[];

    return {
      summary: calculateCapitalSummary(householdId, persons, closedTrades, ledgerRows),
      transactions: ledgerRows.slice(0, 50).map(mapRow),
      total: ledgerRows.length,
      openPositions,
    };
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Fetch capital transactions (ledger history)
// ─────────────────────────────────────────────────────────────────────────────

export async function getCapitalTransactions(
  householdId: string,
  options?: {
    portfolioOwnerId?: string;
    strategyBucket?: StrategyBucket;
    limit?: number;
    offset?: number;
  }
): Promise<{ transactions: CapitalTransaction[]; total: number }> {
  return measureAsync('getCapitalTransactions', async () => {
    const supabase = await createSupabaseServerClient();

    let query = supabase
      .from('capital_transactions')
      .select('*', { count: 'exact' })
      .eq('household_id', householdId)
      .order('tx_date', { ascending: false })
      .order('created_at', { ascending: false });

    if (options?.portfolioOwnerId) {
      query = query.eq('portfolio_owner_id', options.portfolioOwnerId);
    }
    if (options?.strategyBucket === 'INTRADAY') {
      query = query.or('strategy_bucket.eq.INTRADAY,strategy_bucket.is.null');
    } else if (options?.strategyBucket === 'SWING') {
      query = query.eq('strategy_bucket', 'SWING');
    }
    if (options?.limit) {
      query = query.limit(options.limit);
    }
    if (options?.offset) {
      query = query.range(options.offset, (options.offset + (options.limit ?? 50)) - 1);
    }

    const { data, error, count } = await query;

    if (error) {
      throw new Error(`Failed to fetch capital transactions: ${error.message}`);
    }

    return {
      transactions: (data ?? []).map((r) => mapRow(r as CapitalTransactionRow)),
      total: count ?? 0,
    };
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Validate a withdrawal before recording it
// ─────────────────────────────────────────────────────────────────────────────

export async function validateWithdrawal(
  householdId: string,
  input: RecordWithdrawalInput
): Promise<WithdrawalValidation> {
  if (!isValidWithdrawalAmount(input.amount)) {
    return {
      valid: false,
      availableAmount: 0,
      requestedAmount: input.amount,
      rejectionReason: 'Withdrawal amount must be at least ₹0.01 and use no more than two decimal places.',
    };
  }

  const summary = await getHouseholdCapitalSummary(householdId);
  const owner = summary.owners.find((o) => o.portfolioOwnerId === input.portfolioOwnerId);
  if (input.withdrawalType === 'PROFIT') {
    const availableProfit = getWithdrawalLimit(owner, 'PROFIT', input.strategyBucket ?? 'INTRADAY');
    if (input.amount > availableProfit) {
      return {
        valid: false,
        availableAmount: availableProfit,
        requestedAmount: input.amount,
        rejectionReason: `Withdrawal amount (₹${input.amount.toLocaleString('en-IN')}) exceeds available profit (₹${availableProfit.toLocaleString('en-IN')}).`,
      };
    }
    return {
      valid: true,
      availableAmount: availableProfit,
      requestedAmount: input.amount,
    };
  } else {
    // CAPITAL withdrawal
    const investedCapital = getWithdrawalLimit(owner, 'CAPITAL', input.strategyBucket ?? 'INTRADAY');
    if (input.amount > investedCapital) {
      if (input.overrideCapitalLimit) {
        // Admin explicitly confirmed override
        return {
          valid: true,
          availableAmount: investedCapital,
          requestedAmount: input.amount,
          requiresOverrideConfirmation: true,
        };
      }
      return {
        valid: false,
        availableAmount: investedCapital,
        requestedAmount: input.amount,
        rejectionReason: `Withdrawal amount (₹${input.amount.toLocaleString('en-IN')}) exceeds current invested capital (₹${investedCapital.toLocaleString('en-IN')}).`,
        requiresOverrideConfirmation: true,
      };
    }
    return {
      valid: true,
      availableAmount: investedCapital,
      requestedAmount: input.amount,
    };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Create capital transaction (allocation / contribution / adjustment)
// ─────────────────────────────────────────────────────────────────────────────

export async function createCapitalTransaction(
  householdId: string,
  userId: string,
  input: CreateCapitalTransactionInput
): Promise<CapitalTransaction> {
  const supabase = await createSupabaseServerClient();

  // For CAPITAL_ADJUSTMENT, compute the signed diff
  let adjustmentDiff: number | null = null;
  if (input.txType === 'CAPITAL_ADJUSTMENT' && input.previousAmount != null && input.newAmount != null) {
    adjustmentDiff = input.newAmount - input.previousAmount;
  }

  const { data, error } = await supabase
    .from('capital_transactions')
    .insert({
      household_id: householdId,
      portfolio_owner_id: input.portfolioOwnerId,
      strategy_bucket: input.strategyBucket || 'INTRADAY',
      tx_type: input.txType,
      amount: input.amount,
      tx_date: input.txDate,
      created_by: userId,
      notes: input.notes ?? null,
      idempotency_key: input.idempotencyKey ?? null,
      previous_amount: input.previousAmount ?? null,
      new_amount: input.newAmount ?? null,
      adjustment_diff: adjustmentDiff,
    })
    .select()
    .single();

  if (error) {
    if (error.code === '23505') {
      throw new Error('This transaction has already been recorded (duplicate submission).');
    }
    throw new Error(`Failed to create capital transaction: ${error.message}`);
  }

  return mapRow(data as CapitalTransactionRow);
}

// ─────────────────────────────────────────────────────────────────────────────
// Record withdrawal (profit or capital)
// ─────────────────────────────────────────────────────────────────────────────

export async function recordWithdrawal(
  householdId: string,
  userId: string,
  input: RecordWithdrawalInput
): Promise<CapitalTransaction> {
  const supabase = await createSupabaseServerClient();

  // Validate before inserting
  const validation = await validateWithdrawal(householdId, input);
  if (!validation.valid) {
    throw new Error(validation.rejectionReason ?? 'Withdrawal validation failed.');
  }

  const txType: CapitalTxType =
    input.withdrawalType === 'PROFIT' ? 'PROFIT_WITHDRAWAL' : 'CAPITAL_WITHDRAWAL';

  const { data, error } = await supabase
    .from('capital_transactions')
    .insert({
      household_id: householdId,
      portfolio_owner_id: input.portfolioOwnerId,
      strategy_bucket: input.strategyBucket || 'INTRADAY',
      tx_type: txType,
      amount: input.amount,
      tx_date: input.txDate,
      created_by: userId,
      notes: input.notes ?? null,
      idempotency_key: input.idempotencyKey ?? null,
    })
    .select()
    .single();

  if (error) {
    if (error.code === '23505') {
      throw new Error('This withdrawal has already been recorded (duplicate submission).');
    }
    throw new Error(`Failed to record withdrawal: ${error.message}`);
  }

  return mapRow(data as CapitalTransactionRow);
}

/**
 * Sets initial invested capital for a specific portfolio owner (Husband or Wife).
 * Reverses any previous active INITIAL_ALLOCATION and creates a new INITIAL_ALLOCATION
 * with the exact specified amount (or resets to 0 if amount is 0).
 */
export async function setInitialCapital(
  householdId: string,
  userId: string,
  portfolioOwnerId: string,
  strategyBucket: StrategyBucket,
  amount: number,
  notes?: string
): Promise<CapitalTransaction | null> {
  const supabase = await createSupabaseServerClient();
  const today = new Date().toISOString().split('T')[0];

  // Load initial allocations for this owner; null strategy rows are legacy
  // intraday records and are treated as such by the summary calculation.
  const { data: allTx, error: fetchError } = await supabase
    .from('capital_transactions')
    .select('id, tx_type, amount, reversal_of, strategy_bucket')
    .eq('household_id', householdId)
    .eq('portfolio_owner_id', portfolioOwnerId)
    .eq('tx_type', 'INITIAL_ALLOCATION');

  if (fetchError) {
    throw new Error(`Failed to load previous initial capital records: ${fetchError.message}`);
  }

  const reversedIds = new Set(
    (allTx || [])
      .filter((t) => t.reversal_of)
      .map((t) => t.reversal_of as string)
  );

  // Active initial allocations (not reversed, not a reversal record)
  const activeInitialRecords = (allTx || []).filter(
    (t) =>
      t.tx_type === 'INITIAL_ALLOCATION' &&
      !t.reversal_of &&
      !reversedIds.has(t.id) &&
      (t.strategy_bucket ?? 'INTRADAY') === strategyBucket
  );

  // Batch reversal rows and the replacement allocation into one PostgREST
  // insert instead of waiting on one network request per historical record.
  const rowsToInsert = activeInitialRecords.map((existing) => ({
    household_id: householdId,
    portfolio_owner_id: portfolioOwnerId,
    strategy_bucket: strategyBucket,
    tx_type: 'INITIAL_ALLOCATION' as const,
    amount: existing.amount,
    tx_date: today,
    created_by: userId,
    notes: `REVERSAL: Initial capital updated to ₹${amount.toLocaleString('en-IN')}`,
    reversal_of: existing.id as string | null,
  }));

  if (amount > 0) {
    rowsToInsert.push({
      household_id: householdId,
      portfolio_owner_id: portfolioOwnerId,
      strategy_bucket: strategyBucket,
      tx_type: 'INITIAL_ALLOCATION',
      amount,
      tx_date: today,
      created_by: userId,
      notes: notes || `${strategyBucket} initial capital set to ₹${amount.toLocaleString('en-IN')}`,
      reversal_of: null,
    });
  }

  if (rowsToInsert.length === 0) return null;

  const { data: insertedRows, error: insertError } = await supabase
    .from('capital_transactions')
    .insert(rowsToInsert)
    .select();

  if (insertError) {
    throw new Error(`Failed to update initial capital: ${insertError.message}`);
  }

  const allocation = insertedRows?.find((row) => row.reversal_of == null);
  return allocation ? mapRow(allocation as CapitalTransactionRow) : null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Reverse a transaction (correction; never deletes original)
// ─────────────────────────────────────────────────────────────────────────────

export async function reverseCapitalTransaction(
  householdId: string,
  userId: string,
  originalTransactionId: string,
  reason: string
): Promise<CapitalTransaction> {
  const supabase = await createSupabaseServerClient();

  // Fetch original transaction
  const { data: original, error: fetchError } = await supabase
    .from('capital_transactions')
    .select('*')
    .eq('id', originalTransactionId)
    .eq('household_id', householdId)
    .single();

  if (fetchError || !original) {
    throw new Error('Original transaction not found or access denied.');
  }

  // Check if already reversed
  const { data: existing } = await supabase
    .from('capital_transactions')
    .select('id')
    .eq('reversal_of', originalTransactionId)
    .maybeSingle();

  if (existing) {
    throw new Error('This transaction has already been reversed.');
  }

  const orig = original as CapitalTransactionRow;

  // Insert reversal record (same amount, negates the effect via reversed tx_type logic)
  const { data, error } = await supabase
    .from('capital_transactions')
    .insert({
      household_id: householdId,
      portfolio_owner_id: orig.portfolio_owner_id,
      strategy_bucket: orig.strategy_bucket,
      tx_type: orig.tx_type,
      amount: orig.amount,
      tx_date: new Date().toISOString().split('T')[0],
      created_by: userId,
      notes: `REVERSAL: ${reason}`,
      reversal_of: originalTransactionId,
      // For adjustments, negate the diff
      previous_amount: orig.new_amount,
      new_amount: orig.previous_amount,
      adjustment_diff: orig.adjustment_diff != null ? -Number(orig.adjustment_diff) : null,
    })
    .select()
    .single();

  if (error) {
    throw new Error(`Failed to record reversal: ${error.message}`);
  }

  return mapRow(data as CapitalTransactionRow);
}

// ─────────────────────────────────────────────────────────────────────────────
// Pure calculation helpers (used in tests and validation)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Calculate invested capital.
 * Specification: Initial Capital + Additional Capital - Capital Withdrawals
 */
export function calcInvestedCapital(
  initialCapital: number,
  additionalCapital: number,
  capitalWithdrawals: number
): number {
  return toDecimal(initialCapital)
    .plus(toDecimal(additionalCapital))
    .minus(toDecimal(capitalWithdrawals))
    .toDecimalPlaces(2)
    .toNumber();
}

/**
 * Calculate available profit for withdrawal.
 * Specification: max(0, cumulative_net_realized_pnl - cumulative_profit_withdrawals)
 */
export function calcAvailableProfit(
  cumulativeNetRealizedPnl: number,
  cumulativeProfitWithdrawals: number
): number {
  const diff = toDecimal(cumulativeNetRealizedPnl).minus(toDecimal(cumulativeProfitWithdrawals));
  return Decimal.max(0, diff).toDecimalPlaces(2).toNumber();
}

/**
 * Calculate current capital.
 * Specification: contributed_capital + cumulative_net_realized_pnl - cumulative_profit_withdrawals
 */
export function calcCurrentCapital(
  contributedCapital: number,
  cumulativeNetRealizedPnl: number,
  cumulativeProfitWithdrawals: number
): number {
  return toDecimal(contributedCapital)
    .plus(toDecimal(cumulativeNetRealizedPnl))
    .minus(toDecimal(cumulativeProfitWithdrawals))
    .toDecimalPlaces(2)
    .toNumber();
}

/**
 * Maps trade_type string to strategy_bucket string for query filtering.
 * Re-exported for use in queries.
 */
export { tradeTypeToStrategyBucket };
