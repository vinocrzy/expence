import { describe, expect, it } from 'vitest';
import {
  calculateHoldings,
  calculateRealizedPnL,
  sortTransactionsByDate,
  validateTransaction,
} from './holdings-calculator';
import { calculatePortfolioAnalyticsSimple, calculateRiskScore } from './portfolio-analytics';
import { parseNseNumber } from '../server/nse-client';
import type { MarketQuote, StockTransaction } from './types';

function makeTxn(over: Partial<StockTransaction> & { type: StockTransaction['type']; symbol: string; date: string }): StockTransaction {
  return {
    _id: `stock_txn_${Math.random().toString(36).slice(2)}`,
    exchange: 'NSE',
    quantity: 0,
    price: 0,
    createdAt: `${over.date}T10:00:00.000Z`,
    ...over,
  };
}

function makeQuote(over: Partial<MarketQuote> & { symbol: string; price: number }): MarketQuote {
  const exchange = over.exchange ?? 'NSE';
  return {
    _id: `quote_${exchange}_${over.symbol}`,
    exchange,
    timestamp: '2026-06-15T10:00:00.000Z',
    lastUpdated: '2026-06-15T10:00:00.000Z',
    ...over,
  };
}

describe('FIFO Holdings Calculator (Indian Share Market Rules)', () => {
  it('uses FIFO (not weighted avg) and keeps avgBuyPrice ex-charges', () => {
    // Lot 1: Buy 10 @ 100, charges 12
    // Lot 2: Buy 10 @ 200, charges 24
    // Sell 10 @ 250, charges 30 -> MUST consume Lot 1 (@100), leaving Lot 2 (@200)!
    const txns: StockTransaction[] = [
      makeTxn({ type: 'BUY', symbol: 'TCS', quantity: 10, price: 100, charges: 12, date: '2024-01-10' }),
      makeTxn({ type: 'BUY', symbol: 'TCS', quantity: 10, price: 200, charges: 24, date: '2025-02-10' }),
      makeTxn({ type: 'SELL', symbol: 'TCS', quantity: 10, price: 250, charges: 30, date: '2025-06-01' }),
    ];

    const result = calculateHoldings({
      transactions: txns,
      quotes: { NSE_TCS: makeQuote({ symbol: 'TCS', price: 260, previousClose: 250 }) },
      asOfDate: '2026-01-01',
    });

    expect(result.holdings).toHaveLength(1);
    const h = result.holdings[0];
    expect(h.totalUnits).toBe(10);
    // Remaining lot is Lot 2 @ 200 ex-charges (NOT weighted avg 150!)
    expect(h.avgBuyPrice).toBe(200);
    expect(h.investedValue).toBe(2000);
    expect(h.chargesPaid).toBe(24);
    expect(h.avgBuyPriceWithCharges).toBe(202.4);
    expect(h.currentValue).toBe(2600);
    expect(h.unrealisedPnL).toBe(600);
    expect(h.netUnrealisedPnL).toBe(576); // 600 - 24 open-lot charges

    // Realized P&L on Lot 1: (250 - 100) * 10 = 1500 gross; 1500 - 12 - 30 = 1458 net
    expect(h.realisedPnL).toBe(1500);
    expect(h.realisedPnLNet).toBe(1458);
    expect(result.summary.totalRealisedPnL).toBe(1500);
    expect(result.summary.totalRealisedPnLNet).toBe(1458);
    expect(result.summary.totalChargesPaid).toBe(66); // 12 + 24 + 30

    // Lot 1 held from 2024-01-10 to 2025-06-01 = >365 days -> LTCG!
    expect(result.closedPositions).toHaveLength(1);
    expect(result.closedPositions[0].term).toBe('LTCG');
    expect(result.closedPositions[0].ltcgPnL).toBe(1500);
    expect(result.closedPositions[0].stcgPnL).toBe(0);
  });

  it('orders same-day BUY before SELL deterministically', () => {
    const sell = makeTxn({
      type: 'SELL',
      symbol: 'INFY',
      quantity: 5,
      price: 1550,
      date: '2026-06-15',
      createdAt: '2026-06-15T04:00:00Z',
    });
    const buy = makeTxn({
      type: 'BUY',
      symbol: 'INFY',
      quantity: 10,
      price: 1500,
      date: '2026-06-15',
      createdAt: '2026-06-15T05:00:00Z',
    });

    const sorted = sortTransactionsByDate([sell, buy]);
    expect(sorted[0].type).toBe('BUY');
    expect(sorted[1].type).toBe('SELL');

    const result = calculateHoldings({
      transactions: [sell, buy],
      quotes: { NSE_INFY: makeQuote({ symbol: 'INFY', price: 1560, previousClose: 1490 }) },
      asOfDate: '2026-06-15',
    });

    expect(result.holdings[0].totalUnits).toBe(5);
    expect(result.closedPositions).toHaveLength(1);
    // Intraday Day's P&L:
    // Sold 5 bought today @ 1500, sold @ 1550 -> +250
    // Held 5 bought today @ 1500, LTP @ 1560 -> +300
    // Total Day's P&L = +550 (ignores prevClose 1490 for today's buys!)
    expect(result.holdings[0].dayPnL).toBe(550);
  });

  it('computes Day P&L vs Previous Close (NOT Open)', () => {
    const txns = [
      makeTxn({ type: 'BUY', symbol: 'RELIANCE', quantity: 10, price: 2400, date: '2025-01-01' }),
    ];
    const quotes = {
      NSE_RELIANCE: makeQuote({
        symbol: 'RELIANCE',
        price: 2550,
        open: 2600, // Even though price < open, it's UP vs previous close!
        previousClose: 2500,
      }),
    };

    const result = calculateHoldings({
      transactions: txns,
      quotes,
      asOfDate: '2026-06-15',
    });

    expect(result.holdings[0].dayChange).toBe(50);
    expect(result.holdings[0].dayChangePercent).toBe(2);
    expect(result.holdings[0].dayPnL).toBe(500);
    expect(result.summary.totalDayPnL).toBe(500);
    expect(result.summary.totalDayPnLPercent).toBe(2);

    const analytics = calculatePortfolioAnalyticsSimple(result.holdings, result.summary);
    expect(analytics.todayPnL).toBe(500);
    expect(analytics.todayPnLPercent).toBe(2);
  });

  it('handles BONUS (1:1 free lot, zero cost) and SPLIT (10:1 cost & date preserved)', () => {
    // Buy 10 @ 1000 on 2024-01-01
    // 1:1 Bonus on 2025-01-01 -> +10 free shares @ 0 (own allotment date!)
    // 2:1 Split on 2026-01-01 -> 20 shares become 40 shares; lot1: 20@500 (date 2024-01-01), lot2: 20@0 (date 2025-01-01)
    const txns = [
      makeTxn({ type: 'BUY', symbol: 'ITC', quantity: 10, price: 1000, date: '2024-01-01' }),
      makeTxn({ type: 'BONUS', symbol: 'ITC', ratioNumerator: 1, ratioDenominator: 1, date: '2025-01-01' }),
      makeTxn({ type: 'SPLIT', symbol: 'ITC', ratioNumerator: 2, ratioDenominator: 1, date: '2026-01-01' }),
    ];

    const result = calculateHoldings({
      transactions: txns,
      quotes: { NSE_ITC: makeQuote({ symbol: 'ITC', price: 300, previousClose: 295 }) },
      asOfDate: '2026-06-01',
    });

    const h = result.holdings[0];
    expect(h.totalUnits).toBe(40);
    expect(h.investedValue).toBe(10000); // Cost basis preserved!
    expect(h.avgBuyPrice).toBe(250); // 10000 / 40
    expect(h.currentValue).toBe(12000);
    expect(h.unrealisedPnL).toBe(2000);
    // Original dates preserved after split!
    expect(h.lots[0].date).toBe('2024-01-01');
    expect(h.lots[0].price).toBe(500);
    expect(h.lots[0].term).toBe('LTCG');
    expect(h.lots[1].date).toBe('2025-01-01');
    expect(h.lots[1].price).toBe(0);
    expect(h.lots[1].type).toBe('BONUS');
    expect(h.lots[1].term).toBe('LTCG');
  });

  it('includes DIVIDEND in total return and XIRR', () => {
    const txns = [
      makeTxn({ type: 'BUY', symbol: 'COALINDIA', quantity: 100, price: 200, date: '2025-01-01' }),
      makeTxn({ type: 'DIVIDEND', symbol: 'COALINDIA', price: 20, charges: 200, date: '2025-07-01' }),
    ];

    const result = calculateHoldings({
      transactions: txns,
      quotes: { NSE_COALINDIA: makeQuote({ symbol: 'COALINDIA', price: 200, previousClose: 200 }) },
      asOfDate: '2026-01-01',
    });

    const h = result.holdings[0];
    // 100 * 20 = 2000 gross dividend - 200 TDS = 1800 net
    expect(h.dividendsReceived).toBe(1800);
    expect(h.totalReturn).toBe(1800);
    expect(h.xirr).not.toBeNull();
    expect(h.xirr!).toBeGreaterThan(9); // ~9.4% annualized
    expect(result.summary.portfolioXirr).toBe(h.xirr);
  });

  it('classifies mixed STCG/LTCG sells accurately', () => {
    const txns = [
      makeTxn({ type: 'BUY', symbol: 'HDFCBANK', quantity: 10, price: 1500, date: '2024-01-01' }),
      makeTxn({ type: 'BUY', symbol: 'HDFCBANK', quantity: 10, price: 1700, date: '2026-01-01' }),
      makeTxn({ type: 'SELL', symbol: 'HDFCBANK', quantity: 15, price: 1800, date: '2026-06-01' }),
    ];

    const result = calculateHoldings({ transactions: txns, quotes: {}, asOfDate: '2026-06-15' });
    const cp = result.closedPositions[0];
    expect(cp.term).toBe('MIXED');
    expect(cp.ltcgQty).toBe(10);
    expect(cp.stcgQty).toBe(5);
    expect(cp.ltcgPnL).toBe(3000); // (1800 - 1500) * 10
    expect(cp.stcgPnL).toBe(500); // (1800 - 1700) * 5
    expect(result.holdings[0].totalUnits).toBe(5);
    expect(result.holdings[0].avgBuyPrice).toBe(1700);
  });

  it('handles NSE and BSE listings of the same symbol independently', () => {
    const txns = [
      makeTxn({ type: 'BUY', symbol: 'RELIANCE', exchange: 'NSE', quantity: 5, price: 2500, date: '2025-01-01' }),
      makeTxn({ type: 'BUY', symbol: 'RELIANCE', exchange: 'BSE', quantity: 5, price: 2510, date: '2025-01-01' }),
    ];

    const result = calculateHoldings({
      transactions: txns,
      quotes: {
        NSE_RELIANCE: makeQuote({ symbol: 'RELIANCE', exchange: 'NSE', price: 2600, previousClose: 2550 }),
        BSE_RELIANCE: makeQuote({ symbol: 'RELIANCE', exchange: 'BSE', price: 2602, previousClose: 2551 }),
      },
      asOfDate: '2026-01-01',
    });

    expect(result.holdings).toHaveLength(2);
    expect(result.summary.missingPriceCount).toBe(0);
  });

  it('guards empty portfolio risk score and calculates realized PnL helper', () => {
    expect(calculateRiskScore([], [], null)).toBe(0);
    const txns = [
      makeTxn({ type: 'BUY', symbol: 'SBIN', quantity: 10, price: 500, charges: 10, date: '2025-01-01' }),
      makeTxn({ type: 'SELL', symbol: 'SBIN', quantity: 10, price: 600, charges: 20, date: '2025-06-01' }),
    ];
    expect(calculateRealizedPnL(txns)).toBe(970);
    expect(calculateRealizedPnL(txns, { gross: true })).toBe(1000);
  });

  it('validates overselling correctly', () => {
    const existing = [
      makeTxn({ type: 'BUY', symbol: 'TCS', exchange: 'NSE', quantity: 5, price: 3500, date: '2025-01-01' }),
    ];
    const errs = validateTransaction(
      { type: 'SELL', symbol: 'TCS', exchange: 'NSE', quantity: 8, price: 3600, date: '2025-06-01' },
      existing
    );
    expect(errs.length).toBeGreaterThan(0);
  });
});

describe('NSE Number Parsing', () => {
  it('strips commas, currency symbols, and handles invalid strings safely', () => {
    expect(parseNseNumber('1,245.50')).toBe(1245.5);
    expect(parseNseNumber('1,23,456')).toBe(123456);
    expect(parseNseNumber('₹ 999.95')).toBe(999.95);
    expect(parseNseNumber('-')).toBe(0);
    expect(parseNseNumber('')).toBe(0);
    expect(parseNseNumber(null)).toBe(0);
    expect(parseNseNumber(42.5)).toBe(42.5);
  });
});
