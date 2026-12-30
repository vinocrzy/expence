'use client';

import { useState, useMemo, useEffect } from 'react';
import {
  X,
  TrendingUp,
  TrendingDown,
  BarChart3,
  Clock,
  Flame,
  Link2,
  Search,
  Trash2,
  Check,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import Select from '@/components/ui/Select';
import {
  computeItemPriceHistory,
  formatUnitPriceLabel,
  type PantrySpendSummary,
} from '@/lib/pantry-insights';
import { formatPantryQuantity, PANTRY_CATEGORY_META } from '@/lib/pantry-parser';
import { transactionMatchesCategories } from '@/lib/split-utils';
import type {
  Category,
  PantryBaseUnit,
  PantryItem,
  PantryLedgerEntry,
  Transaction,
} from '@/lib/db-types';

type DisplayUnit = 'kg' | 'g' | 'L' | 'ml' | 'pcs' | 'pack';

function toBaseQuantity(qty: number, unit: DisplayUnit): { quantity: number; baseUnit: PantryBaseUnit } {
  if (unit === 'kg') return { quantity: Math.round(qty * 1000 * 100) / 100, baseUnit: 'g' };
  if (unit === 'g') return { quantity: Math.round(qty * 100) / 100, baseUnit: 'g' };
  if (unit === 'L') return { quantity: Math.round(qty * 1000 * 100) / 100, baseUnit: 'ml' };
  if (unit === 'ml') return { quantity: Math.round(qty * 100) / 100, baseUnit: 'ml' };
  if (unit === 'pcs') return { quantity: Math.round(qty * 100) / 100, baseUnit: 'pcs' };
  return { quantity: Math.round(qty * 100) / 100, baseUnit: 'pack' };
}

function defaultDisplayUnit(baseUnit?: PantryBaseUnit): DisplayUnit {
  if (baseUnit === 'g') return 'kg';
  if (baseUnit === 'ml') return 'L';
  if (baseUnit === 'pcs') return 'pcs';
  if (baseUnit === 'pack') return 'pack';
  return 'kg';
}

interface ItemInsightsModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** When set, shows detailed price trend for this single item; otherwise shows household overview. */
  item?: PantryItem;
  ledger: PantryLedgerEntry[];
  spendSummary: PantrySpendSummary;
  transactions?: Transaction[];
  categories?: Category[];
  onSelectItem?: (item: PantryItem) => void;
  onLinkTransaction?: (input: {
    pantryItemId: string;
    transaction: Transaction;
    price: number;
    quantity?: number;
    baseUnit?: PantryBaseUnit;
    rawQuantity?: string;
  }) => Promise<unknown>;
  onUnlinkLedgerEntry?: (ledgerId: string) => Promise<void>;
}

const fmtINR = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

function fmtTxDate(dateStr: string): string {
  const d = new Date(dateStr.length === 10 ? `${dateStr}T00:00:00` : dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: '2-digit' });
}

export default function ItemInsightsModal({
  isOpen,
  onClose,
  item,
  ledger,
  spendSummary,
  transactions = [],
  categories = [],
  onSelectItem,
  onLinkTransaction,
  onUnlinkLedgerEntry,
}: ItemInsightsModalProps) {
  const [showLinker, setShowLinker] = useState(false);
  const [txSearch, setTxSearch] = useState('');
  const [txCategoryFilter, setTxCategoryFilter] = useState<string>('ALL');
  const [selectedTxId, setSelectedTxId] = useState<string>('');
  const [priceInput, setPriceInput] = useState('');
  const [qtyInput, setQtyInput] = useState('');
  const [unitInput, setUnitInput] = useState<DisplayUnit>('kg');
  const [linking, setLinking] = useState(false);
  const [linkError, setLinkError] = useState('');
  const [removingId, setRemovingId] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setShowLinker(false);
    setTxSearch('');
    setTxCategoryFilter('ALL');
    setSelectedTxId('');
    setPriceInput('');
    setQtyInput('');
    setLinkError('');
    setUnitInput(defaultDisplayUnit(item?.baseUnit));
  }, [isOpen, item?.id, item?.baseUnit]);

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c.name])),
    [categories],
  );

  const history = useMemo(
    () => (item ? computeItemPriceHistory(item, ledger) : null),
    [item, ledger],
  );

  const linkedTxIdsForItem = useMemo(() => {
    if (!item) return new Set<string>();
    return new Set(
      ledger
        .filter(
          (l) =>
            l.pantryItemId === item.id &&
            l.eventType === 'PURCHASE' &&
            Boolean(l.transactionId),
        )
        .map((l) => l.transactionId!),
    );
  }, [item, ledger]);

  const unlinkedExpenseTransactions = useMemo(() => {
    return transactions.filter(
      (tx) => tx.type === 'EXPENSE' && !linkedTxIdsForItem.has(tx.id),
    );
  }, [transactions, linkedTxIdsForItem]);

  const txCategoryOptions = useMemo(() => {
    const counts = new Map<string, number>();
    let uncategorizedCount = 0;
    for (const tx of unlinkedExpenseTransactions) {
      if (tx.isSplit && tx.splits && tx.splits.length > 0) {
        const seen = new Set<string>();
        let hasUncat = false;
        for (const s of tx.splits) {
          if (s.categoryId) {
            if (!seen.has(s.categoryId)) {
              counts.set(s.categoryId, (counts.get(s.categoryId) ?? 0) + 1);
              seen.add(s.categoryId);
            }
          } else {
            hasUncat = true;
          }
        }
        if (hasUncat) uncategorizedCount++;
      } else if (tx.categoryId) {
        counts.set(tx.categoryId, (counts.get(tx.categoryId) ?? 0) + 1);
      } else {
        uncategorizedCount++;
      }
    }

    const opts = categories
      .filter((c) => (!c.type || c.type === 'EXPENSE') && (counts.get(c.id) ?? 0) > 0)
      .map((c) => ({ id: c.id, name: c.name, count: counts.get(c.id) ?? 0 }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

    return { opts, uncategorizedCount };
  }, [unlinkedExpenseTransactions, categories]);

  const candidateTransactions = useMemo(() => {
    const q = txSearch.trim().toLowerCase();
    return unlinkedExpenseTransactions
      .filter((tx) => {
        if (txCategoryFilter === 'UNCATEGORIZED') {
          if (tx.isSplit && tx.splits && tx.splits.length > 0) {
            if (!tx.splits.some((s) => !s.categoryId)) return false;
          } else if (tx.categoryId) {
            return false;
          }
        } else if (txCategoryFilter !== 'ALL') {
          if (!transactionMatchesCategories(tx, [txCategoryFilter])) return false;
        }
        if (!q) return true;
        const catName = (tx.categoryId ? categoryMap.get(tx.categoryId) : '') || '';
        const haystack = `${tx.description || ''} ${catName} ${tx.amount} ${tx.date}`.toLowerCase();
        return haystack.includes(q);
      })
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 40);
  }, [unlinkedExpenseTransactions, txCategoryFilter, txSearch, categoryMap]);

  const selectedTx = useMemo(
    () => candidateTransactions.find((t) => t.id === selectedTxId),
    [candidateTransactions, selectedTxId],
  );

  const liveRatePreview = useMemo(() => {
    const p = Number(priceInput);
    const q = Number(qtyInput);
    if (!Number.isFinite(p) || p <= 0 || !Number.isFinite(q) || q <= 0) return '';
    const converted = toBaseQuantity(q, unitInput);
    if (converted.quantity <= 0) return '';
    return formatUnitPriceLabel(p / converted.quantity, converted.baseUnit);
  }, [priceInput, qtyInput, unitInput]);

  if (!isOpen) return null;

  const handleSelectTx = (tx: Transaction) => {
    setSelectedTxId(tx.id);
    setPriceInput(String(tx.amount));
    setLinkError('');
  };

  const handleLinkSubmit = async () => {
    if (!item || !selectedTx || !onLinkTransaction) return;
    const price = Number(priceInput);
    if (!Number.isFinite(price) || price <= 0) {
      setLinkError('Enter the ₹ amount paid for this item.');
      return;
    }

    const rawQtyNum = qtyInput.trim() === '' ? undefined : Number(qtyInput);
    if (rawQtyNum !== undefined && (!Number.isFinite(rawQtyNum) || rawQtyNum <= 0)) {
      setLinkError('Quantity must be greater than 0.');
      return;
    }

    const converted = rawQtyNum !== undefined ? toBaseQuantity(rawQtyNum, unitInput) : undefined;

    setLinking(true);
    setLinkError('');
    try {
      await onLinkTransaction({
        pantryItemId: item.id,
        transaction: selectedTx,
        price,
        quantity: converted?.quantity,
        baseUnit: converted?.baseUnit ?? item.baseUnit,
        rawQuantity: rawQtyNum !== undefined ? `${rawQtyNum} ${unitInput}` : undefined,
      });
      setShowLinker(false);
      setSelectedTxId('');
      setPriceInput('');
      setQtyInput('');
      setTxSearch('');
    } catch (err: any) {
      setLinkError(err?.message || 'Failed to link transaction.');
    } finally {
      setLinking(false);
    }
  };

  const handleUnlink = async (ledgerId: string) => {
    if (!onUnlinkLedgerEntry) return;
    setRemovingId(ledgerId);
    try {
      await onUnlinkLedgerEntry(ledgerId);
    } finally {
      setRemovingId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
      <div className="w-full max-w-2xl bg-[#18181b] border border-white/10 rounded-3xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-sky-500/15 text-sky-400 flex items-center justify-center">
              {item ? <TrendingUp className="w-5 h-5" /> : <BarChart3 className="w-5 h-5" />}
            </div>
            <div>
              <h2 className="text-lg font-bold text-white">
                {item ? `${item.canonicalName} Insights` : 'Pantry Price & Spend Insights'}
              </h2>
              <p className="text-xs text-gray-400">
                {item
                  ? 'Purchase cadence, unit price trend & linked transactions'
                  : 'Last 90 days tracked grocery spend, rising prices & staples'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-full text-gray-400 hover:text-white hover:bg-white/10 transition-colors"
            aria-label="Close insights"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5 flex-1">
          {item && history ? (
            <>
              {/* Metric strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="rounded-2xl bg-black/30 border border-white/5 p-3">
                  <p className="text-[11px] text-gray-400">Latest Rate</p>
                  <p className="text-lg font-bold font-mono text-white mt-0.5">
                    {history.latestPrice !== undefined
                      ? `₹${Math.round(history.latestPrice)}`
                      : '—'}
                    {history.latestPrice !== undefined && (
                      <span className="text-xs font-normal text-gray-400">/{history.unitLabel}</span>
                    )}
                  </p>
                </div>

                <div className="rounded-2xl bg-black/30 border border-white/5 p-3">
                  <p className="text-[11px] text-gray-400">Average Rate</p>
                  <p className="text-lg font-bold font-mono text-white mt-0.5">
                    {history.avgPrice !== undefined
                      ? `₹${Math.round(history.avgPrice)}`
                      : '—'}
                  </p>
                </div>

                <div className="rounded-2xl bg-black/30 border border-white/5 p-3">
                  <p className="text-[11px] text-gray-400">Reorder Cadence</p>
                  <p className="text-lg font-bold font-mono text-sky-300 mt-0.5">
                    {item.avgReorderDays
                      ? `${item.avgReorderDays}d`
                      : `${item.defaultShelfLifeDays ?? PANTRY_CATEGORY_META[item.pantryCategory].defaultShelfLifeDays}d*`}
                  </p>
                </div>

                <div className="rounded-2xl bg-black/30 border border-white/5 p-3">
                  <p className="text-[11px] text-gray-400">Price Change</p>
                  {history.changePercent !== undefined ? (
                    <p
                      className={`text-lg font-bold font-mono mt-0.5 inline-flex items-center gap-1 ${
                        history.changePercent > 0
                          ? 'text-rose-400'
                          : history.changePercent < 0
                          ? 'text-emerald-400'
                          : 'text-gray-300'
                      }`}
                    >
                      {history.changePercent > 0 ? (
                        <TrendingUp className="w-4 h-4" />
                      ) : history.changePercent < 0 ? (
                        <TrendingDown className="w-4 h-4" />
                      ) : null}
                      {history.changePercent > 0 ? '+' : ''}
                      {history.changePercent}%
                    </p>
                  ) : (
                    <p className="text-lg font-bold text-gray-500 mt-0.5">—</p>
                  )}
                </div>
              </div>

              {/* Price Trend Chart */}
              {history.points.length >= 2 ? (
                <div className="rounded-2xl bg-black/30 border border-white/5 p-4">
                  <p className="text-xs font-semibold text-gray-400 mb-3">
                    Unit Price Trend (₹ / {history.unitLabel})
                  </p>
                  <div className="h-48 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={history.points}>
                        <defs>
                          <linearGradient id="pantryPriceGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#38bdf8" stopOpacity={0.35} />
                            <stop offset="95%" stopColor="#38bdf8" stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <XAxis
                          dataKey="label"
                          stroke="#6b7280"
                          fontSize={11}
                          tickLine={false}
                          axisLine={false}
                        />
                        <YAxis
                          stroke="#6b7280"
                          fontSize={11}
                          tickLine={false}
                          axisLine={false}
                          tickFormatter={(v) => `₹${v}`}
                          width={48}
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#18181b',
                            border: '1px solid rgba(255,255,255,0.1)',
                            borderRadius: '12px',
                            fontSize: '12px',
                          }}
                          formatter={(val: unknown) => [
                            `₹${Math.round(Number(val))}/${history.unitLabel}`,
                            'Rate',
                          ]}
                        />
                        <Area
                          type="monotone"
                          dataKey="normalizedPrice"
                          stroke="#38bdf8"
                          strokeWidth={2}
                          fill="url(#pantryPriceGrad)"
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl bg-black/30 border border-white/5 p-5 text-center space-y-2">
                  <p className="text-xs text-gray-400">
                    Link at least 2 priced purchases to unlock the unit price trend chart.
                  </p>
                  {onLinkTransaction && !showLinker && (
                    <button
                      type="button"
                      onClick={() => setShowLinker(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-300 text-xs font-semibold transition-colors"
                    >
                      <Link2 className="w-3.5 h-3.5" /> Link a Transaction
                    </button>
                  )}
                </div>
              )}

              {/* Link Manual Transaction Panel */}
              {onLinkTransaction && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400">
                      Purchase History ({history.purchaseCount})
                    </h3>
                    <button
                      type="button"
                      onClick={() => {
                        setShowLinker((v) => !v);
                        setLinkError('');
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                        showLinker
                          ? 'bg-white/10 text-white border-white/20'
                          : 'bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border-sky-500/30'
                      }`}
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      {showLinker ? 'Close Linker' : 'Link Transaction'}
                    </button>
                  </div>

                  {showLinker && (
                    <div className="rounded-2xl bg-black/40 border border-sky-500/25 p-4 space-y-3">
                      <div>
                        <p className="text-xs font-semibold text-white">
                          Map a recorded expense to {item.canonicalName}
                        </p>
                        <p className="text-[11px] text-gray-400 mt-0.5">
                          Pick a transaction and enter the amount &amp; quantity for this item (great for mixed supermarket bills).
                        </p>
                      </div>

                      {linkError && (
                        <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs">
                          {linkError}
                        </div>
                      )}

                      <div className="flex flex-col sm:flex-row gap-2">
                        <div className="relative flex-1">
                          <Search className="w-3.5 h-3.5 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={txSearch}
                            onChange={(e) => setTxSearch(e.target.value)}
                            placeholder="Search expense by description, amount..."
                            className="w-full pl-9 pr-3 py-2 rounded-xl bg-black/50 border border-white/10 text-xs text-white placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-sky-500/40"
                          />
                        </div>

                        <Select
                          value={txCategoryFilter}
                          onChange={(val) => {
                            setTxCategoryFilter(val);
                            setSelectedTxId('');
                          }}
                          aria-label="Filter transactions by category"
                          minMenuWidth={200}
                          options={[
                            {
                              value: 'ALL',
                              label: `All Categories (${unlinkedExpenseTransactions.length})`,
                            },
                            ...txCategoryOptions.opts.map((opt) => ({
                              value: opt.id,
                              label: `${opt.name} (${opt.count})`,
                            })),
                            ...(txCategoryOptions.uncategorizedCount > 0
                              ? [
                                  {
                                    value: 'UNCATEGORIZED',
                                    label: `Uncategorized (${txCategoryOptions.uncategorizedCount})`,
                                  },
                                ]
                              : []),
                          ]}
                          className="w-full sm:w-44 px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-xs text-white focus:outline-none focus:ring-1 focus:ring-sky-500/40 shrink-0"
                        />
                      </div>

                      <div className="max-h-40 overflow-y-auto space-y-1 pr-1">
                        {candidateTransactions.length === 0 ? (
                          <p className="text-xs text-gray-500 py-3 text-center">
                            No unlinked expense transactions match your search.
                          </p>
                        ) : (
                          candidateTransactions.map((tx) => {
                            const active = tx.id === selectedTxId;
                            const catName = tx.categoryId ? categoryMap.get(tx.categoryId) : undefined;
                            return (
                              <button
                                key={tx.id}
                                type="button"
                                onClick={() => handleSelectTx(tx)}
                                className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left transition-all ${
                                  active
                                    ? 'bg-sky-500/15 border-sky-500/40 text-white'
                                    : 'bg-white/[0.03] border-white/5 hover:border-white/15 text-gray-300'
                                }`}
                              >
                                <div className="min-w-0 flex items-center gap-2">
                                  <span
                                    className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                                      active
                                        ? 'bg-sky-500 border-sky-500 text-black'
                                        : 'border-white/20'
                                    }`}
                                  >
                                    {active && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                                  </span>
                                  <div className="min-w-0">
                                    <p className="text-xs font-medium truncate">
                                      {tx.description || catName || 'Expense'}
                                    </p>
                                    <p className="text-[10px] text-gray-500">
                                      {fmtTxDate(tx.date)}
                                      {catName ? ` · ${catName}` : ''}
                                    </p>
                                  </div>
                                </div>
                                <span className="text-xs font-mono font-semibold text-white shrink-0">
                                  {fmtINR(tx.amount)}
                                </span>
                              </button>
                            );
                          })
                        )}
                      </div>

                      {selectedTx && (
                        <div className="pt-2 border-t border-white/10 space-y-2.5">
                          <div className="grid grid-cols-3 gap-2">
                            <div>
                              <label className="block text-[10px] font-semibold text-gray-400 mb-1">
                                Item Price (₹)
                              </label>
                              <input
                                type="number"
                                min="0"
                                step="any"
                                value={priceInput}
                                onChange={(e) => setPriceInput(e.target.value)}
                                className="w-full px-2.5 py-1.5 rounded-xl bg-black/50 border border-white/10 text-xs font-mono text-white focus:outline-none focus:ring-1 focus:ring-sky-500/40"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-semibold text-gray-400 mb-1">
                                Qty (optional)
                              </label>
                              <input
                                type="number"
                                min="0"
                                step="any"
                                value={qtyInput}
                                onChange={(e) => setQtyInput(e.target.value)}
                                placeholder="e.g. 2"
                                className="w-full px-2.5 py-1.5 rounded-xl bg-black/50 border border-white/10 text-xs font-mono text-white placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-sky-500/40"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-semibold text-gray-400 mb-1">
                                Unit
                              </label>
                              <Select
                                value={unitInput}
                                onChange={(val) => setUnitInput(val as DisplayUnit)}
                                searchable={false}
                                minMenuWidth={100}
                                options={[
                                  { value: 'kg', label: 'kg' },
                                  { value: 'g', label: 'g' },
                                  { value: 'L', label: 'L' },
                                  { value: 'ml', label: 'ml' },
                                  { value: 'pcs', label: 'pcs' },
                                  { value: 'pack', label: 'pack' },
                                ]}
                                className="w-full px-2 py-1.5 rounded-xl bg-black/50 border border-white/10 text-xs text-white focus:outline-none focus:ring-1 focus:ring-sky-500/40"
                              />
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] text-sky-300 font-mono">
                              {liveRatePreview
                                ? `Normalized rate: ${liveRatePreview}`
                                : 'Add qty to calculate per-unit rate'}
                            </span>
                            <button
                              type="button"
                              onClick={handleLinkSubmit}
                              disabled={linking}
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold transition-colors disabled:opacity-50"
                            >
                              <Link2 className="w-3.5 h-3.5" />
                              {linking ? 'Linking...' : `Link to ${item.canonicalName}`}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Purchase History List */}
              <div className="space-y-2">
                {!onLinkTransaction && (
                  <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400">
                    Purchase History ({history.purchaseCount})
                  </h3>
                )}
                {history.points.length === 0 ? (
                  <p className="text-xs text-gray-500">
                    No priced purchase entries recorded yet for {item.canonicalName}.
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                    {[...history.points].reverse().map((pt, i) => (
                      <div
                        key={`${pt.ledgerId || pt.date}-${i}`}
                        className="flex items-center justify-between px-3 py-2 rounded-xl bg-black/30 border border-white/5 text-xs gap-2"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-gray-200 font-medium shrink-0">{pt.label}</span>
                            {pt.quantity !== undefined && (
                              <span className="text-gray-400 font-mono shrink-0">
                                {formatPantryQuantity(pt.quantity, pt.baseUnit)}
                              </span>
                            )}
                            {pt.rawText && (
                              <span className="text-[10px] text-gray-500 truncate">
                                {pt.rawText}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-2.5 shrink-0 font-mono">
                          <span className="text-sky-300">
                            ₹{Math.round(pt.normalizedPrice)}/{history.unitLabel}
                          </span>
                          {pt.totalPrice !== undefined && pt.totalPrice > 0 && (
                            <span className="text-gray-400">{fmtINR(pt.totalPrice)}</span>
                          )}
                          {onUnlinkLedgerEntry && pt.ledgerId && (
                            <button
                              type="button"
                              onClick={() => handleUnlink(pt.ledgerId)}
                              disabled={removingId === pt.ledgerId}
                              className="p-1 rounded-lg text-gray-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors disabled:opacity-40"
                              title="Remove from price history"
                              aria-label="Remove entry"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {!item.avgReorderDays && (
                  <p className="text-[10px] text-gray-500">
                    * Using default category shelf life until 2+ purchase dates are logged.
                  </p>
                )}
              </div>
            </>
          ) : (
            /* Household Overview Mode */
            <>
              <div className="rounded-2xl bg-gradient-to-br from-sky-500/15 to-emerald-500/10 border border-white/10 p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs text-gray-400">Tracked Grocery Spend (90d)</p>
                  <p className="text-2xl font-bold font-mono text-white mt-0.5">
                    {fmtINR(spendSummary.totalTrackedSpend)}
                  </p>
                </div>
                <BarChart3 className="w-8 h-8 text-sky-400/70" />
              </div>

              {/* Category Breakdown */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400">
                  By Pantry Category
                </h3>
                {spendSummary.categoryBreakdown.length === 0 ? (
                  <p className="text-xs text-gray-500">
                    No priced pantry purchases yet. Add prices via receipt import, manual add, or by linking a transaction inside any item.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {spendSummary.categoryBreakdown.map((row) => {
                      const meta = PANTRY_CATEGORY_META[row.category];
                      return (
                        <div key={row.category} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium text-white">
                              {row.label}{' '}
                              <span className="text-gray-500">({row.purchaseCount} buys)</span>
                            </span>
                            <span className="font-mono text-gray-300">
                              {row.totalSpent > 0 ? fmtINR(row.totalSpent) : '—'}
                              {row.sharePercent > 0 ? ` · ${row.sharePercent}%` : ''}
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-white/5 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${meta.dotClass}`}
                              style={{ width: `${Math.max(4, row.sharePercent)}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Rising Price Alerts */}
              {spendSummary.risingPrices.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-rose-400 inline-flex items-center gap-1.5">
                    <Flame className="w-3.5 h-3.5" /> Rising Unit Prices
                  </h3>
                  <div className="space-y-1.5">
                    {spendSummary.risingPrices.map((h) => (
                      <button
                        key={h.item.id}
                        type="button"
                        onClick={() => onSelectItem?.(h.item)}
                        className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 hover:bg-rose-500/15 transition-colors text-left"
                      >
                        <div>
                          <p className="text-xs font-semibold text-white">
                            {h.item.canonicalName}
                          </p>
                          <p className="text-[11px] text-gray-400 font-mono">
                            {formatUnitPriceLabel(
                              h.item.lastUnitPrice,
                              h.item.baseUnit,
                            ) || `₹${Math.round(h.latestPrice ?? 0)}/${h.unitLabel}`}
                          </p>
                        </div>
                        <span className="text-xs font-bold font-mono text-rose-300">
                          +{h.changePercent}%
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Frequent Staples & Learned Cadence */}
              {spendSummary.frequentStaples.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-sky-400 inline-flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5" /> Learned Reorder Cadence
                  </h3>
                  <div className="grid grid-cols-2 gap-2">
                    {spendSummary.frequentStaples.map((row) => (
                      <button
                        key={row.item.id}
                        type="button"
                        onClick={() => onSelectItem?.(row.item)}
                        className="p-3 rounded-xl bg-black/30 border border-white/5 hover:border-white/15 text-left transition-colors"
                      >
                        <p className="text-xs font-semibold text-white truncate">
                          {row.item.canonicalName}
                        </p>
                        <p className="text-[11px] text-gray-400 mt-0.5">
                          {row.avgReorderDays
                            ? `Every ~${row.avgReorderDays} days`
                            : `${row.purchaseCount} buys logged`}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
