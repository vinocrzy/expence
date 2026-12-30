'use client';

import {
  Activity,
  BarChart3,
  Layers,
  Percent,
  TrendingUp,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { motion } from 'framer-motion';
import { fadeInUp, staggerContainer } from '@/lib/motion';
import type { DeepAnalyticsResult } from '@/lib/analytics-insights';
import {
  DeltaBadge,
  EmptyChart,
  GlassCard,
  GlassChartTooltip,
  SectionHeader,
  formatCompactINR,
  formatINR,
} from './shared';

export default function ExpensesTrendsTab({ data }: { data: DeepAnalyticsResult }) {
  const { summary, prevSummary, deltas, monthlySeries, dailySeries, window: win } = data;

  // Cash flow allocation summary
  const allocationTotal = Math.max(
    summary.income,
    summary.expense + summary.investment + summary.debt,
    1
  );
  const retainedCash = Math.max(
    0,
    summary.income - summary.expense - summary.investment - summary.debt
  );

  const flowBars = [
    { name: 'Income', value: summary.income, color: '#10b981', pct: 100 },
    {
      name: 'Expenses',
      value: summary.expense,
      color: '#f43f5e',
      pct: (summary.expense / allocationTotal) * 100,
    },
    {
      name: 'Investments',
      value: summary.investment,
      color: '#06b6d4',
      pct: (summary.investment / allocationTotal) * 100,
    },
    {
      name: 'Debt Paid',
      value: summary.debt,
      color: '#a855f7',
      pct: (summary.debt / allocationTotal) * 100,
    },
    {
      name: 'Retained',
      value: retainedCash,
      color: '#3b82f6',
      pct: (retainedCash / allocationTotal) * 100,
    },
  ];

  // Period comparison chart
  const comparisonBars = prevSummary
    ? [
        { metric: 'Income', current: Math.round(summary.income), previous: Math.round(prevSummary.income) },
        { metric: 'Expense', current: Math.round(summary.expense), previous: Math.round(prevSummary.expense) },
        { metric: 'Invest', current: Math.round(summary.investment), previous: Math.round(prevSummary.investment) },
        { metric: 'Debt', current: Math.round(summary.debt), previous: Math.round(prevSummary.debt) },
        { metric: 'Net', current: Math.round(summary.netCashFlow), previous: Math.round(prevSummary.netCashFlow) },
      ]
    : [];

  return (
    <motion.div
      variants={staggerContainer}
      initial="initial"
      animate="animate"
      className="space-y-5"
    >
      {/* ── Cash Flow Allocation Strip ──────────────────────────────────── */}
      <motion.div variants={fadeInUp}>
        <GlassCard glow="blue">
          <SectionHeader
            icon={Layers}
            title="Where Every Rupee Went"
            subtitle={`Allocation breakdown for ${win.label}`}
            iconColor="text-blue-400"
          />
          <div className="w-full h-4 rounded-full bg-white/5 overflow-hidden flex mb-5">
            {flowBars
              .filter((b) => b.name !== 'Income' && b.value > 0)
              .map((b) => (
                <div
                  key={b.name}
                  className="h-full transition-all duration-700"
                  style={{
                    width: `${(b.value / allocationTotal) * 100}%`,
                    backgroundColor: b.color,
                  }}
                  title={`${b.name}: ${formatINR(b.value)}`}
                />
              ))}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {flowBars.map((b) => (
              <div
                key={b.name}
                className="p-3 rounded-2xl bg-white/[0.03] border border-white/5"
              >
                <div className="flex items-center gap-1.5 mb-1">
                  <span
                    className="w-2 h-2 rounded-full"
                    style={{ backgroundColor: b.color }}
                  />
                  <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                    {b.name}
                  </span>
                </div>
                <p className="text-lg font-bold font-mono tabular-nums text-white">
                  {formatCompactINR(b.value)}
                </p>
                {b.name !== 'Income' && (
                  <p className="text-[10px] font-mono text-gray-500 mt-0.5">
                    {b.pct.toFixed(1)}% of base
                  </p>
                )}
              </div>
            ))}
          </div>
        </GlassCard>
      </motion.div>

      {/* ── Monthly Multi-Series Bar ────────────────────────────────────── */}
      <motion.div variants={fadeInUp} className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <GlassCard className="lg:col-span-7" glow="purple">
          <SectionHeader
            icon={BarChart3}
            title="Monthly Cash Flow Breakdown"
            subtitle="Income, expenses, investments, and debt side-by-side"
            iconColor="text-purple-400"
          />
          {monthlySeries.length > 0 ? (
            <div className="h-[280px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={monthlySeries}
                  margin={{ top: 8, right: 6, left: -12, bottom: 0 }}
                  barGap={3}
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
                  <Tooltip
                    cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                    content={<GlassChartTooltip hideZero />}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '8px' }} iconType="circle" />
                  <Bar dataKey="income" name="Income" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={20} />
                  <Bar dataKey="expense" name="Expense" fill="#f43f5e" radius={[4, 4, 0, 0]} maxBarSize={20} />
                  <Bar dataKey="investment" name="Investment" fill="#06b6d4" radius={[4, 4, 0, 0]} maxBarSize={20} />
                  <Bar dataKey="debt" name="Debt" fill="#a855f7" radius={[4, 4, 0, 0]} maxBarSize={20} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptyChart height="h-[280px]" />
          )}
        </GlassCard>

        {/* Savings Rate Trend */}
        <GlassCard className="lg:col-span-5" glow="emerald">
          <SectionHeader
            icon={Percent}
            title="Savings Rate Trend"
            subtitle="Target benchmark: 20% – 30%"
            iconColor="text-emerald-400"
            right={
              <DeltaBadge value={deltas.savingsRatePts} suffix=" pts" />
            }
          />
          {monthlySeries.some((m) => m.income > 0) ? (
            <div className="h-[280px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={monthlySeries.map((m) => ({
                    ...m,
                    savingsRateRounded: Number(m.savingsRate.toFixed(1)),
                  }))}
                  margin={{ top: 10, right: 8, left: -16, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="srGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                    </linearGradient>
                  </defs>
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
                    tickFormatter={(v) => `${v}%`}
                  />
                  <ReferenceLine y={20} stroke="#10b981" strokeDasharray="4 4" strokeOpacity={0.5} />
                  <ReferenceLine y={0} stroke="#ef4444" strokeOpacity={0.4} />
                  <Tooltip
                    content={
                      <GlassChartTooltip formatter={(v) => `${v.toFixed(1)}%`} />
                    }
                  />
                  <Area
                    type="monotone"
                    dataKey="savingsRateRounded"
                    name="Savings Rate"
                    stroke="#10b981"
                    strokeWidth={2.5}
                    fill="url(#srGrad)"
                    dot={{ r: 3, fill: '#10b981' }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptyChart height="h-[280px]" text="Log income to track savings rate" />
          )}
        </GlassCard>
      </motion.div>

      {/* ── Daily Spend + 7-Day Moving Average ──────────────────────────── */}
      <motion.div variants={fadeInUp}>
        <GlassCard>
          <SectionHeader
            icon={Activity}
            title="Daily Spending & 7-Day Moving Average"
            subtitle="Spikes highlight large bills or shopping days; line reveals true baseline"
            iconColor="text-cyan-400"
            right={
              <div className="text-right font-mono text-[11px]">
                <span className="text-gray-500">Zero-spend: </span>
                <span className="text-emerald-400 font-bold">{summary.zeroSpendDays}d</span>
                <span className="text-gray-600 mx-1.5">|</span>
                <span className="text-gray-500">Active: </span>
                <span className="text-white font-bold">{summary.activeSpendDays}d</span>
              </div>
            }
          />
          {dailySeries.length > 0 && summary.expense > 0 ? (
            <div className="h-[260px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={dailySeries}
                  margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" vertical={false} />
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
                  <Bar
                    dataKey="expense"
                    name="Daily Spend"
                    fill="#3b82f6"
                    fillOpacity={0.55}
                    radius={[4, 4, 0, 0]}
                    maxBarSize={18}
                  />
                  <Line
                    type="monotone"
                    dataKey="movingAvg7"
                    name="7d Moving Avg"
                    stroke="#f59e0b"
                    strokeWidth={2.5}
                    dot={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptyChart height="h-[260px]" />
          )}
        </GlassCard>
      </motion.div>

      {/* ── Current vs Prior Period Side-by-Side ────────────────────────── */}
      <motion.div variants={fadeInUp} className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <GlassCard className="lg:col-span-6">
          <SectionHeader
            icon={TrendingUp}
            title="Current vs Prior Period"
            subtitle={win.prevLabel}
            iconColor="text-blue-400"
          />
          {comparisonBars.length > 0 ? (
            <div className="h-[240px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={comparisonBars}
                  margin={{ top: 8, right: 6, left: -12, bottom: 0 }}
                  barGap={4}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" vertical={false} />
                  <XAxis
                    dataKey="metric"
                    stroke="#525252"
                    tick={{ fontSize: 11, fill: '#a1a1aa' }}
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
                  <ReferenceLine y={0} stroke="rgba(255,255,255,0.15)" />
                  <Tooltip content={<GlassChartTooltip />} />
                  <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '8px' }} iconType="circle" />
                  <Bar dataKey="previous" name="Prior" fill="#52525b" radius={[4, 4, 0, 0]} maxBarSize={26} />
                  <Bar dataKey="current" name="Current" fill="#8b5cf6" radius={[4, 4, 0, 0]} maxBarSize={26} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptyChart height="h-[240px]" text="Comparison not available for All Time" />
          )}
        </GlassCard>

        {/* Net Cash Flow Bar by Month */}
        <GlassCard className="lg:col-span-6">
          <SectionHeader
            icon={BarChart3}
            title="Monthly Surplus / Deficit"
            subtitle="Positive months build your cushion"
            iconColor="text-emerald-400"
          />
          {monthlySeries.length > 0 ? (
            <div className="h-[240px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={monthlySeries}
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
                  <ReferenceLine y={0} stroke="rgba(255,255,255,0.2)" />
                  <Tooltip content={<GlassChartTooltip />} />
                  <Bar dataKey="net" name="Net Cash Flow" radius={[5, 5, 0, 0]} maxBarSize={32}>
                    {monthlySeries.map((m) => (
                      <Cell
                        key={m.key}
                        fill={m.net >= 0 ? '#10b981' : '#f43f5e'}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptyChart height="h-[240px]" />
          )}
        </GlassCard>
      </motion.div>
    </motion.div>
  );
}
