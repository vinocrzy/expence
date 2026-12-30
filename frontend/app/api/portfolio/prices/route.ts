/**
 * Prices API Route
 *
 * GET  /api/portfolio/prices
 *   Returns current cache snapshot — symbol list, last refresh time, staleness.
 *   On cold start outside market hours, fetches once so evenings/weekends still have real close rates.
 *
 * POST /api/portfolio/prices
 *   Body (optional): { symbols?: Array<string | { symbol: string; exchange: 'NSE' | 'BSE' }>, force?: boolean }
 *   - With symbols: refresh those symbols (with NSE -> Yahoo fallback)
 *   - Without symbols: full broad-market refresh (+ optionally force-refresh held symbols)
 */

import { NextRequest, NextResponse } from 'next/server';
import {
  getAllCachedQuotes,
  getCacheStats,
  refreshAll,
  refreshMissing,
  shouldRefreshNow,
  isMarketOpen,
  type QuoteLookupRequest,
} from '@/lib/server/price-cache';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_request: NextRequest) {
  try {
    const marketOpen = isMarketOpen();

    if (shouldRefreshNow()) {
      await refreshAll();
    }

    const stats = getCacheStats();
    const quotes = getAllCachedQuotes();

    return NextResponse.json(
      {
        success: true,
        quotes,
        count: stats.count,
        lastRefreshedAt: stats.lastRefreshedAt,
        lastRefreshedISO:
          stats.lastRefreshedAt > 0 ? new Date(stats.lastRefreshedAt).toISOString() : null,
        isStale: stats.isStale,
        isMarketOpen: marketOpen,
        isRefreshing: stats.isRefreshing,
        ttlMs: stats.ttlMs,
      },
      {
        headers: {
          'Cache-Control': marketOpen
            ? 'no-store'
            : 'public, max-age=1800, stale-while-revalidate=86400',
        },
      }
    );
  } catch (error) {
    console.error('[/api/portfolio/prices GET] error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to read price cache', details: String(error) },
      { status: 500 }
    );
  }
}

interface PricesRefreshRequest {
  symbols?: Array<string | QuoteLookupRequest>;
  force?: boolean;
}

export async function POST(request: NextRequest) {
  try {
    let body: PricesRefreshRequest = {};
    try {
      body = await request.json();
    } catch {
      // body is optional
    }

    const force = Boolean(body.force);

    if (body.symbols && body.symbols.length > 0) {
      await refreshMissing(body.symbols, { force });
    } else {
      await refreshAll();
    }

    const stats = getCacheStats();
    const quotes = getAllCachedQuotes();

    return NextResponse.json({
      success: true,
      quotes,
      count: stats.count,
      lastRefreshedAt: stats.lastRefreshedAt,
      lastRefreshedISO:
        stats.lastRefreshedAt > 0 ? new Date(stats.lastRefreshedAt).toISOString() : null,
      isStale: stats.isStale,
      isMarketOpen: stats.isMarketOpen,
    });
  } catch (error) {
    console.error('[/api/portfolio/prices POST] error:', error);
    return NextResponse.json(
      { success: false, error: 'Refresh failed', details: String(error) },
      { status: 500 }
    );
  }
}
