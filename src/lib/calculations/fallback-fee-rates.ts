/**
 * Client-safe default broker fee-rate snapshots.
 * Shared by server-side fallback paths and client-side P&L preview modals
 * so preview math always mirrors the calculation engine without importing
 * server-only Supabase modules.
 */

import type {
  BrokerCode,
  ExchangeCode,
  FeeRate,
  FeeRateSnapshot,
  TradeType,
} from '@/lib/calculations/types';

export function getHardcodedFallbackRates(
  brokerCode: BrokerCode,
  exchange: ExchangeCode,
  productType: TradeType
): FeeRateSnapshot {
  const isKite = brokerCode === 'KITE';
  const isIntraday = productType === 'INTRADAY';
  const isBSE = exchange === 'BSE';

  const rates: FeeRate[] = [
    {
      chargeType: 'BROKERAGE',
      rate: 0.0003,
      maxPerOrder: isIntraday ? (isKite ? 20 : 5) : null,
      appliesToSide: 'BOTH',
      calculationBasis: 'TURNOVER_PCT',
      securityGroup: null,
    },
    {
      chargeType: 'STT',
      rate: isIntraday ? 0.00025 : 0.001,
      maxPerOrder: null,
      appliesToSide: isIntraday ? 'SELL' : 'BOTH',
      calculationBasis: 'TURNOVER_PCT',
      securityGroup: null,
    },
    {
      chargeType: 'EXCHANGE_TXN',
      rate: isBSE ? (isKite ? 0.0000375 : 0.0000307) : 0.0000307,
      maxPerOrder: null,
      appliesToSide: 'BOTH',
      calculationBasis: 'TURNOVER_PCT',
      securityGroup: null,
    },
    {
      chargeType: 'SEBI',
      rate: 0.000001,
      maxPerOrder: null,
      appliesToSide: 'BOTH',
      calculationBasis: 'TURNOVER_PCT',
      securityGroup: null,
    },
    {
      chargeType: 'STAMP_DUTY',
      rate: isIntraday ? 0.00003 : 0.00015,
      maxPerOrder: null,
      appliesToSide: 'BUY',
      calculationBasis: 'TURNOVER_PCT',
      securityGroup: null,
    },
    {
      chargeType: 'GST',
      rate: 0.18,
      maxPerOrder: null,
      appliesToSide: 'BOTH',
      calculationBasis: 'ON_SERVICE_CHARGES',
      securityGroup: null,
    },
  ];

  if (!isIntraday) {
    rates.push({
      chargeType: 'DP',
      rate: isKite ? 15.34 : 9.0,
      maxPerOrder: null,
      appliesToSide: 'SELL',
      calculationBasis: 'FLAT_PER_EVENT',
      securityGroup: null,
    });
  }

  if (!isKite && exchange === 'NSE') {
    rates.push({
      chargeType: 'IPFT',
      rate: 0.000000001,
      maxPerOrder: null,
      appliesToSide: 'BOTH',
      calculationBasis: 'TURNOVER_PCT',
      securityGroup: null,
    });
  }

  return {
    brokerId: 'fallback',
    brokerCode,
    exchange,
    productType,
    rates,
    capturedAt: new Date().toISOString(),
    sourceUrl: undefined,
  };
}
