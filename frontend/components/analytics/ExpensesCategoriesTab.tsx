'use client';

import { useMemo } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  CreditCard,
  Layers,
  PieChart as PieIcon,
  Tag,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { motion } from 'framer-motion';
import clsx from 'clsx';
import { fadeInUp, staggerContainer } from '@/lib/motion';
import {
  ANALYTICS_COLORS,
  type CategoryStat,
  type DeepAnalyticsResult,
} from '@/lib/analytics-insights';
import {
  DeltaBadge,
  EmptyChart,
  GlassCard,
  GlassChartTooltip,
  SectionHeader,
  formatCompactINR,
  formatINR,
} from './shared';

interface ExpensesCategoriesTabProps {
  data: DeepAnalyticsResult;
  drilldownCategoryId: string | null;
  onSetDrilldown: (categoryId: string | null) => void;
  onInspectCategoryTx: (categoryId: string, name: string) => void;
  onToggleTagFilter: (tag: string) => void;
  activeTags: string[];
}

export default function ExpensesCategoriesTab({
  data,
  drilldownCategoryId,
  onSetDrilldown,
  onInspectCategoryTx,
  onToggleTagFilter,
  activeTags,
}: ExpensesCategoriesTabProps) {
  const activeCategory: CategoryStat | null = useMemo(() => {
    if (!drilldownCategoryId) return null;
    return data.categoryBreakdown.find((c) => c.categoryId === drilldownCategoryId) || null;
  }, [drilldownCategoryId, data.categoryBreakdown]);

  const pieData = useMemo(() => {
    if (activeCategory) {
      return activeCategory.subCategories.map((s, idx) => ({
        id: s.subCategoryId,
        name: s.name,
        amount: s.amount,
        percentage: s.percentage,
        txCount: s.txCount,
        color: ANALYTICS_COLORS[idx % ANALYTICS_COLORS.length],
      }));
    }
    return data.categoryBreakdown.map((c) => ({
      id: c.categoryId,
      name: c.name,
      amount: c.amount,
      percentage: c.percentage,
      txCount: c.txCount,
      color: c.color,
      hasSubCategories: c.hasSubCategories,
      deltaPct: c.deltaPct,
      avgTicket: c.avgTicket,
    }));
  }, [activeCategory, data.categoryBreakdown]);

  const pieTotal = pieData.reduce((s, x) => s + x.amount, 0);

  return (
    <motion.div
      variants={staggerContainer}
      initial="initial"
      animate="animate"
      className="space-y-5"
    >
      {/* ── Interactive Donut + Full Ranked Table ───────────────────────── */}
      <motion.div variants={fadeInUp}>
        <GlassCard glow="purple">
          <SectionHeader
            icon={PieIcon}
            title={
              activeCategory
                ? `${activeCategory.name} Sub-Categories`
                : 'Category Breakdown'
            }
            subtitle={
              activeCategory
                ? `${formatINR(activeCategory.amount)} across ${activeCategory.txCount} transactions`
                : 'Click a category slice or row to drill down'
            }
            iconColor="text-purple-400"
            right={
              activeCategory ? (
                <div className="flex items-center gap-2">
                  <button
                    onClick={() =>
                      onInspectCategoryTx(activeCategory.categoryId, activeCategory.name)
                    }
                    className="text-xs font-semibold px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-white border border-white/10 transition-colors"
                  >
                    View {activeCategory.txCount} txns
                  </button>
                  <button
                    onClick={() => onSetDrilldown(null)}
                    className="text-xs font-semibold px-3 py-1.5 rounded-xl bg-blue-500/15 hover:bg-blue-500/25 text-blue-300 border border-blue-500/20 flex items-center gap-1 transition-colors"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" /> All
                  </button>
                </div>
              ) : null
            }
          />

          {pieData.length > 0 ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Donut */}
              <div className="lg:col-span-5 h-[280px] relative flex items-center justify-center">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={pieData}
                      cx="50%"
                      cy="50%"
                      innerRadius={72}
                      outerRadius={106}
                      paddingAngle={2.5}
                      dataKey="amount"
                      nameKey="name"
                      stroke="none"
                      onClick={(entry) => {
                        if (!activeCategory && entry?.id) {
                          const cat = data.categoryBreakdown.find(
                            (c) => c.categoryId === entry.id
                          );
                          if (cat?.hasSubCategories) onSetDrilldown(cat.categoryId);
                          else onInspectCategoryTx(entry.id, entry.name);
                        }
                      }}
                    >
                      {pieData.map((entry) => (
                        <Cell
                          key={entry.id}
                          fill={entry.color}
                          style={{ outline: 'none', cursor: 'pointer' }}
                        />
                      ))}
                    </Pie>
                    <Tooltip
                      content={
                        <GlassChartTooltip
                          formatter={(val) =>
                            `${formatINR(val)} (${((val / Math.max(1, pieTotal)) * 100).toFixed(1)}%)`
                          }
                        />
                      }
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center px-6">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-gray-500">
                    {activeCategory ? activeCategory.name : 'Accountable'}
                  </span>
                  <span className="text-2xl font-bold font-mono tabular-nums text-white mt-0.5">
                    {formatCompactINR(pieTotal)}
                  </span>
                  <span className="text-[11px] text-gray-400 font-mono mt-0.5">
                    {pieData.length} {activeCategory ? 'sub-items' : 'categories'}
                  </span>
                </div>
              </div>

              {/* Ranked Table (Desktop + Mobile) */}
              <div className="lg:col-span-7 overflow-x-auto">
                <div className="divide-y divide-white/5 rounded-2xl border border-white/5 bg-white/[0.02] overflow-hidden">
                  <div className="hidden sm:grid grid-cols-12 px-4 py-2.5 text-[10px] font-bold uppercase tracking-wider text-gray-500 bg-white/[0.02]">
                    <span className="col-span-5">Category</span>
                    <span className="col-span-2 text-right">Amount</span>
                    <span className="col-span-2 text-right">Share</span>
                    <span className="col-span-2 text-right">
                      {activeCategory ? 'Count' : 'vs Prior'}
                    </span>
                    <span className="col-span-1" />
                  </div>
                  {pieData.map((row) => {
                    const cat = !activeCategory
                      ? data.categoryBreakdown.find((c) => c.categoryId === row.id)
                      : null;
                    return (
                      <button
                        key={row.id}
                        onClick={() => {
                          if (!activeCategory && cat) {
                            if (cat.hasSubCategories) onSetDrilldown(cat.categoryId);
                            else onInspectCategoryTx(cat.categoryId, cat.name);
                          } else if (activeCategory) {
                            onInspectCategoryTx(
                              activeCategory.categoryId,
                              activeCategory.name
                            );
                          }
                        }}
                        className="w-full text-left px-4 py-3 hover:bg-white/[0.05] transition-colors group"
                      >
                        <div className="grid grid-cols-12 items-center gap-2">
                          <div className="col-span-6 sm:col-span-5 flex items-center gap-2.5 min-w-0">
                            <span
                              className="w-3 h-3 rounded-full shrink-0"
                              style={{ backgroundColor: row.color }}
                            />
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-white truncate">
                                {row.name}
                              </p>
                              <p className="text-[10px] text-gray-500 font-mono">
                                {row.txCount} tx
                                {cat ? ` · avg ${formatCompactINR(cat.avgTicket)}` : ''}
                              </p>
                            </div>
                          </div>
                          <div className="col-span-4 sm:col-span-2 text-right">
                            <span className="text-sm font-mono font-bold text-white tabular-nums">
                              {formatINR(row.amount)}
                            </span>
                          </div>
                          <div className="col-span-2 text-right hidden sm:block">
                            <span className="text-xs font-mono px-2 py-0.5 rounded-lg bg-white/5 text-gray-300 tabular-nums">
                              {row.percentage.toFixed(1)}%
                            </span>
                          </div>
                          <div className="col-span-2 text-right hidden sm:flex justify-end">
                            {cat ? (
                              <DeltaBadge value={cat.deltaPct} invert />
                            ) : (
                              <span className="text-xs font-mono text-gray-400">
                                {row.txCount}
                              </span>
                            )}
                          </div>
                          <div className="col-span-2 sm:col-span-1 flex justify-end">
                            <ChevronRight className="w-4 h-4 text-gray-600 group-hover:text-gray-300 transition-colors" />
                          </div>
                        </div>
                        <div className="mt-2 h-1 w-full bg-white/5 rounded-full overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-500"
                            style={{
                              width: `${row.percentage}%`,
                              backgroundColor: row.color,
                            }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            <EmptyChart height="h-[260px]" />
          )}
        </GlassCard>
      </motion.div>

      {/* ── Top 5 Category Trend Stacked Area ───────────────────────────── */}
      <motion.div variants={fadeInUp}>
        <GlassCard glow="blue">
          <SectionHeader
            icon={TrendingUp}
            title="Top 5 Categories Over Time"
            subtitle="Track which spending pillars are expanding or shrinking"
            iconColor="text-blue-400"
          />
          {data.categoryTrends.series.length > 0 &&
          data.categoryTrends.points.length >= 2 ? (
            <div className="h-[280px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={data.categoryTrends.points}
                  margin={{ top: 8, right: 6, left: -12, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" vertical={false} />
                  <XAxis
                    dataKey="label"
                    stroke="#525252"
                    tick={{ fontSize: 10, fill: '#71717a' }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    stroke="#525252"
                    tick={{ fontSize: 10, fill: '#71717a' }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v) => formatCompactINR(v)}
                  />
                  <Tooltip content={<GlassChartTooltip hideZero />} />
                  <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '8px' }} iconType="circle" />
                  {data.categoryTrends.series.map((s) => (
                    <Area
                      key={s.key}
                      type="monotone"
                      dataKey={s.key}
                      name={s.name}
                      stackId="1"
                      stroke={s.color}
                      fill={s.color}
                      fillOpacity={0.32}
                      strokeWidth={2}
                    />
                  ))}
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptyChart height="h-[240px]" text="Need more history for category trends" />
          )}
        </GlassCard>
      </motion.div>

      {/* ── Tags + Payment Method Breakdown ─────────────────────────────── */}
      <motion.div variants={fadeInUp} className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <GlassCard className="lg:col-span-6">
          <SectionHeader
            icon={Tag}
            title="Spend by Tag / Occasion"
            subtitle="Click a tag to cross-filter the entire page"
            iconColor="text-teal-400"
          />
          {data.tagBreakdown.length > 0 ? (
            <div className="space-y-3">
              {data.tagBreakdown.map((item) => {
                const maxVal = data.tagBreakdown[0]?.amount || 1;
                const isActive = activeTags.includes(item.tag);
                return (
                  <button
                    key={item.tag}
                    onClick={() => onToggleTagFilter(item.tag)}
                    className={clsx(
                      'w-full text-left p-2.5 rounded-2xl border transition-all',
                      isActive
                        ? 'bg-teal-500/15 border-teal-500/40'
                        : 'bg-white/[0.02] border-white/5 hover:bg-white/[0.05]'
                    )}
                  >
                    <div className="flex items-center justify-between text-xs gap-2 mb-1.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <Tag className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                        <span className="font-semibold text-white truncate">{item.tag}</span>
                        <span className="text-[10px] font-mono text-gray-500">
                          {item.txCount} tx · avg {formatCompactINR(item.avgTicket)}
                        </span>
                      </div>
                      <span className="font-mono font-bold text-white tabular-nums shrink-0">
                        {formatINR(item.amount)}
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-white/5 rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-teal-500 to-cyan-400 transition-all duration-500"
                        style={{ width: `${(item.amount / maxVal) * 100}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <EmptyChart height="h-44" text="No tagged expenses in this window" />
          )}
        </GlassCard>

        <GlassCard className="lg:col-span-6">
          <SectionHeader
            icon={Layers}
            title="Account & Card Distribution"
            subtitle="Where your payments originated"
            iconColor="text-amber-400"
          />
          {data.paymentMethodSplit.length > 0 ? (
            <div className="h-[240px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={data.paymentMethodSplit.slice(0, 7)}
                  layout="vertical"
                  margin={{ top: 4, right: 16, left: 8, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" horizontal={false} />
                  <XAxis
                    type="number"
                    stroke="#525252"
                    tick={{ fontSize: 10, fill: '#71717a' }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v) => formatCompactINR(v)}
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={96}
                    stroke="#a1a1aa"
                    tick={{ fontSize: 11, fill: '#d4d4d8' }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                    content={<GlassChartTooltip />}
                  />
                  <Bar dataKey="amount" name="Spent" radius={[0, 6, 6, 0]} barSize={20}>
                    {data.paymentMethodSplit.slice(0, 7).map((pm) => (
                      <Cell key={pm.id} fill={pm.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptyChart height="h-[240px]" />
          )}
          {data.paymentMethodSplit.length > 0 && (
            <div className="flex items-center gap-4 mt-3 pt-3 border-t border-white/5 text-xs text-gray-400">
              <span className="flex items-center gap-1.5">
                <Wallet className="w-3.5 h-3.5 text-blue-400" />
                Bank/Cash:{' '}
                <strong className="text-white font-mono">
                  {formatCompactINR(
                    data.paymentMethodSplit
                      .filter((p) => p.kind !== 'CARD')
                      .reduce((s, p) => s + p.amount, 0)
                  )}
                </strong>
              </span>
              <span className="flex items-center gap-1.5">
                <CreditCard className="w-3.5 h-3.5 text-amber-400" />
                Cards:{' '}
                <strong className="text-white font-mono">
                  {formatCompactINR(
                    data.paymentMethodSplit
                      .filter((p) => p.kind === 'CARD')
                      .reduce((s, p) => s + p.amount, 0)
                  )}
                </strong>
              </span>
            </div>
          )}
        </GlassCard>
      </motion.div>
    </motion.div>
  );
}
