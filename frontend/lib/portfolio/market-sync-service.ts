/**
 * Frontend Market Sync Service
 *
 * Orchestrates market price synchronization with Next.js API routes.
 * Handles offline mode and market hours (IST) consistently with the server.
 */

import { getUniqueSymbols, upsertMarketQuotes } from './repository';
import type { MarketSyncResponse, MarketSession } from './types';

const MARKET_SYNC_CONFIG = {
  marketDataUrl: '/api/portfolio/market-data',
  marketSyncUrl: '/api/portfolio/prices',
  marketOpenTime: { hour: 9, minute: 15 },
  marketCloseTime: { hour: 15, minute: 30 },
};

/**
 * Check if NSE/BSE equity market is currently open (Mon–Fri, 09:15–15:30 IST).
 */
export function isMarketOpen(): boolean {
  const now = new Date();
  const istOffset = 5.5 * 60 * 60 * 1000;
  const istTime = new Date(now.getTime() + istOffset);

  const day = istTime.getUTCDay();
  if (day === 0 || day === 6) return false;

  const currentMinutes = istTime.getUTCHours() * 60 + istTime.getUTCMinutes();
  const openMinutes =
    MARKET_SYNC_CONFIG.marketOpenTime.hour * 60 + MARKET_SYNC_CONFIG.marketOpenTime.minute;
  const closeMinutes =
    MARKET_SYNC_CONFIG.marketCloseTime.hour * 60 + MARKET_SYNC_CONFIG.marketCloseTime.minute;

  return currentMinutes >= openMinutes && currentMinutes <= closeMinutes;
}

/**
 * Determine current market session (IST)
 */
export function getCurrentMarketSession(): MarketSession | null {
  const now = new Date();
  const istOffset = 5.5 * 60 * 60 * 1000;
  const istTime = new Date(now.getTime() + istOffset);

  const day = istTime.getUTCDay();
  if (day === 0 || day === 6) return null;

  const currentMinutes = istTime.getUTCHours() * 60 + istTime.getUTCMinutes();
  const preOpenMinutes = 9 * 60;
  const openMinutes = 9 * 60 + 15;
  const closeMinutes = 15 * 60 + 30;
  const postCloseMinutes = 16 * 60;

  if (currentMinutes >= preOpenMinutes && currentMinutes < openMinutes) return 'PRE_OPEN';
  if (currentMinutes >= openMinutes && currentMinutes <= closeMinutes) return 'OPEN';
  if (currentMinutes > closeMinutes && currentMinutes <= postCloseMinutes) return 'POST_CLOSE';
  return 'CLOSE';
}

export async function syncMarketPrices(
  householdId?: string
): Promise<MarketSyncResponse> {
  try {
    const symbols = await getUniqueSymbols(householdId);
    if (symbols.length === 0) {
      return {
        success: true,
        quotes: [],
        timestamp: new Date().toISOString(),
        errors: [],
      };
    }

    const response = await fetch(MARKET_SYNC_CONFIG.marketDataUrl);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }

    const raw = await response.json();
    const quotes = Array.isArray(raw.quotes) ? raw.quotes : [];
    const ok = raw.success !== false && quotes.length > 0;

    if (ok) {
      await upsertMarketQuotes(quotes);
    }

    return {
      success: ok,
      quotes,
      timestamp: raw.fetchedAt ?? new Date().toISOString(),
      errors: ok ? [] : [raw.error ?? 'No market quotes returned'],
    };
  } catch (error) {
    console.error('Market sync error:', error);
    return {
      success: false,
      quotes: [],
      timestamp: new Date().toISOString(),
      errors: [error instanceof Error ? error.message : 'Unknown error'],
    };
  }
}

export async function triggerServerSync(
  symbols?: Array<{ symbol: string; exchange: 'NSE' | 'BSE' }>
): Promise<MarketSyncResponse> {
  try {
    const response = await fetch(MARKET_SYNC_CONFIG.marketSyncUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbols, force: true }),
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }

    const data = await response.json();
    const quotes = data.quotes ? Object.values(data.quotes) : [];

    return {
      success: Boolean(data.success),
      quotes: quotes as MarketSyncResponse['quotes'],
      timestamp: data.lastRefreshedISO ?? new Date().toISOString(),
      errors: data.error ? [data.error] : [],
    };
  } catch (error) {
    console.error('Server sync trigger failed:', error);
    return {
      success: false,
      quotes: [],
      timestamp: new Date().toISOString(),
      errors: [error instanceof Error ? error.message : 'Failed to trigger sync'],
    };
  }
}

export async function syncIfNeeded(householdId?: string): Promise<void> {
  try {
    const stale = await arePricesStale();
    if (!stale) return;
    await syncMarketPrices(householdId);
  } catch (error) {
    console.error('Auto-sync failed:', error);
  }
}

export async function manualSync(householdId?: string): Promise<MarketSyncResponse> {
  return syncMarketPrices(householdId);
}

export async function getLastSyncTime(): Promise<string | null> {
  try {
    const { getLatestQuotes } = await import('./repository');
    const quotes = await getLatestQuotes();
    const quoteArray = Object.values(quotes);
    if (quoteArray.length === 0) return null;

    return quoteArray.reduce((latest, quote) => {
      return quote.lastUpdated > latest ? quote.lastUpdated : latest;
    }, quoteArray[0].lastUpdated);
  } catch {
    return null;
  }
}

/**
 * Stale when no quotes exist, or when market is open and last quote > 15 min old,
 * or outside market hours when last quote > 24 hours old.
 */
export async function arePricesStale(): Promise<boolean> {
  const lastSync = await getLastSyncTime();
  if (!lastSync) return true;

  const ageMs = Date.now() - new Date(lastSync).getTime();
  if (isMarketOpen()) {
    return ageMs > 15 * 60 * 1000;
  }
  return ageMs > 24 * 60 * 60 * 1000;
}

export interface MarketSyncStatus {
  isMarketOpen: boolean;
  currentSession: MarketSession | null;
  lastSyncTime: string | null;
  isStale: boolean;
  canSync: boolean;
}

export async function getMarketSyncStatus(): Promise<MarketSyncStatus> {
  const marketOpen = isMarketOpen();
  const session = getCurrentMarketSession();
  const lastSync = await getLastSyncTime();
  const stale = await arePricesStale();

  return {
    isMarketOpen: marketOpen,
    currentSession: session,
    lastSyncTime: lastSync,
    isStale: stale,
    canSync: true,
  };
}
