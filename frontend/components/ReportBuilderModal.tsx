'use client';

import { useState, useEffect } from 'react';
import {
  X,
  FileDown,
  FileSpreadsheet,
  FileText,
  Check,
  Filter,
  Tag,
  Sheet,
  Loader2,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import clsx from 'clsx';
import {
  REPORT_DEFINITIONS,
  REPORT_DEFINITION_MAP,
  getPresetDateRange,
  type DatePreset,
  type ReportFilters,
  type ReportFormat,
  type ReportType,
} from '@/lib/reports';
import type { Account, Category } from '@/lib/db-types';

interface ReportBuilderModalProps {
  isOpen: boolean;
  onClose: () => void;
  onExport: (type: ReportType, format: ReportFormat, filters: ReportFilters) => Promise<void>;
  initialType?: ReportType;
}

const DATE_PRESETS: Array<{ label: string; value: DatePreset }> = [
  { label: 'This Month', value: 'THIS_MONTH' },
  { label: 'Last Month', value: 'LAST_MONTH' },
  { label: 'Quarter', value: 'THIS_QUARTER' },
  { label: '6 Months', value: 'LAST_6_MONTHS' },
  { label: 'This Year', value: 'THIS_YEAR' },
  { label: 'This FY', value: 'THIS_FY' },
  { label: 'Custom', value: 'CUSTOM' },
];

export default function ReportBuilderModal({
  isOpen,
  onClose,
  onExport,
  initialType = 'EXPENSE',
}: ReportBuilderModalProps) {
  const [reportType, setReportType] = useState<ReportType>(initialType);
  const [format, setFormat] = useState<ReportFormat>('EXCEL');
  const [datePreset, setDatePreset] = useState<DatePreset>('THIS_MONTH');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [selectedAccounts, setSelectedAccounts] = useState<string[]>([]);
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [includeUnaccountable, setIncludeUnaccountable] = useState(false);

  const [accounts, setAccounts] = useState<Array<{ id: string; name: string }>>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [availableTags, setAvailableTags] = useState<string[]>([]);

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeDef = REPORT_DEFINITION_MAP[reportType];

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    const range = getPresetDateRange('THIS_MONTH');
    setStartDate(range.startDate);
    setEndDate(range.endDate);
    setDatePreset('THIS_MONTH');
    setReportType(initialType);
    fetchMetadata();
  }, [isOpen, initialType]);

  useEffect(() => {
    if (datePreset !== 'CUSTOM') {
      const range = getPresetDateRange(datePreset);
      setStartDate(range.startDate);
      setEndDate(range.endDate);
    }
  }, [datePreset]);

  const fetchMetadata = async () => {
    try {
      const {
        accountService,
        categoryService,
        creditCardService,
        transactionService,
        getHouseholdId,
        getIncognitoFilterContext,
      } = await import('@/lib/localdb-services');
      const { filterVisibleAccounts, filterVisibleCreditCards } = await import('@/lib/incognito');

      const householdId = await getHouseholdId();
      if (!householdId) return;

      const [{ incognitoMode }, accountsData, categoriesData, creditCardsData, allTags] =
        await Promise.all([
          getIncognitoFilterContext(householdId),
          accountService.getAll(householdId),
          categoryService.getAll(householdId),
          creditCardService.getAll(householdId),
          transactionService.getAllTags(householdId).catch(() => []),
        ]);

      const merged = [
        ...filterVisibleAccounts(accountsData || [], incognitoMode).map((a: Account) => ({
          id: a.id,
          name: a.name,
        })),
        ...filterVisibleCreditCards(creditCardsData || [], incognitoMode).map((c) => ({
          id: c.id,
          name: `${c.name} (Card)`,
        })),
      ];
      setAccounts(merged);
      setCategories(categoriesData || []);
      setAvailableTags(allTags);
    } catch (err) {
      console.error('Failed to load report metadata:', err);
    }
  };

  const toggle = (list: string[], id: string, setter: (next: string[]) => void) => {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  const handleExport = async () => {
    setError(null);
    setIsLoading(true);
    try {
      await onExport(reportType, format, {
        startDate,
        endDate,
        accountIds: selectedAccounts,
        categoryIds: selectedCategories,
        tags: selectedTags,
        includeUnaccountable,
      });
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to generate report');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/80 backdrop-blur-md z-50"
            onClick={onClose}
          />
          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 28, stiffness: 260 }}
            className="fixed inset-x-0 bottom-0 z-50 flex justify-center pointer-events-none"
          >
            <div className="w-full max-w-2xl bg-[#1c1c1e]/95 backdrop-blur-xl rounded-t-3xl sm:rounded-3xl border-t sm:border border-white/10 shadow-2xl overflow-hidden pointer-events-auto sm:mb-6 max-h-[90vh] flex flex-col">
              {/* Header */}
              <div className="px-6 pt-5 pb-4 flex items-center justify-between border-b border-white/5 shrink-0">
                <div>
                  <h2 className="text-xl font-bold text-white">Custom Report Builder</h2>
                  <p className="text-xs text-gray-400 mt-0.5">
                    Generate PDF, multi-sheet Excel, or CSV locally
                  </p>
                </div>
                <button
                  onClick={onClose}
                  className="w-9 h-9 rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center text-gray-400 hover:text-white transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Body */}
              <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
                {error && (
                  <div className="bg-rose-500/10 border border-rose-500/20 rounded-2xl p-3.5 text-rose-300 text-xs">
                    {error}
                  </div>
                )}

                {/* Report Type */}
                <div className="space-y-2.5">
                  <label className="text-[11px] font-bold text-gray-500 uppercase tracking-wider">
                    Report Type ({REPORT_DEFINITIONS.length})
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {REPORT_DEFINITIONS.map((def) => {
                      const active = reportType === def.type;
                      return (
                        <button
                          key={def.type}
                          onClick={() => setReportType(def.type)}
                          className={clsx(
                            'p-3 rounded-2xl border text-left transition-all',
                            active
                              ? 'bg-gradient-to-br from-blue-500/25 to-purple-600/25 border-blue-500/50 text-white'
                              : 'bg-white/5 border-white/5 text-gray-300 hover:bg-white/10'
                          )}
                        >
                          <div className="text-xs font-bold truncate">{def.shortName}</div>
                          <div className="text-[10px] text-gray-400 line-clamp-1 mt-0.5">
                            {def.description}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Format */}
                <div className="space-y-2.5">
                  <label className="text-[11px] font-bold text-gray-500 uppercase tracking-wider">
                    Export Format
                  </label>
                  <div className="grid grid-cols-3 gap-2 p-1 bg-black/40 rounded-2xl border border-white/5">
                    {(
                      [
                        { id: 'EXCEL', label: 'Excel (.xlsx)', icon: FileSpreadsheet },
                        { id: 'PDF', label: 'PDF (.pdf)', icon: FileText },
                        { id: 'CSV', label: 'CSV (.csv)', icon: Sheet },
                      ] as const
                    ).map((f) => {
                      const Icon = f.icon;
                      return (
                        <button
                          key={f.id}
                          onClick={() => setFormat(f.id)}
                          className={clsx(
                            'flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-bold transition-all',
                            format === f.id
                              ? 'bg-gradient-to-r from-blue-500 to-purple-600 text-white shadow-sm'
                              : 'text-gray-400 hover:text-white'
                          )}
                        >
                          <Icon className="w-3.5 h-3.5" />
                          {f.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Date Range */}
                {activeDef.usesDateRange && (
                  <div className="space-y-2.5">
                    <label className="text-[11px] font-bold text-gray-500 uppercase tracking-wider">
                      Period
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {DATE_PRESETS.map((p) => (
                        <button
                          key={p.value}
                          onClick={() => setDatePreset(p.value)}
                          className={clsx(
                            'px-3 py-1.5 rounded-full text-[11px] font-bold border transition-all',
                            datePreset === p.value
                              ? 'bg-white text-black border-white'
                              : 'bg-white/5 text-gray-400 border-white/10 hover:text-white'
                          )}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                    {datePreset === 'CUSTOM' && (
                      <div className="grid grid-cols-2 gap-3 pt-1">
                        <div>
                          <label className="text-[10px] text-gray-500 mb-1 block">Start Date</label>
                          <input
                            type="date"
                            value={startDate}
                            onChange={(e) => setStartDate(e.target.value)}
                            className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-gray-500 mb-1 block">End Date</label>
                          <input
                            type="date"
                            value={endDate}
                            onChange={(e) => setEndDate(e.target.value)}
                            className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Optional Filters */}
                {(activeDef.supportsAccountFilter ||
                  activeDef.supportsCategoryFilter ||
                  activeDef.supportsTagFilter ||
                  activeDef.supportsUnaccountableToggle) && (
                  <div className="space-y-4 pt-3 border-t border-white/5">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-gray-400">
                      <Filter className="w-3.5 h-3.5" /> Optional Filters
                    </div>

                    {activeDef.supportsUnaccountableToggle && (
                      <label className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-white/5 border border-white/5 cursor-pointer">
                        <span className="text-xs text-gray-200">Include unaccountable categories</span>
                        <input
                          type="checkbox"
                          checked={includeUnaccountable}
                          onChange={(e) => setIncludeUnaccountable(e.target.checked)}
                          className="accent-blue-500 w-4 h-4"
                        />
                      </label>
                    )}

                    {activeDef.supportsAccountFilter && accounts.length > 0 && (
                      <div>
                        <div className="text-[11px] text-gray-500 mb-1.5">Accounts & Cards</div>
                        <div className="flex flex-wrap gap-1.5">
                          {accounts.map((acc) => {
                            const selected = selectedAccounts.includes(acc.id);
                            return (
                              <button
                                key={acc.id}
                                onClick={() => toggle(selectedAccounts, acc.id, setSelectedAccounts)}
                                className={clsx(
                                  'px-2.5 py-1 rounded-xl text-[11px] font-medium border flex items-center gap-1 transition-all',
                                  selected
                                    ? 'bg-blue-500/20 border-blue-500/40 text-blue-200'
                                    : 'bg-white/5 border-white/5 text-gray-400 hover:bg-white/10'
                                )}
                              >
                                {selected && <Check className="w-3 h-3" />}
                                {acc.name}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {activeDef.supportsCategoryFilter && categories.length > 0 && (
                      <div>
                        <div className="text-[11px] text-gray-500 mb-1.5">Categories</div>
                        <div className="flex flex-wrap gap-1.5">
                          {categories.map((cat) => {
                            const selected = selectedCategories.includes(cat.id);
                            return (
                              <button
                                key={cat.id}
                                onClick={() => toggle(selectedCategories, cat.id, setSelectedCategories)}
                                className={clsx(
                                  'px-2.5 py-1 rounded-xl text-[11px] font-medium border flex items-center gap-1 transition-all',
                                  selected
                                    ? 'bg-purple-500/25 border-purple-500/40 text-purple-100'
                                    : 'bg-white/5 border-white/5 text-gray-400 hover:bg-white/10'
                                )}
                              >
                                {selected && <Check className="w-3 h-3" />}
                                {cat.name}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {activeDef.supportsTagFilter && availableTags.length > 0 && (
                      <div>
                        <div className="text-[11px] text-gray-500 mb-1.5">Tags</div>
                        <div className="flex flex-wrap gap-1.5">
                          {availableTags.map((tag) => {
                            const selected = selectedTags.includes(tag);
                            return (
                              <button
                                key={tag}
                                onClick={() => toggle(selectedTags, tag, setSelectedTags)}
                                className={clsx(
                                  'px-2.5 py-1 rounded-xl text-[11px] font-medium border flex items-center gap-1 transition-all',
                                  selected
                                    ? 'bg-teal-500/20 border-teal-500/40 text-teal-200'
                                    : 'bg-white/5 border-white/5 text-gray-400 hover:bg-white/10'
                                )}
                              >
                                <Tag className="w-3 h-3" />
                                {tag}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Footer */}
              <div className="p-5 border-t border-white/5 bg-[#1c1c1e] shrink-0">
                <button
                  onClick={handleExport}
                  disabled={isLoading}
                  className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-blue-500 to-purple-600 text-white font-bold text-sm hover:opacity-95 active:scale-[0.99] transition-all disabled:opacity-50 flex items-center justify-center gap-2 shadow-lg shadow-purple-900/25"
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" /> Generating…
                    </>
                  ) : (
                    <>
                      <FileDown className="w-4 h-4" /> Export {activeDef.shortName} ({format})
                    </>
                  )}
                </button>
              </div>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
