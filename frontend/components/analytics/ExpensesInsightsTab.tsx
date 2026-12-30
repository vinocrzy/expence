'use client';

import { useState, useMemo } from 'react';
import {
  Activity,
  BarChart3,
  Calendar,
  Flame,
  ShieldCheck,
  Sparkles,
  Store,
  Sun,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { motion } from 'framer-motion';
import clsx from 'clsx';
import { fadeInUp, staggerContainer } from '@/lib/motion';
import type {
  DeepAnalyticsResult,
  RichInsightType,
} from '@/lib/analytics-insights';
import {
  EmptyChart,
  GlassCard,
  GlassChartTooltip,
  InsightCard,
  ScoreRing,
  SectionHeader,
  formatCompactINR,
  formatINR,
} from './shared';

export default function ExpensesInsightsTab({
  data,
}: {
  data: DeepAnalyticsResult;
}) {
  const [insightFilter, setInsightFilter] = useState<'ALL' | RichInsightType>('ALL');
  const [hoveredDay, setHoveredDay] = useState<{
    label: string;
    amount: number;
    txCount: number;
  } | null>(null);

  const filteredInsights = useMemo(() => {
    if (insightFilter === 'ALL') return data.insights;
    return data.insights.filter((i) => i.type === insightFilter);
  }, [data.insights, insightFilter]);

  const { healthScore, weekendSplit, dayOfWeek, heatmapDays, sizeBuckets, topDescriptions } =
    data;

  const healthColor =
    healthScore.score >= 80
      ? '#10b981'
      : healthScore.score >= 65
      ? '#3b82f6'
      : healthScore.score >= 45
      ? '#f59e0b'
      : '#ef4444';

  // Arrange heatmap into columns of 7 days (weeks)
  const heatmapWeeks = useMemo(() => {
    const weeks: Array<Array<(typeof heatmapDays)[number] | null>> = [];
    if (heatmapDays.length === 0) return weeks;
    const leadingBlanks = heatmapDays[0].dayOfWeek;
    const flat: Array<(typeof heatmapDays)[number] | null> = [
      ...Array(leadingBlanks).fill(null),
      ...heatmapDays,
    ];
    for (let i = 0; i < flat.length; i += 7) {
      weeks.push(flat.slice(i, i + 7));
    }
    return weeks;
  }, [heatmapDays]);

  const levelClasses = [
    'bg-white/[0.04]',
    'bg-blue-500/25',
    'bg-blue-500/50',
    'bg-purple-500/70',
    'bg-rose-500/85',
  ];

  const weRatio =
    weekendSplit.weekdayAvgPerDay > 0
      ? weekendSplit.weekendAvgPerDay / weekendSplit.weekdayAvgPerDay
      : 0;

  return (
    <motion.div
      variants={staggerContainer}
      initial="initial"
      animate="animate"
      className="space-y-5"
    >
      {/* ── Health Score Breakdown ──────────────────────────────────────── */}
      <motion.div variants={fadeInUp}>
        <GlassCard glow="emerald">
          <SectionHeader
            icon={ShieldCheck}
            title="Financial Health Breakdown"
            subtitle="Composite score across 5 core money habits"
            iconColor="text-emerald-400"
          />
          <div className="flex flex-col md:flex-row gap-6 items-center">
            <ScoreRing
              score={healthScore.score}
              label={healthScore.grade}
              sublabel="out of 100"
              size={136}
              strokeWidth={11}
              color={healthColor}
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 flex-1 w-full">
              {healthScore.pillars.map((p) => (
                <div
                  key={p.label}
                  className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/5 flex flex-col justify-between gap-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                      {p.label}
                    </span>
                    <span
                      className={clsx(
                        'text-sm font-mono font-bold tabular-nums',
                        p.status === 'good'
                          ? 'text-emerald-400'
                          : p.status === 'fair'
                          ? 'text-amber-400'
                          : 'text-red-400'
                      )}
                    >
                      {p.score}
                    </span>
                  </div>
                  <div className="h-1.5 bg-white/5 rounded-full overflow-hidden">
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
                  <p className="text-[11px] text-gray-500 leading-snug">{p.detail}</p>
                </div>
              ))}
            </div>
          </div>
        </GlassCard>
      </motion.div>

      {/* ── Filterable Smart Insights Feed ──────────────────────────────── */}
      <motion.div variants={fadeInUp}>
        <GlassCard glow="purple">
          <SectionHeader
            icon={Sparkles}
            title="Smart Insights Engine"
            subtitle="100% on-device pattern detection across pace, anomalies & habits"
            iconColor="text-purple-400"
            right={
              <div className="flex flex-wrap gap-1">
                {(
                  [
                    { id: 'ALL', label: 'All' },
                    { id: 'WARNING', label: 'Alerts' },
                    { id: 'ACHIEVEMENT', label: 'Wins' },
                    { id: 'TIP', label: 'Tips' },
                    { id: 'OBSERVATION', label: 'Patterns' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    onClick={() => setInsightFilter(tab.id)}
                    className={clsx(
                      'px-2.5 py-1 text-[11px] font-semibold rounded-xl transition-colors border',
                      insightFilter === tab.id
                        ? 'bg-gradient-to-r from-blue-500 to-purple-600 text-white border-transparent'
                        : 'bg-white/5 text-gray-400 hover:text-white border-white/5'
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            }
          />
          {filteredInsights.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {filteredInsights.map((ins) => (
                <InsightCard key={ins.id} insight={ins} />
              ))}
            </div>
          ) : (
            <EmptyChart
              height="h-32"
              text="No insights match this filter in the current period"
            />
          )}
        </GlassCard>
      </motion.div>

      {/* ── Day-of-Week Pattern + Weekend vs Weekday ────────────────────── */}
      <motion.div variants={fadeInUp} className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <GlassCard className="lg:col-span-7">
          <SectionHeader
            icon={BarChart3}
            title="Day-of-Week Spending Rhythm"
            subtitle="Average spend per occurrence (Mon – Sun)"
            iconColor="text-blue-400"
          />
          {dayOfWeek.some((d) => d.total > 0) ? (
            <div className="h-[240px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={dayOfWeek}
                  margin={{ top: 8, right: 6, left: -12, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" vertical={false} />
                  <XAxis
                    dataKey="day"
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
                  <Tooltip
                    cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                    content={
                      <GlassChartTooltip
                        formatter={(val) => `${formatINR(val)} avg/day`}
                      />
                    }
                  />
                  <Bar
                    dataKey="avgPerOccurrence"
                    name="Avg Spend"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={36}
                  >
                    {dayOfWeek.map((d) => (
                      <Cell
                        key={d.day}
                        fill={d.isWeekend ? '#a855f7' : '#3b82f6'}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptyChart height="h-[240px]" />
          )}
          <div className="flex items-center gap-4 mt-2 text-[11px] text-gray-500">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-blue-500" /> Weekdays
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-purple-500" /> Weekends
            </span>
          </div>
        </GlassCard>

        {/* Weekend vs Weekday Card */}
        <GlassCard className="lg:col-span-5">
          <SectionHeader
            icon={Sun}
            title="Weekend vs Weekday"
            subtitle={
              weRatio > 0
                ? weRatio > 1.1
                  ? `Weekends are ${weRatio.toFixed(1)}× pricier per day`
                  : `Balanced spending rhythm (${weRatio.toFixed(1)}×)`
                : 'Spend distribution split'
            }
            iconColor="text-purple-400"
          />
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="p-4 rounded-2xl bg-purple-500/[0.07] border border-purple-500/20">
                <span className="text-[10px] font-bold uppercase tracking-wider text-purple-300">
                  Weekend (Sat–Sun)
                </span>
                <p className="text-xl font-bold font-mono tabular-nums text-white mt-1.5">
                  {formatCompactINR(weekendSplit.weekendAvgPerDay)}
                  <span className="text-[10px] font-normal text-gray-400">/day</span>
                </p>
                <p className="text-[11px] text-gray-400 font-mono mt-1">
                  {formatCompactINR(weekendSplit.weekendTotal)} · {weekendSplit.weekendCount} tx
                </p>
                <p className="text-[10px] text-gray-500 font-mono mt-0.5">
                  avg {formatCompactINR(weekendSplit.weekendAvgPerTx)}/tx
                </p>
              </div>
              <div className="p-4 rounded-2xl bg-blue-500/[0.07] border border-blue-500/20">
                <span className="text-[10px] font-bold uppercase tracking-wider text-blue-300">
                  Weekday (Mon–Fri)
                </span>
                <p className="text-xl font-bold font-mono tabular-nums text-white mt-1.5">
                  {formatCompactINR(weekendSplit.weekdayAvgPerDay)}
                  <span className="text-[10px] font-normal text-gray-400">/day</span>
                </p>
                <p className="text-[11px] text-gray-400 font-mono mt-1">
                  {formatCompactINR(weekendSplit.weekdayTotal)} · {weekendSplit.weekdayCount} tx
                </p>
                <p className="text-[10px] text-gray-500 font-mono mt-0.5">
                  avg {formatCompactINR(weekendSplit.weekdayAvgPerTx)}/tx
                </p>
              </div>
            </div>

            <div>
              <div className="flex justify-between text-[11px] mb-1.5 font-mono">
                <span className="text-purple-300">
                  Weekend {weekendSplit.weekendSharePct.toFixed(0)}%
                </span>
                <span className="text-blue-300">
                  Weekday {(100 - weekendSplit.weekendSharePct).toFixed(0)}%
                </span>
              </div>
              <div className="h-2.5 rounded-full bg-blue-500/40 overflow-hidden flex">
                <div
                  className="h-full bg-purple-500 transition-all duration-700"
                  style={{ width: `${weekendSplit.weekendSharePct}%` }}
                />
              </div>
              <p className="text-[10px] text-gray-500 mt-1.5">
                Since weekends are only 28.6% of the week, share above ~35% indicates weekend spikes.
              </p>
            </div>
          </div>
        </GlassCard>
      </motion.div>

      {/* ── Spending Activity Heatmap (91 days) ─────────────────────────── */}
      <motion.div variants={fadeInUp}>
        <GlassCard>
          <SectionHeader
            icon={Calendar}
            title="90-Day Spending Heatmap"
            subtitle="Daily spending intensity across the last 13 weeks"
            iconColor="text-rose-400"
            right={
              hoveredDay ? (
                <div className="text-right font-mono text-xs bg-white/5 px-3 py-1 rounded-xl border border-white/10">
                  <span className="text-gray-400">{hoveredDay.label}: </span>
                  <span className="text-white font-bold">
                    {formatINR(hoveredDay.amount)}
                  </span>
                  <span className="text-gray-500 ml-1">({hoveredDay.txCount} tx)</span>
                </div>
              ) : (
                <div className="flex items-center gap-1 text-[10px] text-gray-500">
                  <span>Less</span>
                  {levelClasses.map((cls, i) => (
                    <span key={i} className={clsx('w-3 h-3 rounded-sm', cls)} />
                  ))}
                  <span>More</span>
                </div>
              )
            }
          />
          <div className="overflow-x-auto pb-1">
            <div className="flex gap-1.5 min-w-[460px]">
              <div className="flex flex-col gap-1.5 pr-1 text-[9px] text-gray-500 font-mono justify-around">
                <span>S</span>
                <span>M</span>
                <span>T</span>
                <span>W</span>
                <span>T</span>
                <span>F</span>
                <span>S</span>
              </div>
              {heatmapWeeks.map((week, wIdx) => (
                <div key={wIdx} className="flex flex-col gap-1.5 flex-1">
                  {week.map((day, dIdx) =>
                    day ? (
                      <div
                        key={day.dateKey}
                        onMouseEnter={() =>
                          setHoveredDay({
                            label: day.label,
                            amount: day.amount,
                            txCount: day.txCount,
                          })
                        }
                        onMouseLeave={() => setHoveredDay(null)}
                        onClick={() =>
                          setHoveredDay({
                            label: day.label,
                            amount: day.amount,
                            txCount: day.txCount,
                          })
                        }
                        className={clsx(
                          'aspect-square min-w-[14px] max-w-[26px] rounded-[5px] transition-transform hover:scale-125 hover:ring-1 hover:ring-white/40 cursor-pointer',
                          levelClasses[day.level]
                        )}
                      />
                    ) : (
                      <div
                        key={`blank-${wIdx}-${dIdx}`}
                        className="aspect-square min-w-[14px] max-w-[26px]"
                      />
                    )
                  )}
                </div>
              ))}
            </div>
          </div>
        </GlassCard>
      </motion.div>

      {/* ── Ticket Size Distribution + Top Descriptions ─────────────────── */}
      <motion.div variants={fadeInUp} className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <GlassCard className="lg:col-span-6">
          <SectionHeader
            icon={Activity}
            title="Transaction Size Distribution"
            subtitle={`Median ticket: ${formatINR(data.summary.medianTicket)} · Max: ${formatINR(data.summary.maxExpense)}`}
            iconColor="text-amber-400"
          />
          {sizeBuckets.some((b) => b.count > 0) ? (
            <div className="h-[240px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={sizeBuckets}
                  margin={{ top: 8, right: 6, left: -12, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" vertical={false} />
                  <XAxis
                    dataKey="label"
                    stroke="#525252"
                    tick={{ fontSize: 10, fill: '#a1a1aa' }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    stroke="#525252"
                    tick={{ fontSize: 10, fill: '#71717a' }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                    content={
                      <GlassChartTooltip
                        formatter={(val, name) =>
                          name === 'Total' ? formatINR(val) : `${val} tx`
                        }
                      />
                    }
                  />
                  <Bar
                    dataKey="count"
                    name="Transactions"
                    fill="#f59e0b"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={36}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptyChart height="h-[240px]" />
          )}
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 mt-3">
            {sizeBuckets.map((b) => (
              <div
                key={b.label}
                className="text-center p-1.5 rounded-xl bg-white/[0.03] border border-white/5"
              >
                <p className="text-[9px] text-gray-500 truncate">{b.label}</p>
                <p className="text-[11px] font-mono font-bold text-white tabular-nums">
                  {formatCompactINR(b.total)}
                </p>
              </div>
            ))}
          </div>
        </GlassCard>

        <GlassCard className="lg:col-span-6">
          <SectionHeader
            icon={Store}
            title="Top Merchants & Descriptions"
            subtitle="Most impactful recurring descriptions"
            iconColor="text-cyan-400"
          />
          {topDescriptions.length > 0 ? (
            <div className="space-y-2.5">
              {topDescriptions.map((d, i) => {
                const max = topDescriptions[0]?.total || 1;
                return (
                  <div key={`${d.label}-${i}`} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-[10px] font-mono text-gray-500 w-4 shrink-0">
                          {i + 1}.
                        </span>
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: d.categoryColor }}
                        />
                        <span className="font-semibold text-white truncate">
                          {d.label}
                        </span>
                        <span className="text-[10px] font-mono text-gray-500 shrink-0">
                          {d.count}×
                        </span>
                      </div>
                      <span className="font-mono font-bold text-white tabular-nums shrink-0">
                        {formatINR(d.total)}
                      </span>
                    </div>
                    <div className="h-1 bg-white/5 rounded-full overflow-hidden ml-6">
                      <div
                        className="h-full rounded-full transition-all duration-500"
                        style={{
                          width: `${(d.total / max) * 100}%`,
                          backgroundColor: d.categoryColor,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <EmptyChart height="h-[240px]" text="Add descriptions to transactions to spot top merchants" />
          )}
        </GlassCard>
      </motion.div>
    </motion.div>
  );
}
