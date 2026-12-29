import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { CategoryBreakdown } from '../../lib/analytics';
import { Filter, Check, X, ArrowRight, Grid } from 'lucide-react';
import { clsx } from 'clsx';
import { motion } from 'framer-motion';

interface TopCategoriesProps {
  categories: CategoryBreakdown[];
  loading?: boolean;
}

export default function TopCategories({ categories, loading }: TopCategoriesProps) {
  const [excludedIds, setExcludedIds] = useState<string[]>([]);
  const [showFilter, setShowFilter] = useState(false);
  const filterRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const saved = localStorage.getItem('top_categories_excluded');
    if (saved) {
      try {
        setExcludedIds(JSON.parse(saved));
      } catch {
        // ignore invalid saved filter
      }
    }
  }, []);

  const toggleCategory = (id: string) => {
    const newExcluded = excludedIds.includes(id)
      ? excludedIds.filter((exId) => exId !== id)
      : [...excludedIds, id];
    setExcludedIds(newExcluded);
    localStorage.setItem('top_categories_excluded', JSON.stringify(newExcluded));
  };

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (filterRef.current && !filterRef.current.contains(event.target as Node)) {
        setShowFilter(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  if (loading) {
    return (
      <div className="bg-[#1c1c1e]/80 backdrop-blur-xl p-5 rounded-3xl border border-white/5 shadow-2xl animate-pulse space-y-4">
        <div className="h-5 w-32 bg-white/10 rounded-lg" />
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="space-y-2">
            <div className="h-4 w-full bg-white/10 rounded-lg" />
            <div className="h-1.5 w-2/3 bg-white/5 rounded-full" />
          </div>
        ))}
      </div>
    );
  }

  const topCategories = categories
    .filter((c) => !excludedIds.includes(c.categoryId))
    .slice(0, 5);

  return (
    <div className="bg-[#1c1c1e]/80 backdrop-blur-xl p-5 rounded-3xl border border-white/5 shadow-2xl relative overflow-visible">
      <div className="flex justify-between items-center mb-4">
        <div className="flex items-center gap-2">
          <div className="p-1.5 bg-orange-500/15 rounded-xl">
            <Grid className="w-4 h-4 text-orange-400" />
          </div>
          <div>
            <h3 className="text-base font-bold text-white leading-tight">Top Spending</h3>
            <p className="text-[11px] text-gray-500">Last 30 days</p>
          </div>
        </div>

        <div className="relative" ref={filterRef}>
          <button
            onClick={() => setShowFilter(!showFilter)}
            title="Filter categories"
            className={clsx(
              'p-2 rounded-xl transition-all border',
              showFilter
                ? 'bg-white text-black border-white'
                : 'bg-white/5 text-gray-400 border-white/5 hover:bg-white/10 hover:text-white'
            )}
          >
            <Filter size={15} />
          </button>

          {showFilter && (
            <div className="absolute right-0 top-full mt-2 w-64 bg-[#1c1c1e] border border-white/10 rounded-2xl shadow-2xl z-50 overflow-hidden">
              <div className="p-3 border-b border-white/5 flex justify-between items-center bg-black/30">
                <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">
                  Show Categories
                </span>
                <button
                  onClick={() => setShowFilter(false)}
                  className="text-gray-400 hover:text-white"
                >
                  <X size={14} />
                </button>
              </div>
              <div className="max-h-60 overflow-y-auto p-1.5 space-y-0.5">
                {categories.map((cat) => (
                  <button
                    key={cat.categoryId}
                    onClick={() => toggleCategory(cat.categoryId)}
                    className="w-full flex items-center justify-between px-3 py-2 rounded-xl hover:bg-white/5 transition-colors"
                  >
                    <span
                      className={clsx(
                        'text-xs font-medium',
                        excludedIds.includes(cat.categoryId)
                          ? 'text-gray-500 line-through'
                          : 'text-white'
                      )}
                    >
                      {cat.categoryName}
                    </span>
                    <div
                      className={clsx(
                        'w-4 h-4 rounded-full border flex items-center justify-center transition-all',
                        excludedIds.includes(cat.categoryId)
                          ? 'border-gray-600'
                          : 'border-blue-500 bg-blue-500'
                      )}
                    >
                      {!excludedIds.includes(cat.categoryId) && (
                        <Check size={10} className="text-white" />
                      )}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {topCategories.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-8 text-gray-500 text-xs">
          No expense data in the last 30 days
        </div>
      ) : (
        <div className="space-y-3.5">
          {topCategories.map((cat, index) => (
            <div key={cat.categoryId} className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className="w-7 h-7 rounded-xl flex items-center justify-center text-[11px] font-bold text-white shrink-0"
                    style={{ backgroundColor: cat.color || '#4B5563' }}
                  >
                    {cat.categoryName[0]}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white truncate">
                      {cat.categoryName}
                    </div>
                    <div className="text-[10px] text-gray-500 font-mono">
                      {Math.round(cat.percentage)}% share
                    </div>
                  </div>
                </div>
                <div className="text-xs font-bold font-mono tabular-nums text-white shrink-0">
                  ₹{Math.round(cat.amount).toLocaleString('en-IN')}
                </div>
              </div>

              <div className="w-full bg-white/5 rounded-full h-1.5 overflow-hidden">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${Math.min(cat.percentage, 100)}%` }}
                  transition={{ duration: 0.7, delay: index * 0.06 }}
                  className="h-full rounded-full"
                  style={{ backgroundColor: cat.color || '#3b82f6' }}
                />
              </div>
            </div>
          ))}

          <Link
            href="/analytics"
            className="w-full py-2.5 mt-2 text-xs font-semibold text-gray-300 hover:text-white border border-white/10 rounded-2xl hover:bg-white/5 transition-all flex items-center justify-center gap-1.5"
          >
            Explore in Analytics <ArrowRight size={13} />
          </Link>
        </div>
      )}
    </div>
  );
}
