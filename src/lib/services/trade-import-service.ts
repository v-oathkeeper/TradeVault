/**
 * TradeVault — JSON Trade Import Service
 *
 * Implements full JSON parsing, schema validation, portfolio owner resolution,
 * broker resolution, risk metric calculations, duplicate detection, and
 * transactional database insertion.
 */

import {
  SUPPORTED_SCHEMA_VERSION,
  type ValidatedTradeItem,
  type ImportValidationResult,
} from '@/lib/validation/import-schema';
import {
  parseAndValidateGeminiJson,
  isMissingMilestoneColumnError,
  stripMilestoneTriggerLimitColumns,
  type NormalizedGeminiMilestones,
} from '@/lib/validation/gemini-schema';
import { calculateGrossPnl } from '@/lib/calculations/pnl';
import { calculateFeesForTrade } from '@/lib/calculations/fee-engine';
import { toDecimal } from '@/lib/calculations/decimal-utils';
import { getHardcodedFallbackRates } from '@/lib/calculations/fallback-fee-rates';
import type { FeeRateSnapshot } from '@/lib/calculations/types';
import { UUID_REGEX } from '@/lib/validation/schemas';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database';

/**
 * Computes exact gross P&L, broker charges, and net P&L for an intraday trade
 * auto-closed during import using Decimal.js precision.
 */
export function computeIntradayAutoCloseMetrics({
  brokerCode,
  exchange,
  direction,
  entryPrice,
  exitPrice,
  quantity,
  feeRates,
}: {
  brokerCode: 'KITE' | 'SHOONYA';
  exchange: 'NSE' | 'BSE';
  direction: 'LONG' | 'SHORT';
  entryPrice: number;
  exitPrice: number;
  quantity: number;
  feeRates?: FeeRateSnapshot;
}): {
  grossPnl: number;
  totalCharges: number;
  netPnl: number;
  chargesBreakdown: Record<string, unknown>;
} {
  const resolvedFeeRates =
    feeRates ?? getHardcodedFallbackRates(brokerCode, exchange, 'INTRADAY');

  const gross = calculateGrossPnl({
    direction,
    entryPrice,
    exitPrice,
    quantity,
  });

  const charges = calculateFeesForTrade({
    broker: brokerCode,
    exchange,
    tradeType: 'INTRADAY',
    direction,
    entryPrice,
    exitPrice,
    quantity,
    feeRates: resolvedFeeRates,
    isDpEvent: false,
  });

  const grossPnl = gross.toNumber();
  const totalCharges = charges.totalCharges;
  const netPnl = gross.minus(toDecimal(totalCharges)).toNumber();

  return {
    grossPnl,
    totalCharges,
    netPnl,
    chargesBreakdown: { ...charges, grossPnl, netPnl },
  };
}

/** Builds the canonical fee-rate lookup key for intraday import auto-close. */
export function makeIntradayFeeRateKey(
  brokerCode: 'KITE' | 'SHOONYA',
  exchange: 'NSE' | 'BSE'
): string {
  return `${brokerCode}:${exchange}:INTRADAY`;
}

export interface PersonContext {
  id: string;
  household_id: string;
  display_name: string;
  relationship_label: string;
  is_active: boolean;
}

export interface BrokerContext {
  id: string;
  code: string;
  name: string;
  is_active: boolean;
}

export interface ExistingTradeContext {
  id: string;
  symbol: string;
  portfolio_owner_id: string;
  broker_id: string;
  entry_price: number;
  quantity: number;
  direction: string;
  status: string;
  created_at: string;
}

/**
 * Resolves a portfolio_owner input string to a valid Person record within the household.
 *
 * Resolves:
 * - 'me' -> Authenticated user's person record in the household
 * - 'spouse' -> The spouse person record in the household
 * - UUID -> Verifies existence in the authenticated user's household (rejects cross-household access)
 * - Name match -> Case-insensitive display_name / relationship_label match
 */
export function resolvePortfolioOwner(
  ownerInput: string,
  householdId: string,
  persons: PersonContext[],
  userRole: string = 'ADMIN'
): { person?: PersonContext; error?: string } {
  const trimmed = ownerInput.trim();
  const lower = trimmed.toLowerCase();

  const householdPersons = persons.filter(
    (p) => p.household_id === householdId && p.is_active
  );

  if (householdPersons.length === 0) {
    return { error: 'No active portfolio owners found in household' };
  }

  // 1. Resolve 'me'
  if (lower === 'me') {
    // If ADMIN (Husband in standard model)
    if (userRole === 'ADMIN') {
      const husband = householdPersons.find(
        (p) =>
          p.relationship_label?.toLowerCase().includes('husband') ||
          p.display_name?.toLowerCase().includes('husband') ||
          p.relationship_label?.toLowerCase().includes('self')
      );
      if (husband) return { person: husband };
    } else {
      // VIEWER (Wife)
      const wife = householdPersons.find(
        (p) =>
          p.relationship_label?.toLowerCase().includes('wife') ||
          p.display_name?.toLowerCase().includes('wife')
      );
      if (wife) return { person: wife };
    }
    // Fallback: first person in household
    return { person: householdPersons[0] };
  }

  // 2. Resolve 'spouse' or 'wife'
  if (lower === 'spouse' || lower === 'wife') {
    if (userRole === 'ADMIN') {
      const wife = householdPersons.find(
        (p) =>
          p.relationship_label?.toLowerCase().includes('wife') ||
          p.display_name?.toLowerCase().includes('wife') ||
          p.relationship_label?.toLowerCase().includes('spouse')
      );
      if (wife) return { person: wife };
      // Or person who is NOT husband
      const nonHusband = householdPersons.find(
        (p) =>
          !p.relationship_label?.toLowerCase().includes('husband') &&
          !p.display_name?.toLowerCase().includes('husband')
      );
      if (nonHusband) return { person: nonHusband };
    } else {
      const husband = householdPersons.find(
        (p) =>
          p.relationship_label?.toLowerCase().includes('husband') ||
          p.display_name?.toLowerCase().includes('husband')
      );
      if (husband) return { person: husband };
    }
    return { error: 'Wife / spouse portfolio owner not found in household' };
  }

  // 3. Resolve by permanent UUID
  if (UUID_REGEX.test(trimmed)) {
    const matched = householdPersons.find(
      (p) => p.id.toLowerCase() === trimmed.toLowerCase()
    );
    if (matched) {
      return { person: matched };
    }
    return {
      error: `Portfolio owner ID "${trimmed}" does not belong to your household or does not exist`,
    };
  }

  // 4. Resolve by name / label
  const byName = householdPersons.find(
    (p) =>
      p.display_name.toLowerCase() === lower ||
      p.relationship_label.toLowerCase() === lower
  );
  if (byName) {
    return { person: byName };
  }

  return {
    error: `Invalid portfolio_owner "${ownerInput}". Expected "me", "spouse", or a valid portfolio owner ID`,
  };
}

/**
 * Resolves broker string to active Broker record.
 * Supports 'ZERODHA' -> 'KITE', 'SHOONYA' -> 'SHOONYA'.
 */
export function resolveBroker(
  brokerInput: string,
  brokers: BrokerContext[]
): { broker?: BrokerContext; brokerCode?: 'KITE' | 'SHOONYA'; error?: string } {
  const upper = brokerInput.trim().toUpperCase();

  if (upper === 'ZERODHA' || upper === 'KITE') {
    const kiteBroker = brokers.find(
      (b) =>
        b.is_active &&
        (b.code === 'KITE' ||
          b.name.toLowerCase().includes('zerodha') ||
          b.code === 'ZERODHA')
    );
    if (kiteBroker) {
      return { broker: kiteBroker, brokerCode: 'KITE' };
    }
    // Fallback seed broker ID if not in DB yet
    return {
      broker: {
        id: 'a1000000-0000-0000-0000-000000000001',
        code: 'KITE',
        name: 'Zerodha Kite',
        is_active: true,
      },
      brokerCode: 'KITE',
    };
  }

  if (upper === 'SHOONYA') {
    const shoonyaBroker = brokers.find(
      (b) =>
        b.is_active &&
        (b.code === 'SHOONYA' || b.name.toLowerCase().includes('shoonya'))
    );
    if (shoonyaBroker) {
      return { broker: shoonyaBroker, brokerCode: 'SHOONYA' };
    }
    // Fallback seed broker ID
    return {
      broker: {
        id: 'a2000000-0000-0000-0000-000000000002',
        code: 'SHOONYA',
        name: 'Shoonya by Finvasia',
        is_active: true,
      },
      brokerCode: 'SHOONYA',
    };
  }

  return {
    error: `Invalid broker "${brokerInput}". Supported brokers: ZERODHA, SHOONYA`,
  };
}

/**
 * Resolves and validates exchange code.
 */
export function resolveExchange(
  exchangeInput: string
): { exchange?: 'NSE' | 'BSE'; error?: string } {
  const upper = exchangeInput.trim().toUpperCase();
  if (upper === 'NSE' || upper === 'BSE') {
    return { exchange: upper as 'NSE' | 'BSE' };
  }
  return {
    error: `Invalid exchange "${exchangeInput}". Supported exchanges: NSE, BSE`,
  };
}

/**
 * Resolves trade_type to domain type and database product type.
 * SWING and DELIVERY are stored as 'DELIVERY' in the database.
 */
export function resolveTradeType(
  tradeTypeInput: string
): {
  tradeType?: 'INTRADAY' | 'DELIVERY' | 'SWING';
  dbTradeType?: 'INTRADAY' | 'DELIVERY';
  error?: string;
} {
  const upper = tradeTypeInput.trim().toUpperCase();
  if (upper === 'INTRADAY' || upper === 'MIS') {
    return { tradeType: 'INTRADAY', dbTradeType: 'INTRADAY' };
  }
  if (upper === 'DELIVERY' || upper === 'CNC') {
    return { tradeType: 'DELIVERY', dbTradeType: 'DELIVERY' };
  }
  if (upper === 'SWING') {
    return { tradeType: 'SWING', dbTradeType: 'DELIVERY' };
  }
  return {
    error: `Invalid trade_type "${tradeTypeInput}". Supported trade types: INTRADAY, DELIVERY, SWING, CNC, MIS`,
  };
}

/**
 * Resolves and validates direction.
 */
export function resolveDirection(
  directionInput: string
): { direction?: 'LONG' | 'SHORT'; error?: string } {
  const upper = directionInput.trim().toUpperCase();
  if (upper === 'LONG' || upper === 'SHORT') {
    return { direction: upper as 'LONG' | 'SHORT' };
  }
  return {
    error: `Invalid direction "${directionInput}". Supported directions: LONG, SHORT`,
  };
}

/**
 * Validates symbol format (1-20 uppercase alphanumeric, &, ., -).
 */
export function validateSymbol(
  symbolInput: string
): { symbol?: string; error?: string } {
  const trimmed = symbolInput.trim().toUpperCase();
  if (!trimmed) {
    return { error: 'Symbol is required' };
  }
  if (trimmed.length > 20) {
    return { error: 'Symbol cannot exceed 20 characters' };
  }
  if (!/^[A-Z0-9&._ -]+$/.test(trimmed)) {
    return {
      error: `Symbol "${symbolInput}" contains invalid characters. Use letters, numbers, dot, or hyphen`,
    };
  }
  return { symbol: trimmed };
}

/**
 * Parses raw JSON text and extracts trades list along with schema validation.
 */
export function parseRawJsonText(jsonText: string): {
  success: boolean;
  schemaVersion?: string;
  rawTrades?: Record<string, unknown>[];
  error?: string;
} {
  if (!jsonText || !jsonText.trim()) {
    return { success: false, error: 'JSON payload is empty' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Syntax error';
    return {
      success: false,
      error: `Invalid JSON syntax: ${message}`,
    };
  }

  if (typeof parsed !== 'object' || parsed === null) {
    return {
      success: false,
      error: 'JSON root must be an object with "schema_version" and "trades"',
    };
  }

  const obj = parsed as Record<string, unknown>;

  // Check schema_version
  if (!('schema_version' in obj) || typeof obj.schema_version !== 'string') {
    return {
      success: false,
      error: `Missing required field "schema_version". Expected "${SUPPORTED_SCHEMA_VERSION}"`,
    };
  }

  if (obj.schema_version.trim() !== SUPPORTED_SCHEMA_VERSION) {
    return {
      success: false,
      error: `Unsupported schema version "${obj.schema_version}". Only version "${SUPPORTED_SCHEMA_VERSION}" is supported`,
    };
  }

  // Extract trades array
  let rawTrades: Record<string, unknown>[] = [];
  if (Array.isArray(obj.trades)) {
    rawTrades = obj.trades as Record<string, unknown>[];
  } else if (obj.trade && typeof obj.trade === 'object') {
    rawTrades = [obj.trade as Record<string, unknown>];
  } else if ('symbol' in obj || 'scrip' in obj || 'ticker' in obj) {
    // Single trade object at root level (including Gemini trading skill exports)
    const singleTrade = { ...obj };
    delete singleTrade.schema_version;
    rawTrades = [singleTrade];
  } else {
    return {
      success: false,
      error: 'JSON must contain a "trades" array or a valid trade object',
    };
  }

  if (rawTrades.length === 0) {
    return {
      success: false,
      error: 'The "trades" array is empty. At least one trade is required',
    };
  }

  return {
    success: true,
    schemaVersion: obj.schema_version.trim(),
    rawTrades,
  };
}

/**
 * Core validation engine for JSON Trade Import.
 * Validates all fields, calculates risk metrics, checks for duplicates,
 * and produces itemized previews.
 */
export function validateTradesPayload({
  rawTrades,
  schemaVersion = SUPPORTED_SCHEMA_VERSION,
  householdId,
  userRole = 'ADMIN',
  persons,
  brokers,
  existingOpenTrades = [],
  feeRatesByKey,
}: {
  rawTrades: Record<string, unknown>[];
  schemaVersion?: string;
  householdId: string;
  userRole?: string;
  persons: PersonContext[];
  brokers: BrokerContext[];
  existingOpenTrades?: ExistingTradeContext[];
  feeRatesByKey?: Record<string, FeeRateSnapshot>;
}): ImportValidationResult {
  const validatedItems: ValidatedTradeItem[] = [];
  const batchKeysSeen = new Set<string>();
  let duplicateCount = 0;

  for (let index = 0; index < rawTrades.length; index++) {
    const raw = rawTrades[index] || {};
    const errors: string[] = [];
    const fieldErrors: Record<string, string> = {};

    // Auto-normalize Gemini trading skill export format:
    const isGeminiExport = raw.source === 'gemini_trading_skill' || Boolean(raw.milestones);
    if (isGeminiExport) {
      if (!raw.trade_type && raw.trading_type) {
        raw.trade_type = raw.trading_type;
      }
      if (!raw.portfolio_owner) {
        raw.portfolio_owner = 'me';
      }
      if (!raw.broker) {
        raw.broker = 'ZERODHA';
      }
      if (raw.quantity === undefined || raw.quantity === null || raw.quantity === '') {
        const notesText = String(raw.notes || '');
        const match =
          notesText.match(/(?:filled\s+|qty[:\s]+|quantity[:\s]+)?(\d+)\s+shares/i) ||
          notesText.match(/\bqty[:\s]+(\d+)\b/i) ||
          notesText.match(/\b(\d+)\s+shares\b/i);
        raw.quantity = match ? parseInt(match[1], 10) : 1;
      }
      if ((raw.target_price === undefined || raw.target_price === null || raw.target_price === '') && raw.milestones) {
        const ms = raw.milestones as Record<string, any>;
        const m1 = ms.milestone_1 || ms['milestone-1'] || ms.m1 || ms.milestone1;
        if (m1?.target_price) {
          raw.target_price = Number(m1.target_price);
        }
      }
    }

    // Milestones may be nested under `milestones` or supplied as flat fields
    // alongside a regular trade import. Normalize both formats through the same
    // parser so validated values are not silently discarded.
    let geminiMilestones: NormalizedGeminiMilestones | undefined;
    const milestoneContainer = raw.milestones;
    const hasMilestoneContainer = Array.isArray(milestoneContainer)
      ? milestoneContainer.length > 0
      : milestoneContainer !== null && typeof milestoneContainer === 'object'
        ? Object.keys(milestoneContainer).length > 0
        : milestoneContainer !== undefined && milestoneContainer !== '';
    const hasMilestoneFields =
      hasMilestoneContainer ||
      Object.entries(raw).some(
        ([key, value]) =>
          /^(?:milestone[_]?[123]|m[123])(?:_|[A-Z]|$)/.test(key) &&
          value !== undefined &&
          value !== null &&
          value !== ''
      ) ||
      [
        'current_trailing_sl',
        'current_trailing_stop_loss',
        'current_trailing_stop',
        'currentTrailingSl',
        'currentTrailingStopLoss',
        'currentActiveTrailingSl',
        'currentActiveTrailingStopLoss',
        'current_active_trailing_sl',
        'current_active_trailing_stop_loss',
        'active_trailing_sl',
        'active_trailing_stop_loss',
        'activeTrailingSl',
        'activeTrailingStopLoss',
        'active_stop_loss',
        'current_stop_loss',
        'currentStopLoss',
        'trailing_stop_loss',
        'trailing_sl',
      ].some((key) => raw[key] !== undefined && raw[key] !== null && raw[key] !== '');
    if (hasMilestoneFields) {
      const parsedMs = parseAndValidateGeminiJson(raw);
      if (parsedMs.success && parsedMs.data) {
        geminiMilestones = parsedMs.data;
      } else {
        const milestoneError = parsedMs.error || 'Milestone values could not be read';
        errors.push(`Milestones: ${milestoneError}`);
        fieldErrors.milestones = milestoneError;
      }
    }

    // 1. Required fields presence check
    const requiredFields = [
      'portfolio_owner',
      'broker',
      'exchange',
      'symbol',
      'trade_type',
      'direction',
      'entry_price',
      'initial_stop_loss',
      'quantity',
    ];

    for (const field of requiredFields) {
      if (!(field in raw) || raw[field] === undefined || raw[field] === null || raw[field] === '') {
        const msg = `Missing required field "${field}"`;
        errors.push(msg);
        fieldErrors[field] = msg;
      }
    }

    // 2. Portfolio owner resolution
    let resolvedPerson: PersonContext | undefined;
    const portfolioOwnerRaw = String(raw.portfolio_owner ?? '');
    if (raw.portfolio_owner) {
      const res = resolvePortfolioOwner(
        portfolioOwnerRaw,
        householdId,
        persons,
        userRole
      );
      if (res.error) {
        errors.push(res.error);
        fieldErrors.portfolio_owner = res.error;
      } else {
        resolvedPerson = res.person;
      }
    }

    // 3. Broker resolution
    let resolvedBroker: BrokerContext | undefined;
    let resolvedBrokerCode: 'KITE' | 'SHOONYA' | undefined;
    const brokerRaw = String(raw.broker ?? '');
    if (raw.broker) {
      const res = resolveBroker(brokerRaw, brokers);
      if (res.error) {
        errors.push(res.error);
        fieldErrors.broker = res.error;
      } else {
        resolvedBroker = res.broker;
        resolvedBrokerCode = res.brokerCode;
      }
    }

    // 4. Exchange resolution
    let exchange: 'NSE' | 'BSE' = 'NSE';
    if (raw.exchange) {
      const res = resolveExchange(String(raw.exchange));
      if (res.error) {
        errors.push(res.error);
        fieldErrors.exchange = res.error;
      } else {
        exchange = res.exchange!;
      }
    }

    // 5. Symbol validation
    let symbol = '';
    if (raw.symbol) {
      const res = validateSymbol(String(raw.symbol));
      if (res.error) {
        errors.push(res.error);
        fieldErrors.symbol = res.error;
      } else {
        symbol = res.symbol!;
      }
    }

    // 6. Trade type resolution
    let tradeType: 'INTRADAY' | 'DELIVERY' | 'SWING' = 'SWING';
    let dbTradeType: 'INTRADAY' | 'DELIVERY' = 'DELIVERY';
    if (raw.trade_type) {
      const res = resolveTradeType(String(raw.trade_type));
      if (res.error) {
        errors.push(res.error);
        fieldErrors.trade_type = res.error;
      } else {
        tradeType = res.tradeType!;
        dbTradeType = res.dbTradeType!;
      }
    }

    // 7. Direction resolution
    let direction: 'LONG' | 'SHORT' = 'LONG';
    if (raw.direction) {
      const res = resolveDirection(String(raw.direction));
      if (res.error) {
        errors.push(res.error);
        fieldErrors.direction = res.error;
      } else {
        direction = res.direction!;
      }
    }

    // 8. Numeric fields validation
    const entryPrice = typeof raw.entry_price === 'number' ? raw.entry_price : Number(raw.entry_price);
    const initialStopLoss =
      typeof raw.initial_stop_loss === 'number' ? raw.initial_stop_loss : Number(raw.initial_stop_loss);
    const quantity = typeof raw.quantity === 'number' ? raw.quantity : Number(raw.quantity);

    if (raw.entry_price !== undefined) {
      if (isNaN(entryPrice) || entryPrice <= 0) {
        const msg = `Entry price must be a positive number (> 0), received "${raw.entry_price}"`;
        errors.push(msg);
        fieldErrors.entry_price = msg;
      }
    }

    if (raw.initial_stop_loss !== undefined) {
      if (isNaN(initialStopLoss) || initialStopLoss <= 0) {
        const msg = `Initial stop-loss must be a positive number (> 0), received "${raw.initial_stop_loss}"`;
        errors.push(msg);
        fieldErrors.initial_stop_loss = msg;
      }
    }

    if (raw.quantity !== undefined) {
      if (isNaN(quantity) || !Number.isInteger(quantity) || quantity <= 0) {
        const msg = `Quantity must be a positive whole number (> 0), received "${raw.quantity}"`;
        errors.push(msg);
        fieldErrors.quantity = msg;
      }
    }

    // 9. Stop-Loss & Direction relationship constraint
    if (!isNaN(entryPrice) && entryPrice > 0 && !isNaN(initialStopLoss) && initialStopLoss > 0) {
      if (direction === 'LONG' && initialStopLoss >= entryPrice) {
        const msg = `For LONG trades, initial stop-loss (${initialStopLoss}) must be below entry price (${entryPrice})`;
        errors.push(msg);
        fieldErrors.initial_stop_loss = msg;
      } else if (direction === 'SHORT' && initialStopLoss <= entryPrice) {
        const msg = `For SHORT trades, initial stop-loss (${initialStopLoss}) must be above entry price (${entryPrice})`;
        errors.push(msg);
        fieldErrors.initial_stop_loss = msg;
      }
    }

    // 10. Optional Target Price validation
    let targetPrice: number | null = null;
    if (raw.target_price !== undefined && raw.target_price !== null && raw.target_price !== '') {
      targetPrice =
        typeof raw.target_price === 'number' ? raw.target_price : Number(raw.target_price);
      if (isNaN(targetPrice) || targetPrice <= 0) {
        const msg = `Target price must be a positive number (> 0), received "${raw.target_price}"`;
        errors.push(msg);
        fieldErrors.target_price = msg;
      } else if (!isNaN(entryPrice) && entryPrice > 0) {
        if (direction === 'LONG' && targetPrice <= entryPrice) {
          const msg = `For LONG trades, target price (${targetPrice}) must be above entry price (${entryPrice})`;
          errors.push(msg);
          fieldErrors.target_price = msg;
        } else if (direction === 'SHORT' && targetPrice >= entryPrice) {
          const msg = `For SHORT trades, target price (${targetPrice}) must be below entry price (${entryPrice})`;
          errors.push(msg);
          fieldErrors.target_price = msg;
        }
      }
    }

    // 10b. Optional Entry/Exit timestamps & Intraday-only Auto-Close logic
    const parseIsoOrError = (
      rawVal: unknown,
      fieldName: string,
      label: string
    ): string | null => {
      if (rawVal === undefined || rawVal === null || rawVal === '') return null;
      if (typeof rawVal !== 'string') {
        const msg = `${label} must be a valid ISO date/time string`;
        errors.push(msg);
        fieldErrors[fieldName] = msg;
        return null;
      }
      const trimmed = rawVal.trim();
      if (!trimmed) return null;
      const d = new Date(trimmed);
      if (isNaN(d.getTime())) {
        const msg = `${label} must be a valid date/time, received "${trimmed}"`;
        errors.push(msg);
        fieldErrors[fieldName] = msg;
        return null;
      }
      return d.toISOString();
    };

    const rawEntryAt = raw.entry_at ?? raw.entryAt;
    const rawExitPrice = raw.exit_price ?? raw.exitPrice;
    const rawExitAt = raw.exit_at ?? raw.exitAt;

    let entryAt = parseIsoOrError(rawEntryAt, 'entry_at', 'Entry date/time');
    let exitPrice: number | null = null;
    let exitAt: string | null = null;
    let willAutoClose = false;
    let autoCloseSkippedReason: string | null = null;
    let estimatedGrossPnl: number | null = null;
    let estimatedTotalCharges: number | null = null;
    let estimatedNetPnl: number | null = null;
    let chargesBreakdown: Record<string, unknown> | null = null;

    const hasRawExitPrice =
      rawExitPrice !== undefined && rawExitPrice !== null && rawExitPrice !== '';

    if (hasRawExitPrice) {
      if (tradeType === 'INTRADAY') {
        const parsedExit =
          typeof rawExitPrice === 'number' ? rawExitPrice : Number(rawExitPrice);
        if (!Number.isFinite(parsedExit) || parsedExit <= 0) {
          const msg = `Exit price must be a positive number (> 0), received "${String(rawExitPrice)}"`;
          errors.push(msg);
          fieldErrors.exit_price = msg;
        } else {
          exitPrice = parsedExit;
          willAutoClose = true;
        }

        if (rawExitAt !== undefined && rawExitAt !== null && rawExitAt !== '') {
          exitAt = parseIsoOrError(rawExitAt, 'exit_at', 'Exit date/time');
        } else if (typeof raw.updated_at === 'string' && raw.updated_at.trim()) {
          const updatedDate = new Date(raw.updated_at.trim());
          if (!isNaN(updatedDate.getTime())) {
            exitAt = updatedDate.toISOString();
          }
        }

        if (entryAt && exitAt && new Date(exitAt).getTime() < new Date(entryAt).getTime()) {
          const msg = 'Exit date/time cannot be earlier than entry date/time';
          errors.push(msg);
          fieldErrors.exit_at = msg;
        }

        if (!entryAt && exitAt) {
          entryAt = exitAt;
        }

        if (
          willAutoClose &&
          exitPrice != null &&
          resolvedBrokerCode &&
          !fieldErrors.exchange &&
          !fieldErrors.direction &&
          !fieldErrors.entry_price &&
          !fieldErrors.quantity &&
          Number.isFinite(entryPrice) &&
          entryPrice > 0 &&
          Number.isInteger(quantity) &&
          quantity > 0
        ) {
          const metrics = computeIntradayAutoCloseMetrics({
            brokerCode: resolvedBrokerCode,
            exchange,
            direction,
            entryPrice,
            exitPrice,
            quantity,
            feeRates: feeRatesByKey?.[makeIntradayFeeRateKey(resolvedBrokerCode, exchange)],
          });
          estimatedGrossPnl = metrics.grossPnl;
          estimatedTotalCharges = metrics.totalCharges;
          estimatedNetPnl = metrics.netPnl;
          chargesBreakdown = metrics.chargesBreakdown;
        }
      } else {
        // Non-intraday trades (SWING / DELIVERY) must remain OPEN on import.
        autoCloseSkippedReason = `Auto-close on import applies to INTRADAY trades only. This ${tradeType} trade will be imported as OPEN.`;
      }
    }

    // 11. Strategy & Notes
    const strategy =
      typeof raw.strategy === 'string' && raw.strategy.trim()
        ? raw.strategy.trim()
        : null;
    const notes =
      typeof raw.notes === 'string' && raw.notes.trim() ? raw.notes.trim() : null;

    if (strategy && strategy.length > 100) {
      const msg = 'Strategy name cannot exceed 100 characters';
      errors.push(msg);
      fieldErrors.strategy = msg;
    }
    if (notes && notes.length > 1000) {
      const msg = 'Notes cannot exceed 1000 characters';
      errors.push(msg);
      fieldErrors.notes = msg;
    }

    // 12. Calculate risk metrics (pure rupee & percent risk, no R-multiples)
    let riskPerShare: number | undefined;
    let riskRupees: number | undefined;
    let riskPct: number | undefined;
    const plannedRR: number | null = null;
    const r1Price: number | undefined = undefined;
    const r2Price: number | undefined = undefined;
    const r3Price: number | undefined = undefined;

    if (
      errors.length === 0 &&
      entryPrice > 0 &&
      initialStopLoss > 0 &&
      quantity > 0
    ) {
      riskPerShare = Math.abs(entryPrice - initialStopLoss);
      riskRupees = riskPerShare * quantity;
      riskPct = (riskPerShare / entryPrice) * 100;
    }

    // 13. Duplicate detection
    let isDuplicate = false;
    let duplicateWarning: string | null = null;

    if (resolvedPerson && resolvedBroker && symbol) {
      // Check duplicate within the batch
      const batchKey = `${resolvedPerson.id}:${resolvedBroker.id}:${symbol}:${direction}:${entryPrice}:${quantity}:${initialStopLoss}`;
      if (batchKeysSeen.has(batchKey)) {
        isDuplicate = true;
        duplicateWarning = 'Duplicate trade detected within this import batch';
        duplicateCount++;
      } else {
        batchKeysSeen.add(batchKey);
      }

      // Check duplicate against existing open trades in database
      if (!isDuplicate && existingOpenTrades.length > 0) {
        const existingMatch = existingOpenTrades.find(
          (t) =>
            t.status === 'OPEN' &&
            t.portfolio_owner_id === resolvedPerson!.id &&
            t.broker_id === resolvedBroker!.id &&
            t.symbol.toUpperCase() === symbol.toUpperCase() &&
            t.direction === direction &&
            Number(t.entry_price) === entryPrice &&
            Number(t.quantity) === quantity
        );

        if (existingMatch) {
          isDuplicate = true;
          duplicateWarning = `Matching open trade for ${symbol} already exists in your journal (entry ₹${entryPrice}, qty ${quantity})`;
          duplicateCount++;
        }
      }
    }

    const isValid = errors.length === 0;

    validatedItems.push({
      index: index + 1,
      isValid,
      errors,
      fieldErrors,
      portfolioOwnerRaw,
      brokerRaw,
      exchange,
      symbol,
      tradeType,
      dbTradeType,
      direction,
      entryPrice,
      initialStopLoss,
      quantity,
      targetPrice,
      strategy,
      notes,
      entryAt,
      exitPrice,
      exitAt,
      willAutoClose,
      autoCloseSkippedReason,
      estimatedGrossPnl,
      estimatedTotalCharges,
      estimatedNetPnl,
      chargesBreakdown,
      portfolioOwnerId: resolvedPerson?.id,
      portfolioOwnerLabel: resolvedPerson?.display_name,
      brokerId: resolvedBroker?.id,
      brokerCode: resolvedBrokerCode,
      brokerName: resolvedBroker?.name,
      riskPerShare,
      riskRupees,
      riskPct,
      plannedRR,
      r1Price,
      r2Price,
      r3Price,
      isDuplicate,
      duplicateWarning,
      milestone1_target: geminiMilestones?.milestone1?.targetPrice ?? null,
      milestone1_status: geminiMilestones?.milestone1?.status ?? null,
      milestone1_trailing_sl: geminiMilestones?.milestone1?.trailingStopLoss ?? null,
      milestone1_trailing_sl_trigger: geminiMilestones?.milestone1?.trailingStopLossTrigger ?? null,
      milestone1_trailing_sl_limit: geminiMilestones?.milestone1?.trailingStopLossLimit ?? null,
      milestone2_target: geminiMilestones?.milestone2?.targetPrice ?? null,
      milestone2_status: geminiMilestones?.milestone2?.status ?? null,
      milestone2_trailing_sl: geminiMilestones?.milestone2?.trailingStopLoss ?? null,
      milestone2_trailing_sl_trigger: geminiMilestones?.milestone2?.trailingStopLossTrigger ?? null,
      milestone2_trailing_sl_limit: geminiMilestones?.milestone2?.trailingStopLossLimit ?? null,
      milestone3_target: geminiMilestones?.milestone3?.targetPrice ?? null,
      milestone3_status: geminiMilestones?.milestone3?.status ?? null,
      milestone3_trailing_sl: geminiMilestones?.milestone3?.trailingStopLoss ?? null,
      milestone3_trailing_sl_trigger: geminiMilestones?.milestone3?.trailingStopLossTrigger ?? null,
      milestone3_trailing_sl_limit: geminiMilestones?.milestone3?.trailingStopLossLimit ?? null,
      current_trailing_sl: geminiMilestones?.currentTrailingStopLoss ?? null,
      last_reached_milestone: geminiMilestones?.lastReachedMilestone ?? null,
      milestones_updated_at: geminiMilestones?.timestamp ?? null,
      raw_gemini_input: raw,
    });
  }

  const validTradesCount = validatedItems.filter((i) => i.isValid).length;
  const invalidTradesCount = validatedItems.filter((i) => !i.isValid).length;

  return {
    isValid: invalidTradesCount === 0 && validTradesCount > 0,
    schemaVersion,
    totalTrades: validatedItems.length,
    validTradesCount,
    invalidTradesCount,
    duplicateCount,
    globalErrors: [],
    trades: validatedItems,
  };
}

/**
 * Executes database insertion of validated trades with atomic rollback protection.
 */
export async function executeTradeImport({
  validatedTrades,
  householdId,
  userId,
  supabase,
}: {
  validatedTrades: ValidatedTradeItem[];
  householdId: string;
  userId: string;
  supabase: SupabaseClient<Database>;
}): Promise<{
  success: boolean;
  importedCount: number;
  tradeIds: string[];
  summary: {
    successful: {
      index: number;
      symbol: string;
      id: string;
      status?: 'OPEN' | 'CLOSED';
      exitPrice?: number | null;
      netPnl?: number | null;
    }[];
    rejected: { index: number; symbol: string; error: string }[];
  };
  error?: string;
}> {
  // Filter only valid trades
  const validList = validatedTrades.filter((t) => t.isValid);
  if (validList.length === 0) {
    return {
      success: false,
      importedCount: 0,
      tradeIds: [],
      summary: { successful: [], rejected: [] },
      error: 'No valid trades to import',
    };
  }

  // The deployed batch RPC predates milestone columns and hardcodes status = 'OPEN'.
  // Route imports that carry milestone updates, target an existing trade, or
  // auto-close an intraday trade through the direct writer.
  const hasMilestoneData = (item: ValidatedTradeItem) =>
    item.milestone1_target != null ||
    item.milestone1_trailing_sl != null ||
    item.milestone1_trailing_sl_trigger != null ||
    item.milestone1_trailing_sl_limit != null ||
    item.milestone2_target != null ||
    item.milestone2_trailing_sl != null ||
    item.milestone2_trailing_sl_trigger != null ||
    item.milestone2_trailing_sl_limit != null ||
    item.milestone3_target != null ||
    item.milestone3_trailing_sl != null ||
    item.milestone3_trailing_sl_trigger != null ||
    item.milestone3_trailing_sl_limit != null ||
    item.current_trailing_sl != null;
  const targetsExistingTrade = (item: ValidatedTradeItem) => {
    const rawInput = item.raw_gemini_input as Record<string, unknown> | undefined;
    const tradeId = rawInput?.trade_id || rawInput?.tradeId || rawInput?.id;
    return typeof tradeId === 'string' && UUID_REGEX.test(tradeId);
  };
  const hasAutoClose = (item: ValidatedTradeItem) =>
    Boolean(item.willAutoClose && item.tradeType === 'INTRADAY' && item.exitPrice != null);

  // Attempt atomic PostgreSQL RPC procedure first (Migration 005) for simple
  // open imports. It does not accept milestone fields, updates, or CLOSED status.
  if (!validList.some((item) => hasMilestoneData(item) || targetsExistingTrade(item) || hasAutoClose(item))) {
    try {
      const payloadForRpc = validList.map((t) => ({
        portfolio_owner_id: t.portfolioOwnerId,
        broker_id: t.brokerId,
        symbol: t.symbol,
        exchange: t.exchange,
        trade_type: t.dbTradeType,
        direction: t.direction,
        quantity: t.quantity,
        entry_price: t.entryPrice,
        entry_at: new Date().toISOString(),
        initial_stop_loss: t.initialStopLoss,
        initial_risk_per_share: t.riskPerShare ?? null,
        initial_risk_rupees: t.riskRupees ?? null,
        initial_risk_pct: t.riskPct ?? null,
        planned_target: t.targetPrice ?? null,
        planned_rr: t.plannedRR ?? null,
        r1_price: t.r1Price ?? null,
        r2_price: t.r2Price ?? null,
        r3_price: t.r3Price ?? null,
        strategy_name: t.strategy ?? (t.tradeType === 'SWING' ? 'SWING' : null),
        notes: t.notes ?? null,
      }));

      const { data: rpcResult, error: rpcError } = await supabase.rpc(
        'import_trades_batch',
        {
          p_household_id: householdId,
          p_user_id: userId,
          p_trades: payloadForRpc,
        }
      );

      if (
        !rpcError &&
        rpcResult &&
        typeof rpcResult === 'object' &&
        'success' in rpcResult &&
        (rpcResult as { success: boolean }).success
      ) {
        const res = rpcResult as { success: boolean; imported_count: number; trade_ids: string[] };
        const successful = validList.map((t, idx) => ({
          index: t.index,
          symbol: t.symbol,
          id: res.trade_ids[idx] || '',
        }));
        return {
          success: true,
          importedCount: res.imported_count,
          tradeIds: res.trade_ids,
          summary: { successful, rejected: [] },
        };
      }
    } catch (rpcErr) {
      // If RPC is missing or fails, fall back to transactional client sequence with compensating rollback
      console.warn('RPC import_trades_batch not available, falling back to direct insertion:', rpcErr);
    }
  }

  // Fallback: Direct insert with compensating rollback on failure
  const insertedTradeIds: string[] = [];
  const successful: {
    index: number;
    symbol: string;
    id: string;
    status?: 'OPEN' | 'CLOSED';
    exitPrice?: number | null;
    netPnl?: number | null;
  }[] = [];
  const rejected: { index: number; symbol: string; error: string }[] = [];

  try {
    for (const item of validList) {
      const now = new Date().toISOString();
      const shouldAutoClose = hasAutoClose(item);
      const effectiveExitAt = shouldAutoClose ? item.exitAt ?? item.entryAt ?? now : null;
      const effectiveEntryAt = item.entryAt ?? effectiveExitAt ?? now;
      const closeMetrics =
        shouldAutoClose && item.exitPrice != null
          ? item.estimatedGrossPnl != null &&
            item.estimatedTotalCharges != null &&
            item.estimatedNetPnl != null
            ? {
                grossPnl: item.estimatedGrossPnl,
                totalCharges: item.estimatedTotalCharges,
                netPnl: item.estimatedNetPnl,
                chargesBreakdown: item.chargesBreakdown ?? null,
              }
            : computeIntradayAutoCloseMetrics({
                brokerCode: item.brokerCode ?? 'KITE',
                exchange: item.exchange,
                direction: item.direction,
                entryPrice: item.entryPrice,
                exitPrice: item.exitPrice,
                quantity: item.quantity,
              })
          : null;

      // Check if this payload is targeting an existing trade (by explicit trade_id)
      const rawInput = item.raw_gemini_input as Record<string, unknown> | undefined;
      const explicitTradeId = (rawInput?.trade_id || rawInput?.tradeId || rawInput?.id) as
        | string
        | undefined;

      if (explicitTradeId && UUID_REGEX.test(explicitTradeId)) {
        const { data: existingTrade } = await supabase
          .from('trades')
          .select('id, current_stop_loss')
          .eq('id', explicitTradeId)
          .eq('household_id', householdId)
          .single();

        if (existingTrade) {
          const updatePayload: Record<string, unknown> = {
            notes: item.notes ?? undefined,
            updated_at: now,
          };

          if (shouldAutoClose && item.exitPrice != null && closeMetrics) {
            Object.assign(updatePayload, {
              exit_price: item.exitPrice,
              exit_at: effectiveExitAt,
              status: 'CLOSED',
              gross_pnl: closeMetrics.grossPnl,
              total_charges: closeMetrics.totalCharges,
              net_pnl: closeMetrics.netPnl,
              charges_breakdown: closeMetrics.chargesBreakdown,
            });
          }

          if (hasMilestoneData(item)) {
            Object.assign(updatePayload, {
              milestone1_target: item.milestone1_target ?? null,
              milestone1_status: item.milestone1_status ?? null,
              milestone1_trailing_sl: item.milestone1_trailing_sl ?? null,
              milestone1_trailing_sl_trigger: item.milestone1_trailing_sl_trigger ?? null,
              milestone1_trailing_sl_limit: item.milestone1_trailing_sl_limit ?? null,
              milestone2_target: item.milestone2_target ?? null,
              milestone2_status: item.milestone2_status ?? null,
              milestone2_trailing_sl: item.milestone2_trailing_sl ?? null,
              milestone2_trailing_sl_trigger: item.milestone2_trailing_sl_trigger ?? null,
              milestone2_trailing_sl_limit: item.milestone2_trailing_sl_limit ?? null,
              milestone3_target: item.milestone3_target ?? null,
              milestone3_status: item.milestone3_status ?? null,
              milestone3_trailing_sl: item.milestone3_trailing_sl ?? null,
              milestone3_trailing_sl_trigger: item.milestone3_trailing_sl_trigger ?? null,
              milestone3_trailing_sl_limit: item.milestone3_trailing_sl_limit ?? null,
              current_trailing_sl: item.current_trailing_sl ?? null,
              last_reached_milestone: item.last_reached_milestone ?? null,
              milestones_updated_at: item.milestones_updated_at ?? now,
            });
          }

          if (item.current_trailing_sl != null) {
            updatePayload.current_stop_loss = item.current_trailing_sl;
            await supabase.from('stop_loss_history').insert({
              trade_id: existingTrade.id,
              previous_stop: existingTrade.current_stop_loss,
              new_stop: item.current_trailing_sl,
              stop_type: 'TRAIL',
              notes: item.notes ? `AI update: ${item.notes}` : 'AI milestone trailing SL update',
              created_by: userId,
              created_at: now,
            });
          }

          let { error: updateErr } = await supabase
            .from('trades')
            .update(updatePayload as any)
            .eq('id', existingTrade.id);

          if (updateErr && isMissingMilestoneColumnError(updateErr)) {
            const fallbackUpdate = stripMilestoneTriggerLimitColumns(updatePayload);
            ({ error: updateErr } = await supabase
              .from('trades')
              .update(fallbackUpdate as any)
              .eq('id', existingTrade.id));
          }

          if (updateErr) {
            throw new Error(`Failed to update trade ${item.symbol}: ${updateErr.message}`);
          }

          insertedTradeIds.push(existingTrade.id);
          successful.push({
            index: item.index,
            symbol: item.symbol,
            id: existingTrade.id,
            status: shouldAutoClose ? 'CLOSED' : 'OPEN',
            exitPrice: shouldAutoClose ? item.exitPrice ?? null : null,
            netPnl: shouldAutoClose ? closeMetrics?.netPnl ?? null : null,
          });

          if (hasMilestoneData(item)) {
            try {
              const historyPayload = {
                trade_id: existingTrade.id,
                milestone1_target: item.milestone1_target ?? null,
                milestone1_status: item.milestone1_status ?? 'PENDING',
                milestone1_trailing_sl: item.milestone1_trailing_sl ?? null,
                milestone1_trailing_sl_trigger: item.milestone1_trailing_sl_trigger ?? null,
                milestone1_trailing_sl_limit: item.milestone1_trailing_sl_limit ?? null,
                milestone2_target: item.milestone2_target ?? null,
                milestone2_status: item.milestone2_status ?? 'PENDING',
                milestone2_trailing_sl: item.milestone2_trailing_sl ?? null,
                milestone2_trailing_sl_trigger: item.milestone2_trailing_sl_trigger ?? null,
                milestone2_trailing_sl_limit: item.milestone2_trailing_sl_limit ?? null,
                milestone3_target: item.milestone3_target ?? null,
                milestone3_status: item.milestone3_status ?? 'PENDING',
                milestone3_trailing_sl: item.milestone3_trailing_sl ?? null,
                milestone3_trailing_sl_trigger: item.milestone3_trailing_sl_trigger ?? null,
                milestone3_trailing_sl_limit: item.milestone3_trailing_sl_limit ?? null,
                current_trailing_sl: item.current_trailing_sl ?? null,
                last_reached_milestone: item.last_reached_milestone ?? null,
                notes: item.notes ?? null,
                raw_gemini_input: item.raw_gemini_input ?? null,
                created_by: userId,
                created_at: item.milestones_updated_at ?? now,
              };
              const { error: mErr } = await (supabase as any)
                .from('trade_milestone_history')
                .insert(historyPayload);
              if (mErr && isMissingMilestoneColumnError(mErr)) {
                await (supabase as any)
                  .from('trade_milestone_history')
                  .insert(stripMilestoneTriggerLimitColumns(historyPayload));
              }
            } catch (mErr) {
              console.warn('Could not record milestone history on trade update:', mErr);
            }
          }

          continue;
        }
      }

      const tradeInsertPayload: Record<string, unknown> = {
        household_id: householdId,
        portfolio_owner_id: item.portfolioOwnerId!,
        broker_id: item.brokerId!,
        symbol: item.symbol,
        exchange: item.exchange,
        trade_type: item.dbTradeType,
        direction: item.direction,
        quantity: item.quantity,
        entry_price: item.entryPrice,
        exit_price: shouldAutoClose ? item.exitPrice ?? null : null,
        entry_at: effectiveEntryAt,
        exit_at: shouldAutoClose ? effectiveExitAt : null,
        gross_pnl: shouldAutoClose ? closeMetrics?.grossPnl ?? null : null,
        total_charges: shouldAutoClose ? closeMetrics?.totalCharges ?? 0 : 0,
        net_pnl: shouldAutoClose ? closeMetrics?.netPnl ?? null : null,
        charges_breakdown: shouldAutoClose ? closeMetrics?.chargesBreakdown ?? null : null,
        status: shouldAutoClose ? 'CLOSED' : 'OPEN',
        notes: item.notes ?? null,
        initial_stop_loss: item.initialStopLoss,
        initial_risk_per_share: item.riskPerShare ?? null,
        initial_risk_rupees: item.riskRupees ?? null,
        initial_risk_pct: item.riskPct ?? null,
        planned_target: item.targetPrice ?? null,
        planned_rr: item.plannedRR ?? null,
        r1_price: item.r1Price ?? null,
        r2_price: item.r2Price ?? null,
        r3_price: item.r3Price ?? null,
        strategy_name: item.strategy ?? (item.tradeType === 'SWING' ? 'SWING' : null),
        current_stop_loss: item.current_trailing_sl ?? item.initialStopLoss,
        milestone1_target: item.milestone1_target ?? null,
        milestone1_status: item.milestone1_status ?? null,
        milestone1_trailing_sl: item.milestone1_trailing_sl ?? null,
        milestone1_trailing_sl_trigger: item.milestone1_trailing_sl_trigger ?? null,
        milestone1_trailing_sl_limit: item.milestone1_trailing_sl_limit ?? null,
        milestone2_target: item.milestone2_target ?? null,
        milestone2_status: item.milestone2_status ?? null,
        milestone2_trailing_sl: item.milestone2_trailing_sl ?? null,
        milestone2_trailing_sl_trigger: item.milestone2_trailing_sl_trigger ?? null,
        milestone2_trailing_sl_limit: item.milestone2_trailing_sl_limit ?? null,
        milestone3_target: item.milestone3_target ?? null,
        milestone3_status: item.milestone3_status ?? null,
        milestone3_trailing_sl: item.milestone3_trailing_sl ?? null,
        milestone3_trailing_sl_trigger: item.milestone3_trailing_sl_trigger ?? null,
        milestone3_trailing_sl_limit: item.milestone3_trailing_sl_limit ?? null,
        current_trailing_sl: item.current_trailing_sl ?? null,
        last_reached_milestone: item.last_reached_milestone ?? null,
        milestones_updated_at: item.milestones_updated_at ?? null,
        created_by: userId,
        created_at: now,
        updated_at: now,
      };

      let { data: trade, error: insertError } = await supabase
        .from('trades')
        .insert(tradeInsertPayload as any)
        .select('id')
        .single();

      if (insertError && isMissingMilestoneColumnError(insertError)) {
        ({ data: trade, error: insertError } = await supabase
          .from('trades')
          .insert(stripMilestoneTriggerLimitColumns(tradeInsertPayload) as any)
          .select('id')
          .single());
      }

      if (insertError || !trade) {
        throw new Error(
          `Failed to insert trade for ${item.symbol}: ${insertError?.message || 'Database error'}`
        );
      }

      insertedTradeIds.push(trade.id);

      // Record the initial and imported active stops together in one write.
      const stopHistoryEntries: Database['public']['Tables']['stop_loss_history']['Insert'][] = [
        {
          trade_id: trade.id,
          previous_stop: null,
          new_stop: item.initialStopLoss,
          stop_type: 'INITIAL',
          notes: 'Initial stop-loss set via JSON trade import',
          created_by: userId,
          created_at: now,
        },
      ];
      if (
        item.current_trailing_sl != null &&
        item.current_trailing_sl !== item.initialStopLoss
      ) {
        stopHistoryEntries.push({
          trade_id: trade.id,
          previous_stop: item.initialStopLoss,
          new_stop: item.current_trailing_sl,
          stop_type: 'TRAIL',
          notes: 'Active trailing stop-loss imported with trade',
          created_by: userId,
          created_at: item.milestones_updated_at ?? now,
        });
      }

      const { error: slError } = await supabase
        .from('stop_loss_history')
        .insert(stopHistoryEntries);

      if (slError) {
        throw new Error(
          `Failed to create initial stop-loss history for ${item.symbol}: ${slError.message}`
        );
      }

      // If milestones were imported, insert into trade_milestone_history
      if (hasMilestoneData(item)) {
        try {
          const historyPayload = {
            trade_id: trade.id,
            milestone1_target: item.milestone1_target ?? null,
            milestone1_status: item.milestone1_status ?? 'PENDING',
            milestone1_trailing_sl: item.milestone1_trailing_sl ?? null,
            milestone1_trailing_sl_trigger: item.milestone1_trailing_sl_trigger ?? null,
            milestone1_trailing_sl_limit: item.milestone1_trailing_sl_limit ?? null,
            milestone2_target: item.milestone2_target ?? null,
            milestone2_status: item.milestone2_status ?? 'PENDING',
            milestone2_trailing_sl: item.milestone2_trailing_sl ?? null,
            milestone2_trailing_sl_trigger: item.milestone2_trailing_sl_trigger ?? null,
            milestone2_trailing_sl_limit: item.milestone2_trailing_sl_limit ?? null,
            milestone3_target: item.milestone3_target ?? null,
            milestone3_status: item.milestone3_status ?? 'PENDING',
            milestone3_trailing_sl: item.milestone3_trailing_sl ?? null,
            milestone3_trailing_sl_trigger: item.milestone3_trailing_sl_trigger ?? null,
            milestone3_trailing_sl_limit: item.milestone3_trailing_sl_limit ?? null,
            current_trailing_sl: item.current_trailing_sl ?? null,
            last_reached_milestone: item.last_reached_milestone ?? null,
            notes: item.notes ?? null,
            raw_gemini_input: item.raw_gemini_input ?? null,
            created_by: userId,
            created_at: item.milestones_updated_at ?? now,
          };
          const { error: mErr } = await (supabase as any)
            .from('trade_milestone_history')
            .insert(historyPayload);
          if (mErr && isMissingMilestoneColumnError(mErr)) {
            await (supabase as any)
              .from('trade_milestone_history')
              .insert(stripMilestoneTriggerLimitColumns(historyPayload));
          }
        } catch (mErr) {
          console.warn('Could not record trade_milestone_history on trade import:', mErr);
        }
      }

      successful.push({
        index: item.index,
        symbol: item.symbol,
        id: trade.id,
        status: shouldAutoClose ? 'CLOSED' : 'OPEN',
        exitPrice: shouldAutoClose ? item.exitPrice ?? null : null,
        netPnl: shouldAutoClose ? closeMetrics?.netPnl ?? null : null,
      });
    }

    return {
      success: true,
      importedCount: successful.length,
      tradeIds: insertedTradeIds,
      summary: { successful, rejected },
    };
  } catch (error: unknown) {
    // Compensating rollback: delete all partially inserted trades in this batch
    const errorMsg = error instanceof Error ? error.message : 'Database error';
    console.error('Batch import failed, executing compensating rollback:', error);
    if (insertedTradeIds.length > 0) {
      await supabase.from('trades').delete().in('id', insertedTradeIds);
    }
    return {
      success: false,
      importedCount: 0,
      tradeIds: [],
      summary: {
        successful: [],
        rejected: validList.map((t) => ({
          index: t.index,
          symbol: t.symbol,
          error: errorMsg || 'Batch transaction failed',
        })),
      },
      error: errorMsg || 'Database failure during batch import',
    };
  }
}
