'use client';

import { useState, useEffect, useMemo } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Navbar from '@/components/Navbar';
import NativeHeader from '@/components/dashboard/NativeHeader';
import { budgetService, transactionService, categoryService, accountService, creditCardService, getHouseholdId, getIncognitoFilterContext } from '@/lib/localdb-services';
import { filterVisibleAccounts, filterVisibleCreditCards } from '@/lib/incognito';
import { events, EVENTS } from '@/lib/events';
import { getBudgetPeriodWindow, getSalaryCycleWindow, getLastWorkingDay, filterActiveCategories } from '@/lib/budget-engine';
import { getSplitPieces } from '@/lib/split-utils';
import { 
    ArrowLeft, PieChart, TrendingUp, AlertCircle, 
    Calendar, Wallet, CheckCircle2, AlertTriangle, ArrowUpRight,
    ChevronLeft, ChevronRight, Edit2, Layers, Sparkles
} from 'lucide-react';
import { motion } from 'framer-motion';
import { 
    PieChart as RePieChart, Pie, Cell, ResponsiveContainer, 
    Tooltip as ReTooltip, BarChart, Bar, XAxis, YAxis, Legend
} from 'recharts';
import { Transaction, Budget, Category, Account, CreditCard, BudgetCategoryLimit } from '@/lib/db-types';
import PieChartDetailsList from '@/components/dashboard/PieChartDetailsList';
import EnvelopeView from '@/components/EnvelopeView';
import SmartBudgetDashboard from '@/components/smart-budget/SmartBudgetDashboard';
import { useHouseholdSettings } from '@/hooks/useLocalData';

export default function BudgetDetailPage() {
  const { id } = useParams();
  const router = useRouter();
  
  // Raw Data State
  const [budget, setBudget] = useState<Budget | null>(null);
  const [allTransactions, setAllTransactions] = useState<Transaction[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [allAccounts, setAllAccounts] = useState<(Account | CreditCard)[]>([]);
  
  const [loading, setLoading] = useState(true);
  const { settings } = useHouseholdSettings();
  
  // View State
  const [viewDate, setViewDate] = useState(new Date());
  const [activeTab, setActiveTab] = useState<'analytics' | 'envelopes'>('analytics');

  useEffect(() => {
    if (!id) return;
    fetchInitialData();
    const unsubs = [
      events.on(EVENTS.TRANSACTIONS_CHANGED, fetchInitialData),
      events.on(EVENTS.ACCOUNTS_CHANGED, fetchInitialData),
      events.on(EVENTS.CREDIT_CARDS_CHANGED, fetchInitialData),
      events.on(EVENTS.BUDGETS_CHANGED, fetchInitialData),
      events.on(EVENTS.SETTINGS_CHANGED, fetchInitialData),
    ];
    return () => unsubs.forEach(fn => fn());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const fetchInitialData = async () => {
    try {
      setLoading(true);
      const householdId = await getHouseholdId();
      
      const [fetchedBudget, txs, cats, accs, ccs, { incognitoMode }] = await Promise.all([
          budgetService.getById(id as string),
          transactionService.getAll(householdId),
          categoryService.getAll(householdId),
          accountService.getAll(householdId),
          creditCardService.getAll(householdId),
          getIncognitoFilterContext(householdId)
      ]);

      if (!fetchedBudget) throw new Error('Budget not found');

      setBudget(fetchedBudget);
      setAllTransactions(txs);
      setCategories(cats);
      setAllAccounts([
          ...filterVisibleAccounts(accs, incognitoMode),
          ...filterVisibleCreditCards(ccs, incognitoMode),
      ]);
      
      // If event budget, set viewDate to start date to ensure we see relevant period immediately
      if (fetchedBudget.budgetMode === 'EVENT' && fetchedBudget.startDate) {
          setViewDate(new Date(fetchedBudget.startDate));
      }

    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  // Derived Analytics based on View Date and Budget Mode
  const analytics = useMemo(() => {
    if (!budget) return null;

    // 1. Determine Date Range
    let start: Date;
    let end: Date;

    ({ start, end } = getBudgetPeriodWindow(budget, viewDate, settings));

    // 2. Filter Transactions
    const expenses = allTransactions.filter((t) => {
        if (t.type !== 'EXPENSE') return false;
        const tDate = new Date(t.date);
        return tDate >= start && tDate <= end;
    });
    
    const totalSpent = expenses.reduce((sum, t) => sum + t.amount, 0);

    // 3. Breakdown Calculation
    const breakdownMap = new Map<string, {
        id: string;
        name: string;
        color: string;
        icon?: string;
        limit: number;
        spent: number;
        transactions: Transaction[];
        subLimits: Map<string, { subCategoryId: string; name: string; limit: number; spent: number }>;
    }>();

    // Init Config (only include categories active for this period)
    if (budget.budgetLimitConfig && budget.budgetLimitConfig.length > 0) {
        filterActiveCategories(budget.budgetLimitConfig, start).forEach((limit: BudgetCategoryLimit) => {
            const cat = categories.find(c => c.id === limit.categoryId);
            const subLimits = new Map<string, { subCategoryId: string; name: string; limit: number; spent: number }>();
            if (limit.subCategoryLimits) {
                limit.subCategoryLimits.forEach(sl => {
                    const sub = cat?.subCategories?.find((s: any) => s.id === sl.subCategoryId);
                    subLimits.set(sl.subCategoryId, {
                        subCategoryId: sl.subCategoryId,
                        name: sub?.name || sl.subCategoryId,
                        limit: sl.amount,
                        spent: 0,
                    });
                });
            }
            breakdownMap.set(limit.categoryId, {
                id: limit.categoryId,
                name: cat?.name || 'Unknown',
                color: cat?.color || '#64748b',
                icon: cat?.icon,
                limit: limit.amount,
                spent: 0,
                transactions: [],
                subLimits,
            });
        });
    }

    // Process Expenses (split-aware so each split hits its exact category & sub-category limit)
    expenses.forEach((t) => {
        getSplitPieces(t).forEach((piece) => {
            const catId = piece.categoryId || 'uncategorized';
            
            if (!breakdownMap.has(catId)) {
                const cat = categories.find(c => c.id === catId);
                breakdownMap.set(catId, {
                    id: catId,
                    name: cat?.name || 'Uncategorized',
                    color: cat?.color || '#94a3b8',
                    icon: cat?.icon,
                    limit: 0,
                    spent: 0,
                    transactions: [],
                    subLimits: new Map(),
                });
            }

            const entry = breakdownMap.get(catId)!;
            entry.spent += piece.amount;
            if (!entry.transactions.some(existing => existing.id === t.id)) {
                entry.transactions.push(t);
            }
            // Track sub-category spend if a limit was set for it
            if (piece.subCategoryId && entry.subLimits.has(piece.subCategoryId)) {
                entry.subLimits.get(piece.subCategoryId)!.spent += piece.amount;
            }
        });
    });

    // 4. Formatting
    const categoryBreakdown = Array.from(breakdownMap.values()).map(item => {
        const subBreakdown = Array.from(item.subLimits.values()).map(sl => ({
            ...sl,
            percentage: sl.limit > 0 ? (sl.spent / sl.limit) * 100 : 0,
            isOverBudget: sl.limit > 0 && sl.spent > sl.limit,
        }));
        return {
            ...item,
            percentage: item.limit > 0 ? (item.spent / item.limit) * 100 : 0,
            isOverBudget: item.limit > 0 && item.spent > item.limit,
            subBreakdown,
        };
    });

    categoryBreakdown.sort((a,b) => (b.spent - a.spent));

    // Compute effective total limit: use max of stored totalBudget vs sum of active category limits
    // This handles cases where category limits exceed the original totalBudget (e.g. categories added later)
    const sumOfCategoryLimits = categoryBreakdown
        .filter(c => c.limit > 0)
        .reduce((sum, c) => sum + c.limit, 0);
    const effectiveBudgetLimit = Math.max(Number(budget.totalBudget || 0), sumOfCategoryLimits);

    // 5. Timeline & Payment Methods
    const paymentBreakdown = expenses.reduce((acc: any[], t: any) => {
         let accName = 'Unknown Account';
         if (t.accountId) {
             const foundAcc = allAccounts.find((a: any) => a.id === t.accountId);
             if (foundAcc) accName = foundAcc.name || (foundAcc as any).bankName || 'Account';
         }
         const existing = acc.find((p: any) => p.name === accName);
         if (existing) existing.amount += t.amount;
         else acc.push({ name: accName, amount: t.amount });
         return acc;
    }, []);
    
    const timelineMap: Record<string, number> = {};
    expenses.forEach((t: any) => {
        const dateKey = new Date(t.date).toISOString().split('T')[0];
        timelineMap[dateKey] = (timelineMap[dateKey] || 0) + t.amount;
    });
    const timeline = Object.keys(timelineMap)
      .sort((a, b) => new Date(a).getTime() - new Date(b).getTime())
      .map(date => ({ date, amount: timelineMap[date] }));

    // 6. Insights
    const insights: any[] = [];
    
    categoryBreakdown.filter(c => c.isOverBudget).forEach(c => {
         insights.push({
             title: `${c.name} Over Limit`,
             description: `Limit: ₹${c.limit.toLocaleString()}. Spent: ₹${c.spent.toLocaleString()}.`,
             severity: 'error'
         });
    });

    categoryBreakdown.forEach(c => {
        c.subBreakdown.filter((sl: any) => sl.isOverBudget).forEach((sl: any) => {
            insights.push({
                title: `${c.name} › ${sl.name} Over Limit`,
                description: `Sub-limit: ₹${sl.limit.toLocaleString()}. Spent: ₹${sl.spent.toLocaleString()}.`,
                severity: 'warning'
            });
        });
    });

    return {
        totalSpent,
        effectiveBudgetLimit,
        categoryBreakdown,
        timeline,
        paymentBreakdown,
        insights,
        start,
        end
    };
  }, [budget, allTransactions, categories, allAccounts, viewDate]);

  // View Helpers
  const changeMonth = (delta: number) => {
      const newDate = new Date(viewDate);
      newDate.setMonth(newDate.getMonth() + delta);
      setViewDate(newDate);
  };

  const isSalaryMode =
    (settings?.salaryCycle?.cycleType === 'SALARY') &&
    (budget?.budgetMode === 'RECURRING' || !budget?.budgetMode);

  const isSmart = budget?.budgetStrategy === 'SMART';
  const editUrl = budget
    ? isSmart
      ? `/budgets/smart?id=${budget.id}`
      : `/budgets/edit/${budget.id}`
    : '/budgets';

  const isRecurring = budget?.budgetMode === 'RECURRING' || !budget?.budgetMode; 
  
  // if (loading || !budget || !analytics) return ... (Removed blocking loader)

  const { totalSpent, effectiveBudgetLimit: analyticsLimit, categoryBreakdown, timeline, paymentBreakdown, insights, start, end } = analytics || {
      totalSpent: 0,
      effectiveBudgetLimit: 0,
      categoryBreakdown: [], 
      timeline: [], 
      paymentBreakdown: [], 
      insights: [], 
      start: new Date(), 
      end: new Date()
  };
  
  // Use the effective limit (max of stored totalBudget vs sum of category limits)
  const budgetLimit = analyticsLimit > 0 ? analyticsLimit : Number(budget?.totalBudget || 0);
  const percentUsed = budgetLimit > 0 ? Math.min((totalSpent / budgetLimit) * 100, 100) : 0;

  return (
    <div className="min-h-screen bg-black text-white font-sans pb-32 md:pb-8">
      <Navbar />
      
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-0 md:pt-8 pb-8">
        <NativeHeader title={budget?.name || 'Budget Details'} backUrl="/budgets" />
        
        {/* Header */}
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-8 gap-4 hidden md:flex">
            <div className="flex items-center gap-4">
                <button onClick={() => router.back()} className="p-2 hover:bg-white/10 rounded-full text-gray-400 hover:text-white transition-colors">
                    <ArrowLeft className="h-6 w-6" />
                </button>
                <div>
                     {loading || !budget ? (
                        <div className="h-8 w-64 bg-white/10 rounded animate-pulse mb-2" />
                     ) : (
                        <h1 className="text-3xl font-bold flex items-center gap-3">
                            {budget.name}
                            <button 
                                onClick={() => router.push(editUrl)}
                                className="p-1.5 bg-white/10 hover:bg-white/10 rounded-lg text-gray-400 hover:text-white transition-colors"
                            >
                                <Edit2 className="h-4 w-4" />
                            </button>
                        </h1>
                     )}
                    <div className="flex items-center gap-2 text-gray-400 text-sm">
                        {isSmart ? (
                            <>
                                <Sparkles className="h-4 w-4 text-purple-400" />
                                <span className="text-purple-300 font-medium">Smart Budget Engine</span>
                            </>
                        ) : (
                            <>
                                <Calendar className="h-4 w-4" />
                                <span>{isRecurring ? 'Recurring Budget Plan' : 'Event Budget Plan'}</span>
                            </>
                        )}
                    </div>
                </div>
            </div>

            {/* Month Selector for Recurring */}
            {isRecurring && (
                <div className="flex flex-col items-end gap-1">
                    <div className="flex items-center bg-[#1c1c1e] rounded-xl p-1 border border-white/10">
                        <button onClick={() => changeMonth(-1)} disabled={loading} className="p-2 hover:bg-white/5 rounded-lg text-gray-400 hover:text-white disabled:opacity-50">
                            <ChevronLeft className="h-5 w-5" />
                        </button>
                        <div className="px-4 font-bold min-w-[140px] text-center text-sm">
                            {viewDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
                        </div>
                        <button onClick={() => changeMonth(1)} disabled={loading} className="p-2 hover:bg-white/5 rounded-lg text-gray-400 hover:text-white disabled:opacity-50">
                            <ChevronRight className="h-5 w-5" />
                        </button>
                    </div>
                    {isSalaryMode && start && end && (
                        <div className="flex items-center gap-1.5 text-xs text-blue-400/80">
                            <Calendar className="h-3 w-3" />
                            <span>
                                {start.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                                {' – '}
                                {end.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                                {' · salary cycle'}
                            </span>
                        </div>
                    )}
                </div>
            )}
            
            {/* Date Range for Event */}
            {!isRecurring && (
                <div className="bg-[#1c1c1e] px-4 py-2 rounded-xl border border-white/10 font-mono text-sm">
                    {start.toLocaleDateString()} - {end.toLocaleDateString()}
                </div>
            )}
        </div>

        {/* Mobile Actions */}
        <div className="grid grid-cols-2 gap-3 mb-6 md:hidden">
            <button 
                  onClick={() => budget && router.push(editUrl)}
                  disabled={loading || !budget}
                  className="py-3 bg-[#1c1c1e] border border-white/10 text-white rounded-2xl font-medium flex items-center justify-center gap-2 text-sm disabled:opacity-50"
            >
                <Edit2 className="h-4 w-4" /> {isSmart ? 'Configure Plan' : 'Edit Budget'}
            </button>
             {isRecurring && (
                <div className="flex items-center justify-between bg-[#1c1c1e] rounded-2xl p-1 border border-white/10 px-2">
                    <button onClick={() => changeMonth(-1)} disabled={loading} className="p-2 hover:bg-white/5 rounded-lg text-gray-400 hover:text-white disabled:opacity-50">
                        <ChevronLeft className="h-4 w-4" />
                    </button>
                    <div className="font-bold text-xs text-center flex-1">
                        {start.toLocaleDateString('en-US', { month: 'short', year: '2-digit' })}
                    </div>
                    <button onClick={() => changeMonth(1)} disabled={loading} className="p-2 hover:bg-white/5 rounded-lg text-gray-400 hover:text-white disabled:opacity-50">
                        <ChevronRight className="h-4 w-4" />
                    </button>
                </div>
            )}
        </div>

        {/* ── Smart Budget Engine View ──────────────────────────────────── */}
        {isSmart && budget && !loading && (
            <SmartBudgetDashboard
                budget={budget}
                transactions={allTransactions}
                categories={categories}
                viewDate={viewDate}
                settings={settings}
                onEdit={() => router.push(editUrl)}
            />
        )}

        {/* ── Tab bar (only when envelope strategy is enabled) ───────────────────────── */}
        {!isSmart && budget?.budgetStrategy === 'ENVELOPE' && !loading && (
            <div className="flex gap-1 mb-6 bg-[#1c1c1e] border border-white/5 rounded-2xl p-1">
                <button
                    onClick={() => setActiveTab('analytics')}
                    className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-bold transition-all ${
                        activeTab === 'analytics'
                            ? 'bg-[#2c2c2e] text-white shadow'
                            : 'text-gray-500 hover:text-gray-300'
                    }`}
                >
                    <PieChart className="h-4 w-4" />
                    Analytics
                </button>
                <button
                    onClick={() => setActiveTab('envelopes')}
                    className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-bold transition-all ${
                        activeTab === 'envelopes'
                            ? 'bg-purple-500/20 text-purple-300 shadow'
                            : 'text-gray-500 hover:text-gray-300'
                    }`}
                >
                    <Layers className="h-4 w-4" />
                    Envelopes
                </button>
            </div>
        )}

        {/* ── Envelope View ─────────────────────────────────────────────── */}
        {!isSmart && activeTab === 'envelopes' && budget && analytics && (
            <EnvelopeView
                budget={budget}
                transactions={allTransactions}
                categories={categories}
                periodStart={analytics.start}
                periodEnd={analytics.end}
                onRefresh={fetchInitialData}
            />
        )}

        {/* ── Analytics View (default) ────────────────────────────────────── */}
        {!isSmart && activeTab === 'analytics' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            
            {/* Left Col: Overview & Insights */}
            <div className="space-y-6">
                {/* Visual Card */}
                <div className="bg-[#1c1c1e] p-6 rounded-3xl border border-white/5 shadow-lg">
                    {loading ? (
                        <>
                            <div className="flex justify-between items-end mb-4">
                                <div className="space-y-2">
                                    <div className="h-4 w-20 bg-white/10 rounded animate-pulse" />
                                    <div className="h-8 w-32 bg-white/10 rounded animate-pulse" />
                                </div>
                                <div className="space-y-2 flex flex-col items-end">
                                    <div className="h-3 w-16 bg-white/10 rounded animate-pulse" />
                                    <div className="h-4 w-24 bg-white/10 rounded animate-pulse" />
                                </div>
                            </div>
                            <div className="h-4 bg-white/10 rounded-full w-full animate-pulse mb-2" />
                            <div className="flex justify-between">
                                <div className="h-3 w-20 bg-white/10 rounded animate-pulse" />
                                <div className="h-3 w-24 bg-white/10 rounded animate-pulse" />
                            </div>
                        </>
                    ) : (
                        <>
                            <div className="flex justify-between items-end mb-4">
                                <div>
                                    <span className="text-gray-400 text-sm">Total Spend</span>
                                    <div className="text-4xl font-bold font-mono mt-1">₹{totalSpent.toLocaleString()}</div>
                                </div>
                                <div className="text-right">
                                     <span className="text-gray-400 text-xs">Total Limit</span>
                                     <div className="text-sm font-bold text-gray-300">₹{budgetLimit.toLocaleString()}</div>
                                </div>
                            </div>
                            
                            <div className="h-4 bg-white/10 rounded-full overflow-hidden mb-2">
                                <motion.div 
                                    initial={{ width: 0 }}
                                    animate={{ width: `${percentUsed}%` }}
                                    className={`h-full rounded-full ${totalSpent > budgetLimit ? 'bg-red-500' : 'bg-purple-500'}`}
                                />
                            </div>
                            <div className="flex justify-between text-xs text-gray-500">
                                <span>{Math.round(percentUsed)}% Used</span>
                                <span>₹{(Math.max(0, budgetLimit - totalSpent)).toLocaleString()} Remaining</span>
                            </div>
                        </>
                    )}
                </div>

                {/* Insights List */}
                {(loading || insights.length > 0) && (
                    <div className="space-y-3">
                        <h3 className="font-bold text-gray-400 flex items-center gap-2 pl-2">
                            <AlertCircle className="h-4 w-4 text-yellow-400" />
                            Insights & Alerts
                        </h3>
                        {loading ? (
                            [1, 2].map(i => (
                                <div key={i} className="p-4 rounded-xl border border-white/5 bg-[#1c1c1e] animate-pulse">
                                    <div className="h-4 w-32 bg-white/10 rounded mb-2" />
                                    <div className="h-3 w-full bg-white/10 rounded" />
                                </div>
                            ))
                        ) : (
                            insights.map((insight: any, idx: number) => (
                                <motion.div 
                                    key={idx}
                                    initial={{ opacity: 0, y: 10 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    transition={{ delay: idx * 0.1 }}
                                    className={`p-4 rounded-xl border ${
                                        insight.severity === 'error' ? 'bg-red-500/10 border-red-500/20 text-red-100' :
                                        insight.severity === 'warning' ? 'bg-yellow-500/10 border-yellow-500/20 text-yellow-100' :
                                        'bg-blue-500/10 border-blue-500/20 text-blue-100'
                                    }`}
                                >
                                    <div className="font-bold text-sm mb-1">{insight.title}</div>
                                    <div className="text-xs opacity-80">{insight.description}</div>
                                </motion.div>
                            ))
                        )}
                    </div>
                )}
                 
                 {/* Payment Methods */}
                 <div className="bg-[#1c1c1e] p-6 rounded-3xl border border-white/5 shadow-lg">
                     <h3 className="font-bold text-gray-400 mb-4 flex items-center gap-2">
                         <Wallet className="h-4 w-4" /> Payment Methods
                     </h3>
                     <div className="space-y-3">
                         {loading ? (
                             [1, 2, 3].map(i => (
                                 <div key={i} className="flex justify-between animate-pulse">
                                     <div className="h-4 w-24 bg-white/10 rounded" />
                                     <div className="h-4 w-16 bg-white/10 rounded" />
                                 </div>
                             ))
                         ) : (
                             paymentBreakdown.map((pm: any) => (
                                 <div key={pm.name} className="flex justify-between items-center text-sm">
                                     <div className="flex items-center gap-2">
                                         <div className="w-2 h-2 rounded-full bg-gray-500" />
                                         <span>{pm.name}</span>
                                     </div>
                                     <div className="font-mono">₹{pm.amount.toLocaleString()}</div>
                                 </div>
                             ))
                         )}
                     </div>
                 </div>

            </div>

            {/* Middle & Right Col: Visualizations */}
            <div className="lg:col-span-2 space-y-6">
                
                {/* Category Breakdown Table */}
                <div className="bg-[#1c1c1e] p-6 rounded-3xl border border-white/5 shadow-lg">
                    <h3 className="font-bold text-gray-400 mb-6 flex items-center gap-2">
                        <PieChart className="h-4 w-4 text-purple-400" />
                        Category Performance
                    </h3>
                    
                    {/* Header Row */}
                    <div className="grid grid-cols-12 text-xs text-gray-500 uppercase font-bold mb-4 px-2">
                        <div className="col-span-8">Category</div>
                        <div className="col-span-4 text-right">Spent / Limit</div>
                    </div>

                    <div className="space-y-4">
                        {loading ? (
                            [1, 2, 3, 4].map(i => (
                                <div key={i} className="p-3 bg-white/5 rounded-xl animate-pulse">
                                    <div className="grid grid-cols-12 items-center mb-2">
                                        <div className="col-span-8 flex items-center gap-3">
                                            <div className="w-8 h-8 rounded-lg bg-white/10" />
                                            <div className="h-4 w-32 bg-white/10 rounded" />
                                        </div>
                                        <div className="col-span-4 flex flex-col items-end gap-1">
                                            <div className="h-4 w-20 bg-white/10 rounded" />
                                            <div className="h-2 w-12 bg-white/10 rounded" />
                                        </div>
                                    </div>
                                    <div className="h-1.5 bg-white/10 rounded-full w-full" />
                                </div>
                            ))
                        ) : (
                            categoryBreakdown.map((cat: any) => (
                                <div key={cat.id} className="p-3 bg-black/40 rounded-xl border border-white/5">
                                    <div className="grid grid-cols-12 items-center mb-2">
                                        <div className="col-span-8 flex items-center gap-3">
                                            <div 
                                                className="w-8 h-8 rounded-lg flex items-center justify-center text-lg shadow-sm"
                                                style={{ backgroundColor: `${cat.color}20`, color: cat.color }}
                                            >
                                                {cat.icon || cat.name[0]}
                                            </div>
                                            <div>
                                                <div className="font-bold text-sm text-white">{cat.name}</div>
                                                {cat.limit === 0 && <div className="text-[10px] text-gray-500">Unplanned</div>}
                                            </div>
                                        </div>
                                        <div className="col-span-4 text-right">
                                            <div className="font-mono text-sm text-white">₹{cat.spent.toLocaleString()}</div>
                                            {cat.limit > 0 && <div className="text-[10px] text-gray-500">of ₹{cat.limit.toLocaleString()}</div>}
                                        </div>
                                    </div>
                                    
                                    {/* Progress Bar */}
                                    {cat.limit > 0 && (
                                        <div className="h-1.5 bg-white/10 rounded-full overflow-hidden w-full">
                                            <div 
                                                className={`h-full rounded-full ${cat.isOverBudget ? 'bg-red-500' : 'bg-blue-500'}`}
                                                style={{ width: `${Math.min(cat.percentage, 100)}%` }}
                                            />
                                        </div>
                                    )}
                                    {cat.isOverBudget && <div className="text-[10px] text-red-400 mt-1 font-bold text-right">Exceeded by ₹{cat.spent - cat.limit}</div>}

                                    {/* Sub-category breakdown rows */}
                                    {cat.subBreakdown && cat.subBreakdown.length > 0 && (
                                        <div className="mt-2 pl-3 border-l-2 border-white/5 space-y-1.5">
                                            {cat.subBreakdown.map((sl: any) => (
                                                <div key={sl.subCategoryId}>
                                                    <div className="flex justify-between items-center mb-0.5">
                                                        <span className="text-[11px] text-gray-400">{sl.name}</span>
                                                        <div className="text-right">
                                                            <span className={`text-[11px] font-mono ${sl.isOverBudget ? 'text-red-400' : 'text-gray-300'}`}>₹{sl.spent.toLocaleString()}</span>
                                                            <span className="text-[10px] text-gray-600 ml-1">/ ₹{sl.limit.toLocaleString()}</span>
                                                        </div>
                                                    </div>
                                                    <div className="h-1 bg-white/10 rounded-full overflow-hidden">
                                                        <div
                                                            className={`h-full rounded-full ${sl.isOverBudget ? 'bg-orange-500' : 'bg-teal-500/70'}`}
                                                            style={{ width: `${Math.min(sl.percentage, 100)}%` }}
                                                        />
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            ))
                        )}
                    </div>
                </div>

                {/* Spending Split Pie */}
                <div className="bg-[#1c1c1e] p-6 rounded-3xl border border-white/5 shadow-lg">
                     <h3 className="font-bold text-gray-400 mb-6">Distribution</h3>
                     {loading ? (
                         <div className="h-[200px] flex items-center justify-center">
                             <div className="w-32 h-32 rounded-full border-4 border-white/5 animate-pulse" />
                         </div>
                     ) : (
                         <>
                            {/* Distribution summary: spent vs remaining */}
                            {budgetLimit > 0 && (
                                <div className="flex justify-between text-xs text-gray-500 mb-3">
                                    <span>Spent: <span className="text-white font-mono">₹{totalSpent.toLocaleString()}</span></span>
                                    <span>Budget: <span className={`font-mono ${totalSpent > budgetLimit ? 'text-red-400' : 'text-green-400'}`}>₹{budgetLimit.toLocaleString()}</span></span>
                                    <span>Remaining: <span className={`font-mono ${totalSpent > budgetLimit ? 'text-red-400' : 'text-gray-300'}`}>₹{Math.max(0, budgetLimit - totalSpent).toLocaleString()}</span></span>
                                </div>
                            )}
                            <div className="h-[200px]">
                                {(() => {
                                    // Build pie data: category spending + remaining budget slice
                                    const spentCategories = categoryBreakdown.filter((c: any) => c.spent > 0);
                                    const remainingBudget = budgetLimit > 0 ? Math.max(0, budgetLimit - totalSpent) : 0;
                                    const pieData: any[] = [
                                        ...spentCategories,
                                        ...(remainingBudget > 0 ? [{ name: 'Remaining', spent: remainingBudget, color: '#374151' }] : []),
                                    ];
                                    return (
                                        <ResponsiveContainer width="100%" height="100%">
                                            <RePieChart>
                                                <Pie
                                                    data={pieData}
                                                    innerRadius={60}
                                                    outerRadius={80}
                                                    paddingAngle={4}
                                                    dataKey="spent"
                                                    stroke="none"
                                                >
                                                    {pieData.map((entry: any, index: number) => (
                                                        <Cell key={`cell-${index}`} fill={entry.color} stroke="none" />
                                                    ))}
                                                </Pie>
                                                <ReTooltip 
                                                    contentStyle={{ backgroundColor: '#09090b', borderColor: '#27272a', color: '#fff', borderRadius: '12px', fontSize: '12px' }}
                                                    itemStyle={{ color: '#fff' }} 
                                                    formatter={(value: any) => `₹${Number(value).toLocaleString()}`}
                                                />
                                                <Legend wrapperStyle={{ paddingTop: '20px', fontSize: '12px' }} iconType="circle" />
                                            </RePieChart>
                                        </ResponsiveContainer>
                                    );
                                })()}
                            </div>
                            <PieChartDetailsList 
                                data={[
                                    ...categoryBreakdown
                                        .filter((c: any) => c.spent > 0)
                                        .map((c: any) => ({ name: c.name, value: c.spent, color: c.color })),
                                    ...(budgetLimit > totalSpent && budgetLimit > 0
                                        ? [{ name: 'Remaining', value: Math.max(0, budgetLimit - totalSpent), color: '#374151' }]
                                        : []),
                                ]} 
                            />
                         </>
                     )}
                </div>

            </div>
        </div>
        )}

      </main>
    </div>
  );
}
