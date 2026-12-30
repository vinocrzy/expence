/**
 * Market Data API Route (Backwards-compatible)
 *
 * GET /api/portfolio/market-data
 * Returns full quote metadata + `success: true`.
 */

import { NextRequest, NextResponse } from 'next/server';
import {
  getAllCachedQuotes,
  getCacheStats,
  warmCacheIfNeeded,
} from '@/lib/server/price-cache';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_request: NextRequest) {
  try {
    warmCacheIfNeeded();

    const stats = getCacheStats();
    const cachedQuotes = getAllCachedQuotes();
    const keys = Object.keys(cachedQuotes);

    if (keys.length === 0) {
      return NextResponse.json(
        {
          success: false,
          quotes: [],
          error: 'No market data available',
          message:
            'Market price cache is warming up. Retry in a few seconds.',
        },
        { status: 404 }
      );
    }

    const quotes = keys.map((key) => {
      const q = cachedQuotes[key];
      return {
        symbol: q.symbol,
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
      };
    });

    const ageMs = stats.lastRefreshedAt > 0 ? Date.now() - stats.lastRefreshedAt : Infinity;
    const ageHours = ageMs / (1000 * 60 * 60);
    const ageMinutes = ageMs / (1000 * 60);

    return NextResponse.json(
      {
        success: true,
        quotes,
        fetchedAt:
          stats.lastRefreshedAt > 0 ? new Date(stats.lastRefreshedAt).toISOString() : null,
        session: stats.isMarketOpen ? 'LIVE' : 'CLOSE',
        isMarketOpen: stats.isMarketOpen,
        isStale: stats.isStale,
        ageHours: Math.round(ageHours * 10) / 10,
        ageMinutes: Math.round(ageMinutes),
      },
      {
        headers: {
          'Cache-Control': stats.isMarketOpen ? 'no-store' : 'public, max-age=300',
        },
      }
    );
  } catch (error) {
    console.error('Error fetching market data:', error);
    return NextResponse.json(
      {
        success: false,
        quotes: [],
        error: 'Failed to fetch market data',
        details: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 }
    );
  }
}
