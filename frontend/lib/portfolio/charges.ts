/**
 * Indian Equity Delivery Statutory Charges Calculator
 *
 * Matches Zerodha / Groww / Upstox NSE & BSE CNC (delivery) fee structure
 * (updated for Oct 2024 NSE "true-to-label" transaction charge).
 *
 * Rates:
 *  - Brokerage: ₹0 default for delivery (configurable per broker)
 *  - STT (Securities Transaction Tax): 0.1% on buy & sell turnover (rounded to nearest ₹)
 *  - Exchange Transaction Charge: NSE 0.00297% | BSE 0.00375%
 *  - SEBI Turnover Fee: ₹10 per crore (0.0001%)
 *  - Stamp Duty: 0.015% on BUY turnover only (rounded to nearest ₹)
 *  - GST: 18% on (Brokerage + Exchange Transaction Charge + SEBI Fee)
 *  - DP Charge: ₹15.93 (₹13.50 + 18% GST) on SELL delivery only (configurable)
 *
 * Note: Actual broker contract notes may vary slightly by depository/plan.
 */

import type { ChargeBreakdown, Exchange, TransactionType } from './types';

export interface ChargeOptions {
  /** Brokerage rate as percentage (0 = zero brokerage like Zerodha/Groww CNC) */
  brokerageRatePercent?: number;
  /** Optional flat brokerage cap per order in ₹ */
  brokerageCap?: number;
  /** DP charge in ₹ per sell scrip (incl. GST). Set 0 to omit. Default: 15.93 */
  dpCharge?: number;
  /** Whether the instrument is an ETF (STT on ETF delivery is 0.001% sell-only) */
  isEtf?: boolean;
}

const NSE_TXN_RATE = 0.0000297; // 0.00297%
const BSE_TXN_RATE = 0.0000375; // 0.00375%
const SEBI_RATE = 0.000001; // ₹10 per crore = 0.0001%
const EQUITY_STT_RATE = 0.001; // 0.1% buy & sell
const ETF_SELL_STT_RATE = 0.00001; // 0.001% sell only
const STAMP_DUTY_RATE = 0.00015; // 0.015% buy only
const GST_RATE = 0.18;
const DEFAULT_DP_CHARGE = 15.93; // CDSL ₹13.5 + 18% GST (Zerodha standard)

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/**
 * Calculate statutory Indian equity delivery charges for a trade.
 * Returns all-zero breakdown for corporate actions (BONUS, SPLIT, DIVIDEND).
 */
export function calculateIndianDeliveryCharges(
  type: TransactionType,
  exchange: Exchange,
  quantity: number,
  price: number,
  options: ChargeOptions = {}
): ChargeBreakdown {
  if (
    (type !== 'BUY' && type !== 'SELL' && type !== 'RIGHTS') ||
    !Number.isFinite(quantity) ||
    !Number.isFinite(price) ||
    quantity <= 0 ||
    price <= 0
  ) {
    return {
      brokerage: 0,
      stt: 0,
      exchangeTxnCharge: 0,
      sebiCharge: 0,
      stampDuty: 0,
      gst: 0,
      dpCharge: 0,
      total: 0,
    };
  }

  const turnover = quantity * price;
  const isBuySide = type === 'BUY' || type === 'RIGHTS';
  const isSellSide = type === 'SELL';
  const isEtf = options.isEtf ?? false;

  // Brokerage
  let brokerage = 0;
  if (type !== 'RIGHTS' && options.brokerageRatePercent && options.brokerageRatePercent > 0) {
    brokerage = turnover * (options.brokerageRatePercent / 100);
    if (options.brokerageCap !== undefined && options.brokerageCap >= 0) {
      brokerage = Math.min(brokerage, options.brokerageCap);
    }
  }
  brokerage = round2(brokerage);

  // STT — rounded to nearest rupee per Indian Exchange rules
  let stt = 0;
  if (type !== 'RIGHTS') {
    if (isEtf) {
      stt = isSellSide ? Math.round(turnover * ETF_SELL_STT_RATE) : 0;
    } else {
      stt = Math.round(turnover * EQUITY_STT_RATE);
    }
  }

  // Exchange transaction charges
  const txnRate = exchange === 'BSE' ? BSE_TXN_RATE : NSE_TXN_RATE;
  const exchangeTxnCharge = type === 'RIGHTS' ? 0 : round2(turnover * txnRate);

  // SEBI turnover fee
  const sebiCharge = type === 'RIGHTS' ? 0 : round2(turnover * SEBI_RATE);

  // Stamp duty — buy side only, rounded to nearest rupee
  const stampDuty = isBuySide && type === 'BUY' ? Math.round(turnover * STAMP_DUTY_RATE) : 0;

  // GST: 18% on (Brokerage + Exchange Txn + SEBI)
  const gst = round2((brokerage + exchangeTxnCharge + sebiCharge) * GST_RATE);

  // DP charge — sell delivery only
  const dpCharge = isSellSide
    ? round2(options.dpCharge ?? DEFAULT_DP_CHARGE)
    : 0;

  const total = round2(
    brokerage + stt + exchangeTxnCharge + sebiCharge + stampDuty + gst + dpCharge
  );

  return {
    brokerage,
    stt,
    exchangeTxnCharge,
    sebiCharge,
    stampDuty,
    gst,
    dpCharge,
    total,
  };
}

export const INDIAN_CHARGE_RATES = {
  NSE_TXN_RATE,
  BSE_TXN_RATE,
  SEBI_RATE,
  EQUITY_STT_RATE,
  ETF_SELL_STT_RATE,
  STAMP_DUTY_RATE,
  GST_RATE,
  DEFAULT_DP_CHARGE,
};
