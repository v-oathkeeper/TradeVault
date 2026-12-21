-- TradeVault: Per-Milestone Stop-Loss Trigger & Limit Prices
-- Migration 009

-- ============================================================
-- 1. EXTEND trades table with per-milestone SL trigger & limit prices
-- ============================================================
ALTER TABLE trades
  ADD COLUMN IF NOT EXISTS milestone1_trailing_sl_trigger NUMERIC(14, 4),
  ADD COLUMN IF NOT EXISTS milestone1_trailing_sl_limit   NUMERIC(14, 4),
  ADD COLUMN IF NOT EXISTS milestone2_trailing_sl_trigger NUMERIC(14, 4),
  ADD COLUMN IF NOT EXISTS milestone2_trailing_sl_limit   NUMERIC(14, 4),
  ADD COLUMN IF NOT EXISTS milestone3_trailing_sl_trigger NUMERIC(14, 4),
  ADD COLUMN IF NOT EXISTS milestone3_trailing_sl_limit   NUMERIC(14, 4);

-- ============================================================
-- 2. EXTEND trade_milestone_history with per-milestone SL trigger & limit prices
-- ============================================================
ALTER TABLE trade_milestone_history
  ADD COLUMN IF NOT EXISTS milestone1_trailing_sl_trigger NUMERIC(14, 4),
  ADD COLUMN IF NOT EXISTS milestone1_trailing_sl_limit   NUMERIC(14, 4),
  ADD COLUMN IF NOT EXISTS milestone2_trailing_sl_trigger NUMERIC(14, 4),
  ADD COLUMN IF NOT EXISTS milestone2_trailing_sl_limit   NUMERIC(14, 4),
  ADD COLUMN IF NOT EXISTS milestone3_trailing_sl_trigger NUMERIC(14, 4),
  ADD COLUMN IF NOT EXISTS milestone3_trailing_sl_limit   NUMERIC(14, 4);
