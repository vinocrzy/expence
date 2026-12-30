'use client';

import { useState, useMemo } from 'react';
import {
  Apple,
  BarChart3,
  Carrot,
  Drumstick,
  Edit2,
  Milk,
  Minus,
  Package,
  Plus,
  Receipt,
  Search,
  Settings2,
  ShoppingBasket,
  ShoppingCart,
  Sparkles,
  Trash2,
  TrendingUp,
  AlertTriangle,
  Clock,
  CheckCircle2,
  Wheat,
} from 'lucide-react';
import Navbar from '@/components/Navbar';
import NativeHeader from '@/components/dashboard/NativeHeader';
import AddPantryItemModal from '@/components/pantry/AddPantryItemModal';
import FreshnessCheckInBanner from '@/components/pantry/FreshnessCheckInBanner';
import ItemInsightsModal from '@/components/pantry/ItemInsightsModal';
import PantrySettingsModal from '@/components/pantry/PantrySettingsModal';
import ReceiptImportModal from '@/components/pantry/ReceiptImportModal';
import ReviewTransactionsModal from '@/components/pantry/ReviewTransactionsModal';
import ShoppingListModal from '@/components/pantry/ShoppingListModal';
import { useAccounts, useCategories, useCreditCards, useTransactions } from '@/hooks/useLocalData';
import { usePantry } from '@/hooks/usePantry';
import { useToast } from '@/context/ToastContext';
import {
  formatPantryQuantity,
  getFreshnessState,
  PANTRY_CATEGORIES,
  PANTRY_CATEGORY_META,
} from '@/lib/pantry-parser';
import type {
  PantryBaseUnit,
  PantryCategory,
  PantryItem,
  PantryStatus,
} from '@/lib/db-types';

const CATEGORY_ICONS: Record<PantryCategory, typeof Wheat> = {
  GROCERIES: Wheat,
  VEGETABLES: Carrot,
  FRUITS: Apple,
  NON_VEG: Drumstick,
  DAIRY: Milk,
  ESSENTIALS: Package,
};

function getAdjustStep(unit?: PantryBaseUnit): number {
  if (unit === 'g' || unit === 'ml') return 250;
  return 1;
}

const fmtINR = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

export default function PantryPage() {
  const { transactions } = useTransactions();
  const { categories } = useCategories();
  const { accounts } = useAccounts();
  const { creditCards } = useCreditCards();
  const { showToast } = useToast();
  const {
    items,
    ledger,
    settings,
    pendingScan,
    stats,
    checkInItems,
    shoppingList,
    spendSummary,
    loading,
    addOrMergeManualItem,
    updateItem,
    updateStatus,
    markStillHave,
    adjustQuantity,
    deleteItem,
    ingestTransaction,
    applyBatchAutoIngest,
    skipTransaction,
    linkTransactionToItem,
    unlinkLedgerEntry,
    updateSettings,
  } = usePantry(transactions, categories);

  const [activeCategory, setActiveCategory] = useState<PantryCategory | 'ALL'>('ALL');
  const [statusFilter, setStatusFilter] = useState<PantryStatus | 'ALL'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<PantryItem | undefined>(undefined);
  const [isReviewOpen, setIsReviewOpen] = useState(false);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [isShoppingOpen, setIsShoppingOpen] = useState(false);
  const [isInsightsOpen, setIsInsightsOpen] = useState(false);
  const [insightItem, setInsightItem] = useState<PantryItem | undefined>(undefined);
  const activeInsightItem = useMemo(
    () => (insightItem ? items.find((i) => i.id === insightItem.id) ?? insightItem : undefined),
    [insightItem, items],
  );
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items
      .filter((item) => {
        if (activeCategory !== 'ALL' && item.pantryCategory !== activeCategory) return false;
        if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
        if (q) {
          const matchName = item.canonicalName.toLowerCase().includes(q);
          const matchAlias = item.aliases.some((a) => a.toLowerCase().includes(q));
          if (!matchName && !matchAlias) return false;
        }
        return true;
      })
      .sort((a, b) => {
        // Show LOW first, then IN_STOCK, then OUT
        const order: Record<PantryStatus, number> = { LOW: 0, IN_STOCK: 1, OUT: 2 };
        if (order[a.status] !== order[b.status]) return order[a.status] - order[b.status];
        return a.canonicalName.localeCompare(b.canonicalName);
      });
  }, [items, activeCategory, statusFilter, searchQuery]);

  const categoryCounts = useMemo(() => {
    const map: Record<string, number> = { ALL: items.length };
    for (const cat of PANTRY_CATEGORIES) map[cat] = 0;
    for (const item of items) {
      map[item.pantryCategory] = (map[item.pantryCategory] ?? 0) + 1;
    }
    return map;
  }, [items]);

  const handleSaveItem = async (payload: {
    id?: string;
    canonicalName: string;
    pantryCategory: PantryCategory;
    quantity?: number;
    baseUnit?: PantryBaseUnit;
    status: PantryStatus;
    isStaple: boolean;
    notes?: string;
    lastTotalPrice?: number;
  }) => {
    if (payload.id) {
      await updateItem(payload.id, {
        canonicalName: payload.canonicalName,
        pantryCategory: payload.pantryCategory,
        quantity: payload.quantity,
        baseUnit: payload.baseUnit,
        status: payload.status,
        isStaple: payload.isStaple,
        notes: payload.notes,
        lastTotalPrice: payload.lastTotalPrice,
      });
      showToast(`Updated ${payload.canonicalName}`, 'success');
    } else {
      await addOrMergeManualItem({
        canonicalName: payload.canonicalName,
        pantryCategory: payload.pantryCategory,
        quantity: payload.quantity,
        baseUnit: payload.baseUnit,
        status: payload.status,
        isStaple: payload.isStaple,
        notes: payload.notes,
        lastTotalPrice: payload.lastTotalPrice,
      });
      showToast(`Added ${payload.canonicalName} to pantry`, 'success');
    }
  };

  const handleBatchAutoIngest = async () => {
    const result = await applyBatchAutoIngest();
    if (result.transactionsProcessed > 0) {
      showToast(
        `Added ${result.itemsTouched} items from ${result.transactionsProcessed} transactions`,
        'success',
      );
    }
    return result;
  };

  const handleDelete = async (item: PantryItem) => {
    await deleteItem(item.id);
    showToast(`Removed ${item.canonicalName}`, 'info');
  };

  return (
    <div className="min-h-screen bg-black text-white pb-28 md:pb-12">
      <Navbar />

      <main className="max-w-7xl mx-auto px-4 md:px-6 pt-2 md:pt-5 space-y-6">
        <NativeHeader title="Virtual Pantry" backUrl="/dashboard" />
        {/* Desktop Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="hidden md:flex items-center gap-2.5 text-3xl font-bold tracking-tight">
              <span className="w-10 h-10 rounded-2xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center">
                <ShoppingBasket className="w-5 h-5" />
              </span>
              Virtual Pantry
            </h1>
            <p className="text-sm text-gray-400 md:mt-1">
              Automatically track groceries, veggies, fruits &amp; essentials from your recorded expenses.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => setIsReviewOpen(true)}
              className={`inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-sm font-semibold border transition-all ${
                stats.pendingReview > 0
                  ? 'bg-amber-500/15 text-amber-300 border-amber-500/30 hover:bg-amber-500/25'
                  : 'bg-white/5 text-gray-300 border-white/10 hover:bg-white/10'
              }`}
            >
              <Sparkles className="w-4 h-4" />
              Scan &amp; Review
              {stats.pendingReview > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-black text-[11px] font-bold leading-none">
                  {stats.pendingReview}
                </span>
              )}
            </button>

            <button
              onClick={() => setIsShoppingOpen(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-200 text-sm font-semibold transition-all"
            >
              <ShoppingCart className="w-4 h-4 text-amber-400" />
              To Buy
              {shoppingList.items.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[11px] font-bold leading-none">
                  {shoppingList.items.length}
                </span>
              )}
            </button>

            <button
              onClick={() => {
                setInsightItem(undefined);
                setIsInsightsOpen(true);
              }}
              className="p-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-sky-300 hover:text-sky-200 transition-colors"
              title="Price & spend insights"
              aria-label="Price & spend insights"
            >
              <BarChart3 className="w-4 h-4" />
            </button>

            <button
              onClick={() => setIsImportOpen(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-purple-500/15 hover:bg-purple-500/25 border border-purple-500/30 text-purple-200 text-sm font-semibold transition-all"
            >
              <Receipt className="w-4 h-4" />
              Import Bill
            </button>

            <button
              onClick={() => setIsSettingsOpen(true)}
              className="p-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 hover:text-white transition-colors"
              title="Pantry settings"
              aria-label="Pantry settings"
            >
              <Settings2 className="w-4 h-4" />
            </button>

            <button
              onClick={() => {
                setEditingItem(undefined);
                setIsAddOpen(true);
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold shadow-lg shadow-emerald-900/30 transition-all"
            >
              <Plus className="w-4 h-4" /> Add Item
            </button>
          </div>
        </div>

        {/* Pending Review Banner */}
        {stats.pendingReview > 0 && (
          <div className="rounded-2xl bg-gradient-to-r from-amber-500/15 via-emerald-500/10 to-transparent border border-amber-500/25 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-300 flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div>
                <p className="text-sm font-semibold text-white">
                  {stats.pendingReview} grocery transaction{stats.pendingReview === 1 ? '' : 's'} ready to stock
                </p>
                <p className="text-xs text-gray-400">
                  {stats.autoReadyCount > 0
                    ? `${stats.autoReadyCount} parsed automatically with items & quantities`
                    : `${stats.needsReviewCount} waiting for quick-pick confirmation`}
                  {stats.autoReadyCount > 0 && stats.needsReviewCount > 0
                    ? ` · ${stats.needsReviewCount} need item details`
                    : ''}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {stats.autoReadyCount > 0 && (
                <button
                  onClick={handleBatchAutoIngest}
                  className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors"
                >
                  Auto-Add {stats.autoReadyCount}
                </button>
              )}
              <button
                onClick={() => setIsReviewOpen(true)}
                className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-semibold transition-colors"
              >
                Review
              </button>
            </div>
          </div>
        )}

        {/* Smart Freshness Check-In Nudges */}
        <FreshnessCheckInBanner
          candidates={checkInItems}
          onStillHave={async (id) => {
            await markStillHave(id);
            showToast('Got it — we will check back later', 'info');
          }}
          onUpdateStatus={async (id, status) => {
            await updateStatus(id, status);
            showToast(
              status === 'OUT' ? 'Added to your To Buy list' : 'Marked as running low',
              status === 'OUT' ? 'warning' : 'info',
            );
          }}
        />

        {/* Summary KPI Row */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="glass-panel rounded-2xl p-4 border border-white/10">
            <div className="flex items-center justify-between text-xs text-gray-400 mb-1">
              <span>In Stock</span>
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            </div>
            <p className="text-2xl font-bold text-white">{stats.inStock}</p>
            <p className="text-[11px] text-gray-500 mt-0.5">of {stats.total} tracked items</p>
          </div>

          <div className="glass-panel rounded-2xl p-4 border border-white/10">
            <div className="flex items-center justify-between text-xs text-gray-400 mb-1">
              <span>Running Low</span>
              <AlertTriangle className="w-4 h-4 text-amber-400" />
            </div>
            <p className="text-2xl font-bold text-amber-300">{stats.low}</p>
            <p className="text-[11px] text-gray-500 mt-0.5">plan to restock soon</p>
          </div>

          <div className="glass-panel rounded-2xl p-4 border border-white/10">
            <div className="flex items-center justify-between text-xs text-gray-400 mb-1">
              <span>Out of Stock</span>
              <ShoppingBasket className="w-4 h-4 text-rose-400" />
            </div>
            <p className="text-2xl font-bold text-rose-300">{stats.out}</p>
            <p className="text-[11px] text-gray-500 mt-0.5">ready for next grocery run</p>
          </div>

          <div className="glass-panel rounded-2xl p-4 border border-white/10">
            <div className="flex items-center justify-between text-xs text-gray-400 mb-1">
              <span>Check Freshness</span>
              <Clock className="w-4 h-4 text-sky-400" />
            </div>
            <p className="text-2xl font-bold text-sky-300">{stats.checkSoon}</p>
            <p className="text-[11px] text-gray-500 mt-0.5">approaching typical shelf life</p>
          </div>
        </div>

        {/* Category Tabs + Search + Status Filter */}
        <div className="space-y-3">
          <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
            <button
              onClick={() => setActiveCategory('ALL')}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap border transition-all shrink-0 ${
                activeCategory === 'ALL'
                  ? 'bg-white text-black border-white'
                  : 'bg-white/5 text-gray-400 border-white/10 hover:text-white'
              }`}
            >
              All ({categoryCounts.ALL})
            </button>

            {PANTRY_CATEGORIES.map((catId) => {
              const meta = PANTRY_CATEGORY_META[catId];
              const Icon = CATEGORY_ICONS[catId];
              const active = activeCategory === catId;
              return (
                <button
                  key={catId}
                  onClick={() => setActiveCategory(catId)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap border transition-all shrink-0 ${
                    active
                      ? meta.badgeClass
                      : 'bg-white/5 text-gray-400 border-white/10 hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {meta.shortLabel} ({categoryCounts[catId] ?? 0})
                </button>
              );
            })}
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-gray-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search items or aliases (e.g. tamatar, atta, milk)..."
                className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#1c1c1e] border border-white/10 text-sm text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
              />
            </div>

            <div className="flex items-center gap-1.5 bg-[#1c1c1e] border border-white/10 rounded-xl p-1 shrink-0">
              {(['ALL', 'IN_STOCK', 'LOW', 'OUT'] as const).map((s) => (
                <button
                  key={s}
                  onClick={() => setStatusFilter(s)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                    statusFilter === s
                      ? 'bg-white/15 text-white'
                      : 'text-gray-400 hover:text-white'
                  }`}
                >
                  {s === 'ALL'
                    ? 'All'
                    : s === 'IN_STOCK'
                    ? 'In Stock'
                    : s === 'LOW'
                    ? 'Low'
                    : 'Out'}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Inventory Grid */}
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <div
                key={n}
                className="h-36 rounded-2xl bg-white/5 border border-white/5 animate-pulse"
              />
            ))}
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="glass-panel rounded-3xl border border-white/10 p-10 text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-emerald-500/10 text-emerald-400 flex items-center justify-center mx-auto">
              <ShoppingBasket className="w-7 h-7" />
            </div>
            <div className="max-w-md mx-auto space-y-1.5">
              <h3 className="text-lg font-bold text-white">
                {items.length === 0 ? 'Your virtual pantry is empty' : 'No matching items'}
              </h3>
              <p className="text-sm text-gray-400">
                {items.length === 0
                  ? 'Scan your recorded grocery expenses from the last ' +
                    settings.lookbackDays +
                    ' days or add your first staple item manually.'
                  : 'Try switching category tabs, status filters, or your search query.'}
              </p>
            </div>
            <div className="flex items-center justify-center gap-3 flex-wrap">
              <button
                onClick={() => setIsReviewOpen(true)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/30 text-amber-200 text-sm font-semibold transition-all"
              >
                <Sparkles className="w-4 h-4" />
                Scan Transactions{stats.pendingReview > 0 ? ` (${stats.pendingReview})` : ''}
              </button>
              <button
                onClick={() => {
                  setEditingItem(undefined);
                  setIsAddOpen(true);
                }}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold transition-all"
              >
                <Plus className="w-4 h-4" /> Add Item Manually
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredItems.map((item) => {
              const meta = PANTRY_CATEGORY_META[item.pantryCategory];
              const Icon = CATEGORY_ICONS[item.pantryCategory];
              const qtyDisplay = formatPantryQuantity(item.quantity, item.baseUnit);
              const freshness = getFreshnessState(item);
              const step = getAdjustStep(item.baseUnit);

              return (
                <div
                  key={item.id}
                  className="glass-panel rounded-2xl border border-white/10 p-4 flex flex-col justify-between gap-3 hover:border-white/20 transition-all"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-3 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${meta.badgeClass}`}
                      >
                        <Icon className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-white truncate">
                          {item.canonicalName}
                        </h3>
                        <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                          <span className="text-[11px] text-gray-400">{meta.shortLabel}</span>
                          {item.isStaple && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/5 text-gray-300 font-medium">
                              Staple
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => {
                          setInsightItem(item);
                          setIsInsightsOpen(true);
                        }}
                        className="p-1.5 rounded-lg text-gray-500 hover:text-sky-400 hover:bg-sky-500/10 transition-colors"
                        title="Price trend & purchase history"
                        aria-label={`Insights for ${item.canonicalName}`}
                      >
                        <TrendingUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => {
                          setEditingItem(item);
                          setIsAddOpen(true);
                        }}
                        className="p-1.5 rounded-lg text-gray-500 hover:text-white hover:bg-white/10 transition-colors"
                        aria-label={`Edit ${item.canonicalName}`}
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => handleDelete(item)}
                        className="p-1.5 rounded-lg text-gray-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                        aria-label={`Delete ${item.canonicalName}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Quantity + Freshness Row */}
                  <div className="flex items-center justify-between gap-2 bg-black/30 border border-white/5 rounded-xl px-3 py-2">
                    <div className="min-w-0">
                      {qtyDisplay ? (
                        <p className="text-base font-bold font-mono text-white">{qtyDisplay}</p>
                      ) : (
                        <p className="text-xs text-gray-500 italic">Qty not recorded</p>
                      )}
                      <div className="flex items-center gap-2 text-[10px] mt-0.5">
                        {freshness.daysSince !== null && (
                          <span
                            className={
                              freshness.state === 'LIKELY_OUT' && item.status !== 'OUT'
                                ? 'text-rose-400 font-medium'
                                : freshness.state === 'CHECK_SOON'
                                ? 'text-amber-400 font-medium'
                                : 'text-gray-500'
                            }
                          >
                            {freshness.daysSince === 0
                              ? 'Bought today'
                              : `Bought ${freshness.daysSince}d ago`}
                          </span>
                        )}
                        {item.lastTotalPrice !== undefined && item.lastTotalPrice > 0 && (
                          <span className="text-gray-500 font-mono">
                            {fmtINR(item.lastTotalPrice)}
                          </span>
                        )}
                      </div>
                    </div>

                    {item.quantity !== undefined && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          onClick={() => adjustQuantity(item.id, -step)}
                          className="w-7 h-7 rounded-lg bg-white/5 hover:bg-white/15 flex items-center justify-center text-gray-300 transition-colors"
                          title={`Decrease by ${formatPantryQuantity(step, item.baseUnit)}`}
                          aria-label={`Decrease ${item.canonicalName}`}
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => adjustQuantity(item.id, step)}
                          className="w-7 h-7 rounded-lg bg-white/5 hover:bg-white/15 flex items-center justify-center text-gray-300 transition-colors"
                          title={`Increase by ${formatPantryQuantity(step, item.baseUnit)}`}
                          aria-label={`Increase ${item.canonicalName}`}
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Quick Status Toggles */}
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        {
                          value: 'IN_STOCK',
                          label: 'In Stock',
                          active: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
                        },
                        {
                          value: 'LOW',
                          label: 'Low',
                          active: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
                        },
                        {
                          value: 'OUT',
                          label: 'Out',
                          active: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
                        },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.value}
                        onClick={() => updateStatus(item.id, opt.value)}
                        className={`py-1.5 rounded-lg text-[11px] font-semibold border transition-all ${
                          item.status === opt.value
                            ? opt.active
                            : 'bg-white/5 text-gray-500 border-transparent hover:text-gray-300'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      <AddPantryItemModal
        isOpen={isAddOpen}
        onClose={() => {
          setIsAddOpen(false);
          setEditingItem(undefined);
        }}
        initialItem={editingItem}
        defaultCategory={activeCategory === 'ALL' ? 'GROCERIES' : activeCategory}
        onSave={handleSaveItem}
      />

      <ReviewTransactionsModal
        isOpen={isReviewOpen}
        onClose={() => setIsReviewOpen(false)}
        pendingScan={pendingScan}
        existingItems={items}
        onBatchAutoIngest={handleBatchAutoIngest}
        onIngestTransaction={ingestTransaction}
        onSkipTransaction={skipTransaction}
      />

      <ReceiptImportModal
        isOpen={isImportOpen}
        onClose={() => setIsImportOpen(false)}
        categories={categories}
        accounts={accounts}
        creditCards={creditCards}
        onImported={({ itemCount, recordedExpense }) => {
          showToast(
            recordedExpense
              ? `Stocked ${itemCount} items & recorded expense`
              : `Stocked ${itemCount} items from bill`,
            'success',
          );
        }}
      />

      <ShoppingListModal
        isOpen={isShoppingOpen}
        onClose={() => setIsShoppingOpen(false)}
        shoppingList={shoppingList}
        categories={categories}
        accounts={accounts}
        creditCards={creditCards}
        onCompleted={({ itemCount, loggedExpense }) => {
          showToast(
            loggedExpense
              ? `Restocked ${itemCount} items & logged expense`
              : `Restocked ${itemCount} items`,
            'success',
          );
        }}
      />

      <ItemInsightsModal
        isOpen={isInsightsOpen}
        onClose={() => {
          setIsInsightsOpen(false);
          setInsightItem(undefined);
        }}
        item={activeInsightItem}
        ledger={ledger}
        spendSummary={spendSummary}
        transactions={transactions}
        categories={categories}
        onSelectItem={(selected) => setInsightItem(selected)}
        onLinkTransaction={async (input) => {
          await linkTransactionToItem(input);
          showToast('Transaction linked to price chart', 'success');
        }}
        onUnlinkLedgerEntry={async (ledgerId) => {
          await unlinkLedgerEntry(ledgerId);
          showToast('Removed entry from price history', 'info');
        }}
      />

      <PantrySettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        categories={categories}
        settings={settings}
        onSave={async (patch) => {
          await updateSettings(patch);
          showToast('Pantry preferences saved', 'success');
        }}
      />
    </div>
  );
}
