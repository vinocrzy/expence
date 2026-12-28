'use client';

import { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import Navbar from '../../components/Navbar';
import { useAuth } from '../../context/AuthContext';
import { useAccounts, useTransactions, useCategories, useCreditCards, useLoans } from '../../hooks/useLocalData';
import { recurringService, getHouseholdId } from '../../lib/localdb-services';
import { 
  computeCashFlowSummary,
  computeTrends, 
  computeCategoryBreakdown
} from '../../lib/analytics';
import { 
  calculateAvailableBalance, 
  calculateTotalLiquidCash, 
  calculateTotalCreditCardDebt,
  calculateTotalLoanOutstanding,
  calculateTransactionTotal,
  calculateNetWorth 
} from '../../lib/financial-math';
import { Wallet, TrendingUp, TrendingDown, PiggyBank, BarChart2, ExternalLink } from 'lucide-react';
import { usePortfolio } from '../../hooks/usePortfolio';
import PortfolioSummaryWidget from '../../components/PortfolioSummaryWidget';

// Widgets
import StatCard from '../../components/dashboard/StatCard';
import CashFlowChart from '../../components/dashboard/CashFlowChart';
import MonthlyCategoryExpenseChart from '../../components/dashboard/MonthlyCategoryExpenseChart';
import RecentActivity from '../../components/dashboard/RecentActivity';
import TopCategories from '../../components/dashboard/TopCategories';
import FinancialHealth from '../../components/dashboard/FinancialHealth';
import BudgetWidget from '../../components/dashboard/BudgetWidget';
import { InsightsWidget } from '../../components/dashboard/InsightsWidget';
import TransactionModal from '../../components/TransactionModal';
import PiggyBankCard from '../../components/piggy/PiggyBankCard';

import LoadingScreen from '../../components/ui/LoadingScreen';

// Native Components
import { events, EVENTS } from '../../lib/events';
import NativeHeader from '../../components/dashboard/NativeHeader';
import StatsRow from '../../components/dashboard/StatsRow';
import FAB from '../../components/dashboard/FAB';

export default function DashboardPage() {
  const { user, loading: authLoading } = useAuth();
  const { transactions, loading: txLoading, updateTransaction } = useTransactions(); 
  const { accounts, loading: accLoading } = useAccounts();
  const { creditCards, loading: ccLoading } = useCreditCards();
  const { categories, loading: catLoading } = useCategories();
  const { loans, loading: loansLoading } = useLoans();

  // Portfolio data for dashboard widget
  const {
    summary: portfolioSummary,
    analytics: portfolioAnalytics,
    pricesLastUpdated,
    syncStatus,
    loading: portfolioLoading,
  } = usePortfolio();

  const [upcomingTxs, setUpcomingTxs] = useState<any[]>([]);

  // Transaction Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedTransaction, setSelectedTransaction] = useState<any>(null);
  const [showLiabilities, setShowLiabilities] = useState(false);

  const handleEditTransaction = (transaction: any) => {
      setSelectedTransaction(transaction);
      setIsModalOpen(true);
  };

  const handleUpdateTransaction = async (data: any) => {
      if (!selectedTransaction) return;
      await updateTransaction(selectedTransaction.id, data);
  };

  const handleTypeChange = async (id: string, type: 'INVESTMENT' | 'DEBT') => {
      try {
          await updateTransaction(id, { type });
      } catch (err) {
          console.error("Failed to update transaction type", err);
      }
  };

  // Load only upcoming recurring transactions asynchronously (everything else is derived instantaneously from hook state)
  useEffect(() => {
    let active = true;
    async function loadUpcoming() {
      if (authLoading) return;
      try {
        const householdId = await getHouseholdId();
        if (!householdId) return;
        const upcoming = await recurringService.getUpcoming(householdId, 14);
        if (active) setUpcomingTxs(upcoming);
      } catch (error) {
        console.error('Failed to load upcoming payments:', error);
      }
    }
    loadUpcoming();
    const unsub = events.on(EVENTS.TRANSACTIONS_CHANGED, loadUpcoming);
    return () => {
      active = false;
      unsub();
    };
  }, [authLoading]);

  // Last 30 days window for dashboard stats
  const { startOfTrend, endOfTrend } = useMemo(() => {
    const start = new Date();
    start.setDate(start.getDate() - 30);
    start.setHours(0, 0, 0, 0);
    const end = new Date();
    end.setHours(23, 59, 59, 999);
    return { startOfTrend: start, endOfTrend: end };
  }, []);

  const trendTransactions = useMemo(() => {
    return transactions.filter((t) => {
      const d = new Date(t.date);
      return d >= startOfTrend && d <= endOfTrend;
    });
  }, [transactions, startOfTrend, endOfTrend]);

  const activeAccounts = useMemo(
    () => accounts.filter((a) => !a.isArchived),
    [accounts]
  );

  const activeCards = useMemo(
    () => creditCards.filter((c) => !c.isArchived),
    [creditCards]
  );

  const cashFlow = useMemo(
    () => computeCashFlowSummary(trendTransactions, startOfTrend, endOfTrend),
    [trendTransactions, startOfTrend, endOfTrend]
  );

  const trendData = useMemo(
    () => computeTrends(trendTransactions, 'daily'),
    [trendTransactions]
  );

  const categoryBreakdown = useMemo(
    () => computeCategoryBreakdown(trendTransactions, categories, 'EXPENSE'),
    [trendTransactions, categories]
  );

  const investmentTotal = useMemo(
    () => transactions
      .filter((t) => t.type === 'INVESTMENT')
      .reduce((sum, t) => sum + t.amount, 0),
    [transactions]
  );

  const netWorth = useMemo(
    () => calculateNetWorth(activeAccounts, activeCards, loans, investmentTotal),
    [activeAccounts, activeCards, loans, investmentTotal]
  );

  const availableBalance = useMemo(
    () => calculateAvailableBalance(activeAccounts, activeCards),
    [activeAccounts, activeCards]
  );

  const totalLoanOutstanding = useMemo(
    () => calculateTotalLoanOutstanding(loans),
    [loans]
  );

  const debtTotal = useMemo(
    () => totalLoanOutstanding + calculateTotalCreditCardDebt(activeCards),
    [totalLoanOutstanding, activeCards]
  );

  // Prepare Account Map for Recent Activity
  const accountMap = useMemo(() => {
    const map: Record<string, any> = {};
    accounts.forEach(acc => map[acc.id] = acc);
    creditCards.forEach(cc => map[cc.id] = { ...cc, type: 'CREDIT_CARD' }); // Add CCs to map
    return map;
  }, [accounts, creditCards]);

  const isLoading = authLoading || txLoading || accLoading || ccLoading || catLoading || loansLoading;

  const sortedTransactions = transactions;

  return (
    <div className="min-h-screen bg-black text-white font-sans selection:bg-purple-500 selection:text-white pb-32 md:pb-8">
      <Navbar />
      
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        {/* Native Header */}
        <NativeHeader />

        {/* Swipeable Stats Row */}
        <StatsRow 
            netWorth={availableBalance} // Passing Available Balance here as requested
            totalIncome={cashFlow?.totalIncome || 0}
            totalExpense={cashFlow?.totalExpense || 0}
            savingsRate={cashFlow?.savingsRate || 0}
            loading={isLoading}
        />

        {/* Financial Overview Section (Assets vs Liabilities) */}
        <div className="bg-[#1c1c1e]/80 backdrop-blur-xl p-1 rounded-2xl flex items-center justify-between border border-white/5 mb-4 relative overflow-hidden">
             {/* Toggle */}
             <div className="grid grid-cols-2 w-full p-1 gap-1 bg-black/20 rounded-xl">
                <button 
                    onClick={() => setShowLiabilities(false)}
                    className={`py-2 px-4 rounded-lg text-xs font-bold transition-all ${!showLiabilities ? 'bg-gray-700 text-white shadow-lg' : 'text-gray-500 hover:text-gray-300'}`}
                >
                    Assets & Savings
                </button>
                <button 
                    onClick={() => setShowLiabilities(true)}
                    className={`py-2 px-4 rounded-lg text-xs font-bold transition-all ${showLiabilities ? 'bg-red-900/40 text-red-200 shadow-lg' : 'text-gray-500 hover:text-gray-300'}`}
                >
                    Liabilities
                </button>
             </div>
        </div>

        <div className="mb-6">
            {!showLiabilities ? (
                <div className="glass-panel p-5 rounded-3xl flex items-center justify-between relative overflow-hidden animate-in fade-in slide-in-from-bottom-2 duration-500">
                    <div className="relative z-10 space-y-1">
                        <p className="text-gray-400 text-xs font-medium uppercase tracking-wider">Total Assets</p>
                        <h3 className="text-2xl font-bold text-white tabular-nums tracking-tight">
                          ₹{(investmentTotal + (portfolioSummary?.totalCurrentValue ?? 0)).toLocaleString()}
                        </h3>
                        <p className="text-emerald-400 text-xs flex items-center gap-2">
                            <TrendingUp className="w-3 h-3" /> 
                            <span>Investments & Savings</span>
                            {(portfolioSummary?.totalCurrentValue ?? 0) > 0 && (
                              <span className="text-purple-400">· Portfolio ₹{portfolioSummary!.totalCurrentValue.toLocaleString()}</span>
                            )}
                        </p>
                    </div>
                    <div className="p-4 bg-emerald-500/10 rounded-full text-emerald-400 relative z-10">
                        <PiggyBank className="w-6 h-6" />
                    </div>
                    <div className="absolute -bottom-8 -right-8 w-32 h-32 bg-emerald-500/10 rounded-full blur-2xl" />
                </div>
            ) : (
                <div className="glass-panel p-5 rounded-3xl flex items-center justify-between relative overflow-hidden animate-in fade-in slide-in-from-bottom-2 duration-500 border-l-4 border-red-500/50">
                     <div className="relative z-10 space-y-1">
                        <p className="text-red-300/80 text-xs font-medium uppercase tracking-wider">Total Liability</p>
                        <h3 className="text-2xl font-bold text-white tabular-nums tracking-tight">₹{debtTotal.toLocaleString()}</h3>
                         <p className="text-red-400 text-xs flex items-center gap-1">
                            <TrendingDown className="w-3 h-3" /> 
                            <span>Loans & Credit Cards</span>
                        </p>
                    </div>
                    <div className="p-4 bg-red-500/10 rounded-full text-red-400 relative z-10">
                        <TrendingDown className="w-6 h-6" />
                    </div>
                    <div className="absolute -bottom-8 -right-8 w-32 h-32 bg-red-500/10 rounded-full blur-2xl" />
                </div>
            )}
        </div>

        {/* Hidden: Traditional Stats Grid 
           We keep this logic available if needed, but UI is replaced by StatsRow 
        */}

        {/* Main Content Grid */}
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 md:gap-6 mb-8">
            {/* Left Column: Charts */}
            <div className="xl:col-span-2 space-y-4 md:space-y-6">
                <CashFlowChart data={trendData} loading={isLoading} />
                <MonthlyCategoryExpenseChart
                    transactions={transactions}
                    categories={categories}
                    loading={isLoading}
                />
                <RecentActivity 
                    transactions={sortedTransactions}
                    accountMap={accountMap}
                    categories={categories}
                    onEdit={handleEditTransaction}
                    onTypeChange={handleTypeChange}
                    loading={isLoading}
                />
            </div>
            
            {/* Right Column: Insights */}
            <div className="space-y-4 md:space-y-6">
                <PiggyBankCard />
                <InsightsWidget />

                {/* Portfolio Summary Widget */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between px-1">
                    <span className="text-xs font-bold text-gray-500 uppercase tracking-wider flex items-center gap-1.5">
                      <BarChart2 className="w-3 h-3 text-purple-400" /> Portfolio
                    </span>
                    <Link href="/portfolio" className="text-xs text-purple-400 hover:text-purple-300 flex items-center gap-1">
                      View All <ExternalLink className="w-3 h-3" />
                    </Link>
                  </div>
                  <PortfolioSummaryWidget
                    summary={portfolioSummary}
                    analytics={portfolioAnalytics}
                    pricesLastUpdated={pricesLastUpdated}
                    isMarketOpen={syncStatus?.isMarketOpen}
                    isStale={syncStatus?.isStale}
                    loading={portfolioLoading}
                  />
                </div>

                {/* Upcoming Payments Widget */}
                {upcomingTxs.length > 0 && !isLoading && (
                    <div className="glass-panel p-5 rounded-3xl border border-white/5 space-y-4 bg-[#1c1c1e]">
                        <div className="flex justify-between items-center">
                            <h3 className="font-bold text-white text-lg">Upcoming Payments</h3>
                            <Link href="/recurring" className="text-xs text-blue-400 hover:text-blue-300">See All</Link>
                        </div>
                        <div className="space-y-3">
                            {upcomingTxs.slice(0, 3).map((tx: any) => (
                                <div key={tx.id} className="flex items-center justify-between p-3 bg-black/20 rounded-xl">
                                    <div className="flex items-center gap-3">
                                        <div className="w-10 h-10 rounded-full bg-white/5 flex items-center justify-center text-lg text-white">
                                            {tx.name[0]}
                                        </div>
                                        <div>
                                            <p className="font-medium text-white text-sm">{tx.name}</p>
                                            <p className="text-xs text-gray-400">Due {new Date(tx.nextDueDate).toLocaleDateString()}</p>
                                        </div>
                                    </div>
                                    <span className="font-bold text-white text-sm">₹{tx.amount}</span>
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                <BudgetWidget />
                <FinancialHealth 
                    savingsRate={cashFlow?.savingsRate || 0}
                    netWorth={netWorth}
                    loading={isLoading}
                />
                <TopCategories 
                    categories={categoryBreakdown} 
                    loading={isLoading}
                />
            </div>
        </div>

        <FAB />

        <TransactionModal
            isOpen={isModalOpen}
            onClose={() => { setIsModalOpen(false); setSelectedTransaction(null); }}
            initialData={selectedTransaction}
            accounts={accounts}
            onSubmit={handleUpdateTransaction}
        />
      </main>
    </div>
  );
}
