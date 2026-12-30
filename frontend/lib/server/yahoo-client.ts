/**
 * Yahoo Finance Market Data Client (Fallback + BSE Support)
 *
 * Uses the public Yahoo Finance v8 chart endpoint (no API key required):
 *   NSE: https://query1.finance.yahoo.com/v8/finance/chart/RELIANCE.NS
 *   BSE: https://query1.finance.yahoo.com/v8/finance/chart/RELIANCE.BO
 *
 * Used automatically when:
 *  - Exchange is BSE (NSE API only covers NSE symbols)
 *  - NSE blocks a cloud server IP or returns 401/403/5xx
 *  - A symbol is missing from NSE broad-market indices (smallcap/SME/ETF)
 */

import type { Exchange } from '../portfolio/types';
import type { NseQuote } from './nse-client';

interface YahooChartMeta {
  symbol?: string;
  longName?: string;
  shortName?: string;
  instrumentType?: string;
  regularMarketPrice?: number;
  previousClose?: number;
  chartPreviousClose?: number;
  regularMarketOpen?: number;
  regularMarketDayHigh?: number;
  regularMarketDayLow?: number;
  regularMarketVolume?: number;
  regularMarketTime?: number;
}

interface YahooChartResponse {
  chart?: {
    result?: Array<{
      meta?: YahooChartMeta;
    }>;
    error?: {
      code?: string;
      description?: string;
    };
  };
}

const YAHOO_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  Accept: 'application/json',
};

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function toYahooTicker(symbol: string, exchange: Exchange): string {
  const upper = symbol.trim().toUpperCase();
  if (upper.endsWith('.NS') || upper.endsWith('.BO')) return upper;
  return exchange === 'BSE' ? `${upper}.BO` : `${upper}.NS`;
}

/**
 * Fetch a single NSE or BSE quote from Yahoo Finance v8 chart API.
 */
export async function fetchYahooQuote(
  symbol: string,
  exchange: Exchange = 'NSE'
): Promise<NseQuote | null> {
  const upper = symbol.trim().toUpperCase();
  const ticker = toYahooTicker(upper, exchange);
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
    ticker
  )}?interval=1d&range=2d`;

  try {
    const res = await fetch(url, {
      headers: YAHOO_HEADERS,
      signal: AbortSignal.timeout(10_000),
      cache: 'no-store',
    });

    if (!res.ok) {
      return null;
    }

    const json = (await res.json()) as YahooChartResponse;
    const meta = json?.chart?.result?.[0]?.meta;
    if (!meta || !meta.regularMarketPrice || meta.regularMarketPrice <= 0) {
      return null;
    }

    const price = round2(meta.regularMarketPrice);
    const previousClose = round2(
      meta.previousClose ?? meta.chartPreviousClose ?? 0
    );
    const change = previousClose > 0 ? round2(price - previousClose) : 0;
    const changePercent =
      previousClose > 0 ? round2((change / previousClose) * 100) : 0;

    const timestamp = meta.regularMarketTime
      ? new Date(meta.regularMarketTime * 1000).toISOString()
      : new Date().toISOString();

    const isEtf =
      meta.instrumentType?.toUpperCase() === 'ETF' ||
      upper.endsWith('BEES') ||
      upper.endsWith('ETF');

    return {
      symbol: upper,
      name: meta.longName ?? meta.shortName ?? upper,
      price,
      open: round2(meta.regularMarketOpen ?? 0),
      previousClose,
      change,
      changePercent,
      dayHigh: round2(meta.regularMarketDayHigh ?? 0),
      dayLow: round2(meta.regularMarketDayLow ?? 0),
      volume: Math.round(meta.regularMarketVolume ?? 0),
      lastUpdated: timestamp,
      type: isEtf ? 'ETF' : 'STOCK',
      exchange,
      source: 'YAHOO',
    };
  } catch (err) {
    console.warn(`[Yahoo] fetchYahooQuote(${ticker}) failed:`, err);
    return null;
  }
}

/**
 * Fetch multiple quotes from Yahoo Finance with bounded concurrency.
 */
export async function fetchYahooQuotesBatch(
  requests: Array<{ symbol: string; exchange: Exchange }>,
  maxConcurrent = 6
): Promise<NseQuote[]> {
  const results: NseQuote[] = [];

  for (let i = 0; i < requests.length; i += maxConcurrent) {
    const batch = requests.slice(i, i + maxConcurrent);
    const settled = await Promise.allSettled(
      batch.map((r) => fetchYahooQuote(r.symbol, r.exchange))
    );
    for (const s of settled) {
      if (s.status === 'fulfilled' && s.value) {
        results.push(s.value);
      }
    }
  }

  return results;
}
