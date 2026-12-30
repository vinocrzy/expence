'use client';

import {
  TrendingUp,
  TrendingDown,
  Wallet,
  PieChart,
  Target,
  Zap,
  Clock,
  AlertTriangle,
  Receipt,
  Coins,
  CheckCircle2,
  Percent,
} from 'lucide-react';
import type { PortfolioSummary, PortfolioAnalytics } from '../lib/portfolio/types';
import { formatDistanceToNow } from 'date-fns';

interface PortfolioSummaryWidgetProps {
  summary: PortfolioSummary;
  analytics?: PortfolioAnalytics | null;
  pricesLastUpdated?: string | null;
  isMarketOpen?: boolean;
  isStale?: boolean;
  loading?: boolean;
}

function formatINR(value: number, maxDecimals = 0): string {
  return Math.abs(value).toLocaleString('en-IN', {
    maximumFractionDigits: maxDecimals,
    minimumFractionDigits: maxDecimals > 0 ? Math.min(2, maxDecimals) : 0,
  });
}

export default function PortfolioSummaryWidget({
  summary,
  analytics,
  pricesLastUpdated,
  isMarketOpen = false,
  isStale = false,
  loading = false,
}: PortfolioSummaryWidgetProps) {
  if (loading) {
    return (
      <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-5 md:p-6">
        <div className="animate-pulse space-y-4">
          <div className="h-6 bg-zinc-700/60 rounded w-1/2" />
          <div className="h-10 bg-zinc-700/60 rounded w-3/4" />
          <div className="grid grid-cols-2 gap-4">
            <div className="h-20 bg-zinc-700/60 rounded-2xl" />
            <div className="h-20 bg-zinc-700/60 rounded-2xl" />
          </div>
        </div>
      </div>
    );
  }

  const {
    totalInvestment,
    totalChargesPaid,
    totalCurrentValue,
    totalUnrealisedPnL,
    totalUnrealisedPnLPercent,
    netUnrealisedPnL,
    totalRealisedPnLNet,
    totalDividends,
    portfolioXirr,
    missingPriceCount,
    totalHoldings,
  } = summary;

  const isProfit = totalUnrealisedPnL >= 0;
  const todayPnL = analytics?.todayPnL ?? summary.totalDayPnL ?? 0;
  const todayPnLPercent = analytics?.todayPnLPercent ?? summary.totalDayPnLPercent ?? 0;
  const isTodayProfit = todayPnL >= 0;
  const isRealisedProfit = totalRealisedPnLNet >= 0;

  const lastUpdatedLabel = pricesLastUpdated
    ? formatDistanceToNow(new Date(pricesLastUpdated), { addSuffix: true })
    : null;

  return (
    <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-5 md:p-6 shadow-2xl space-y-4">
      {/* Market Status Bar */}
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ${
              isMarketOpen
                ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/25'
                : 'bg-zinc-700/50 text-zinc-400 border border-white/5'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                isMarketOpen ? 'bg-emerald-400 animate-pulse' : 'bg-zinc-500'
              }`}
            />
            {isMarketOpen ? 'Market Open' : 'Market Closed'}
          </span>
          {isStale && (
            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium bg-amber-500/15 text-amber-400 border border-amber-500/25">
              <AlertTriangle className="h-3 w-3" />
              Stale
            </span>
          )}
          {missingPriceCount > 0 && (
            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium bg-orange-500/15 text-orange-300 border border-orange-500/25">
              <AlertTriangle className="h-3 w-3" />
              {missingPriceCount} fallback {missingPriceCount === 1 ? 'rate' : 'rates'}
            </span>
          )}
        </div>
        {lastUpdatedLabel && (
          <div className="flex items-center gap-1 text-xs text-zinc-500">
            <Clock className="h-3 w-3" />
            <span>{lastUpdatedLabel}</span>
          </div>
        )}
      </div>

      {/* Portfolio Value Header */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-wider font-bold text-zinc-500 mb-1">
            Portfolio Value
          </p>
          <p className="text-3xl md:text-4xl font-bold text-white font-mono">
            ₹{formatINR(totalCurrentValue, 2)}
          </p>
          {portfolioXirr !== null && (
            <div className="inline-flex items-center gap-1 mt-1.5 px-2 py-0.5 rounded-lg bg-blue-500/15 border border-blue-500/25 text-xs font-semibold text-blue-300 font-mono">
              <Percent className="h-3 w-3" />
              XIRR {portfolioXirr >= 0 ? '+' : ''}
              {portfolioXirr.toFixed(2)}%
            </div>
          )}
        </div>
        <div className="bg-black/30 border border-white/10 p-3 rounded-2xl shrink-0">
          <Wallet className="h-6 w-6 text-blue-400" />
        </div>
      </div>

      {/* P&L Row — Overall Unrealised + Today (vs Prev Close) */}
      <div className="grid grid-cols-2 gap-3">
        <div
          className={`rounded-2xl p-3.5 ${
            isProfit
              ? 'bg-emerald-500/10 border border-emerald-500/25'
              : 'bg-rose-500/10 border border-rose-500/25'
          }`}
        >
          <p className="text-xs text-zinc-400 mb-1">Unrealised P&L</p>
          <div className="flex items-center gap-1.5 mb-0.5">
            {isProfit ? (
              <TrendingUp className="h-4 w-4 text-emerald-400 shrink-0" />
            ) : (
              <TrendingDown className="h-4 w-4 text-rose-400 shrink-0" />
            )}
            <span
              className={`text-base font-bold font-mono truncate ${
                isProfit ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {isProfit ? '+' : '-'}₹{formatINR(totalUnrealisedPnL)}
            </span>
          </div>
          <p className={`text-xs font-semibold ${isProfit ? 'text-emerald-400' : 'text-rose-400'}`}>
            {isProfit ? '+' : ''}
            {totalUnrealisedPnLPercent.toFixed(2)}%
          </p>
          {Math.abs(totalUnrealisedPnL - netUnrealisedPnL) > 0.5 && (
            <p className="text-[10px] text-zinc-500 mt-1 font-mono">
              Net: {netUnrealisedPnL >= 0 ? '+' : '-'}₹{formatINR(netUnrealisedPnL)}
            </p>
          )}
        </div>

        <div
          className={`rounded-2xl p-3.5 ${
            isTodayProfit
              ? 'bg-cyan-500/10 border border-cyan-500/25'
              : 'bg-rose-500/10 border border-rose-500/25'
          }`}
        >
          <div className="flex items-center gap-1 mb-1">
            <Zap className="h-3 w-3 text-zinc-400" />
            <p className="text-xs text-zinc-400">Day&apos;s P&L</p>
          </div>
          <div className="flex items-center gap-1.5 mb-0.5">
            {isTodayProfit ? (
              <TrendingUp className="h-4 w-4 text-cyan-400 shrink-0" />
            ) : (
              <TrendingDown className="h-4 w-4 text-rose-400 shrink-0" />
            )}
            <span
              className={`text-base font-bold font-mono truncate ${
                isTodayProfit ? 'text-cyan-400' : 'text-rose-400'
              }`}
            >
              {isTodayProfit ? '+' : '-'}₹{formatINR(todayPnL)}
            </span>
          </div>
          <p className={`text-xs font-semibold ${isTodayProfit ? 'text-cyan-400' : 'text-rose-400'}`}>
            {isTodayProfit ? '+' : ''}
            {todayPnLPercent.toFixed(2)}%
          </p>
          <p className="text-[10px] text-zinc-500 mt-1">vs Prev. Close</p>
        </div>
      </div>

      {/* Stats Grid — Invested, Holdings, Realised, Charges/Dividends */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-black/25 rounded-2xl p-3 border border-white/5">
          <div className="flex items-center gap-1.5 mb-1">
            <Target className="h-3.5 w-3.5 text-blue-400" />
            <p className="text-[11px] text-zinc-400">Invested (FIFO)</p>
          </div>
          <p className="text-sm md:text-base font-semibold text-white font-mono">
            ₹{formatINR(totalInvestment)}
          </p>
        </div>

        <div className="bg-black/25 rounded-2xl p-3 border border-white/5">
          <div className="flex items-center gap-1.5 mb-1">
            <CheckCircle2
              className={`h-3.5 w-3.5 ${isRealisedProfit ? 'text-emerald-400' : 'text-rose-400'}`}
            />
            <p className="text-[11px] text-zinc-400">Realised (Net)</p>
          </div>
          <p
            className={`text-sm md:text-base font-semibold font-mono ${
              totalRealisedPnLNet === 0
                ? 'text-zinc-300'
                : isRealisedProfit
                  ? 'text-emerald-400'
                  : 'text-rose-400'
            }`}
          >
            {totalRealisedPnLNet > 0 ? '+' : totalRealisedPnLNet < 0 ? '-' : ''}₹
            {formatINR(totalRealisedPnLNet)}
          </p>
        </div>

        <div className="bg-black/25 rounded-2xl p-3 border border-white/5">
          <div className="flex items-center gap-1.5 mb-1">
            <Receipt className="h-3.5 w-3.5 text-amber-400" />
            <p className="text-[11px] text-zinc-400">Total Charges</p>
          </div>
          <p className="text-sm md:text-base font-semibold text-zinc-200 font-mono">
            ₹{formatINR(totalChargesPaid, 2)}
          </p>
        </div>

        <div className="bg-black/25 rounded-2xl p-3 border border-white/5">
          <div className="flex items-center gap-1.5 mb-1">
            {totalDividends > 0 ? (
              <Coins className="h-3.5 w-3.5 text-purple-400" />
            ) : (
              <PieChart className="h-3.5 w-3.5 text-purple-400" />
            )}
            <p className="text-[11px] text-zinc-400">
              {totalDividends > 0 ? 'Dividends' : 'Holdings'}
            </p>
          </div>
          <p className="text-sm md:text-base font-semibold text-white font-mono">
            {totalDividends > 0
              ? `₹${formatINR(totalDividends)}`
              : `${totalHoldings} ${totalHoldings === 1 ? 'Stock' : 'Stocks'}`}
          </p>
        </div>
      </div>
    </div>
  );
}
