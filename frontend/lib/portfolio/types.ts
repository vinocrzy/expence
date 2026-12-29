/**
 * Stock Portfolio Module - Type Definitions
 *
 * Strongly typed models for offline-first Indian stock portfolio tracking
 * using PouchDB locally and FIFO accounting aligned with NSE/BSE brokers
 * (Zerodha Kite, Groww, Upstox, CDSL/NSDL, Income Tax Act Sec. 45(2A)).
 */

/**
 * Core Transaction & Corporate Action Types
 */
export type TransactionType =
  | 'BUY'
  | 'SELL'
  | 'BONUS'
  | 'SPLIT'
  | 'DIVIDEND'
  | 'RIGHTS';

export type Exchange = 'NSE' | 'BSE';
export type InstrumentType = 'STOCK' | 'ETF';
export type MarketSession = 'PRE_OPEN' | 'OPEN' | 'CLOSE' | 'POST_CLOSE';
export type PriceSource = 'NSE' | 'YAHOO' | 'CACHE' | 'MANUAL' | 'FALLBACK';
export type GainTerm = 'STCG' | 'LTCG';

/**
 * Stock Transaction / Corporate Action Document
 *
 * Stored in PouchDB with prefix: stock_txn_
 */
export interface StockTransaction {
  _id: string; // Format: stock_txn_{timestamp}_{uuid}
  _rev?: string; // PouchDB revision
  type: TransactionType;
  symbol: string; // e.g., "RELIANCE", "TCS"
  exchange: Exchange;
  /** Number of shares (BUY/SELL/RIGHTS). Optional for BONUS/SPLIT when ratio is supplied. */
  quantity: number;
  /** Price per share at transaction (or dividend per share for DIVIDEND). 0 for BONUS/SPLIT. */
  price: number;
  /** Total brokerage, STT, stamp duty, exchange txn, SEBI, GST, DP charge (or TDS for DIVIDEND). */
  charges?: number;
  /** Optional detailed charge breakdown */
  chargeBreakdown?: ChargeBreakdown;
  /** Ratio numerator for BONUS (free shares) or SPLIT (new shares). Example: 1:1 bonus -> 1, 10:1 split -> 10. */
  ratioNumerator?: number;
  /** Ratio denominator for BONUS (held shares) or SPLIT (old shares). Example: 1:2 bonus -> 2, 5:1 split -> 1. */
  ratioDenominator?: number;
  /** Optional explicit total dividend payout amount (overrides price * quantity if set). */
  dividendAmount?: number;
  /** Whether charges were auto-estimated or manually entered */
  chargesMode?: 'AUTO' | 'MANUAL';
  date: string; // YYYY-MM-DD or ISO date string
  notes?: string;
  householdId?: string; // Multi-user support
  userId?: string;
  createdAt: string; // ISO timestamp
  updatedAt?: string;
}

/**
 * Indian Equity Delivery Charge Breakdown
 */
export interface ChargeBreakdown {
  brokerage: number;
  stt: number; // Securities Transaction Tax
  exchangeTxnCharge: number; // NSE/BSE transaction fee
  sebiCharge: number; // SEBI turnover fee
  stampDuty: number; // Buy-side only
  gst: number; // 18% on brokerage + exchange txn + SEBI
  dpCharge: number; // Depository Participant charge (sell-side delivery)
  total: number;
}

/**
 * Market Quote Document
 *
 * Latest cached price per exchange + symbol
 * Stored in PouchDB with prefix: quote_
 */
export interface MarketQuote {
  _id: string; // Format: quote_{exchange}_{symbol}
  _rev?: string;
  symbol: string;
  exchange: Exchange;
  name?: string;
  type?: InstrumentType;
  price: number; // Current/latest traded price (LTP)
  open?: number;
  previousClose?: number;
  dayHigh?: number;
  dayLow?: number;
  timestamp: string; // ISO timestamp of price
  change?: number; // Price change from previous close
  changePercent?: number;
  volume?: number;
  source?: PriceSource;
  lastUpdated: string; // ISO timestamp stored/fetched
}

/**
 * Market Snapshot Document
 *
 * Historical price snapshots for OPEN/CLOSE tracking
 * Stored in PouchDB with prefix: market_
 */
export interface MarketSnapshot {
  _id: string; // Format: market_{date}_{session}_{exchange}_{symbol}
  _rev?: string;
  symbol: string;
  exchange: Exchange;
  date: string; // YYYY-MM-DD
  session: 'OPEN' | 'CLOSE';
  price: number;
  timestamp: string; // ISO timestamp
}

/**
 * Open FIFO Tax Lot (Derived)
 */
export interface TaxLot {
  date: string; // Original acquisition date (preserved on SPLIT)
  type: 'BUY' | 'RIGHTS' | 'BONUS';
  quantity: number;
  price: number; // Ex-charges price per share
  charges: number; // Proportional buy-side charges for remaining quantity
  holdingDays: number;
  term: GainTerm; // STCG (<= 365 days) | LTCG (> 365 days)
  unrealisedPnL: number;
}

/**
 * Closed Position / Realized Sell Record (Derived)
 */
export interface ClosedPosition {
  transactionId: string;
  symbol: string;
  exchange: Exchange;
  sellDate: string;
  quantity: number;
  avgBuyPrice: number; // Weighted FIFO cost of consumed lots (ex-charges)
  sellPrice: number;
  buyValue: number; // Ex-charges cost basis
  sellValue: number; // Ex-charges sell proceeds
  buyCharges: number; // Proportional buy-side charges from consumed lots
  sellCharges: number; // Sell-side charges
  totalCharges: number;
  realisedPnL: number; // Gross realized P&L (sellValue - buyValue)
  realisedPnLNet: number; // Net realized P&L (gross - buyCharges - sellCharges)
  realisedPnLPercent: number;
  stcgPnL: number; // Gross realized P&L on <= 365d lots
  ltcgPnL: number; // Gross realized P&L on > 365d lots
  stcgQty: number;
  ltcgQty: number;
  term: GainTerm | 'MIXED';
  avgHoldingDays: number;
}

/**
 * Portfolio Holding (Derived - Not Stored)
 *
 * Calculated from transactions via FIFO + latest market quotes
 */
export interface Holding {
  symbol: string;
  exchange: Exchange;
  name?: string;
  type?: InstrumentType;
  totalUnits: number; // Current quantity owned
  /** FIFO average buy price (ex-charges) — matches Zerodha/Groww/Upstox */
  avgBuyPrice: number;
  /** FIFO average cost including buy-side charges */
  avgBuyPriceWithCharges: number;
  /** Ex-charges invested value (sum of lot.qty * lot.price) */
  investedValue: number;
  /** Total remaining buy-side charges on open lots */
  chargesPaid: number;
  /** Total cost basis including buy-side charges */
  totalCostBasis: number;
  currentPrice: number; // Latest market price (LTP)
  previousClose: number | null;
  currentValue: number; // Current market value (LTP * units)
  /** Gross unrealised P&L (currentValue - investedValue) */
  unrealisedPnL: number;
  unrealisedPnLPercent: number;
  /** Net unrealised P&L after subtracting buy-side charges on open lots */
  netUnrealisedPnL: number;
  /** Per-share change vs previous close */
  dayChange: number | null;
  dayChangePercent: number | null;
  /** Position Day's P&L (vs prev close, adjusted for intraday buys/sells) */
  dayPnL: number;
  dayPnLPercent: number;
  /** Realised P&L from past sells of this symbol (gross & net of charges) */
  realisedPnL: number;
  realisedPnLNet: number;
  /** Total net dividends received for this symbol */
  dividendsReceived: number;
  /** Total return = unrealisedPnL + realisedPnLNet + dividendsReceived */
  totalReturn: number;
  /** Annualized return (XIRR %) for this holding, if computable */
  xirr: number | null;
  /** STCG / LTCG open lot breakdown */
  stcgUnits: number;
  ltcgUnits: number;
  stcgUnrealisedPnL: number;
  ltcgUnrealisedPnL: number;
  lots: TaxLot[];
  /** Whether a live/cached market quote was found (false = fell back to avgBuyPrice) */
  hasLivePrice: boolean;
  priceSource?: PriceSource;
  priceTimestamp?: string;
  firstBuyDate: string; // Earliest open lot purchase date
  lastTransactionDate: string; // Most recent transaction
}

/**
 * Portfolio Summary (Derived - Not Stored)
 *
 * Aggregated portfolio metrics
 */
export interface PortfolioSummary {
  /** Sum of ex-charges invested value across open holdings */
  totalInvestment: number;
  /** Sum of invested value including buy-side charges on open lots */
  totalInvestedWithCharges: number;
  /** Total charges across ALL transactions (open lots + closed sells + dividend TDS) */
  totalChargesPaid: number;
  /** Sum of current market value across open holdings */
  totalCurrentValue: number;
  /** Gross unrealised P&L (totalCurrentValue - totalInvestment) */
  totalUnrealisedPnL: number;
  totalUnrealisedPnLPercent: number;
  /** Net unrealised P&L (excluding open-lot buy charges) */
  netUnrealisedPnL: number;
  /** Today's portfolio P&L (vs previous close, adjusted for today's trades) */
  totalDayPnL: number;
  totalDayPnLPercent: number;
  /** Total realised P&L across all closed/partial sells (gross) */
  totalRealisedPnL: number;
  /** Total realised P&L net of buy & sell charges */
  totalRealisedPnLNet: number;
  /** Total net dividends received */
  totalDividends: number;
  /** Total return = unrealisedPnL + realisedPnLNet + dividends */
  totalReturn: number;
  totalReturnPercent: number;
  /** Portfolio-level XIRR (%) */
  portfolioXirr: number | null;
  /** STCG / LTCG summary across open lots */
  stcgUnrealisedPnL: number;
  ltcgUnrealisedPnL: number;
  /** Count of closed/partial sell records */
  closedPositionsCount: number;
  /** Number of open holdings missing a live market quote */
  missingPriceCount: number;
  totalHoldings: number; // Number of unique open holdings
  lastUpdated: string; // ISO timestamp
}

/**
 * Portfolio Analytics (Derived)
 *
 * Advanced metrics for insights and dashboard
 */
export interface PortfolioAnalytics {
  // Daily performance (vs previous close, adjusted for intraday trades)
  todayPnL: number;
  todayPnLPercent: number;

  // Top performers (overall)
  topGainer: HoldingPerformance | null;
  topLoser: HoldingPerformance | null;

  // Top performers (today)
  dayTopGainer?: HoldingPerformance | null;
  dayTopLoser?: HoldingPerformance | null;

  // Diversification
  diversification: DiversificationMetric[];

  // Risk metrics
  concentrationRisk: ConcentrationRisk | null;

  // Timestamp
  calculatedAt: string;
}

/**
 * Holding Performance Metric
 */
export interface HoldingPerformance {
  symbol: string;
  exchange: Exchange;
  pnl: number;
  pnlPercent: number;
  currentValue: number;
}

/**
 * Diversification Metric
 */
export interface DiversificationMetric {
  symbol: string;
  exchange: Exchange;
  percentage: number; // Percentage of total portfolio value
  value: number;
}

/**
 * Concentration Risk Warning
 */
export interface ConcentrationRisk {
  symbol: string;
  exchange: Exchange;
  percentage: number; // > 40% triggers warning
  value: number;
  message: string;
}

/**
 * Dashboard Widget Data Contract
 */
export interface PortfolioDashboardData {
  totalInvestment: number;
  totalValue: number;
  totalPnL: number;
  totalPnLPercent: number;
  todayPnL: number;
  todayPnLPercent: number;
  realisedPnL: number;
  dividends: number;
  portfolioXirr: number | null;
  topGainer: HoldingPerformance | null;
  topLoser: HoldingPerformance | null;
  lastUpdatedTime: string;
  holdingsCount: number;
  isStale: boolean;
}

/**
 * Market Sync Response
 */
export interface MarketSyncResponse {
  success: boolean;
  quotes: QuoteUpdate[];
  timestamp: string;
  session?: MarketSession;
  errors?: string[];
}

/**
 * Quote Update from API
 */
export interface QuoteUpdate {
  symbol: string;
  exchange: Exchange;
  name?: string;
  type?: InstrumentType;
  price: number;
  open?: number;
  previousClose?: number;
  dayHigh?: number;
  dayLow?: number;
  volume?: number;
  timestamp: string;
  change?: number;
  changePercent?: number;
  source?: PriceSource;
}

/**
 * Market Sync Request
 */
export interface MarketSyncRequest {
  symbols: SymbolRequest[];
  session?: MarketSession;
}

/**
 * Symbol Request
 */
export interface SymbolRequest {
  symbol: string;
  exchange: Exchange;
}

/**
 * Repository Query Options
 */
export interface QueryOptions {
  householdId?: string;
  userId?: string;
  startDate?: string;
  endDate?: string;
  symbol?: string;
  exchange?: Exchange;
}

/**
 * Holdings Calculation Input
 */
export interface HoldingsCalculationInput {
  transactions: StockTransaction[];
  quotes: Record<string, MarketQuote>; // Key: {exchange}_{symbol}
  /** Optional override for "today" (YYYY-MM-DD in IST) — useful for deterministic testing */
  asOfDate?: string;
}

/**
 * Holdings Calculation Result
 */
export interface HoldingsCalculationResult {
  holdings: Holding[];
  closedPositions: ClosedPosition[];
  summary: PortfolioSummary;
}

/**
 * Analytics Calculation Input
 */
export interface AnalyticsCalculationInput {
  holdings: Holding[];
  todayOpenQuotes: Record<string, MarketSnapshot>; // Key: {exchange}_{symbol}
  todayCloseQuotes: Record<string, MarketQuote>; // Key: {exchange}_{symbol}
  portfolioSummary: PortfolioSummary;
}

/**
 * Empty State
 */
export interface EmptyPortfolioState {
  hasTransactions: false;
  holdings: [];
  closedPositions: [];
  summary: PortfolioSummary;
  analytics: null;
}

/**
 * Error Types
 */
export class PortfolioError extends Error {
  constructor(
    message: string,
    public code: string,
    public context?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'PortfolioError';
  }
}

/**
 * Utility Types
 */
export type SymbolKey = `${Exchange}_${string}`; // e.g., "NSE_RELIANCE"
export type DateString = string; // YYYY-MM-DD
export type ISOTimestamp = string;
