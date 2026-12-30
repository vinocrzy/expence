'use client';

import { useMemo, useState } from 'react';
import clsx from 'clsx';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Activity,
  BarChart2,
  Briefcase,
  Calendar,
  Check,
  CreditCard,
  FileSpreadsheet,
  FileText,
  Filter,
  Landmark,
  Loader2,
  Plane,
  RotateCcw,
  Search,
  Share2,
  Sheet,
  ShieldCheck,
  Target,
  TrendingDown,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import Navbar from '@/components/Navbar';
import NativeHeader from '@/components/dashboard/NativeHeader';
import MultiSelect from '@/components/ui/MultiSelect';
import {
  ReportBreakdownsPanel,
  ReportChartPanel,
  ReportInsightsStrip,
  ReportKpiGrid,
} from '@/components/reports/ReportVisualizer';
import { ReportDataTable } from '@/components/reports/ReportDataTable';
import {
  useAccounts,
  useBudgets,
  useCategories,
  useCreditCards,
  useHouseholdSettings,
  useLoans,
  useTransactions,
} from '@/hooks/useLocalData';
import { usePortfolio } from '@/hooks/usePortfolio';
import { useReportExport } from '@/hooks/useReportExport';
import {
  REPORT_CATEGORY_LABELS,
  REPORT_DEFINITIONS,
  REPORT_DEFINITION_MAP,
  buildReport,
  getPresetDateRange,
  normalizeDateKey,
  type DatePreset,
  type ReportCategory,
  type ReportDefinition,
  type ReportFormat,
  type ReportType,
} from '@/lib/reports';
import { fadeInUp, staggerContainer } from '@/lib/motion';

const ICON_MAP: Record<ReportDefinition['iconKey'], typeof TrendingUp> = {
  consolidated: FileSpreadsheet,
  cashflow: Activity,
  expense: TrendingDown,
  income: TrendingUp,
  investment: Briefcase,
  debt: Landmark,
  accounts: Wallet,
  cards: CreditCard,
  loans: Landmark,
  budgets: Target,
  trips: Plane,
  yearly: Calendar,
  holdings: Briefcase,
  performance: BarChart2,
};

const DATE_PRESETS: Array<{ id: DatePreset; label: string }> = [
  { id: 'THIS_MONTH', label: 'This Month' },
  { id: 'LAST_MONTH', label: 'Last Month' },
  { id: 'THIS_QUARTER', label: 'Quarter' },
  { id: 'LAST_3_MONTHS', label: '3M' },
  { id: 'LAST_6_MONTHS', label: '6M' },
  { id: 'THIS_YEAR', label: 'This Year' },
  { id: 'LAST_YEAR', label: 'Last Year' },
  { id: 'THIS_FY', label: 'This FY' },
  { id: 'ALL_TIME', label: 'All Time' },
  { id: 'CUSTOM', label: 'Custom' },
];

const CATEGORIES_ORDER: ReportCategory[] = [
  'OVERVIEW',
  'TRANSACTIONS',
  'ACCOUNTS',
  'PLANNING',
  'PORTFOLIO',
];

export default function ReportsPage() {
  // Core selection state
  const [selectedCategory, setSelectedCategory] = useState<ReportCategory | 'ALL'>('ALL');
  const [reportType, setReportType] = useState<ReportType>('CONSOLIDATED');
  const [datePreset, setDatePreset] = useState<DatePreset>('THIS_MONTH');

  const initialRange = useMemo(() => getPresetDateRange('THIS_MONTH'), []);
  const [customStart, setCustomStart] = useState(initialRange.startDate);
  const [customEnd, setCustomEnd] = useState(initialRange.endDate);

  // Filters
  const [showFilters, setShowFilters] = useState(false);
  const [accountIds, setAccountIds] = useState<string[]>([]);
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [includeUnaccountable, setIncludeUnaccountable] = useState(false);
  const [includeTransfers, setIncludeTransfers] = useState(true);

  // Export feedback
  const [activeExport, setActiveExport] = useState<string | null>(null);
  const [exportedBadge, setExportedBadge] = useState<string | null>(null);

  // Local-first reactive data
  const { transactions, loading: txLoading } = useTransactions();
  const { accounts, loading: accLoading } = useAccounts();
  const { creditCards } = useCreditCards();
  const { categories, loading: catLoading } = useCategories();
  const { loans } = useLoans();
  const { budgets } = useBudgets();
  const { settings } = useHouseholdSettings();
  const { transactions: stockTransactions, quotes } = usePortfolio();

  const { exportPreparedReport, sharePreparedReport, isLoading: exporting, error, clearError } =
    useReportExport();

  const isDataLoading = txLoading || accLoading || catLoading;
  const activeDef = REPORT_DEFINITION_MAP[reportType];

  // Earliest transaction date for ALL_TIME preset
  const earliestTxDate = useMemo(() => {
    let min = '';
    for (const tx of transactions) {
      const k = normalizeDateKey(tx.date);
      if (k && (!min || k < min)) min = k;
    }
    return min || undefined;
  }, [transactions]);

  // Effective date range
  const dateRange = useMemo(() => {
    if (datePreset === 'CUSTOM') {
      return {
        startDate: customStart || initialRange.startDate,
        endDate: customEnd || initialRange.endDate,
      };
    }
    return getPresetDateRange(datePreset, new Date(), earliestTxDate);
  }, [datePreset, customStart, customEnd, earliestTxDate, initialRange]);

  // Filter dropdown options
  const accountOptions = useMemo(
    () => [
      ...accounts.filter((a) => !a.isArchived).map((a) => ({ id: a.id, label: a.name })),
      ...creditCards
        .filter((c) => !c.isArchived)
        .map((c) => ({ id: c.id, label: `${c.name} (Card)` })),
    ],
    [accounts, creditCards]
  );

  const categoryOptions = useMemo(
    () => categories.map((c) => ({ id: c.id, label: c.name, color: c.color })),
    [categories]
  );

  const tagOptions = useMemo(() => {
    const set = new Set<string>();
    for (const tx of transactions) {
      tx.tags?.forEach((t) => set.add(t));
    }
    return Array.from(set)
      .sort()
      .map((t) => ({ id: t, label: t }));
  }, [transactions]);

  // Live instant report computation
  const report = useMemo(() => {
    return buildReport(
      reportType,
      {
        startDate: dateRange.startDate,
        endDate: dateRange.endDate,
        accountIds,
        categoryIds,
        tags,
        searchQuery,
        includeUnaccountable,
        includeTransfers,
      },
      {
        transactions,
        accounts,
        creditCards,
        categories,
        loans,
        budgets,
        settings,
        stockTransactions,
        quotes,
      }
    );
  }, [
    reportType,
    dateRange.startDate,
    dateRange.endDate,
    accountIds,
    categoryIds,
    tags,
    searchQuery,
    includeUnaccountable,
    includeTransfers,
    transactions,
    accounts,
    creditCards,
    categories,
    loans,
    budgets,
    settings,
    stockTransactions,
    quotes,
  ]);

  const visibleDefinitions = useMemo(() => {
    if (selectedCategory === 'ALL') return REPORT_DEFINITIONS;
    return REPORT_DEFINITIONS.filter((d) => d.category === selectedCategory);
  }, [selectedCategory]);

  const activeFilterCount =
    accountIds.length +
    categoryIds.length +
    tags.length +
    (searchQuery.trim() ? 1 : 0) +
    (includeUnaccountable ? 1 : 0) +
    (!includeTransfers ? 1 : 0);

  const resetFilters = () => {
    setAccountIds([]);
    setCategoryIds([]);
    setTags([]);
    setSearchQuery('');
    setIncludeUnaccountable(false);
    setIncludeTransfers(true);
  };

  const triggerExport = async (format: ReportFormat, tableId?: string) => {
    const key = tableId ? `${format}-${tableId}` : format;
    setActiveExport(key);
    clearError();
    try {
      await exportPreparedReport(report, format, tableId ? { tableId } : undefined);
      setExportedBadge(format);
      setTimeout(() => setExportedBadge(null), 2200);
    } catch {
      // handled by hook error state
    } finally {
      setActiveExport(null);
    }
  };

  const triggerShare = async () => {
    setActiveExport('SHARE');
    clearError();
    try {
      await sharePreparedReport(report, 'PDF');
    } catch {
      // handled by hook error state
    } finally {
      setActiveExport(null);
    }
  };

  const handleSelectReport = (type: ReportType) => {
    setReportType(type);
    // Clear filters that aren't supported on the newly selected report so users aren't surprised
    const nextDef = REPORT_DEFINITION_MAP[type];
    if (!nextDef.supportsCategoryFilter) setCategoryIds([]);
    if (!nextDef.supportsTagFilter) setTags([]);
    if (!nextDef.supportsAccountFilter) setAccountIds([]);
    if (!nextDef.supportsSearch) setSearchQuery('');
  };

  return (
    <div className="min-h-screen bg-black text-white font-sans pb-32 md:pb-12 relative overflow-x-clip selection:bg-purple-500 selection:text-white">
      <div className="pointer-events-none fixed inset-x-0 top-0 h-72 bg-gradient-to-b from-blue-600/[0.08] via-purple-600/[0.04] to-transparent" />
      <Navbar />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-5 md:pt-6 relative z-10">
        <NativeHeader title="Reports" />

        {/* Desktop Header */}
        <div className="hidden md:flex items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold text-white tracking-tight flex items-center gap-3">
              Reports Studio
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-300">
                <ShieldCheck className="w-3.5 h-3.5" /> Local · Instant Preview
              </span>
            </h1>
            <p className="text-sm text-gray-400 mt-1">
              Live financial statements computed on-device — preview first, export PDF, Excel, or CSV.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={triggerShare}
              disabled={exporting || isDataLoading}
              className="px-3.5 py-2.5 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-gray-200 flex items-center gap-1.5 transition-all disabled:opacity-40"
              title="Share PDF"
            >
              {activeExport === 'SHARE' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Share2 className="w-4 h-4" />
              )}
              Share
            </button>
            <button
              onClick={() => triggerExport('CSV')}
              disabled={exporting || isDataLoading}
              className="px-3.5 py-2.5 rounded-2xl bg-white/5 hover:bg-cyan-500/20 border border-white/10 hover:border-cyan-500/30 text-xs font-bold text-gray-200 hover:text-cyan-200 flex items-center gap-1.5 transition-all disabled:opacity-40"
            >
              {activeExport === 'CSV' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : exportedBadge === 'CSV' ? (
                <Check className="w-4 h-4 text-emerald-400" />
              ) : (
                <Sheet className="w-4 h-4" />
              )}
              CSV
            </button>
            <button
              onClick={() => triggerExport('EXCEL')}
              disabled={exporting || isDataLoading}
              className="px-4 py-2.5 rounded-2xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-xs font-bold text-emerald-300 flex items-center gap-1.5 transition-all disabled:opacity-40"
            >
              {activeExport === 'EXCEL' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : exportedBadge === 'EXCEL' ? (
                <Check className="w-4 h-4" />
              ) : (
                <FileSpreadsheet className="w-4 h-4" />
              )}
              Excel
            </button>
            <button
              onClick={() => triggerExport('PDF')}
              disabled={exporting || isDataLoading}
              className="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-blue-500 to-purple-600 text-white text-xs font-bold shadow-lg shadow-purple-900/25 hover:opacity-95 flex items-center gap-1.5 transition-all disabled:opacity-40"
            >
              {activeExport === 'PDF' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : exportedBadge === 'PDF' ? (
                <Check className="w-4 h-4" />
              ) : (
                <FileText className="w-4 h-4" />
              )}
              Export PDF
            </button>
          </div>
        </div>

        <motion.div
          variants={staggerContainer}
          initial="initial"
          animate="animate"
          className="space-y-5"
        >
          {/* Report Catalog Picker */}
          <motion.section
            variants={fadeInUp}
            className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-4 shadow-2xl space-y-3"
          >
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 max-w-full">
                <button
                  onClick={() => setSelectedCategory('ALL')}
                  className={clsx(
                    'px-3 py-1 rounded-full text-[11px] font-bold transition-all whitespace-nowrap',
                    selectedCategory === 'ALL'
                      ? 'bg-white text-black'
                      : 'bg-white/5 text-gray-400 hover:text-white'
                  )}
                >
                  All ({REPORT_DEFINITIONS.length})
                </button>
                {CATEGORIES_ORDER.map((cat) => (
                  <button
                    key={cat}
                    onClick={() => setSelectedCategory(cat)}
                    className={clsx(
                      'px-3 py-1 rounded-full text-[11px] font-bold transition-all whitespace-nowrap',
                      selectedCategory === cat
                        ? 'bg-white text-black'
                        : 'bg-white/5 text-gray-400 hover:text-white'
                    )}
                  >
                    {REPORT_CATEGORY_LABELS[cat]}
                  </button>
                ))}
              </div>
              <span className="text-[11px] text-gray-500 hidden sm:inline">
                Pick any report for an instant live preview
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-7 gap-2">
              {visibleDefinitions.map((def) => {
                const Icon = ICON_MAP[def.iconKey];
                const isSelected = reportType === def.type;
                return (
                  <button
                    key={def.type}
                    onClick={() => handleSelectReport(def.type)}
                    className={clsx(
                      'p-2.5 rounded-2xl border text-left transition-all flex items-center gap-2.5 group',
                      isSelected
                        ? 'bg-gradient-to-br from-blue-500/25 to-purple-600/25 border-blue-500/50 text-white shadow-lg shadow-blue-900/20'
                        : 'bg-white/[0.03] border-white/5 text-gray-300 hover:bg-white/[0.07] hover:border-white/10'
                    )}
                  >
                    <div
                      className={clsx(
                        'w-8 h-8 rounded-xl flex items-center justify-center shrink-0',
                        isSelected ? 'bg-blue-500/30 text-white' : 'bg-white/5 text-gray-400 group-hover:text-white'
                      )}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <span className="text-[11px] font-bold leading-tight truncate">
                      {def.shortName}
                    </span>
                  </button>
                );
              })}
            </div>
          </motion.section>

          {/* Active Report Controls & Period Bar */}
          <motion.section
            variants={fadeInUp}
            className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-4 sm:p-5 shadow-2xl space-y-4"
          >
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h2 className="text-lg font-bold text-white">{report.meta.title}</h2>
                  <span className="text-[11px] font-mono px-2.5 py-0.5 rounded-full bg-white/5 border border-white/10 text-gray-300">
                    {report.meta.subtitle}
                  </span>
                  <span className="text-[11px] font-mono text-gray-500">
                    {report.meta.recordCount} record{report.meta.recordCount === 1 ? '' : 's'}
                  </span>
                </div>
                <p className="text-xs text-gray-400 mt-1">{activeDef.description}</p>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {activeDef.supportsSearch && (
                  <div className="relative flex-1 sm:flex-initial">
                    <Search className="w-3.5 h-3.5 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search…"
                      className="w-full sm:w-44 bg-white/5 border border-white/10 rounded-xl pl-8 pr-7 py-2 text-xs text-white placeholder:text-gray-500 focus:outline-none focus:border-blue-500/50"
                    />
                    {searchQuery && (
                      <button
                        onClick={() => setSearchQuery('')}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-500 hover:text-white"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}

                {(activeDef.supportsAccountFilter ||
                  activeDef.supportsCategoryFilter ||
                  activeDef.supportsTagFilter ||
                  activeDef.supportsUnaccountableToggle ||
                  activeDef.supportsTransferToggle) && (
                  <button
                    onClick={() => setShowFilters((v) => !v)}
                    className={clsx(
                      'px-3.5 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-all',
                      showFilters || activeFilterCount > 0
                        ? 'bg-blue-500/15 border-blue-500/40 text-blue-200'
                        : 'bg-white/5 border-white/10 text-gray-300 hover:bg-white/10'
                    )}
                  >
                    <Filter className="w-3.5 h-3.5" />
                    Filters
                    {activeFilterCount > 0 && (
                      <span className="px-1.5 py-0.2 rounded-full bg-blue-500 text-white text-[10px] font-mono">
                        {activeFilterCount}
                      </span>
                    )}
                  </button>
                )}

                {activeFilterCount > 0 && (
                  <button
                    onClick={resetFilters}
                    className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-xs text-gray-400 hover:text-white flex items-center gap-1 transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Reset
                  </button>
                )}
              </div>
            </div>

            {/* Period Presets */}
            {activeDef.usesDateRange && (
              <div className="space-y-3 pt-2 border-t border-white/5">
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                  {DATE_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => setDatePreset(p.id)}
                      className={clsx(
                        'px-3 py-1.5 rounded-xl text-[11px] font-bold transition-all whitespace-nowrap border',
                        datePreset === p.id
                          ? 'bg-gradient-to-r from-blue-500 to-purple-600 text-white border-transparent shadow-sm'
                          : 'bg-white/[0.03] text-gray-400 border-white/5 hover:text-white hover:bg-white/10'
                      )}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <AnimatePresence>
                  {datePreset === 'CUSTOM' && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      className="grid grid-cols-2 sm:flex sm:items-center gap-3 overflow-hidden"
                    >
                      <div>
                        <label className="text-[10px] text-gray-500 block mb-1">Start Date</label>
                        <input
                          type="date"
                          value={customStart}
                          onChange={(e) => setCustomStart(e.target.value)}
                          className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-gray-500 block mb-1">End Date</label>
                        <input
                          type="date"
                          value={customEnd}
                          onChange={(e) => setCustomEnd(e.target.value)}
                          className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                        />
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}

            {/* Collapsible Advanced Filters */}
            <AnimatePresence>
              {showFilters && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className="overflow-visible pt-3 border-t border-white/5 space-y-3"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {activeDef.supportsAccountFilter && (
                      <MultiSelect
                        label="Accounts & Credit Cards"
                        options={accountOptions}
                        selectedIds={accountIds}
                        onChange={setAccountIds}
                        placeholder="All accounts & cards"
                      />
                    )}
                    {activeDef.supportsCategoryFilter && (
                      <MultiSelect
                        label="Categories"
                        options={categoryOptions}
                        selectedIds={categoryIds}
                        onChange={setCategoryIds}
                        placeholder="All categories"
                      />
                    )}
                    {activeDef.supportsTagFilter && (
                      <MultiSelect
                        label="Tags / Occasions"
                        options={tagOptions}
                        selectedIds={tags}
                        onChange={setTags}
                        placeholder={tagOptions.length ? 'All tags' : 'No tags yet'}
                      />
                    )}
                  </div>

                  <div className="flex flex-wrap gap-3">
                    {activeDef.supportsUnaccountableToggle && (
                      <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-gray-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={includeUnaccountable}
                          onChange={(e) => setIncludeUnaccountable(e.target.checked)}
                          className="accent-blue-500 w-3.5 h-3.5"
                        />
                        Include unaccountable categories
                      </label>
                    )}
                    {activeDef.supportsTransferToggle && (
                      <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-gray-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={includeTransfers}
                          onChange={(e) => setIncludeTransfers(e.target.checked)}
                          className="accent-blue-500 w-3.5 h-3.5"
                        />
                        Show transfers in ledger
                      </label>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Mobile Export Buttons */}
            <div className="grid grid-cols-4 gap-2 pt-3 border-t border-white/5 md:hidden">
              <button
                onClick={() => triggerExport('PDF')}
                disabled={exporting || isDataLoading}
                className="py-2.5 rounded-2xl bg-gradient-to-r from-blue-500 to-purple-600 text-white text-[11px] font-bold flex items-center justify-center gap-1 disabled:opacity-40"
              >
                {activeExport === 'PDF' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
                PDF
              </button>
              <button
                onClick={() => triggerExport('EXCEL')}
                disabled={exporting || isDataLoading}
                className="py-2.5 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[11px] font-bold flex items-center justify-center gap-1 disabled:opacity-40"
              >
                {activeExport === 'EXCEL' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileSpreadsheet className="w-3.5 h-3.5" />}
                XLSX
              </button>
              <button
                onClick={() => triggerExport('CSV')}
                disabled={exporting || isDataLoading}
                className="py-2.5 rounded-2xl bg-white/5 border border-white/10 text-gray-200 text-[11px] font-bold flex items-center justify-center gap-1 disabled:opacity-40"
              >
                {activeExport === 'CSV' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sheet className="w-3.5 h-3.5" />}
                CSV
              </button>
              <button
                onClick={triggerShare}
                disabled={exporting || isDataLoading}
                className="py-2.5 rounded-2xl bg-white/5 border border-white/10 text-gray-200 text-[11px] font-bold flex items-center justify-center gap-1 disabled:opacity-40"
              >
                {activeExport === 'SHARE' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Share2 className="w-3.5 h-3.5" />}
                Share
              </button>
            </div>
          </motion.section>

          {/* Error Banner */}
          {error && (
            <div className="bg-rose-500/10 border border-rose-500/20 rounded-2xl p-4 text-xs text-rose-300 flex items-center justify-between gap-3">
              <span>Export failed: {error}</span>
              <button onClick={clearError} className="text-rose-200 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Loading State vs Live Report Preview */}
          {isDataLoading ? (
            <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-12 flex flex-col items-center justify-center gap-3">
              <Loader2 className="w-6 h-6 animate-spin text-blue-400" />
              <p className="text-xs text-gray-400">Loading your local financial data…</p>
            </div>
          ) : (
            <div className="space-y-5">
              {/* KPIs */}
              <ReportKpiGrid kpis={report.kpis} />

              {/* Auto-generated Smart Insights */}
              <ReportInsightsStrip insights={report.insights} />

              {/* Interactive Visualization */}
              <ReportChartPanel chart={report.chart} />

              {/* Breakdowns */}
              <ReportBreakdownsPanel breakdowns={report.breakdowns} />

              {/* Full Searchable / Sortable Preview Tables */}
              <ReportDataTable
                tables={report.tables}
                onExportTableCsv={(tableId) => triggerExport('CSV', tableId)}
              />
            </div>
          )}
        </motion.div>
      </main>
    </div>
  );
}
