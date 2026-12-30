'use client';

import { useState, useEffect } from 'react';
import {
  X,
  FileText,
  Sparkles,
  Loader2,
  CheckCircle2,
  Receipt,
  Cpu,
} from 'lucide-react';
import {
  formatPantryQuantity,
  PANTRY_CATEGORY_META,
} from '@/lib/pantry-parser';
import {
  parseReceiptTextWasm,
  warmReceiptWasm,
} from '@/lib/wasm/receipt-wasm';
import { pantryService, type IngestItemInput } from '@/lib/pantry-service';
import { getHouseholdId, transactionService } from '@/lib/localdb-services';
import { events, EVENTS } from '@/lib/events';
import Select from '@/components/ui/Select';
import type { Account, Category, CreditCard, Transaction } from '@/lib/db-types';

interface ReceiptImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  categories: Category[];
  accounts: Account[];
  creditCards?: CreditCard[];
  onImported?: (summary: { itemCount: number; recordedExpense: boolean }) => void;
}

interface PreviewItem extends IngestItemInput {
  selected: boolean;
}

export default function ReceiptImportModal({
  isOpen,
  onClose,
  categories,
  accounts,
  creditCards = [],
  onImported,
}: ReceiptImportModalProps) {
  const [rawText, setRawText] = useState('');
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [wasmReady, setWasmReady] = useState(false);
  const [parseEngine, setParseEngine] = useState<'wasm' | 'ts-fallback' | null>(null);

  const [items, setItems] = useState<PreviewItem[]>([]);
  const [storeName, setStoreName] = useState('');
  const [receiptDate, setReceiptDate] = useState(new Date().toISOString().split('T')[0]);
  const [totalAmount, setTotalAmount] = useState('');

  const [recordExpense, setRecordExpense] = useState(true);
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState('');

  const expenseCategories = categories.filter((c) => !c.type || c.type === 'EXPENSE');
  const paymentOptions = [
    ...accounts.map((a) => ({ id: a.id, label: `${a.name} (${a.currency})` })),
    ...creditCards.map((c) => ({ id: c.id, label: `${c.name || c.bankName || 'Credit Card'} (Card)` })),
  ];

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    setItems([]);
    setRawText('');
    setParseEngine(null);
    setStoreName('');
    setReceiptDate(new Date().toISOString().split('T')[0]);
    setTotalAmount('');

    let active = true;
    warmReceiptWasm().then(({ pantryReady, smartAddReady }) => {
      if (active) setWasmReady(pantryReady || smartAddReady);
    });

    const groceryCat = expenseCategories.find((c) =>
      /grocer|veg|kirana|provision|supermarket/i.test(c.name),
    );
    setSelectedCategoryId(groceryCat?.id || expenseCategories[0]?.id || '');
    setSelectedAccountId(paymentOptions[0]?.id || '');
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  if (!isOpen) return null;

  const handleParse = async () => {
    setError('');

    if (!rawText.trim()) {
      setError('Paste your bill text, order summary, or grocery list first.');
      return;
    }

    setParsing(true);
    try {
      const parsed = await parseReceiptTextWasm(rawText);
      if (parsed.items.length > 0) {
        setParseEngine(parsed.engine);
        setItems(parsed.items.map((p) => ({ ...p, selected: true })));
        if (parsed.storeName) setStoreName(parsed.storeName);
        if (parsed.date) setReceiptDate(parsed.date);
        if (parsed.totalAmount && parsed.totalAmount > 0) {
          setTotalAmount(String(parsed.totalAmount));
        }
        return;
      }

      setError(
        'No grocery items recognized. Try listing items with commas or quantities (e.g. "2kg rice, 1kg onion, 500ml milk").',
      );
    } catch (err) {
      console.error(err);
      setError('Failed to parse receipt text. Please try again.');
    } finally {
      setParsing(false);
    }
  };

  const toggleItem = (idx: number) => {
    setItems((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, selected: !item.selected } : item)),
    );
  };

  const handleSave = async () => {
    const selectedItems = items.filter((i) => i.selected);
    if (selectedItems.length === 0) {
      setError('Select at least one item to add to your pantry.');
      return;
    }

    const parsedTotal = Number(totalAmount);
    const shouldCreateTx =
      recordExpense && Number.isFinite(parsedTotal) && parsedTotal > 0 && Boolean(selectedAccountId);

    setSaving(true);
    setError('');
    try {
      const householdId = await getHouseholdId();
      let linkedTx: Transaction | undefined;

      if (shouldCreateTx) {
        const descPrefix = storeName.trim() ? `${storeName.trim()}: ` : '';
        const descItems = selectedItems
          .slice(0, 6)
          .map((i) => {
            const q = formatPantryQuantity(i.quantity, i.baseUnit);
            return q ? `${q} ${i.canonicalName}` : i.canonicalName;
          })
          .join(', ');
        const description = `${descPrefix}${descItems}${selectedItems.length > 6 ? ` +${selectedItems.length - 6} more` : ''}`;

        linkedTx = await transactionService.create({
          amount: parsedTotal,
          type: 'EXPENSE',
          description,
          date: new Date(receiptDate).toISOString(),
          accountId: selectedAccountId,
          categoryId: selectedCategoryId || undefined,
        });
        events.emit(EVENTS.TRANSACTIONS_CHANGED);
        events.emit(EVENTS.ACCOUNTS_CHANGED);
        events.emit(EVENTS.CREDIT_CARDS_CHANGED);
      }

      if (linkedTx) {
        await pantryService.ingestTransactionItems(householdId, linkedTx, selectedItems, {
          source: 'AUTO_TX',
        });
      } else {
        for (const item of selectedItems) {
          await pantryService.addOrMergeManualItem(householdId, {
            canonicalName: item.canonicalName,
            pantryCategory: item.pantryCategory,
            quantity: item.quantity,
            baseUnit: item.baseUnit,
            status: 'IN_STOCK',
            isStaple: item.isStaple,
            lastTotalPrice: item.price,
          });
        }
      }

      onImported?.({ itemCount: selectedItems.length, recordedExpense: Boolean(linkedTx) });
      onClose();
    } catch (err) {
      console.error(err);
      setError('Failed to save imported items. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const selectedCount = items.filter((i) => i.selected).length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
      <div className="w-full max-w-2xl bg-[#18181b] border border-white/10 rounded-3xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-purple-500/15 text-purple-400 flex items-center justify-center">
              <Receipt className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-bold text-white">Import Grocery Bill</h2>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border bg-emerald-500/10 text-emerald-300 border-emerald-500/25">
                  <Cpu className="w-3 h-3" />
                  {wasmReady ? 'Blood Wasm · Offline' : 'Local Parser · Offline'}
                </span>
              </div>
              <p className="text-xs text-gray-400">
                Paste a Zepto/Blinkit/BigBasket order summary or grocery list
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-full text-gray-400 hover:text-white hover:bg-white/10 transition-colors"
            aria-label="Close import modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 flex-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-gray-300">
            <FileText className="w-3.5 h-3.5 text-purple-400" /> Paste Text / Order List
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs">
              {error}
            </div>
          )}

          <div className="space-y-2">
            <textarea
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              rows={4}
              placeholder={'Paste order summary or items, e.g.:\n2kg Onion ₹80\n1kg Tomato ₹40\n1L Aavin Milk ₹54\n12 Eggs ₹90\n500g Toor Dal ₹95'}
              className="w-full px-3.5 py-3 rounded-2xl bg-black/40 border border-white/10 text-sm text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-purple-500/40 resize-none"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleParse}
              disabled={parsing || !rawText.trim()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold transition-all disabled:opacity-40"
            >
              {parsing ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Extracting items...
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" /> Extract Items
                </>
              )}
            </button>
          </div>

          {/* Extracted Preview */}
          {items.length > 0 && (
            <div className="space-y-4 pt-2 border-t border-white/10">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                  Extracted Items ({selectedCount}/{items.length} selected)
                </h3>
                <span className="text-[10px] text-gray-400">
                  Parsed via {parseEngine === 'wasm' ? 'Blood Wasm (pantry + smart_add)' : 'Offline Dictionary'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-1 custom-scrollbar">
                {items.map((item, idx) => {
                  const meta = PANTRY_CATEGORY_META[item.pantryCategory];
                  const qty = formatPantryQuantity(item.quantity, item.baseUnit);
                  return (
                    <button
                      key={`${item.canonicalName}-${idx}`}
                      type="button"
                      onClick={() => toggleItem(idx)}
                      className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border text-left transition-all ${
                        item.selected
                          ? 'bg-emerald-500/10 border-emerald-500/30'
                          : 'bg-black/30 border-white/5 opacity-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-semibold text-white truncate">
                            {item.canonicalName}
                          </span>
                          {qty && (
                            <span className="text-[11px] font-mono text-gray-300">{qty}</span>
                          )}
                        </div>
                        <span
                          className={`inline-block mt-1 px-1.5 py-0.5 rounded text-[10px] font-medium border ${meta.badgeClass}`}
                        >
                          {meta.shortLabel}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {item.price !== undefined && item.price > 0 && (
                          <span className="text-xs font-mono text-gray-300">
                            ₹{Math.round(item.price)}
                          </span>
                        )}
                        <CheckCircle2
                          className={`w-4 h-4 ${
                            item.selected ? 'text-emerald-400' : 'text-gray-600'
                          }`}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Optional Linked Expense Creation */}
              <div className="rounded-2xl bg-black/30 border border-white/10 p-3.5 space-y-3">
                <label className="flex items-center justify-between gap-2 cursor-pointer select-none">
                  <span className="text-xs font-semibold text-white">
                    Also record as an Expense transaction
                  </span>
                  <input
                    type="checkbox"
                    checked={recordExpense}
                    onChange={(e) => setRecordExpense(e.target.checked)}
                    className="w-4 h-4 rounded accent-emerald-500"
                  />
                </label>

                {recordExpense && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      value={storeName}
                      onChange={(e) => setStoreName(e.target.value)}
                      placeholder="Store (e.g. Zepto, DMart)"
                      className="px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-xs text-white placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-emerald-500/40"
                    />
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={totalAmount}
                      onChange={(e) => setTotalAmount(e.target.value)}
                      placeholder="Total ₹ amount"
                      className="px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-xs text-white font-mono placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-emerald-500/40"
                    />
                    <Select
                      value={selectedAccountId}
                      onChange={(val) => setSelectedAccountId(val)}
                      options={[
                        { value: '', label: 'Select Account' },
                        ...paymentOptions.map((opt) => ({
                          value: opt.id,
                          label: opt.label,
                        })),
                      ]}
                      className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-xs text-white focus:outline-none focus:ring-1 focus:ring-emerald-500/40"
                    />
                    <Select
                      value={selectedCategoryId}
                      onChange={(val) => setSelectedCategoryId(val)}
                      options={[
                        { value: '', label: 'Uncategorized' },
                        ...expenseCategories.map((c) => ({
                          value: c.id,
                          label: c.name,
                          icon: c.icon || undefined,
                        })),
                      ]}
                      className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-xs text-white focus:outline-none focus:ring-1 focus:ring-emerald-500/40"
                    />
                    <input
                      type="date"
                      value={receiptDate}
                      onChange={(e) => setReceiptDate(e.target.value)}
                      className="px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-xs text-white focus:outline-none focus:ring-1 focus:ring-emerald-500/40 sm:col-span-2"
                    />
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2.5 px-5 py-4 border-t border-white/10 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-sm font-medium text-gray-400 hover:text-white hover:bg-white/5"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving || selectedCount === 0}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold transition-all disabled:opacity-40"
          >
            <CheckCircle2 className="w-4 h-4" />
            {saving
              ? 'Saving...'
              : `Stock ${selectedCount > 0 ? `${selectedCount} ` : ''}Item${selectedCount === 1 ? '' : 's'}`}
          </button>
        </div>
      </div>
    </div>
  );
}
