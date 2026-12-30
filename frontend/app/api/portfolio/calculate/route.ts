/**
 * Portfolio Calculate API Route
 *
 * POST /api/portfolio/calculate
 *
 * Accepts raw `{ transactions: StockTransaction[] }` (preferred — enables exact FIFO,
 * realized P&L, closed positions, intraday-adjusted Day's P&L vs prevClose, STCG/LTCG,
 * corporate actions, and XIRR using the exact same pure engine as offline mode).
 *
 * Also stays backwards-compatible with `{ holdings: SimpleHolding[] }`.
 */

import { NextRequest, NextResponse } from 'next/server';
import {
  getPrices,
  refreshMissing,
  getCacheStats,
  isMarketOpen,
  warmCacheIfNeeded,
  type CachedQuote,
  type QuoteLookupRequest,
} from '@/lib/server/price-cache';
import { calculateHoldings } from '@/lib/portfolio/holdings-calculator';
import { calculatePortfolioAnalyticsSimple } from '@/lib/portfolio/portfolio-analytics';
import type {
  Exchange,
  MarketQuote,
  StockTransaction,
} from '@/lib/portfolio/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export interface SimpleHolding {
  symbol: string;
  exchange: Exchange;
  totalUnits: number;
  avgBuyPrice: number;
  investedValue: number;
  firstBuyDate: string;
  lastTransactionDate: string;
}

interface CalculateRequest {
  transactions?: StockTransaction[];
  holdings?: SimpleHolding[];
  asOfDate?: string;
}

/**
 * Convert server cache quotes to full MarketQuote objects keyed by `{exchange}_{symbol}`
 * WITHOUT dropping open, previousClose, dayHigh, dayLow, volume, name, type, or source.
 */
function buildQuoteRecord(
  quotes: Record<string, CachedQuote>
): Record<string, MarketQuote> {
  const result: Record<string, MarketQuote> = {};
  const now = new Date().toISOString();
  for (const [, q] of Object.entries(quotes)) {
    const key = `${q.exchange}_${q.symbol.toUpperCase()}`;
    result[key] = {
      _id: `quote_${q.exchange}_${q.symbol.toUpperCase()}`,
      symbol: q.symbol.toUpperCase(),
      exchange: q.exchange,
      name: q.name,
      type: q.type,
      price: q.price,
      open: q.open,
      previousClose: q.previousClose,
      dayHigh: q.dayHigh,
      dayLow: q.dayLow,
      volume: q.volume,
      timestamp: q.lastUpdated,
      change: q.change,
      changePercent: q.changePercent,
      source: q.source,
      lastUpdated: now,
    };
  }
  return result;
}

/**
 * Adapt legacy SimpleHolding[] payload into synthetic BUY transactions
 * so the FIFO engine can compute live prices + Day's P&L uniformly.
 */
function simpleHoldingsToTransactions(holdings: SimpleHolding[]): StockTransaction[] {
  return holdings.map((h, i) => ({
    _id: `legacy_${i}_${h.symbol}`,
    type: 'BUY',
    symbol: h.symbol.toUpperCase(),
    exchange: h.exchange === 'BSE' ? 'BSE' : 'NSE',
    quantity: h.totalUnits,
    price: h.avgBuyPrice,
    date: h.firstBuyDate,
    createdAt: h.firstBuyDate,
  }));
}

export async function POST(request: NextRequest) {
  try {
    let body: CalculateRequest;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: 'Invalid JSON body. Expected { transactions: StockTransaction[] }' },
        { status: 400 }
      );
    }

    const transactions: StockTransaction[] = Array.isArray(body?.transactions)
      ? body.transactions
      : Array.isArray(body?.holdings)
        ? simpleHoldingsToTransactions(body.holdings)
        : [];

    if (!Array.isArray(body?.transactions) && !Array.isArray(body?.holdings)) {
      return NextResponse.json(
        { error: 'Body must contain a "transactions" (or legacy "holdings") array' },
        { status: 400 }
      );
    }

    if (transactions.length === 0) {
      const empty = calculateHoldings({ transactions: [], quotes: {}, asOfDate: body.asOfDate });
      const analytics = calculatePortfolioAnalyticsSimple([], empty.summary);
      return NextResponse.json({
        holdings: [],
        closedPositions: [],
        summary: empty.summary,
        analytics,
        quotes: {},
        pricesLastUpdated: null,
        isStale: true,
        isMarketOpen: isMarketOpen(),
      });
    }

    // Trigger non-blocking broad-market warm if needed (including once after market close)
    warmCacheIfNeeded();

    // Build deduplicated exchange+symbol lookup requests
    const reqMap = new Map<string, QuoteLookupRequest>();
    for (const txn of transactions) {
      if (!txn.symbol) continue;
      const exchange: Exchange = txn.exchange === 'BSE' ? 'BSE' : 'NSE';
      const symbol = txn.symbol.trim().toUpperCase();
      const key = `${exchange}_${symbol}`;
      if (!reqMap.has(key)) {
        reqMap.set(key, { symbol, exchange });
      }
    }
    const lookupRequests = Array.from(reqMap.values());

    // Read cached quotes and fetch any missing/stale ones via NSE primary -> Yahoo fallback
    let { hits, misses } = getPrices(lookupRequests);
    if (misses.length > 0) {
      await refreshMissing(misses);
      const refetched = getPrices(lookupRequests);
      hits = { ...hits, ...refetched.hits };
    }

    const quoteRecord = buildQuoteRecord(hits);

    // Run exact FIFO engine with live quotes
    const { holdings, closedPositions, summary } = calculateHoldings({
      transactions,
      quotes: quoteRecord,
      asOfDate: body.asOfDate,
    });

    // Build analytics (real Day's P&L from previousClose + intraday trade adjustments!)
    const analytics = calculatePortfolioAnalyticsSimple(holdings, summary);
    const stats = getCacheStats();

    return NextResponse.json({
      holdings,
      closedPositions,
      summary,
      analytics,
      quotes: quoteRecord,
      pricesLastUpdated:
        stats.lastRefreshedAt > 0 ? new Date(stats.lastRefreshedAt).toISOString() : null,
      isStale: stats.isStale,
      isMarketOpen: stats.isMarketOpen,
    });
  } catch (error) {
    console.error('[/api/portfolio/calculate] error:', error);
    return NextResponse.json(
      { error: 'Calculation failed', details: String(error) },
      { status: 500 }
    );
  }
}
