'use client';

import Link from 'next/link';
import {
  ArrowRight,
  Clock,
  ShoppingBasket,
  ShoppingCart,
  Sparkles,
} from 'lucide-react';
import { usePantry } from '@/hooks/usePantry';
import { PANTRY_CATEGORY_META } from '@/lib/pantry-parser';
import type { Category, Transaction } from '@/lib/db-types';

interface PantryWidgetProps {
  transactions: Transaction[];
  categories: Category[];
}

const fmtINR = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

export default function PantryWidget({ transactions, categories }: PantryWidgetProps) {
  const { items, stats, shoppingList, checkInItems, loading } = usePantry(
    transactions,
    categories,
  );

  if (loading) {
    return (
      <div className="bg-[#1c1c1e]/80 backdrop-blur-xl p-5 rounded-3xl border border-white/5 animate-pulse space-y-3">
        <div className="h-5 w-32 bg-white/10 rounded-full" />
        <div className="grid grid-cols-3 gap-2">
          <div className="h-12 bg-white/5 rounded-2xl" />
          <div className="h-12 bg-white/5 rounded-2xl" />
          <div className="h-12 bg-white/5 rounded-2xl" />
        </div>
      </div>
    );
  }

  // Minimal 1-line CTA when pantry is empty and nothing is queued for review
  if (items.length === 0 && stats.pendingReview === 0) {
    return (
      <Link
        href="/pantry"
        className="flex items-center justify-between gap-3 bg-[#1c1c1e]/80 hover:bg-[#1c1c1e] backdrop-blur-xl p-4 rounded-3xl border border-white/5 transition-all active:scale-[0.99] group"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-teal-500/15 text-teal-400 flex items-center justify-center shrink-0">
            <ShoppingBasket className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold text-white">Virtual Pantry</p>
            <p className="text-[11px] text-gray-500 truncate">
              Track groceries &amp; kitchen essentials
            </p>
          </div>
        </div>
        <ArrowRight className="w-4 h-4 text-gray-400 group-hover:text-teal-400 group-hover:translate-x-0.5 transition-all shrink-0" />
      </Link>
    );
  }

  const topToBuy = shoppingList.items.slice(0, 3);
  const topCheckIn = checkInItems.slice(0, 2);

  return (
    <div className="bg-[#1c1c1e]/80 backdrop-blur-xl p-5 rounded-3xl border border-white/5 shadow-2xl space-y-3.5 relative overflow-hidden">
      <div className="absolute -top-12 -right-12 w-32 h-32 bg-teal-500/10 rounded-full blur-2xl pointer-events-none" />

      {/* Header */}
      <div className="relative z-10 flex items-center justify-between gap-2">
        <h3 className="font-bold text-white text-base flex items-center gap-2">
          <ShoppingBasket className="w-4 h-4 text-teal-400" />
          Virtual Pantry
        </h3>
        <Link
          href="/pantry"
          className="text-xs font-semibold text-teal-400 hover:text-teal-300 inline-flex items-center gap-1 transition-colors"
        >
          Open <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>

      {/* 3-Chip Status Summary */}
      <div className="relative z-10 grid grid-cols-3 gap-2">
        <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/15 px-3 py-2 text-center">
          <p className="text-base font-bold font-mono tabular-nums text-emerald-300">
            {stats.inStock}
          </p>
          <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-400/80">
            In Stock
          </p>
        </div>
        <div className="rounded-2xl bg-amber-500/10 border border-amber-500/15 px-3 py-2 text-center">
          <p className="text-base font-bold font-mono tabular-nums text-amber-300">
            {stats.low}
          </p>
          <p className="text-[10px] font-semibold uppercase tracking-wide text-amber-400/80">
            Low
          </p>
        </div>
        <div className="rounded-2xl bg-rose-500/10 border border-rose-500/15 px-3 py-2 text-center">
          <p className="text-base font-bold font-mono tabular-nums text-rose-300">
            {stats.out}
          </p>
          <p className="text-[10px] font-semibold uppercase tracking-wide text-rose-400/80">
            Out
          </p>
        </div>
      </div>

      {/* Pending Review Action Banner */}
      {stats.pendingReview > 0 && (
        <Link
          href="/pantry"
          className="relative z-10 flex items-center justify-between gap-2 px-3 py-2.5 rounded-2xl bg-amber-500/10 hover:bg-amber-500/15 border border-amber-500/20 transition-colors"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0" />
            <span className="text-xs font-medium text-amber-200 truncate">
              {stats.pendingReview} grocery bill{stats.pendingReview === 1 ? '' : 's'} ready to stock
            </span>
          </div>
          <ArrowRight className="w-3.5 h-3.5 text-amber-300 shrink-0" />
        </Link>
      )}

      {/* Top To Buy Preview */}
      {topToBuy.length > 0 ? (
        <div className="relative z-10 space-y-2 pt-0.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="inline-flex items-center gap-1 font-bold uppercase tracking-wider text-gray-400">
              <ShoppingCart className="w-3 h-3 text-amber-400" />
              To Buy ({shoppingList.items.length})
            </span>
            {shoppingList.estimatedTotal > 0 && (
              <span className="font-mono text-gray-400">
                ~{fmtINR(shoppingList.estimatedTotal)}
              </span>
            )}
          </div>
          <div className="divide-y divide-white/5">
            {topToBuy.map((entry) => {
              const catMeta = PANTRY_CATEGORY_META[entry.item.pantryCategory];
              const badge =
                entry.reason === 'OUT_OF_STOCK'
                  ? 'bg-rose-500/15 text-rose-300'
                  : entry.reason === 'RUNNING_LOW'
                  ? 'bg-amber-500/15 text-amber-300'
                  : 'bg-sky-500/15 text-sky-300';
              const label =
                entry.reason === 'OUT_OF_STOCK'
                  ? 'Out'
                  : entry.reason === 'RUNNING_LOW'
                  ? 'Low'
                  : 'Due';
              return (
                <div
                  key={entry.item.id}
                  className="flex items-center justify-between gap-2 py-2 first:pt-0.5 last:pb-0"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${catMeta.dotClass}`} />
                    <span className="text-xs font-medium text-white truncate">
                      {entry.item.canonicalName}
                    </span>
                  </div>
                  <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold shrink-0 ${badge}`}>
                    {label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        topCheckIn.length > 0 && (
          <div className="relative z-10 space-y-1.5 pt-0.5">
            <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-sky-400">
              <Clock className="w-3 h-3" />
              Check Freshness
            </span>
            <div className="divide-y divide-white/5">
              {topCheckIn.map((c) => (
                <div
                  key={c.item.id}
                  className="flex items-center justify-between gap-2 py-1.5 first:pt-0.5 last:pb-0 text-xs"
                >
                  <span className="font-medium text-white truncate">
                    {c.item.canonicalName}
                  </span>
                  <span className="text-[11px] text-gray-400 shrink-0">
                    {c.daysSince}d ago
                  </span>
                </div>
              ))}
            </div>
          </div>
        )
      )}
    </div>
  );
}
