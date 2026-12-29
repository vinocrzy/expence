/**
 * Portfolio Module - Public API
 *
 * Barrel exports for easier imports
 */

export type {
  StockTransaction,
  ChargeBreakdown,
  MarketQuote,
  MarketSnapshot,
  TaxLot,
  ClosedPosition,
  Holding,
  PortfolioSummary,
  PortfolioAnalytics,
  PortfolioDashboardData,
  HoldingPerformance,
  DiversificationMetric,
  ConcentrationRisk,
  PortfolioError,
  Exchange,
  InstrumentType,
  TransactionType,
  MarketSession,
  PriceSource,
  GainTerm,
  SymbolRequest,
  MarketSyncResponse,
  MarketSyncRequest,
  QuoteUpdate,
  QueryOptions,
  HoldingsCalculationInput,
  HoldingsCalculationResult,
  AnalyticsCalculationInput,
} from './types';

export {
  calculateIndianDeliveryCharges,
  INDIAN_CHARGE_RATES,
} from './charges';
export type { ChargeOptions } from './charges';

export {
  portfolioDB,
  addStockTransaction,
  updateStockTransaction,
  deleteStockTransaction,
  getStockTransactionsByHousehold,
  getUniqueSymbols,
  upsertMarketQuotes,
  getLatestQuotes,
  getQuote,
  storeMarketSnapshot,
  getMarketSnapshots,
  hasTodayCloseSnapshot,
  getAllPortfolioDocuments,
  clearPortfolioData,
} from './repository';

export {
  calculateHoldings,
  calculateHoldingForSymbol,
  validateTransaction,
  calculateRealizedPnL,
  getSymbolKey,
  getPortfolioTodayIST,
  sortTransactionsByDate,
} from './holdings-calculator';

export {
  calculatePortfolioAnalytics,
  calculatePortfolioAnalyticsSimple,
  generatePortfolioInsights,
  calculateRiskScore,
  getPerformanceRating,
  calculateSectorConcentration,
} from './portfolio-analytics';

export type { PortfolioInsight } from './portfolio-analytics';

export {
  syncMarketPrices,
  syncIfNeeded,
  manualSync,
  isMarketOpen,
  getCurrentMarketSession,
  getLastSyncTime,
  arePricesStale,
  getMarketSyncStatus,
} from './market-sync-service';

export type { MarketSyncStatus } from './market-sync-service';
