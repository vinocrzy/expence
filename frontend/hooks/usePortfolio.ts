/**
 * Portfolio React Hook
 *
 * Uses the exact same FIFO calculation engine server-side (with live NSE/Yahoo quotes)
 * and client-side (offline PouchDB fallback) so metrics never drift between modes.
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import type {
  ClosedPosition,
  Holding,
  PortfolioSummary,
  PortfolioAnalytics,
  PortfolioDashboardData,
  StockTransaction,
  MarketQuote,
  MarketSnapshot,
} from '@/lib/portfolio/types';
import {
  getStockTransactionsByHousehold,
  getLatestQuotes,
  getMarketSnapshots,
  addStockTransaction as addStockTransactionRepo,
  updateStockTransaction as updateStockTransactionRepo,
  deleteStockTransaction as deleteStockTransactionRepo,
  upsertMarketQuotes,
} from '@/lib/portfolio/repository';
import {
  calculateHoldings,
  getPortfolioTodayIST,
} from '@/lib/portfolio/holdings-calculator';
import {
  calculatePortfolioAnalytics,
  calculatePortfolioAnalyticsSimple,
  generatePortfolioInsights,
  type PortfolioInsight,
} from '@/lib/portfolio/portfolio-analytics';
import {
  getMarketSyncStatus,
  type MarketSyncStatus,
} from '@/lib/portfolio/market-sync-service';
import { events, EVENTS } from '@/lib/events';

interface ServerCalcResult {
  holdings: Holding[];
  closedPositions: ClosedPosition[];
  summary: PortfolioSummary;
  analytics: PortfolioAnalytics;
  quotes: Record<string, MarketQuote>;
  pricesLastUpdated: string | null;
  isStale: boolean;
  isMarketOpen?: boolean;
}

async function serverCalculate(transactions: StockTransaction[]): Promise<ServerCalcResult | null> {
  try {
    const res = await fetch('/api/portfolio/calculate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transactions }),
      signal: AbortSignal.timeout(25_000),
    });
    if (!res.ok) return null;
    return res.json() as Promise<ServerCalcResult>;
  } catch {
    return null;
  }
}

const getHouseholdId = (): string | undefined => {
  if (typeof window !== 'undefined') {
    return localStorage.getItem('household_id') || undefined;
  }
  return undefined;
};

export function usePortfolio() {
  const [transactions, setTransactions] = useState<StockTransaction[]>([]);
  const [quotes, setQuotes] = useState<Record<string, MarketQuote>>({});
  const [todayOpenSnapshots, setTodayOpenSnapshots] = useState<Record<string, MarketSnapshot>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState<MarketSyncStatus | null>(null);
  const [serverResult, setServerResult] = useState<ServerCalcResult | null>(null);
  const [pricesLastUpdated, setPricesLastUpdated] = useState<string | null>(null);

  const loadPortfolioData = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      setError(null);

      const householdId = getHouseholdId();

      // 1. Load transactions from local PouchDB
      const txns = await getStockTransactionsByHousehold({ householdId });
      setTransactions(txns);

      // 2. Try server-side FIFO calculation with live NSE/Yahoo quotes
      if (txns.length > 0) {
        const result = await serverCalculate(txns);
        if (result) {
          setServerResult(result);
          setPricesLastUpdated(result.pricesLastUpdated);

          // Persist fresh quotes (with full metadata!) for offline fallback
          if (result.quotes && Object.keys(result.quotes).length > 0) {
            try {
              await upsertMarketQuotes(Object.values(result.quotes));
            } catch {
              // Non-critical
            }
          }
        } else {
          setServerResult(null);
        }
      } else {
        setServerResult(null);
      }

      // 3. Always load local quotes + snapshots (offline fallback & latest persisted metadata)
      const [latestQuotes, openSnaps, status] = await Promise.all([
        getLatestQuotes(),
        getMarketSnapshots(getPortfolioTodayIST(), 'OPEN'),
        getMarketSyncStatus(),
      ]);
      setQuotes(latestQuotes);
      setTodayOpenSnapshots(openSnaps);
      setSyncStatus(status);
    } catch (err) {
      console.error('Failed to load portfolio data:', err);
      setError(err instanceof Error ? err.message : 'Failed to load portfolio');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPortfolioData();
    const unsubscribe = events.on(EVENTS.PORTFOLIO_CHANGED, () => {
      void loadPortfolioData(true);
    });
    return unsubscribe;
  }, [loadPortfolioData]);

  // Merge server quotes over local quotes so StockCard always sees the freshest metadata
  const mergedQuotes = useMemo(() => {
    if (!serverResult?.quotes) return quotes;
    return { ...quotes, ...serverResult.quotes };
  }, [quotes, serverResult]);

  // Holdings, Closed Positions & Summary (server preferred, identical local FIFO fallback)
  const { holdings, closedPositions, summary } = useMemo(() => {
    if (serverResult) {
      return {
        holdings: serverResult.holdings,
        closedPositions: serverResult.closedPositions ?? [],
        summary: serverResult.summary,
      };
    }

    return calculateHoldings({ transactions, quotes: mergedQuotes });
  }, [serverResult, transactions, mergedQuotes]);

  // Analytics
  const analytics = useMemo((): PortfolioAnalytics | null => {
    if (holdings.length === 0) return null;
    if (serverResult?.analytics) return serverResult.analytics;

    if (Object.keys(todayOpenSnapshots).length > 0) {
      return calculatePortfolioAnalytics({
        holdings,
        todayOpenQuotes: todayOpenSnapshots,
        todayCloseQuotes: mergedQuotes,
        portfolioSummary: summary,
      });
    }

    return calculatePortfolioAnalyticsSimple(holdings, summary);
  }, [serverResult, holdings, summary, todayOpenSnapshots, mergedQuotes]);

  const insights = useMemo((): PortfolioInsight[] => {
    if (!analytics) return [];
    return generatePortfolioInsights(analytics, summary);
  }, [analytics, summary]);

  const dashboardData = useMemo((): PortfolioDashboardData => {
    const lastUpdated = pricesLastUpdated ?? syncStatus?.lastSyncTime ?? summary.lastUpdated;
    const isStale = serverResult ? serverResult.isStale : (syncStatus?.isStale ?? false);

    return {
      totalInvestment: summary.totalInvestment,
      totalValue: summary.totalCurrentValue,
      totalPnL: summary.totalUnrealisedPnL,
      totalPnLPercent: summary.totalUnrealisedPnLPercent,
      todayPnL: analytics?.todayPnL ?? summary.totalDayPnL,
      todayPnLPercent: analytics?.todayPnLPercent ?? summary.totalDayPnLPercent,
      realisedPnL: summary.totalRealisedPnLNet,
      dividends: summary.totalDividends,
      portfolioXirr: summary.portfolioXirr,
      topGainer: analytics?.topGainer ?? null,
      topLoser: analytics?.topLoser ?? null,
      lastUpdatedTime: lastUpdated,
      holdingsCount: summary.totalHoldings,
      isStale,
    };
  }, [summary, analytics, syncStatus, pricesLastUpdated, serverResult]);

  // ─── Actions ────────────────────────────────────────────────────────────────

  const addTransaction = useCallback(
    async (data: Omit<StockTransaction, '_id' | 'createdAt' | 'householdId'>) => {
      const householdId = getHouseholdId();
      const transaction = await addStockTransactionRepo({
        ...data,
        householdId,
      });
      events.emit(EVENTS.PORTFOLIO_CHANGED);
      return transaction;
    },
    []
  );

  const updateTransaction = useCallback(async (transaction: StockTransaction) => {
    const updated = await updateStockTransactionRepo(transaction);
    events.emit(EVENTS.PORTFOLIO_CHANGED);
    return updated;
  }, []);

  const deleteTransaction = useCallback(async (id: string) => {
    await deleteStockTransactionRepo(id);
    events.emit(EVENTS.PORTFOLIO_CHANGED);
  }, []);

  /**
   * Force-refresh live prices for all held symbols (NSE primary -> Yahoo Finance fallback),
   * then re-run portfolio calculation.
   */
  const syncPrices = useCallback(
    async (force: boolean = true) => {
      const symbols = Array.from(
        new Map(
          transactions
            .filter((t) => t.symbol)
            .map((t) => [
              `${t.exchange}_${t.symbol.toUpperCase()}`,
              { symbol: t.symbol.toUpperCase(), exchange: t.exchange },
            ])
        ).values()
      );

      const res = await fetch('/api/portfolio/prices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbols: symbols.length > 0 ? symbols : undefined,
          force,
        }),
      });
      const data = await res.json();

      await loadPortfolioData(true);
      return { success: res.ok, data };
    },
    [transactions, loadPortfolioData]
  );

  const refreshSyncStatus = useCallback(async () => {
    const status = await getMarketSyncStatus();
    setSyncStatus(status);
    return status;
  }, []);

  return {
    holdings,
    closedPositions,
    summary,
    analytics,
    dashboardData,
    insights,
    transactions,
    quotes: mergedQuotes,
    syncStatus,
    pricesLastUpdated,
    loading,
    error,
    addTransaction,
    updateTransaction,
    deleteTransaction,
    syncPrices,
    refreshSyncStatus,
    refresh: () => loadPortfolioData(true),
  };
}

export function usePortfolioDashboard() {
  const { dashboardData, loading, error, syncStatus } = usePortfolio();
  return { data: dashboardData, loading, error, syncStatus };
}

export function useHoldings() {
  const { holdings, summary, loading, error } = usePortfolio();
  return { holdings, summary, loading, error };
}

export function usePortfolioInsights() {
  const { insights, analytics, loading } = usePortfolio();
  return { insights, analytics, loading };
}
