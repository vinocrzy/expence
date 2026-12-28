'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { PieChart as PieIcon, BarChart3, ArrowUpRight } from 'lucide-react';
import { format } from 'date-fns';
import { clsx } from 'clsx';
import type { Transaction, Category } from '@/lib/db-types';

const FALLBACK_COLORS = [
  '#8b5cf6',
  '#ec4899',
  '#3b82f6',
  '#10b981',
  '#f59e0b',
  '#ef4444',
  '#6366f1',
  '#14b8a6',
  '#f97316',
  '#06b6d4',
];

interface MonthlyCategoryExpenseChartProps {
  transactions: Transaction[];
  categories: Category[];
  loading?: boolean;
}

interface CategoryChartItem {
  [key: string]: string | number;
  categoryId: string;
  name: string;
  amount: number;
  percentage: number;
  count: number;
  color: string;
}

function isInMonth(dateStr: string, targetYear: number, targetMonth: number): boolean {
  if (!dateStr) return false;
  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (dateOnlyMatch) {
    return (
      Number(dateOnlyMatch[1]) === targetYear &&
      Number(dateOnlyMatch[2]) - 1 === targetMonth
    );
  }
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return false;
  return d.getFullYear() === targetYear && d.getMonth() === targetMonth;
}

function formatCompactCurrency(value: number): string {
  if (value >= 100000) {
    const lakhs = value / 100000;
    return `₹${lakhs % 1 === 0 ? lakhs.toFixed(0) : lakhs.toFixed(1)}L`;
  }
  if (value >= 1000) {
    const thousands = value / 1000;
    return `₹${thousands % 1 === 0 ? thousands.toFixed(0) : thousands.toFixed(1)}k`;
  }
  return `₹${Math.round(value).toLocaleString('en-IN')}`;
}

export default function MonthlyCategoryExpenseChart({
  transactions,
  categories,
  loading,
}: MonthlyCategoryExpenseChartProps) {
  const [chartType, setChartType] = useState<'donut' | 'bar'>('donut');
  const [activeCategoryId, setActiveCategoryId] = useState<string | null>(null);

  const now = useMemo(() => new Date(), []);
  const monthLabel = format(now, 'MMMM yyyy');

  const { chartData, totalExpense } = useMemo(() => {
    const year = now.getFullYear();
    const month = now.getMonth();
    const categoryLookup = new Map(categories.map((c) => [c.id, c]));
    const totals = new Map<string, { amount: number; count: number }>();

    const addEntry = (rawCatId: string | undefined, amount: number) => {
      if (!amount || amount <= 0) return;
      const categoryId = rawCatId || 'uncategorized';
      const category = categoryLookup.get(categoryId);

      // Exclude Investment, Debt, and unaccountable categories from expense breakdown
      if (category && (category.type === 'INVESTMENT' || category.type === 'DEBT' || category.isUnaccountable)) {
        return;
      }

      const existing = totals.get(categoryId);
      if (existing) {
        existing.amount += amount;
        existing.count += 1;
      } else {
        totals.set(categoryId, { amount, count: 1 });
      }
    };

    transactions.forEach((tx) => {
      if (tx.type !== 'EXPENSE') return;
      if (!isInMonth(tx.date, year, month)) return;

      if (tx.isSplit && tx.splits && tx.splits.length > 0) {
        tx.splits.forEach((split) => {
          addEntry(split.categoryId, split.amount);
        });
      } else {
        addEntry(tx.categoryId, tx.amount);
      }
    });

    const total = Array.from(totals.values()).reduce((sum, item) => sum + item.amount, 0);

    const items: CategoryChartItem[] = Array.from(totals.entries())
      .map(([categoryId, data]) => {
        const category = categoryLookup.get(categoryId);
        return {
          categoryId,
          name:
            category?.name ||
            (categoryId === 'uncategorized' ? 'Uncategorized' : 'Unknown'),
          amount: data.amount,
          percentage: total > 0 ? (data.amount / total) * 100 : 0,
          count: data.count,
          color: category?.color || '',
        };
      })
      .sort((a, b) => b.amount - a.amount)
      .map((item, idx) => ({
        ...item,
        color: item.color || FALLBACK_COLORS[idx % FALLBACK_COLORS.length],
      }));

    return { chartData: items, totalExpense: total };
  }, [transactions, categories, now]);

  const activeItem = useMemo(
    () => chartData.find((item) => item.categoryId === activeCategoryId) || null,
    [chartData, activeCategoryId]
  );

  const CustomTooltip = ({ active, payload }: any) => {
    if (!active || !payload || !payload.length) return null;
    const item = payload[0].payload as CategoryChartItem;
    return (
      <div className="bg-[#1c1c1e]/95 backdrop-blur-md border border-white/10 p-3 rounded-2xl shadow-2xl min-w-[160px]">
        <div className="flex items-center gap-2 mb-1.5">
          <span
            className="w-2.5 h-2.5 rounded-full shrink-0"
            style={{ backgroundColor: item.color }}
          />
          <span className="text-xs font-semibold text-white truncate">{item.name}</span>
        </div>
        <div className="text-sm font-bold text-white tabular-nums">
          ₹{Math.round(item.amount).toLocaleString('en-IN')}
        </div>
        <div className="text-[11px] text-gray-400 mt-0.5 tabular-nums">
          {item.percentage.toFixed(1)}% · {item.count} {item.count === 1 ? 'expense' : 'expenses'}
        </div>
      </div>
    );
  };

  if (loading) {
    return (
      <div className="bg-[#1c1c1e]/80 backdrop-blur-xl p-6 rounded-3xl border border-white/5 shadow-2xl relative overflow-hidden animate-pulse">
        <div className="flex items-center justify-between mb-6">
          <div className="space-y-2">
            <div className="h-6 w-48 bg-white/10 rounded-lg" />
            <div className="h-4 w-32 bg-white/10 rounded-lg" />
          </div>
          <div className="h-9 w-24 bg-white/10 rounded-xl" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
          <div className="flex justify-center py-4">
            <div className="w-48 h-48 rounded-full border-[22px] border-white/5" />
          </div>
          <div className="space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="space-y-1.5">
                <div className="flex justify-between">
                  <div className="h-4 w-28 bg-white/10 rounded" />
                  <div className="h-4 w-16 bg-white/10 rounded" />
                </div>
                <div className="h-1.5 w-full bg-white/5 rounded-full" />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  const barChartHeight = Math.max(240, chartData.length * 44 + 24);

  return (
    <div className="bg-[#1c1c1e]/80 backdrop-blur-xl p-6 rounded-3xl border border-white/5 shadow-2xl relative overflow-hidden">
      {/* Subtle Ambient Glow */}
      <div className="absolute -bottom-24 -left-24 w-56 h-56 bg-pink-500/10 rounded-full blur-3xl pointer-events-none" />

      {/* Header */}
      <div className="flex flex-wrap items-start sm:items-center justify-between gap-3 mb-6 relative z-10">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-pink-500/10 rounded-xl border border-pink-500/15 text-pink-400">
            <PieIcon className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-white leading-tight">
              Category Expenses
            </h3>
            <p className="text-xs text-gray-400 font-medium mt-0.5">
              Spending breakdown for {monthLabel}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Chart View Switcher */}
          <div className="flex items-center bg-black/40 p-1 rounded-xl border border-white/5">
            <button
              type="button"
              onClick={() => setChartType('donut')}
              aria-label="Donut chart view"
              className={clsx(
                'flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer',
                chartType === 'donut'
                  ? 'bg-white/15 text-white shadow-sm'
                  : 'text-gray-400 hover:text-gray-200'
              )}
            >
              <PieIcon className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Donut</span>
            </button>
            <button
              type="button"
              onClick={() => setChartType('bar')}
              aria-label="Bar chart view"
              className={clsx(
                'flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer',
                chartType === 'bar'
                  ? 'bg-white/15 text-white shadow-sm'
                  : 'text-gray-400 hover:text-gray-200'
              )}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Bar</span>
            </button>
          </div>

          <Link
            href="/analytics"
            className="text-xs font-semibold text-gray-400 hover:text-white bg-white/5 hover:bg-white/10 border border-white/5 px-3 py-2 rounded-xl transition-colors flex items-center gap-1"
          >
            Details <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      {/* Empty State */}
      {chartData.length === 0 ? (
        <div className="relative z-10 flex flex-col items-center justify-center py-12 text-center">
          <div className="w-12 h-12 rounded-2xl bg-white/5 flex items-center justify-center mb-3 text-gray-500">
            <PieIcon className="w-6 h-6" />
          </div>
          <p className="text-sm font-medium text-gray-300">
            No expenses recorded for {monthLabel}
          </p>
          <p className="text-xs text-gray-500 mt-1">
            Add an expense to see your category-wise breakdown here.
          </p>
        </div>
      ) : chartType === 'donut' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center relative z-10">
          {/* Donut Chart */}
          <div className="relative h-[240px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={chartData}
                  dataKey="amount"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius="62%"
                  outerRadius="88%"
                  paddingAngle={chartData.length > 1 ? 3 : 0}
                  cornerRadius={5}
                  stroke="none"
                  onMouseEnter={(_, index) => {
                    const hovered = chartData[index];
                    if (hovered) setActiveCategoryId(hovered.categoryId);
                  }}
                  onMouseLeave={() => setActiveCategoryId(null)}
                >
                  {chartData.map((entry) => (
                    <Cell
                      key={entry.categoryId}
                      fill={entry.color}
                      fillOpacity={
                        activeCategoryId && activeCategoryId !== entry.categoryId
                          ? 0.25
                          : 1
                      }
                      style={{ outline: 'none', transition: 'fill-opacity 200ms ease' }}
                    />
                  ))}
                </Pie>
                <Tooltip content={<CustomTooltip />} />
              </PieChart>
            </ResponsiveContainer>

            {/* Center Summary Overlay */}
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-10">
              {activeItem ? (
                <>
                  <span
                    className="text-[11px] font-semibold truncate max-w-[120px]"
                    style={{ color: activeItem.color }}
                  >
                    {activeItem.name}
                  </span>
                  <span className="text-xl font-bold text-white tabular-nums leading-tight mt-0.5">
                    ₹{Math.round(activeItem.amount).toLocaleString('en-IN')}
                  </span>
                  <span className="text-[11px] text-gray-400 tabular-nums mt-0.5">
                    {activeItem.percentage.toFixed(1)}%
                  </span>
                </>
              ) : (
                <>
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">
                    Total Spent
                  </span>
                  <span className="text-xl font-bold text-white tabular-nums leading-tight mt-0.5">
                    ₹{Math.round(totalExpense).toLocaleString('en-IN')}
                  </span>
                  <span className="text-[11px] text-gray-500 mt-0.5">
                    {chartData.length} {chartData.length === 1 ? 'category' : 'categories'}
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Category Breakdown List */}
          <div className="space-y-3 max-h-[260px] overflow-y-auto pr-1">
            {chartData.map((item) => {
              const isHighlighted = activeCategoryId === item.categoryId;
              const isDimmed = activeCategoryId !== null && !isHighlighted;
              return (
                <div
                  key={item.categoryId}
                  onMouseEnter={() => setActiveCategoryId(item.categoryId)}
                  onMouseLeave={() => setActiveCategoryId(null)}
                  className={clsx(
                    'rounded-2xl p-2.5 transition-all cursor-default border',
                    isHighlighted
                      ? 'bg-white/10 border-white/10'
                      : 'bg-black/20 border-transparent hover:bg-white/5',
                    isDimmed && 'opacity-50'
                  )}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: item.color }}
                      />
                      <span className="text-sm font-medium text-gray-100 truncate">
                        {item.name}
                      </span>
                      <span className="text-[10px] text-gray-500 shrink-0 hidden sm:inline">
                        {item.count} {item.count === 1 ? 'txn' : 'txns'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 tabular-nums">
                      <span className="text-sm font-bold text-white">
                        ₹{Math.round(item.amount).toLocaleString('en-IN')}
                      </span>
                      <span className="text-[11px] font-medium text-gray-400 bg-white/5 px-1.5 py-0.5 rounded-md min-w-[42px] text-right">
                        {item.percentage.toFixed(0)}%
                      </span>
                    </div>
                  </div>
                  <div className="w-full h-1.5 bg-white/5 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{
                        width: `${Math.max(item.percentage, 2)}%`,
                        backgroundColor: item.color,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* Horizontal Bar Chart View */
        <div className="relative z-10 space-y-4">
          <div className="flex items-baseline justify-between px-1">
            <span className="text-xs font-medium text-gray-400 uppercase tracking-wider">
              Total this month
            </span>
            <span className="text-lg font-bold text-white tabular-nums">
              ₹{Math.round(totalExpense).toLocaleString('en-IN')}
            </span>
          </div>
          <div style={{ height: barChartHeight }} className="w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartData}
                layout="vertical"
                margin={{ top: 4, right: 20, left: 8, bottom: 4 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="rgba(255,255,255,0.05)"
                  horizontal={false}
                />
                <XAxis
                  type="number"
                  stroke="#525252"
                  tick={{ fontSize: 10, fill: '#737373' }}
                  tickFormatter={(val) => formatCompactCurrency(Number(val))}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={105}
                  stroke="#525252"
                  tick={{ fontSize: 11, fill: '#d4d4d8' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  content={<CustomTooltip />}
                  cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                />
                <Bar
                  dataKey="amount"
                  radius={[0, 8, 8, 0]}
                  barSize={24}
                  onMouseEnter={(_, index) => {
                    const hovered = chartData[index];
                    if (hovered) setActiveCategoryId(hovered.categoryId);
                  }}
                  onMouseLeave={() => setActiveCategoryId(null)}
                >
                  {chartData.map((entry) => (
                    <Cell
                      key={entry.categoryId}
                      fill={entry.color}
                      fillOpacity={
                        activeCategoryId && activeCategoryId !== entry.categoryId
                          ? 0.35
                          : 1
                      }
                      style={{ transition: 'fill-opacity 200ms ease' }}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </div>
  );
}
