'use client';

import { useState, useEffect } from 'react';
import {
  X,
  ShoppingCart,
  Copy,
  Check,
  CheckCircle2,
  Receipt,
} from 'lucide-react';
import {
  formatShoppingListText,
  type ShoppingListSummary,
  type ShoppingReason,
} from '@/lib/pantry-insights';
import { PANTRY_CATEGORY_META } from '@/lib/pantry-parser';
import { getHouseholdId, transactionService } from '@/lib/localdb-services';
import { pantryService } from '@/lib/pantry-service';
import { events, EVENTS } from '@/lib/events';
import type { Account, Category, CreditCard, Transaction } from '@/lib/db-types';
import Select from '@/components/ui/Select';

interface ShoppingListModalProps {
  isOpen: boolean;
  onClose: () => void;
  shoppingList: ShoppingListSummary;
  categories: Category[];
  accounts: Account[];
  creditCards?: CreditCard[];
  onCompleted?: (summary: { itemCount: number; loggedExpense: boolean }) => void;
}

const REASON_META: Record<ShoppingReason, { label: string; className: string }> = {
  OUT_OF_STOCK: {
    label: 'Out of stock',
    className: 'bg-rose-500/15 text-rose-300 border-rose-500/25',
  },
  RUNNING_LOW: {
    label: 'Running low',
    className: 'bg-amber-500/15 text-amber-300 border-amber-500/25',
  },
  OVERDUE: {
    label: 'Due soon',
    className: 'bg-sky-500/15 text-sky-300 border-sky-500/25',
  },
};

const fmtINR = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

export default function ShoppingListModal({
  isOpen,
  onClose,
  shoppingList,
  categories,
  accounts,
  creditCards = [],
  onCompleted,
}: ShoppingListModalProps) {
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  const [logExpense, setLogExpense] = useState(true);
  const [totalAmount, setTotalAmount] = useState('');
  const [accountId, setAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [saving, setSaving] = useState(false);

  const expenseCategories = categories.filter((c) => !c.type || c.type === 'EXPENSE');
  const paymentOptions = [
    ...accounts.map((a) => ({ id: a.id, label: `${a.name} (${a.currency})` })),
    ...creditCards.map((c) => ({ id: c.id, label: `${c.name || c.bankName || 'Credit Card'} (Card)` })),
  ];

  useEffect(() => {
    if (!isOpen) return;
    setCheckedIds(shoppingList.items.map((x) => x.item.id));
    setTotalAmount(
      shoppingList.estimatedTotal > 0 ? String(Math.round(shoppingList.estimatedTotal)) : '',
    );
    setCopied(false);

    const groceryCat = expenseCategories.find((c) =>
      /grocer|veg|kirana|provision|supermarket/i.test(c.name),
    );
    setCategoryId(groceryCat?.id || expenseCategories[0]?.id || '');
    setAccountId(paymentOptions[0]?.id || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  if (!isOpen) return null;

  const selectedEntries = shoppingList.items.filter((x) => checkedIds.includes(x.item.id));
  const selectedEstimate = selectedEntries.reduce(
    (sum, x) => sum + (x.estimatedPrice ?? 0),
    0,
  );

  const toggle = (id: string) => {
    setCheckedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleCopy = async () => {
    const text = formatShoppingListText(
      selectedEntries.length > 0 ? selectedEntries : shoppingList.items,
    );
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Copy failed', err);
    }
  };

  const handleCompleteShop = async () => {
    if (selectedEntries.length === 0) return;
    setSaving(true);
    try {
      const householdId = await getHouseholdId();
      const parsedAmount = Number(totalAmount);
      const shouldCreateTx =
        logExpense && Number.isFinite(parsedAmount) && parsedAmount > 0 && Boolean(accountId);

      let linkedTx: Transaction | undefined;
      if (shouldCreateTx) {
        const names = selectedEntries.slice(0, 6).map((x) => x.item.canonicalName);
        const description = `Grocery Restock: ${names.join(', ')}${
          selectedEntries.length > 6 ? ` +${selectedEntries.length - 6} more` : ''
        }`;
        linkedTx = await transactionService.create({
          amount: parsedAmount,
          type: 'EXPENSE',
          description,
          date: new Date().toISOString(),
          accountId,
          categoryId: categoryId || undefined,
        });
        events.emit(EVENTS.TRANSACTIONS_CHANGED);
        events.emit(EVENTS.ACCOUNTS_CHANGED);
        events.emit(EVENTS.CREDIT_CARDS_CHANGED);
      }

      if (linkedTx) {
        await pantryService.ingestTransactionItems(
          householdId,
          linkedTx,
          selectedEntries.map((entry) => ({
            canonicalName: entry.item.canonicalName,
            pantryCategory: entry.item.pantryCategory,
            baseUnit: entry.item.baseUnit,
            isStaple: entry.item.isStaple,
            price: entry.estimatedPrice,
            confidence: 1,
          })),
          { source: 'MANUAL' },
        );
      } else {
        for (const entry of selectedEntries) {
          await pantryService.updateStatus(entry.item.id, 'IN_STOCK');
          await pantryService.updateItem(entry.item.id, {
            lastPurchasedDate: new Date().toISOString().slice(0, 10),
          });
        }
      }

      onCompleted?.({ itemCount: selectedEntries.length, loggedExpense: Boolean(linkedTx) });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
      <div className="w-full max-w-xl bg-[#18181b] border border-white/10 rounded-3xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center">
              <ShoppingCart className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white">Auto Shopping List</h2>
              <p className="text-xs text-gray-400">
                {shoppingList.items.length} item{shoppingList.items.length === 1 ? '' : 's'} to restock
                {shoppingList.estimatedTotal > 0 ? ` · Est. ${fmtINR(shoppingList.estimatedTotal)}` : ''}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {shoppingList.items.length > 0 && (
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-gray-200 transition-colors"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            )}
            <button
              onClick={onClose}
              className="p-1.5 rounded-full text-gray-400 hover:text-white hover:bg-white/10 transition-colors"
              aria-label="Close shopping list"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 flex-1">
          {shoppingList.items.length === 0 ? (
            <div className="text-center py-12 space-y-2">
              <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto" />
              <p className="text-sm font-semibold text-white">Pantry looks well stocked!</p>
              <p className="text-xs text-gray-400">
                Items marked Low, Out, or past their reorder cadence will automatically appear here.
              </p>
            </div>
          ) : (
            <>
              <div className="space-y-2">
                {shoppingList.items.map((entry) => {
                  const checked = checkedIds.includes(entry.item.id);
                  const catMeta = PANTRY_CATEGORY_META[entry.item.pantryCategory];
                  const reasonMeta = REASON_META[entry.reason];
                  return (
                    <button
                      key={entry.item.id}
                      type="button"
                      onClick={() => toggle(entry.item.id)}
                      className={`w-full flex items-center justify-between gap-3 p-3 rounded-2xl border text-left transition-all ${
                        checked
                          ? 'bg-emerald-500/10 border-emerald-500/30'
                          : 'bg-black/30 border-white/5 opacity-60 hover:opacity-90'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                            checked
                              ? 'bg-emerald-500 border-emerald-500 text-black'
                              : 'border-white/25'
                          }`}
                        >
                          {checked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-semibold text-white truncate">
                              {entry.item.canonicalName}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${reasonMeta.className}`}
                            >
                              {reasonMeta.label}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 text-[11px] text-gray-400 mt-0.5">
                            <span className={catMeta.colorClass}>{catMeta.shortLabel}</span>
                            {entry.item.lastRawQuantity && <span>· last {entry.item.lastRawQuantity}</span>}
                            {entry.daysSincePurchase !== null && (
                              <span>· {entry.daysSincePurchase}d ago</span>
                            )}
                          </div>
                        </div>
                      </div>

                      {entry.estimatedPrice !== undefined && entry.estimatedPrice > 0 && (
                        <span className="text-xs font-mono text-gray-300 shrink-0">
                          ~{fmtINR(entry.estimatedPrice)}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Complete trip -> log expense */}
              <div className="rounded-2xl bg-black/30 border border-white/10 p-3.5 space-y-3">
                <label className="flex items-center justify-between gap-2 cursor-pointer select-none">
                  <span className="inline-flex items-center gap-2 text-xs font-semibold text-white">
                    <Receipt className="w-3.5 h-3.5 text-emerald-400" />
                    Log grocery expense when restocking
                  </span>
                  <input
                    type="checkbox"
                    checked={logExpense}
                    onChange={(e) => setLogExpense(e.target.checked)}
                    className="w-4 h-4 rounded accent-emerald-500"
                  />
                </label>

                {logExpense && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={totalAmount}
                      onChange={(e) => setTotalAmount(e.target.value)}
                      placeholder={selectedEstimate > 0 ? `Est. ${Math.round(selectedEstimate)}` : 'Total ₹'}
                      className="px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-xs font-mono text-white placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-emerald-500/40"
                    />
                    <Select
                      value={accountId}
                      onChange={(val) => setAccountId(val)}
                      options={[
                        { value: '', label: 'Account' },
                        ...paymentOptions.map((opt) => ({
                          value: opt.id,
                          label: opt.label,
                        })),
                      ]}
                      className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-xs text-white focus:outline-none focus:ring-1 focus:ring-emerald-500/40"
                    />
                    <Select
                      value={categoryId}
                      onChange={(val) => setCategoryId(val)}
                      options={[
                        { value: '', label: 'Category' },
                        ...expenseCategories.map((c) => ({
                          value: c.id,
                          label: c.name,
                          icon: c.icon || undefined,
                        })),
                      ]}
                      className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-xs text-white focus:outline-none focus:ring-1 focus:ring-emerald-500/40"
                    />
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        {shoppingList.items.length > 0 && (
          <div className="flex items-center justify-between gap-3 px-5 py-4 border-t border-white/10 shrink-0">
            <span className="text-xs text-gray-400">
              {selectedEntries.length} checked
              {selectedEstimate > 0 ? ` · ~${fmtINR(selectedEstimate)}` : ''}
            </span>
            <button
              type="button"
              onClick={handleCompleteShop}
              disabled={saving || selectedEntries.length === 0}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold transition-all disabled:opacity-40"
            >
              <CheckCircle2 className="w-4 h-4" />
              {saving ? 'Restocking...' : 'Mark Bought & Restock'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
