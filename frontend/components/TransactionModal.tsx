'use client';

import { useState, useEffect, useMemo, memo } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  X,
  Split,
  Tag,
  PiggyBank,
  ShoppingBasket,
  Sparkles,
  Receipt,
  ChevronDown,
  ArrowRight,
  CheckCircle2,
  Calendar,
  HandCoins,
} from 'lucide-react';
import { Category, Transaction, TransactionSplit } from '../lib/db-types';
import { categoryService, transactionService, budgetService, getHouseholdId } from '../lib/localdb-services';
import {
  buildDefaultSplitDescription,
  createEmptySplit,
  normalizeSplits,
  suggestCategoryForSplitNote,
} from '../lib/split-utils';
import { events, EVENTS } from '../lib/events';
import { usePiggyWithdrawalGuard } from './piggy/PiggyWithdrawalGuard';
import SplitTransactionForm from './SplitTransactionForm';
import SmartTransactionInput from './SmartTransactionInput';
import TransactionBillImport from './TransactionBillImport';
import Select from './ui/Select';
import {
  loadSmartAddWasm,
  suggestCategoryLocal,
  type ExtractedPantryItem,
  type ParseResult,
} from '../lib/wasm/smart-add-wasm';
import {
  classifyGroceryTransaction,
  formatPantryQuantity,
  PANTRY_CATEGORY_META,
  parseGroceryDescription,
} from '../lib/pantry-parser';
import { pantryService, type IngestItemInput } from '../lib/pantry-service';

interface Account {
  id: string;
  name: string;
  currency: string;
  type?: string;
  isPiggyBank?: boolean;
}

interface TransactionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit?: (data: any) => Promise<any>;
  onSuccess?: () => void;
  initialData?: any;
  initialType?: string;
  /** Opens directly in split transaction mode (e.g. from Quick Edit "Split into categories"). */
  initialSplitMode?: boolean;
  /** Pre-selects the transfer destination for new transactions (e.g. "Add to piggy bank"). */
  defaultTransferAccountId?: string;
  /** Opens directly into Smart Add or Bill Import panel when creating a transaction. */
  initialAssistPanel?: 'NONE' | 'SMART' | 'BILL';
  accounts: Account[];
  /** Optional transaction history used for offline smart split category suggestions. */
  recentTransactions?: Transaction[];
}

type AssistPanel = 'NONE' | 'SMART' | 'BILL';

const TX_TYPES = [
  {
    value: 'EXPENSE',
    label: 'Expense',
    activeClass: 'bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/40',
    heroBorder: 'border-rose-500/25 focus-within:border-rose-400/50',
    heroBg: 'from-rose-500/[0.07] to-transparent',
    ctaClass: 'from-rose-500 to-pink-600 hover:from-rose-400 hover:to-pink-500 shadow-rose-900/30',
  },
  {
    value: 'INCOME',
    label: 'Income',
    activeClass: 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40',
    heroBorder: 'border-emerald-500/25 focus-within:border-emerald-400/50',
    heroBg: 'from-emerald-500/[0.07] to-transparent',
    ctaClass: 'from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 shadow-emerald-900/30',
  },
  {
    value: 'TRANSFER',
    label: 'Transfer',
    activeClass: 'bg-blue-500/20 text-blue-300 ring-1 ring-blue-500/40',
    heroBorder: 'border-blue-500/25 focus-within:border-blue-400/50',
    heroBg: 'from-blue-500/[0.07] to-transparent',
    ctaClass: 'from-blue-500 to-indigo-600 hover:from-blue-400 hover:to-indigo-500 shadow-blue-900/30',
  },
  {
    value: 'INVESTMENT',
    label: 'Invest',
    activeClass: 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40',
    heroBorder: 'border-amber-500/25 focus-within:border-amber-400/50',
    heroBg: 'from-amber-500/[0.07] to-transparent',
    ctaClass: 'from-amber-500 to-orange-600 hover:from-amber-400 hover:to-orange-500 shadow-amber-900/30',
  },
  {
    value: 'DEBT',
    label: 'Debt',
    activeClass: 'bg-purple-500/20 text-purple-300 ring-1 ring-purple-500/40',
    heroBorder: 'border-purple-500/25 focus-within:border-purple-400/50',
    heroBg: 'from-purple-500/[0.07] to-transparent',
    ctaClass: 'from-blue-500 to-purple-600 hover:from-blue-400 hover:to-purple-500 shadow-purple-900/30',
  },
] as const;

function getCurrencySymbol(currency?: string): string {
  if (currency === 'USD') return '$';
  if (currency === 'EUR') return '€';
  if (currency === 'GBP') return '£';
  return '₹';
}

function TransactionModal({
  isOpen,
  onClose,
  onSubmit,
  onSuccess,
  initialData,
  initialType = 'EXPENSE',
  initialSplitMode = false,
  defaultTransferAccountId,
  initialAssistPanel = 'NONE',
  accounts,
  recentTransactions = [],
}: TransactionModalProps) {
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [accountId, setAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [type, setType] = useState('EXPENSE');
  const [description, setDescription] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');

  const [subCategoryId, setSubCategoryId] = useState('');
  const [transferAccountId, setTransferAccountId] = useState('');

  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [activeEvents, setActiveEvents] = useState<any[]>([]);
  const [selectedEventId, setSelectedEventId] = useState('');
  const [isSuggesting, setIsSuggesting] = useState(false);

  // Edit Mode Flag (Calendar passes { date } without an id when creating)
  const isEditMode = !!initialData?.id;

  const { confirmWithdrawal: confirmPiggyWithdrawal, guardElement: piggyGuardElement } = usePiggyWithdrawalGuard();
  const piggyWithdrawalSelected =
    !isEditMode && type !== 'INCOME' && !!accounts.find((a) => a.id === accountId)?.isPiggyBank;

  // Split Transaction State
  const [isSplit, setIsSplit] = useState(false);
  const [splits, setSplits] = useState<TransactionSplit[]>([]);
  const [isSplitValid, setIsSplitValid] = useState(true);
  const [splitTotal, setSplitTotal] = useState(0);
  const [splitFormKey, setSplitFormKey] = useState(0);

  // Progressive disclosure panels
  const [assistPanel, setAssistPanel] = useState<AssistPanel>('NONE');
  const [showMoreOptions, setShowMoreOptions] = useState(false);
  const [autoFillNotice, setAutoFillNotice] = useState('');

  // Virtual Pantry live capture
  const [aiPantryItems, setAiPantryItems] = useState<ExtractedPantryItem[] | null>(null);
  const [syncToPantry, setSyncToPantry] = useState(true);

  const isCardPaymentTransfer = useMemo(
    () =>
      type === 'TRANSFER' &&
      accounts.find((a) => a.id === transferAccountId)?.type === 'CREDIT_CARD',
    [type, transferAccountId, accounts],
  );

  const activeTypeMeta = useMemo(
    () => TX_TYPES.find((t) => t.value === type) || TX_TYPES[0],
    [type],
  );

  const currencySymbol = useMemo(
    () => getCurrencySymbol(accounts.find((a) => a.id === accountId)?.currency),
    [accounts, accountId],
  );

  useEffect(() => {
    if (isOpen && !isEditMode) {
      void loadSmartAddWasm();
    }
  }, [isOpen, isEditMode]);

  const smartRecentContext = useMemo(() => {
    if (!recentTransactions || recentTransactions.length === 0) return undefined;
    return recentTransactions.map((tx) => ({
      description: tx.description,
      categoryName: categories.find((c) => c.id === tx.categoryId)?.name,
      accountName: accounts.find((a) => a.id === tx.accountId)?.name,
    }));
  }, [recentTransactions, categories, accounts]);

  const handleSmartParsed = (data: ParseResult & { fromBill?: boolean }) => {
    if (data.amount) setAmount(data.amount.toString());
    if (data.date) setDate(data.date);
    if (data.description) setDescription(data.description);
    if (data.type) setType(data.type);

    if (data.accountName) {
      const acc = accounts.find((a) => a.name.toLowerCase() === data.accountName!.toLowerCase());
      if (acc) setAccountId(acc.id);
    }

    if (data.transferAccountName) {
      const toAcc = accounts.find(
        (a) => a.name.toLowerCase() === data.transferAccountName!.toLowerCase(),
      );
      if (toAcc) setTransferAccountId(toAcc.id);
    }

    if (data.categoryName) {
      const cat =
        categories.find((c) => c.name.toLowerCase() === data.categoryName!.toLowerCase()) ||
        categories.find((c) => c.name.toLowerCase().includes(data.categoryName!.toLowerCase()));
      if (cat) {
        setCategoryId(cat.id);
        if (cat.type && cat.type !== data.type && data.type !== 'TRANSFER') setType(cat.type);
      }
    }

    if (data.isSplit && data.splits) {
      const targetType = data.type && data.type !== 'TRANSFER' ? data.type : type;
      const typedCategories = categories.filter((c) => !c.type || c.type === targetType);
      setIsSplit(true);
      const mappedSplits: TransactionSplit[] = data.splits.map((s) => {
        const splitCat = s.categoryName
          ? typedCategories.find((c) => c.name.toLowerCase() === s.categoryName!.toLowerCase()) ||
            categories.find((c) => c.name.toLowerCase() === s.categoryName!.toLowerCase())
          : undefined;
        let resolvedCatId = splitCat?.id || '';
        let resolvedSubId =
          splitCat && s.subCategoryName
            ? splitCat.subCategories?.find(
                (sc) => sc.name.toLowerCase() === s.subCategoryName!.toLowerCase(),
              )?.id
            : undefined;
        if (!resolvedCatId && s.note) {
          const fallback = suggestCategoryForSplitNote(s.note, typedCategories, recentTransactions);
          if (fallback) {
            resolvedCatId = fallback.categoryId;
            resolvedSubId = fallback.subCategoryId;
          }
        }
        return createEmptySplit(s.amount, resolvedCatId, s.note || '', resolvedSubId);
      });
      setSplits(mappedSplits);
      setSplitTotal(data.amount || 0);
      setSplitFormKey((k) => k + 1);
    }

    if (data.pantryItems && data.pantryItems.length > 0) {
      setAiPantryItems(data.pantryItems);
      setSyncToPantry(true);
    } else {
      setAiPantryItems(null);
    }

    // Build crisp confirmation pill
    const parts: string[] = [];
    if (data.amount) parts.push(`${currencySymbol}${data.amount.toLocaleString('en-IN')}`);
    if (data.isSplit && data.splits?.length) {
      parts.push(`Split (${data.splits.length} items)`);
    } else if (data.categoryName) {
      parts.push(data.categoryName);
    }
    if (data.pantryItems?.length) {
      parts.push(`${data.pantryItems.length} pantry item${data.pantryItems.length === 1 ? '' : 's'}`);
    }
    setAutoFillNotice(
      `${data.fromBill ? 'Bill imported' : 'Smart filled'}${parts.length ? ` · ${parts.join(' · ')}` : ''}`,
    );
    setAssistPanel('NONE');
    setError('');
  };

  const handleDescriptionBlur = async () => {
    if (!description || categoryId || type === 'TRANSFER') return;

    setIsSuggesting(true);
    try {
      const wasm = await loadSmartAddWasm();
      const suggested = suggestCategoryLocal(
        description,
        categories.map((c) => c.name),
        wasm,
      );
      if (suggested) {
        const foundCategory = categories.find(
          (c) => c.name.toLowerCase() === suggested.toLowerCase(),
        );
        if (foundCategory) {
          if (foundCategory.type && foundCategory.type !== type) {
            setType(foundCategory.type);
          }
          setCategoryId(foundCategory.id);
        }
      }
    } catch (err) {
      console.error('Failed to get local suggestion', err);
    } finally {
      setIsSuggesting(false);
    }
  };

  // Fetch categories & active event budgets when modal opens
  useEffect(() => {
    if (isOpen) {
      getHouseholdId().then((householdId) => {
        if (householdId) {
          categoryService.getAll(householdId).then((cats) => setCategories(cats as any));
        }
      });

      if (process.env.NEXT_PUBLIC_ENABLE_EVENT_BUDGETS !== 'false') {
        budgetService
          .getActiveEventBudgets()
          .then((budgets) => {
            setActiveEvents(
              budgets.map((b: any) => ({
                id: b.id,
                name: b.name,
                type: b.budgetMode,
                status: b.status,
              })),
            );
          })
          .catch(() => setActiveEvents([]));
      }
    }
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      setAssistPanel(isEditMode ? 'NONE' : initialAssistPanel);
      setAutoFillNotice('');

      if (initialData) {
        setAmount(
          initialData.amount !== undefined && initialData.amount !== null
            ? String(initialData.amount)
            : '',
        );
        setDate(
          initialData.date
            ? new Date(initialData.date).toISOString().split('T')[0]
            : new Date().toISOString().split('T')[0],
        );
        setAccountId(initialData.accountId || '');
        setCategoryId(initialData.categoryId || '');
        setSubCategoryId(initialData.subCategoryId || '');
        setTransferAccountId(initialData.transferAccountId || '');
        setType(initialData.type || initialType);
        setDescription(initialData.description || '');
        const initialTags: string[] = initialData.tags || [];
        setTags(initialTags);
        setTagInput('');
        const initialBudget = initialData.budgetId || '';
        setSelectedEventId(initialBudget);
        setShowMoreOptions(initialTags.length > 0 || Boolean(initialBudget));
        setError('');

        if (initialData.isSplit && initialData.splits) {
          setIsSplit(true);
          setSplits(initialData.splits);
          setSplitTotal(Number(initialData.amount) || 0);
        } else if (initialSplitMode && initialData.type !== 'TRANSFER') {
          setIsSplit(true);
          const parsedAmt = Number(initialData.amount) || 0;
          if (initialData.categoryId && parsedAmt > 0) {
            setSplits([
              createEmptySplit(
                parsedAmt,
                initialData.categoryId,
                initialData.description || '',
                initialData.subCategoryId,
              ),
              createEmptySplit(),
            ]);
          } else {
            setSplits([createEmptySplit(), createEmptySplit()]);
          }
          setSplitTotal(parsedAmt);
        } else {
          setIsSplit(false);
          setSplits([]);
          setSplitTotal(0);
        }
      } else {
        setAmount('');
        setAccountId('');
        setCategoryId('');
        setSubCategoryId('');
        setTransferAccountId(defaultTransferAccountId || '');
        setType(initialType);
        setDescription('');
        setTags([]);
        setTagInput('');
        setSelectedEventId('');
        setShowMoreOptions(false);
        setDate(new Date().toISOString().split('T')[0]);
        setError('');
        setIsSplit(initialSplitMode && initialType !== 'TRANSFER');
        setSplits(
          initialSplitMode && initialType !== 'TRANSFER'
            ? [createEmptySplit(), createEmptySplit()]
            : [],
        );
        setSplitTotal(0);
        setAiPantryItems(null);
        setSyncToPantry(true);
      }
    }
  }, [initialData, isOpen, initialType, initialSplitMode, defaultTransferAccountId, initialAssistPanel, isEditMode]);

  // Live pantry item detection (Smart/Bill items take priority, otherwise instant offline parser)
  const detectedPantryItems = useMemo<IngestItemInput[]>(() => {
    if (isEditMode || type !== 'EXPENSE') return [];
    if (aiPantryItems && aiPantryItems.length > 0) {
      return aiPantryItems.map((i) => ({
        canonicalName: i.canonicalName,
        pantryCategory: i.pantryCategory,
        quantity: i.quantity,
        baseUnit: i.baseUnit,
        rawQuantity: i.rawQuantity,
        price: i.price,
        confidence: 0.92,
      }));
    }

    const trimmed = description.trim();
    if (!trimmed && !(isSplit && splits.some((s) => s.note?.trim()))) return [];

    const previewTx: Transaction = {
      id: '__preview__',
      amount: isSplit ? splitTotal : parseFloat(amount) || 0,
      type: 'EXPENSE',
      description: trimmed,
      date: date || new Date().toISOString().split('T')[0],
      categoryId: isSplit ? undefined : categoryId || undefined,
      subCategoryId: isSplit ? undefined : subCategoryId || undefined,
      accountId: accountId || '__preview__',
      householdId: '__preview__',
      isSplit,
      splits: isSplit ? splits : undefined,
    };

    const classified = classifyGroceryTransaction(previewTx, categories);
    if (classified && classified.parsedItems.length > 0) {
      return classified.parsedItems.map((p) => ({
        canonicalName: p.canonicalName,
        pantryCategory: p.pantryCategory,
        quantity: p.quantity,
        baseUnit: p.baseUnit,
        rawQuantity: p.rawQuantity,
        rawText: p.rawText,
        price: p.price,
        shelfLifeDays: p.shelfLifeDays,
        confidence: p.confidence,
        isStaple: p.isStaple,
      }));
    }

    if (trimmed.length >= 3) {
      const direct = parseGroceryDescription(trimmed);
      if (direct.items.length > 0 && direct.items.some((i) => i.matchedCatalog)) {
        return direct.items.map((p) => ({
          canonicalName: p.canonicalName,
          pantryCategory: p.pantryCategory,
          quantity: p.quantity,
          baseUnit: p.baseUnit,
          rawQuantity: p.rawQuantity,
          rawText: p.rawText,
          price: p.price,
          shelfLifeDays: p.shelfLifeDays,
          confidence: p.confidence,
          isStaple: p.isStaple,
        }));
      }
    }

    return [];
  }, [
    isEditMode,
    type,
    aiPantryItems,
    description,
    isSplit,
    splits,
    splitTotal,
    amount,
    date,
    categoryId,
    subCategoryId,
    accountId,
    categories,
  ]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    if (!accountId) {
      setError('Please select an account.');
      setLoading(false);
      return;
    }

    if (type === 'TRANSFER') {
      if (!transferAccountId) {
        setError('Please select a destination account.');
        setLoading(false);
        return;
      }
      if (accountId === transferAccountId) {
        setError('Source and destination accounts cannot be the same.');
        setLoading(false);
        return;
      }
    }

    const cleanedSplits = isSplit ? normalizeSplits(splits) : undefined;
    const effectiveDescription =
      description.trim() ||
      (isSplit && cleanedSplits ? buildDefaultSplitDescription(cleanedSplits, categories) : description);

    const transactionData = {
      amount: isSplit ? splitTotal : parseFloat(amount),
      date: new Date(date).toISOString(),
      accountId,
      transferAccountId: type === 'TRANSFER' ? transferAccountId : undefined,
      categoryId: isSplit || type === 'TRANSFER' ? undefined : categoryId || undefined,
      subCategoryId: isSplit || type === 'TRANSFER' ? undefined : subCategoryId || undefined,
      type: type as any,
      description: effectiveDescription,
      tags: tags.length > 0 ? tags : undefined,
      budgetId: selectedEventId || undefined,
      isSplit,
      splits: cleanedSplits,
    };

    if (isSplit && !isSplitValid) {
      setError('Please complete all split items so their total matches the transaction amount.');
      setLoading(false);
      return;
    }

    const previous = initialData?.id ? initialData : undefined;
    if (!(await confirmPiggyWithdrawal(transactionData, previous))) {
      setLoading(false);
      return;
    }

    try {
      let savedTx: Transaction | undefined;
      if (onSubmit) {
        const result = await onSubmit(transactionData);
        if (result && typeof result === 'object' && 'id' in result) {
          savedTx = result as Transaction;
        }
      } else {
        if (isSplit) {
          savedTx = await transactionService.saveSplitTransaction(transactionData);
        } else {
          savedTx = await transactionService.create(transactionData);
        }
        events.emit(EVENTS.TRANSACTIONS_CHANGED);
        events.emit(EVENTS.ACCOUNTS_CHANGED);
        events.emit(EVENTS.CREDIT_CARDS_CHANGED);
      }

      if (!isEditMode && syncToPantry && detectedPantryItems.length > 0 && savedTx?.id) {
        try {
          const householdId = savedTx.householdId || (await getHouseholdId());
          await pantryService.ingestTransactionItems(householdId, savedTx, detectedPantryItems, {
            source: 'AUTO_TX',
          });
        } catch (pantryErr) {
          console.warn('Could not auto-stock pantry items:', pantryErr);
        }
      }

      onSuccess?.();
      onClose();
    } catch (err: any) {
      console.error(err);
      setError(err.response?.data?.error || 'Failed to save transaction');
    } finally {
      setLoading(false);
    }
  };

  const filteredCategories = useMemo(
    () => categories.filter((c) => c.type === type),
    [categories, type],
  );

  const activeSubCategories = useMemo(() => {
    if (!categoryId) return [];
    const cat = categories.find((c) => c.id === categoryId);
    return cat?.subCategories || [];
  }, [categories, categoryId]);

  const effectiveAmountDisplay = useMemo(() => {
    const num = isSplit ? splitTotal : parseFloat(amount);
    if (!Number.isFinite(num) || num <= 0) return '';
    return `${currencySymbol}${num.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  }, [isSplit, splitTotal, amount, currencySymbol]);

  const moreSummary = useMemo(() => {
    const bits: string[] = [];
    if (tags.length > 0) bits.push(`${tags.length} tag${tags.length === 1 ? '' : 's'}`);
    if (selectedEventId) {
      const evt = activeEvents.find((e) => e.id === selectedEventId);
      if (evt) bits.push(evt.name);
    }
    return bits.join(' · ');
  }, [tags, selectedEventId, activeEvents]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg bg-[#1c1c1e]/95 backdrop-blur-2xl border border-white/10 rounded-t-3xl sm:rounded-3xl shadow-[0_24px_70px_rgba(0,0,0,0.75)] max-h-[94vh] sm:max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag handle on mobile */}
        <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0">
          <div className="w-10 h-1 rounded-full bg-white/15" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-5 pt-3 pb-3.5 sm:pt-5 sm:pb-4 border-b border-white/[0.06] shrink-0">
          <div>
            <h2 className="text-lg font-bold text-white tracking-tight">
              {isEditMode ? 'Edit Transaction' : 'New Transaction'}
            </h2>
            {!isEditMode && (
              <p className="text-[11px] text-gray-500 mt-0.5">
                Quick entry, phrase fill, or scan any bill offline
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close transaction modal"
            className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/10 text-gray-400 hover:text-white flex items-center justify-center transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4 custom-scrollbar">
            {/* Quick Assist Bar (Smart Add + Bill Import) */}
            {!isEditMode && (
              <div className="space-y-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setAssistPanel((p) => (p === 'SMART' ? 'NONE' : 'SMART'));
                      setAutoFillNotice('');
                    }}
                    className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-semibold border transition-all active:scale-[0.98] ${
                      assistPanel === 'SMART'
                        ? 'bg-purple-500/20 text-purple-200 border-purple-500/40'
                        : 'bg-white/[0.03] text-gray-300 border-white/10 hover:bg-white/[0.07] hover:text-white'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5 text-purple-400" />
                    Smart Add
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAssistPanel((p) => (p === 'BILL' ? 'NONE' : 'BILL'));
                      setAutoFillNotice('');
                    }}
                    className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-semibold border transition-all active:scale-[0.98] ${
                      assistPanel === 'BILL'
                        ? 'bg-emerald-500/20 text-emerald-200 border-emerald-500/40'
                        : 'bg-white/[0.03] text-gray-300 border-white/10 hover:bg-white/[0.07] hover:text-white'
                    }`}
                  >
                    <Receipt className="w-3.5 h-3.5 text-emerald-400" />
                    Import Bill
                  </button>
                </div>

                <AnimatePresence initial={false}>
                  {assistPanel === 'SMART' && (
                    <motion.div
                      key="smart-panel"
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      className="overflow-hidden"
                    >
                      <SmartTransactionInput
                        onParsed={handleSmartParsed}
                        categories={categories.map((c) => c.name)}
                        accounts={accounts.map((a) => a.name)}
                        recentTransactions={smartRecentContext}
                      />
                    </motion.div>
                  )}
                  {assistPanel === 'BILL' && (
                    <motion.div
                      key="bill-panel"
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      className="overflow-hidden"
                    >
                      <TransactionBillImport
                        categories={categories.map((c) => c.name)}
                        categoryObjects={categories}
                        accounts={accounts.map((a) => a.name)}
                        recentTransactions={smartRecentContext}
                        onExtracted={handleSmartParsed}
                      />
                    </motion.div>
                  )}
                </AnimatePresence>

                {autoFillNotice && assistPanel === 'NONE' && (
                  <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-xs text-emerald-300">
                    <span className="flex items-center gap-1.5 truncate">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{autoFillNotice}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setAutoFillNotice('')}
                      className="text-emerald-300/70 hover:text-emerald-200 shrink-0"
                      aria-label="Dismiss notice"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            )}

            {error && (
              <div className="p-3 bg-rose-500/10 border border-rose-500/25 text-rose-300 rounded-2xl text-xs">
                {error}
              </div>
            )}

            {/* Single-Row Segmented Type Selector */}
            <div className="grid grid-cols-5 gap-1 p-1 rounded-2xl bg-black/40 border border-white/[0.06]">
              {TX_TYPES.map((t) => {
                const isActive = type === t.value;
                return (
                  <button
                    key={t.value}
                    type="button"
                    disabled={isEditMode}
                    onClick={() => {
                      setType(t.value);
                      setCategoryId('');
                      setSubCategoryId('');
                      setTransferAccountId('');
                      if (t.value === 'TRANSFER') setIsSplit(false);
                    }}
                    className={`py-2 rounded-xl text-[11px] sm:text-xs font-semibold transition-all ${
                      isActive
                        ? t.activeClass
                        : 'text-gray-400 hover:text-white'
                    } ${isEditMode ? 'opacity-50 cursor-not-allowed' : 'active:scale-[0.97]'}`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>

            {/* Hero Amount Input OR Split Form */}
            {isSplit ? (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-purple-300 flex items-center gap-1.5">
                    <Split className="w-3.5 h-3.5" /> Split across categories
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setIsSplit(false);
                      if (splits.length === 1) {
                        if (splits[0].amount > 0 && !isEditMode) setAmount(String(splits[0].amount));
                        if (splits[0].categoryId) setCategoryId(splits[0].categoryId);
                        if (splits[0].subCategoryId) setSubCategoryId(splits[0].subCategoryId);
                      }
                      setError('');
                    }}
                    className="text-[11px] font-medium text-gray-400 hover:text-white transition-colors"
                  >
                    Switch to single amount
                  </button>
                </div>
                <SplitTransactionForm
                  key={splitFormKey}
                  categories={filteredCategories}
                  currencySymbol={currencySymbol}
                  initialAmount={
                    isEditMode
                      ? String(initialData?.amount ?? '')
                      : amount || (splitTotal > 0 ? String(splitTotal) : '')
                  }
                  initialSplits={splits}
                  recentTransactions={recentTransactions}
                  isReadOnly={isEditMode}
                  onValidationChange={(valid, total, newSplits) => {
                    setIsSplitValid(valid);
                    setSplitTotal(total);
                    setSplits(newSplits);
                  }}
                />
              </div>
            ) : (
              <div
                className={`rounded-2xl bg-gradient-to-b ${activeTypeMeta.heroBg} bg-black/35 border ${activeTypeMeta.heroBorder} px-4 py-4 transition-colors`}
              >
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                    Amount
                  </label>
                  {type !== 'TRANSFER' && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsSplit(true);
                        if (splits.length === 0) {
                          const parsedAmt = parseFloat(amount) || 0;
                          if (categoryId && parsedAmt > 0) {
                            setSplits([
                              createEmptySplit(parsedAmt, categoryId, description, subCategoryId || undefined),
                              createEmptySplit(),
                            ]);
                          } else {
                            setSplits([createEmptySplit(), createEmptySplit()]);
                          }
                          setSplitTotal(parsedAmt);
                        }
                        setError('');
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-purple-300/90 hover:text-purple-200 transition-colors"
                    >
                      <Split className="w-3 h-3" /> Split
                    </button>
                  )}
                </div>
                <div className="flex items-baseline justify-center gap-1.5 py-1">
                  <span className="text-2xl font-bold text-gray-400 font-mono select-none">
                    {currencySymbol}
                  </span>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    disabled={isEditMode}
                    placeholder="0.00"
                    required={!isSplit}
                    className={`w-full max-w-[240px] bg-transparent text-center font-mono text-4xl font-bold text-white placeholder-gray-600 focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
                      isEditMode ? 'opacity-60 cursor-not-allowed' : ''
                    }`}
                  />
                </div>
              </div>
            )}

            {/* Grouped Core Fields Card */}
            <div className="rounded-2xl bg-white/[0.03] border border-white/[0.07] p-3.5 space-y-3">
              {/* Category & Sub-category (non-transfer, non-split) */}
              {!isSplit && type !== 'TRANSFER' && (
                <div className="space-y-1.5">
                  <label className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                    Category
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <Select
                      value={categoryId}
                      onChange={(val) => {
                        setCategoryId(val);
                        setSubCategoryId('');
                      }}
                      required={!isSplit}
                      containerClassName="w-full"
                      placeholder="Select category"
                      options={[
                        { value: '', label: 'Uncategorized' },
                        ...filteredCategories.map((cat) => ({
                          value: cat.id,
                          label: cat.name,
                          icon: cat.icon || undefined,
                        })),
                      ]}
                      className="w-full px-3.5 py-2.5 bg-black/45 border border-white/10 rounded-xl text-sm text-white focus:outline-none focus:border-purple-500/60"
                    />
                    {activeSubCategories.length > 0 && (
                      <Select
                        value={subCategoryId}
                        onChange={(val) => setSubCategoryId(val)}
                        placeholder="Sub-category"
                        options={[
                          { value: '', label: 'Sub-category' },
                          ...activeSubCategories.map((sub) => ({
                            value: sub.id,
                            label: sub.name,
                          })),
                        ]}
                        className="w-full sm:w-48 px-3.5 py-2.5 bg-black/45 border border-white/10 rounded-xl text-sm text-white focus:outline-none focus:border-purple-500/60 shrink-0"
                      />
                    )}
                  </div>
                </div>
              )}

              {/* Transfer Accounts Flow */}
              {type === 'TRANSFER' ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
                    <div className="space-y-1.5 min-w-0">
                      <label className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                        From
                      </label>
                      <Select
                        value={accountId}
                        onChange={(val) => setAccountId(val)}
                        required
                        disabled={isEditMode}
                        containerClassName="w-full"
                        placeholder="Source"
                        minMenuWidth={200}
                        options={accounts.map((acc) => ({
                          value: acc.id,
                          label: `${acc.name} (${acc.currency})${acc.isPiggyBank ? ' · Piggy' : ''}`,
                        }))}
                        className={`w-full px-3 py-2.5 bg-black/45 border border-white/10 rounded-xl text-sm text-white focus:outline-none focus:border-blue-500/60 ${
                          isEditMode ? 'opacity-50 cursor-not-allowed' : ''
                        }`}
                      />
                    </div>
                    <div className="pb-2.5 text-blue-400">
                      <ArrowRight className="w-4 h-4" />
                    </div>
                    <div className="space-y-1.5 min-w-0">
                      <label className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                        To
                      </label>
                      <Select
                        value={transferAccountId}
                        onChange={(val) => setTransferAccountId(val)}
                        required
                        disabled={isEditMode}
                        containerClassName="w-full"
                        placeholder="Destination"
                        minMenuWidth={200}
                        options={accounts
                          .filter((a) => a.id !== accountId)
                          .map((acc) => ({
                            value: acc.id,
                            label: `${acc.name} (${acc.currency})${acc.type === 'CREDIT_CARD' ? ' · Card' : ''}${acc.isPiggyBank ? ' · Piggy' : ''}`,
                          }))}
                        className={`w-full px-3 py-2.5 bg-black/45 border border-white/10 rounded-xl text-sm text-white focus:outline-none focus:border-blue-500/60 ${
                          isEditMode ? 'opacity-50 cursor-not-allowed' : ''
                        }`}
                      />
                    </div>
                  </div>

                  {isCardPaymentTransfer && (
                    <p className="flex items-start gap-2 text-xs text-purple-200 bg-purple-500/10 border border-purple-500/25 rounded-xl px-3 py-2">
                      <HandCoins className="w-4 h-4 shrink-0 mt-0.5 text-purple-400" />
                      Credit card debt clearing — lowers card due & bank balance without double-counting expenses.
                    </p>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                        Note
                      </label>
                      <input
                        type="text"
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        placeholder="Optional transfer note"
                        className="w-full px-3.5 py-2.5 bg-black/45 border border-white/10 rounded-xl text-sm text-white placeholder-gray-500 focus:outline-none focus:border-blue-500/60"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-bold uppercase tracking-wider text-gray-400 flex items-center gap-1">
                        <Calendar className="w-3 h-3" /> Date
                      </label>
                      <input
                        type="date"
                        value={date}
                        onChange={(e) => setDate(e.target.value)}
                        required
                        disabled={isEditMode}
                        className={`w-full px-3.5 py-2.5 bg-black/45 border border-white/10 rounded-xl text-sm text-white focus:outline-none focus:border-blue-500/60 ${
                          isEditMode ? 'opacity-50 cursor-not-allowed' : ''
                        }`}
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  {/* Description */}
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-bold uppercase tracking-wider text-gray-400 flex items-center justify-between">
                      <span>Description</span>
                      {isSuggesting && (
                        <span className="text-[10px] normal-case font-medium text-purple-300 animate-pulse">
                          Suggesting category…
                        </span>
                      )}
                    </label>
                    <input
                      type="text"
                      value={description}
                      onChange={(e) => {
                        setDescription(e.target.value);
                        if (aiPantryItems) setAiPantryItems(null);
                      }}
                      onBlur={handleDescriptionBlur}
                      placeholder="What is this for? (e.g. Zepto, 2kg onion, 1L milk)"
                      className="w-full px-3.5 py-2.5 bg-black/45 border border-white/10 rounded-xl text-sm text-white placeholder-gray-500 focus:outline-none focus:border-purple-500/60"
                    />
                  </div>

                  {/* Account + Date balanced 2-col row */}
                  {isCardPaymentTransfer && (
                    <p className="flex items-start gap-2 text-xs text-purple-200 bg-purple-500/10 border border-purple-500/25 rounded-xl px-3 py-2">
                      <HandCoins className="w-4 h-4 shrink-0 mt-0.5 text-purple-400" />
                      Credit card debt clearing — lowers card due & bank balance without double-counting expenses.
                    </p>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                        Account
                      </label>
                      <Select
                        value={accountId}
                        onChange={(val) => setAccountId(val)}
                        required
                        disabled={isEditMode}
                        containerClassName="w-full"
                        placeholder="Select account"
                        options={accounts.map((acc) => ({
                          value: acc.id,
                          label: `${acc.name} (${acc.currency})${acc.isPiggyBank ? ' · Piggy bank' : ''}`,
                        }))}
                        className={`w-full px-3.5 py-2.5 bg-black/45 border border-white/10 rounded-xl text-sm text-white focus:outline-none focus:border-purple-500/60 ${
                          isEditMode ? 'opacity-50 cursor-not-allowed' : ''
                        }`}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-bold uppercase tracking-wider text-gray-400 flex items-center gap-1">
                        <Calendar className="w-3 h-3" /> Date
                      </label>
                      <input
                        type="date"
                        value={date}
                        onChange={(e) => setDate(e.target.value)}
                        required
                        disabled={isEditMode}
                        className={`w-full px-3.5 py-2.5 bg-black/45 border border-white/10 rounded-xl text-sm text-white focus:outline-none focus:border-purple-500/60 ${
                          isEditMode ? 'opacity-50 cursor-not-allowed' : ''
                        }`}
                      />
                    </div>
                  </div>
                </>
              )}

              {piggyWithdrawalSelected && (
                <p className="flex items-start gap-2 text-xs text-pink-300 bg-pink-500/10 border border-pink-500/20 rounded-xl px-3 py-2">
                  <PiggyBank className="w-4 h-4 shrink-0 mt-0.5" />
                  This is your piggy bank. Try paying from another account to keep your savings growing.
                </p>
              )}
            </div>

            {/* Live Virtual Pantry Capture Banner */}
            {!isEditMode && detectedPantryItems.length > 0 && (
              <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/20 p-3 space-y-2">
                <label className="flex items-center justify-between gap-2 cursor-pointer select-none">
                  <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                    <ShoppingBasket className="w-3.5 h-3.5" />
                    <span>
                      Stock {detectedPantryItems.length} item{detectedPantryItems.length === 1 ? '' : 's'} in Virtual Pantry
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={syncToPantry}
                    onChange={(e) => setSyncToPantry(e.target.checked)}
                    className="w-4 h-4 rounded accent-emerald-500"
                  />
                </label>
                {syncToPantry && (
                  <div className="flex flex-wrap gap-1.5">
                    {detectedPantryItems.map((item) => {
                      const qty = formatPantryQuantity(item.quantity, item.baseUnit);
                      const meta = PANTRY_CATEGORY_META[item.pantryCategory];
                      return (
                        <span
                          key={item.canonicalName}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border ${meta.badgeClass}`}
                        >
                          {item.canonicalName}
                          {qty && <span className="font-mono opacity-80">{qty}</span>}
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Collapsible More Options (Tags & Event Budget) */}
            <div className="rounded-2xl bg-white/[0.02] border border-white/[0.06] overflow-hidden">
              <button
                type="button"
                onClick={() => setShowMoreOptions((p) => !p)}
                className="w-full flex items-center justify-between px-3.5 py-2.5 text-xs font-semibold text-gray-400 hover:text-white transition-colors"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Tag className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                  <span>More options</span>
                  {moreSummary && (
                    <span className="truncate text-[11px] font-normal text-teal-300/90">
                      · {moreSummary}
                    </span>
                  )}
                </span>
                <ChevronDown
                  className={`w-4 h-4 shrink-0 transition-transform duration-200 ${
                    showMoreOptions ? 'rotate-180' : ''
                  }`}
                />
              </button>

              <AnimatePresence initial={false}>
                {showMoreOptions && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="overflow-hidden"
                  >
                    <div className="px-3.5 pb-3.5 pt-1 space-y-3 border-t border-white/[0.05]">
                      {/* Tags */}
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                          Tags
                        </label>
                        {tags.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {tags.map((tag) => (
                              <span
                                key={tag}
                                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-teal-500/15 text-teal-300 text-xs font-medium border border-teal-500/20"
                              >
                                {tag}
                                <button
                                  type="button"
                                  onClick={() => setTags((prev) => prev.filter((t) => t !== tag))}
                                  className="text-teal-400 hover:text-white transition-colors"
                                  aria-label={`Remove ${tag}`}
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </span>
                            ))}
                          </div>
                        )}
                        <input
                          type="text"
                          value={tagInput}
                          onChange={(e) => setTagInput(e.target.value)}
                          onKeyDown={(e) => {
                            if ((e.key === 'Enter' || e.key === ',') && tagInput.trim()) {
                              e.preventDefault();
                              const newTag = tagInput.trim().replace(/,$/, '');
                              if (newTag && !tags.includes(newTag)) {
                                setTags((prev) => [...prev, newTag]);
                              }
                              setTagInput('');
                            }
                          }}
                          className="w-full px-3.5 py-2 bg-black/45 border border-white/10 rounded-xl text-xs text-white placeholder-gray-500 focus:outline-none focus:border-teal-500/50"
                          placeholder="e.g. Goa Trip, Birthday (press Enter)"
                        />
                      </div>

                      {/* Event Budget Tag */}
                      {activeEvents.length > 0 && (
                        <div className="space-y-1.5">
                          <label className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                            Event Budget
                          </label>
                          <Select
                            value={selectedEventId}
                            onChange={(val) => setSelectedEventId(val)}
                            options={[
                              { value: '', label: 'None (Regular Budget)' },
                              ...activeEvents.map((evt) => ({
                                value: evt.id,
                                label: evt.name,
                              })),
                            ]}
                            className="w-full px-3.5 py-2 bg-black/45 border border-white/10 rounded-xl text-xs text-white focus:outline-none focus:border-purple-500/50"
                          />
                        </div>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          {/* Sticky Footer */}
          <div className="flex items-center gap-2.5 px-5 py-4 pb-safe border-t border-white/[0.07] bg-[#18181b]/95 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-3 rounded-2xl text-sm font-medium text-gray-300 hover:text-white bg-white/5 hover:bg-white/10 transition-colors shrink-0"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className={`flex-1 py-3 px-4 rounded-2xl text-sm font-bold text-white bg-gradient-to-r ${activeTypeMeta.ctaClass} shadow-lg disabled:opacity-50 transition-all active:scale-[0.98]`}
            >
              {loading
                ? 'Saving…'
                : isEditMode
                  ? 'Save Changes'
                  : effectiveAmountDisplay
                    ? `Save ${isCardPaymentTransfer ? 'Card Payment' : activeTypeMeta.label} · ${effectiveAmountDisplay}`
                    : `Save ${isCardPaymentTransfer ? 'Card Payment' : activeTypeMeta.label}`}
            </button>
          </div>
        </form>
      </div>
      {piggyGuardElement}
    </div>
  );
}

export default memo(TransactionModal);
