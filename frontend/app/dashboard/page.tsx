'use client';

import { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import Navbar from '../../components/Navbar';
import { useAuth } from '../../context/AuthContext';
import {
  useAccounts,
  useTransactions,
  useCategories,
  useCreditCards,
  useLoans,
  usePiggyBank,
} from '../../hooks/useLocalData';
import { recurringService, getHouseholdId } from '../../lib/localdb-services';
import { calendarDaysBetween, getEffectiveAmount } from '../../lib/subscription-engine';
import { getBrandColor, getBrandMonogram } from '../../lib/subscription-catalog';
import {
  computeCashFlowSummary,
  computePiggyNetFlow,
  computeTrends,
  computeCategoryBreakdown,
} from '../../lib/analytics';
import {
  calculateAvailableBalance,
  calculateTotalLiquidCash,
  calculateTotalCreditCardDebt,
  calculateTotalLoanOutstanding,
  calculateNetWorth,
} from '../../lib/financial-math';
import {
  ArrowRight,
  ArrowRightLeft,
  BarChart2,
  ClipboardCheck,
  CreditCard,
  FileDown,
  Landmark,
  RefreshCw,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { motion } from 'framer-motion';
import { fadeInUp, staggerContainer } from '../../lib/motion';

// Widgets
import CashFlowChart from '../../components/dashboard/CashFlowChart';
import MoneyAllocationBar from '../../components/dashboard/MoneyAllocationBar';
import RecentActivity from '../../components/dashboard/RecentActivity';
import TopCategories from '../../components/dashboard/TopCategories';
import BudgetWidget from '../../components/dashboard/BudgetWidget';
import PantryWidget from '../../components/dashboard/PantryWidget';
import TransactionModal from '../../components/TransactionModal';
import PiggyBankCard from '../../components/piggy/PiggyBankCard';

// Native Components
import { events, EVENTS } from '../../lib/events';
import NativeHeader from '../../components/dashboard/NativeHeader';
import StatsRow from '../../components/dashboard/StatsRow';

const fmtINR = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

export default function DashboardPage() {
  const { user, loading: authLoading } = useAuth();
  const { transactions, loading: txLoading, updateTransaction } = useTransactions();
  const { accounts, loading: accLoading } = useAccounts();
  const { creditCards, loading: ccLoading } = useCreditCards();
  const { categories, loading: catLoading } = useCategories();
  const { loans, loading: loansLoading } = useLoans();
  const { piggy } = usePiggyBank();

  const [upcomingTxs, setUpcomingTxs] = useState<any[]>([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedTransaction, setSelectedTransaction] = useState<any>(null);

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
      console.error('Failed to update transaction type', err);
    }
  };

  useEffect(() => {
    let active = true;
    async function loadUpcoming() {
      if (authLoading) return;
      try {
        const householdId = await getHouseholdId();
        if (!householdId) return;
        const upcoming = await recurringService.getUpcoming(householdId, 14, {
          includeOverdue: true,
        });
        if (active) setUpcomingTxs(upcoming);
      } catch (error) {
        console.error('Failed to load upcoming payments:', error);
      }
    }
    loadUpcoming();
    const unsubs = [
      events.on(EVENTS.RECURRING_CHANGED, loadUpcoming),
      events.on(EVENTS.ACCOUNTS_CHANGED, loadUpcoming),
      events.on(EVENTS.CREDIT_CARDS_CHANGED, loadUpcoming),
      events.on(EVENTS.SETTINGS_CHANGED, loadUpcoming),
    ];
    return () => {
      active = false;
      unsubs.forEach((fn) => fn());
    };
  }, [authLoading]);

  // Last 30 days window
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

  const activeLoans = useMemo(
    () => loans.filter((l) => !l.isArchived && l.status !== 'CLOSED'),
    [loans]
  );

  const creditCardIds = useMemo(
    () => new Set(creditCards.map((c) => c.id)),
    [creditCards]
  );

  const cashFlow = useMemo(
    () => computeCashFlowSummary(trendTransactions, startOfTrend, endOfTrend, creditCardIds),
    [trendTransactions, startOfTrend, endOfTrend, creditCardIds]
  );

  const piggySaved30D = useMemo(
    () => computePiggyNetFlow(trendTransactions, piggy?.id),
    [trendTransactions, piggy?.id]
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
    () =>
      transactions
        .filter((t) => t.type === 'INVESTMENT')
        .reduce((sum, t) => sum + t.amount, 0),
    [transactions]
  );

  const liquidCash = useMemo(
    () => calculateTotalLiquidCash(activeAccounts),
    [activeAccounts]
  );

  const creditCardDebt = useMemo(
    () => calculateTotalCreditCardDebt(activeCards),
    [activeCards]
  );

  const totalLoanOutstanding = useMemo(
    () => calculateTotalLoanOutstanding(loans),
    [loans]
  );

  const availableBalance = useMemo(
    () => calculateAvailableBalance(activeAccounts, activeCards),
    [activeAccounts, activeCards]
  );

  const netWorth = useMemo(
    () => calculateNetWorth(activeAccounts, activeCards, loans, investmentTotal),
    [activeAccounts, activeCards, loans, investmentTotal]
  );

  const accountMap = useMemo(() => {
    const map: Record<string, any> = {};
    accounts.forEach((acc) => (map[acc.id] = acc));
    creditCards.forEach((cc) => (map[cc.id] = { ...cc, type: 'CREDIT_CARD' }));
    return map;
  }, [accounts, creditCards]);

  const isLoading =
    authLoading || txLoading || accLoading || ccLoading || catLoading || loansLoading;

  const greeting = useMemo(() => {
    const h = new Date().getHours();
    if (h < 12) return 'Good morning';
    if (h < 18) return 'Good afternoon';
    return 'Good evening';
  }, []);

  return (
    <div className="min-h-screen bg-black text-white font-sans selection:bg-purple-500 selection:text-white pb-32 md:pb-10 relative overflow-x-clip">
      <div className="pointer-events-none fixed inset-x-0 top-0 h-72 bg-gradient-to-b from-blue-600/[0.06] via-purple-600/[0.03] to-transparent" />
      <Navbar />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-5 md:pt-6 relative z-10">
        {/* Mobile Native Header */}
        <NativeHeader />

        {/* Desktop Clean Greeting + Priority Shortcuts */}
        <div className="hidden md:flex items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold text-white tracking-tight">
              {greeting}
              {user?.name ? `, ${user.name.split(' ')[0]}` : ''}
            </h1>
            <p className="text-sm text-gray-400 mt-1">
              {new Date().toLocaleDateString('en-IN', {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
              })}{' '}
              · Your financial snapshot
            </p>
          </div>
          <div className="flex items-center gap-2">
            {[
              { href: '/daily', label: 'Daily Tally', icon: ClipboardCheck },
              { href: '/transactions', label: 'Transactions', icon: ArrowRightLeft },
              { href: '/finances', label: 'My Finance', icon: Wallet },
              { href: '/loans', label: 'Loans', icon: Landmark },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-2xl bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 hover:border-white/15 hover:bg-white/10 text-xs font-semibold text-gray-200 transition-all"
                >
                  <Icon className="w-3.5 h-3.5 text-blue-400" />
                  {item.label}
                </Link>
              );
            })}
          </div>
        </div>

        {/* Hero KPI Row (Responsive 4-column grid) */}
        <StatsRow
          availableBalance={availableBalance}
          netWorth={netWorth}
          totalIncome={cashFlow?.totalIncome || 0}
          totalExpense={cashFlow?.totalExpense || 0}
          totalInvestment={cashFlow?.totalInvestment || 0}
          totalDebt={cashFlow?.totalDebt || 0}
          freeCashFlow={cashFlow?.freeCashFlow || 0}
          cashSavingsRate={cashFlow?.cashSavingsRate || 0}
          investmentRate={cashFlow?.investmentRate || 0}
          savingsRate={cashFlow?.realSavingsRate || 0}
          piggySaved={piggySaved30D}
          loading={isLoading}
        />

        {/* 4-Slice Income Allocation (Living · Debt · Invested · Cash Saved / Piggy Bank) */}
        {!isLoading && (cashFlow?.totalIncome > 0 || cashFlow?.totalOutflow > 0) && (
          <MoneyAllocationBar
            income={cashFlow.totalIncome}
            expense={cashFlow.totalExpense}
            debt={cashFlow.totalDebt}
            investment={cashFlow.totalInvestment}
            piggySaved={piggySaved30D}
            creditCardPayments={cashFlow.creditCardPayments}
            title="30-Day Money Allocation"
            subtitle="Income split into Living Expenses, Debt Repayments, Investments, Piggy Bank & Free Cash"
            compact
          />
        )}

        {/* Main 2-Column Cockpit Grid */}
        <motion.div
          variants={staggerContainer}
          initial="initial"
          animate="animate"
          className="grid grid-cols-1 xl:grid-cols-12 gap-5"
        >
          {/* ── LEFT: Priority Daily View ─────────────────────────────── */}
          <div className="xl:col-span-8 space-y-5">
            {/* My Finance Snapshot (Accounts · Credit Cards · Loans at a glance) */}
            <motion.div
              variants={fadeInUp}
              className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-5 shadow-2xl"
            >
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-base font-bold text-white">My Finance</h2>
                  <p className="text-xs text-gray-500">
                    Balances & liabilities at a glance
                  </p>
                </div>
                <Link
                  href="/finances"
                  className="text-xs font-semibold text-blue-400 hover:text-blue-300 flex items-center gap-1 transition-colors"
                >
                  Overview <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Link
                  href="/accounts"
                  className="p-4 rounded-2xl bg-white/[0.03] hover:bg-white/[0.06] border border-white/5 transition-all active:scale-[0.98] group"
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                      Accounts
                    </span>
                    <Wallet className="w-4 h-4 text-emerald-400" />
                  </div>
                  <p className="text-lg font-bold font-mono tabular-nums text-white">
                    {fmtINR(liquidCash)}
                  </p>
                  <p className="text-[11px] text-gray-500 mt-1">
                    {activeAccounts.length} active account
                    {activeAccounts.length === 1 ? '' : 's'}
                  </p>
                </Link>

                <Link
                  href="/credit-cards"
                  className="p-4 rounded-2xl bg-white/[0.03] hover:bg-white/[0.06] border border-white/5 transition-all active:scale-[0.98] group"
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                      Credit Cards
                    </span>
                    <CreditCard className="w-4 h-4 text-amber-400" />
                  </div>
                  <p className="text-lg font-bold font-mono tabular-nums text-white">
                    {fmtINR(creditCardDebt)}
                  </p>
                  <p className="text-[11px] text-gray-500 mt-1">
                    {activeCards.length} card{activeCards.length === 1 ? '' : 's'} · due balance
                  </p>
                </Link>

                <Link
                  href="/loans"
                  className="p-4 rounded-2xl bg-white/[0.03] hover:bg-white/[0.06] border border-white/5 transition-all active:scale-[0.98] group"
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                      Loans
                    </span>
                    <Landmark className="w-4 h-4 text-purple-400" />
                  </div>
                  <p className="text-lg font-bold font-mono tabular-nums text-white">
                    {fmtINR(totalLoanOutstanding)}
                  </p>
                  <p className="text-[11px] text-gray-500 mt-1">
                    {activeLoans.length} active loan{activeLoans.length === 1 ? '' : 's'}
                  </p>
                </Link>
              </div>
            </motion.div>

            {/* Cash Flow (Last 30 Days) */}
            <motion.div variants={fadeInUp}>
              <CashFlowChart data={trendData} loading={isLoading} />
            </motion.div>

            {/* Recent Activity (5 Latest) */}
            <motion.div variants={fadeInUp}>
              <RecentActivity
                transactions={transactions}
                accountMap={accountMap}
                categories={categories}
                onEdit={handleEditTransaction}
                onTypeChange={handleTypeChange}
                loading={isLoading}
              />
            </motion.div>
          </div>

          {/* ── RIGHT: Daily Companions & Quick Peek ──────────────────── */}
          <div className="xl:col-span-4 space-y-5">
            {/* Daily Tally Action Card */}
            <motion.div variants={fadeInUp}>
              <Link
                href="/daily"
                className="block bg-[#1c1c1e]/80 backdrop-blur-xl border border-blue-500/20 hover:border-blue-500/40 rounded-3xl p-5 shadow-2xl transition-all active:scale-[0.99] relative overflow-hidden group"
              >
                <div className="absolute -top-12 -right-12 w-32 h-32 bg-blue-500/15 rounded-full blur-2xl pointer-events-none" />
                <div className="relative z-10 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center text-white shrink-0 shadow-lg shadow-blue-900/30">
                      <ClipboardCheck className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-white">Daily Tally</h3>
                      <p className="text-xs text-gray-400 mt-0.5 truncate">
                        Reconcile today&apos;s balances & spend
                      </p>
                    </div>
                  </div>
                  <ArrowRight className="w-5 h-5 text-blue-400 group-hover:translate-x-0.5 transition-transform shrink-0" />
                </div>
              </Link>
            </motion.div>

            {/* Upcoming & Overdue Subscriptions / Bills */}
            {upcomingTxs.length > 0 && !isLoading && (
              <motion.div
                variants={fadeInUp}
                className="bg-[#1c1c1e]/80 backdrop-blur-xl p-5 rounded-3xl border border-white/5 shadow-2xl space-y-3"
              >
                <div className="flex justify-between items-center">
                  <h3 className="font-bold text-white text-base flex items-center gap-2">
                    <RefreshCw className="w-4 h-4 text-emerald-400" />
                    Renewals & Bills
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
                      {upcomingTxs.length}
                    </span>
                  </h3>
                  <Link
                    href="/recurring"
                    className="text-xs font-semibold text-blue-400 hover:text-blue-300"
                  >
                    See all
                  </Link>
                </div>
                <div className="divide-y divide-white/5">
                  {upcomingTxs.slice(0, 4).map((tx: any) => {
                    const targetIso =
                      tx.status === 'TRIAL' && tx.trialEndsAt
                        ? tx.trialEndsAt
                        : tx.nextDueDate;
                    const days = calendarDaysBetween(new Date(), new Date(targetIso));
                    const isOverdue = days < 0;
                    const isToday = days === 0;
                    const statusLabel = isOverdue
                      ? `Overdue ${Math.abs(days)}d`
                      : isToday
                        ? 'Due Today'
                        : tx.status === 'TRIAL'
                          ? `Trial ends in ${days}d`
                          : days === 1
                            ? 'Due Tomorrow'
                            : `Due ${new Date(targetIso).toLocaleDateString('en-IN', {
                                day: 'numeric',
                                month: 'short',
                              })}`;
                    return (
                      <div
                        key={tx.id}
                        className="flex items-center justify-between gap-3 py-2.5 first:pt-1 last:pb-0"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className="w-8 h-8 rounded-xl flex items-center justify-center text-[11px] font-bold text-white shrink-0"
                            style={{ backgroundColor: getBrandColor(tx) }}
                          >
                            {getBrandMonogram(tx)}
                          </div>
                          <div className="min-w-0">
                            <p className="font-medium text-white text-sm truncate">
                              {tx.name}
                            </p>
                            <p
                              className={`text-[11px] font-medium ${
                                isOverdue
                                  ? 'text-red-400'
                                  : isToday
                                    ? 'text-amber-400'
                                    : tx.status === 'TRIAL'
                                      ? 'text-purple-300'
                                      : 'text-gray-500'
                              }`}
                            >
                              {statusLabel}
                            </p>
                          </div>
                        </div>
                        <span className="font-bold font-mono tabular-nums text-white text-sm shrink-0">
                          {fmtINR(getEffectiveAmount(tx))}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </motion.div>
            )}

            {/* Piggy Bank */}
            <motion.div variants={fadeInUp}>
              <PiggyBankCard />
            </motion.div>

            {/* Monthly Budget Pulse */}
            <motion.div variants={fadeInUp}>
              <BudgetWidget />
            </motion.div>

            {/* Virtual Pantry Quick Peek */}
            <motion.div variants={fadeInUp}>
              <PantryWidget transactions={transactions} categories={categories} />
            </motion.div>

            {/* Top Spending (30D) */}
            <motion.div variants={fadeInUp}>
              <TopCategories categories={categoryBreakdown} loading={isLoading} />
            </motion.div>

            {/* Subtle Secondary Module Links */}
            <motion.div
              variants={fadeInUp}
              className="grid grid-cols-3 gap-2"
            >
              {[
                { href: '/analytics', label: 'Analytics', icon: BarChart2, color: 'text-purple-400' },
                { href: '/portfolio', label: 'Portfolio', icon: TrendingUp, color: 'text-blue-400' },
                { href: '/reports', label: 'Reports', icon: FileDown, color: 'text-cyan-400' },
              ].map((link) => {
                const Icon = link.icon;
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    className="flex flex-col items-center gap-1.5 py-3 px-2 rounded-2xl bg-[#1c1c1e]/60 hover:bg-[#1c1c1e] border border-white/5 text-center transition-all active:scale-95"
                  >
                    <Icon className={`w-4 h-4 ${link.color}`} />
                    <span className="text-[11px] font-semibold text-gray-300">
                      {link.label}
                    </span>
                  </Link>
                );
              })}
            </motion.div>
          </div>
        </motion.div>

        <TransactionModal
          isOpen={isModalOpen}
          onClose={() => {
            setIsModalOpen(false);
            setSelectedTransaction(null);
          }}
          initialData={selectedTransaction}
          accounts={[
            ...accounts,
            ...creditCards.map((cc) => ({
              id: cc.id,
              name: cc.name || cc.bankName || 'Credit Card',
              currency: 'INR',
              type: 'CREDIT_CARD',
            })),
          ]}
          onSubmit={handleUpdateTransaction}
          recentTransactions={transactions}
        />
      </main>
    </div>
  );
}
