/**
 * Portfolio Holdings Calculator Engine (FIFO)
 *
 * Pure functions implementing actual Indian share market accounting:
 * - FIFO (First-In, First-Out) lot queue matching Zerodha/Groww/Upstox/CDSL & IT Act Sec. 45(2A)
 * - Avg Buy Price = ex-charges FIFO cost of remaining open lots
 * - Charges tracked separately so Net P&L reflects real brokerage/STT/stamp/DP costs
 * - Day's P&L vs Previous Close, adjusted for today's buys & sells
 * - Corporate actions: BONUS (free shares, zero cost), SPLIT (qty scaled, cost & date preserved),
 *   DIVIDEND (cash return & XIRR inflow), RIGHTS (costed new lot)
 * - STCG (<= 365 days) vs LTCG (> 365 days) lot-level classification
 * - Realized P&L & Closed Positions history
 * - Portfolio & per-holding XIRR (reusing xirr() from lib/loan-math.ts)
 *
 * IMPORTANT: Zero side effects, zero DB access — runs identically on server & client.
 */

import { xirr, type CashFlow } from '../loan-math';
import type {
  ClosedPosition,
  Exchange,
  GainTerm,
  Holding,
  HoldingsCalculationInput,
  HoldingsCalculationResult,
  MarketQuote,
  PortfolioSummary,
  StockTransaction,
  TaxLot,
  TransactionType,
} from './types';

// ─── Internal Types ──────────────────────────────────────────────────────────

interface InternalLot {
  date: string; // YYYY-MM-DD (original acquisition date, preserved on SPLIT)
  type: 'BUY' | 'RIGHTS' | 'BONUS';
  qty: number;
  price: number; // Ex-charges per share
  chargesPerUnit: number;
  totalCharges: number;
  boughtToday: boolean;
}

type PortfolioFlow = { date: string; amount: number };

interface SymbolLedger {
  symbol: string;
  exchange: Exchange;
  lots: InternalLot[];
  closedPositions: ClosedPosition[];
  realisedPnL: number;
  realisedPnLNet: number;
  totalChargesAll: number; // Open-lot charges + closed buy/sell charges + dividend TDS
  dividendsReceived: number;
  soldTodayPnLBase: number;
  soldTodayPnL: number;
  cashFlows: PortfolioFlow[];
  lastTransactionDate: string;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

const QTY_EPSILON = 1e-6;
const LTCG_DAYS_THRESHOLD = 365;

const TYPE_SORT_PRIORITY: Record<TransactionType, number> = {
  BUY: 1,
  RIGHTS: 2,
  BONUS: 3,
  SPLIT: 4,
  DIVIDEND: 5,
  SELL: 6,
};

function round2(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function round4(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 10000) / 10000;
}

/**
 * Create a canonical symbol key `{exchange}_{symbol}`
 */
export function getSymbolKey(symbol: string, exchange: Exchange): string {
  return `${exchange}_${symbol.trim().toUpperCase()}`;
}

/**
 * Get today's date in YYYY-MM-DD format (IST = UTC+5:30).
 */
export function getPortfolioTodayIST(): string {
  const now = new Date();
  const istOffset = 5.5 * 60 * 60 * 1000;
  return new Date(now.getTime() + istOffset).toISOString().split('T')[0];
}

/**
 * Normalize a date/ISO string to YYYY-MM-DD (UTC date portion if ISO, or literal prefix).
 */
function toDateOnly(dateStr: string): string {
  if (/^\d{4}-\d{2}-\d{2}/.test(dateStr)) {
    return dateStr.slice(0, 10);
  }
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return getPortfolioTodayIST();
  return d.toISOString().split('T')[0];
}

/**
 * Whole calendar days between two YYYY-MM-DD strings (b - a).
 */
function diffDays(fromDate: string, toDate: string): number {
  const a = Date.parse(`${toDateOnly(fromDate)}T00:00:00Z`);
  const b = Date.parse(`${toDateOnly(toDate)}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.max(0, Math.round((b - a) / 86_400_000));
}

/**
 * Sort transactions deterministically:
 *  1. Calendar date ascending (oldest first)
 *  2. Transaction priority (BUY/RIGHTS/BONUS/SPLIT before DIVIDEND before SELL on the same day)
 *  3. createdAt ascending
 */
export function sortTransactionsByDate(
  transactions: StockTransaction[]
): StockTransaction[] {
  return [...transactions].sort((a, b) => {
    const dayA = toDateOnly(a.date);
    const dayB = toDateOnly(b.date);
    if (dayA !== dayB) return dayA < dayB ? -1 : 1;

    const prioA = TYPE_SORT_PRIORITY[a.type] ?? 9;
    const prioB = TYPE_SORT_PRIORITY[b.type] ?? 9;
    if (prioA !== prioB) return prioA - prioB;

    const createdA = a.createdAt || a.date;
    const createdB = b.createdAt || b.date;
    return createdA < createdB ? -1 : createdA > createdB ? 1 : 0;
  });
}

function getOrCreateLedger(
  map: Map<string, SymbolLedger>,
  symbol: string,
  exchange: Exchange,
  date: string
): SymbolLedger {
  const upper = symbol.trim().toUpperCase();
  const key = getSymbolKey(upper, exchange);
  let ledger = map.get(key);
  if (!ledger) {
    ledger = {
      symbol: upper,
      exchange,
      lots: [],
      closedPositions: [],
      realisedPnL: 0,
      realisedPnLNet: 0,
      totalChargesAll: 0,
      dividendsReceived: 0,
      soldTodayPnLBase: 0,
      soldTodayPnL: 0,
      cashFlows: [],
      lastTransactionDate: date,
    };
    map.set(key, ledger);
  }
  return ledger;
}

function getTotalLotQty(lots: InternalLot[]): number {
  return lots.reduce((sum, lot) => sum + lot.qty, 0);
}

/**
 * Safely compute XIRR (%) given cash flows ending with a terminal valuation at `asOfDate`.
 * Returns null when flows don't span at least 1 day or cannot converge.
 */
function computeSafeXirr(flows: PortfolioFlow[], asOfDate: string): number | null {
  if (flows.length < 2) return null;
  const sorted = [...flows]
    .filter((f) => Math.abs(f.amount) > 0.01)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  if (sorted.length < 2) return null;
  const hasNeg = sorted.some((f) => f.amount < 0);
  const hasPos = sorted.some((f) => f.amount > 0);
  if (!hasNeg || !hasPos) return null;

  const spanDays = diffDays(sorted[0].date, sorted[sorted.length - 1].date);
  if (spanDays < 1) return null;

  // Ensure terminal date doesn't precede first flow
  if (diffDays(sorted[0].date, asOfDate) < 1) return null;

  const rate = xirr(sorted as CashFlow[]);
  if (rate === null || !Number.isFinite(rate)) return null;
  // Guard extreme unrealistic annualized figures caused by 1-day swings
  if (Math.abs(rate) > 999) return null;
  return rate;
}

// ─── Core Ledger Replay (FIFO) ───────────────────────────────────────────────

function replayTransactions(
  transactions: StockTransaction[],
  quotes: Record<string, MarketQuote>,
  todayIST: string
): Map<string, SymbolLedger> {
  const ledgers = new Map<string, SymbolLedger>();
  const sorted = sortTransactionsByDate(transactions);

  for (const txn of sorted) {
    if (!txn.symbol || !txn.exchange) continue;
    const txnDay = toDateOnly(txn.date);
    const ledger = getOrCreateLedger(ledgers, txn.symbol, txn.exchange, txn.date);
    ledger.lastTransactionDate = txn.date;
    const charges = Math.max(0, txn.charges ?? 0);

    if (txn.type === 'BUY' || txn.type === 'RIGHTS') {
      if (txn.quantity <= 0 || txn.price < 0) continue;

      ledger.lots.push({
        date: txnDay,
        type: txn.type,
        qty: txn.quantity,
        price: txn.price,
        chargesPerUnit: charges / txn.quantity,
        totalCharges: charges,
        boughtToday: txnDay === todayIST,
      });
      ledger.totalChargesAll += charges;
      ledger.cashFlows.push({
        date: txnDay,
        amount: -(txn.quantity * txn.price + charges),
      });
      continue;
    }

    if (txn.type === 'BONUS') {
      const heldQty = getTotalLotQty(ledger.lots);
      let bonusQty = txn.quantity > 0 ? txn.quantity : 0;

      if (
        txn.ratioNumerator &&
        txn.ratioDenominator &&
        txn.ratioNumerator > 0 &&
        txn.ratioDenominator > 0 &&
        heldQty > 0
      ) {
        // E.g. 1:1 bonus => ratioNumerator = 1, ratioDenominator = 1
        // India demat rounds fractional bonus shares down (remainder paid as cash).
        bonusQty = Math.floor((heldQty * txn.ratioNumerator) / txn.ratioDenominator + QTY_EPSILON);
      }

      if (bonusQty <= 0) continue;

      // Bonus shares carry zero cost basis and their allotment date for tax purposes.
      ledger.lots.push({
        date: txnDay,
        type: 'BONUS',
        qty: bonusQty,
        price: 0,
        chargesPerUnit: 0,
        totalCharges: 0,
        boughtToday: false,
      });
      continue;
    }

    if (txn.type === 'SPLIT') {
      const num = txn.ratioNumerator ?? 0;
      const den = txn.ratioDenominator ?? 0;
      const factor = num > 0 && den > 0 ? num / den : 0;
      if (factor <= 0 || ledger.lots.length === 0) continue;

      // Scale every existing FIFO lot proportionally while preserving total cost & original date!
      for (const lot of ledger.lots) {
        lot.qty = lot.qty * factor;
        lot.price = lot.price / factor;
        lot.chargesPerUnit = lot.chargesPerUnit / factor;
        // lot.totalCharges and lot.date intentionally unchanged
      }
      continue;
    }

    if (txn.type === 'DIVIDEND') {
      const heldQty = getTotalLotQty(ledger.lots);
      const grossDividend =
        txn.dividendAmount !== undefined && txn.dividendAmount > 0
          ? txn.dividendAmount
          : txn.quantity > 0 && txn.price > 0
            ? txn.quantity * txn.price
            : heldQty > 0 && txn.price > 0
              ? heldQty * txn.price
              : 0;

      if (grossDividend <= 0) continue;
      const netDividend = Math.max(0, grossDividend - charges);
      ledger.dividendsReceived += netDividend;
      ledger.totalChargesAll += charges;
      ledger.cashFlows.push({ date: txnDay, amount: netDividend });
      continue;
    }

    if (txn.type === 'SELL') {
      if (txn.quantity <= 0 || txn.price < 0) continue;
      const available = getTotalLotQty(ledger.lots);
      if (available <= QTY_EPSILON) continue;

      const qtyToSell = Math.min(txn.quantity, available);
      const actualSellQty = qtyToSell;
      let remaining = qtyToSell;

      let buyValue = 0;
      let buyCharges = 0;
      let stcgPnL = 0;
      let ltcgPnL = 0;
      let stcgQty = 0;
      let ltcgQty = 0;
      let weightedHoldingDays = 0;

      const quoteKey = getSymbolKey(ledger.symbol, ledger.exchange);
      const quote = quotes[quoteKey];
      const prevClose = quote?.previousClose && quote.previousClose > 0 ? quote.previousClose : 0;

      while (remaining > QTY_EPSILON && ledger.lots.length > 0) {
        const lot = ledger.lots[0];
        const consumed = Math.min(remaining, lot.qty);
        const sliceBuyValue = consumed * lot.price;
        const sliceBuyCharges = consumed * lot.chargesPerUnit;
        const sliceSellValue = consumed * txn.price;
        const sliceGrossPnL = sliceSellValue - sliceBuyValue;
        const holdDays = diffDays(lot.date, txnDay);

        buyValue += sliceBuyValue;
        buyCharges += sliceBuyCharges;
        weightedHoldingDays += holdDays * consumed;

        if (holdDays > LTCG_DAYS_THRESHOLD) {
          ltcgPnL += sliceGrossPnL;
          ltcgQty += consumed;
        } else {
          stcgPnL += sliceGrossPnL;
          stcgQty += consumed;
        }

        // Track intraday P&L for shares sold today
        if (txnDay === todayIST) {
          if (lot.boughtToday) {
            // Bought & sold today (intraday)
            ledger.soldTodayPnL += (txn.price - lot.price) * consumed;
            ledger.soldTodayPnLBase += lot.price * consumed;
          } else if (prevClose > 0) {
            // Held overnight and sold today
            ledger.soldTodayPnL += (txn.price - prevClose) * consumed;
            ledger.soldTodayPnLBase += prevClose * consumed;
          }
        }

        // Consume lot
        lot.qty -= consumed;
        lot.totalCharges = Math.max(0, lot.totalCharges - sliceBuyCharges);
        remaining -= consumed;

        if (lot.qty <= QTY_EPSILON) {
          ledger.lots.shift();
        }
      }

      const sellValue = actualSellQty * txn.price;
      const realisedPnL = sellValue - buyValue;
      const realisedPnLNet = realisedPnL - buyCharges - charges;
      const realisedPnLPercent = buyValue > 0 ? (realisedPnL / buyValue) * 100 : 0;
      const term: GainTerm | 'MIXED' =
        ltcgQty > QTY_EPSILON && stcgQty > QTY_EPSILON
          ? 'MIXED'
          : ltcgQty > QTY_EPSILON
            ? 'LTCG'
            : 'STCG';

      ledger.realisedPnL += realisedPnL;
      ledger.realisedPnLNet += realisedPnLNet;
      ledger.totalChargesAll += charges;

      ledger.closedPositions.push({
        transactionId: txn._id,
        symbol: ledger.symbol,
        exchange: ledger.exchange,
        sellDate: txnDay,
        quantity: round4(actualSellQty),
        avgBuyPrice: round2(actualSellQty > 0 ? buyValue / actualSellQty : 0),
        sellPrice: round2(txn.price),
        buyValue: round2(buyValue),
        sellValue: round2(sellValue),
        buyCharges: round2(buyCharges),
        sellCharges: round2(charges),
        totalCharges: round2(buyCharges + charges),
        realisedPnL: round2(realisedPnL),
        realisedPnLNet: round2(realisedPnLNet),
        realisedPnLPercent: round2(realisedPnLPercent),
        stcgPnL: round2(stcgPnL),
        ltcgPnL: round2(ltcgPnL),
        stcgQty: round4(stcgQty),
        ltcgQty: round4(ltcgQty),
        term,
        avgHoldingDays: Math.round(weightedHoldingDays / actualSellQty),
      });

      ledger.cashFlows.push({
        date: txnDay,
        amount: Math.max(0, sellValue - charges),
      });
    }
  }

  return ledgers;
}

// ─── Public Calculation API ──────────────────────────────────────────────────

/**
 * Main pure function: Calculate FIFO holdings, closed positions, realized/unrealized P&L,
 * Day's P&L (vs previous close), STCG/LTCG split, and XIRR.
 */
export function calculateHoldings(
  input: HoldingsCalculationInput
): HoldingsCalculationResult {
  const { transactions, quotes } = input;
  const todayIST = input.asOfDate ? toDateOnly(input.asOfDate) : getPortfolioTodayIST();

  if (transactions.length === 0) {
    return {
      holdings: [],
      closedPositions: [],
      summary: {
        totalInvestment: 0,
        totalInvestedWithCharges: 0,
        totalChargesPaid: 0,
        totalCurrentValue: 0,
        totalUnrealisedPnL: 0,
        totalUnrealisedPnLPercent: 0,
        netUnrealisedPnL: 0,
        totalDayPnL: 0,
        totalDayPnLPercent: 0,
        totalRealisedPnL: 0,
        totalRealisedPnLNet: 0,
        totalDividends: 0,
        totalReturn: 0,
        totalReturnPercent: 0,
        portfolioXirr: null,
        stcgUnrealisedPnL: 0,
        ltcgUnrealisedPnL: 0,
        closedPositionsCount: 0,
        missingPriceCount: 0,
        totalHoldings: 0,
        lastUpdated: new Date().toISOString(),
      },
    };
  }

  const ledgers = replayTransactions(transactions, quotes, todayIST);

  const holdings: Holding[] = [];
  const allClosedPositions: ClosedPosition[] = [];
  const portfolioCashFlows: PortfolioFlow[] = [];

  let totalInvestment = 0;
  let totalInvestedWithCharges = 0;
  let totalChargesPaid = 0;
  let totalCurrentValue = 0;
  let totalDayPnL = 0;
  let totalDayBase = 0;
  let totalRealisedPnL = 0;
  let totalRealisedPnLNet = 0;
  let totalDividends = 0;
  let stcgUnrealisedPnLTotal = 0;
  let ltcgUnrealisedPnLTotal = 0;
  let missingPriceCount = 0;

  for (const [key, ledger] of ledgers) {
    allClosedPositions.push(...ledger.closedPositions);
    totalChargesPaid += ledger.totalChargesAll;
    totalRealisedPnL += ledger.realisedPnL;
    totalRealisedPnLNet += ledger.realisedPnLNet;
    totalDividends += ledger.dividendsReceived;
    portfolioCashFlows.push(...ledger.cashFlows);

    // Include intraday realized sells in portfolio Day's P&L
    totalDayPnL += ledger.soldTodayPnL;
    totalDayBase += ledger.soldTodayPnLBase;

    const totalUnits = getTotalLotQty(ledger.lots);
    if (totalUnits <= QTY_EPSILON) continue;

    // Ex-charges FIFO invested value & open-lot charges
    const investedValue = ledger.lots.reduce((s, lot) => s + lot.qty * lot.price, 0);
    const openLotCharges = ledger.lots.reduce((s, lot) => s + lot.totalCharges, 0);
    const totalCostBasis = investedValue + openLotCharges;
    const avgBuyPrice = totalUnits > 0 ? investedValue / totalUnits : 0;
    const avgBuyPriceWithCharges = totalUnits > 0 ? totalCostBasis / totalUnits : 0;

    // Market quote lookup
    const quote = quotes[key];
    const hasLivePrice = Boolean(quote && quote.price > 0);
    if (!hasLivePrice) missingPriceCount += 1;

    const currentPrice = hasLivePrice ? quote!.price : avgBuyPrice;
    const previousClose =
      quote?.previousClose && quote.previousClose > 0 ? quote.previousClose : null;
    const currentValue = currentPrice * totalUnits;
    const unrealisedPnL = currentValue - investedValue;
    const unrealisedPnLPercent =
      investedValue > 0 ? (unrealisedPnL / investedValue) * 100 : 0;
    const netUnrealisedPnL = currentValue - totalCostBasis;

    // Day change per share (from quote or derived from previousClose)
    let dayChange: number | null = null;
    let dayChangePercent: number | null = null;
    if (hasLivePrice) {
      if (previousClose !== null) {
        dayChange = currentPrice - previousClose;
        dayChangePercent = (dayChange / previousClose) * 100;
      } else if (quote?.change !== undefined && quote?.changePercent !== undefined) {
        dayChange = quote.change;
        dayChangePercent = quote.changePercent;
      }
    }

    // Position Day's P&L (open lots + today's sells) matching real broker logic
    let holdingDayPnL = ledger.soldTodayPnL;
    let holdingDayBase = ledger.soldTodayPnLBase;

    let stcgUnits = 0;
    let ltcgUnits = 0;
    let stcgUnrealisedPnL = 0;
    let ltcgUnrealisedPnL = 0;

    const taxLots: TaxLot[] = ledger.lots.map((lot) => {
      const holdDays = diffDays(lot.date, todayIST);
      const term: GainTerm = holdDays > LTCG_DAYS_THRESHOLD ? 'LTCG' : 'STCG';
      const lotUnrealised = (currentPrice - lot.price) * lot.qty;

      if (term === 'LTCG') {
        ltcgUnits += lot.qty;
        ltcgUnrealisedPnL += lotUnrealised;
      } else {
        stcgUnits += lot.qty;
        stcgUnrealisedPnL += lotUnrealised;
      }

      if (hasLivePrice) {
        if (lot.boughtToday && lot.type !== 'BONUS') {
          holdingDayPnL += (currentPrice - lot.price) * lot.qty;
          holdingDayBase += lot.price * lot.qty;
        } else if (previousClose !== null) {
          holdingDayPnL += (currentPrice - previousClose) * lot.qty;
          holdingDayBase += previousClose * lot.qty;
        } else if (dayChange !== null) {
          const derivedPrev = currentPrice - dayChange;
          if (derivedPrev > 0) {
            holdingDayPnL += dayChange * lot.qty;
            holdingDayBase += derivedPrev * lot.qty;
          }
        }
      }

      return {
        date: lot.date,
        type: lot.type,
        quantity: round4(lot.qty),
        price: round2(lot.price),
        charges: round2(lot.totalCharges),
        holdingDays: holdDays,
        term,
        unrealisedPnL: round2(lotUnrealised),
      };
    });

    // Add open-lot portion to portfolio Day's P&L (soldToday already added above)
    totalDayPnL += holdingDayPnL - ledger.soldTodayPnL;
    totalDayBase += holdingDayBase - ledger.soldTodayPnLBase;

    const holdingDayPnLPercent =
      holdingDayBase > 0 ? (holdingDayPnL / holdingDayBase) * 100 : 0;

    // Per-holding XIRR (add terminal value)
    const holdingFlows: PortfolioFlow[] = [
      ...ledger.cashFlows,
      { date: todayIST, amount: currentValue },
    ];
    const holdingXirr = computeSafeXirr(holdingFlows, todayIST);

    const totalReturn = unrealisedPnL + ledger.realisedPnLNet + ledger.dividendsReceived;

    totalInvestment += investedValue;
    totalInvestedWithCharges += totalCostBasis;
    totalCurrentValue += currentValue;
    stcgUnrealisedPnLTotal += stcgUnrealisedPnL;
    ltcgUnrealisedPnLTotal += ltcgUnrealisedPnL;

    holdings.push({
      symbol: ledger.symbol,
      exchange: ledger.exchange,
      name: quote?.name,
      type: quote?.type,
      totalUnits: round4(totalUnits),
      avgBuyPrice: round2(avgBuyPrice),
      avgBuyPriceWithCharges: round2(avgBuyPriceWithCharges),
      investedValue: round2(investedValue),
      chargesPaid: round2(openLotCharges),
      totalCostBasis: round2(totalCostBasis),
      currentPrice: round2(currentPrice),
      previousClose: previousClose !== null ? round2(previousClose) : null,
      currentValue: round2(currentValue),
      unrealisedPnL: round2(unrealisedPnL),
      unrealisedPnLPercent: round2(unrealisedPnLPercent),
      netUnrealisedPnL: round2(netUnrealisedPnL),
      dayChange: dayChange !== null ? round2(dayChange) : null,
      dayChangePercent: dayChangePercent !== null ? round2(dayChangePercent) : null,
      dayPnL: round2(holdingDayPnL),
      dayPnLPercent: round2(holdingDayPnLPercent),
      realisedPnL: round2(ledger.realisedPnL),
      realisedPnLNet: round2(ledger.realisedPnLNet),
      dividendsReceived: round2(ledger.dividendsReceived),
      totalReturn: round2(totalReturn),
      xirr: holdingXirr,
      stcgUnits: round4(stcgUnits),
      ltcgUnits: round4(ltcgUnits),
      stcgUnrealisedPnL: round2(stcgUnrealisedPnL),
      ltcgUnrealisedPnL: round2(ltcgUnrealisedPnL),
      lots: taxLots,
      hasLivePrice,
      priceSource: quote?.source,
      priceTimestamp: quote?.timestamp ?? quote?.lastUpdated,
      firstBuyDate: ledger.lots[0]?.date ?? ledger.lastTransactionDate,
      lastTransactionDate: ledger.lastTransactionDate,
    });
  }

  // Sort closed positions newest first
  allClosedPositions.sort((a, b) => (a.sellDate < b.sellDate ? 1 : a.sellDate > b.sellDate ? -1 : 0));

  const totalUnrealisedPnL = totalCurrentValue - totalInvestment;
  const totalUnrealisedPnLPercent =
    totalInvestment > 0 ? (totalUnrealisedPnL / totalInvestment) * 100 : 0;
  const netUnrealisedPnL = totalCurrentValue - totalInvestedWithCharges;
  const totalDayPnLPercent = totalDayBase > 0 ? (totalDayPnL / totalDayBase) * 100 : 0;
  const totalReturn = totalUnrealisedPnL + totalRealisedPnLNet + totalDividends;

  // Total historical deployed capital for total return %
  const totalHistoricalBought = portfolioCashFlows
    .filter((f) => f.amount < 0)
    .reduce((sum, f) => sum + Math.abs(f.amount), 0);
  const totalReturnPercent =
    totalHistoricalBought > 0 ? (totalReturn / totalHistoricalBought) * 100 : 0;

  // Portfolio-level XIRR
  if (totalCurrentValue > 0) {
    portfolioCashFlows.push({ date: todayIST, amount: totalCurrentValue });
  }
  const portfolioXirr = computeSafeXirr(portfolioCashFlows, todayIST);

  const summary: PortfolioSummary = {
    totalInvestment: round2(totalInvestment),
    totalInvestedWithCharges: round2(totalInvestedWithCharges),
    totalChargesPaid: round2(totalChargesPaid),
    totalCurrentValue: round2(totalCurrentValue),
    totalUnrealisedPnL: round2(totalUnrealisedPnL),
    totalUnrealisedPnLPercent: round2(totalUnrealisedPnLPercent),
    netUnrealisedPnL: round2(netUnrealisedPnL),
    totalDayPnL: round2(totalDayPnL),
    totalDayPnLPercent: round2(totalDayPnLPercent),
    totalRealisedPnL: round2(totalRealisedPnL),
    totalRealisedPnLNet: round2(totalRealisedPnLNet),
    totalDividends: round2(totalDividends),
    totalReturn: round2(totalReturn),
    totalReturnPercent: round2(totalReturnPercent),
    portfolioXirr,
    stcgUnrealisedPnL: round2(stcgUnrealisedPnLTotal),
    ltcgUnrealisedPnL: round2(ltcgUnrealisedPnLTotal),
    closedPositionsCount: allClosedPositions.length,
    missingPriceCount,
    totalHoldings: holdings.length,
    lastUpdated: new Date().toISOString(),
  };

  return {
    holdings,
    closedPositions: allClosedPositions,
    summary,
  };
}

/**
 * Calculate holding for a specific symbol + exchange.
 */
export function calculateHoldingForSymbol(
  symbol: string,
  exchange: Exchange,
  transactions: StockTransaction[],
  quote: MarketQuote | null,
  asOfDate?: string
): Holding | null {
  const upper = symbol.trim().toUpperCase();
  const filteredTxns = transactions.filter(
    (txn) => txn.symbol.trim().toUpperCase() === upper && txn.exchange === exchange
  );

  if (filteredTxns.length === 0) return null;

  const key = getSymbolKey(upper, exchange);
  const quotes = quote ? { [key]: quote } : {};

  const result = calculateHoldings({
    transactions: filteredTxns,
    quotes,
    asOfDate,
  });

  return result.holdings[0] || null;
}

/**
 * Get net realized P&L from SELL transactions (FIFO, net of buy & sell charges).
 * Pass `{ gross: true }` to get pre-charges realized P&L.
 */
export function calculateRealizedPnL(
  transactions: StockTransaction[],
  options: { gross?: boolean } = {}
): number {
  const result = calculateHoldings({ transactions, quotes: {} });
  return options.gross ? result.summary.totalRealisedPnL : result.summary.totalRealisedPnLNet;
}

/**
 * Validate a transaction before saving.
 */
export interface TransactionValidationError {
  field: string;
  message: string;
}

export function validateTransaction(
  transaction: Omit<StockTransaction, '_id' | 'createdAt'>,
  existingTransactions?: StockTransaction[]
): TransactionValidationError[] {
  const errors: TransactionValidationError[] = [];

  if (!transaction.symbol || !transaction.symbol.trim()) {
    errors.push({ field: 'symbol', message: 'Stock symbol is required' });
  }

  if (transaction.type === 'BUY' || transaction.type === 'SELL' || transaction.type === 'RIGHTS') {
    if (transaction.quantity <= 0) {
      errors.push({ field: 'quantity', message: 'Quantity must be greater than 0' });
    }
    if (transaction.price < 0 || (transaction.type !== 'RIGHTS' && transaction.price <= 0)) {
      errors.push({ field: 'price', message: 'Price must be greater than 0' });
    }
  } else if (transaction.type === 'BONUS' || transaction.type === 'SPLIT') {
    const hasRatio =
      transaction.ratioNumerator !== undefined &&
      transaction.ratioDenominator !== undefined &&
      transaction.ratioNumerator > 0 &&
      transaction.ratioDenominator > 0;
    const hasQty = transaction.type === 'BONUS' && transaction.quantity > 0;
    if (!hasRatio && !hasQty) {
      errors.push({
        field: 'ratioNumerator',
        message: `Enter a valid ${transaction.type.toLowerCase()} ratio (e.g., 1 : 1)`,
      });
    }
  } else if (transaction.type === 'DIVIDEND') {
    const hasAmt = (transaction.dividendAmount ?? 0) > 0;
    const hasPerShare = transaction.price > 0;
    if (!hasAmt && !hasPerShare) {
      errors.push({
        field: 'price',
        message: 'Enter either dividend per share or total dividend amount',
      });
    }
  }

  if (transaction.charges !== undefined && transaction.charges < 0) {
    errors.push({ field: 'charges', message: 'Charges cannot be negative' });
  }

  const txnDate = new Date(transaction.date);
  if (Number.isNaN(txnDate.getTime())) {
    errors.push({ field: 'date', message: 'Invalid date format' });
  }

  if (transaction.type === 'SELL' && existingTransactions) {
    const key = getSymbolKey(transaction.symbol, transaction.exchange);
    const ledgers = replayTransactions(
      existingTransactions,
      {},
      getPortfolioTodayIST()
    );
    const ledger = ledgers.get(key);
    const available = ledger ? getTotalLotQty(ledger.lots) : 0;

    if (available <= QTY_EPSILON) {
      errors.push({
        field: 'quantity',
        message: `No holdings exist for ${transaction.symbol.toUpperCase()} (${transaction.exchange})`,
      });
    } else if (transaction.quantity > available + QTY_EPSILON) {
      errors.push({
        field: 'quantity',
        message: `Cannot sell ${transaction.quantity} units. Only ${round4(available)} units available.`,
      });
    }
  }

  return errors;
}

/**
 * Export utility functions for testing
 */
export const utils = {
  getSymbolKey,
  sortTransactionsByDate,
  getPortfolioTodayIST,
  roundToTwo: round2,
  roundToFour: round4,
};
