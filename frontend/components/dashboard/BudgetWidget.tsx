'use client';

import { useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronRight, Plus, Sparkles } from 'lucide-react';
import clsx from 'clsx';
import {
  useBudgets,
  useCategories,
  useHouseholdSettings,
  useTransactions,
} from '@/hooks/useLocalData';
import { calculateSmartBudgetSnapshot } from '@/lib/smart-budget-engine';

const fmtINR = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

export default function BudgetWidget() {
  const router = useRouter();
  const { budgets, loading: budgetsLoading } = useBudgets();
  const { categories, loading: catsLoading } = useCategories();
  const { settings } = useHouseholdSettings();
  const { transactions, loading: txLoading } = useTransactions();

  const loading = budgetsLoading || txLoading || catsLoading;

  const activeBudget = useMemo(() => {
    if (loading) return null;
    return (
      budgets.find((b) => !b.isArchived && b.status === 'ACTIVE' && b.budgetStrategy === 'SMART') ||
      budgets.find((b) => !b.isArchived && b.status === 'ACTIVE') ||
      null
    );
  }, [budgets, loading]);

  const snap = useMemo(() => {
    if (!activeBudget || activeBudget.budgetStrategy !== 'SMART') return null;
    return calculateSmartBudgetSnapshot(
      activeBudget,
      transactions,
      categories,
      new Date(),
      settings,
    );
  }, [activeBudget, transactions, categories, settings]);

  if (loading) {
    return (
      <div className="glass-panel p-6 rounded-3xl animate-pulse h-48">
        <div className="h-6 w-32 bg-white/10 rounded-full mb-4" />
        <div className="h-2 w-full bg-white/5 rounded-full mb-6" />
        <div className="h-4 w-24 bg-white/10 rounded-full" />
      </div>
    );
  }

  if (!activeBudget) {
    return (
      <div className="glass-panel p-6 rounded-3xl relative overflow-hidden group">
        <div className="absolute -bottom-6 -right-6 p-4 opacity-5 group-hover:opacity-10 transition-opacity rotate-12">
          <Sparkles className="w-32 h-32 text-white" />
        </div>
        <div className="relative z-10">
          <div className="w-12 h-12 rounded-2xl bg-purple-500/15 border border-purple-500/25 flex items-center justify-center mb-4">
            <Sparkles className="w-6 h-6 text-purple-300" />
          </div>
          <h3 className="text-white font-bold text-lg mb-1">No Smart Budget Set</h3>
          <p className="text-gray-400 text-sm mb-6">
            Plan expenses, debt EMIs, sinking bills &amp; Gold/SIP goals together.
          </p>
          <button
            onClick={() => router.push('/budgets/smart')}
            className="bg-gradient-to-r from-blue-500 to-purple-600 text-white px-6 py-3 rounded-xl text-sm font-bold flex items-center gap-2 hover:opacity-95 transition-opacity shadow-lg"
          >
            <Plus className="w-4 h-4" /> Create Smart Plan
          </button>
        </div>
      </div>
    );
  }

  if (snap) {
    const inc = Math.max(snap.expectedIncomeTotal, 1);
    const expW = (snap.livingExpenseOutflow / inc) * 100;
    const debtW = (snap.debtTotal / inc) * 100;
    const invW = (snap.investmentTotal / inc) * 100;
    const cashW =
      snap.projectedCashSavedFull > 0
        ? (snap.projectedCashSavedFull / inc) * 100
        : 0;

    return (
      <div
        onClick={() => router.push(`/budgets/${activeBudget.id}`)}
        className="glass-panel p-6 rounded-3xl relative overflow-hidden group cursor-pointer hover:bg-[#1c1c1e] transition-all duration-300 space-y-5"
      >
        <div className="flex justify-between items-start gap-3">
          <div className="min-w-0">
            <h3 className="text-purple-300 font-bold text-[11px] uppercase tracking-wider mb-1 flex items-center gap-1.5">
              <Sparkles className="w-3 h-3" /> Smart Budget
            </h3>
            <div className="text-lg font-bold text-white truncate">
              {activeBudget.name}
            </div>
          </div>
          <div className="text-right shrink-0">
            <span
              className={clsx(
                'text-2xl font-bold font-mono tabular-nums tracking-tight',
                snap.realSavingsRateFullPct >= 20
                  ? 'text-emerald-400'
                  : 'text-cyan-300',
              )}
            >
              {snap.realSavingsRateFullPct}%
            </span>
            <p className="text-[10px] text-gray-500 uppercase font-bold">Real Savings</p>
          </div>
        </div>

        {/* Mini 4-slice allocation bar */}
        <div className="h-2.5 bg-white/5 rounded-full overflow-hidden flex">
          <div className="h-full bg-rose-500" style={{ width: `${Math.min(100, expW)}%` }} />
          <div className="h-full bg-purple-500" style={{ width: `${Math.min(100, debtW)}%` }} />
          <div className="h-full bg-cyan-400" style={{ width: `${Math.min(100, invW)}%` }} />
          <div className="h-full bg-emerald-400" style={{ width: `${Math.min(100, cashW)}%` }} />
        </div>

        <div className="flex justify-between items-center">
          <div>
            <p className="text-[11px] text-gray-500 font-medium">Cash Left · Planned</p>
            <p
              className={clsx(
                'text-base font-bold font-mono',
                snap.projectedCashSavedFull >= 0
                  ? 'text-emerald-400'
                  : 'text-red-400',
              )}
            >
              {snap.projectedCashSavedFull < 0 ? '-' : ''}
              {fmtINR(Math.abs(snap.projectedCashSavedFull))}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="text-right text-[10px] font-mono text-gray-400">
              <div className="text-cyan-300">Inv {fmtINR(snap.investmentTotal)}</div>
              <div className="text-purple-300">Debt {fmtINR(snap.debtTotal)}</div>
            </div>
            <div className="w-8 h-8 rounded-full bg-white/5 flex items-center justify-center group-hover:bg-white/10 transition-colors">
              <ChevronRight className="w-4 h-4 text-gray-400 group-hover:text-white" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Legacy budget prompt to upgrade
  return (
    <div
      onClick={() => router.push(`/budgets/smart?id=${activeBudget.id}`)}
      className="glass-panel p-6 rounded-3xl relative overflow-hidden group cursor-pointer hover:bg-[#1c1c1e] transition-all duration-300 space-y-3"
    >
      <div className="flex justify-between items-center">
        <div>
          <span className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
            Upgrade to Smart Budget
          </span>
          <h3 className="text-lg font-bold text-white mt-0.5">{activeBudget.name}</h3>
        </div>
        <ChevronRight className="w-5 h-5 text-gray-400 group-hover:text-white" />
      </div>
      <p className="text-xs text-gray-400">
        Tap to convert into a Smart Plan with Debt, Investment goals &amp; dual savings tracking.
      </p>
    </div>
  );
}
