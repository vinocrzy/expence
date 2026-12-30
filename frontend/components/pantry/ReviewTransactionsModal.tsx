'use client';

import { useState, useEffect } from 'react';
import {
  X,
  Sparkles,
  CheckCircle2,
  SkipForward,
  Plus,
  ShoppingBasket,
  Split,
} from 'lucide-react';
import {
  formatPantryQuantity,
  getQuickPickItems,
  PANTRY_CATEGORY_META,
  parseGroceryDescription,
  type ClassifiedGroceryTransaction,
} from '@/lib/pantry-parser';
import type { IngestItemInput, PendingScanResult } from '@/lib/pantry-service';
import type { PantryItem, Transaction } from '@/lib/db-types';

interface ReviewTransactionsModalProps {
  isOpen: boolean;
  onClose: () => void;
  pendingScan: PendingScanResult;
  existingItems: PantryItem[];
  onBatchAutoIngest: () => Promise<{ transactionsProcessed: number; itemsTouched: number }>;
  onIngestTransaction: (tx: Transaction, items: IngestItemInput[]) => Promise<unknown>;
  onSkipTransaction: (txId: string) => Promise<void>;
}

const fmtINR = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

function formatShortDate(dateStr: string): string {
  const d = new Date(dateStr.length === 10 ? `${dateStr}T00:00:00` : dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

interface ReviewRowProps {
  candidate: ClassifiedGroceryTransaction;
  existingItems: PantryItem[];
  onIngest: (tx: Transaction, items: IngestItemInput[]) => Promise<unknown>;
  onSkip: (txId: string) => Promise<void>;
}

function ReviewRow({ candidate, existingItems, onIngest, onSkip }: ReviewRowProps) {
  const [selected, setSelected] = useState<IngestItemInput[]>([]);
  const [customInput, setCustomInput] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setSelected(
      candidate.parsedItems.map((p) => ({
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
      })),
    );
  }, [candidate]);

  const quickPicks = getQuickPickItems(candidate.fallbackPantryCategory, existingItems, 8);

  const toggleQuickPick = (name: string) => {
    const exists = selected.some(
      (s) => s.canonicalName.toLowerCase() === name.toLowerCase(),
    );
    if (exists) {
      setSelected((prev) =>
        prev.filter((s) => s.canonicalName.toLowerCase() !== name.toLowerCase()),
      );
      return;
    }
    const pick = quickPicks.find((q) => q.canonicalName === name);
    setSelected((prev) => [
      ...prev,
      {
        canonicalName: name,
        pantryCategory: pick?.pantryCategory ?? candidate.fallbackPantryCategory,
        baseUnit: pick?.defaultUnit,
        shelfLifeDays: pick?.shelfLifeDays,
        isStaple: pick?.isStaple,
        confidence: 1,
      },
    ]);
  };

  const handleAddCustom = () => {
    const raw = customInput.trim();
    if (!raw) return;
    const parsed = parseGroceryDescription(raw, {
      fallbackCategory: candidate.fallbackPantryCategory,
    });
    if (parsed.items.length > 0) {
      const additions: IngestItemInput[] = parsed.items
        .filter(
          (p) =>
            !selected.some(
              (s) => s.canonicalName.toLowerCase() === p.canonicalName.toLowerCase(),
            ),
        )
        .map((p) => ({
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
      setSelected((prev) => [...prev, ...additions]);
    } else {
      const title = raw.charAt(0).toUpperCase() + raw.slice(1);
      if (!selected.some((s) => s.canonicalName.toLowerCase() === title.toLowerCase())) {
        setSelected((prev) => [
          ...prev,
          {
            canonicalName: title,
            pantryCategory: candidate.fallbackPantryCategory,
            confidence: 1,
          },
        ]);
      }
    }
    setCustomInput('');
  };

  const handleConfirm = async () => {
    if (selected.length === 0) return;
    setBusy(true);
    try {
      await onIngest(candidate.transaction, selected);
    } finally {
      setBusy(false);
    }
  };

  const handleSkip = async () => {
    setBusy(true);
    try {
      await onSkip(candidate.transaction.id);
    } finally {
      setBusy(false);
    }
  };

  const reasonLabel =
    candidate.reason === 'TRACKED_CATEGORY'
      ? 'Tracked Category'
      : candidate.reason === 'CATEGORY_NAME'
      ? candidate.categoryName || 'Grocery Category'
      : candidate.reason === 'MERCHANT_KEYWORD'
      ? 'Grocery Store'
      : 'Item Match';

  return (
    <div className="rounded-2xl bg-black/30 border border-white/10 p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-semibold text-white truncate">
              {candidate.transaction.description || candidate.categoryName || 'Grocery Expense'}
            </span>
            {candidate.transaction.isSplit && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-blue-500/15 text-blue-300 text-[10px] font-semibold">
                <Split className="w-3 h-3" /> Split slice
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 mt-1 text-xs text-gray-400">
            <span>{formatShortDate(candidate.transaction.date)}</span>
            <span>•</span>
            <span className="px-1.5 py-0.5 rounded-md bg-white/5 text-gray-300 text-[10px]">
              {reasonLabel}
            </span>
          </div>
        </div>
        <span className="text-sm font-bold font-mono text-white shrink-0">
          {fmtINR(candidate.pantryAmount)}
        </span>
      </div>

      {/* Selected items */}
      {selected.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selected.map((item) => {
            const qtyLabel = formatPantryQuantity(item.quantity, item.baseUnit);
            const meta = PANTRY_CATEGORY_META[item.pantryCategory];
            return (
              <span
                key={item.canonicalName}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border ${meta.badgeClass}`}
              >
                {item.canonicalName}
                {qtyLabel && <span className="opacity-80 font-mono">{qtyLabel}</span>}
                <button
                  type="button"
                  onClick={() =>
                    setSelected((prev) =>
                      prev.filter((s) => s.canonicalName !== item.canonicalName),
                    )
                  }
                  className="hover:opacity-100 opacity-70"
                  aria-label={`Remove ${item.canonicalName}`}
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            );
          })}
        </div>
      )}

      {/* Quick-pick chips for sparse entries */}
      <div>
        <p className="text-[10px] uppercase tracking-wider font-semibold text-gray-500 mb-1.5">
          {selected.length === 0 ? 'Quick-pick items bought' : 'Add more'}
        </p>
        <div className="flex flex-wrap gap-1.5">
          {quickPicks.map((pick) => {
            const isSelected = selected.some(
              (s) => s.canonicalName.toLowerCase() === pick.canonicalName.toLowerCase(),
            );
            if (isSelected) return null;
            return (
              <button
                key={pick.canonicalName}
                type="button"
                onClick={() => toggleQuickPick(pick.canonicalName)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/5 text-[11px] text-gray-300 transition-colors"
              >
                <Plus className="w-3 h-3 text-gray-500" />
                {pick.canonicalName}
              </button>
            );
          })}
        </div>
      </div>

      {/* Custom item input */}
      <div className="flex gap-2">
        <input
          type="text"
          value={customInput}
          onChange={(e) => setCustomInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleAddCustom();
            }
          }}
          placeholder="Add item (e.g. 2kg rice, 500g carrot)"
          className="flex-1 px-3 py-1.5 rounded-xl bg-black/40 border border-white/10 text-xs text-white placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-emerald-500/40"
        />
        <button
          type="button"
          onClick={handleAddCustom}
          disabled={!customInput.trim()}
          className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white disabled:opacity-40 transition-colors"
        >
          Add
        </button>
      </div>

      {/* Actions */}
      <div className="flex items-center justify-end gap-2 pt-1">
        <button
          type="button"
          onClick={handleSkip}
          disabled={busy}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium text-gray-400 hover:text-white hover:bg-white/5 transition-colors disabled:opacity-50"
        >
          <SkipForward className="w-3.5 h-3.5" /> Skip
        </button>
        <button
          type="button"
          onClick={handleConfirm}
          disabled={busy || selected.length === 0}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors disabled:opacity-40"
        >
          <CheckCircle2 className="w-3.5 h-3.5" />
          Add {selected.length > 0 ? `${selected.length} ` : ''}to Pantry
        </button>
      </div>
    </div>
  );
}

export default function ReviewTransactionsModal({
  isOpen,
  onClose,
  pendingScan,
  existingItems,
  onBatchAutoIngest,
  onIngestTransaction,
  onSkipTransaction,
}: ReviewTransactionsModalProps) {
  const [batchBusy, setBatchBusy] = useState(false);

  if (!isOpen) return null;

  const handleBatch = async () => {
    setBatchBusy(true);
    try {
      await onBatchAutoIngest();
    } finally {
      setBatchBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
      <div className="w-full max-w-2xl bg-[#18181b] border border-white/10 rounded-3xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center">
              <ShoppingBasket className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white">Review Grocery Purchases</h2>
              <p className="text-xs text-gray-400">
                {pendingScan.totalMatched} transaction{pendingScan.totalMatched === 1 ? '' : 's'} detected in your scan window
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-full text-gray-400 hover:text-white hover:bg-white/10 transition-colors"
            aria-label="Close review modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5 flex-1">
          {pendingScan.totalMatched === 0 ? (
            <div className="text-center py-12 space-y-2">
              <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto" />
              <p className="text-sm font-semibold text-white">You&apos;re all caught up!</p>
              <p className="text-xs text-gray-400">
                No unreviewed grocery transactions found in your current lookback window.
              </p>
            </div>
          ) : (
            <>
              {pendingScan.autoReady.length > 0 && (
                <section className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                        Ready to Auto-Add ({pendingScan.autoReady.length})
                      </h3>
                      <p className="text-[11px] text-gray-500">
                        High-confidence matches with extracted items & quantities
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleBatch}
                      disabled={batchBusy}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-all disabled:opacity-50 shrink-0"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {batchBusy ? 'Adding...' : `Add All (${pendingScan.autoReady.length})`}
                    </button>
                  </div>

                  <div className="space-y-2.5">
                    {pendingScan.autoReady.map((c) => (
                      <ReviewRow
                        key={c.transaction.id}
                        candidate={c}
                        existingItems={existingItems}
                        onIngest={onIngestTransaction}
                        onSkip={onSkipTransaction}
                      />
                    ))}
                  </div>
                </section>
              )}

              {pendingScan.needsReview.length > 0 && (
                <section className="space-y-3">
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-amber-400">
                      Needs Item Details ({pendingScan.needsReview.length})
                    </h3>
                    <p className="text-[11px] text-gray-500">
                      Tap quick-pick chips or type what you bought
                    </p>
                  </div>

                  <div className="space-y-2.5">
                    {pendingScan.needsReview.map((c) => (
                      <ReviewRow
                        key={c.transaction.id}
                        candidate={c}
                        existingItems={existingItems}
                        onIngest={onIngestTransaction}
                        onSkip={onSkipTransaction}
                      />
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
