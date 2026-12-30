'use client';

import { useState, useEffect, useMemo, memo } from 'react';
import { X, Split, Tag, PiggyBank, ShoppingBasket } from 'lucide-react';
import { Category, Transaction, TransactionSplit } from '../lib/db-types';
import { categoryService, transactionService, budgetService, getHouseholdId } from '../lib/localdb-services';
import { buildDefaultSplitDescription, createEmptySplit, normalizeSplits } from '../lib/split-utils';
import { events, EVENTS } from '../lib/events';
import { usePiggyWithdrawalGuard } from './piggy/PiggyWithdrawalGuard';
import SplitTransactionForm from './SplitTransactionForm';
import SmartTransactionInput from './SmartTransactionInput';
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
  accounts: Account[];
  /** Optional transaction history used for offline smart split category suggestions. */
  recentTransactions?: Transaction[];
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
  // const { addTransaction } = useTransactionMutations(); // removed
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [activeEvents, setActiveEvents] = useState<any[]>([]);
  const [selectedEventId, setSelectedEventId] = useState('');
  const [isSuggesting, setIsSuggesting] = useState(false);

  // Edit Mode Flag (Calendar passes { date } without an id when creating)
  const isEditMode = !!initialData?.id;

  const { confirmWithdrawal: confirmPiggyWithdrawal, guardElement: piggyGuardElement } = usePiggyWithdrawalGuard();
  const piggyWithdrawalSelected =
    !isEditMode && type !== 'INCOME' && !!accounts.find(a => a.id === accountId)?.isPiggyBank;

  // Split Transaction State
  const [isSplit, setIsSplit] = useState(false);
  const [splits, setSplits] = useState<TransactionSplit[]>([]);
  const [isSplitValid, setIsSplitValid] = useState(true);
  const [splitTotal, setSplitTotal] = useState(0);

  // Smart Add (local Blood Wasm engine — always available offline)
  const [showSmartAdd, setShowSmartAdd] = useState(false);

  // Virtual Pantry live capture
  const [aiPantryItems, setAiPantryItems] = useState<ExtractedPantryItem[] | null>(null);
  const [syncToPantry, setSyncToPantry] = useState(true);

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

  const handleSmartParsed = (data: ParseResult) => {
    if (data.amount) setAmount(data.amount.toString());
    if (data.date) setDate(data.date);
    if (data.description) setDescription(data.description);
    if (data.type) setType(data.type);

    if (data.accountName) {
        const acc = accounts.find(a => a.name.toLowerCase() === data.accountName!.toLowerCase());
        if (acc) setAccountId(acc.id);
    }

    if (data.transferAccountName) {
        const toAcc = accounts.find(a => a.name.toLowerCase() === data.transferAccountName!.toLowerCase());
        if (toAcc) setTransferAccountId(toAcc.id);
    }
    
    if (data.categoryName) {
        // Try exact match first, then partial
        const cat = categories.find(c => c.name.toLowerCase() === data.categoryName!.toLowerCase()) ||
                    categories.find(c => c.name.toLowerCase().includes(data.categoryName!.toLowerCase()));
        if (cat) {
            setCategoryId(cat.id);
            if (cat.type && cat.type !== data.type && data.type !== 'TRANSFER') setType(cat.type);
        }
    }

    if (data.isSplit && data.splits) {
        setIsSplit(true);
        const mappedSplits: TransactionSplit[] = data.splits.map((s) => {
            const splitCat = categories.find(c => c.name.toLowerCase() === (s.categoryName || '').toLowerCase());
            return createEmptySplit(s.amount, splitCat?.id || '', s.note || '');
        });
        setSplits(mappedSplits);
        setSplitTotal(data.amount || 0);
    }

    if (data.pantryItems && data.pantryItems.length > 0) {
        setAiPantryItems(data.pantryItems);
        setSyncToPantry(true);
    } else {
        setAiPantryItems(null);
    }
    
    // Auto-hide smart add after successful parse to show populated form
    setShowSmartAdd(false); 
  };

  const handleDescriptionBlur = async () => {
    if (!description || categoryId || type === 'TRANSFER') return;

    setIsSuggesting(true);
    try {
      const wasm = await loadSmartAddWasm();
      const suggested = suggestCategoryLocal(
        description,
        categories.map(c => c.name),
        wasm,
      );
      if (suggested) {
        const foundCategory = categories.find(c => c.name.toLowerCase() === suggested.toLowerCase());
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

  // Fetch categories when modal opens
  useEffect(() => {
    if (isOpen) {
        // Fetch household and then categories
        getHouseholdId().then(householdId => {
            if (householdId) {
                categoryService.getAll(householdId).then(cats => setCategories(cats as any));
            }
        });

        if (process.env.NEXT_PUBLIC_ENABLE_EVENT_BUDGETS !== 'false') {
          // Load active active budgets from local database
            budgetService.getActiveEventBudgets().then(budgets => {
              setActiveEvents(budgets.map((b: any) => ({ 
                id: b.id, 
                name: b.name, 
                type: b.budgetMode,
                status: b.status 
              })));
            }).catch(() => setActiveEvents([]));
        }
    }
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
        if (initialData) {
            setAmount(initialData.amount !== undefined && initialData.amount !== null ? String(initialData.amount) : '');
            setDate(initialData.date ? new Date(initialData.date).toISOString().split('T')[0] : new Date().toISOString().split('T')[0]);
            setAccountId(initialData.accountId || '');
            setCategoryId(initialData.categoryId || '');
            setSubCategoryId(initialData.subCategoryId || '');
            setTransferAccountId(initialData.transferAccountId || '');
            setType(initialData.type || initialType);
            setDescription(initialData.description || '');
            setTags(initialData.tags || []);
            setTagInput('');
            setSelectedEventId(initialData.budgetId || '');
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
                        createEmptySplit(parsedAmt, initialData.categoryId, initialData.description || '', initialData.subCategoryId),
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
            setDate(new Date().toISOString().split('T')[0]);
            setError('');
            setIsSplit(initialSplitMode && initialType !== 'TRANSFER');
            setSplits(initialSplitMode && initialType !== 'TRANSFER' ? [createEmptySplit(), createEmptySplit()] : []);
            setSplitTotal(0);
            setAiPantryItems(null);
            setSyncToPantry(true);
        }
    }
  }, [initialData, isOpen, initialType, initialSplitMode, defaultTransferAccountId]);

  // Live pantry item detection (AI items take priority, otherwise instant offline parser)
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
  }, [isEditMode, type, aiPantryItems, description, isSplit, splits, splitTotal, amount, date, categoryId, subCategoryId, accountId, categories]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    
    if (!accountId) {
        setError('Please select an account');
        setLoading(false);
        return;
    }

    if (type === 'TRANSFER') {
        if (!transferAccountId) {
            setError('Please select a destination account');
            setLoading(false);
            return;
        }
        if (accountId === transferAccountId) {
            setError('Source and destination accounts cannot be the same');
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
      categoryId: (isSplit || type === 'TRANSFER') ? undefined : (categoryId || undefined),
      subCategoryId: (isSplit || type === 'TRANSFER') ? undefined : (subCategoryId || undefined),
      type: type as any,
      description: effectiveDescription,
      tags: tags.length > 0 ? tags : undefined,
      budgetId: selectedEventId || undefined,
      isSplit,
      splits: cleanedSplits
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

      // Seamlessly stock detected grocery items in Virtual Pantry when saving a new expense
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

  const filteredCategories = useMemo(() => categories.filter(c => c.type === type), [categories, type]);
  
  // Get sub-categories for selected category
  const activeSubCategories = useMemo(() => {
      if (!categoryId) return [];
      const cat = categories.find(c => c.id === categoryId);
      return cat?.subCategories || [];
  }, [categories, categoryId]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
      <div className="glass-panel w-full max-w-md shadow-xl animate-in fade-in zoom-in duration-200 max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between p-6 border-b border-white/10 shrink-0">
          <h2 className="text-xl font-bold text-white">
            {isEditMode ? 'Edit Transaction' : 'Add Transaction'}
          </h2>
          <button onClick={onClose} className="text-gray-400 hover:text-white transition-colors">
            <X className="h-5 w-5" />
          </button>
        </div>
        
        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
            <div className="flex-1 overflow-y-auto p-6 space-y-4 custom-scrollbar">

                {/* Smart Add Toggle */}
                {!isEditMode && (
                    <div className="flex justify-end mb-2">
                        <button
                            type="button"
                            onClick={() => setShowSmartAdd(!showSmartAdd)}
                            className="text-xs font-bold text-transparent bg-clip-text bg-gradient-to-r from-purple-400 to-blue-400 hover:opacity-80 transition-opacity"
                        >
                            {showSmartAdd ? 'Hide Smart Add' : '✨ Use Smart Add'}
                        </button>
                    </div>
                )}
                
                {showSmartAdd && (
                    <SmartTransactionInput 
                        onParsed={handleSmartParsed}
                        categories={categories.map(c => c.name)}
                        accounts={accounts.map(a => a.name)}
                        recentTransactions={smartRecentContext}
                    />
                )}

                {/* ... Error ... */}
                {error && (
                    <div className="p-3 bg-red-500/10 border border-red-500/20 text-red-400 rounded-lg text-sm">
                        {error}
                    </div>
                )}

                {/* ... Type Toggle (New UX Grid) ... */}
                <div className="space-y-2 mb-4">
                    {/* Primary Actions (Top Row) */}
                    <div className="grid grid-cols-2 gap-2">
                        {['EXPENSE', 'INCOME'].map((t) => (
                             <button
                                key={t}
                                type="button"
                                disabled={isEditMode}
                                onClick={() => { setType(t); setCategoryId(''); setSubCategoryId(''); setTransferAccountId(''); if (t === 'TRANSFER') setIsSplit(false); }}
                                className={`py-3 text-sm font-bold rounded-xl transition-all shadow-sm ${
                                    type === t 
                                    ? (t === 'INCOME' ? 'bg-green-500/20 text-green-400 ring-1 ring-green-500/50' : 'bg-red-500/20 text-red-400 ring-1 ring-red-500/50')
                                    : 'bg-zinc-900/50 text-gray-400 hover:text-white hover:bg-zinc-800'
                                } ${isEditMode ? 'opacity-50 cursor-not-allowed' : ''}`}
                            >
                                {t}
                            </button>
                        ))}
                    </div>

                    {/* Secondary Actions (Bottom Row) */}
                     <div className="grid grid-cols-3 gap-2">
                        {['TRANSFER', 'INVESTMENT', 'DEBT'].map((t) => (
                             <button
                                key={t}
                                type="button"
                                disabled={isEditMode}
                                onClick={() => { setType(t); setCategoryId(''); setSubCategoryId(''); setTransferAccountId(''); if (t === 'TRANSFER') setIsSplit(false); }}
                                className={`py-2 text-xs font-bold rounded-lg transition-all ${
                                    type === t 
                                    ? (t === 'INVESTMENT' ? 'bg-amber-500/20 text-amber-400' : t === 'DEBT' ? 'bg-purple-500/20 text-purple-400' : 'bg-blue-500/20 text-blue-400')
                                    : 'bg-zinc-900/30 text-zinc-500 hover:text-white hover:bg-zinc-800'
                                } ${isEditMode ? 'opacity-50 cursor-not-allowed' : ''}`}
                            >
                                {t}
                            </button>
                        ))}
                    </div>
                </div>

                {/* Split Toggle (available for non-transfer transactions) */}
                {type !== 'TRANSFER' && (
                  <div className="flex justify-end mb-2">
                      <button
                          type="button"
                          onClick={() => {
                               const newIsSplit = !isSplit;
                               setIsSplit(newIsSplit);
                               
                               if (newIsSplit && splits.length === 0) {
                                   const parsedAmt = parseFloat(amount) || 0;
                                   // If converting an already-categorized transaction, keep it as row 1.
                                   // If uncategorized (common supermarket receipt scenario), give 2 fresh rows.
                                   if (categoryId && parsedAmt > 0) {
                                       setSplits([
                                           createEmptySplit(parsedAmt, categoryId, description, subCategoryId || undefined),
                                           createEmptySplit(),
                                       ]);
                                   } else {
                                       setSplits([createEmptySplit(), createEmptySplit()]);
                                   }
                                   setSplitTotal(parsedAmt);
                               } else if (!newIsSplit && splits.length === 1) {
                                   if (splits[0].amount > 0 && !isEditMode) setAmount(String(splits[0].amount));
                                   if (splits[0].categoryId) setCategoryId(splits[0].categoryId);
                                   if (splits[0].subCategoryId) setSubCategoryId(splits[0].subCategoryId);
                               }
                               
                               setError('');
                          }}
                          className={`flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                              isSplit 
                              ? 'bg-purple-500/20 text-purple-300 border border-purple-500/30' 
                              : 'text-gray-400 hover:bg-white/5 hover:text-white border border-white/10'
                          }`}
                      >
                          <Split className="w-3.5 h-3.5" />
                          {isSplit ? 'Split Mode Active' : 'Split across categories'}
                      </button>
                  </div>
                )}

                {isSplit ? (
                    <SplitTransactionForm
                        categories={filteredCategories}
                        currencySymbol={accounts.find(a => a.id === accountId)?.currency === 'USD' ? '$' : accounts.find(a => a.id === accountId)?.currency === 'EUR' ? '€' : accounts.find(a => a.id === accountId)?.currency === 'GBP' ? '£' : '₹'}
                        initialAmount={isEditMode ? String(initialData?.amount ?? '') : (amount || (splitTotal > 0 ? String(splitTotal) : ''))}
                        initialSplits={splits}
                        recentTransactions={recentTransactions}
                        isReadOnly={isEditMode}
                        onValidationChange={(valid, total, newSplits) => {
                            setIsSplitValid(valid);
                            setSplitTotal(total);
                            setSplits(newSplits);
                        }}
                    />
                ) : (
                    <>
                      {/* ... Amount ... */}
                      <div className="space-y-2">
                        <label className="text-sm font-medium text-gray-300">Amount</label>
                        <div className="relative">
                            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 font-bold">
                                {accounts.find(a => a.id === accountId)?.currency === 'USD' ? '$' : 
                                 accounts.find(a => a.id === accountId)?.currency === 'EUR' ? '€' :
                                 accounts.find(a => a.id === accountId)?.currency === 'GBP' ? '£' : '₹'}
                            </span>
                            <input
                            type="number"
                            step="0.01"
                            value={amount}
                            onChange={(e) => setAmount(e.target.value)}
                            disabled={isEditMode}
                            className={`block w-full pl-8 pr-4 py-3 bg-black/50 border border-white/10 rounded-xl text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-purple-500/50 focus:border-purple-500 font-mono text-lg ${isEditMode ? 'opacity-50 cursor-not-allowed bg-gray-800' : ''}`}
                            placeholder="0.00"
                            required={!isSplit}
                            />
                        </div>
                      </div>

                    {/* Show Category/Subcategory only if NOT Transfer */ }
                    {type !== 'TRANSFER' && (
                      <div className="space-y-2">
                        <label className="text-sm font-medium text-gray-300">Category</label>
                        <div className="flex flex-col sm:flex-row gap-2">
                            <Select
                              value={categoryId}
                              onChange={(val) => { setCategoryId(val); setSubCategoryId(''); }}
                              required={!isSplit}
                              containerClassName="w-full"
                              placeholder="Uncategorized"
                              options={[
                                { value: '', label: 'Uncategorized' },
                                ...filteredCategories.map(cat => ({
                                  value: cat.id,
                                  label: cat.name,
                                  icon: cat.icon || undefined,
                                })),
                              ]}
                              className="w-full px-4 py-2 bg-black/50 border border-white/10 rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-purple-500/50 focus:border-purple-500"
                            />
                            
                            {activeSubCategories.length > 0 && (
                                 <Select
                                    value={subCategoryId}
                                    onChange={(val) => setSubCategoryId(val)}
                                    placeholder="Sub-category"
                                    options={[
                                      { value: '', label: 'Sub-category' },
                                      ...activeSubCategories.map(sub => ({
                                        value: sub.id,
                                        label: sub.name,
                                      })),
                                    ]}
                                    className="w-full sm:w-1/2 px-4 py-2 bg-black/50 border border-white/10 rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-purple-500/50 focus:border-purple-500"
                                  />
                            )}
                        </div>
                      </div>
                    )}
                    </>
                )}

              <div className="space-y-2">
                  {/* ... Description ... */}
                <label className="text-sm font-medium text-gray-300 flex justify-between">
                    <span>Description</span>
                    {isSuggesting && <span className="text-xs text-purple-400 animate-pulse">✨ Suggesting...</span>}
                </label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => {
                    setDescription(e.target.value);
                    if (aiPantryItems) setAiPantryItems(null);
                  }}
                  onBlur={handleDescriptionBlur}
                  className="block w-full px-4 py-2 bg-black/50 border border-white/10 rounded-xl text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-purple-500/50 focus:border-purple-500"
                  placeholder="What is this for? (e.g. 2kg onion, 1L milk)"
                />
              </div>

              {/* Live Virtual Pantry Capture Banner */}
              {!isEditMode && detectedPantryItems.length > 0 && (
                <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/20 p-3 space-y-2">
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

              {/* Tags */}
              <div className="space-y-2">
                <label className="text-sm font-medium text-gray-300 flex items-center gap-1.5">
                  <Tag className="w-3.5 h-3.5 text-teal-400" />
                  Tags <span className="text-gray-500 text-xs font-normal">(Optional)</span>
                </label>
                {tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {tags.map(tag => (
                      <span key={tag} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-teal-500/15 text-teal-300 text-xs font-medium border border-teal-500/20">
                        {tag}
                        <button
                          type="button"
                          onClick={() => setTags(prev => prev.filter(t => t !== tag))}
                          className="text-teal-400 hover:text-white transition-colors ml-0.5"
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
                      const newTag = tagInput.trim().replace(/,$/,'');
                      if (newTag && !tags.includes(newTag)) {
                        setTags(prev => [...prev, newTag]);
                      }
                      setTagInput('');
                    }
                  }}
                  className="block w-full px-4 py-2 bg-black/50 border border-white/10 rounded-xl text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-teal-500/50 focus:border-teal-500 text-sm"
                  placeholder="e.g. Valentine's Day, Goa Trip (press Enter)"
                />
              </div>

              {/* Event Budget Tag */}
              {activeEvents.length > 0 && (
                 <div className="space-y-2">
                    <label className="text-sm font-medium text-gray-300">Tag Event (Optional)</label>
                    <Select
                        value={selectedEventId}
                        onChange={(val) => setSelectedEventId(val)}
                        options={[
                            { value: '', label: 'None (Regular Budget)' },
                            ...activeEvents.map(evt => ({
                                value: evt.id,
                                label: evt.name,
                            })),
                        ]}
                        className="w-full px-4 py-2 bg-black/50 border border-white/10 rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-purple-500/50 focus:border-purple-500"
                    />
                </div>
              )}

              <div className="grid grid-cols-2 gap-4">
                 {/* ... Account & Date ... */}
                <div className="space-y-2">
                    <label className="text-sm font-medium text-gray-300">
                        {type === 'TRANSFER' ? 'From Account' : 'Account'}
                    </label>
                    <Select
                      value={accountId}
                      onChange={(val) => setAccountId(val)}
                      required
                      disabled={isEditMode}
                      containerClassName="w-full"
                      placeholder="Select Account"
                      options={accounts.map(acc => ({
                        value: acc.id,
                        label: `${acc.name} (${acc.currency})${acc.isPiggyBank ? ' · Piggy bank' : ''}`,
                      }))}
                      className={`w-full px-4 py-2 bg-black/50 border border-white/10 rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-purple-500/50 focus:border-purple-500 ${isEditMode ? 'opacity-50 cursor-not-allowed bg-gray-800' : ''}`}
                    />
                    {piggyWithdrawalSelected && (
                        <p className="flex items-start gap-1.5 text-xs text-pink-300 bg-pink-500/10 border border-pink-500/20 rounded-xl px-3 py-2">
                            <PiggyBank className="w-4 h-4 flex-shrink-0" />
                            This is your piggy bank. Try paying from another account to keep your savings growing.
                        </p>
                    )}
                </div>

                {type === 'TRANSFER' && (
                    <div className="space-y-2">
                        <label className="text-sm font-medium text-gray-300">To Account</label>
                        <Select
                          value={transferAccountId}
                          onChange={(val) => setTransferAccountId(val)}
                          required
                          disabled={isEditMode}
                          containerClassName="w-full"
                          placeholder="Select Destination"
                          options={accounts.filter(a => a.id !== accountId).map(acc => ({
                            value: acc.id,
                            label: `${acc.name} (${acc.currency})${acc.isPiggyBank ? ' · Piggy bank' : ''}`,
                          }))}
                          className={`w-full px-4 py-2 bg-black/50 border border-white/10 rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-purple-500/50 focus:border-purple-500 ${isEditMode ? 'opacity-50 cursor-not-allowed bg-gray-800' : ''}`}
                        />
                    </div>
                )}
                
                <div className="space-y-2">
                    <label className="text-sm font-medium text-gray-300">Date</label>
                    <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className={`block w-full px-4 py-2 bg-black/50 border border-white/10 rounded-xl text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-purple-500/50 focus:border-purple-500 ${isEditMode ? 'opacity-50 cursor-not-allowed bg-gray-800' : ''}`}
                    required
                    disabled={isEditMode}
                    />
                </div>
              </div>
          </div>

          <div className="flex justify-end p-6 border-t border-white/10 gap-3 bg-[#1c1c1e] z-10 shrink-0 rounded-b-2xl">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-sm font-medium text-gray-300 hover:text-white hover:bg-gray-700 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-4 py-2 rounded-lg text-sm font-bold text-white bg-gradient-to-r from-blue-500 to-purple-600 hover:from-blue-400 hover:to-purple-500 disabled:opacity-50 transition-all"
            >
              {loading ? 'Saving...' : (isEditMode ? 'Save Changes' : 'Save Transaction')}
            </button>
          </div>
        </form>
      </div>
      {piggyGuardElement}
    </div>
  );
}

export default memo(TransactionModal);
