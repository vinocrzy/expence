/**
 * Portfolio Analytics Engine
 *
 * Pure functions for calculating advanced portfolio metrics:
 * - Daily P&L (uses real previousClose-based holding.dayPnL, adjusted for intraday trades)
 * - Top gainers / losers (overall & today)
 * - Diversification analysis
 * - Concentration risk
 * - Portfolio risk score & insights
 */

import type {
  Holding,
  PortfolioSummary,
  PortfolioAnalytics,
  HoldingPerformance,
  DiversificationMetric,
  ConcentrationRisk,
  AnalyticsCalculationInput,
  MarketSnapshot,
  MarketQuote,
} from './types';

function roundToTwo(num: number): number {
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

/**
 * Calculate today's P&L.
 * Prefers pre-computed FIFO holding Day's P&L (vs previous close, adjusted for intraday trades).
 * Falls back to quote.previousClose -> openSnapshot -> 0.
 */
function calculateTodayPnL(
  holdings: Holding[],
  openQuotes: Record<string, MarketSnapshot> = {},
  currentQuotes: Record<string, MarketQuote> = {}
): { todayPnL: number; todayPnLPercent: number } {
  if (holdings.length === 0) {
    return { todayPnL: 0, todayPnLPercent: 0 };
  }

  let totalDayPnL = 0;
  let totalBaseValue = 0;
  let usedAny = false;

  for (const holding of holdings) {
    const key = `${holding.exchange}_${holding.symbol}`;
    const quote = currentQuotes[key];
    const openSnap = openQuotes[key];

    if (holding.previousClose !== null && holding.previousClose > 0 && holding.hasLivePrice) {
      totalDayPnL += holding.dayPnL;
      totalBaseValue += holding.previousClose * holding.totalUnits;
      usedAny = true;
    } else if (quote?.previousClose && quote.previousClose > 0 && quote.price > 0) {
      totalDayPnL += (quote.price - quote.previousClose) * holding.totalUnits;
      totalBaseValue += quote.previousClose * holding.totalUnits;
      usedAny = true;
    } else if (openSnap?.price && openSnap.price > 0) {
      const curr = quote?.price ?? holding.currentPrice;
      totalDayPnL += (curr - openSnap.price) * holding.totalUnits;
      totalBaseValue += openSnap.price * holding.totalUnits;
      usedAny = true;
    }
  }

  if (!usedAny) {
    return { todayPnL: 0, todayPnLPercent: 0 };
  }

  const todayPnLPercent = totalBaseValue > 0 ? (totalDayPnL / totalBaseValue) * 100 : 0;

  return {
    todayPnL: roundToTwo(totalDayPnL),
    todayPnLPercent: roundToTwo(todayPnLPercent),
  };
}

function findTopGainer(holdings: Holding[]): HoldingPerformance | null {
  if (holdings.length === 0) return null;
  const top = [...holdings].sort((a, b) => b.unrealisedPnLPercent - a.unrealisedPnLPercent)[0];
  return {
    symbol: top.symbol,
    exchange: top.exchange,
    pnl: roundToTwo(top.unrealisedPnL),
    pnlPercent: roundToTwo(top.unrealisedPnLPercent),
    currentValue: roundToTwo(top.currentValue),
  };
}

function findTopLoser(holdings: Holding[]): HoldingPerformance | null {
  if (holdings.length === 0) return null;
  const bottom = [...holdings].sort((a, b) => a.unrealisedPnLPercent - b.unrealisedPnLPercent)[0];
  return {
    symbol: bottom.symbol,
    exchange: bottom.exchange,
    pnl: roundToTwo(bottom.unrealisedPnL),
    pnlPercent: roundToTwo(bottom.unrealisedPnLPercent),
    currentValue: roundToTwo(bottom.currentValue),
  };
}

function findDayTopGainer(holdings: Holding[]): HoldingPerformance | null {
  const withDay = holdings.filter((h) => h.dayChangePercent !== null);
  if (withDay.length === 0) return null;
  const top = [...withDay].sort((a, b) => (b.dayChangePercent ?? 0) - (a.dayChangePercent ?? 0))[0];
  return {
    symbol: top.symbol,
    exchange: top.exchange,
    pnl: roundToTwo(top.dayPnL),
    pnlPercent: roundToTwo(top.dayChangePercent ?? 0),
    currentValue: roundToTwo(top.currentValue),
  };
}

function findDayTopLoser(holdings: Holding[]): HoldingPerformance | null {
  const withDay = holdings.filter((h) => h.dayChangePercent !== null);
  if (withDay.length === 0) return null;
  const bottom = [...withDay].sort((a, b) => (a.dayChangePercent ?? 0) - (b.dayChangePercent ?? 0))[0];
  return {
    symbol: bottom.symbol,
    exchange: bottom.exchange,
    pnl: roundToTwo(bottom.dayPnL),
    pnlPercent: roundToTwo(bottom.dayChangePercent ?? 0),
    currentValue: roundToTwo(bottom.currentValue),
  };
}

function calculateDiversification(
  holdings: Holding[],
  totalPortfolioValue: number
): DiversificationMetric[] {
  if (holdings.length === 0 || totalPortfolioValue <= 0) {
    return [];
  }

  return holdings
    .map((holding) => ({
      symbol: holding.symbol,
      exchange: holding.exchange,
      value: roundToTwo(holding.currentValue),
      percentage: roundToTwo((holding.currentValue / totalPortfolioValue) * 100),
    }))
    .sort((a, b) => b.percentage - a.percentage);
}

function detectConcentrationRisk(
  diversification: DiversificationMetric[]
): ConcentrationRisk | null {
  const threshold = 40;
  const risky = diversification.find((d) => d.percentage > threshold);
  if (!risky) return null;

  return {
    symbol: risky.symbol,
    exchange: risky.exchange,
    percentage: risky.percentage,
    value: risky.value,
    message: `${risky.symbol} represents ${risky.percentage.toFixed(1)}% of your portfolio, exceeding the recommended ${threshold}% limit. Consider diversifying.`,
  };
}

/**
 * Main function: Calculate portfolio analytics using real snapshot/previous-close Day's P&L.
 */
export function calculatePortfolioAnalytics(
  input: AnalyticsCalculationInput
): PortfolioAnalytics {
  const { holdings, todayOpenQuotes, todayCloseQuotes, portfolioSummary } = input;

  // Prefer summary's intraday-adjusted FIFO Day's P&L when available
  const computed = calculateTodayPnL(holdings, todayOpenQuotes, todayCloseQuotes);
  const todayPnL =
    portfolioSummary.totalDayPnL !== 0 || holdings.some((h) => h.previousClose !== null)
      ? roundToTwo(portfolioSummary.totalDayPnL)
      : computed.todayPnL;
  const todayPnLPercent =
    portfolioSummary.totalDayPnLPercent !== 0 || holdings.some((h) => h.previousClose !== null)
      ? roundToTwo(portfolioSummary.totalDayPnLPercent)
      : computed.todayPnLPercent;

  const diversification = calculateDiversification(holdings, portfolioSummary.totalCurrentValue);

  return {
    todayPnL,
    todayPnLPercent,
    topGainer: findTopGainer(holdings),
    topLoser: findTopLoser(holdings),
    dayTopGainer: findDayTopGainer(holdings),
    dayTopLoser: findDayTopLoser(holdings),
    diversification,
    concentrationRisk: detectConcentrationRisk(diversification),
    calculatedAt: new Date().toISOString(),
  };
}

/**
 * Calculate portfolio analytics from holdings & summary (uses holding.previousClose / summary.totalDayPnL).
 */
export function calculatePortfolioAnalyticsSimple(
  holdings: Holding[],
  portfolioSummary: PortfolioSummary
): PortfolioAnalytics {
  const diversification = calculateDiversification(holdings, portfolioSummary.totalCurrentValue);

  return {
    todayPnL: roundToTwo(portfolioSummary.totalDayPnL ?? 0),
    todayPnLPercent: roundToTwo(portfolioSummary.totalDayPnLPercent ?? 0),
    topGainer: findTopGainer(holdings),
    topLoser: findTopLoser(holdings),
    dayTopGainer: findDayTopGainer(holdings),
    dayTopLoser: findDayTopLoser(holdings),
    diversification,
    concentrationRisk: detectConcentrationRisk(diversification),
    calculatedAt: new Date().toISOString(),
  };
}

/**
 * Get portfolio risk score (0-100)
 */
export function calculateRiskScore(
  holdings: Holding[],
  _diversification: DiversificationMetric[],
  concentrationRisk: ConcentrationRisk | null
): number {
  if (holdings.length === 0) return 0;

  let riskScore = 0;

  if (holdings.length === 1) {
    riskScore += 50;
  } else if (holdings.length === 2) {
    riskScore += 30;
  } else if (holdings.length <= 5) {
    riskScore += 15;
  }

  if (concentrationRisk) {
    const excessConcentration = concentrationRisk.percentage - 40;
    riskScore += Math.min(Math.max(0, excessConcentration), 30);
  }

  const avgPnLPercent =
    holdings.reduce((sum, h) => sum + Math.abs(h.unrealisedPnLPercent), 0) / holdings.length;

  if (avgPnLPercent > 50) {
    riskScore += 20;
  } else if (avgPnLPercent > 25) {
    riskScore += 10;
  }

  return Math.min(Math.round(riskScore), 100);
}

/**
 * Get performance rating (Poor, Fair, Good, Excellent)
 */
export function getPerformanceRating(
  totalPnLPercent: number
): 'Poor' | 'Fair' | 'Good' | 'Excellent' {
  if (totalPnLPercent < -10) return 'Poor';
  if (totalPnLPercent < 0) return 'Fair';
  if (totalPnLPercent < 15) return 'Good';
  return 'Excellent';
}

export interface PortfolioInsight {
  type: 'success' | 'warning' | 'info' | 'error';
  title: string;
  message: string;
  priority: number;
}

export function generatePortfolioInsights(
  analytics: PortfolioAnalytics,
  summary: PortfolioSummary
): PortfolioInsight[] {
  const insights: PortfolioInsight[] = [];

  if (summary.missingPriceCount > 0) {
    insights.push({
      type: 'warning',
      title: 'Missing Live Quotes',
      message: `${summary.missingPriceCount} holding${summary.missingPriceCount === 1 ? '' : 's'} using buy price fallback. Tap Sync Prices to fetch latest market rates.`,
      priority: 10,
    });
  }

  if (analytics.concentrationRisk) {
    insights.push({
      type: 'warning',
      title: 'High Concentration Risk',
      message: analytics.concentrationRisk.message,
      priority: 9,
    });
  }

  if (analytics.topGainer && analytics.topGainer.pnlPercent > 10) {
    insights.push({
      type: 'success',
      title: 'Strong Performer',
      message: `${analytics.topGainer.symbol} is up ${analytics.topGainer.pnlPercent.toFixed(1)}%, contributing significantly to your portfolio gains.`,
      priority: 7,
    });
  }

  if (analytics.topLoser && analytics.topLoser.pnlPercent < -10) {
    insights.push({
      type: 'warning',
      title: 'Underperforming Stock',
      message: `${analytics.topLoser.symbol} is down ${Math.abs(analytics.topLoser.pnlPercent).toFixed(1)}%. Review your position.`,
      priority: 8,
    });
  }

  const rating = getPerformanceRating(summary.totalUnrealisedPnLPercent);
  if (rating === 'Excellent') {
    insights.push({
      type: 'success',
      title: 'Excellent Portfolio Performance',
      message: `Your portfolio is up ${summary.totalUnrealisedPnLPercent.toFixed(1)}%. Keep up the good work!`,
      priority: 6,
    });
  } else if (rating === 'Poor') {
    insights.push({
      type: 'error',
      title: 'Portfolio Needs Attention',
      message: `Your portfolio is down ${Math.abs(summary.totalUnrealisedPnLPercent).toFixed(1)}%. Consider reviewing your investments.`,
      priority: 9,
    });
  }

  if (summary.totalHoldings > 0 && summary.totalHoldings < 3) {
    insights.push({
      type: 'info',
      title: 'Limited Diversification',
      message: `You have only ${summary.totalHoldings} stock${summary.totalHoldings === 1 ? '' : 's'}. Consider diversifying to reduce risk.`,
      priority: 5,
    });
  }

  if (Math.abs(analytics.todayPnLPercent) > 5) {
    const direction = analytics.todayPnLPercent > 0 ? 'up' : 'down';
    insights.push({
      type: analytics.todayPnLPercent > 0 ? 'success' : 'warning',
      title: 'Significant Daily Movement',
      message: `Your portfolio is ${direction} ${Math.abs(analytics.todayPnLPercent).toFixed(1)}% today.`,
      priority: 7,
    });
  }

  return insights.sort((a, b) => b.priority - a.priority);
}

export function calculateSectorConcentration(
  holdings: Holding[],
  sectorMap?: Record<string, string>
): Record<string, number> {
  if (!sectorMap || holdings.length === 0) return {};

  const sectorValues: Record<string, number> = {};
  let totalValue = 0;

  for (const holding of holdings) {
    const sector = sectorMap[holding.symbol] || 'Unknown';
    sectorValues[sector] = (sectorValues[sector] || 0) + holding.currentValue;
    totalValue += holding.currentValue;
  }

  if (totalValue <= 0) return {};

  const sectorPercentages: Record<string, number> = {};
  for (const [sector, value] of Object.entries(sectorValues)) {
    sectorPercentages[sector] = roundToTwo((value / totalValue) * 100);
  }

  return sectorPercentages;
}

export const utils = {
  calculateTodayPnL,
  findTopGainer,
  findTopLoser,
  calculateDiversification,
  detectConcentrationRisk,
  roundToTwo,
};
