'use client';

import { useState, useMemo } from 'react';
import Navbar from '../../components/Navbar';
import NativeHeader from '../../components/dashboard/NativeHeader';
import TransactionModal from '../../components/TransactionModal';
import CalendarView from '../../components/CalendarView';
import DayDetailsModal from '../../components/DayDetailsModal';
import TransactionList from '../../components/TransactionList';
import QuickEditModal from '../../components/QuickEditModal';
import {
  useTransactions,
  useAccounts,
  useCreditCards,
  useCategories,
} from '../../hooks/useLocalData';
import { getSplitCategoryLabel } from '../../lib/split-utils';
import {
  Plus,
  List,
  LayoutGrid,
  SlidersHorizontal,
  Search,
  X,
  TrendingUp,
  TrendingDown,
  Layers,
  RotateCcw,
} from 'lucide-react';
import clsx from 'clsx';
import { motion, AnimatePresence } from 'framer-motion';

type PeriodFilter = 'ALL' | 'THIS_MONTH' | '30D' | '3M';

const fmtINR = (n: number) => `₹${Math.abs(Math.round(n)).toLocaleString('en-IN')}`;

export default function TransactionsPage() {
  const {
    transactions,
    loading: txLoading,
    addTransaction,
    deleteTransaction,
    updateTransaction,
  } = useTransactions();
  const { accounts, loading: accLoading } = useAccounts();
  const { creditCards, loading: ccLoading } = useCreditCards();
  const { categories } = useCategories();
  const loading = txLoading || accLoading || ccLoading;

  const [viewMode, setViewMode] = useState<'LIST' | 'CALENDAR'>('LIST');
  const [currentMonth, setCurrentMonth] = useState(new Date());

  // Modals
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingTransaction, setEditingTransaction] = useState<any>(null);
  const [startModalInSplit, setStartModalInSplit] = useState(false);
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [isDayDetailsOpen, setIsDayDetailsOpen] = useState(false);
  const [quickEditTransaction, setQuickEditTransaction] = useState<any>(null);
  const [isQuickEditOpen, setIsQuickEditOpen] = useState(false);

  // Filters
  const [showFilters, setShowFilters] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [periodFilter, setPeriodFilter] = useState<PeriodFilter>('ALL');
  const [filterType, setFilterType] = useState('ALL');
  const [filterCategories, setFilterCategories] = useState<string[]>([]);
  const [filterAccounts, setFilterAccounts] = useState<string[]>([]);

  const allAccounts = useMemo(() => {
    const ccs = creditCards.map((c) => ({
      id: c.id,
      name: c.name || c.bankName || 'Credit Card',
      currency: 'INR',
      type: 'CREDIT_CARD',
    }));
    return [...accounts, ...ccs];
  }, [accounts, creditCards]);

  const accountMap = useMemo(() => {
    const map: Record<string, any> = {};
    allAccounts.forEach((acc) => {
      map[acc.id] = acc;
    });
    return map;
  }, [allAccounts]);

  const categoryMap = useMemo(() => {
    const map: Record<string, string> = {};
    categories.forEach((c) => {
      map[c.id] = c.name;
    });
    return map;
  }, [categories]);

  const handleCreate = (date?: Date) => {
    setStartModalInSplit(false);
    setEditingTransaction(date ? { date: date.toISOString() } : null);
    setIsModalOpen(true);
  };

  const handleEdit = (t: any, options?: { startInSplit?: boolean }) => {
    setStartModalInSplit(Boolean(options?.startInSplit));
    setEditingTransaction(t);
    setIsModalOpen(true);
    setIsDayDetailsOpen(false);
  };

  const handleModalSubmit = async (data: any) => {
    if (editingTransaction?.id) {
      await updateTransaction(editingTransaction.id, data);
    } else {
      await addTransaction(data);
    }
    setEditingTransaction(null);
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Delete this transaction? This will revert the account balance.'))
      return;
    try {
      await deleteTransaction(id);
    } catch (error) {
      console.error('Failed to delete transaction', error);
      alert('Failed to delete transaction');
    }
  };

  const handleTypeChange = async (id: string, type: 'INVESTMENT' | 'DEBT') => {
    try {
      await updateTransaction(id, { type });
    } catch (err) {
      console.error('Failed to update transaction type', err);
    }
  };

  const filteredTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const now = new Date();
    let minDate: Date | null = null;
    if (periodFilter === 'THIS_MONTH') {
      minDate = new Date(now.getFullYear(), now.getMonth(), 1);
    } else if (periodFilter === '30D') {
      minDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29);
    } else if (periodFilter === '3M') {
      minDate = new Date(now.getFullYear(), now.getMonth() - 2, 1);
    }
    if (minDate) minDate.setHours(0, 0, 0, 0);

    return transactions.filter((t) => {
      if (minDate && new Date(t.date) < minDate) return false;
      if (filterType !== 'ALL' && t.type !== filterType) return false;
      if (
        filterCategories.length > 0 &&
        !(
          (t.categoryId && filterCategories.includes(t.categoryId)) ||
          (t.isSplit &&
            t.splits?.some((s) => filterCategories.includes(s.categoryId)))
        )
      ) {
        return false;
      }
      if (filterAccounts.length > 0 && !filterAccounts.includes(t.accountId)) {
        return false;
      }
      if (q) {
        const desc = (t.description || '').toLowerCase();
        const cat = (t.categoryId ? categoryMap[t.categoryId] || '' : '').toLowerCase();
        const acc = (accountMap[t.accountId]?.name || '').toLowerCase();
        const tagMatch = (t.tags || []).some((tag) =>
          tag.toLowerCase().includes(q.replace(/^#/, ''))
        );
        const splitMatch = Boolean(
          t.isSplit &&
            t.splits?.some((s) => {
              const splitLabel = getSplitCategoryLabel(s, categories).toLowerCase();
              const splitNote = (s.note || '').toLowerCase();
              return splitLabel.includes(q) || splitNote.includes(q);
            })
        );
        if (
          !desc.includes(q) &&
          !cat.includes(q) &&
          !acc.includes(q) &&
          !tagMatch &&
          !splitMatch
        ) {
          return false;
        }
      }
      return true;
    });
  }, [
    transactions,
    periodFilter,
    filterType,
    filterCategories,
    filterAccounts,
    searchQuery,
    categoryMap,
    accountMap,
    categories,
  ]);

  // Live summary of current filtered set
  const summary = useMemo(() => {
    let inflow = 0;
    let outflow = 0;
    for (const t of filteredTransactions) {
      if (t.type === 'INCOME') inflow += t.amount;
      else if (t.type === 'EXPENSE' || t.type === 'INVESTMENT' || t.type === 'DEBT') {
        outflow += t.amount;
      }
    }
    return { inflow, outflow, net: inflow - outflow, count: filteredTransactions.length };
  }, [filteredTransactions]);

  const toggleCategory = (catId: string) => {
    setFilterCategories((prev) =>
      prev.includes(catId) ? prev.filter((id) => id !== catId) : [...prev, catId]
    );
  };

  const toggleAccount = (accId: string) => {
    setFilterAccounts((prev) =>
      prev.includes(accId) ? prev.filter((id) => id !== accId) : [...prev, accId]
    );
  };

  const resetAllFilters = () => {
    setSearchQuery('');
    setPeriodFilter('ALL');
    setFilterType('ALL');
    setFilterCategories([]);
    setFilterAccounts([]);
  };

  const handleDateSelect = (date: Date) => {
    setSelectedDate(date);
    setIsDayDetailsOpen(true);
  };

  const handleQuickEdit = (t: any) => {
    setQuickEditTransaction(t);
    setIsQuickEditOpen(true);
  };

  const selectedDayTransactions = useMemo(() => {
    if (!selectedDate) return [];
    return filteredTransactions.filter((t) => {
      const tDate = new Date(t.date);
      return (
        tDate.getDate() === selectedDate.getDate() &&
        tDate.getMonth() === selectedDate.getMonth() &&
        tDate.getFullYear() === selectedDate.getFullYear()
      );
    });
  }, [selectedDate, filteredTransactions]);

  const activeChipFilterCount =
    (filterCategories.length > 0 ? 1 : 0) + (filterAccounts.length > 0 ? 1 : 0);
  const hasAnyFilter =
    activeChipFilterCount > 0 ||
    filterType !== 'ALL' ||
    periodFilter !== 'ALL' ||
    searchQuery.trim().length > 0;

  return (
    <div className="min-h-screen bg-black text-white font-sans pb-32 md:pb-12 relative overflow-x-clip">
      <div className="pointer-events-none fixed inset-x-0 top-0 h-72 bg-gradient-to-b from-blue-600/[0.06] via-purple-600/[0.03] to-transparent" />
      <Navbar />

      <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-0 md:pt-6 space-y-5 relative z-10">
        <NativeHeader title="Transactions" />

        {/* Desktop Header & Controls */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="hidden md:block">
            <h1 className="text-3xl font-bold text-white tracking-tight">
              Transactions
            </h1>
            <p className="text-sm text-gray-400 mt-1">
              Search, filter, edit, or browse your activity in list or calendar view.
            </p>
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-2.5 w-full sm:w-auto">
            {/* Period Quick Toggle */}
            <div className="flex bg-[#1c1c1e]/80 backdrop-blur-xl rounded-2xl p-1 border border-white/5 overflow-x-auto">
              {(
                [
                  { id: 'ALL', label: 'All' },
                  { id: 'THIS_MONTH', label: 'Month' },
                  { id: '30D', label: '30D' },
                  { id: '3M', label: '3M' },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  onClick={() => setPeriodFilter(p.id)}
                  className={clsx(
                    'px-3 py-1.5 rounded-xl text-xs font-semibold transition-all whitespace-nowrap',
                    periodFilter === p.id
                      ? 'bg-white/15 text-white'
                      : 'text-gray-400 hover:text-white'
                  )}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {/* List / Calendar Switch */}
            <div className="flex bg-[#1c1c1e]/80 backdrop-blur-xl rounded-2xl p-1 border border-white/5 shrink-0">
              <button
                onClick={() => setViewMode('LIST')}
                aria-label="List view"
                className={clsx(
                  'p-2 rounded-xl transition-all',
                  viewMode === 'LIST'
                    ? 'bg-gradient-to-r from-blue-500 to-purple-600 text-white shadow-md'
                    : 'text-gray-400 hover:text-white'
                )}
              >
                <List className="w-4 h-4" />
              </button>
              <button
                onClick={() => setViewMode('CALENDAR')}
                aria-label="Calendar view"
                className={clsx(
                  'p-2 rounded-xl transition-all',
                  viewMode === 'CALENDAR'
                    ? 'bg-gradient-to-r from-blue-500 to-purple-600 text-white shadow-md'
                    : 'text-gray-400 hover:text-white'
                )}
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
            </div>

            {/* Desktop Add Button */}
            <button
              onClick={() => handleCreate()}
              className="hidden md:flex items-center gap-1.5 px-4 py-2.5 rounded-2xl bg-gradient-to-r from-blue-500 to-purple-600 text-white text-xs font-bold shadow-lg shadow-purple-900/25 hover:opacity-95 transition-all shrink-0"
            >
              <Plus className="w-4 h-4" /> Add New
            </button>
          </div>
        </div>

        {/* Live Summary Strip */}
        <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
          <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-2xl p-3.5 sm:p-4">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-gray-400">
              <TrendingUp className="w-3.5 h-3.5 text-emerald-400" /> Inflow
            </div>
            <p className="text-base sm:text-xl font-bold font-mono tabular-nums text-emerald-400 mt-1 truncate">
              {fmtINR(summary.inflow)}
            </p>
          </div>
          <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-2xl p-3.5 sm:p-4">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-gray-400">
              <TrendingDown className="w-3.5 h-3.5 text-rose-400" /> Outflow
            </div>
            <p className="text-base sm:text-xl font-bold font-mono tabular-nums text-white mt-1 truncate">
              {fmtINR(summary.outflow)}
            </p>
          </div>
          <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-2xl p-3.5 sm:p-4">
            <div className="flex items-center justify-between gap-1 text-[10px] font-bold uppercase tracking-wider text-gray-400">
              <span className="flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-blue-400" /> Net
              </span>
              <span className="font-mono text-gray-500">{summary.count} tx</span>
            </div>
            <p
              className={clsx(
                'text-base sm:text-xl font-bold font-mono tabular-nums mt-1 truncate',
                summary.net >= 0 ? 'text-blue-400' : 'text-orange-400'
              )}
            >
              {summary.net < 0 ? '-' : ''}
              {fmtINR(summary.net)}
            </p>
          </div>
        </div>

        {/* Search + Filter Bar */}
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-gray-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search description, category, account, or #tag..."
                className="w-full bg-white/5 border border-white/10 rounded-2xl pl-10 pr-9 py-2.5 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-blue-500 transition-colors"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-white"
                  aria-label="Clear search"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <button
              onClick={() => setShowFilters((s) => !s)}
              className={clsx(
                'flex items-center gap-1.5 px-3.5 py-2.5 rounded-2xl text-xs font-semibold border transition-colors shrink-0',
                showFilters || activeChipFilterCount > 0
                  ? 'bg-blue-500/15 border-blue-500/35 text-blue-300'
                  : 'bg-[#1c1c1e]/80 border-white/5 text-gray-300 hover:bg-white/10'
              )}
            >
              <SlidersHorizontal className="w-4 h-4" />
              <span className="hidden sm:inline">Filters</span>
              {activeChipFilterCount > 0 && (
                <span className="w-4 h-4 rounded-full bg-blue-500 text-white text-[10px] font-bold flex items-center justify-center">
                  {activeChipFilterCount}
                </span>
              )}
            </button>

            {hasAnyFilter && (
              <button
                onClick={resetAllFilters}
                title="Reset all filters"
                className="p-2.5 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-300 hover:bg-red-500/20 transition-colors shrink-0"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Type Filter Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-hide">
            {[
              { id: 'ALL', label: 'All Types' },
              { id: 'EXPENSE', label: 'Expense' },
              { id: 'INCOME', label: 'Income' },
              { id: 'TRANSFER', label: 'Transfer' },
              { id: 'INVESTMENT', label: 'Investment' },
              { id: 'DEBT', label: 'Debt' },
            ].map((type) => (
              <button
                key={type.id}
                onClick={() => {
                  if (navigator.vibrate) navigator.vibrate(5);
                  setFilterType(type.id);
                }}
                className={clsx(
                  'flex-shrink-0 px-4 py-1.5 rounded-xl text-xs font-bold transition-all border',
                  filterType === type.id
                    ? 'bg-gradient-to-r from-blue-500 to-purple-600 text-white border-transparent shadow-md'
                    : 'bg-[#1c1c1e]/80 text-gray-400 border-white/5 hover:text-white hover:border-white/15'
                )}
              >
                {type.label}
              </button>
            ))}
          </div>

          {/* Collapsible Filter Panel */}
          <AnimatePresence>
            {showFilters && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                className="overflow-hidden"
              >
                <div className="bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl p-5 border border-white/5 space-y-4 shadow-xl">
                  <div>
                    <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-2 block">
                      Accounts & Cards
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {allAccounts.map((acc) => (
                        <button
                          key={acc.id}
                          onClick={() => toggleAccount(acc.id)}
                          className={clsx(
                            'px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors',
                            filterAccounts.includes(acc.id)
                              ? 'bg-purple-500/20 border-purple-500/40 text-purple-200'
                              : 'bg-white/5 border-white/5 text-gray-400 hover:text-white'
                          )}
                        >
                          {acc.name}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-2 block">
                      Categories
                    </span>
                    <div className="flex flex-wrap gap-2 max-h-36 overflow-y-auto">
                      {categories.map((cat) => (
                        <button
                          key={cat.id}
                          onClick={() => toggleCategory(cat.id)}
                          className={clsx(
                            'px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors flex items-center gap-1.5',
                            filterCategories.includes(cat.id)
                              ? 'bg-blue-500/20 border-blue-500/40 text-blue-200'
                              : 'bg-white/5 border-white/5 text-gray-400 hover:text-white'
                          )}
                        >
                          {cat.color && (
                            <span
                              className="w-2 h-2 rounded-full"
                              style={{ backgroundColor: cat.color }}
                            />
                          )}
                          {cat.name}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Content */}
        {loading ? (
          <div className="space-y-3 animate-pulse">
            {[1, 2, 3, 4, 5].map((i) => (
              <div
                key={i}
                className="h-20 rounded-3xl bg-[#1c1c1e]/80 border border-white/5"
              />
            ))}
          </div>
        ) : viewMode === 'LIST' ? (
          filteredTransactions.length === 0 ? (
            <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-12 text-center space-y-3">
              <p className="text-sm text-gray-400 font-medium">
                No transactions match your current filters.
              </p>
              {hasAnyFilter && (
                <button
                  onClick={resetAllFilters}
                  className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white transition-colors"
                >
                  Clear all filters
                </button>
              )}
            </div>
          ) : (
            <TransactionList
              transactions={filteredTransactions}
              accountMap={accountMap}
              categories={categories}
              onDelete={handleDelete}
              onEdit={handleEdit}
              onQuickEdit={handleQuickEdit}
              onTypeChange={handleTypeChange}
            />
          )
        ) : (
          <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-4 sm:p-5 h-[620px] shadow-2xl">
            <CalendarView
              transactions={filteredTransactions}
              currentMonth={currentMonth}
              onMonthChange={setCurrentMonth}
              onDaySelect={handleDateSelect}
            />
          </div>
        )}
      </main>

      <TransactionModal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setEditingTransaction(null);
          setStartModalInSplit(false);
        }}
        onSubmit={handleModalSubmit}
        accounts={allAccounts}
        initialData={editingTransaction}
        initialSplitMode={startModalInSplit}
        recentTransactions={transactions}
      />

      <DayDetailsModal
        isOpen={isDayDetailsOpen}
        onClose={() => setIsDayDetailsOpen(false)}
        date={selectedDate}
        transactions={selectedDayTransactions}
        accountMap={accountMap}
        categories={categories}
        onDeleteTransaction={handleDelete}
        onEditTransaction={handleEdit}
        onAddTransaction={() => {
          setIsDayDetailsOpen(false);
          if (selectedDate) handleCreate(selectedDate);
          else handleCreate();
        }}
      />

      <QuickEditModal
        isOpen={isQuickEditOpen}
        onClose={() => {
          setIsQuickEditOpen(false);
          setQuickEditTransaction(null);
        }}
        transaction={quickEditTransaction}
        categories={categories}
        accounts={allAccounts}
        onSave={updateTransaction}
        onSuccess={() => {
          setIsQuickEditOpen(false);
          setQuickEditTransaction(null);
        }}
        onEditFully={(t, options) => {
          setIsQuickEditOpen(false);
          setQuickEditTransaction(null);
          handleEdit(t, options);
        }}
      />
    </div>
  );
}
