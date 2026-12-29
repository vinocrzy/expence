/**
 * Stock Portfolio Repository Layer
 *
 * PouchDB operations for stock transactions, market quotes, and snapshots
 * Follows offline-first architecture with document prefixes.
 */

import {
  StockTransaction,
  MarketQuote,
  MarketSnapshot,
  QueryOptions,
  QuoteUpdate,
  SymbolRequest,
  Exchange,
  PortfolioError,
} from './types';
import { portfolioDB } from '../pouchdb';

export { portfolioDB } from '../pouchdb';

const generateTransactionId = (): string => {
  return `stock_txn_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;
};

const generateQuoteId = (exchange: Exchange, symbol: string): string => {
  return `quote_${exchange}_${symbol.trim().toUpperCase()}`;
};

const generateSnapshotId = (
  date: string,
  session: 'OPEN' | 'CLOSE',
  exchange: Exchange,
  symbol: string
): string => {
  return `market_${date}_${session}_${exchange}_${symbol.trim().toUpperCase()}`;
};

// ─── STOCK TRANSACTIONS ───────────────────────────────────────────────────────

export const addStockTransaction = async (
  transaction: Omit<StockTransaction, '_id' | 'createdAt'>
): Promise<StockTransaction> => {
  if (typeof window === 'undefined') {
    throw new PortfolioError('Cannot access DB on server', 'SSR_ERROR');
  }

  const now = new Date().toISOString();
  const doc: StockTransaction = {
    ...transaction,
    symbol: transaction.symbol.trim().toUpperCase(),
    _id: generateTransactionId(),
    createdAt: now,
    updatedAt: now,
  };

  try {
    const response = await portfolioDB.put(doc);
    return { ...doc, _rev: response.rev };
  } catch (error) {
    console.error('Failed to add stock transaction:', error);
    throw new PortfolioError('Failed to save transaction', 'TRANSACTION_SAVE_ERROR', { error });
  }
};

export const updateStockTransaction = async (
  transaction: StockTransaction
): Promise<StockTransaction> => {
  if (typeof window === 'undefined') {
    throw new PortfolioError('Cannot access DB on server', 'SSR_ERROR');
  }

  const updated: StockTransaction = {
    ...transaction,
    symbol: transaction.symbol.trim().toUpperCase(),
    updatedAt: new Date().toISOString(),
  };

  try {
    const response = await portfolioDB.put(updated);
    return { ...updated, _rev: response.rev };
  } catch (error) {
    console.error('Failed to update stock transaction:', error);
    throw new PortfolioError('Failed to update transaction', 'TRANSACTION_UPDATE_ERROR', { error });
  }
};

export const deleteStockTransaction = async (id: string): Promise<void> => {
  if (typeof window === 'undefined') {
    throw new PortfolioError('Cannot access DB on server', 'SSR_ERROR');
  }

  try {
    const doc = await portfolioDB.get(id);
    await portfolioDB.remove(doc);
  } catch (error) {
    console.error('Failed to delete stock transaction:', error);
    throw new PortfolioError('Failed to delete transaction', 'TRANSACTION_DELETE_ERROR', { error });
  }
};

export const getStockTransactionsByHousehold = async (
  options: QueryOptions = {}
): Promise<StockTransaction[]> => {
  if (typeof window === 'undefined') return [];

  try {
    const selector: Record<string, unknown> = {};

    if (options.householdId) selector.householdId = options.householdId;
    if (options.symbol) selector.symbol = options.symbol.trim().toUpperCase();
    if (options.exchange) selector.exchange = options.exchange;

    if (options.startDate || options.endDate) {
      selector.date = {};
      if (options.startDate) {
        (selector.date as Record<string, string>).$gte = options.startDate;
      }
      if (options.endDate) {
        (selector.date as Record<string, string>).$lte = options.endDate;
      }
    }

    if (!selector.date) {
      selector.date = { $gte: null };
    }

    let sort: Array<Record<string, 'asc' | 'desc'>>;
    if (options.householdId) {
      sort = [{ householdId: 'desc' }, { date: 'desc' }];
    } else if (options.symbol) {
      sort = [{ symbol: 'desc' }, { date: 'desc' }];
    } else {
      sort = [{ date: 'desc' }];
    }

    const result = await portfolioDB.find({ selector, sort });
    const stocks = result.docs.filter((doc) => doc._id?.startsWith('stock_txn_'));

    return stocks as unknown as StockTransaction[];
  } catch (error) {
    console.error('Failed to fetch stock transactions:', error);
    throw new PortfolioError('Failed to fetch transactions', 'TRANSACTION_FETCH_ERROR', { error });
  }
};

export const getUniqueSymbols = async (
  householdId?: string
): Promise<SymbolRequest[]> => {
  if (typeof window === 'undefined') return [];

  try {
    const transactions = await getStockTransactionsByHousehold({ householdId });
    const symbolMap = new Map<string, SymbolRequest>();

    transactions.forEach((txn) => {
      const symbol = txn.symbol.trim().toUpperCase();
      const key = `${txn.exchange}_${symbol}`;
      if (!symbolMap.has(key)) {
        symbolMap.set(key, {
          symbol,
          exchange: txn.exchange,
        });
      }
    });

    return Array.from(symbolMap.values());
  } catch (error) {
    console.error('Failed to get unique symbols:', error);
    return [];
  }
};

// ─── MARKET QUOTES ────────────────────────────────────────────────────────────

/**
 * Upsert market quotes preserving ALL market metadata fields
 * (name, type, open, previousClose, dayHigh, dayLow, volume, change, changePercent, source).
 */
export const upsertMarketQuotes = async (
  quotes: QuoteUpdate[]
): Promise<void> => {
  if (typeof window === 'undefined' || quotes.length === 0) return;

  const now = new Date().toISOString();

  try {
    const updates = quotes.map(async (quote) => {
      const symbol = quote.symbol.trim().toUpperCase();
      const exchange: Exchange = quote.exchange === 'BSE' ? 'BSE' : 'NSE';
      const id = generateQuoteId(exchange, symbol);

      const fields: Omit<MarketQuote, '_id' | '_rev'> = {
        symbol,
        exchange,
        name: quote.name,
        type: quote.type,
        price: quote.price,
        open: quote.open,
        previousClose: quote.previousClose,
        dayHigh: quote.dayHigh,
        dayLow: quote.dayLow,
        volume: quote.volume,
        timestamp: quote.timestamp,
        change: quote.change,
        changePercent: quote.changePercent,
        source: quote.source,
        lastUpdated: now,
      };

      try {
        const existing = await portfolioDB.get(id);
        return portfolioDB.put({
          ...existing,
          ...fields,
          // Keep previously stored non-empty metadata if update omits it
          name: fields.name ?? (existing as unknown as MarketQuote).name,
          type: fields.type ?? (existing as unknown as MarketQuote).type,
        });
      } catch {
        return portfolioDB.put({ _id: id, ...fields });
      }
    });

    await Promise.all(updates);
  } catch (error) {
    console.error('Failed to upsert market quotes:', error);
    throw new PortfolioError('Failed to update market quotes', 'QUOTE_UPDATE_ERROR', { error });
  }
};

/**
 * Get latest quotes keyed by `{exchange}_{symbol}`
 */
export const getLatestQuotes = async (
  symbols?: SymbolRequest[]
): Promise<Record<string, MarketQuote>> => {
  if (typeof window === 'undefined') return {};

  try {
    const result = await portfolioDB.allDocs({
      include_docs: true,
      startkey: 'quote_',
      endkey: 'quote_\ufff0',
    });

    const quotes: Record<string, MarketQuote> = {};

    for (const row of result.rows) {
      const quote = row.doc as unknown as MarketQuote;
      if (!quote || !quote.symbol || !quote.exchange) continue;
      const key = `${quote.exchange}_${quote.symbol.toUpperCase()}`;

      if (
        !symbols ||
        symbols.some(
          (s) => s.symbol.toUpperCase() === quote.symbol.toUpperCase() && s.exchange === quote.exchange
        )
      ) {
        quotes[key] = quote;
      }
    }

    return quotes;
  } catch (error) {
    console.error('Failed to fetch latest quotes:', error);
    throw new PortfolioError('Failed to fetch quotes', 'QUOTE_FETCH_ERROR', { error });
  }
};

export const getQuote = async (
  exchange: Exchange,
  symbol: string
): Promise<MarketQuote | null> => {
  if (typeof window === 'undefined') return null;

  try {
    const id = generateQuoteId(exchange, symbol);
    const doc = await portfolioDB.get(id);
    return doc as unknown as MarketQuote;
  } catch {
    return null;
  }
};

// ─── MARKET SNAPSHOTS ─────────────────────────────────────────────────────────

export const storeMarketSnapshot = async (
  date: string,
  session: 'OPEN' | 'CLOSE',
  quotes: QuoteUpdate[]
): Promise<void> => {
  if (typeof window === 'undefined') return;

  const now = new Date().toISOString();

  try {
    const snapshots = quotes.map(async (quote) => {
      const id = generateSnapshotId(date, session, quote.exchange, quote.symbol);
      const snapshot: MarketSnapshot = {
        _id: id,
        symbol: quote.symbol.toUpperCase(),
        exchange: quote.exchange,
        date,
        session,
        price: quote.price,
        timestamp: now,
      };
      try {
        const existing = await portfolioDB.get(id);
        return portfolioDB.put({ ...existing, ...snapshot });
      } catch {
        return portfolioDB.put(snapshot);
      }
    });

    await Promise.all(snapshots);
  } catch (error) {
    console.error('Failed to store market snapshot:', error);
    throw new PortfolioError('Failed to store snapshot', 'SNAPSHOT_STORE_ERROR', { error });
  }
};

export const getMarketSnapshots = async (
  date: string,
  session: 'OPEN' | 'CLOSE'
): Promise<Record<string, MarketSnapshot>> => {
  if (typeof window === 'undefined') return {};

  try {
    const prefix = `market_${date}_${session}_`;
    const result = await portfolioDB.allDocs({
      include_docs: true,
      startkey: prefix,
      endkey: `${prefix}\ufff0`,
    });

    const snapshots: Record<string, MarketSnapshot> = {};

    for (const row of result.rows) {
      const snapshot = row.doc as unknown as MarketSnapshot;
      if (!snapshot || !snapshot.symbol) continue;
      const key = `${snapshot.exchange}_${snapshot.symbol.toUpperCase()}`;
      snapshots[key] = snapshot;
    }

    return snapshots;
  } catch (error) {
    console.error('Failed to fetch market snapshots:', error);
    return {};
  }
};

export const hasTodayCloseSnapshot = async (): Promise<boolean> => {
  if (typeof window === 'undefined') return false;
  const now = new Date();
  const istOffset = 5.5 * 60 * 60 * 1000;
  const today = new Date(now.getTime() + istOffset).toISOString().split('T')[0];
  const snapshots = await getMarketSnapshots(today, 'CLOSE');
  return Object.keys(snapshots).length > 0;
};

// ─── UTILITY FUNCTIONS ────────────────────────────────────────────────────────

export const getAllPortfolioDocuments = async (): Promise<unknown[]> => {
  if (typeof window === 'undefined') return [];

  try {
    const result = await portfolioDB.allDocs({ include_docs: true });
    return result.rows.map((row) => row.doc);
  } catch (error) {
    console.error('Failed to fetch all documents:', error);
    return [];
  }
};

export const clearPortfolioData = async (): Promise<void> => {
  if (typeof window === 'undefined') return;

  try {
    const result = await portfolioDB.allDocs();
    const deletions = result.rows.map((row) =>
      portfolioDB.remove(row.id, row.value.rev)
    );
    await Promise.all(deletions);
  } catch (error) {
    console.error('Failed to clear portfolio data:', error);
    throw new PortfolioError('Failed to clear data', 'DATA_CLEAR_ERROR', { error });
  }
};
