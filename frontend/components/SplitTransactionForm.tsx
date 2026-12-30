'use client';

import { useState, useEffect, useMemo } from 'react';
import {
  Plus,
  Trash2,
  Wand2,
  Calculator,
  AlertCircle,
  CheckCircle2,
  Scale,
  Sparkles,
  Merge,
} from 'lucide-react';
import clsx from 'clsx';
import Select from './ui/Select';
import type { Category, Transaction, TransactionSplit } from '../lib/db-types';
import {
  allocateRemainder,
  computeSplitSummary,
  createEmptySplit,
  distributeEqually,
  mergeDuplicateSplits,
  roundCurrency,
  suggestCategoryForSplitNote,
  sumSplits,
} from '../lib/split-utils';

interface SplitTransactionFormProps {
  categories: Category[];
  currencySymbol: string;
  initialAmount?: string;
  initialSplits?: TransactionSplit[];
  recentTransactions?: Transaction[];
  isReadOnly?: boolean;
  hideTotalInput?: boolean;
  allowAutoTotal?: boolean;
  compact?: boolean;
  suggestedTotal?: number;
  onValidationChange: (isValid: boolean, totalAmount: number, splits: TransactionSplit[]) => void;
}

const parseCleanNumber = (raw: string): number => {
  const cleaned = raw.replace(/[,₹$€£\s]/g, '');
  if (!cleaned || cleaned === '.' || cleaned === '-') return 0;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) && parsed > 0 ? roundCurrency(parsed) : 0;
};

export default function SplitTransactionForm({
  categories,
  currencySymbol,
  initialAmount = '',
  initialSplits = [],
  recentTransactions = [],
  isReadOnly = false,
  hideTotalInput = false,
  allowAutoTotal = true,
  compact = false,
  suggestedTotal,
  onValidationChange,
}: SplitTransactionFormProps) {
  const [totalAmountInput, setTotalAmountInput] = useState<string>(initialAmount);
  const [autoSumMode, setAutoSumMode] = useState<boolean>(
    () => !isReadOnly && allowAutoTotal && !hideTotalInput && !(parseCleanNumber(initialAmount) > 0)
  );
  const [splits, setSplits] = useState<TransactionSplit[]>(() =>
    initialSplits.length > 0
      ? initialSplits.map((s) => ({ ...s, amount: roundCurrency(Number(s.amount) || 0) }))
      : [createEmptySplit(), createEmptySplit()]
  );

  // Sync raw external total when controlled from parent (e.g. Daily Tally main amount box)
  useEffect(() => {
    if (hideTotalInput) {
      setTotalAmountInput(initialAmount);
    }
  }, [hideTotalInput, initialAmount]);

  // Keep local state in sync when read-only initial amount changes (e.g. switching edit target)
  useEffect(() => {
    if (isReadOnly && initialAmount) {
      setTotalAmountInput(initialAmount);
      setAutoSumMode(false);
    }
  }, [isReadOnly, initialAmount]);

  const activeCategories = useMemo(
    () => categories.filter((c) => c.isActive !== false),
    [categories]
  );

  const effectiveTotal = useMemo(() => {
    if (autoSumMode && !hideTotalInput) {
      return sumSplits(splits);
    }
    const controlledTotal = parseCleanNumber(hideTotalInput ? initialAmount : totalAmountInput);
    if (hideTotalInput && controlledTotal === 0 && allowAutoTotal) {
      return sumSplits(splits);
    }
    return controlledTotal;
  }, [autoSumMode, hideTotalInput, initialAmount, totalAmountInput, splits, allowAutoTotal]);

  const isImplicitAutoSum =
    (autoSumMode && !hideTotalInput) ||
    (hideTotalInput && parseCleanNumber(initialAmount) === 0 && allowAutoTotal);

  const summary = useMemo(
    () => computeSplitSummary(effectiveTotal, splits, { minSplits: 2 }),
    [effectiveTotal, splits]
  );

  // Notify parent of validation + latest data
  useEffect(() => {
    onValidationChange(summary.isValid, effectiveTotal, splits);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [summary.isValid, effectiveTotal, splits]);

  const addSplit = (prefillRemaining = false) => {
    if (prefillRemaining && summary.remaining > 0 && !isImplicitAutoSum) {
      setSplits((prev) => allocateRemainder(effectiveTotal, prev));
      return;
    }
    setSplits((prev) => [...prev, createEmptySplit()]);
  };

  const removeSplit = (id: string) => {
    setSplits((prev) => {
      if (prev.length <= 1) return prev;
      return prev.filter((s) => s.id !== id);
    });
  };

  const updateSplit = (id: string, patch: Partial<TransactionSplit>) => {
    setSplits((prev) =>
      prev.map((s) => (s.id === id ? { ...s, ...patch } : s))
    );
  };

  const handleAmountChange = (id: string, raw: string) => {
    const val = parseCleanNumber(raw);
    updateSplit(id, { amount: val });
  };

  const handleNoteChange = (id: string, note: string) => {
    updateSplit(id, { note });
  };

  const handleEqualSplit = () => {
    if (effectiveTotal <= 0 || splits.length === 0) return;
    setSplits((prev) => distributeEqually(effectiveTotal, prev));
  };

  const handleFillRowWithRemaining = (id: string) => {
    if (isImplicitAutoSum || effectiveTotal <= 0) return;
    setSplits((prev) => allocateRemainder(effectiveTotal, prev, id));
  };

  const handleMergeDuplicates = () => {
    setSplits((prev) => mergeDuplicateSplits(prev));
  };

  const handleToggleAutoSum = (nextAutoSum: boolean) => {
    setAutoSumMode(nextAutoSum);
    if (!nextAutoSum) {
      const currentSum = sumSplits(splits);
      if (currentSum > 0) {
        setTotalAmountInput(String(currentSum));
      }
    }
  };

  const handleUseSuggestedTotal = () => {
    if (!suggestedTotal || suggestedTotal <= 0) return;
    setAutoSumMode(false);
    setTotalAmountInput(String(roundCurrency(suggestedTotal)));
  };

  const getSuggestion = (split: TransactionSplit) => {
    if (split.categoryId || !split.note?.trim()) return null;
    return suggestCategoryForSplitNote(split.note, activeCategories, recentTransactions);
  };

  const canSplitEqually = !isImplicitAutoSum && effectiveTotal > 0 && splits.length >= 2;
  const canAddRemainder = !isImplicitAutoSum && summary.isUnderAllocated;

  return (
    <div className={clsx('animate-in fade-in duration-200', compact ? 'space-y-2.5' : 'space-y-3.5')}>
      {/* Total Amount Input + Receipt / Auto-Sum Mode Switch */}
      {!hideTotalInput && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label className="text-sm font-medium text-gray-300 flex items-center gap-2">
              <Calculator className="w-4 h-4 text-purple-400" />
              Total Bill
              {isReadOnly && <span className="text-xs text-gray-500">(Locked)</span>}
            </label>
            {!isReadOnly && allowAutoTotal && (
              <div className="flex bg-white/5 border border-white/10 rounded-xl p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => handleToggleAutoSum(false)}
                  className={clsx(
                    'px-2.5 py-1 rounded-lg font-medium transition-colors',
                    !autoSumMode ? 'bg-white/15 text-white' : 'text-gray-400 hover:text-white'
                  )}
                >
                  Fixed total
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleAutoSum(true)}
                  className={clsx(
                    'px-2.5 py-1 rounded-lg font-medium transition-colors',
                    autoSumMode ? 'bg-purple-500/25 text-purple-200' : 'text-gray-400 hover:text-white'
                  )}
                >
                  Auto-sum
                </button>
              </div>
            )}
          </div>

          <div className="flex gap-2">
            <div className="relative flex-1">
              <span
                className={clsx(
                  'absolute left-4 top-1/2 -translate-y-1/2 font-mono font-bold',
                  isReadOnly || autoSumMode ? 'text-gray-500' : 'text-gray-400'
                )}
              >
                {currencySymbol}
              </span>
              <input
                type="number"
                inputMode="decimal"
                step="0.01"
                value={autoSumMode ? (effectiveTotal > 0 ? effectiveTotal.toFixed(2) : '') : totalAmountInput}
                onChange={(e) => setTotalAmountInput(e.target.value)}
                disabled={isReadOnly || autoSumMode}
                className={clsx(
                  'block w-full pl-9 pr-4 py-2.5 bg-white/5 border border-white/10 rounded-2xl text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-purple-500/40 focus:border-purple-500 font-mono text-lg',
                  (isReadOnly || autoSumMode) && 'opacity-70 cursor-not-allowed'
                )}
                placeholder={autoSumMode ? 'Adds up from items below' : '0.00'}
              />
            </div>
            {!isReadOnly && suggestedTotal && suggestedTotal > 0 && Math.abs(effectiveTotal - suggestedTotal) >= 0.01 && (
              <button
                type="button"
                onClick={handleUseSuggestedTotal}
                className="px-3 rounded-2xl bg-blue-500/15 border border-blue-500/30 text-blue-300 text-xs font-mono hover:bg-blue-500/25 transition-colors whitespace-nowrap"
              >
                {currencySymbol}{suggestedTotal.toFixed(2)}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Live Allocation Bar + Smart Action Chips */}
      <div
        className={clsx(
          'rounded-2xl border',
          compact ? 'p-2.5 bg-black/30 border-white/5' : 'p-3 bg-white/[0.03] border-white/10'
        )}
      >
        <div className="flex justify-between items-center text-xs mb-1.5">
          <span className="text-gray-400">
            {isImplicitAutoSum ? 'Auto-total from items' : 'Allocated'}
          </span>
          <span
            className={clsx(
              'font-mono font-bold',
              summary.isBalanced
                ? 'text-emerald-400'
                : summary.isOverAllocated
                ? 'text-red-400'
                : 'text-amber-300'
            )}
          >
            {currencySymbol}{summary.sum.toFixed(2)}
            {!isImplicitAutoSum && (
              <span className="text-gray-500 font-normal">
                {' '}/ {currencySymbol}{effectiveTotal.toFixed(2)}
              </span>
            )}
          </span>
        </div>

        {!isImplicitAutoSum && (
          <div className="h-1.5 bg-white/10 rounded-full overflow-hidden">
            <div
              className={clsx(
                'h-full rounded-full transition-all duration-300',
                summary.isBalanced
                  ? 'bg-emerald-500'
                  : summary.isOverAllocated
                  ? 'bg-red-500'
                  : 'bg-gradient-to-r from-blue-500 to-purple-500'
              )}
              style={{ width: `${summary.isOverAllocated ? 100 : summary.percentAllocated}%` }}
            />
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 mt-2">
          <span
            className={clsx(
              'text-[11px] flex items-center gap-1 font-medium',
              summary.isBalanced && !summary.hasMissingCategory && !summary.hasInvalidAmount
                ? 'text-emerald-400'
                : summary.isOverAllocated
                ? 'text-red-400'
                : 'text-gray-400'
            )}
          >
            {summary.isBalanced && !summary.hasMissingCategory && !summary.hasInvalidAmount ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5" />
                Balanced · {splits.length} items
              </>
            ) : summary.isOverAllocated ? (
              <>
                <AlertCircle className="w-3.5 h-3.5" />
                Over by <span className="font-mono">{currencySymbol}{Math.abs(summary.remaining).toFixed(2)}</span>
              </>
            ) : summary.isUnderAllocated ? (
              <>
                <AlertCircle className="w-3.5 h-3.5 text-amber-400" />
                Left: <span className="font-mono text-amber-300">{currencySymbol}{summary.remaining.toFixed(2)}</span>
              </>
            ) : isImplicitAutoSum ? (
              <span>Add items below — total updates automatically</span>
            ) : (
              <span>Enter amount & split items</span>
            )}
          </span>

          <div className="flex items-center gap-1.5 flex-wrap">
            {canSplitEqually && (
              <button
                type="button"
                onClick={handleEqualSplit}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] text-gray-300 hover:text-white transition-colors"
              >
                <Scale className="w-3 h-3" /> Equal
              </button>
            )}
            {canAddRemainder && (
              <button
                type="button"
                onClick={() => addSplit(true)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-purple-500/15 hover:bg-purple-500/25 border border-purple-500/30 text-[11px] text-purple-300 font-medium transition-colors"
              >
                <Wand2 className="w-3 h-3" /> + Left ({currencySymbol}{summary.remaining.toFixed(2)})
              </button>
            )}
            {summary.hasDuplicateCategories && (
              <button
                type="button"
                onClick={handleMergeDuplicates}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-blue-500/15 hover:bg-blue-500/25 border border-blue-500/30 text-[11px] text-blue-300 font-medium transition-colors"
              >
                <Merge className="w-3 h-3" /> Merge dupes
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Split Rows */}
      <div
        className={clsx(
          'space-y-2 overflow-y-auto pr-0.5 custom-scrollbar',
          compact ? 'max-h-[260px]' : 'max-h-[320px]'
        )}
      >
        {splits.map((split, index) => {
          const selectedCat = activeCategories.find((c) => c.id === split.categoryId);
          const subCategories = selectedCat?.subCategories || [];
          const suggestion = getSuggestion(split);
          const suggestedCat = suggestion
            ? activeCategories.find((c) => c.id === suggestion.categoryId)
            : undefined;
          const suggestedSub = suggestion?.subCategoryId
            ? suggestedCat?.subCategories?.find((sc) => sc.id === suggestion.subCategoryId)
            : undefined;
          const showRowFill =
            !isImplicitAutoSum &&
            effectiveTotal > 0 &&
            (summary.isUnderAllocated || (!split.amount && summary.remaining > 0));
          const rowSharePct =
            effectiveTotal > 0 && split.amount > 0
              ? Math.round((split.amount / effectiveTotal) * 100)
              : 0;

          return (
            <div
              key={split.id}
              className="rounded-2xl bg-white/[0.03] border border-white/10 p-2.5 space-y-2 transition-colors hover:border-white/15"
            >
              {/* Row 1: Category + Amount + Delete */}
              <div className="flex gap-2 items-center">
                <div className="flex items-center gap-2 flex-1 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/10"
                    style={{ backgroundColor: selectedCat?.color || '#52525b' }}
                  />
                  <Select
                    value={split.categoryId}
                    onChange={(val) =>
                      updateSplit(split.id, { categoryId: val, subCategoryId: undefined })
                    }
                    aria-label={`Split ${index + 1} category`}
                    placeholder="Select Category"
                    minMenuWidth={200}
                    options={[
                      { value: '', label: 'Select Category' },
                      ...activeCategories.map((c) => ({
                        value: c.id,
                        label: c.name,
                        color: c.color || undefined,
                        icon: c.icon || undefined,
                      })),
                    ]}
                    hideSelectedIcon
                    className="flex-1 min-w-0 bg-black/50 border border-white/10 rounded-xl px-2.5 py-2 text-xs text-white focus:outline-none focus:border-purple-500/70"
                  />
                </div>

                <div className="relative w-28 sm:w-32 shrink-0">
                  <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-500 text-xs font-mono">
                    {currencySymbol}
                  </span>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    placeholder="0.00"
                    aria-label={`Split ${index + 1} amount`}
                    value={split.amount > 0 ? split.amount : ''}
                    onChange={(e) => handleAmountChange(split.id, e.target.value)}
                    className="w-full bg-black/50 border border-white/10 rounded-xl pl-6 pr-2 py-2 text-xs sm:text-sm text-white font-mono focus:outline-none focus:border-purple-500/70"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => removeSplit(split.id)}
                  disabled={splits.length <= 1}
                  aria-label="Remove split row"
                  className="p-2 text-gray-500 hover:text-red-400 hover:bg-red-500/10 rounded-xl transition-colors disabled:opacity-25 disabled:cursor-not-allowed shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              {/* Optional Sub-category selector */}
              {subCategories.length > 0 && (
                <Select
                  value={split.subCategoryId || ''}
                  onChange={(val) =>
                    updateSplit(split.id, { subCategoryId: val || undefined })
                  }
                  aria-label={`Split ${index + 1} sub-category`}
                  placeholder="Sub-category (optional)"
                  options={[
                    { value: '', label: 'Sub-category (optional)' },
                    ...subCategories.map((sc) => ({
                      value: sc.id,
                      label: sc.name,
                    })),
                  ]}
                  className="w-full bg-black/40 border border-white/10 rounded-xl px-2.5 py-1.5 text-xs text-gray-200 focus:outline-none focus:border-purple-500/60"
                />
              )}

              {/* Row 2: Item note + % share + Fill Rest helper */}
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  placeholder="Item note (e.g. Apples, Detergent)"
                  value={split.note || ''}
                  onChange={(e) => handleNoteChange(split.id, e.target.value)}
                  className="flex-1 min-w-0 bg-transparent border-0 border-b border-white/10 px-0.5 py-1 text-xs text-gray-200 placeholder-gray-600 focus:outline-none focus:border-purple-500/60"
                />
                {rowSharePct > 0 && !isImplicitAutoSum && (
                  <span className="text-[10px] font-mono text-gray-500 shrink-0">
                    {rowSharePct}%
                  </span>
                )}
                {showRowFill && (
                  <button
                    type="button"
                    onClick={() => handleFillRowWithRemaining(split.id)}
                    className="text-[10px] font-medium text-blue-300 hover:text-blue-200 px-2 py-0.5 rounded-lg bg-blue-500/10 border border-blue-500/20 shrink-0 transition-colors"
                    title="Fill remaining balance into this row"
                  >
                    Fill rest
                  </button>
                )}
              </div>

              {/* Offline Smart Category Suggestion Chip */}
              {suggestion && suggestedCat && (
                <button
                  type="button"
                  onClick={() =>
                    updateSplit(split.id, {
                      categoryId: suggestion.categoryId,
                      subCategoryId: suggestion.subCategoryId,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-purple-500/15 hover:bg-purple-500/25 border border-purple-500/30 text-[11px] text-purple-200 transition-colors"
                >
                  <Sparkles className="w-3 h-3 text-purple-300" />
                  <span>
                    Use <strong>{suggestedCat.name}</strong>
                    {suggestedSub ? ` › ${suggestedSub.name}` : ''}
                  </span>
                  <span className="text-[10px] text-purple-300/70">
                    {suggestion.reason === 'history'
                      ? '· history'
                      : suggestion.reason === 'name'
                      ? '· match'
                      : '· smart'}
                  </span>
                </button>
              )}
            </div>
          );
        })}
      </div>

      {/* Add Row Button */}
      <button
        type="button"
        onClick={() => addSplit(false)}
        className={clsx(
          'w-full flex items-center justify-center gap-2 border border-dashed border-white/15 rounded-2xl text-gray-400 hover:text-white hover:border-white/30 hover:bg-white/5 transition-all text-xs font-medium',
          compact ? 'py-2' : 'py-2.5'
        )}
      >
        <Plus className="w-4 h-4" />
        Add Split Item
      </button>
    </div>
  );
}
