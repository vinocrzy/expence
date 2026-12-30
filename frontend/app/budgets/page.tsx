'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import clsx from 'clsx';
import {
  Plus,
  Target,
  AlertTriangle,
  Trash2,
  Flag,
  ChevronRight,
  Wallet,
  CheckCircle2,
  Sparkles,
} from 'lucide-react';
import Navbar from '../../components/Navbar';
import NativeHeader from '../../components/dashboard/NativeHeader';
import ConfirmationModal from '../../components/ConfirmationModal';
import {
  useBudgets,
  useHouseholdSettings,
  useTransactions,
} from '../../hooks/useLocalData';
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
  const { settings } = useHouseholdSettings();
  const { transactions, loading: txLoading } = useTransactions();
  const [filterMode, setFilterMode] = useState<'ALL' | 'RECURRING' | 'EVENT'>('ALL');

  const [confirmModal, setConfirmModal] = useState({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => {},
    isDangerous: false,
    confirmText: 'Confirm',
  });

  const loading = budgetsLoading || txLoading;

  const activeBudgets = useMemo(() => {
    return budgets
      .filter((b) => !b.isArchived && b.status === 'ACTIVE')
      .map((b) => {
        const { start, end } = getBudgetPeriodWindow(b, new Date(), settings);
        const spent = calculateBudgetSpent(b, transactions, start, end);
        const limit = b.totalBudget || 0;
        const pct = limit > 0 ? (spent / limit) * 100 : 0;
        return { ...b, totalSpent: spent, limit, pct, isOver: spent > limit };
      });
  }, [budgets, transactions, settings]);

  const displayedBudgets = useMemo(() => {
    if (filterMode === 'ALL') return activeBudgets;
    return activeBudgets.filter((b) =>
      filterMode === 'EVENT'
        ? b.budgetMode === 'EVENT'
        : b.budgetMode !== 'EVENT'
    );
  }, [activeBudgets, filterMode]);

  const totalBudgeted = activeBudgets.reduce((s, b) => s + b.limit, 0);
  const totalSpent = activeBudgets.reduce((s, b) => s + (b.totalSpent || 0), 0);
  const totalRemaining = totalBudgeted - totalSpent;
  const overCount = activeBudgets.filter((b) => b.isOver).length;
  const overallPct = totalBudgeted > 0 ? (totalSpent / totalBudgeted) * 100 : 0;

  const handleDeleteClick = (id: string, action: 'DELETE' | 'ARCHIVE') => {
    setConfirmModal({
      isOpen: true,
      title: action === 'DELETE' ? 'Delete Budget?' : 'Archive Budget?',
      message:
        action === 'DELETE'
          ? 'Are you sure you want to permanently delete this budget? This action cannot be undone.'
          : 'Archive this budget? It will be hidden from the main list.',
      isDangerous: action === 'DELETE',
      confirmText: action === 'DELETE' ? 'Delete Budget' : 'Archive',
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
        <NativeHeader title="Budgets" />

        {/* Header */}
        <div className="flex items-center justify-between gap-4">
          <div className="hidden md:block">
            <h1 className="text-3xl font-bold text-white tracking-tight">Budgets</h1>
            <p className="text-sm text-gray-400 mt-1">
              Track monthly recurring limits, envelopes, and event spending goals.
            </p>
          </div>
          <div className="flex items-center gap-2 ml-auto">
            <div className="flex bg-[#1c1c1e]/80 backdrop-blur-xl p-1 rounded-2xl border border-white/5">
              {(
                [
                  { id: 'ALL', label: 'All' },
                  { id: 'RECURRING', label: 'Monthly' },
                  { id: 'EVENT', label: 'Events' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setFilterMode(tab.id)}
                  className={clsx(
                    'px-3 py-1.5 rounded-xl text-xs font-semibold transition-all',
                    filterMode === tab.id
                      ? 'bg-white/15 text-white'
                      : 'text-gray-400 hover:text-white'
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <button
              onClick={() => router.push('/budgets/smart')}
              className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-2xl bg-purple-500/15 border border-purple-500/30 text-purple-200 text-xs font-bold hover:bg-purple-500/25 transition-all active:scale-95 shrink-0"
            >
              <Sparkles className="h-3.5 w-3.5 text-purple-300" />
              <span>Smart Engine</span>
            </button>
            <button
              onClick={() => router.push('/budgets/create')}
              className="flex items-center gap-1.5 px-4 py-2.5 rounded-2xl bg-gradient-to-r from-blue-500 to-purple-600 text-white text-xs font-bold shadow-lg shadow-purple-900/30 hover:opacity-95 transition-all active:scale-95 shrink-0"
            >
              <Plus className="h-4 w-4" />
              <span className="hidden sm:inline">New Plan</span>
            </button>
          </div>
        </div>

        {/* Summary KPIs */}
        {!loading && activeBudgets.length > 0 && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="col-span-2 lg:col-span-1 bg-gradient-to-br from-blue-500 to-purple-600 rounded-3xl p-5 shadow-xl shadow-blue-950/30">
              <div className="flex items-center justify-between">
                <span className="text-blue-100 text-[11px] font-bold uppercase tracking-wider">
                  Total Budgeted
                </span>
                <Target className="w-4 h-4 text-white/90" />
              </div>
              <p className="text-3xl font-bold font-mono tabular-nums text-white mt-3">
                {fmtINR(totalBudgeted)}
              </p>
              <p className="text-[11px] text-blue-100/80 mt-1">
                {activeBudgets.length} active plan{activeBudgets.length === 1 ? '' : 's'}
              </p>
            </div>

            <div className="bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl p-4 sm:p-5 border border-white/5 flex flex-col justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                Total Spent
              </span>
              <div className="mt-2">
                <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-white">
                  {fmtINR(totalSpent)}
                </p>
                <div className="w-full h-1.5 bg-white/5 rounded-full overflow-hidden mt-1.5">
                  <div
                    className={clsx(
                      'h-full rounded-full transition-all duration-700',
                      overallPct > 100
                        ? 'bg-red-500'
                        : overallPct > 80
                        ? 'bg-amber-400'
                        : 'bg-gradient-to-r from-blue-500 to-emerald-400'
                    )}
                    style={{ width: `${Math.min(100, overallPct)}%` }}
                  />
                </div>
              </div>
            </div>

            <div className="bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl p-4 sm:p-5 border border-white/5 flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                  Remaining
                </span>
                <Wallet className="w-4 h-4 text-emerald-400" />
              </div>
              <p
                className={clsx(
                  'text-xl sm:text-2xl font-bold font-mono tabular-nums mt-2',
                  totalRemaining >= 0 ? 'text-emerald-400' : 'text-red-400'
                )}
              >
                {totalRemaining < 0 ? '-' : ''}
                {fmtINR(Math.abs(totalRemaining))}
              </p>
            </div>

            <div className="col-span-2 lg:col-span-1 bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl p-4 sm:p-5 border border-white/5 flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                  Health
                </span>
                {overCount > 0 ? (
                  <AlertTriangle className="w-4 h-4 text-red-400" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                )}
              </div>
              <p
                className={clsx(
                  'text-lg font-bold mt-2',
                  overCount > 0 ? 'text-red-400' : 'text-emerald-400'
                )}
              >
                {overCount > 0
                  ? `${overCount} over limit`
                  : 'All on track'}
              </p>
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
        ) : displayedBudgets.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 px-6 bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl border border-white/5 text-center">
            <div className="w-14 h-14 bg-white/5 rounded-2xl flex items-center justify-center mb-4">
              <Target className="h-7 w-7 text-purple-400" />
            </div>
            <h3 className="text-lg font-bold text-white">No budgets found</h3>
            <p className="text-gray-400 text-sm mt-1.5 max-w-xs">
              Set spending limits for monthly categories, envelopes, or upcoming events.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <button
                onClick={() => router.push('/budgets/smart')}
                className="px-5 py-2.5 bg-gradient-to-r from-blue-500 to-purple-600 text-white text-xs font-bold rounded-2xl shadow-lg flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Launch Smart Engine
              </button>
              <button
                onClick={() => router.push('/budgets/create')}
                className="px-5 py-2.5 bg-white/5 border border-white/10 text-gray-200 text-xs font-bold rounded-2xl"
              >
                Standard Budget
              </button>
            </div>
          </div>
        ) : (
          <motion.div
            variants={staggerContainer}
            initial="initial"
            animate="animate"
            className="grid grid-cols-1 md:grid-cols-2 gap-4"
          >
            <AnimatePresence>
              {displayedBudgets.map((budget) => {
                const clampedPct = Math.min(budget.pct, 100);
                const remaining = budget.limit - (budget.totalSpent || 0);
                return (
                  <motion.div
                    key={budget.id}
                    variants={fadeInUp}
                    onClick={() => router.push(`/budgets/${budget.id}`)}
                    className="bg-[#1c1c1e]/80 backdrop-blur-xl p-5 rounded-3xl border border-white/5 cursor-pointer hover:border-blue-500/30 active:scale-[0.99] transition-all group shadow-2xl relative overflow-hidden"
                  >
                    <div className="flex justify-between items-start gap-3 mb-4">
                      <div className="flex gap-3.5 min-w-0">
                        <div
                          className={clsx(
                            'w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 border',
                            budget.budgetStrategy === 'SMART'
                              ? 'bg-purple-500/15 border-purple-500/25 text-purple-300'
                              : budget.budgetMode === 'EVENT'
                              ? 'bg-amber-500/15 border-amber-500/20 text-amber-400'
                              : 'bg-blue-500/15 border-blue-500/20 text-blue-400'
                          )}
                        >
                          {budget.budgetStrategy === 'SMART' ? (
                            <Sparkles className="w-5 h-5" />
                          ) : budget.budgetMode === 'EVENT' ? (
                            <Flag className="w-5 h-5" />
                          ) : (
                            <Target className="w-5 h-5" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-base font-bold text-white group-hover:text-blue-400 transition-colors truncate">
                            {budget.name}
                          </h3>
                          <div className="text-xs text-gray-500 flex items-center gap-2 mt-0.5">
                            <span>
                              {budget.budgetStrategy === 'SMART'
                                ? 'Smart Engine Plan'
                                : budget.budgetMode === 'EVENT'
                                ? 'Event Budget'
                                : 'Monthly Recurring'}
                            </span>
                            {budget.budgetStrategy === 'ENVELOPE' && (
                              <span className="px-1.5 py-0.5 rounded-md bg-purple-500/15 text-purple-300 text-[10px] font-bold">
                                Envelope
                              </span>
                            )}
                            {budget.budgetStrategy === 'SMART' && (
                              <span className="px-1.5 py-0.5 rounded-md bg-gradient-to-r from-blue-500/20 to-purple-500/20 border border-purple-500/25 text-purple-200 text-[10px] font-bold">
                                Multi-Income & Sinking
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteClick(budget.id, 'DELETE');
                          }}
                          className="p-2 rounded-xl text-gray-500 hover:text-red-400 hover:bg-red-500/10 transition-colors opacity-100 md:opacity-0 md:group-hover:opacity-100"
                          title="Delete budget"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                        <ChevronRight className="w-4 h-4 text-gray-600 group-hover:text-white transition-colors" />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="flex justify-between items-baseline">
                        <span
                          className={clsx(
                            'text-2xl font-bold font-mono tabular-nums',
                            budget.isOver ? 'text-red-400' : 'text-white'
                          )}
                        >
                          {Math.round(budget.pct)}%
                        </span>
                        <div className="text-right font-mono text-xs tabular-nums">
                          <span
                            className={
                              budget.isOver
                                ? 'text-red-400 font-bold'
                                : 'text-white font-semibold'
                            }
                          >
                            {fmtINR(budget.totalSpent || 0)}
                          </span>
                          <span className="text-gray-500"> / {fmtINR(budget.limit)}</span>
                        </div>
                      </div>

                      <div className="h-2.5 bg-white/5 rounded-full overflow-hidden">
                        <motion.div
                          className={clsx(
                            'h-full rounded-full',
                            budget.isOver
                              ? 'bg-gradient-to-r from-red-500 to-orange-500'
                              : budget.pct >= 80
                              ? 'bg-gradient-to-r from-amber-400 to-orange-400'
                              : 'bg-gradient-to-r from-blue-500 to-purple-500'
                          )}
                          initial={{ width: 0 }}
                          animate={{ width: `${clampedPct}%` }}
                          transition={{ duration: 0.7 }}
                        />
                      </div>

                      <div className="flex justify-between items-center text-[11px] pt-1">
                        {budget.isOver ? (
                          <span className="flex items-center gap-1 text-red-400 font-semibold font-mono">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            Over by {fmtINR(Math.abs(remaining))}
                          </span>
                        ) : (
                          <span className="text-emerald-400 font-mono">
                            {fmtINR(remaining)} left
                          </span>
                        )}
                      </div>
                    </div>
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
