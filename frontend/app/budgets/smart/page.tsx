'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import clsx from 'clsx';
import {
  Sparkles,
  Plus,
  Trash2,
  ShieldCheck,
  TrendingUp,
  Zap,
  CalendarClock,
  Lock,
  ShoppingBasket,
  Loader2,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  CheckCircle2,
  SlidersHorizontal,
  Landmark,
  PiggyBank,
  PartyPopper,
  Tag,
} from 'lucide-react';
import Navbar from '@/components/Navbar';
import NativeHeader from '@/components/dashboard/NativeHeader';
import Select from '@/components/ui/Select';
import { useCategories, useBudgets, useTransactions } from '@/hooks/useLocalData';
import { budgetService } from '@/lib/localdb-services';
import type {
  Category,
  SmartAmountMode,
  SmartBudgetItem,
  SmartCadenceMonths,
  SmartIncomeFrequency,
  SmartIncomeSource,
  SmartItemBucket,
  SmartRangeStrategy,
} from '@/lib/db-types';
import {
  CADENCE_LABELS,
  OCCASION_PRESETS,
  buildSmartTemplates,
  getEffectiveOccurrenceAmount,
  getIncomeMonthlyEquivalent,
  getMonthlyReserve,
  getNextMonthOccurrence,
  isOccasionItem,
  suggestOccasionRangeFromTransactions,
  syncSmartBudgetTotals,
  toYearMonth,
  addMonthsToYearMonth,
  type OccasionPreset,
} from '@/lib/smart-budget-engine';

const fmtINR = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const uid = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

const parseKeywords = (raw: string): string[] | undefined => {
  const list = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return list.length > 0 ? list : undefined;
};

function SmartBudgetBuilderInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const editId = searchParams.get('id');

  const { categories, loading: catsLoading } = useCategories();
  const { addBudget, updateBudget } = useBudgets();
  const { transactions } = useTransactions();

  const [loading, setLoading] = useState(Boolean(editId));
  const [saving, setSaving] = useState(false);

  const [name, setName] = useState('Smart Monthly Plan');
  const [savingsTargetPct, setSavingsTargetPct] = useState(25);
  const [incomeSources, setIncomeSources] = useState<SmartIncomeSource[]>([]);
  const [items, setItems] = useState<SmartBudgetItem[]>([]);
  const [showTemplates, setShowTemplates] = useState(!editId);
  const [expandedItemIds, setExpandedItemIds] = useState<Set<string>>(new Set());
  const [expandedIncomeIds, setExpandedIncomeIds] = useState<Set<string>>(new Set());

  const expenseCategories = useMemo(
    () => categories.filter((c) => c.type === 'EXPENSE' && c.isActive !== false),
    [categories],
  );
  const debtCategories = useMemo(
    () => categories.filter((c) => c.type === 'DEBT' && c.isActive !== false),
    [categories],
  );
  const investmentCategories = useMemo(
    () => categories.filter((c) => c.type === 'INVESTMENT' && c.isActive !== false),
    [categories],
  );
  const incomeCategories = useMemo(
    () => categories.filter((c) => c.type === 'INCOME' && c.isActive !== false),
    [categories],
  );

  const templates = useMemo(() => buildSmartTemplates(categories), [categories]);

  // Preload existing budget when editing, or default to the smart scenario template on create
  useEffect(() => {
    if (catsLoading) return;
    if (!editId) {
      if (incomeSources.length === 0 && items.length === 0) {
        const defaultTpl = templates[0];
        if (defaultTpl) {
          setIncomeSources(defaultTpl.incomeSources);
          setItems(defaultTpl.items);
          setSavingsTargetPct(defaultTpl.settings.savingsTargetPercent ?? 25);
        }
      }
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const existing = await budgetService.getById(editId);
        if (!existing || cancelled) {
          router.push('/budgets');
          return;
        }
        setName(existing.name || 'Smart Monthly Plan');
        setIncomeSources(existing.smartIncomeSources ?? []);
        if (existing.smartItems && existing.smartItems.length > 0) {
          setItems(existing.smartItems);
        } else if (existing.budgetLimitConfig && existing.budgetLimitConfig.length > 0) {
          // Seamless upgrade from a legacy Standard Budget to Smart Budget
          const converted: SmartBudgetItem[] = existing.budgetLimitConfig.map((lim) => {
            const cat = categories.find((c) => c.id === lim.categoryId);
            const bucket: SmartItemBucket =
              cat?.type === 'DEBT'
                ? 'DEBT'
                : cat?.type === 'INVESTMENT'
                ? 'INVESTMENT'
                : 'FIXED';
            return {
              id: uid(bucket.toLowerCase()),
              name: cat?.name || 'Budget Item',
              bucket,
              amountMode: 'EXACT',
              amount: Number(lim.amount) || 0,
              cadenceMonths: 1,
              categoryId: lim.categoryId,
              isEssential: bucket !== 'INVESTMENT',
            };
          });
          setItems(converted);
        } else {
          setItems([]);
        }
        setSavingsTargetPct(existing.smartSettings?.savingsTargetPercent ?? 25);
        setShowTemplates(false);
      } catch (e) {
        console.error(e);
        router.push('/budgets');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editId, catsLoading]);

  const applyTemplate = (tplId: string) => {
    const tpl = templates.find((t) => t.id === tplId);
    if (!tpl) return;
    setIncomeSources(tpl.incomeSources.map((s) => ({ ...s })));
    setItems(tpl.items.map((i) => ({ ...i })));
    setSavingsTargetPct(tpl.settings.savingsTargetPercent ?? 20);
    if (tpl.id === 'salaried-freelance-household') {
      setName('Smart Household Plan');
    } else if (tpl.id === 'salaried-starter') {
      setName('Monthly Smart Plan');
    }
    setShowTemplates(false);
  };

  // ── Live Calculations ─────────────────────────────────────────────────────
  const live = useMemo(() => {
    const expectedIncome = incomeSources.reduce(
      (s, x) => s + getIncomeMonthlyEquivalent(x),
      0,
    );
    const guaranteedIncome = incomeSources
      .filter((x) => x.isGuaranteed)
      .reduce((s, x) => s + getIncomeMonthlyEquivalent(x), 0);
    const variableIncome = expectedIncome - guaranteedIncome;

    const fixedTotal = items
      .filter((i) => i.bucket === 'FIXED')
      .reduce((s, i) => s + getMonthlyReserve(i), 0);
    const variableTotal = items
      .filter((i) => i.bucket === 'VARIABLE')
      .reduce((s, i) => s + getMonthlyReserve(i), 0);
    const sinkingReserveTotal = items
      .filter((i) => i.bucket === 'SINKING')
      .reduce((s, i) => s + getMonthlyReserve(i), 0);
    const debtTotal = items
      .filter((i) => i.bucket === 'DEBT')
      .reduce((s, i) => s + getMonthlyReserve(i), 0);
    const investmentTotal = items
      .filter((i) => i.bucket === 'INVESTMENT')
      .reduce((s, i) => s + getMonthlyReserve(i), 0);

    const mandatoryOutflow =
      fixedTotal + variableTotal + sinkingReserveTotal + debtTotal;
    const totalOutflow = mandatoryOutflow + investmentTotal;
    const cashSavedFull = expectedIncome - totalOutflow;
    const realSavingsFull = cashSavedFull + investmentTotal;
    const cashSavedBaseOnly = guaranteedIncome - totalOutflow;
    const realSavingsBaseOnly = cashSavedBaseOnly + investmentTotal;
    const realSavingsRateFull =
      expectedIncome > 0
        ? Math.round((realSavingsFull / expectedIncome) * 1000) / 10
        : 0;
    const cashSavingsRateFull =
      expectedIncome > 0
        ? Math.round((cashSavedFull / expectedIncome) * 1000) / 10
        : 0;
    const fixedRatio =
      guaranteedIncome > 0
        ? Math.round(((fixedTotal + debtTotal) / guaranteedIncome) * 100)
        : 0;

    return {
      expectedIncome,
      guaranteedIncome,
      variableIncome,
      fixedTotal,
      variableTotal,
      sinkingReserveTotal,
      debtTotal,
      investmentTotal,
      totalOutflow,
      cashSavedFull,
      realSavingsFull,
      cashSavedBaseOnly,
      realSavingsBaseOnly,
      surplusFull: cashSavedFull,
      surplusBaseOnly: cashSavedBaseOnly,
      savingsRateFull: realSavingsRateFull,
      cashSavingsRateFull,
      fixedRatio,
      isBaseSafe: guaranteedIncome >= mandatoryOutflow,
    };
  }, [incomeSources, items]);

  // ── Income CRUD ───────────────────────────────────────────────────────────
  const addIncomeSource = () => {
    const id = uid('inc');
    setIncomeSources((prev) => [
      ...prev,
      {
        id,
        name: '',
        expectedAmount: 0,
        isGuaranteed: false,
        frequency: 'MONTHLY',
      },
    ]);
  };

  const updateIncome = (id: string, patch: Partial<SmartIncomeSource>) =>
    setIncomeSources((prev) =>
      prev.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    );

  const removeIncome = (id: string) =>
    setIncomeSources((prev) => prev.filter((s) => s.id !== id));

  // ── Item CRUD ─────────────────────────────────────────────────────────────
  const addItem = (bucket: SmartItemBucket) => {
    const id = uid(bucket.toLowerCase());
    const defaultNextDue =
      bucket === 'SINKING' ? addMonthsToYearMonth(toYearMonth(new Date()), 1) : undefined;
    setItems((prev) => [
      ...prev,
      {
        id,
        name: '',
        bucket,
        itemKind: bucket === 'SINKING' ? 'BILL' : undefined,
        amountMode: bucket === 'SINKING' ? 'RANGE' : 'EXACT',
        amount: 0,
        minAmount: bucket === 'SINKING' ? 0 : undefined,
        maxAmount: bucket === 'SINKING' ? 0 : undefined,
        rangeStrategy: bucket === 'SINKING' ? 'CONSERVATIVE' : 'AVERAGE',
        cadenceMonths: bucket === 'SINKING' ? 2 : 1,
        nextDueMonth: defaultNextDue,
        isEssential: true,
      },
    ]);
  };

  const addOccasion = (preset?: OccasionPreset) => {
    const id = uid('occasion');
    const now = new Date();
    const matchTerms = preset
      ? [...preset.matchTags, ...preset.matchKeywords]
      : [];
    const history =
      preset && transactions.length > 0
        ? suggestOccasionRangeFromTransactions(matchTerms, transactions, now)
        : null;
    const minAmt = history ? history.suggestedMin : preset?.minAmount ?? 3000;
    const maxAmt = history ? history.suggestedMax : preset?.maxAmount ?? 6000;

    setItems((prev) => [
      ...prev,
      {
        id,
        name: preset?.name ?? '',
        bucket: 'SINKING',
        itemKind: 'OCCASION',
        amountMode: 'RANGE',
        amount: maxAmt,
        minAmount: minAmt,
        maxAmount: maxAmt,
        rangeStrategy: 'CONSERVATIVE',
        cadenceMonths: 12,
        nextDueMonth: preset
          ? getNextMonthOccurrence(preset.defaultMonth, now)
          : addMonthsToYearMonth(toYearMonth(now), 2),
        isVariableDate: preset?.isVariableDate ?? false,
        matchTags: preset ? [...preset.matchTags] : undefined,
        matchKeywords: preset ? [...preset.matchKeywords] : undefined,
        reserveBalanceOffset: 0,
        isEssential: false,
        notes: history
          ? `Pre-filled from ${history.yearLabel} actuals (₹${history.totalSpent.toLocaleString('en-IN')} across ${history.count} tx).`
          : preset?.notes,
      },
    ]);
    setExpandedItemIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  };

  const updateItem = (id: string, patch: Partial<SmartBudgetItem>) =>
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));

  const removeItem = (id: string) =>
    setItems((prev) => prev.filter((it) => it.id !== id));

  const toggleExpandItem = (id: string) =>
    setExpandedItemIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleExpandIncome = (id: string) =>
    setExpandedIncomeIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // ── Save ──────────────────────────────────────────────────────────────────
  const handleSave = async () => {
    const cleanName = name.trim();
    if (!cleanName) {
      alert('Please enter a plan name.');
      return;
    }
    const cleanIncome = incomeSources
      .filter((s) => s.name.trim() && Number(s.expectedAmount) > 0)
      .map((s) => ({
        ...s,
        name: s.name.trim(),
        expectedAmount: Number(s.expectedAmount) || 0,
      }));
    const cleanItems = items
      .filter((i) => i.name.trim() && getEffectiveOccurrenceAmount(i) > 0)
      .map((i) => ({
        ...i,
        name: i.name.trim(),
        amount:
          i.amountMode === 'RANGE'
            ? Number(i.maxAmount ?? i.amount) || 0
            : Number(i.amount) || 0,
        minAmount:
          i.amountMode === 'RANGE' ? Number(i.minAmount) || 0 : undefined,
        maxAmount:
          i.amountMode === 'RANGE' ? Number(i.maxAmount) || 0 : undefined,
        cadenceMonths: i.bucket === 'SINKING' ? i.cadenceMonths : (1 as SmartCadenceMonths),
      }));

    if (cleanItems.length === 0) {
      alert('Add at least one expense item with an amount greater than 0.');
      return;
    }

    const { totalBudget } = syncSmartBudgetTotals(cleanItems);
    const payload = {
      name: cleanName,
      budgetMode: 'RECURRING' as const,
      budgetStrategy: 'SMART' as const,
      status: 'ACTIVE',
      totalBudget,
      budgetLimitConfig: [], // Smart engine handles split + keyword matching across all expenses
      smartIncomeSources: cleanIncome,
      smartItems: cleanItems,
      smartSettings: {
        savingsTargetPercent: savingsTargetPct,
        stressTestGuaranteedOnly: true,
      },
    };

    setSaving(true);
    try {
      if (editId) {
        await updateBudget(editId, payload);
        router.push(`/budgets/${editId}`);
      } else {
        const created = await addBudget({ ...payload, totalSpent: 0 });
        router.push(`/budgets/${created.id}`);
      }
    } catch (e) {
      console.error(e);
      alert('Failed to save Smart Budget plan.');
    } finally {
      setSaving(false);
    }
  };

  if (loading || catsLoading) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center">
        <Loader2 className="w-6 h-6 text-white animate-spin" />
      </div>
    );
  }

  const bucketConfig: Array<{
    bucket: SmartItemBucket;
    title: string;
    subtitle: string;
    icon: typeof Lock;
    accentText: string;
    accentBg: string;
    addLabel: string;
  }> = [
    {
      bucket: 'DEBT',
      title: 'Debt & Loan Repayments',
      subtitle: 'Loan EMIs and credit repayments — mandatory outflows tracked separately from living spend.',
      icon: Landmark,
      accentText: 'text-purple-300',
      accentBg: 'bg-purple-500/15 border-purple-500/25',
      addLabel: 'Add Debt / EMI',
    },
    {
      bucket: 'FIXED',
      title: 'Fixed Monthly Living',
      subtitle: 'Rent, broadband, subscriptions — predictable monthly living expenses.',
      icon: Lock,
      accentText: 'text-blue-400',
      accentBg: 'bg-blue-500/15 border-blue-500/20',
      addLabel: 'Add Fixed Bill',
    },
    {
      bucket: 'VARIABLE',
      title: 'Dynamic Monthly Essentials',
      subtitle: 'Petrol, vegetables, fruits, non-veg — flexible or range-based.',
      icon: ShoppingBasket,
      accentText: 'text-emerald-400',
      accentBg: 'bg-emerald-500/15 border-emerald-500/20',
      addLabel: 'Add Dynamic Expense',
    },
    {
      bucket: 'SINKING',
      title: 'Periodic Bills & Sinking Funds',
      subtitle:
        'Bi-monthly EB (₹3k–₹5k), quarterly LIC (₹11k) — auto-smoothed into monthly reserves.',
      icon: CalendarClock,
      accentText: 'text-indigo-400',
      accentBg: 'bg-indigo-500/15 border-indigo-500/20',
      addLabel: 'Add Periodic Bill',
    },
    {
      bucket: 'INVESTMENT',
      title: 'Investments & Wealth Goals',
      subtitle:
        'Gold, SIP, Mutual Funds, Stocks, FD — outflow from bank, counts toward your Real Savings Rate.',
      icon: PiggyBank,
      accentText: 'text-cyan-300',
      accentBg: 'bg-cyan-500/15 border-cyan-500/25',
      addLabel: 'Add Investment Goal',
    },
  ];

  const renderItemRow = (item: SmartBudgetItem) => {
    const isExpanded = expandedItemIds.has(item.id);
    const monthlyReserve = getMonthlyReserve(item);
    const categoryPool =
      item.bucket === 'DEBT'
        ? debtCategories
        : item.bucket === 'INVESTMENT'
        ? investmentCategories
        : expenseCategories;
    const categoryLinkLabel =
      item.bucket === 'DEBT'
        ? 'Link Debt Category'
        : item.bucket === 'INVESTMENT'
        ? 'Link Investment Category'
        : 'Link Expense Category';
    const selectedCat = categoryPool.find((c) => c.id === item.categoryId);
    const isSinking = item.bucket === 'SINKING';
    const isOccasion = isOccasionItem(item);
    const occasionHistory =
      isOccasion && transactions.length > 0
        ? suggestOccasionRangeFromTransactions(
            [
              ...(item.matchTags ?? []),
              ...(item.matchKeywords ?? []),
              ...(item.name.trim() ? [item.name.trim()] : []),
            ],
            transactions,
          )
        : null;

    return (
      <motion.div
        key={item.id}
        layout
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, height: 0 }}
        className="bg-black/40 border border-white/5 rounded-2xl p-3.5 sm:p-4 space-y-3"
      >
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="flex-1 min-w-0">
            <input
              type="text"
              value={item.name}
              onChange={(e) => updateItem(item.id, { name: e.target.value })}
              placeholder={
                isSinking
                  ? 'e.g. EB Electricity Bill'
                  : item.bucket === 'DEBT'
                  ? 'e.g. Home Loan EMI'
                  : item.bucket === 'INVESTMENT'
                  ? 'e.g. Gold / SIP Goal'
                  : item.bucket === 'FIXED'
                  ? 'e.g. House Rent'
                  : 'e.g. Vegetables'
              }
              className="w-full bg-transparent text-white font-semibold text-sm placeholder-gray-600 focus:outline-none"
            />
            <div className="flex flex-wrap items-center gap-2 mt-1.5">
              {/* Exact vs Range Toggle */}
              <div className="inline-flex bg-[#1c1c1e] rounded-lg p-0.5 border border-white/5">
                {(['EXACT', 'RANGE'] as SmartAmountMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() =>
                      updateItem(item.id, {
                        amountMode: mode,
                        minAmount:
                          mode === 'RANGE'
                            ? item.minAmount || Math.round((item.amount || 0) * 0.8)
                            : undefined,
                        maxAmount:
                          mode === 'RANGE'
                            ? item.maxAmount || Math.round((item.amount || 0) * 1.2)
                            : undefined,
                        rangeStrategy: item.rangeStrategy || (isSinking ? 'CONSERVATIVE' : 'AVERAGE'),
                      })
                    }
                    className={clsx(
                      'px-2 py-0.5 rounded-md text-[10px] font-bold transition-colors',
                      item.amountMode === mode
                        ? 'bg-white/15 text-white'
                        : 'text-gray-500 hover:text-gray-300',
                    )}
                  >
                    {mode === 'EXACT' ? 'Fixed ₹' : 'Range ₹'}
                  </button>
                ))}
              </div>

              {isSinking && (
                <Select
                  value={String(item.cadenceMonths)}
                  onChange={(val) =>
                    updateItem(item.id, {
                      cadenceMonths: Number(val) as SmartCadenceMonths,
                    })
                  }
                  searchable={false}
                  minMenuWidth={150}
                  options={([2, 3, 6, 12] as SmartCadenceMonths[]).map((c) => ({
                    value: String(c),
                    label: CADENCE_LABELS[c],
                  }))}
                  className="bg-[#1c1c1e] border border-white/10 rounded-lg px-2 py-1 text-[11px] text-purple-300 font-semibold focus:outline-none"
                />
              )}

              <span className="text-[11px] font-mono text-gray-400">
                → <strong className="text-white">{fmtINR(monthlyReserve)}</strong>/mo
                {isSinking ? ' reserve' : ''}
              </span>
            </div>
          </div>

          {/* Amount inputs */}
          <div className="flex items-center gap-2 shrink-0">
            {item.amountMode === 'EXACT' ? (
              <div className="flex items-center bg-[#1c1c1e] border border-white/10 rounded-xl px-2.5 py-2">
                <span className="text-gray-500 text-xs mr-1">₹</span>
                <input
                  type="number"
                  inputMode="numeric"
                  value={item.amount || ''}
                  onChange={(e) =>
                    updateItem(item.id, { amount: parseFloat(e.target.value) || 0 })
                  }
                  placeholder="0"
                  className="w-24 bg-transparent text-right text-white font-mono text-sm focus:outline-none"
                />
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                <div className="flex items-center bg-[#1c1c1e] border border-white/10 rounded-xl px-2 py-2">
                  <span className="text-gray-500 text-[10px] mr-0.5">₹</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    value={item.minAmount ?? ''}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value) || 0;
                      updateItem(item.id, { minAmount: v });
                    }}
                    placeholder="Min"
                    className="w-16 bg-transparent text-right text-white font-mono text-xs focus:outline-none"
                  />
                </div>
                <span className="text-gray-600 text-xs">–</span>
                <div className="flex items-center bg-[#1c1c1e] border border-white/10 rounded-xl px-2 py-2">
                  <span className="text-gray-500 text-[10px] mr-0.5">₹</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    value={item.maxAmount ?? ''}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value) || 0;
                      updateItem(item.id, { maxAmount: v, amount: v });
                    }}
                    placeholder="Max"
                    className="w-16 bg-transparent text-right text-white font-mono text-xs focus:outline-none"
                  />
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => toggleExpandItem(item.id)}
              className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-gray-400 hover:text-white transition-colors"
              title="More options (due month, range mode, category link)"
            >
              {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => removeItem(item.id)}
              className="p-2 rounded-xl hover:bg-red-500/15 text-gray-500 hover:text-red-400 transition-colors"
              title="Remove item"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Expanded Smart Rules */}
        <AnimatePresence>
          {isExpanded && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="overflow-hidden border-t border-white/5 pt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs"
            >
              {item.amountMode === 'RANGE' && (
                <div>
                  <label className="text-[10px] font-bold uppercase tracking-wider text-gray-500 block mb-1">
                    Planning Mode
                  </label>
                  <Select
                    value={item.rangeStrategy || (isSinking ? 'CONSERVATIVE' : 'AVERAGE')}
                    onChange={(val) =>
                      updateItem(item.id, {
                        rangeStrategy: val as SmartRangeStrategy,
                      })
                    }
                    searchable={false}
                    options={[
                      {
                        value: 'CONSERVATIVE',
                        label: `Conservative (Plan Max ₹${(item.maxAmount ?? 0).toLocaleString('en-IN')})`,
                      },
                      {
                        value: 'AVERAGE',
                        label: `Average (Midpoint ₹${Math.round(((item.minAmount ?? 0) + (item.maxAmount ?? 0)) / 2).toLocaleString('en-IN')})`,
                      },
                      {
                        value: 'MINIMUM',
                        label: `Minimum (Plan Min ₹${(item.minAmount ?? 0).toLocaleString('en-IN')})`,
                      },
                    ]}
                    className="w-full bg-[#1c1c1e] border border-white/10 rounded-xl px-2.5 py-2 text-white text-xs focus:outline-none"
                  />
                </div>
              )}

              {isSinking && (
                <>
                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-wider text-gray-500 block mb-1">
                      Next Due Month
                    </label>
                    <input
                      type="month"
                      value={item.nextDueMonth || ''}
                      onChange={(e) =>
                        updateItem(item.id, { nextDueMonth: e.target.value })
                      }
                      className="w-full bg-[#1c1c1e] border border-white/10 rounded-xl px-2.5 py-2 text-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-wider text-gray-500 block mb-1">
                      Already Saved Reserve (₹)
                    </label>
                    <input
                      type="number"
                      inputMode="numeric"
                      value={item.reserveBalanceOffset || ''}
                      onChange={(e) =>
                        updateItem(item.id, {
                          reserveBalanceOffset: parseFloat(e.target.value) || 0,
                        })
                      }
                      placeholder="0"
                      className="w-full bg-[#1c1c1e] border border-white/10 rounded-xl px-2.5 py-2 text-white font-mono focus:outline-none"
                    />
                  </div>
                </>
              )}

              <div>
                <label className="text-[10px] font-bold uppercase tracking-wider text-gray-500 block mb-1">
                  {categoryLinkLabel}
                </label>
                <Select
                  value={item.categoryId || ''}
                  onChange={(val) =>
                    updateItem(item.id, {
                      categoryId: val || undefined,
                      subCategoryId: undefined,
                    })
                  }
                  options={[
                    { value: '', label: 'Auto-match by keywords' },
                    ...categoryPool.map((c: Category) => ({
                      value: c.id,
                      label: c.name,
                      icon: c.icon || undefined,
                    })),
                  ]}
                  className="w-full bg-[#1c1c1e] border border-white/10 rounded-xl px-2.5 py-2 text-white text-xs focus:outline-none"
                />
              </div>

              {selectedCat?.subCategories && selectedCat.subCategories.length > 0 && (
                <div>
                  <label className="text-[10px] font-bold uppercase tracking-wider text-gray-500 block mb-1">
                    Sub-Category (Optional)
                  </label>
                  <Select
                    value={item.subCategoryId || ''}
                    onChange={(val) =>
                      updateItem(item.id, {
                        subCategoryId: val || undefined,
                      })
                    }
                    options={[
                      { value: '', label: 'Any sub-category' },
                      ...selectedCat.subCategories.map((sub) => ({
                        value: sub.id,
                        label: sub.name,
                      })),
                    ]}
                    className="w-full bg-[#1c1c1e] border border-white/10 rounded-xl px-2.5 py-2 text-white text-xs focus:outline-none"
                  />
                </div>
              )}

              <div className="sm:col-span-2 lg:col-span-1">
                <label className="text-[10px] font-bold uppercase tracking-wider text-gray-500 block mb-1">
                  Match Keywords (comma-sep)
                </label>
                <input
                  type="text"
                  value={(item.matchKeywords ?? []).join(', ')}
                  onChange={(e) =>
                    updateItem(item.id, {
                      matchKeywords: parseKeywords(e.target.value),
                    })
                  }
                  placeholder="e.g. eb, tneb, power"
                  className="w-full bg-[#1c1c1e] border border-white/10 rounded-xl px-2.5 py-2 text-white placeholder-gray-600 focus:outline-none"
                />
              </div>

              {isOccasion && (
                <>
                  <div className="sm:col-span-2 lg:col-span-2">
                    <label className="text-[10px] font-bold uppercase tracking-wider text-pink-400/90 flex items-center gap-1 mb-1">
                      <Tag className="w-3 h-3" /> Match Transaction Tags (prevents double-counting)
                    </label>
                    <input
                      type="text"
                      value={(item.matchTags ?? []).join(', ')}
                      onChange={(e) =>
                        updateItem(item.id, {
                          matchTags: parseKeywords(e.target.value),
                        })
                      }
                      placeholder="e.g. Valentine's Day, Diwali"
                      className="w-full bg-[#1c1c1e] border border-pink-500/20 rounded-xl px-2.5 py-2 text-white placeholder-gray-600 focus:outline-none"
                    />
                  </div>
                  <div className="flex items-end">
                    <label className="flex items-center gap-2 text-[11px] text-gray-300 cursor-pointer bg-[#1c1c1e] border border-white/10 rounded-xl px-3 py-2 w-full">
                      <input
                        type="checkbox"
                        checked={Boolean(item.isVariableDate)}
                        onChange={(e) =>
                          updateItem(item.id, { isVariableDate: e.target.checked })
                        }
                        className="accent-pink-500"
                      />
                      <span>Floating festival date (shifts yearly)</span>
                    </label>
                  </div>
                  {occasionHistory && (
                    <div className="sm:col-span-2 lg:col-span-3 flex flex-wrap items-center justify-between gap-2 bg-pink-500/10 border border-pink-500/20 rounded-xl px-3 py-2">
                      <span className="text-[11px] text-pink-100">
                        Last year ({occasionHistory.yearLabel}): spent{' '}
                        <strong className="font-mono">{fmtINR(occasionHistory.totalSpent)}</strong>{' '}
                        across {occasionHistory.count} tagged tx.
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          updateItem(item.id, {
                            amountMode: 'RANGE',
                            minAmount: occasionHistory.suggestedMin,
                            maxAmount: occasionHistory.suggestedMax,
                            amount: occasionHistory.suggestedMax,
                          })
                        }
                        className="px-2.5 py-1 rounded-lg bg-pink-500/25 hover:bg-pink-500/35 text-pink-100 text-[10px] font-bold transition-colors"
                      >
                        Use {fmtINR(occasionHistory.suggestedMin)}–{fmtINR(occasionHistory.suggestedMax)}
                      </button>
                    </div>
                  )}
                </>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    );
  };

  return (
    <div className="min-h-screen bg-black text-white font-sans pb-44 md:pb-32 relative overflow-x-clip">
      <div className="pointer-events-none fixed inset-x-0 top-0 h-80 bg-gradient-to-b from-purple-600/[0.09] via-blue-600/[0.04] to-transparent" />
      <Navbar />

      <main className="max-w-4xl mx-auto px-4 sm:px-6 pt-0 md:pt-8 space-y-6 relative z-10">
        <NativeHeader
          title={editId ? 'Edit Smart Plan' : 'Smart Budget Engine'}
          backUrl={editId ? `/budgets/${editId}` : '/budgets'}
        />

        {/* Desktop Title */}
        <div className="hidden md:flex items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-purple-500/15 border border-purple-500/25 text-purple-300 text-[11px] font-bold mb-2">
              <Sparkles className="w-3 h-3" /> Smart Budget Engine
            </div>
            <h1 className="text-3xl font-bold tracking-tight">
              {editId ? 'Edit Smart Plan' : 'Build Your Smart Budget'}
            </h1>
            <p className="text-sm text-gray-400 mt-1">
              Handle multiple income streams, fixed EMIs, dynamic groceries & periodic sinking funds automatically.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowTemplates((v) => !v)}
            className="px-4 py-2 rounded-2xl bg-[#1c1c1e]/80 border border-white/10 text-xs font-bold text-gray-300 hover:text-white flex items-center gap-2 transition-colors"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            {showTemplates ? 'Hide Templates' : 'Load Template'}
          </button>
        </div>

        {/* Template Picker */}
        <AnimatePresence>
          {showTemplates && (
            <motion.section
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, height: 0 }}
              className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-purple-500/20 rounded-3xl p-5 space-y-3"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-bold uppercase tracking-wider text-purple-300 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" /> Quick-Start Templates
                </h2>
                <button
                  type="button"
                  onClick={() => setShowTemplates(false)}
                  className="text-xs text-gray-500 hover:text-white"
                >
                  Close
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {templates.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => applyTemplate(tpl.id)}
                    className="text-left p-4 rounded-2xl bg-black/50 border border-white/5 hover:border-purple-500/50 transition-all active:scale-[0.98] space-y-1.5"
                  >
                    <p className="text-sm font-bold text-white">{tpl.name}</p>
                    <p className="text-xs text-gray-400 leading-relaxed">
                      {tpl.subtitle}
                    </p>
                  </button>
                ))}
              </div>
            </motion.section>
          )}
        </AnimatePresence>

        {/* Plan Name & Savings Goal */}
        <section className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-5 grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="sm:col-span-2">
            <label className="text-[11px] font-bold uppercase tracking-wider text-gray-500 block mb-1.5">
              Plan Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Smart Household Plan"
              className="w-full bg-black/50 border border-white/10 rounded-2xl px-4 py-2.5 text-sm text-white placeholder-gray-600 focus:outline-none focus:border-blue-500/60"
            />
          </div>
          <div>
            <label className="text-[11px] font-bold uppercase tracking-wider text-gray-500 block mb-1.5">
              Savings Goal (%)
            </label>
            <div className="flex items-center bg-black/50 border border-white/10 rounded-2xl px-4 py-2.5">
              <input
                type="number"
                min={0}
                max={90}
                value={savingsTargetPct}
                onChange={(e) =>
                  setSavingsTargetPct(
                    Math.max(0, Math.min(90, Number(e.target.value) || 0)),
                  )
                }
                className="flex-1 bg-transparent text-sm text-white font-mono focus:outline-none"
              />
              <span className="text-gray-500 text-xs font-bold">%</span>
            </div>
          </div>
        </section>

        {/* Live Stress-Test Banner */}
        <section className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-gradient-to-br from-blue-500/20 to-purple-600/20 border border-blue-500/25 rounded-3xl p-4">
            <span className="text-[10px] font-bold uppercase tracking-wider text-blue-200">
              Total Income
            </span>
            <p className="text-xl font-bold font-mono tabular-nums text-white mt-1">
              {fmtINR(live.expectedIncome)}
            </p>
            <p className="text-[10px] text-blue-200/70 mt-0.5 font-mono">
              {fmtINR(live.guaranteedIncome)} base + {fmtINR(live.variableIncome)} var
            </p>
          </div>
          <div className="bg-[#1c1c1e]/80 border border-white/5 rounded-3xl p-4">
            <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-300">
              Real Savings Rate
            </span>
            <p
              className={clsx(
                'text-xl font-bold font-mono tabular-nums mt-1',
                live.savingsRateFull >= 20 ? 'text-emerald-400' : 'text-amber-400',
              )}
            >
              {live.savingsRateFull}%
            </p>
            <p className="text-[10px] text-gray-400 mt-0.5 font-mono">
              {fmtINR(live.investmentTotal)} inv + {live.cashSavedFull < 0 ? '-' : ''}
              {fmtINR(Math.abs(live.cashSavedFull))} cash
            </p>
          </div>
          <div className="bg-[#1c1c1e]/80 border border-white/5 rounded-3xl p-4">
            <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
              Cash Left (Bank)
            </span>
            <p
              className={clsx(
                'text-xl font-bold font-mono tabular-nums mt-1',
                live.cashSavedFull >= 0 ? 'text-emerald-400' : 'text-red-400',
              )}
            >
              {live.cashSavedFull < 0 ? '-' : ''}
              {fmtINR(Math.abs(live.cashSavedFull))}
            </p>
            <p className="text-[10px] text-gray-500 mt-0.5 font-mono">
              {live.cashSavingsRateFull}% cash saved
            </p>
          </div>
          <div
            className={clsx(
              'rounded-3xl p-4 border',
              live.isBaseSafe
                ? 'bg-emerald-500/10 border-emerald-500/20'
                : 'bg-amber-500/10 border-amber-500/25',
            )}
          >
            <span
              className={clsx(
                'text-[10px] font-bold uppercase tracking-wider flex items-center gap-1',
                live.isBaseSafe ? 'text-emerald-300' : 'text-amber-300',
              )}
            >
              {live.isBaseSafe ? (
                <ShieldCheck className="w-3 h-3" />
              ) : (
                <AlertTriangle className="w-3 h-3" />
              )}
              Base-Only Test
            </span>
            <p
              className={clsx(
                'text-xl font-bold font-mono tabular-nums mt-1',
                live.isBaseSafe ? 'text-emerald-400' : 'text-amber-400',
              )}
            >
              {live.surplusBaseOnly < 0 ? '-' : '+'}
              {fmtINR(Math.abs(live.surplusBaseOnly))}
            </p>
            <p className="text-[10px] text-gray-400 mt-0.5">
              if variable = ₹0
            </p>
          </div>
        </section>

        {/* Income Streams */}
        <section className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 border border-emerald-500/20 flex items-center justify-center text-emerald-400 shrink-0">
                <TrendingUp className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-white">Income Streams</h2>
                <p className="text-xs text-gray-400">
                  Separate guaranteed salary from variable freelance so the engine can stress-test your bills.
                </p>
              </div>
            </div>
            <span className="text-sm font-bold font-mono text-emerald-400 shrink-0">
              {fmtINR(live.expectedIncome)}/mo
            </span>
          </div>

          <div className="space-y-2.5">
            {incomeSources.map((src) => {
              const isExp = expandedIncomeIds.has(src.id);
              return (
                <div
                  key={src.id}
                  className="bg-black/40 border border-white/5 rounded-2xl p-3.5 sm:p-4 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                    <div className="flex-1 min-w-0">
                      <input
                        type="text"
                        value={src.name}
                        onChange={(e) => updateIncome(src.id, { name: e.target.value })}
                        placeholder="e.g. Full-Time Salary or Freelance"
                        className="w-full bg-transparent text-white font-semibold text-sm placeholder-gray-600 focus:outline-none"
                      />
                      <div className="flex flex-wrap items-center gap-2 mt-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            updateIncome(src.id, { isGuaranteed: !src.isGuaranteed })
                          }
                          className={clsx(
                            'px-2.5 py-0.5 rounded-full text-[10px] font-bold border transition-colors flex items-center gap-1',
                            src.isGuaranteed
                              ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                              : 'bg-amber-500/15 border-amber-500/30 text-amber-300',
                          )}
                        >
                          {src.isGuaranteed ? (
                            <>
                              <CheckCircle2 className="w-3 h-3" /> Guaranteed
                            </>
                          ) : (
                            <>
                              <Zap className="w-3 h-3" /> Variable
                            </>
                          )}
                        </button>
                        <Select
                          value={src.frequency}
                          onChange={(val) =>
                            updateIncome(src.id, {
                              frequency: val as SmartIncomeFrequency,
                            })
                          }
                          searchable={false}
                          minMenuWidth={130}
                          options={[
                            { value: 'MONTHLY', label: 'Monthly' },
                            { value: 'BI_MONTHLY', label: 'Bi-monthly' },
                            { value: 'QUARTERLY', label: 'Quarterly' },
                            { value: 'HALF_YEARLY', label: 'Half-yearly' },
                            { value: 'YEARLY', label: 'Yearly' },
                          ]}
                          className="bg-[#1c1c1e] border border-white/10 rounded-lg px-2 py-0.5 text-[11px] text-gray-300 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <div className="flex items-center bg-[#1c1c1e] border border-white/10 rounded-xl px-2.5 py-2">
                        <span className="text-gray-500 text-xs mr-1">₹</span>
                        <input
                          type="number"
                          inputMode="numeric"
                          value={src.expectedAmount || ''}
                          onChange={(e) =>
                            updateIncome(src.id, {
                              expectedAmount: parseFloat(e.target.value) || 0,
                            })
                          }
                          placeholder="0"
                          className="w-24 bg-transparent text-right text-white font-mono text-sm focus:outline-none"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => toggleExpandIncome(src.id)}
                        className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-gray-400 hover:text-white transition-colors"
                      >
                        {isExp ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => removeIncome(src.id)}
                        className="p-2 rounded-xl hover:bg-red-500/15 text-gray-500 hover:text-red-400 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {isExp && (
                    <div className="border-t border-white/5 pt-3 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div>
                        <label className="text-[10px] font-bold uppercase tracking-wider text-gray-500 block mb-1">
                          Link Income Category
                        </label>
                        <Select
                          value={src.categoryId || ''}
                          onChange={(val) =>
                            updateIncome(src.id, {
                              categoryId: val || undefined,
                            })
                          }
                          options={[
                            { value: '', label: 'Auto-match by keywords' },
                            ...incomeCategories.map((c: Category) => ({
                              value: c.id,
                              label: c.name,
                              icon: c.icon || undefined,
                            })),
                          ]}
                          className="w-full bg-[#1c1c1e] border border-white/10 rounded-xl px-2.5 py-2 text-white text-xs focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold uppercase tracking-wider text-gray-500 block mb-1">
                          Match Keywords
                        </label>
                        <input
                          type="text"
                          value={(src.matchKeywords ?? []).join(', ')}
                          onChange={(e) =>
                            updateIncome(src.id, {
                              matchKeywords: parseKeywords(e.target.value),
                            })
                          }
                          placeholder="e.g. salary, freelance"
                          className="w-full bg-[#1c1c1e] border border-white/10 rounded-xl px-2.5 py-2 text-white placeholder-gray-600 focus:outline-none"
                        />
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <button
            type="button"
            onClick={addIncomeSource}
            className="w-full py-2.5 border border-dashed border-white/10 hover:border-emerald-500/40 rounded-2xl text-xs font-bold text-gray-400 hover:text-emerald-300 flex items-center justify-center gap-1.5 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" /> Add Income Stream
          </button>
        </section>

        {/* Expense Buckets: DEBT / FIXED / VARIABLE / SINKING (+ Special Occasions) / INVESTMENT */}
        {bucketConfig.map((cfg) => {
          const Icon = cfg.icon;
          const bucketItems =
            cfg.bucket === 'SINKING'
              ? items.filter((i) => i.bucket === 'SINKING' && !isOccasionItem(i))
              : items.filter((i) => i.bucket === cfg.bucket);
          const bucketTotal = bucketItems.reduce(
            (s, i) => s + getMonthlyReserve(i),
            0,
          );
          return (
            <section
              key={cfg.bucket}
              className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-5 space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div
                    className={clsx(
                      'w-10 h-10 rounded-2xl border flex items-center justify-center shrink-0',
                      cfg.accentBg,
                      cfg.accentText,
                    )}
                  >
                    <Icon className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-white">{cfg.title}</h2>
                    <p className="text-xs text-gray-400">{cfg.subtitle}</p>
                  </div>
                </div>
                <span className={clsx('text-sm font-bold font-mono shrink-0', cfg.accentText)}>
                  {fmtINR(bucketTotal)}/mo
                </span>
              </div>

              <div className="space-y-2.5">
                <AnimatePresence initial={false}>
                  {bucketItems.map(renderItemRow)}
                </AnimatePresence>
                {bucketItems.length === 0 && (
                  <p className="text-xs text-gray-500 text-center py-4 bg-black/30 rounded-2xl border border-dashed border-white/5">
                    No items in this bucket yet.
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={() => addItem(cfg.bucket)}
                className="w-full py-2.5 border border-dashed border-white/10 hover:border-white/25 rounded-2xl text-xs font-bold text-gray-400 hover:text-white flex items-center justify-center gap-1.5 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" /> {cfg.addLabel}
              </button>
            </section>
          );
        })}

        {/* Special Occasions & Seasonal Reserve */}
        {(() => {
          const occasionList = items.filter(isOccasionItem);
          const occasionTotal = occasionList.reduce(
            (s, i) => s + getMonthlyReserve(i),
            0,
          );
          const existingNames = new Set(
            occasionList.map((o) => o.name.trim().toLowerCase()),
          );
          return (
            <section className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-pink-500/20 rounded-3xl p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl border bg-pink-500/15 border-pink-500/25 flex items-center justify-center shrink-0 text-pink-300">
                    <PartyPopper className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-white">
                      Special Occasions &amp; Festivals
                    </h2>
                    <p className="text-xs text-gray-400">
                      New Year, Valentine&apos;s Day, Diwali, Anniversary — spot quiet months (like March) and save before peak months hit.
                    </p>
                  </div>
                </div>
                <span className="text-sm font-bold font-mono shrink-0 text-pink-300">
                  {fmtINR(occasionTotal)}/mo
                </span>
              </div>

              {/* 1-Tap Occasion Presets */}
              <div className="flex flex-wrap gap-1.5">
                {OCCASION_PRESETS.map((preset) => {
                  const alreadyAdded = existingNames.has(preset.name.toLowerCase());
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      disabled={alreadyAdded}
                      onClick={() => addOccasion(preset)}
                      className={clsx(
                        'px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors',
                        alreadyAdded
                          ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-300/70 cursor-default'
                          : 'bg-pink-500/10 border-pink-500/25 text-pink-200 hover:bg-pink-500/20',
                      )}
                    >
                      {alreadyAdded ? `✓ ${preset.name}` : `+ ${preset.name}`}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-2.5">
                <AnimatePresence initial={false}>
                  {occasionList.map(renderItemRow)}
                </AnimatePresence>
                {occasionList.length === 0 && (
                  <p className="text-xs text-gray-500 text-center py-4 bg-black/30 rounded-2xl border border-dashed border-pink-500/15">
                    Tap any preset above or add a custom occasion (auto-matches transaction tags!).
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={() => addOccasion()}
                className="w-full py-2.5 border border-dashed border-pink-500/25 hover:border-pink-400/50 rounded-2xl text-xs font-bold text-pink-200/80 hover:text-pink-100 flex items-center justify-center gap-1.5 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" /> Add Custom Occasion
              </button>
            </section>
          );
        })()}
      </main>

      {/* Sticky Save Footer */}
      <div className="fixed bottom-0 left-0 right-0 z-30 bg-black/85 backdrop-blur-2xl border-t border-white/10 px-4 pt-3 pb-7 md:pb-4">
        <div className="max-w-4xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-4 text-xs font-mono">
            <div>
              <span className="text-gray-500 block text-[10px] uppercase font-sans font-bold">
                Monthly Outflow
              </span>
              <span className="text-white font-bold">{fmtINR(live.totalOutflow)}</span>
            </div>
            <div className="w-px h-7 bg-white/10" />
            <div>
              <span className="text-gray-500 block text-[10px] uppercase font-sans font-bold">
                Real Savings
              </span>
              <span className="text-cyan-300 font-bold">
                {live.savingsRateFull}%
              </span>
            </div>
            <div className="w-px h-7 bg-white/10" />
            <div>
              <span className="text-gray-500 block text-[10px] uppercase font-sans font-bold">
                Cash Left
              </span>
              <span
                className={clsx(
                  'font-bold',
                  live.cashSavedFull >= 0 ? 'text-emerald-400' : 'text-red-400',
                )}
              >
                {live.cashSavedFull < 0 ? '-' : ''}
                {fmtINR(Math.abs(live.cashSavedFull))}
              </span>
            </div>
            <div className="w-px h-7 bg-white/10" />
            <div>
              <span className="text-gray-500 block text-[10px] uppercase font-sans font-bold">
                Base Only
              </span>
              <span
                className={clsx(
                  'font-bold',
                  live.isBaseSafe ? 'text-blue-400' : 'text-amber-400',
                )}
              >
                {live.surplusBaseOnly >= 0 ? '+' : ''}
                {fmtINR(live.surplusBaseOnly)}
              </span>
            </div>
          </div>

          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={() => router.back()}
              className="flex-1 sm:flex-none px-5 py-3 rounded-2xl bg-white/5 border border-white/10 text-sm font-bold text-gray-200 hover:bg-white/10 transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="flex-[2] sm:flex-none px-6 py-3 rounded-2xl bg-gradient-to-r from-blue-500 to-purple-600 text-sm font-bold text-white shadow-lg shadow-purple-900/30 hover:opacity-95 disabled:opacity-50 flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  {editId ? 'Save Smart Plan' : 'Activate Smart Plan'}
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function SmartBudgetPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-black flex items-center justify-center">
          <Loader2 className="w-6 h-6 text-white animate-spin" />
        </div>
      }
    >
      <SmartBudgetBuilderInner />
    </Suspense>
  );
}
