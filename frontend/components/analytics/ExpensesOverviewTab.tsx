'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  ChevronRight,
  CreditCard,
  Flame,
  HandCoins,
  Layers,
  PieChart as PieIcon,
  PiggyBank,
  Receipt,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
  Wallet,
  Zap,
} from 'lucide-react';
import {
  detectAnomaliesWasm,
  loadAnalyticsWasm,
  type AnalyticsWasmExports,
} from '@/lib/wasm/analytics-wasm';
import {
  Area,
  AreaChart,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { motion } from 'framer-motion';
import { format } from 'date-fns';
import clsx from 'clsx';
import Link from 'next/link';
import { fadeInUp, staggerContainer } from '@/lib/motion';
import MoneyAllocationBar from '@/components/dashboard/MoneyAllocationBar';
import type { DeepAnalyticsResult, CategoryStat } from '@/lib/analytics-insights';
import {
  EmptyChart,
  GlassCard,
  GlassChartTooltip,
  InsightCard,
  KpiCard,
  ScoreRing,
  SectionHeader,
  DeltaBadge,
  formatCompactINR,
  formatINR,
} from './shared';

interface ExpensesOverviewTabProps {
  data: DeepAnalyticsResult;
  piggySaved?: number;
  onSelectCategory: (category: CategoryStat) => void;
  onJumpToTab: (tab: 'TRENDS' | 'CATEGORIES' | 'INSIGHTS') => void;
}

export default function ExpensesOverviewTab({
  data,
  piggySaved = 0,
  onSelectCategory,
  onJumpToTab,
}: ExpensesOverviewTabProps) {
  const [flowGranularity, setFlowGranularity] = useState<'AUTO' | 'MONTHLY' | 'DAILY'>('AUTO');
  const [analyticsWasm, setAnalyticsWasm] = useState<AnalyticsWasmExports | null>(null);

  useEffect(() => {
    let active = true;
    loadAnalyticsWasm().then((mod) => {
      if (active && mod) setAnalyticsWasm(mod);
    });
    return () => {
      active = false;
    };
  }, []);

  const wasmStats = useMemo(() => {
    if (!analyticsWasm || data.dailySeries.length < 2) return null;
    const dailySpends = data.dailySeries.map((d) => d.expense);
    const anomalies = detectAnomaliesWasm(dailySpends, 2.0, analyticsWasm);
    return { outlierDays: anomalies.outlierIndices.length };
  }, [analyticsWasm, data.dailySeries]);

  const { summary, deltas, window: win, healthScore, insights } = data;
  const topInsights = insights.slice(0, 3);

  const healthColor =
    healthScore.score >= 80
      ? '#10b981'
      : healthScore.score >= 65
      ? '#3b82f6'
      : healthScore.score >= 45
      ? '#f59e0b'
      : '#ef4444';

  const useMonthlyFlow =
    flowGranularity === 'MONTHLY' ||
    (flowGranularity === 'AUTO' && data.monthlySeries.length >= 2);

  const flowChartData = useMonthlyFlow
    ? data.monthlySeries.map((m) => ({
        label: m.label,
        income: Math.round(m.income),
        expense: Math.round(m.expense),
        investment: Math.round(m.investment),
        net: Math.round(m.net),
      }))
    : data.dailySeries.map((d) => ({
        label: d.label,
        income: Math.round(d.income),
        expense: Math.round(d.expense),
        investment: 0,
        net: Math.round(d.income - d.expense),
      }));

  const showPace = data.dailySeries.length >= 2;
  const latestPace = data.dailySeries[data.dailySeries.length - 1];
  const paceDiff =
    latestPace && latestPace.prevCumulativeExpense !== null
      ? latestPace.cumulativeExpense - latestPace.prevCumulativeExpense
      : null;

  const totalCatExpense = data.categoryBreakdown.reduce((s, c) => s + c.amount, 0);

  return (
    <motion.div
      variants={staggerContainer}
      initial="initial"
      animate="animate"
      className="space-y-5"
    >
      {/* ── Hero KPI Grid (6 cards) ─────────────────────────────────────── */}
      {analyticsWasm && (
        <div className="flex justify-end">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono bg-fuchsia-500/10 text-fuchsia-300 border border-fuchsia-500/20">
            <Zap className="w-2.5 h-2.5" />
            analytics.wasm
            {wasmStats && wasmStats.outlierDays > 0
              ? ` · ${wasmStats.outlierDays} spike day${wasmStats.outlierDays === 1 ? '' : 's'}`
              : ' · live'}
          </span>
        </div>
      )}
      <motion.div
        variants={fadeInUp}
        className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3"
      >
        <KpiCard
          title="Total Spend"
          value={formatCompactINR(summary.expense)}
          subtext={`${summary.expenseTxCount} txns · avg ${formatCompactINR(summary.avgTicket)}`}
          icon={TrendingDown}
          iconClass="text-red-400"
          iconBg="bg-red-500/15"
          delta={deltas.expensePct}
          invertDelta
        />
        <KpiCard
          title="Income"
          value={formatCompactINR(summary.income)}
          subtext={`${summary.incomeTxCount} inflows`}
          icon={TrendingUp}
          iconClass="text-emerald-400"
          iconBg="bg-emerald-500/15"
          delta={deltas.incomePct}
        />
        <KpiCard
          title="Cash Saved"
          value={formatCompactINR(summary.freeCashFlow, summary.freeCashFlow < 0)}
          subtext={
            piggySaved > 0
              ? `${formatCompactINR(piggySaved)} piggy · ${formatCompactINR(summary.freeCashFlow - piggySaved)} free`
              : summary.income > 0
              ? `${summary.cashSavingsRate.toFixed(1)}% cash left in bank`
              : summary.freeCashFlow >= 0
              ? 'Unallocated cash'
              : 'Net cash deficit'
          }
          icon={Layers}
          iconClass={summary.freeCashFlow >= 0 ? 'text-blue-400' : 'text-orange-400'}
          iconBg={summary.freeCashFlow >= 0 ? 'bg-blue-500/15' : 'bg-orange-500/15'}
          delta={deltas.netPct}
          highlightBorder={
            summary.freeCashFlow >= 0 ? 'border-blue-500/15' : 'border-orange-500/20'
          }
        />
        <KpiCard
          title="Real Savings Rate"
          value={summary.income > 0 ? `${summary.realSavingsRate.toFixed(1)}%` : '—'}
          subtext={
            summary.income > 0
              ? `${summary.investmentRate.toFixed(0)}% inv + ${summary.cashSavingsRate.toFixed(0)}% cash`
              : 'Incl. investments'
          }
          icon={Target}
          iconClass="text-purple-400"
          iconBg="bg-purple-500/15"
          delta={deltas.savingsRatePts}
          deltaSuffix=" pts"
          progressPct={summary.income > 0 ? Math.max(0, (summary.realSavingsRate / 30) * 100) : 0}
          progressColor={
            summary.realSavingsRate >= 25
              ? 'from-emerald-400 to-cyan-400'
              : summary.realSavingsRate >= 10
              ? 'from-blue-500 to-purple-500'
              : 'from-orange-500 to-red-500'
          }
        />
        <KpiCard
          title="Daily Avg / Pace"
          value={formatCompactINR(summary.avgDailyExpense)}
          subtext={`Proj ${formatCompactINR(summary.projectedMonthlyExpense)}/mo`}
          icon={Flame}
          iconClass="text-amber-400"
          iconBg="bg-amber-500/15"
          delta={deltas.avgDailyPct}
          invertDelta
        />
        <KpiCard
          title="Invest + Debt"
          value={formatCompactINR(summary.investment + summary.debt)}
          subtext={`Inv ${formatCompactINR(summary.investment)} · Debt ${formatCompactINR(summary.debt)}`}
          icon={summary.investment >= summary.debt ? PiggyBank : HandCoins}
          iconClass="text-cyan-400"
          iconBg="bg-cyan-500/15"
        />
      </motion.div>

      {/* ── 4-Slice Income Allocation Bar ───────────────────────────────── */}
      {(summary.income > 0 || summary.totalOutflow > 0) && (
        <motion.div variants={fadeInUp}>
          <MoneyAllocationBar
            income={summary.income}
            expense={summary.expense}
            debt={summary.debt}
            investment={summary.investment}
            piggySaved={piggySaved}
            creditCardPayments={summary.creditCardPayments}
            title="Income Allocation Breakdown"
            subtitle={`${win.label} · Total outflow ${formatINR(summary.totalOutflow)} (Living + Debt + Invest)`}
          />
        </motion.div>
      )}

      {/* ── Financial Pulse & Top Insights Strip ────────────────────────── */}
      <motion.div variants={fadeInUp}>
        <GlassCard glow="blue">
          <div className="flex flex-col lg:flex-row gap-6 items-start lg:items-center">
            {/* Score Gauge */}
            <div className="flex items-center gap-4 lg:pr-6 lg:border-r lg:border-white/5 w-full lg:w-auto shrink-0">
              <ScoreRing
                score={healthScore.score}
                label={healthScore.grade}
                sublabel="Health Score"
                color={healthColor}
              />
              <div className="space-y-1.5 flex-1 lg:w-44">
                {healthScore.pillars.slice(0, 4).map((p) => (
                  <div key={p.label} className="space-y-0.5">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-gray-400">{p.label}</span>
                      <span className="font-mono font-bold text-white tabular-nums">
                        {p.score}
                      </span>
                    </div>
                    <div className="h-1 bg-white/5 rounded-full overflow-hidden">
                      <div
                        className={clsx(
                          'h-full rounded-full transition-all duration-700',
                          p.status === 'good'
                            ? 'bg-emerald-400'
                            : p.status === 'fair'
                            ? 'bg-amber-400'
                            : 'bg-red-400'
                        )}
                        style={{ width: `${p.score}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Key Insights Preview */}
            <div className="flex-1 w-full min-w-0">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-purple-400" />
                  <span className="text-xs font-bold uppercase tracking-wider text-gray-300">
                    Key Insights ({insights.length})
                  </span>
                </div>
                <button
                  onClick={() => onJumpToTab('INSIGHTS')}
                  className="text-xs text-blue-400 hover:text-blue-300 font-semibold flex items-center gap-1 transition-colors"
                >
                  All insights <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
              {topInsights.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                  {topInsights.map((ins) => (
                    <InsightCard
                      key={ins.id}
                      insight={ins}
                      compact
                      onClick={() => {
                        if (ins.relatedCategoryId) {
                          const cat = data.categoryBreakdown.find(
                            (c) => c.categoryId === ins.relatedCategoryId
                          );
                          if (cat) {
                            onSelectCategory(cat);
                            return;
                          }
                        }
                        onJumpToTab('INSIGHTS');
                      }}
                    />
                  ))}
                </div>
              ) : (
                <p className="text-xs text-gray-500 py-4">
                  Add a few more transactions to unlock personalized anomaly, pace, and savings insights.
                </p>
              )}
            </div>
          </div>
        </GlassCard>
      </motion.div>

      {/* ── Main Chart Row: Cash Flow + Cumulative Burn Pace ────────────── */}
      <motion.div variants={fadeInUp} className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <GlassCard className="lg:col-span-7" glow="purple">
          <SectionHeader
            icon={Activity}
            title="Cash Flow Overview"
            subtitle={`${win.label} · Income, Expense & Net line`}
            iconColor="text-blue-400"
            right={
              <div className="flex bg-white/5 rounded-xl p-0.5 border border-white/5">
                {(['MONTHLY', 'DAILY'] as const).map((g) => {
                  const active = (g === 'MONTHLY') === useMonthlyFlow;
                  return (
                    <button
                      key={g}
                      onClick={() => setFlowGranularity(g)}
                      className={clsx(
                        'px-2.5 py-1 text-[11px] font-semibold rounded-lg transition-colors',
                        active
                          ? 'bg-gradient-to-r from-blue-500 to-purple-600 text-white'
                          : 'text-gray-400 hover:text-white'
                      )}
                    >
                      {g === 'MONTHLY' ? 'Monthly' : 'Daily'}
                    </button>
                  );
                })}
              </div>
            }
          />
          {flowChartData.length > 0 &&
          (summary.income > 0 || summary.expense > 0) ? (
            <div className="h-[260px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={flowChartData}
                  margin={{ top: 8, right: 6, left: -12, bottom: 0 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="rgba(255,255,255,0.05)"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="label"
                    stroke="#525252"
                    tick={{ fontSize: 10, fill: '#71717a' }}
                    tickLine={false}
                    axisLine={false}
                    interval="preserveStartEnd"
                  />
                  <YAxis
                    stroke="#525252"
                    tick={{ fontSize: 10, fill: '#71717a' }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v) => formatCompactINR(v)}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                    content={<GlassChartTooltip hideZero />}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '8px' }} iconType="circle" />
                  <Bar
                    dataKey="income"
                    name="Income"
                    fill="#10b981"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={24}
                  />
                  <Bar
                    dataKey="expense"
                    name="Expense"
                    fill="#f43f5e"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={24}
                  />
                  {useMonthlyFlow && (
                    <Bar
                      dataKey="investment"
                      name="Investment"
                      fill="#06b6d4"
                      radius={[5, 5, 0, 0]}
                      maxBarSize={24}
                    />
                  )}
                  <Line
                    type="monotone"
                    dataKey="net"
                    name="Net Flow"
                    stroke="#8b5cf6"
                    strokeWidth={2.5}
                    dot={flowChartData.length <= 15 ? { r: 3, fill: '#8b5cf6' } : false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptyChart height="h-[260px]" />
          )}
        </GlassCard>

        {/* Cumulative Spend Pace */}
        <GlassCard className="lg:col-span-5" glow="emerald">
          <SectionHeader
            icon={Flame}
            title="Spending Pace"
            subtitle={
              paceDiff !== null
                ? `${paceDiff <= 0 ? 'Saving' : 'Ahead by'} ${formatINR(Math.abs(paceDiff))} ${win.prevLabel}`
                : 'Cumulative spend trajectory'
            }
            iconColor="text-amber-400"
            right={
              paceDiff !== null && latestPace?.prevCumulativeExpense ? (
                <DeltaBadge
                  value={(paceDiff / Math.max(1, latestPace.prevCumulativeExpense)) * 100}
                  invert
                />
              ) : null
            }
          />
          {showPace && summary.expense > 0 ? (
            <div className="h-[260px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={data.dailySeries}
                  margin={{ top: 8, right: 6, left: -12, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="cumSpendGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="rgba(255,255,255,0.05)"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="label"
                    stroke="#525252"
                    tick={{ fontSize: 10, fill: '#71717a' }}
                    tickLine={false}
                    axisLine={false}
                    interval="preserveStartEnd"
                  />
                  <YAxis
                    stroke="#525252"
                    tick={{ fontSize: 10, fill: '#71717a' }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v) => formatCompactINR(v)}
                  />
                  <Tooltip content={<GlassChartTooltip />} />
                  <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '8px' }} iconType="circle" />
                  {data.dailySeries.some((d) => d.prevCumulativeExpense !== null) && (
                    <Area
                      type="monotone"
                      dataKey="prevCumulativeExpense"
                      name="Prior Period"
                      stroke="#71717a"
                      strokeDasharray="4 4"
                      strokeWidth={1.8}
                      fill="transparent"
                      dot={false}
                    />
                  )}
                  <Area
                    type="monotone"
                    dataKey="cumulativeExpense"
                    name="Current Pace"
                    stroke="#3b82f6"
                    strokeWidth={2.5}
                    fill="url(#cumSpendGrad)"
                    dot={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptyChart height="h-[260px]" text="Need at least 2 days of data" />
          )}
        </GlassCard>
      </motion.div>

      {/* ── Category Donut + Side-by-Side Breakdown & Movers ────────────── */}
      <motion.div variants={fadeInUp} className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <GlassCard className="lg:col-span-7">
          <SectionHeader
            icon={PieIcon}
            title="Spending Allocation"
            subtitle="Click any category to inspect sub-categories & transactions"
            iconColor="text-purple-400"
            right={
              <button
                onClick={() => onJumpToTab('CATEGORIES')}
                className="text-xs text-blue-400 hover:text-blue-300 font-semibold flex items-center gap-1"
              >
                Explore <ArrowRight className="w-3.5 h-3.5" />
              </button>
            }
          />
          {data.categoryBreakdown.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
              <div className="md:col-span-5 h-[220px] relative">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={data.categoryBreakdown.slice(0, 8).map((c) => ({
                        categoryId: c.categoryId,
                        name: c.name,
                        amount: c.amount,
                        color: c.color,
                      }))}
                      cx="50%"
                      cy="50%"
                      innerRadius={62}
                      outerRadius={88}
                      paddingAngle={3}
                      dataKey="amount"
                      nameKey="name"
                      stroke="none"
                      onClick={(entry) => {
                        const cat = data.categoryBreakdown.find(
                          (c) => c.categoryId === entry?.categoryId
                        );
                        if (cat) onSelectCategory(cat);
                      }}
                    >
                      {data.categoryBreakdown.slice(0, 8).map((entry) => (
                        <Cell
                          key={entry.categoryId}
                          fill={entry.color}
                          style={{ outline: 'none', cursor: 'pointer' }}
                        />
                      ))}
                    </Pie>
                    <Tooltip
                      content={
                        <GlassChartTooltip
                          formatter={(val) =>
                            `${formatINR(val)} (${((val / Math.max(1, totalCatExpense)) * 100).toFixed(1)}%)`
                          }
                        />
                      }
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                  <span className="text-[10px] text-gray-500 uppercase font-bold tracking-wider">
                    Total
                  </span>
                  <span className="text-lg font-bold font-mono tabular-nums text-white">
                    {formatCompactINR(totalCatExpense)}
                  </span>
                </div>
              </div>

              <div className="md:col-span-7 space-y-2 max-h-[240px] overflow-y-auto pr-1">
                {data.categoryBreakdown.slice(0, 7).map((cat) => (
                  <button
                    key={cat.categoryId}
                    onClick={() => onSelectCategory(cat)}
                    className="w-full text-left p-2.5 rounded-2xl bg-white/[0.03] hover:bg-white/[0.07] border border-white/5 transition-all active:scale-[0.99] group"
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: cat.color }}
                        />
                        <span className="text-sm font-medium text-white truncate">
                          {cat.name}
                        </span>
                        <span className="text-[10px] text-gray-500 font-mono shrink-0">
                          {cat.txCount} tx
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-sm font-mono font-bold text-white tabular-nums">
                          {formatINR(cat.amount)}
                        </span>
                        <span className="text-[11px] font-mono text-gray-400 w-10 text-right tabular-nums">
                          {cat.percentage.toFixed(0)}%
                        </span>
                        <ChevronRight className="w-3.5 h-3.5 text-gray-600 group-hover:text-gray-300" />
                      </div>
                    </div>
                    <div className="w-full h-1 bg-white/5 rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-500"
                        style={{
                          width: `${cat.percentage}%`,
                          backgroundColor: cat.color,
                        }}
                      />
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <EmptyChart height="h-[220px]" />
          )}
        </GlassCard>

        {/* Top Movers vs Previous Period */}
        <GlassCard className="lg:col-span-5">
          <SectionHeader
            icon={TrendingUp}
            title="Biggest Shifts"
            subtitle={`Category changes ${win.prevLabel}`}
            iconColor="text-cyan-400"
          />
          {data.categoryMovers.risers.length > 0 ||
          data.categoryMovers.fallers.length > 0 ? (
            <div className="space-y-4">
              {data.categoryMovers.risers.length > 0 && (
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-red-400/90 mb-2 block">
                    Rising Spend
                  </span>
                  <div className="space-y-2">
                    {data.categoryMovers.risers.slice(0, 3).map((c) => (
                      <div
                        key={c.categoryId}
                        onClick={() => c.amount > 0 && onSelectCategory(c)}
                        className="flex items-center justify-between gap-3 px-3 py-2 rounded-2xl bg-red-500/[0.06] border border-red-500/15 cursor-pointer hover:bg-red-500/10 transition-colors"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: c.color }}
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-white truncate">{c.name}</p>
                            <p className="text-[10px] text-gray-500 font-mono">
                              {formatCompactINR(c.prevAmount)} → {formatCompactINR(c.amount)}
                            </p>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-xs font-mono font-bold text-red-400 tabular-nums">
                            +{formatCompactINR(c.deltaAmount)}
                          </p>
                          {c.deltaPct !== null && (
                            <p className="text-[10px] font-mono text-red-300/70">
                              +{c.deltaPct.toFixed(0)}%
                            </p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {data.categoryMovers.fallers.length > 0 && (
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400/90 mb-2 block">
                    Reduced Spend
                  </span>
                  <div className="space-y-2">
                    {data.categoryMovers.fallers.slice(0, 3).map((c) => (
                      <div
                        key={c.categoryId}
                        className="flex items-center justify-between gap-3 px-3 py-2 rounded-2xl bg-emerald-500/[0.06] border border-emerald-500/15"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: c.color }}
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-white truncate">{c.name}</p>
                            <p className="text-[10px] text-gray-500 font-mono">
                              {formatCompactINR(c.prevAmount)} → {formatCompactINR(c.amount)}
                            </p>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-xs font-mono font-bold text-emerald-400 tabular-nums">
                            -{formatCompactINR(Math.abs(c.deltaAmount))}
                          </p>
                          {c.deltaPct !== null && (
                            <p className="text-[10px] font-mono text-emerald-300/70">
                              {c.deltaPct.toFixed(0)}%
                            </p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <EmptyChart height="h-[200px]" text="No prior period comparison yet" />
          )}
        </GlassCard>
      </motion.div>

      {/* ── Bottom Bento: Budgets + Payment Split + Largest Expenses ────── */}
      <motion.div variants={fadeInUp} className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Payment Method Split */}
        <GlassCard className="lg:col-span-4">
          <SectionHeader
            icon={Wallet}
            title="Payment Sources"
            subtitle="Accounts vs Credit Cards"
            iconColor="text-emerald-400"
          />
          {data.paymentMethodSplit.length > 0 ? (
            <div className="space-y-3">
              {data.paymentMethodSplit.slice(0, 5).map((pm) => (
                <div key={pm.id} className="space-y-1">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {pm.kind === 'CARD' ? (
                        <CreditCard className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      ) : (
                        <Wallet className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                      )}
                      <span className="text-gray-200 font-medium truncate">{pm.name}</span>
                      <span className="text-[10px] text-gray-500 font-mono shrink-0">
                        {pm.txCount}
                      </span>
                    </div>
                    <span className="font-mono font-bold text-white tabular-nums shrink-0">
                      {formatCompactINR(pm.amount)}
                      <span className="text-gray-500 font-normal ml-1">
                        {pm.percentage.toFixed(0)}%
                      </span>
                    </span>
                  </div>
                  <div className="h-1.5 bg-white/5 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{
                        width: `${pm.percentage}%`,
                        backgroundColor: pm.color,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyChart height="h-36" />
          )}
        </GlassCard>

        {/* Active Budget Utilization */}
        <GlassCard className="lg:col-span-4">
          <SectionHeader
            icon={Target}
            title="Budget Pulse"
            subtitle="Current active period"
            iconColor="text-blue-400"
            right={
              <Link
                href="/budgets"
                className="text-xs text-blue-400 hover:text-blue-300 font-semibold"
              >
                Manage
              </Link>
            }
          />
          {data.budgetPerformance.length > 0 ? (
            <div className="space-y-3">
              {data.budgetPerformance.slice(0, 4).map((b) => (
                <div key={b.id} className="space-y-1">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="text-gray-200 font-medium truncate">{b.name}</span>
                    <span
                      className={clsx(
                        'font-mono font-bold tabular-nums shrink-0',
                        b.status === 'OVER'
                          ? 'text-red-400'
                          : b.status === 'WARNING'
                          ? 'text-amber-400'
                          : 'text-emerald-400'
                      )}
                    >
                      {b.pct.toFixed(0)}%
                    </span>
                  </div>
                  <div className="h-2 bg-white/5 rounded-full overflow-hidden">
                    <div
                      className={clsx(
                        'h-full rounded-full transition-all duration-500',
                        b.status === 'OVER'
                          ? 'bg-red-500'
                          : b.status === 'WARNING'
                          ? 'bg-amber-400'
                          : 'bg-gradient-to-r from-blue-500 to-emerald-400'
                      )}
                      style={{ width: `${Math.min(100, b.pct)}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-[10px] text-gray-500 font-mono">
                    <span>
                      {formatCompactINR(b.spent)} / {formatCompactINR(b.budgeted)}
                    </span>
                    <span>{b.daysLeft}d left</span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center h-36 gap-2 text-center">
              <p className="text-xs text-gray-500">No active budgets configured</p>
              <Link
                href="/budgets/smart"
                className="text-xs font-semibold px-3 py-1.5 rounded-xl bg-gradient-to-r from-blue-500 to-purple-600 text-white"
              >
                Create Smart Plan
              </Link>
            </div>
          )}
        </GlassCard>

        {/* Largest Expenses */}
        <GlassCard className="lg:col-span-4">
          <SectionHeader
            icon={Receipt}
            title="Top Expenses"
            subtitle="Largest outflows in window"
            iconColor="text-rose-400"
          />
          {data.largestExpenses.length > 0 ? (
            <div className="space-y-2">
              {data.largestExpenses.slice(0, 5).map((tx) => (
                <div
                  key={tx.id}
                  className="flex items-center justify-between gap-2.5 py-1.5 border-b border-white/5 last:border-0"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: tx.categoryColor }}
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white truncate">
                        {tx.description}
                      </p>
                      <p className="text-[10px] text-gray-500 truncate">
                        {tx.categoryName} · {format(new Date(tx.date), 'd MMM')}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-mono font-bold text-white tabular-nums shrink-0">
                    {formatINR(tx.amount)}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <EmptyChart height="h-36" />
          )}
        </GlassCard>
      </motion.div>
    </motion.div>
  );
}
