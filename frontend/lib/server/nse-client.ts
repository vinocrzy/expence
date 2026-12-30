/**
 * NSE India API Client
 *
 * Handles cookie-based sessions required by NSE India's website.
 * Fixes:
 *  - Comma-safe parsing on all numeric strings (e.g. "1,245.50" -> 1245.5)
 *  - Removes delisted symbols (e.g. TATAMTRDVR)
 *  - Includes source tag ('NSE') and graceful timeouts
 */

import type { InstrumentType, PriceSource } from '../portfolio/types';

const NSE_BASE = 'https://www.nseindia.com';

const BROWSER_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  Accept: 'application/json, text/plain, */*',
  'Accept-Language': 'en-US,en;q=0.9',
  'Accept-Encoding': 'gzip, deflate, br',
  Connection: 'keep-alive',
  'Sec-Fetch-Dest': 'empty',
  'Sec-Fetch-Mode': 'cors',
  'Sec-Fetch-Site': 'same-origin',
};

export interface NseQuote {
  symbol: string;
  name: string;
  price: number;
  open: number;
  previousClose: number;
  change: number;
  changePercent: number;
  dayHigh: number;
  dayLow: number;
  volume: number;
  lastUpdated: string;
  type: InstrumentType;
  exchange: 'NSE' | 'BSE';
  source: PriceSource;
}

/**
 * Safely parse NSE numeric strings or numbers that may include commas, spaces, or dashes.
 * Examples:
 *  - "1,245.50" -> 1245.5
 *  - "1,23,456" -> 123456
 *  - "-" / "" / null -> 0
 */
export function parseNseNumber(value: string | number | null | undefined): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }
  if (typeof value !== 'string') return 0;
  const cleaned = value.replace(/[,\s₹]/g, '').trim();
  if (!cleaned || cleaned === '-' || cleaned === 'NA' || cleaned === 'N/A') {
    return 0;
  }
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/**
 * Cookie jar for the session.
 */
let sessionCookies = '';
let sessionEstablishedAt = 0;
const SESSION_TTL_MS = 55_000;

function parseSetCookies(response: Response): string {
  const raw =
    (response.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie?.() ??
    (response.headers.get('set-cookie') ?? '').split(/,(?=[^ ])/).filter(Boolean);

  return (Array.isArray(raw) ? raw : [raw])
    .map((c: string) => c.split(';')[0].trim())
    .filter(Boolean)
    .join('; ');
}

async function establishSession(): Promise<void> {
  const res = await fetch(NSE_BASE, {
    headers: BROWSER_HEADERS,
    redirect: 'follow',
    signal: AbortSignal.timeout(10_000),
  });

  sessionCookies = parseSetCookies(res);
  sessionEstablishedAt = Date.now();
}

async function ensureSession(): Promise<void> {
  if (!sessionCookies || Date.now() - sessionEstablishedAt > SESSION_TTL_MS) {
    await establishSession();
  }
}

async function nseGet<T>(path: string): Promise<T> {
  await ensureSession();

  const url = `${NSE_BASE}${path}`;
  const doFetch = () =>
    fetch(url, {
      headers: {
        ...BROWSER_HEADERS,
        Referer: `${NSE_BASE}/`,
        Cookie: sessionCookies,
      },
      signal: AbortSignal.timeout(12_000),
    });

  let res = await doFetch();

  if (res.status === 401 || res.status === 403) {
    await establishSession();
    res = await doFetch();
  }

  if (!res.ok) {
    throw new Error(`NSE API ${res.status} ${res.statusText} for ${path}`);
  }

  const fresh = parseSetCookies(res);
  if (fresh) {
    sessionCookies = fresh;
    sessionEstablishedAt = Date.now();
  }

  return res.json() as Promise<T>;
}

// ─── NSE Response Shapes ──────────────────────────────────────────────────────

interface NseIndexData {
  identifier: string;
  symbol: string;
  open: number | string;
  dayHigh: number | string;
  dayLow: number | string;
  lastPrice: number | string;
  previousClose: number | string;
  change: number | string;
  pChange: number | string;
  totalTradedVolume: number | string;
  meta?: {
    companyName?: string;
    symbol?: string;
  };
}

interface NseIndexResponse {
  data: NseIndexData[];
  timestamp?: string;
}

interface NseEtfItem {
  symbol: string;
  ltP?: string | number;
  open?: string | number;
  high?: string | number;
  low?: string | number;
  prevClose?: string | number;
  chn?: string | number;
  per?: string | number;
  qty?: string | number;
  assets?: string;
  meta?: {
    companyName?: string;
    symbol?: string;
  };
}

interface NseEtfResponse {
  data: NseEtfItem[];
}

interface NseQuoteEquityResponse {
  priceInfo?: {
    lastPrice?: number | string;
    open?: number | string;
    previousClose?: number | string;
    change?: number | string;
    pChange?: number | string;
    intraDayHighLow?: {
      max?: number | string;
      min?: number | string;
    };
  };
  info?: {
    companyName?: string;
    symbol?: string;
    isETFSec?: boolean;
  };
  securityInfo?: {
    symbol?: string;
  };
  marketDeptOrderBook?: {
    tradeInfo?: {
      totalTradedVolume?: number | string;
    };
  };
}

export type NseIndex =
  | 'NIFTY 50'
  | 'NIFTY NEXT 50'
  | 'NIFTY 100'
  | 'NIFTY 200'
  | 'NIFTY 500'
  | 'NIFTY TOTAL MARKET'
  | 'NIFTY MIDCAP 50'
  | 'NIFTY MIDCAP 100'
  | 'NIFTY MIDCAP 150'
  | 'NIFTY MIDCAP SELECT'
  | 'NIFTY SMALLCAP 50'
  | 'NIFTY SMALLCAP 100'
  | 'NIFTY SMALLCAP 250'
  | 'NIFTY MICROCAP 250'
  | 'NIFTY LARGEMIDCAP 250'
  | 'NIFTY BANK'
  | 'NIFTY AUTO'
  | 'NIFTY FINANCIAL SERVICES'
  | 'NIFTY FMCG'
  | 'NIFTY IT'
  | 'NIFTY MEDIA'
  | 'NIFTY METAL'
  | 'NIFTY PHARMA'
  | 'NIFTY PSU BANK'
  | 'NIFTY REALTY';

const BROAD_MARKET_INDICES: NseIndex[] = [
  'NIFTY TOTAL MARKET',
  'NIFTY SMALLCAP 250',
];

const ALWAYS_FETCH_SYMBOLS: string[] = [
  'TMB', // Tamilnad Mercantile Bank – outside Nifty indices
];

function normalizeChangeFields(
  price: number,
  previousClose: number,
  rawChange: number,
  rawPercent: number
): { change: number; changePercent: number } {
  if (price > 0 && previousClose > 0) {
    const change = round2(price - previousClose);
    const changePercent = round2((change / previousClose) * 100);
    return { change, changePercent };
  }
  return { change: round2(rawChange), changePercent: round2(rawPercent) };
}

export async function fetchIndexConstituents(index: NseIndex): Promise<NseQuote[]> {
  const encoded = encodeURIComponent(index);
  const data = await nseGet<NseIndexResponse>(`/api/equity-stockIndices?index=${encoded}`);

  const now = new Date().toISOString();
  const quotes: NseQuote[] = [];

  for (const item of data.data ?? []) {
    if (!item.symbol || item.symbol === index) continue;
    const price = parseNseNumber(item.lastPrice);
    const previousClose = parseNseNumber(item.previousClose);
    const { change, changePercent } = normalizeChangeFields(
      price,
      previousClose,
      parseNseNumber(item.change),
      parseNseNumber(item.pChange)
    );

    quotes.push({
      symbol: item.symbol.toUpperCase(),
      name: item.meta?.companyName ?? item.symbol,
      price,
      open: parseNseNumber(item.open),
      previousClose,
      change,
      changePercent,
      dayHigh: parseNseNumber(item.dayHigh),
      dayLow: parseNseNumber(item.dayLow),
      volume: Math.round(parseNseNumber(item.totalTradedVolume)),
      lastUpdated: now,
      type: 'STOCK',
      exchange: 'NSE',
      source: 'NSE',
    });
  }

  return quotes;
}

export async function fetchEtfList(): Promise<NseQuote[]> {
  const data = await nseGet<NseEtfResponse>('/api/etf');
  const now = new Date().toISOString();
  const quotes: NseQuote[] = [];

  for (const item of data.data ?? []) {
    if (!item.symbol) continue;
    const price = parseNseNumber(item.ltP);
    const previousClose = parseNseNumber(item.prevClose);
    const { change, changePercent } = normalizeChangeFields(
      price,
      previousClose,
      parseNseNumber(item.chn),
      parseNseNumber(item.per)
    );

    quotes.push({
      symbol: item.symbol.toUpperCase(),
      name: item.meta?.companyName ?? item.assets ?? item.symbol,
      price,
      open: parseNseNumber(item.open),
      previousClose,
      change,
      changePercent,
      dayHigh: parseNseNumber(item.high),
      dayLow: parseNseNumber(item.low),
      volume: Math.round(parseNseNumber(item.qty)),
      lastUpdated: now,
      type: 'ETF',
      exchange: 'NSE',
      source: 'NSE',
    });
  }

  return quotes;
}

export async function fetchAllNseQuotes(): Promise<NseQuote[]> {
  const map = new Map<string, NseQuote>();

  for (const index of BROAD_MARKET_INDICES) {
    try {
      const quotes = await fetchIndexConstituents(index);
      for (const q of quotes) {
        if (!map.has(q.symbol) || (q.price > 0 && (map.get(q.symbol)?.price ?? 0) <= 0)) {
          map.set(q.symbol, q);
        }
      }
    } catch (err) {
      console.warn(`[NSE] fetchAllNseQuotes: failed for "${index}":`, err);
    }
  }

  try {
    const etfs = await fetchEtfList();
    for (const q of etfs) {
      if (!map.has(q.symbol) || (q.price > 0 && (map.get(q.symbol)?.price ?? 0) <= 0)) {
        map.set(q.symbol, q);
      }
    }
  } catch (err) {
    console.warn('[NSE] fetchAllNseQuotes: ETF fetch failed:', err);
  }

  for (const symbol of ALWAYS_FETCH_SYMBOLS) {
    try {
      const q = await fetchSymbolQuote(symbol);
      if (q && q.price > 0) {
        map.set(q.symbol, q);
      }
    } catch (err) {
      console.warn(`[NSE] fetchAllNseQuotes: failed to fetch ${symbol}:`, err);
    }
  }

  return Array.from(map.values());
}

export async function fetchSymbolQuote(symbol: string): Promise<NseQuote | null> {
  try {
    const upper = symbol.trim().toUpperCase();
    const encoded = encodeURIComponent(upper);
    const data = await nseGet<NseQuoteEquityResponse>(`/api/quote-equity?symbol=${encoded}`);

    if (!data.priceInfo) return null;

    const p = data.priceInfo;
    const price = parseNseNumber(p.lastPrice);
    if (price <= 0) return null;

    const previousClose = parseNseNumber(p.previousClose);
    const { change, changePercent } = normalizeChangeFields(
      price,
      previousClose,
      parseNseNumber(p.change),
      parseNseNumber(p.pChange)
    );

    return {
      symbol: upper,
      name: data.info?.companyName ?? data.securityInfo?.symbol ?? upper,
      price,
      open: parseNseNumber(p.open),
      previousClose,
      change,
      changePercent,
      dayHigh: parseNseNumber(p.intraDayHighLow?.max),
      dayLow: parseNseNumber(p.intraDayHighLow?.min),
      volume: Math.round(parseNseNumber(data.marketDeptOrderBook?.tradeInfo?.totalTradedVolume)),
      lastUpdated: new Date().toISOString(),
      type: data.info?.isETFSec ? 'ETF' : 'STOCK',
      exchange: 'NSE',
      source: 'NSE',
    };
  } catch (err) {
    console.warn(`[NSE] fetchSymbolQuote(${symbol}) failed:`, err);
    return null;
  }
}
