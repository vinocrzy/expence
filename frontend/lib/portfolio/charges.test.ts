import { describe, expect, it } from 'vitest';
import { calculateIndianDeliveryCharges } from './charges';

describe('Indian Equity Delivery Charges', () => {
  it('calculates NSE BUY delivery charges accurately (₹1,00,000 turnover, zero brokerage)', () => {
    const c = calculateIndianDeliveryCharges('BUY', 'NSE', 100, 1000);
    // STT: 0.1% rounded = 100
    expect(c.stt).toBe(100);
    // Stamp duty: 0.015% rounded = 15
    expect(c.stampDuty).toBe(15);
    // NSE txn: 0.00297% = 2.97
    expect(c.exchangeTxnCharge).toBe(2.97);
    // SEBI: 0.0001% = 0.10
    expect(c.sebiCharge).toBe(0.1);
    // GST: 18% on (0 + 2.97 + 0.10) = 0.55
    expect(c.gst).toBe(0.55);
    // No DP charge on buy
    expect(c.dpCharge).toBe(0);
    expect(c.total).toBe(118.62);
  });

  it('calculates NSE SELL delivery charges accurately (includes DP charge, zero stamp duty)', () => {
    const c = calculateIndianDeliveryCharges('SELL', 'NSE', 100, 1000);
    expect(c.stt).toBe(100);
    expect(c.stampDuty).toBe(0);
    expect(c.dpCharge).toBe(15.93);
    expect(c.exchangeTxnCharge).toBe(2.97);
    expect(c.sebiCharge).toBe(0.1);
    expect(c.gst).toBe(0.55);
    expect(c.total).toBe(119.55);
  });

  it('uses BSE transaction rate when exchange is BSE', () => {
    const bse = calculateIndianDeliveryCharges('BUY', 'BSE', 100, 1000);
    // BSE txn: 0.00375% = 3.75
    expect(bse.exchangeTxnCharge).toBe(3.75);
  });

  it('exempts ETF BUY from STT and charges 0.001% on ETF SELL', () => {
    const buy = calculateIndianDeliveryCharges('BUY', 'NSE', 100, 1000, { isEtf: true });
    expect(buy.stt).toBe(0);
    const sell = calculateIndianDeliveryCharges('SELL', 'NSE', 100, 1000, { isEtf: true });
    expect(sell.stt).toBe(1);
  });

  it('returns zero charges for corporate actions (BONUS, SPLIT, DIVIDEND)', () => {
    expect(calculateIndianDeliveryCharges('BONUS', 'NSE', 10, 0).total).toBe(0);
    expect(calculateIndianDeliveryCharges('SPLIT', 'NSE', 10, 0).total).toBe(0);
    expect(calculateIndianDeliveryCharges('DIVIDEND', 'NSE', 10, 5).total).toBe(0);
  });
});
