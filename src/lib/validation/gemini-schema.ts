/**
 * TradeVault — Gemini Milestone Schema & Normalizer
 *
 * Validates structured JSON from the user's Gemini trading skill.
 * Supports nested milestones, array of milestones, and flat field structures.
 * Never computes milestone prices or trailing stop-loss values itself;
 * only parses, validates, and normalizes values received from Gemini.
 */

import { z } from 'zod';

export type MilestoneStatus = 'PENDING' | 'REACHED' | 'MISSED' | 'CANCELLED';

export interface MilestoneItem {
  targetPrice: number | null;
  status: MilestoneStatus;
  trailingStopLoss: number | null;
  trailingStopLossTrigger?: number | null;
  trailingStopLossLimit?: number | null;
}

export interface TradeDetailsItem {
  portfolioOwner: string;
  broker: string;
  exchange: 'NSE' | 'BSE';
  symbol: string;
  tradeType: string;
  direction: 'LONG' | 'SHORT';
  entryPrice: number | null;
  initialStopLoss: number | null;
  exitPrice?: number | null;
  exitAt?: string | null;
  entryAt?: string | null;
  quantity: number | null;
  strategy?: string;
}

export interface NormalizedGeminiMilestones {
  tradeId?: string;
  symbol?: string;
  portfolioOwner?: string;
  broker?: string;
  exchange?: 'NSE' | 'BSE';
  tradeType?: string;
  direction?: 'LONG' | 'SHORT';
  entryPrice?: number | null;
  initialStopLoss?: number | null;
  exitPrice?: number | null;
  exitAt?: string | null;
  entryAt?: string | null;
  quantity?: number | null;
  strategy?: string;
  tradeDetails?: TradeDetailsItem;
  milestone1: MilestoneItem;
  milestone2: MilestoneItem;
  milestone3: MilestoneItem;
  currentTrailingStopLoss: number | null;
  lastReachedMilestone: string | null;
  timestamp: string;
  notes?: string;
  rawJson?: Record<string, unknown>;
}

export const MILESTONE_SL_TRIGGER_LIMIT_COLUMNS = [
  'milestone1_trailing_sl_trigger',
  'milestone1_trailing_sl_limit',
  'milestone2_trailing_sl_trigger',
  'milestone2_trailing_sl_limit',
  'milestone3_trailing_sl_trigger',
  'milestone3_trailing_sl_limit',
] as const;

export interface MilestoneTriggerLimitFields {
  milestone1_trailing_sl_trigger: number | null;
  milestone1_trailing_sl_limit: number | null;
  milestone2_trailing_sl_trigger: number | null;
  milestone2_trailing_sl_limit: number | null;
  milestone3_trailing_sl_trigger: number | null;
  milestone3_trailing_sl_limit: number | null;
}

/** Detects PostgREST / PostgreSQL errors caused by Migration 009 columns not yet existing. */
export function isMissingMilestoneColumnError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { code?: unknown; message?: unknown; details?: unknown };
  const code = typeof err.code === 'string' ? err.code : '';
  const text = `${typeof err.message === 'string' ? err.message : ''} ${typeof err.details === 'string' ? err.details : ''}`;
  const mentionsTriggerLimitColumn = MILESTONE_SL_TRIGGER_LIMIT_COLUMNS.some((col) =>
    text.includes(col)
  );
  if (!mentionsTriggerLimitColumn) return false;
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    /does not exist|could not find/i.test(text)
  );
}

/** Returns a shallow copy without the Migration 009 trigger/limit columns. */
export function stripMilestoneTriggerLimitColumns<T extends Record<string, unknown>>(
  payload: T
): Omit<T, (typeof MILESTONE_SL_TRIGGER_LIMIT_COLUMNS)[number]> {
  const copy = { ...payload };
  for (const col of MILESTONE_SL_TRIGGER_LIMIT_COLUMNS) {
    delete copy[col];
  }
  return copy;
}

const statusEnum = z.enum(['PENDING', 'REACHED', 'MISSED', 'CANCELLED']);

function normalizeStatus(val: unknown): MilestoneStatus {
  if (typeof val !== 'string') return 'PENDING';
  const upper = val.trim().toUpperCase();
  if (['REACHED', 'HIT', 'ACHIEVED', 'DONE', 'COMPLETED'].includes(upper)) return 'REACHED';
  if (['MISSED', 'FAILED'].includes(upper)) return 'MISSED';
  if (['CANCELLED', 'CANCELED'].includes(upper)) return 'CANCELLED';
  return 'PENDING';
}

function parseNum(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
}

function firstPresent(obj: Record<string, unknown>, keys: readonly string[]): unknown {
  for (const key of keys) {
    if (obj[key] !== undefined && obj[key] !== null && obj[key] !== '') {
      return obj[key];
    }
  }
  return undefined;
}

function parsePositiveField(
  rawVal: unknown,
  label: string
): { value: number | null; error?: string } {
  if (rawVal === undefined || rawVal === null || rawVal === '') {
    return { value: null };
  }
  const num = Number(rawVal);
  if (!Number.isFinite(num) || num <= 0) {
    return {
      value: null,
      error: `${label} must be a positive number (> 0), received "${String(rawVal)}"`,
    };
  }
  return { value: num };
}

function parseOptionalIsoDate(
  rawVal: unknown,
  label: string
): { value: string | null; error?: string } {
  if (rawVal === undefined || rawVal === null || rawVal === '') {
    return { value: null };
  }
  if (typeof rawVal !== 'string') {
    return { value: null, error: `${label} must be a valid ISO date/time string` };
  }
  const trimmed = rawVal.trim();
  if (!trimmed) return { value: null };
  const parsed = new Date(trimmed);
  if (isNaN(parsed.getTime())) {
    return { value: null, error: `${label} must be a valid date/time, received "${trimmed}"` };
  }
  return { value: trimmed };
}

const SL_VALUE_KEYS = [
  'trailing_stop_loss',
  'trailingStopLoss',
  'trailing_sl',
  'trailing_stop',
  'trail_sl',
  'trail_stop',
  'planned_trailing_stop_loss',
  'planned_trailing_sl',
  'stop_loss_target',
  'sl',
] as const;

const SL_TRIGGER_KEYS = [
  'trailing_stop_loss_trigger',
  'trailingStopLossTrigger',
  'trailing_sl_trigger',
  'trailingSlTrigger',
  'stop_loss_trigger',
  'stopLossTrigger',
  'sl_trigger',
  'slTrigger',
  'trigger_price',
  'triggerPrice',
] as const;

const SL_LIMIT_KEYS = [
  'trailing_stop_loss_limit',
  'trailingStopLossLimit',
  'trailing_sl_limit',
  'trailingSlLimit',
  'stop_loss_limit',
  'stopLossLimit',
  'sl_limit',
  'slLimit',
  'limit_price',
  'limitPrice',
] as const;

function parseMilestoneObject(
  rawMs: Record<string, unknown>,
  index: 1 | 2 | 3
): { item: MilestoneItem; error?: string } {
  const slRaw = firstPresent(rawMs, SL_VALUE_KEYS);
  let slObjTrigger: unknown;
  let slObjLimit: unknown;
  let slScalar: unknown;

  if (slRaw && typeof slRaw === 'object' && !Array.isArray(slRaw)) {
    const slObj = slRaw as Record<string, unknown>;
    slObjTrigger = firstPresent(slObj, ['trigger_price', 'triggerPrice', 'trigger']);
    slObjLimit = firstPresent(slObj, ['limit_price', 'limitPrice', 'limit']);
  } else {
    slScalar = slRaw;
  }

  const triggerRaw = firstPresent(rawMs, SL_TRIGGER_KEYS) ?? slObjTrigger;
  const limitRaw = firstPresent(rawMs, SL_LIMIT_KEYS) ?? slObjLimit;

  const parsedSl = parsePositiveField(slScalar, `Milestone ${index} trailing stop-loss`);
  if (parsedSl.error) return { item: emptyMilestone(), error: parsedSl.error };

  const parsedTrigger = parsePositiveField(triggerRaw, `Milestone ${index} trailing stop-loss trigger`);
  if (parsedTrigger.error) return { item: emptyMilestone(), error: parsedTrigger.error };

  const parsedLimit = parsePositiveField(limitRaw, `Milestone ${index} trailing stop-loss limit`);
  if (parsedLimit.error) return { item: emptyMilestone(), error: parsedLimit.error };

  const trailingStopLossTrigger = parsedTrigger.value ?? parsedSl.value ?? null;
  const trailingStopLossLimit = parsedLimit.value ?? null;
  const trailingStopLoss = parsedSl.value ?? trailingStopLossTrigger ?? null;

  return {
    item: {
      targetPrice: parseNum(rawMs.target_price ?? rawMs.targetPrice ?? rawMs.target ?? rawMs.price),
      status: normalizeStatus(rawMs.status),
      trailingStopLoss,
      trailingStopLossTrigger,
      trailingStopLossLimit,
    },
  };
}

function emptyMilestone(): MilestoneItem {
  return {
    targetPrice: null,
    status: 'PENDING',
    trailingStopLoss: null,
    trailingStopLossTrigger: null,
    trailingStopLossLimit: null,
  };
}

function parseMilestoneFlat(
  raw: Record<string, unknown>,
  index: 1 | 2 | 3
): { item: MilestoneItem; error?: string } {
  const n = index;
  const targetPrice = parseNum(
    firstPresent(raw, [
      `milestone${n}_target_price`,
      `milestone${n}_target`,
      `milestone${n}TargetPrice`,
      `milestone${n}Target`,
      `milestone_${n}_target_price`,
      `milestone_${n}_target`,
      `milestone_${n}TargetPrice`,
      `milestone_${n}Target`,
      `m${n}TargetPrice`,
      `m${n}Target`,
      `m${n}_target`,
    ])
  );
  const status = normalizeStatus(
    firstPresent(raw, [
      `milestone${n}_status`,
      `milestone${n}Status`,
      `milestone_${n}_status`,
      `milestone_${n}Status`,
      `m${n}_status`,
      `m${n}Status`,
    ])
  );

  const slRaw = firstPresent(raw, [
    `milestone${n}_trailing_stop_loss`,
    `milestone${n}_trailing_sl`,
    `milestone${n}TrailingStopLoss`,
    `milestone${n}TrailingSl`,
    `milestone_${n}_trailing_stop_loss`,
    `milestone_${n}_trailing_sl`,
    `milestone_${n}TrailingStopLoss`,
    `milestone_${n}TrailingSl`,
    `m${n}TrailingStopLoss`,
    `m${n}TrailingSl`,
    `m${n}_trailing_sl`,
  ]);
  const triggerRaw = firstPresent(raw, [
    `milestone${n}_trailing_stop_loss_trigger`,
    `milestone${n}_trailing_sl_trigger`,
    `milestone${n}TrailingStopLossTrigger`,
    `milestone${n}TrailingSlTrigger`,
    `milestone_${n}_trailing_stop_loss_trigger`,
    `milestone_${n}_trailing_sl_trigger`,
    `milestone_${n}TrailingStopLossTrigger`,
    `milestone_${n}TrailingSlTrigger`,
    `m${n}TrailingStopLossTrigger`,
    `m${n}TrailingSlTrigger`,
    `m${n}_trailing_sl_trigger`,
    `m${n}_sl_trigger`,
    `m${n}SlTrigger`,
  ]);
  const limitRaw = firstPresent(raw, [
    `milestone${n}_trailing_stop_loss_limit`,
    `milestone${n}_trailing_sl_limit`,
    `milestone${n}TrailingStopLossLimit`,
    `milestone${n}TrailingSlLimit`,
    `milestone_${n}_trailing_stop_loss_limit`,
    `milestone_${n}_trailing_sl_limit`,
    `milestone_${n}TrailingStopLossLimit`,
    `milestone_${n}TrailingSlLimit`,
    `m${n}TrailingStopLossLimit`,
    `m${n}TrailingSlLimit`,
    `m${n}_trailing_sl_limit`,
    `m${n}_sl_limit`,
    `m${n}SlLimit`,
  ]);

  const parsedSl = parsePositiveField(slRaw, `Milestone ${n} trailing stop-loss`);
  if (parsedSl.error) return { item: emptyMilestone(), error: parsedSl.error };

  const parsedTrigger = parsePositiveField(triggerRaw, `Milestone ${n} trailing stop-loss trigger`);
  if (parsedTrigger.error) return { item: emptyMilestone(), error: parsedTrigger.error };

  const parsedLimit = parsePositiveField(limitRaw, `Milestone ${n} trailing stop-loss limit`);
  if (parsedLimit.error) return { item: emptyMilestone(), error: parsedLimit.error };

  const trailingStopLossTrigger = parsedTrigger.value ?? parsedSl.value ?? null;
  const trailingStopLossLimit = parsedLimit.value ?? null;
  const trailingStopLoss = parsedSl.value ?? trailingStopLossTrigger ?? null;

  return {
    item: {
      targetPrice,
      status,
      trailingStopLoss,
      trailingStopLossTrigger,
      trailingStopLossLimit,
    },
  };
}

/**
 * Extracts per-milestone SL trigger and limit prices from stored raw_gemini_input
 * (handles both JSONB object and JSON-stringified payloads).
 */
export function extractMilestoneTriggerLimitsFromRawInput(
  rawInput: unknown
): MilestoneTriggerLimitFields {
  const empty: MilestoneTriggerLimitFields = {
    milestone1_trailing_sl_trigger: null,
    milestone1_trailing_sl_limit: null,
    milestone2_trailing_sl_trigger: null,
    milestone2_trailing_sl_limit: null,
    milestone3_trailing_sl_trigger: null,
    milestone3_trailing_sl_limit: null,
  };
  if (!rawInput) return empty;
  if (typeof rawInput !== 'string' && typeof rawInput !== 'object') return empty;
  const parsed = parseAndValidateGeminiJson(rawInput as string | Record<string, unknown>);
  if (!parsed.success || !parsed.data) return empty;
  return {
    milestone1_trailing_sl_trigger: parsed.data.milestone1.trailingStopLossTrigger ?? null,
    milestone1_trailing_sl_limit: parsed.data.milestone1.trailingStopLossLimit ?? null,
    milestone2_trailing_sl_trigger: parsed.data.milestone2.trailingStopLossTrigger ?? null,
    milestone2_trailing_sl_limit: parsed.data.milestone2.trailingStopLossLimit ?? null,
    milestone3_trailing_sl_trigger: parsed.data.milestone3.trailingStopLossTrigger ?? null,
    milestone3_trailing_sl_limit: parsed.data.milestone3.trailingStopLossLimit ?? null,
  };
}

/**
 * Intelligently extracts planned trailing stop losses from notes or rationale text
 * when JSON fields contain null.
 *
 * Example:
 * "On M1 (254.10), trail stop to SL2 Estimated Net Breakeven (241.00); on M2 (258.85), trail stop to SL3 (254.10); M3 target at 266.40."
 * => { m1: 241.00, m2: 254.10, m3: null }
 */
export function extractTrailingStopsFromNotes(notes?: string | null): {
  m1: number | null;
  m2: number | null;
  m3: number | null;
} {
  const result: { m1: number | null; m2: number | null; m3: number | null } = {
    m1: null,
    m2: null,
    m3: null,
  };

  if (!notes || typeof notes !== 'string') return result;

  // Split on clause boundaries: semicolon, pipe, newline, or sentence period followed by uppercase/on/m
  const clauses = notes.split(/(?:[;\n|]|\.\s+(?=[A-Z]|on\s|m\d))/i);

  for (const rawClause of clauses) {
    const clause = rawClause.trim();
    if (!clause) continue;

    const isM1 = /\b(?:m1|milestone\s*1|milestone_1|target\s*1)\b/i.test(clause);
    const isM2 = /\b(?:m2|milestone\s*2|milestone_2|target\s*2)\b/i.test(clause);
    const isM3 = /\b(?:m3|milestone\s*3|milestone_3|target\s*3)\b/i.test(clause);

    // Strip out SL labels like SL1, SL2, SL3, SL4 so the index number isn't mistakenly parsed as a price
    const cleanClause = clause.replace(/\bSL[1-4]\b/gi, '');

    // Look for trail / stop to / trailing_stop / trailing_sl / sl to followed by a numeric price
    const match = cleanClause.match(
      /(?:trail(?:ing)?(?:\s*(?:stop(?:-loss)?|sl|_stop|_sl))?|stop\s*(?:loss\s*)?to|sl\s*(?:to|=)?)\s*(?:to|at|=|:)?\s*[^0-9]*?(\d+(?:\.\d+)?)/i
    );

    if (match) {
      const val = parseFloat(match[1]);
      if (!isNaN(val) && val > 0) {
        if (isM1 && result.m1 === null) result.m1 = val;
        else if (isM2 && result.m2 === null) result.m2 = val;
        else if (isM3 && result.m3 === null) result.m3 = val;
      }
    }
  }

  return result;
}

/**
 * Validates and normalizes raw JSON text or object from Gemini trading skill.
 */
export function parseAndValidateGeminiJson(input: string | Record<string, unknown>): {
  success: boolean;
  data?: NormalizedGeminiMilestones;
  error?: string;
} {
  let raw: Record<string, unknown>;

  if (typeof input === 'string') {
    try {
      // Remove any markdown code block wrapping (e.g. ```json ... ```)
      const cleanJson = input
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
      raw = JSON.parse(cleanJson);
    } catch (e) {
      return {
        success: false,
        error: `Invalid JSON syntax: ${(e as Error).message}`,
      };
    }
  } else if (typeof input === 'object' && input !== null) {
    raw = input;
  } else {
    return { success: false, error: 'Input must be a valid JSON string or object.' };
  }

  try {
    const tradeId = (raw.trade_id || raw.tradeId || raw.id) as string | undefined;
    const symbol = (raw.symbol || raw.scrip || raw.ticker) as string | undefined;
    const notes = (raw.notes || raw.comment || raw.description) as string | undefined;

    // Last reached milestone
    const lastReached = (raw.last_reached_milestone ||
      raw.lastReachedMilestone ||
      raw.last_reached ||
      raw.current_milestone) as string | undefined;

    // Current active trailing stop loss
    const currentTrailingSL = parseNum(
      raw.current_active_trailing_stop_loss ??
      raw.current_active_trailing_sl ??
      raw.current_trailing_stop_loss ??
      raw.current_trailing_sl ??
      raw.currentTrailingStopLoss ??
      raw.currentTrailingSl ??
      raw.current_trailing_stop ??
      raw.currentActiveTrailingStopLoss ??
      raw.currentActiveTrailingSl ??
      raw.active_trailing_stop_loss ??
      raw.active_trailing_sl ??
      raw.activeTrailingStopLoss ??
      raw.activeTrailingSl ??
      raw.active_stop_loss ??
      raw.current_stop_loss ??
      raw.currentStopLoss ??
      raw.trailing_stop_loss ??
      raw.trailing_sl
    );

    // Timestamp
    const timestamp = (raw.timestamp ||
      raw.updated_at ||
      raw.updatedAt ||
      raw.last_update_timestamp ||
      new Date().toISOString()) as string;

    // Normalize milestone 1, 2, 3
    let m1: MilestoneItem = emptyMilestone();
    let m2: MilestoneItem = emptyMilestone();
    let m3: MilestoneItem = emptyMilestone();

    // Format 1: Array of milestones `milestones: [...]`
    if (Array.isArray(raw.milestones)) {
      const arr = raw.milestones;
      if (arr[0] && typeof arr[0] === 'object') {
        const res = parseMilestoneObject(arr[0] as Record<string, unknown>, 1);
        if (res.error) return { success: false, error: res.error };
        m1 = res.item;
      }
      if (arr[1] && typeof arr[1] === 'object') {
        const res = parseMilestoneObject(arr[1] as Record<string, unknown>, 2);
        if (res.error) return { success: false, error: res.error };
        m2 = res.item;
      }
      if (arr[2] && typeof arr[2] === 'object') {
        const res = parseMilestoneObject(arr[2] as Record<string, unknown>, 3);
        if (res.error) return { success: false, error: res.error };
        m3 = res.item;
      }
    } else {
      // Format 2: Nested object under `milestones` key: { milestones: { milestone_1: {...}, ... } }
      // OR top-level keys: `milestone1: { ... }` or `milestone_1: { ... }`
      let rawM1: Record<string, unknown> | undefined;
      let rawM2: Record<string, unknown> | undefined;
      let rawM3: Record<string, unknown> | undefined;

      if (raw.milestones && typeof raw.milestones === 'object' && !Array.isArray(raw.milestones)) {
        // Nested format (actual Gemini skill output):
        // { milestones: { milestone_1: { target_price, status, trailing_stop_loss, trailing_stop_loss_trigger, trailing_stop_loss_limit }, ... } }
        const ms = raw.milestones as Record<string, unknown>;
        rawM1 = (ms.milestone_1 || ms['milestone-1'] || ms.m1 || ms.milestone1) as Record<string, unknown> | undefined;
        rawM2 = (ms.milestone_2 || ms['milestone-2'] || ms.m2 || ms.milestone2) as Record<string, unknown> | undefined;
        rawM3 = (ms.milestone_3 || ms['milestone-3'] || ms.m3 || ms.milestone3) as Record<string, unknown> | undefined;
      } else {
        // Top-level flat keys: `milestone1: { ... }` or `milestone_1: { ... }`
        rawM1 = (raw.milestone1 || raw.milestone_1 || raw.m1) as Record<string, unknown> | undefined;
        rawM2 = (raw.milestone2 || raw.milestone_2 || raw.m2) as Record<string, unknown> | undefined;
        rawM3 = (raw.milestone3 || raw.milestone_3 || raw.m3) as Record<string, unknown> | undefined;
      }

      const r1 = rawM1 && typeof rawM1 === 'object'
        ? parseMilestoneObject(rawM1, 1)
        : parseMilestoneFlat(raw, 1);
      if (r1.error) return { success: false, error: r1.error };
      m1 = r1.item;

      const r2 = rawM2 && typeof rawM2 === 'object'
        ? parseMilestoneObject(rawM2, 2)
        : parseMilestoneFlat(raw, 2);
      if (r2.error) return { success: false, error: r2.error };
      m2 = r2.item;

      const r3 = rawM3 && typeof rawM3 === 'object'
        ? parseMilestoneObject(rawM3, 3)
        : parseMilestoneFlat(raw, 3);
      if (r3.error) return { success: false, error: r3.error };
      m3 = r3.item;
    }

    // Intelligent fallback: if any milestone's trailing stop-loss is null,
    // attempt to extract it from the notes/rationale text.
    if (notes) {
      const extractedStops = extractTrailingStopsFromNotes(notes);
      if (m1.trailingStopLoss === null && extractedStops.m1 !== null) {
        m1.trailingStopLoss = extractedStops.m1;
        m1.trailingStopLossTrigger = extractedStops.m1;
      }
      if (m2.trailingStopLoss === null && extractedStops.m2 !== null) {
        m2.trailingStopLoss = extractedStops.m2;
        m2.trailingStopLossTrigger = extractedStops.m2;
      }
      if (m3.trailingStopLoss === null && extractedStops.m3 !== null) {
        m3.trailingStopLoss = extractedStops.m3;
        m3.trailingStopLossTrigger = extractedStops.m3;
      }
    }

    // Trade Specifications (optional when importing only milestones, required when creating trade)
    const portfolioOwner = (raw.portfolio_owner || raw.portfolioOwner || raw.owner || 'me') as string;
    const broker = (raw.broker || raw.broker_name || 'ZERODHA') as string;
    const exchange = ((raw.exchange as string)?.toUpperCase() === 'BSE' ? 'BSE' : 'NSE') as 'NSE' | 'BSE';

    // Trade Type normalization (supports SWING, DELIVERY, INTRADAY, CNC, MIS)
    let tradeType = (raw.trade_type || raw.tradeType || raw.trading_type || raw.tradingType || 'SWING') as string;
    const upperTradeType = tradeType.toUpperCase().trim();
    if (upperTradeType === 'CNC') tradeType = 'SWING';
    else if (upperTradeType === 'MIS') tradeType = 'INTRADAY';

    const direction = ((raw.direction as string)?.toUpperCase() === 'SHORT' ? 'SHORT' : 'LONG') as 'LONG' | 'SHORT';
    const entryPrice = parseNum(raw.entry_price ?? raw.entryPrice ?? raw.price);
    const initialStopLoss = parseNum(raw.initial_stop_loss ?? raw.initialStopLoss ?? raw.stop_loss ?? raw.sl);
    const parsedExitPrice = parsePositiveField(raw.exit_price ?? raw.exitPrice, 'exit_price');
    if (parsedExitPrice.error) return { success: false, error: parsedExitPrice.error };
    const exitPrice = parsedExitPrice.value;
    const parsedExitAt = parseOptionalIsoDate(raw.exit_at ?? raw.exitAt, 'exit_at');
    if (parsedExitAt.error) return { success: false, error: parsedExitAt.error };
    const exitAt = parsedExitAt.value;
    const parsedEntryAt = parseOptionalIsoDate(raw.entry_at ?? raw.entryAt, 'entry_at');
    if (parsedEntryAt.error) return { success: false, error: parsedEntryAt.error };
    const entryAt = parsedEntryAt.value;

    // Quantity: from field or fallback to extracting from notes e.g. "Filled 30 shares"
    let quantity = parseNum(raw.quantity ?? raw.qty ?? raw.shares);
    if (quantity === null && notes) {
      const match =
        notes.match(/(?:filled\s+|qty[:\s]+|quantity[:\s]+)?(\d+)\s+shares/i) ||
        notes.match(/\bqty[:\s]+(\d+)\b/i) ||
        notes.match(/\b(\d+)\s+shares\b/i);
      if (match) {
        quantity = parseInt(match[1], 10);
      }
    }

    const strategy = (raw.strategy || raw.setup) as string | undefined;

    const tradeDetails: TradeDetailsItem | undefined = symbol
      ? {
          portfolioOwner: String(portfolioOwner).trim(),
          broker: String(broker).trim(),
          exchange,
          symbol: symbol.trim().toUpperCase(),
          tradeType,
          direction,
          entryPrice,
          initialStopLoss,
          exitPrice,
          exitAt,
          entryAt,
          quantity,
          strategy: strategy ? String(strategy).trim() : undefined,
        }
      : undefined;

    // Validation: at least one milestone or active stop loss must be present
    const hasAnyTarget = m1.targetPrice != null || m2.targetPrice != null || m3.targetPrice != null;
    const hasAnyStop =
      m1.trailingStopLoss != null ||
      m1.trailingStopLossTrigger != null ||
      m1.trailingStopLossLimit != null ||
      m2.trailingStopLoss != null ||
      m2.trailingStopLossTrigger != null ||
      m2.trailingStopLossLimit != null ||
      m3.trailingStopLoss != null ||
      m3.trailingStopLossTrigger != null ||
      m3.trailingStopLossLimit != null ||
      currentTrailingSL != null;

    if (!hasAnyTarget && !hasAnyStop) {
      return {
        success: false,
        error: 'JSON must contain at least one milestone target price or trailing stop-loss price.',
      };
    }

    return {
      success: true,
      data: {
        tradeId: tradeId?.trim(),
        symbol: symbol?.trim().toUpperCase(),
        portfolioOwner: String(portfolioOwner).trim(),
        broker: String(broker).trim(),
        exchange,
        tradeType,
        direction,
        entryPrice,
        initialStopLoss,
        exitPrice,
        exitAt,
        entryAt,
        quantity,
        strategy: strategy ? String(strategy).trim() : undefined,
        tradeDetails,
        milestone1: m1,
        milestone2: m2,
        milestone3: m3,
        currentTrailingStopLoss: currentTrailingSL,
        lastReachedMilestone: lastReached ? String(lastReached).trim() : null,
        timestamp,
        notes: notes ? String(notes).trim() : undefined,
        rawJson: raw,
      },
    };
  } catch (err) {
    return {
      success: false,
      error: `Validation error: ${(err as Error).message}`,
    };
  }
}
