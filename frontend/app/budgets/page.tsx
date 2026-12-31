'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import clsx from 'clsx';
import {
  Plus,
  Trash2,
  ChevronRight,
  Wallet,
  Sparkles,
  PiggyBank,
  Landmark,
  AlertTriangle,
} from 'lucide-react';
import Navbar from '../../components/Navbar';
import NativeHeader from '../../components/dashboard/NativeHeader';
import ConfirmationModal from '../../components/ConfirmationModal';
import {
  useBudgets,
  useCategories,
  useHouseholdSettings,
  useTransactions,
} from '../../hooks/useLocalData';
import {
  calculateSmartBudgetSnapshot,
  type SmartBudgetSnapshot,
} from '../../lib/smart-budget-engine';
import {
  calculateBudgetSpent,
  getBudgetPeriodWindow,
} from '../../lib/budget-engine';
import { fadeInUp, staggerContainer } from '../../lib/motion';

const fmtINR = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

export default function BudgetsPage() {
  const router = useRouter();
  const {
    budgets,
    loading: budgetsLoading,
    updateBudget,
    deleteBudget,
  } = useBudgets();
  const { categories, loading: catsLoading } = useCategories();
  const { settings } = useHouseholdSettings();
  const { transactions, loading: txLoading } = useTransactions();

  const [confirmModal, setConfirmModal] = useState({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => {},
    isDangerous: false,
    confirmText: 'Confirm',
  });

  const loading = budgetsLoading || txLoading || catsLoading;

  const activeBudgets = useMemo(() => {
    const now = new Date();
    return budgets
      .filter((b) => !b.isArchived && b.status === 'ACTIVE')
      .map((b) => {
        if (b.budgetStrategy === 'SMART') {
          const snap = calculateSmartBudgetSnapshot(b, transactions, categories, now, settings);
          return {
            budget: b,
            isSmart: true as const,
            snap,
            totalOutflow: snap.monthlyPlannedOutflow,
            spent: snap.totalActualExpenses + snap.actualDebtPaid + snap.actualInvestmentPaid,
          };
        }
        const { start, end } = getBudgetPeriodWindow(b, now, settings);
        const spent = calculateBudgetSpent(b, transactions, start, end);
        return {
          budget: b,
          isSmart: false as const,
          snap: null as SmartBudgetSnapshot | null,
          totalOutflow: b.totalBudget || 0,
          spent,
        };
      });
  }, [budgets, transactions, categories, settings]);

  // Summary metrics from primary Smart Budget (or aggregate legacy if none)
  const primarySmart = activeBudgets.find((x) => x.isSmart)?.snap ?? null;

  const handleDeleteClick = (id: string, action: 'DELETE' | 'ARCHIVE') => {
    setConfirmModal({
      isOpen: true,
      title: action === 'DELETE' ? 'Delete Smart Plan?' : 'Archive Smart Plan?',
      message:
        action === 'DELETE'
          ? 'Are you sure you want to permanently delete this budget plan? This action cannot be undone.'
          : 'Archive this plan? It will be hidden from the main list.',
      isDangerous: action === 'DELETE',
      confirmText: action === 'DELETE' ? 'Delete Plan' : 'Archive',
      onConfirm: () => handleDeleteBudget(id, action),
    });
  };

  const handleDeleteBudget = async (id: string, action: 'DELETE' | 'ARCHIVE') => {
    try {
      if (action === 'DELETE') await deleteBudget(id);
      else await updateBudget(id, { isArchived: true });
    } catch (e) {
      console.error(e);
      alert(`Failed to ${action.toLowerCase()} budget`);
    }
  };

  return (
    <div className="min-h-screen bg-black text-white font-sans pb-32 md:pb-12 relative overflow-x-clip">
      <div className="pointer-events-none fixed inset-x-0 top-0 h-72 bg-gradient-to-b from-blue-600/[0.07] via-purple-600/[0.03] to-transparent" />
      <Navbar />

      <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-0 md:pt-6 space-y-6 relative z-10">
        <NativeHeader title="Smart Budgets" />

        {/* Header */}
        <div className="flex items-center justify-between gap-4">
          <div className="hidden md:block">
            <h1 className="text-3xl font-bold text-white tracking-tight flex items-center gap-2.5">
              Smart Budgets
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-purple-500/15 border border-purple-500/25 text-purple-300 text-[10px] font-bold uppercase tracking-wider">
                <Sparkles className="w-3 h-3" /> Only Engine
              </span>
            </h1>
            <p className="text-sm text-gray-400 mt-1">
              Plan living expenses, loan EMIs (debt), sinking bills, and investment goals (Gold/SIP) in one place.
            </p>
          </div>
          <button
            onClick={() => router.push('/budgets/smart')}
            className="ml-auto flex items-center gap-1.5 px-4 py-2.5 rounded-2xl bg-gradient-to-r from-blue-500 to-purple-600 text-white text-xs font-bold shadow-lg shadow-purple-900/30 hover:opacity-95 transition-all active:scale-95 shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>New Smart Plan</span>
          </button>
        </div>

        {/* Summary KPIs from primary Smart Budget */}
        {!loading && primarySmart && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="col-span-2 lg:col-span-1 bg-gradient-to-br from-blue-500 to-purple-600 rounded-3xl p-5 shadow-xl shadow-blue-950/30">
              <div className="flex items-center justify-between">
                <span className="text-blue-100 text-[11px] font-bold uppercase tracking-wider">
                  Real Savings Rate
                </span>
                <Sparkles className="w-4 h-4 text-white/90" />
              </div>
              <p className="text-3xl font-bold font-mono tabular-nums text-white mt-3">
                {primarySmart.realSavingsRateFullPct}%
              </p>
              <p className="text-[11px] text-blue-100/85 mt-1 font-mono">
                {fmtINR(primarySmart.projectedRealSavingsFull)} total saved/mo
              </p>
            </div>

            <div className="bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl p-4 sm:p-5 border border-white/5 flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                  Cash Left (Plan)
                </span>
                <Wallet className="w-4 h-4 text-emerald-400" />
              </div>
              <div className="mt-2">
                <p
                  className={clsx(
                    'text-xl sm:text-2xl font-bold font-mono tabular-nums',
                    primarySmart.projectedCashSavedFull >= 0
                      ? 'text-emerald-400'
                      : 'text-red-400',
                  )}
                >
                  {primarySmart.projectedCashSavedFull < 0 ? '-' : ''}
                  {fmtINR(Math.abs(primarySmart.projectedCashSavedFull))}
                </p>
                <p className="text-[11px] text-gray-500 font-mono mt-0.5">
                  {primarySmart.cashSavingsRateFullPct}% cash saved
                </p>
              </div>
            </div>

            <div className="bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl p-4 sm:p-5 border border-cyan-500/20 flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-cyan-300">
                  Invest Goal
                </span>
                <PiggyBank className="w-4 h-4 text-cyan-400" />
              </div>
              <div className="mt-2">
                <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-white">
                  {fmtINR(primarySmart.investmentTotal)}
                </p>
                <p className="text-[11px] text-cyan-300/80 font-mono mt-0.5">
                  {fmtINR(primarySmart.actualInvestmentPaid)} invested so far
                </p>
              </div>
            </div>

            <div className="bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl p-4 sm:p-5 border border-purple-500/20 flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-purple-300">
                  Debt / EMIs
                </span>
                <Landmark className="w-4 h-4 text-purple-400" />
              </div>
              <div className="mt-2">
                <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-white">
                  {fmtINR(primarySmart.debtTotal)}
                </p>
                <p className="text-[11px] text-purple-300/80 font-mono mt-0.5">
                  {fmtINR(primarySmart.actualDebtPaid)} paid this month
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Budgets List */}
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[1, 2].map((i) => (
              <div
                key={i}
                className="h-44 bg-[#1c1c1e]/80 border border-white/5 rounded-3xl animate-pulse"
              />
            ))}
          </div>
        ) : activeBudgets.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 px-6 bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl border border-white/5 text-center">
            <div className="w-14 h-14 bg-purple-500/15 border border-purple-500/25 rounded-2xl flex items-center justify-center mb-4">
              <Sparkles className="h-7 w-7 text-purple-300" />
            </div>
            <h3 className="text-lg font-bold text-white">No Smart Budget yet</h3>
            <p className="text-gray-400 text-sm mt-1.5 max-w-sm">
              Track salary + freelance income, fixed &amp; dynamic expenses, debt EMIs, periodic bills, and Gold/SIP investment goals in one modern plan.
            </p>
            <button
              onClick={() => router.push('/budgets/smart')}
              className="mt-5 px-5 py-2.5 bg-gradient-to-r from-blue-500 to-purple-600 text-white text-xs font-bold rounded-2xl shadow-lg flex items-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Create Smart Budget
            </button>
          </div>
        ) : (
          <motion.div
            variants={staggerContainer}
            initial="initial"
            animate="animate"
            className="grid grid-cols-1 md:grid-cols-2 gap-4"
          >
            <AnimatePresence>
              {activeBudgets.map(({ budget, isSmart, snap, totalOutflow, spent }) => {
                if (isSmart && snap) {
                  const inc = Math.max(snap.expectedIncomeTotal, 1);
                  const expW = (snap.livingExpenseOutflow / inc) * 100;
                  const debtW = (snap.debtTotal / inc) * 100;
                  const invW = (snap.investmentTotal / inc) * 100;
                  const cashW =
                    snap.projectedCashSavedFull > 0
                      ? (snap.projectedCashSavedFull / inc) * 100
                      : 0;

                  return (
                    <motion.div
                      key={budget.id}
                      variants={fadeInUp}
                      onClick={() => router.push(`/budgets/${budget.id}`)}
                      className="bg-[#1c1c1e]/80 backdrop-blur-xl p-5 rounded-3xl border border-white/5 cursor-pointer hover:border-purple-500/40 active:scale-[0.99] transition-all group shadow-2xl relative overflow-hidden space-y-4"
                    >
                      <div className="flex justify-between items-start gap-3">
                        <div className="flex gap-3.5 min-w-0">
                          <div className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 border bg-purple-500/15 border-purple-500/25 text-purple-300">
                            <Sparkles className="w-5 h-5" />
                          </div>
                          <div className="min-w-0">
                            <h3 className="text-base font-bold text-white group-hover:text-purple-300 transition-colors truncate">
                              {budget.name}
                            </h3>
                            <p className="text-xs text-gray-500 mt-0.5 font-mono">
                              Income {fmtINR(snap.expectedIncomeTotal)} · Outflow {fmtINR(snap.monthlyPlannedOutflow)}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteClick(budget.id, 'DELETE');
                            }}
                            className="p-2 rounded-xl text-gray-500 hover:text-red-400 hover:bg-red-500/10 transition-colors opacity-100 md:opacity-0 md:group-hover:opacity-100"
                            title="Delete plan"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                          <ChevronRight className="w-4 h-4 text-gray-600 group-hover:text-white transition-colors" />
                        </div>
                      </div>

                      {/* Dual Savings Highlight */}
                      <div className="flex items-baseline justify-between gap-2">
                        <div>
                          <span className="text-2xl font-bold font-mono tabular-nums text-emerald-400">
                            {snap.realSavingsRateFullPct}%
                          </span>
                          <span className="text-[11px] text-gray-400 ml-1.5">
                            real savings rate
                          </span>
                        </div>
                        <span
                          className={clsx(
                            'text-xs font-mono font-bold tabular-nums',
                            snap.projectedCashSavedFull >= 0
                              ? 'text-gray-200'
                              : 'text-red-400',
                          )}
                        >
                          Cash {snap.projectedCashSavedFull < 0 ? '-' : ''}
                          {fmtINR(Math.abs(snap.projectedCashSavedFull))}
                        </span>
                      </div>

                      {/* 4-Slice Allocation Bar */}
                      <div className="h-2.5 bg-white/5 rounded-full overflow-hidden flex">
                        <div className="h-full bg-rose-500" style={{ width: `${Math.min(100, expW)}%` }} />
                        <div className="h-full bg-purple-500" style={{ width: `${Math.min(100, debtW)}%` }} />
                        <div className="h-full bg-cyan-400" style={{ width: `${Math.min(100, invW)}%` }} />
                        <div className="h-full bg-emerald-400" style={{ width: `${Math.min(100, cashW)}%` }} />
                      </div>

                      <div className="grid grid-cols-3 gap-2 text-[10px] font-mono pt-0.5">
                        <div className="flex items-center gap-1 text-rose-300 truncate">
                          <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" />
                          Living {fmtINR(snap.livingExpenseOutflow)}
                        </div>
                        <div className="flex items-center gap-1 text-purple-300 truncate">
                          <span className="w-1.5 h-1.5 rounded-full bg-purple-500 shrink-0" />
                          Debt {fmtINR(snap.debtTotal)}
                        </div>
                        <div className="flex items-center gap-1 text-cyan-300 truncate justify-end">
                          <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 shrink-0" />
                          Inv {fmtINR(snap.investmentTotal)}
                        </div>
                      </div>
                    </motion.div>
                  );
                }

                // Legacy non-SMART plan card with one-click Upgrade to Smart
                const pct = totalOutflow > 0 ? Math.min(100, (spent / totalOutflow) * 100) : 0;
                const isOver = spent > totalOutflow && totalOutflow > 0;
                return (
                  <motion.div
                    key={budget.id}
                    variants={fadeInUp}
                    onClick={() => router.push(`/budgets/smart?id=${budget.id}`)}
                    className="bg-[#1c1c1e]/80 backdrop-blur-xl p-5 rounded-3xl border border-amber-500/20 cursor-pointer hover:border-purple-500/40 active:scale-[0.99] transition-all group shadow-2xl space-y-3"
                  >
                    <div className="flex justify-between items-start gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <h3 className="text-base font-bold text-white truncate">
                            {budget.name}
                          </h3>
                          <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/25 text-amber-300 text-[10px] font-bold">
                            Tap to Upgrade
                          </span>
                        </div>
                        <p className="text-xs text-gray-500 mt-0.5">
                          Legacy plan · Converts cleanly to Smart Budget
                        </p>
                      </div>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteClick(budget.id, 'DELETE');
                        }}
                        className="p-2 rounded-xl text-gray-500 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                        title="Delete plan"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="flex justify-between text-xs font-mono">
                      <span className={isOver ? 'text-red-400 font-bold' : 'text-white'}>
                        {fmtINR(spent)}
                      </span>
                      <span className="text-gray-500">/ {fmtINR(totalOutflow)}</span>
                    </div>
                    <div className="h-2 bg-white/5 rounded-full overflow-hidden">
                      <div
                        className={clsx(
                          'h-full rounded-full',
                          isOver ? 'bg-red-500' : 'bg-amber-400',
                        )}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    {isOver && (
                      <p className="text-[11px] text-red-400 flex items-center gap-1 font-mono">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        Over by {fmtINR(spent - totalOutflow)}
                      </p>
                    )}
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </motion.div>
        )}

        <ConfirmationModal
          isOpen={confirmModal.isOpen}
          onClose={() => setConfirmModal((prev) => ({ ...prev, isOpen: false }))}
          onConfirm={confirmModal.onConfirm}
          title={confirmModal.title}
          message={confirmModal.message}
          isDangerous={confirmModal.isDangerous}
          confirmText={confirmModal.confirmText}
        />
      </main>
    </div>
  );
}
