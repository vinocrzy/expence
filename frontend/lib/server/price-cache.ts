/**
 * In-Memory Market Price Cache (NSE Primary + Yahoo Finance Fallback)
 *
 * Keyed by `{exchange}_{symbol}` so NSE and BSE listings never collide.
 *
 * Refresh strategy:
 *  - Default TTL: 5 minutes during market hours (configurable via NSE_CACHE_TTL_MS)
 *  - On cold start OUTSIDE market hours: fetches ONCE so evenings & weekends
 *    show real last-close rates instead of falling back to avgBuyPrice!
 *  - During market hours (Mon–Fri 09:15–15:30 IST): refreshes whenever TTL expires
 *  - Explicit manual sync (`force: true`) always refreshes regardless of market hours
 *  - Missing symbols & BSE listings automatically fall back to Yahoo Finance (.NS/.BO)
 */

import type { Exchange } from '../portfolio/types';
import {
  fetchAllNseQuotes,
  fetchSymbolQuote,
  type NseQuote,
} from './nse-client';
import { fetchYahooQuote } from './yahoo-client';

export type { NseQuote };

export interface CachedQuote extends NseQuote {
  cachedAt: number; // epoch ms
}

export interface QuoteLookupRequest {
  symbol: string;
  exchange: Exchange;
}

interface PriceCache {
  quotes: Map<string, CachedQuote>; // Key: {exchange}_{symbol}
  lastRefreshedAt: number; // epoch ms, 0 = never refreshed
  closedSnapshotFetched: boolean; // True once fetched at least once outside market hours
  isRefreshing: boolean;
}

declare global {
  // eslint-disable-next-line no-var
  var __nseCache: PriceCache | undefined;
}

function getCache(): PriceCache {
  if (!globalThis.__nseCache) {
    globalThis.__nseCache = {
      quotes: new Map(),
      lastRefreshedAt: 0,
      closedSnapshotFetched: false,
      isRefreshing: false,
    };
  }
  return globalThis.__nseCache;
}

export function makeCacheKey(symbol: string, exchange: Exchange = 'NSE'): string {
  return `${exchange}_${symbol.trim().toUpperCase()}`;
}

function getTtlMs(): number {
  const env = process.env.NSE_CACHE_TTL_MS;
  const parsed = env ? parseInt(env, 10) : NaN;
  // Default: 5 minutes during market hours (previously 1 hour)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 5 * 60 * 1_000;
}

/**
 * Returns true while NSE/BSE is in a live equity trading session:
 *   Monday–Friday, 09:15–15:30 IST
 */
export function isMarketOpen(): boolean {
  const now = new Date();
  const istOffset = 5.5 * 60 * 60 * 1_000;
  const ist = new Date(now.getTime() + istOffset);

  const day = ist.getUTCDay(); // 0=Sun, 6=Sat
  if (day === 0 || day === 6) return false;

  const minutes = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  return minutes >= 9 * 60 + 15 && minutes <= 15 * 60 + 30;
}

/**
 * True when cache is empty, or when market is open and data is older than TTL.
 */
export function isCacheStale(): boolean {
  const cache = getCache();
  if (cache.lastRefreshedAt === 0 || cache.quotes.size === 0) return true;
  if (!isMarketOpen()) return false;
  return Date.now() - cache.lastRefreshedAt > getTtlMs();
}

/**
 * True when an automatic request should trigger a refresh.
 * Outside market hours, fetches once on cold start so evenings/weekends still have real close prices.
 */
export function shouldRefreshNow(): boolean {
  const cache = getCache();
  if (cache.isRefreshing) return false;
  if (cache.lastRefreshedAt === 0 || cache.quotes.size === 0) {
    return isMarketOpen() || !cache.closedSnapshotFetched;
  }
  if (!isMarketOpen()) return false;
  return Date.now() - cache.lastRefreshedAt > getTtlMs();
}

function mergeQuotes(cache: PriceCache, quotes: NseQuote[]): void {
  const now = Date.now();
  for (const q of quotes) {
    const key = makeCacheKey(q.symbol, q.exchange);
    const existing = cache.quotes.get(key);
    if (!existing || q.price > 0) {
      cache.quotes.set(key, { ...q, symbol: q.symbol.toUpperCase(), cachedAt: now });
    }
  }
}

/**
 * Full refresh: fetches NSE broad market indices + ETFs.
 * Note: even if NSE fails/blocks, individual symbols in refreshMissing() fall back to Yahoo Finance.
 */
export async function refreshAll(): Promise<number> {
  const cache = getCache();
  if (cache.isRefreshing) {
    return cache.quotes.size;
  }

  cache.isRefreshing = true;
  try {
    const quotes = await fetchAllNseQuotes();
    if (quotes.length > 0) {
      mergeQuotes(cache, quotes);
      cache.lastRefreshedAt = Date.now();
    }
    if (!isMarketOpen()) {
      cache.closedSnapshotFetched = true;
    }
    return cache.quotes.size;
  } catch (err) {
    console.error('[PriceCache] refreshAll failed:', err);
    if (!isMarketOpen()) {
      cache.closedSnapshotFetched = true;
    }
    return cache.quotes.size;
  } finally {
    cache.isRefreshing = false;
  }
}

function normalizeRequests(
  inputs: Array<string | QuoteLookupRequest>
): QuoteLookupRequest[] {
  const seen = new Set<string>();
  const out: QuoteLookupRequest[] = [];
  for (const item of inputs) {
    const req: QuoteLookupRequest =
      typeof item === 'string'
        ? { symbol: item.trim().toUpperCase(), exchange: 'NSE' }
        : {
            symbol: item.symbol.trim().toUpperCase(),
            exchange: item.exchange === 'BSE' ? 'BSE' : 'NSE',
          };
    const key = makeCacheKey(req.symbol, req.exchange);
    if (!req.symbol || seen.has(key)) continue;
    seen.add(key);
    out.push(req);
  }
  return out;
}

/**
 * Fetch a single symbol using NSE primary (for NSE) -> Yahoo Finance fallback.
 */
async function fetchWithFallback(req: QuoteLookupRequest): Promise<NseQuote | null> {
  if (req.exchange === 'BSE') {
    return fetchYahooQuote(req.symbol, 'BSE');
  }

  const nse = await fetchSymbolQuote(req.symbol);
  if (nse && nse.price > 0) {
    return nse;
  }

  // Fallback to Yahoo Finance (.NS)
  return fetchYahooQuote(req.symbol, 'NSE');
}

/**
 * Fetch quotes for missing (or forced-refresh) symbols with NSE -> Yahoo fallback.
 */
export async function refreshMissing(
  symbols: Array<string | QuoteLookupRequest>,
  options: { force?: boolean } = {}
): Promise<void> {
  const cache = getCache();
  const MAX_CONCURRENT = 5;
  const requests = normalizeRequests(symbols);

  const targets = options.force
    ? requests
    : requests.filter((req) => {
        const cached = cache.quotes.get(makeCacheKey(req.symbol, req.exchange));
        if (!cached || cached.price <= 0) return true;
        if (isMarketOpen() && Date.now() - cached.cachedAt > getTtlMs()) return true;
        return false;
      });

  if (targets.length === 0) return;

  for (let i = 0; i < targets.length; i += MAX_CONCURRENT) {
    const batch = targets.slice(i, i + MAX_CONCURRENT);
    const results = await Promise.allSettled(batch.map(fetchWithFallback));
    const fresh: NseQuote[] = [];
    for (const result of results) {
      if (result.status === 'fulfilled' && result.value) {
        fresh.push(result.value);
      }
    }
    if (fresh.length > 0) {
      mergeQuotes(cache, fresh);
      cache.lastRefreshedAt = Date.now();
    }
  }
}

/**
 * Get cached quotes for requested symbols.
 * Keys in `hits` match `{exchange}_{symbol}` (or uppercase `symbol` when querying strings).
 */
export function getPrices(symbols: Array<string | QuoteLookupRequest>): {
  hits: Record<string, CachedQuote>;
  misses: QuoteLookupRequest[];
} {
  const cache = getCache();
  const hits: Record<string, CachedQuote> = {};
  const misses: QuoteLookupRequest[] = [];

  for (const req of normalizeRequests(symbols)) {
    const key = makeCacheKey(req.symbol, req.exchange);
    const cached = cache.quotes.get(key);
    if (cached && cached.price > 0) {
      hits[key] = cached;
    } else {
      misses.push(req);
    }
  }

  return { hits, misses };
}

/**
 * Return ALL cached quotes as a plain object keyed by `{exchange}_{symbol}`.
 */
export function getAllCachedQuotes(): Record<string, CachedQuote> {
  const cache = getCache();
  return Object.fromEntries(cache.quotes.entries());
}

/**
 * Return cache metadata.
 */
export function getCacheStats(): {
  count: number;
  lastRefreshedAt: number;
  isStale: boolean;
  isRefreshing: boolean;
  isMarketOpen: boolean;
  ttlMs: number;
} {
  const cache = getCache();
  return {
    count: cache.quotes.size,
    lastRefreshedAt: cache.lastRefreshedAt,
    isStale: isCacheStale(),
    isRefreshing: cache.isRefreshing,
    isMarketOpen: isMarketOpen(),
    ttlMs: getTtlMs(),
  };
}

/**
 * Warm the cache in the background on cold start — even once after market close
 * so evening/weekend visits still receive real closing prices.
 */
export function warmCacheIfNeeded(): void {
  const cache = getCache();
  if (cache.isRefreshing) return;
  if (cache.quotes.size > 0 && !isCacheStale()) return;
  if (!isMarketOpen() && cache.closedSnapshotFetched) return;

  refreshAll().catch((err) => console.error('[PriceCache] Warm failed:', err));
}
