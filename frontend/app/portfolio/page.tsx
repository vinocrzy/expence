'use client';

import { useState, useCallback } from 'react';
import {
  TrendingUp,
  TrendingDown,
  Plus,
  RefreshCw,
  Search,
  Upload,
  AlertTriangle,
  PieChart,
  Trash2,
  Gift,
  Scissors,
  Coins,
  CheckCircle2,
  History,
  Briefcase,
} from 'lucide-react';
import Navbar from '../../components/Navbar';
import { useAuth } from '../../context/AuthContext';
import { useAccounts } from '../../hooks/useLocalData';
import { usePortfolio } from '../../hooks/usePortfolio';
import StockTransactionModal from '../../components/StockTransactionModal';
import BulkStockImport from '../../components/BulkStockImport';
import StockCard from '../../components/StockCard';
import PortfolioSummaryWidget from '../../components/PortfolioSummaryWidget';
import LoadingScreen from '../../components/ui/LoadingScreen';
import Select from '../../components/ui/Select';
import NativeHeader from '../../components/dashboard/NativeHeader';
import type { TransactionType } from '../../lib/portfolio/types';

type ActiveTab = 'holdings' | 'closed' | 'transactions';

function fmtINR(n: number, maxDecimals = 2): string {
  return Math.abs(n).toLocaleString('en-IN', {
    maximumFractionDigits: maxDecimals,
    minimumFractionDigits: maxDecimals > 0 && Math.abs(n) < 10000 ? 2 : 0,
  });
}

export default function PortfolioPage() {
  const { user, loading: authLoading } = useAuth();
  const { accounts, loading: accountsLoading } = useAccounts();

  const {
    transactions,
    holdings,
    closedPositions,
    summary,
    analytics,
    dashboardData,
    quotes,
    syncStatus,
    pricesLastUpdated,
    loading: portfolioLoading,
    error,
    syncPrices,
    deleteTransaction,
    refresh,
  } = usePortfolio();

  const [activeTab, setActiveTab] = useState<ActiveTab>('holdings');
  const [showTransactionModal, setShowTransactionModal] = useState(false);
  const [showBulkImport, setShowBulkImport] = useState(false);
  const [transactionType, setTransactionType] = useState<TransactionType>('BUY');
  const [syncing, setSyncing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'symbol' | 'value' | 'pnl' | 'day'>('value');
  const [filterProfit, setFilterProfit] = useState<'all' | 'profit' | 'loss'>('all');

  const loading = authLoading || accountsLoading || portfolioLoading;

  const handleSync = useCallback(async () => {
    setSyncing(true);
    try {
      await syncPrices(true);
    } catch (err) {
      console.error('Sync failed:', err);
    } finally {
      setSyncing(false);
    }
  }, [syncPrices]);

  const handleDeleteTxn = useCallback(
    async (id: string, symbol: string) => {
      if (!window.confirm(`Delete this ${symbol} transaction? FIFO holdings will recalculate.`)) {
        return;
      }
      try {
        await deleteTransaction(id);
      } catch (err) {
        console.error('Delete failed:', err);
      }
    },
    [deleteTransaction]
  );

  const openModal = (type: TransactionType) => {
    setTransactionType(type);
    setShowTransactionModal(true);
  };

  const filteredHoldings = holdings
    .filter((holding) => {
      if (
        searchQuery &&
        !holding.symbol.toLowerCase().includes(searchQuery.toLowerCase()) &&
        !(holding.name ?? '').toLowerCase().includes(searchQuery.toLowerCase())
      ) {
        return false;
      }
      if (filterProfit === 'profit' && holding.unrealisedPnL < 0) return false;
      if (filterProfit === 'loss' && holding.unrealisedPnL >= 0) return false;
      return true;
    })
    .sort((a, b) => {
      switch (sortBy) {
        case 'symbol':
          return a.symbol.localeCompare(b.symbol);
        case 'value':
          return b.currentValue - a.currentValue;
        case 'pnl':
          return b.unrealisedPnL - a.unrealisedPnL;
        case 'day':
          return b.dayPnL - a.dayPnL;
        default:
          return 0;
      }
    });

  if (loading) return <LoadingScreen />;

  if (!user) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center">
        <p className="text-white">Please log in to view your portfolio.</p>
      </div>
    );
  }

  const topGainer = analytics?.topGainer;
  const topLoser = analytics?.topLoser;
  const concentrationRisk = analytics?.concentrationRisk;
  const diversification = analytics?.diversification ?? [];
  const isMarketOpen = syncStatus?.isMarketOpen ?? false;
  const isStale = dashboardData.isStale;

  const renderTxnIcon = (type: TransactionType) => {
    switch (type) {
      case 'BUY':
      case 'RIGHTS':
        return <TrendingUp className="h-4 w-4 text-emerald-400" />;
      case 'SELL':
        return <TrendingDown className="h-4 w-4 text-rose-400" />;
      case 'BONUS':
        return <Gift className="h-4 w-4 text-purple-400" />;
      case 'SPLIT':
        return <Scissors className="h-4 w-4 text-cyan-400" />;
      case 'DIVIDEND':
        return <Coins className="h-4 w-4 text-amber-400" />;
    }
  };

  return (
    <div className="min-h-screen bg-black text-white font-sans pb-32 md:pb-8">
      <Navbar />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 md:py-6 space-y-4 md:space-y-5">
        <NativeHeader title="Portfolio" />

        {/* Desktop Header */}
        <div className="hidden md:flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold text-white flex items-center gap-3">
              <TrendingUp className="h-8 w-8 text-blue-400" />
              Stock Portfolio
            </h1>
            <p className="text-zinc-400 mt-1">
              FIFO holdings · NSE/BSE live rates · Realised P&amp;L, XIRR &amp; tax lots
            </p>
          </div>
          <button
            onClick={handleSync}
            disabled={syncing}
            className="flex items-center gap-2 px-4 py-2 bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 text-white rounded-2xl hover:bg-[#1c1c1e] transition active:scale-[0.98] disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? 'Syncing…' : 'Sync Prices'}
          </button>
        </div>

        {/* Error Banner */}
        {error && (
          <div className="bg-rose-500/10 border border-rose-500/25 rounded-2xl px-4 py-3 flex items-center gap-2 text-rose-400 text-sm">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {error}
          </div>
        )}

        {/* Mobile Sync Row */}
        <div className="flex md:hidden items-center justify-between bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-2xl px-4 py-3">
          <div className="flex items-center gap-2">
            <span
              className={`h-2 w-2 rounded-full ${
                isMarketOpen ? 'bg-emerald-400 animate-pulse' : 'bg-zinc-600'
              }`}
            />
            <span className="text-sm text-zinc-400">
              {isMarketOpen ? 'Market Open' : 'Market Closed'}
            </span>
            {isStale && (
              <span className="text-xs text-amber-400 flex items-center gap-1">
                <AlertTriangle className="h-3 w-3" />
                Stale
              </span>
            )}
          </div>
          <button
            onClick={handleSync}
            disabled={syncing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-white/10 bg-black/30 text-sm text-white active:scale-[0.98] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
            Sync
          </button>
        </div>

        {/* Action Buttons */}
        <div className="grid grid-cols-4 gap-2.5">
          <button
            onClick={() => openModal('BUY')}
            className="px-3 py-3 bg-gradient-to-br from-blue-500 to-purple-600 text-white rounded-2xl font-semibold transition active:scale-[0.98] flex items-center justify-center gap-1.5 text-sm"
          >
            <Plus className="h-4 w-4" />
            Buy
          </button>
          <button
            onClick={() => openModal('SELL')}
            className="px-3 py-3 bg-rose-500/20 border border-rose-500/30 text-rose-300 rounded-2xl font-semibold transition active:scale-[0.98] flex items-center justify-center gap-1.5 text-sm"
          >
            <TrendingDown className="h-4 w-4" />
            Sell
          </button>
          <button
            onClick={() => openModal('DIVIDEND')}
            className="px-3 py-3 bg-purple-500/15 border border-purple-500/30 text-purple-200 rounded-2xl font-semibold transition active:scale-[0.98] flex items-center justify-center gap-1.5 text-sm"
          >
            <Gift className="h-4 w-4" />
            <span className="hidden sm:inline">Action</span>
            <span className="sm:hidden">Act</span>
          </button>
          <button
            onClick={() => setShowBulkImport(true)}
            className="px-3 py-3 bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/10 text-white rounded-2xl font-semibold transition active:scale-[0.98] flex items-center justify-center gap-1.5 text-sm"
          >
            <Upload className="h-4 w-4" />
            <span className="hidden sm:inline">Import</span>
            <span className="sm:hidden">CSV</span>
          </button>
        </div>

        {/* Summary Widget */}
        {summary && (holdings.length > 0 || closedPositions.length > 0) && (
          <PortfolioSummaryWidget
            summary={summary}
            analytics={analytics}
            pricesLastUpdated={pricesLastUpdated}
            isMarketOpen={isMarketOpen}
            isStale={isStale}
            loading={portfolioLoading}
          />
        )}

        {/* Section Tabs */}
        {transactions.length > 0 && (
          <div className="flex gap-1.5 p-1 bg-[#1c1c1e]/80 border border-white/5 rounded-2xl">
            {(
              [
                { id: 'holdings', label: `Holdings (${holdings.length})`, icon: Briefcase },
                { id: 'closed', label: `Closed (${closedPositions.length})`, icon: CheckCircle2 },
                { id: 'transactions', label: `History (${transactions.length})`, icon: History },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex-1 py-2.5 px-3 rounded-xl text-xs md:text-sm font-semibold flex items-center justify-center gap-1.5 transition ${
                    active
                      ? 'bg-gradient-to-br from-blue-500 to-purple-600 text-white shadow'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>
        )}

        {/* ── TAB: HOLDINGS ───────────────────────────────────────────────── */}
        {activeTab === 'holdings' && (
          <>
            {concentrationRisk && (
              <div className="bg-amber-500/10 border border-amber-500/25 rounded-2xl px-4 py-3 flex items-start gap-3">
                <AlertTriangle className="h-5 w-5 text-amber-400 mt-0.5 shrink-0" />
                <div>
                  <p className="text-sm font-semibold text-amber-400">Concentration Risk</p>
                  <p className="text-xs text-zinc-400 mt-0.5">{concentrationRisk.message}</p>
                </div>
                <span className="ml-auto text-sm font-bold text-amber-400 font-mono shrink-0">
                  {concentrationRisk.percentage.toFixed(1)}%
                </span>
              </div>
            )}

            {(topGainer || topLoser) && (
              <div className="grid grid-cols-2 gap-3">
                {topGainer && (
                  <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-4">
                    <div className="flex items-center gap-1.5 mb-2">
                      <TrendingUp className="h-4 w-4 text-emerald-400" />
                      <h3 className="text-xs font-semibold text-emerald-400 uppercase tracking-wider">
                        Top Gainer
                      </h3>
                    </div>
                    <p className="text-base font-bold text-white mb-0.5">{topGainer.symbol}</p>
                    <p className="text-xl font-bold text-emerald-400 font-mono">
                      +{topGainer.pnlPercent.toFixed(2)}%
                    </p>
                    <p className="text-xs text-zinc-500 mt-0.5 font-mono">
                      +₹{fmtINR(topGainer.pnl, 0)}
                    </p>
                  </div>
                )}
                {topLoser && (
                  <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-4">
                    <div className="flex items-center gap-1.5 mb-2">
                      <TrendingDown className="h-4 w-4 text-rose-400" />
                      <h3 className="text-xs font-semibold text-rose-400 uppercase tracking-wider">
                        Top Loser
                      </h3>
                    </div>
                    <p className="text-base font-bold text-white mb-0.5">{topLoser.symbol}</p>
                    <p className="text-xl font-bold text-rose-400 font-mono">
                      {topLoser.pnlPercent.toFixed(2)}%
                    </p>
                    <p className="text-xs text-zinc-500 mt-0.5 font-mono">
                      {topLoser.pnl < 0 ? '-' : ''}₹{fmtINR(topLoser.pnl, 0)}
                    </p>
                  </div>
                )}
              </div>
            )}

            {diversification.length > 1 && (
              <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-4 md:p-5">
                <div className="flex items-center gap-2 mb-4">
                  <PieChart className="h-4 w-4 text-purple-400" />
                  <h3 className="text-sm font-semibold text-white">Allocation</h3>
                </div>
                <div className="space-y-2.5">
                  {diversification.slice(0, 6).map((item, idx) => {
                    const colors = [
                      'bg-blue-500',
                      'bg-purple-500',
                      'bg-emerald-500',
                      'bg-cyan-500',
                      'bg-orange-500',
                      'bg-rose-500',
                    ];
                    return (
                      <div key={`${item.exchange}_${item.symbol}`} className="flex items-center gap-3">
                        <span className="text-xs text-zinc-400 w-24 font-medium truncate shrink-0">
                          {item.symbol}
                        </span>
                        <div className="flex-1 h-2 bg-black/30 rounded-full overflow-hidden">
                          <div
                            className={`h-full ${colors[idx % colors.length]} rounded-full transition-all`}
                            style={{ width: `${Math.min(item.percentage, 100)}%` }}
                          />
                        </div>
                        <span className="text-xs text-zinc-400 font-mono w-12 text-right shrink-0">
                          {item.percentage.toFixed(1)}%
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {holdings.length > 0 && (
              <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-3 md:p-4 space-y-3">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-500" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search stocks or company names..."
                    className="w-full bg-black/30 border border-white/10 rounded-2xl pl-10 pr-4 py-3 text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Select
                    value={sortBy}
                    onChange={(val) => setSortBy(val as typeof sortBy)}
                    searchable={false}
                    options={[
                      { value: 'value', label: 'Sort by Value' },
                      { value: 'pnl', label: 'Sort by Overall P&L' },
                      { value: 'day', label: "Sort by Day's P&L" },
                      { value: 'symbol', label: 'Sort by Symbol' },
                    ]}
                    className="w-full bg-black/30 border border-white/10 rounded-2xl px-4 py-3 text-white focus:outline-none focus:ring-2 focus:ring-blue-500 text-sm"
                  />
                  <Select
                    value={filterProfit}
                    onChange={(val) => setFilterProfit(val as typeof filterProfit)}
                    searchable={false}
                    options={[
                      { value: 'all', label: 'All Holdings' },
                      { value: 'profit', label: 'Profit Only' },
                      { value: 'loss', label: 'Loss Only' },
                    ]}
                    className="w-full bg-black/30 border border-white/10 rounded-2xl px-4 py-3 text-white focus:outline-none focus:ring-2 focus:ring-blue-500 text-sm"
                  />
                </div>
              </div>
            )}

            {holdings.length === 0 ? (
              <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-10 text-center">
                <TrendingUp className="h-16 w-16 text-zinc-700 mx-auto mb-4" />
                <h3 className="text-xl font-semibold text-white mb-2">
                  No open holdings in your portfolio
                </h3>
                <p className="text-zinc-400 mb-6">
                  Add a BUY trade or import your broker CSV to track live P&amp;L
                </p>
                <button
                  onClick={() => openModal('BUY')}
                  className="px-6 py-3 bg-gradient-to-br from-blue-500 to-purple-600 text-white rounded-2xl font-semibold transition active:scale-[0.98] inline-flex items-center gap-2"
                >
                  <Plus className="h-5 w-5" />
                  Buy Your First Stock
                </button>
              </div>
            ) : filteredHoldings.length === 0 ? (
              <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-8 text-center">
                <p className="text-zinc-400">No stocks match your filters</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {filteredHoldings.map((holding) => {
                  const key = `${holding.exchange}_${holding.symbol}`;
                  const quote = quotes[key] ?? null;
                  return <StockCard key={key} holding={holding} quote={quote} />;
                })}
              </div>
            )}
          </>
        )}

        {/* ── TAB: CLOSED POSITIONS ───────────────────────────────────────── */}
        {activeTab === 'closed' && (
          <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-5 md:p-6">
            <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
              <h3 className="text-base font-semibold text-white">Realised / Closed Positions (FIFO)</h3>
              <div className="flex items-center gap-3 text-xs font-mono">
                <span className="text-zinc-400">
                  Gross:{' '}
                  <strong
                    className={
                      summary.totalRealisedPnL >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }
                  >
                    {summary.totalRealisedPnL >= 0 ? '+' : '-'}₹{fmtINR(summary.totalRealisedPnL)}
                  </strong>
                </span>
                <span className="text-zinc-400">
                  Net:{' '}
                  <strong
                    className={
                      summary.totalRealisedPnLNet >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }
                  >
                    {summary.totalRealisedPnLNet >= 0 ? '+' : '-'}₹
                    {fmtINR(summary.totalRealisedPnLNet)}
                  </strong>
                </span>
              </div>
            </div>

            {closedPositions.length === 0 ? (
              <p className="text-sm text-zinc-500 text-center py-8">
                No sell trades recorded yet.
              </p>
            ) : (
              <div className="space-y-2.5">
                {closedPositions.map((cp) => {
                  const netProfit = cp.realisedPnLNet >= 0;
                  return (
                    <div
                      key={cp.transactionId}
                      className="p-3.5 bg-black/25 border border-white/5 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-white text-sm">{cp.symbol}</span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/8 text-zinc-400">
                            {cp.exchange}
                          </span>
                          <span
                            className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${
                              cp.term === 'LTCG'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : cp.term === 'MIXED'
                                  ? 'bg-blue-500/20 text-blue-300'
                                  : 'bg-amber-500/20 text-amber-300'
                            }`}
                          >
                            {cp.term}
                          </span>
                          <span className="text-[11px] text-zinc-500 font-mono">{cp.sellDate}</span>
                        </div>
                        <p className="text-xs text-zinc-400 font-mono mt-1">
                          {cp.quantity} qty · Buy ₹{fmtINR(cp.avgBuyPrice)} → Sell ₹
                          {fmtINR(cp.sellPrice)} · Held {cp.avgHoldingDays}d
                        </p>
                        {cp.totalCharges > 0 && (
                          <p className="text-[11px] text-zinc-500 font-mono mt-0.5">
                            Charges ₹{fmtINR(cp.totalCharges)} (Buy ₹{fmtINR(cp.buyCharges)} + Sell
                            ₹{fmtINR(cp.sellCharges)})
                          </p>
                        )}
                      </div>

                      <div className="text-left sm:text-right font-mono shrink-0">
                        <p
                          className={`text-base font-bold ${
                            netProfit ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {netProfit ? '+' : '-'}₹{fmtINR(cp.realisedPnLNet)}
                        </p>
                        <p className="text-[11px] text-zinc-500">
                          Gross {cp.realisedPnL >= 0 ? '+' : '-'}₹{fmtINR(cp.realisedPnL)} (
                          {cp.realisedPnLPercent >= 0 ? '+' : ''}
                          {cp.realisedPnLPercent.toFixed(1)}%)
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ── TAB: TRANSACTIONS HISTORY ───────────────────────────────────── */}
        {activeTab === 'transactions' && (
          <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-5 md:p-6">
            <h3 className="text-base font-semibold text-white mb-4">
              Full Transaction &amp; Corporate Action Log
            </h3>
            <div className="space-y-2">
              {transactions.map((tx) => (
                <div
                  key={tx._id}
                  className="flex items-center justify-between gap-3 p-3 bg-black/25 border border-white/5 rounded-2xl"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-9 w-9 rounded-full bg-white/5 flex items-center justify-center shrink-0">
                      {renderTxnIcon(tx.type)}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p className="text-white font-semibold text-sm">{tx.symbol}</p>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/8 text-zinc-300 font-semibold">
                          {tx.type}
                        </span>
                        <span className="text-[10px] text-zinc-500">{tx.exchange}</span>
                      </div>
                      <p className="text-xs text-zinc-400 font-mono truncate">
                        {tx.type === 'BONUS' || tx.type === 'SPLIT'
                          ? `Ratio ${tx.ratioNumerator}:${tx.ratioDenominator}`
                          : tx.type === 'DIVIDEND'
                            ? tx.dividendAmount
                              ? `Total ₹${fmtINR(tx.dividendAmount)}`
                              : `₹${fmtINR(tx.price)} / share`
                            : `${tx.quantity} @ ₹${fmtINR(tx.price)}`}
                        {tx.charges && tx.charges > 0 ? ` · Chg ₹${fmtINR(tx.charges)}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <div className="text-right font-mono">
                      <p className="text-xs text-zinc-400">
                        {new Date(tx.date).toLocaleDateString('en-IN')}
                      </p>
                      {tx.type !== 'BONUS' && tx.type !== 'SPLIT' && (
                        <p className="text-xs text-white font-semibold">
                          ₹
                          {fmtINR(
                            tx.type === 'DIVIDEND' && tx.dividendAmount
                              ? tx.dividendAmount
                              : tx.quantity * tx.price,
                            0
                          )}
                        </p>
                      )}
                    </div>
                    <button
                      onClick={() => handleDeleteTxn(tx._id, tx.symbol)}
                      aria-label={`Delete ${tx.symbol} transaction`}
                      className="p-2 rounded-xl text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 transition"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>

      <StockTransactionModal
        isOpen={showTransactionModal}
        onClose={() => setShowTransactionModal(false)}
        onSuccess={() => {
          setShowTransactionModal(false);
          refresh();
        }}
        initialType={transactionType}
        accounts={accounts}
        holdings={holdings.map((h) => ({
          symbol: h.symbol,
          exchange: h.exchange,
          name: h.name,
          totalUnits: h.totalUnits,
          type: h.type,
        }))}
      />

      <BulkStockImport
        isOpen={showBulkImport}
        onClose={() => setShowBulkImport(false)}
        onSuccess={() => {
          setShowBulkImport(false);
          refresh();
        }}
      />
    </div>
  );
}
