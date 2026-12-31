'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import Navbar from '@/components/Navbar';
import NativeHeader from '@/components/dashboard/NativeHeader';
import MultiSelect from '@/components/ui/MultiSelect';
import {
  useAccounts,
  useBudgets,
  useCategories,
  useCreditCards,
  useHouseholdSettings,
  usePiggyBank,
  useTransactions,
} from '@/hooks/useLocalData';
import { usePortfolio } from '@/hooks/usePortfolio';
import { computePiggyNetFlow, getUnaccountableCategoryIds } from '@/lib/analytics';
import {
  buildDateWindow,
  computeDeepAnalytics,
  type AnalyticsRange,
  type CategoryStat,
} from '@/lib/analytics-insights';
import ExpensesOverviewTab from '@/components/analytics/ExpensesOverviewTab';
import ExpensesTrendsTab from '@/components/analytics/ExpensesTrendsTab';
import ExpensesCategoriesTab from '@/components/analytics/ExpensesCategoriesTab';
import ExpensesInsightsTab from '@/components/analytics/ExpensesInsightsTab';
import PortfolioAnalyticsTab from '@/components/analytics/PortfolioAnalyticsTab';
import { formatINR } from '@/components/analytics/shared';
import {
  Activity,
  BarChart2,
  Briefcase,
  Calendar,
  ExternalLink,
  FileDown,
  Filter,
  PieChart as PieIcon,
  RefreshCw,
  RotateCcw,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { format } from 'date-fns';
import clsx from 'clsx';

type ExpensesSubTab = 'OVERVIEW' | 'TRENDS' | 'CATEGORIES' | 'INSIGHTS';

const RANGE_OPTIONS: { value: AnalyticsRange; label: string }[] = [
  { value: 'THIS_MONTH', label: 'This Mo' },
  { value: '30D', label: '30D' },
  { value: '3M', label: '3M' },
  { value: '6M', label: '6M' },
  { value: '1Y', label: '1Y' },
  { value: 'ALL', label: 'All' },
  { value: 'CUSTOM', label: 'Custom' },
];

export default function AnalyticsPage() {
  const [view, setView] = useState<'EXPENSES' | 'PORTFOLIO'>('EXPENSES');
  const [subTab, setSubTab] = useState<ExpensesSubTab>('OVERVIEW');
  const [range, setRange] = useState<AnalyticsRange>('THIS_MONTH');
  const [showFilters, setShowFilters] = useState(false);

  const todayStr = new Date().toISOString().substring(0, 10);
  const firstOfMonthStr = new Date(
    new Date().getFullYear(),
    new Date().getMonth(),
    1
  )
    .toISOString()
    .substring(0, 10);
  const [customStart, setCustomStart] = useState(firstOfMonthStr);
  const [customEnd, setCustomEnd] = useState(todayStr);

  // Filters
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>([]);
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([]);

  // Category drilldown + inline transaction inspector modal
  const [drilldownCategoryId, setDrilldownCategoryId] = useState<string | null>(null);
  const [inspectCategory, setInspectCategory] = useState<{
    id: string;
    name: string;
  } | null>(null);

  // Local-first data hooks
  const { transactions, loading: txLoading } = useTransactions();
  const { categories, loading: catLoading } = useCategories();
  const { accounts } = useAccounts();
  const { creditCards } = useCreditCards();
  const { budgets } = useBudgets();
  const { settings } = useHouseholdSettings();
  const { piggy } = usePiggyBank();
  const loading = txLoading || catLoading;

  // Portfolio data
  const {
    holdings,
    summary: portfolioSummary,
    analytics: portfolioAnalytics,
    insights: portfolioInsights,
    transactions: stockTransactions,
    loading: portfolioLoading,
  } = usePortfolio();

  const dateWindow = useMemo(
    () => buildDateWindow(range, customStart, customEnd, transactions),
    [range, customStart, customEnd, transactions]
  );

  const piggySavedInWindow = useMemo(() => {
    if (!piggy) return 0;
    const inRange = transactions.filter((t) => {
      const d = new Date(t.date);
      return d >= dateWindow.start && d <= dateWindow.end;
    });
    return computePiggyNetFlow(inRange, piggy.id);
  }, [transactions, piggy, dateWindow]);

  const unaccountableCategoryIds = useMemo(
    () => getUnaccountableCategoryIds(categories),
    [categories]
  );

  const categoryOptions = useMemo(
    () =>
      categories
        .filter((c) => !c.isUnaccountable && c.type !== 'INCOME')
        .map((c) => ({ id: c.id, label: c.name, color: c.color })),
    [categories]
  );

  const tagOptions = useMemo(() => {
    const tagSet = new Set<string>();
    for (const t of transactions) {
      if (!t.tags) continue;
      const d = new Date(t.date);
      if (d < dateWindow.start || d > dateWindow.end) continue;
      const hasAccountable =
        t.isSplit && t.splits && t.splits.length > 0
          ? t.splits.some(
              (s) => !s.categoryId || !unaccountableCategoryIds.has(s.categoryId)
            )
          : !t.categoryId || !unaccountableCategoryIds.has(t.categoryId);
      if (hasAccountable) t.tags.forEach((tag) => tagSet.add(tag));
    }
    return Array.from(tagSet)
      .sort()
      .map((tag) => ({ id: tag, label: tag }));
  }, [transactions, dateWindow, unaccountableCategoryIds]);

  const accountOptions = useMemo(() => {
    const accOpts = accounts
      .filter((a) => !a.isArchived)
      .map((a) => ({ id: a.id, label: a.name, color: '#3b82f6' }));
    const cardOpts = creditCards
      .filter((c) => !c.isArchived)
      .map((c) => ({
        id: c.id,
        label: `${c.name || c.bankName || 'Card'} (Card)`,
        color: '#f59e0b',
      }));
    return [...accOpts, ...cardOpts];
  }, [accounts, creditCards]);

  const activeFilterCount =
    (selectedCategoryIds.length > 0 ? 1 : 0) +
    (selectedTagIds.length > 0 ? 1 : 0) +
    (selectedAccountIds.length > 0 ? 1 : 0);

  const resetFilters = () => {
    setSelectedCategoryIds([]);
    setSelectedTagIds([]);
    setSelectedAccountIds([]);
    setDrilldownCategoryId(null);
  };

  const toggleTagFilter = (tag: string) => {
    setSelectedTagIds((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  // Run deep analytics engine
  const analyticsData = useMemo(
    () =>
      computeDeepAnalytics({
        transactions,
        categories,
        accounts,
        creditCards,
        budgets,
        settings,
        window: dateWindow,
        filters: {
          categoryIds: selectedCategoryIds,
          tagIds: selectedTagIds,
          accountIds: selectedAccountIds,
        },
      }),
    [
      transactions,
      categories,
      accounts,
      creditCards,
      budgets,
      settings,
      dateWindow,
      selectedCategoryIds,
      selectedTagIds,
      selectedAccountIds,
    ]
  );

  // Transactions matching the inspected category (including splits!)
  const inspectedTransactions = useMemo(() => {
    if (!inspectCategory) return [];
    const targetId = inspectCategory.id;
    const catMap = new Map(categories.map((c) => [c.id, c]));
    const accMap = new Map([
      ...accounts.map((a) => [a.id, a.name] as const),
      ...creditCards.map(
        (c) => [c.id, c.name || c.bankName || 'Card'] as const
      ),
    ]);

    return analyticsData.accountableExpenseTransactions
      .map((t) => {
        if (t.isSplit && t.splits && t.splits.length > 0) {
          const matchingAmt = t.splits
            .filter((s) => (s.categoryId || 'uncategorized') === targetId)
            .reduce((s, x) => s + x.amount, 0);
          if (matchingAmt <= 0) return null;
          return {
            id: t.id,
            date: t.date,
            description: t.description || `${inspectCategory.name} (split)`,
            amount: matchingAmt,
            subLabel: 'Split portion',
            accountName: accMap.get(t.accountId) || 'Account',
            tags: t.tags || [],
          };
        }
        if ((t.categoryId || 'uncategorized') !== targetId) return null;
        const cat = t.categoryId ? catMap.get(t.categoryId) : undefined;
        const subName = cat?.subCategories?.find(
          (sc) => sc.id === t.subCategoryId
        )?.name;
        return {
          id: t.id,
          date: t.date,
          description: t.description || cat?.name || 'Expense',
          amount: t.amount,
          subLabel: subName,
          accountName: accMap.get(t.accountId) || 'Account',
          tags: t.tags || [],
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [inspectCategory, analyticsData, categories, accounts, creditCards]);

  const handleSelectCategoryFromOverview = (cat: CategoryStat) => {
    if (cat.hasSubCategories) {
      setDrilldownCategoryId(cat.categoryId);
      setSubTab('CATEGORIES');
    } else {
      setInspectCategory({ id: cat.categoryId, name: cat.name });
    }
  };

  return (
    <div className="min-h-screen bg-black text-white font-sans pb-32 relative overflow-x-clip">
      {/* Subtle Ambient Cockpit Glow */}
      <div className="pointer-events-none fixed inset-x-0 top-0 h-80 bg-gradient-to-b from-blue-600/[0.07] via-purple-600/[0.04] to-transparent" />

      <Navbar />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-5 pt-0 md:pt-6 relative z-10">
        <NativeHeader title="Analytics" />

        {/* ── Header & Primary Controls ─────────────────────────────────── */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="hidden md:block">
            <h1 className="text-3xl font-bold text-white tracking-tight flex items-center gap-3">
              Analytics Cockpit
              <span className="text-[11px] font-mono font-semibold px-2.5 py-1 rounded-full bg-white/5 border border-white/10 text-gray-300">
                {view === 'EXPENSES'
                  ? `${dateWindow.label} · ${dateWindow.prevLabel}`
                  : `${portfolioSummary.totalHoldings} holdings`}
              </span>
            </h1>
            <p className="text-sm text-gray-400 mt-1">
              Deep financial charts, spending pace, behavior patterns & actionable insights.
            </p>
          </div>

          <div className="flex items-center gap-2 w-full md:w-auto">
            {/* Primary View Toggle */}
            <div className="flex bg-[#1c1c1e]/80 backdrop-blur-xl p-1 rounded-2xl border border-white/5 flex-1 md:flex-none">
              <button
                onClick={() => setView('EXPENSES')}
                className={clsx(
                  'flex-1 md:flex-none flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-bold transition-all',
                  view === 'EXPENSES'
                    ? 'bg-gradient-to-r from-blue-500 to-purple-600 text-white shadow-lg shadow-blue-900/30'
                    : 'text-gray-400 hover:text-white'
                )}
              >
                <BarChart2 className="w-4 h-4" /> Spending
              </button>
              <button
                onClick={() => setView('PORTFOLIO')}
                className={clsx(
                  'flex-1 md:flex-none flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-bold transition-all',
                  view === 'PORTFOLIO'
                    ? 'bg-gradient-to-r from-blue-500 to-purple-600 text-white shadow-lg shadow-blue-900/30'
                    : 'text-gray-400 hover:text-white'
                )}
              >
                <Briefcase className="w-4 h-4" /> Portfolio
              </button>
            </div>

            <Link
              href="/reports"
              title="Export PDF / Excel Reports"
              className="p-2.5 rounded-2xl bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 text-gray-300 hover:text-white hover:bg-white/10 transition-colors shrink-0"
            >
              <FileDown className="w-5 h-5" />
            </Link>
          </div>
        </div>

        {/* ── Spending Controls: Date Range + Filters + Sub-tabs ────────── */}
        {view === 'EXPENSES' && (
          <div className="space-y-3">
            {/* Date Range Row + Filter Toggle */}
            <div className="flex flex-col sm:flex-row gap-2.5 sm:items-center justify-between">
              <div className="flex items-center gap-1 overflow-x-auto pb-0.5 sm:pb-0 bg-[#1c1c1e]/80 backdrop-blur-xl p-1 rounded-2xl border border-white/5">
                {RANGE_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    onClick={() => setRange(opt.value)}
                    className={clsx(
                      'px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all shrink-0',
                      range === opt.value
                        ? 'bg-white/15 text-white shadow-sm'
                        : 'text-gray-400 hover:text-white'
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <span className="text-[11px] font-mono text-gray-500 md:hidden truncate flex-1">
                  {dateWindow.label}
                </span>
                {activeFilterCount > 0 && (
                  <button
                    onClick={resetFilters}
                    className="flex items-center gap-1 px-3 py-2 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-300 text-xs font-semibold hover:bg-red-500/20 transition-colors shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Reset
                  </button>
                )}
                <button
                  onClick={() => setShowFilters((s) => !s)}
                  className={clsx(
                    'flex items-center gap-1.5 px-3.5 py-2 rounded-2xl text-xs font-semibold border transition-colors shrink-0',
                    showFilters || activeFilterCount > 0
                      ? 'bg-blue-500/15 border-blue-500/30 text-blue-300'
                      : 'bg-[#1c1c1e]/80 border-white/5 text-gray-300 hover:bg-white/10'
                  )}
                >
                  <Filter className="w-3.5 h-3.5" />
                  Filters
                  {activeFilterCount > 0 && (
                    <span className="w-4 h-4 rounded-full bg-blue-500 text-white text-[10px] font-bold flex items-center justify-center">
                      {activeFilterCount}
                    </span>
                  )}
                </button>
              </div>
            </div>

            {/* Custom Date Pickers */}
            <AnimatePresence>
              {range === 'CUSTOM' && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className="overflow-hidden"
                >
                  <div className="flex items-center gap-3 bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/10 rounded-2xl px-4 py-3">
                    <Calendar className="w-4 h-4 text-blue-400 shrink-0" />
                    <input
                      type="date"
                      value={customStart}
                      max={customEnd}
                      onChange={(e) => setCustomStart(e.target.value)}
                      className="flex-1 bg-white/5 border border-white/10 rounded-xl px-3 py-1.5 text-white text-xs font-mono focus:outline-none focus:border-blue-500"
                    />
                    <span className="text-gray-600 text-xs">→</span>
                    <input
                      type="date"
                      value={customEnd}
                      min={customStart}
                      max={todayStr}
                      onChange={(e) => setCustomEnd(e.target.value)}
                      className="flex-1 bg-white/5 border border-white/10 rounded-xl px-3 py-1.5 text-white text-xs font-mono focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Collapsible Filter Panel */}
            <AnimatePresence>
              {showFilters && (
                <motion.div
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 p-3 rounded-3xl bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 relative z-30"
                >
                  <MultiSelect
                    label="Categories"
                    options={categoryOptions}
                    selectedIds={selectedCategoryIds}
                    onChange={setSelectedCategoryIds}
                    placeholder="All Categories"
                  />
                  <MultiSelect
                    label="Accounts & Cards"
                    options={accountOptions}
                    selectedIds={selectedAccountIds}
                    onChange={setSelectedAccountIds}
                    placeholder="All Accounts"
                  />
                  <MultiSelect
                    label="Tags / Occasions"
                    options={tagOptions}
                    selectedIds={selectedTagIds}
                    onChange={setSelectedTagIds}
                    placeholder={
                      tagOptions.length > 0 ? 'All Tags' : 'No tags in range'
                    }
                  />
                </motion.div>
              )}
            </AnimatePresence>

            {/* Active Tag Pill Indicator */}
            {selectedTagIds.length > 0 && !showFilters && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-gray-500">Filtered tags:</span>
                {selectedTagIds.map((tag) => (
                  <button
                    key={tag}
                    onClick={() => toggleTagFilter(tag)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-teal-500/15 border border-teal-500/30 text-teal-300 text-xs font-medium"
                  >
                    #{tag} <X className="w-3 h-3" />
                  </button>
                ))}
              </div>
            )}

            {/* Section Sub-tabs */}
            <div className="flex gap-1.5 overflow-x-auto pb-0.5">
              {(
                [
                  { id: 'OVERVIEW', label: 'Overview', icon: Activity },
                  { id: 'TRENDS', label: 'Trends', icon: TrendingUp },
                  { id: 'CATEGORIES', label: 'Categories', icon: PieIcon },
                  {
                    id: 'INSIGHTS',
                    label: 'Insights & Habits',
                    icon: Sparkles,
                    badge: analyticsData.insights.length,
                  },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = subTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => setSubTab(tab.id)}
                    className={clsx(
                      'flex items-center gap-2 px-4 py-2 rounded-2xl text-xs font-bold whitespace-nowrap transition-all border shrink-0',
                      active
                        ? 'bg-gradient-to-r from-blue-500/20 to-purple-600/20 border-blue-500/40 text-white shadow-lg shadow-blue-950/30'
                        : 'bg-[#1c1c1e]/60 border-white/5 text-gray-400 hover:text-white hover:bg-[#1c1c1e]'
                    )}
                  >
                    <Icon
                      className={clsx(
                        'w-3.5 h-3.5',
                        active ? 'text-blue-400' : 'text-gray-500'
                      )}
                    />
                    {tab.label}
                    {'badge' in tab && tab.badge > 0 && (
                      <span
                        className={clsx(
                          'px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold',
                          active
                            ? 'bg-purple-500/30 text-purple-200'
                            : 'bg-white/10 text-gray-300'
                        )}
                      >
                        {tab.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* ── Main Content ──────────────────────────────────────────────── */}
        {view === 'EXPENSES' ? (
          loading ? (
            <AnalyticsSkeleton />
          ) : (
            <AnimatePresence mode="wait">
              <motion.div
                key={subTab}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18 }}
              >
                {subTab === 'OVERVIEW' && (
                  <ExpensesOverviewTab
                    data={analyticsData}
                    piggySaved={piggySavedInWindow}
                    onSelectCategory={handleSelectCategoryFromOverview}
                    onJumpToTab={(t) => setSubTab(t)}
                  />
                )}
                {subTab === 'TRENDS' && (
                  <ExpensesTrendsTab data={analyticsData} />
                )}
                {subTab === 'CATEGORIES' && (
                  <ExpensesCategoriesTab
                    data={analyticsData}
                    drilldownCategoryId={drilldownCategoryId}
                    onSetDrilldown={setDrilldownCategoryId}
                    onInspectCategoryTx={(id, name) =>
                      setInspectCategory({ id, name })
                    }
                    onToggleTagFilter={toggleTagFilter}
                    activeTags={selectedTagIds}
                  />
                )}
                {subTab === 'INSIGHTS' && (
                  <ExpensesInsightsTab data={analyticsData} />
                )}
              </motion.div>
            </AnimatePresence>
          )
        ) : portfolioLoading ? (
          <div className="flex justify-center py-24">
            <RefreshCw className="animate-spin h-8 w-8 text-blue-400" />
          </div>
        ) : (
          <PortfolioAnalyticsTab
            holdings={holdings}
            summary={portfolioSummary}
            analytics={portfolioAnalytics}
            insights={portfolioInsights}
            transactions={stockTransactions}
          />
        )}
      </main>

      {/* ── Inline Category Transaction Inspector Modal ─────────────────── */}
      <AnimatePresence>
        {inspectCategory && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setInspectCategory(null)}
          >
            <motion.div
              initial={{ y: 40, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 40, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-lg max-h-[82vh] bg-[#1c1c1e] border border-white/10 rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden"
            >
              <div className="flex items-center justify-between p-5 border-b border-white/5">
                <div>
                  <h3 className="text-lg font-bold text-white">
                    {inspectCategory.name}
                  </h3>
                  <p className="text-xs text-gray-400 font-mono mt-0.5">
                    {inspectedTransactions.length} transactions ·{' '}
                    {formatINR(
                      inspectedTransactions.reduce((s, t) => s + t.amount, 0)
                    )}
                  </p>
                </div>
                <button
                  onClick={() => setInspectCategory(null)}
                  className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-gray-400 hover:text-white transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto divide-y divide-white/5 px-5">
                {inspectedTransactions.length > 0 ? (
                  inspectedTransactions.map((tx) => (
                    <div
                      key={`${tx.id}-${tx.amount}`}
                      className="py-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white truncate">
                          {tx.description}
                        </p>
                        <p className="text-xs text-gray-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
                          <span>{format(new Date(tx.date), 'd MMM yyyy')}</span>
                          <span>·</span>
                          <span>{tx.accountName}</span>
                          {tx.subLabel && (
                            <>
                              <span>·</span>
                              <span className="text-blue-400">{tx.subLabel}</span>
                            </>
                          )}
                        </p>
                      </div>
                      <span className="text-sm font-mono font-bold text-white tabular-nums shrink-0">
                        {formatINR(tx.amount)}
                      </span>
                    </div>
                  ))
                ) : (
                  <p className="py-10 text-center text-sm text-gray-500">
                    No matching expense transactions in this window.
                  </p>
                )}
              </div>
              <div className="p-4 border-t border-white/5 flex justify-end">
                <Link
                  href="/transactions"
                  className="text-xs font-semibold text-blue-400 hover:text-blue-300 flex items-center gap-1"
                >
                  Open full activity log <ExternalLink className="w-3.5 h-3.5" />
                </Link>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function AnalyticsSkeleton() {
  return (
    <div className="space-y-4 animate-pulse">
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        {[...Array(6)].map((_, i) => (
          <div
            key={i}
            className="h-28 rounded-3xl bg-[#1c1c1e]/80 border border-white/5"
          />
        ))}
      </div>
      <div className="h-40 rounded-3xl bg-[#1c1c1e]/80 border border-white/5" />
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 h-72 rounded-3xl bg-[#1c1c1e]/80 border border-white/5" />
        <div className="lg:col-span-5 h-72 rounded-3xl bg-[#1c1c1e]/80 border border-white/5" />
      </div>
    </div>
  );
}
