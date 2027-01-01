'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ReferenceLine,
  CartesianGrid,
} from 'recharts';
import {
  AlertTriangle,
  ArrowRight,
  PiggyBank,
  Settings2,
  Target,
  TrendingUp,
} from 'lucide-react';
import clsx from 'clsx';
import type {
  BudgetProjection,
  MonthlyProjection,
  SubscriptionSummary,
} from '@/lib/subscription-engine';

const fmtINR = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

interface Props {
  projection12m: MonthlyProjection[];
  budgetProjection: BudgetProjection;
  summary: SubscriptionSummary;
  onOpenSettings: () => void;
}

export default function ProjectionsPanel({
  projection12m,
  budgetProjection,
  summary,
  onOpenSettings,
}: Props) {
  const [selectedMonth, setSelectedMonth] = useState<MonthlyProjection | null>(
    projection12m[0] ?? null,
  );

  const activeMonth = selectedMonth
    ? projection12m.find((m) => m.monthKey === selectedMonth.monthKey) ?? projection12m[0]
    : projection12m[0];

  const capComparison =
    budgetProjection.pureSubscriptionMonthly > 0
      ? budgetProjection.pureSubscriptionMonthly
      : budgetProjection.monthlyRunRate;

  return (
    <div className="space-y-5">
      {/* Top Row: Budget Headroom + Sinking Fund */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Budget & Cap Headroom */}
        <div className="bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl p-5 border border-white/5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <Target className="w-4 h-4 text-purple-400" />
                Budget Spend Projection
              </h3>
              <p className="text-xs text-gray-400 mt-0.5">
                {budgetProjection.hasSmartBudget
                  ? `Linked to Smart Budget "${budgetProjection.smartBudgetName}"`
                  : 'Create a Smart Budget or set a monthly cap'}
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenSettings}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-semibold text-gray-200"
            >
              <Settings2 className="w-3.5 h-3.5" /> Cap
            </button>
          </div>

          {/* Dedicated Monthly Cap Meter */}
          {budgetProjection.monthlyCap ? (
            <div className="space-y-2 p-3.5 rounded-2xl bg-black/30 border border-white/5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-gray-400">Monthly Subscription Cap</span>
                <span
                  className={clsx(
                    'font-mono font-bold',
                    budgetProjection.isOverCap ? 'text-red-400' : 'text-emerald-400',
                  )}
                >
                  {fmtINR(capComparison)} / {fmtINR(budgetProjection.monthlyCap)}
                </span>
              </div>
              <div className="h-2.5 rounded-full bg-white/5 overflow-hidden">
                <div
                  className={clsx(
                    'h-full rounded-full transition-all',
                    budgetProjection.isOverCap
                      ? 'bg-gradient-to-r from-red-500 to-rose-400'
                      : (budgetProjection.capUtilizationPercent ?? 0) >= 80
                        ? 'bg-gradient-to-r from-amber-500 to-orange-400'
                        : 'bg-gradient-to-r from-emerald-500 to-cyan-400',
                  )}
                  style={{
                    width: `${Math.min(100, budgetProjection.capUtilizationPercent ?? 0)}%`,
                  }}
                />
              </div>
              <p className="text-[11px] text-gray-400">
                {budgetProjection.isOverCap
                  ? `Over cap by ${fmtINR(Math.abs(budgetProjection.capRemaining ?? 0))}/month`
                  : `${fmtINR(budgetProjection.capRemaining ?? 0)}/month remaining under your cap (${budgetProjection.capUtilizationPercent}%)`}
              </p>
            </div>
          ) : (
            <button
              type="button"
              onClick={onOpenSettings}
              className="w-full p-3.5 rounded-2xl bg-white/[0.03] hover:bg-white/[0.06] border border-dashed border-white/15 text-xs text-gray-300 text-left flex items-center justify-between"
            >
              <span>Set a dedicated monthly Subscription Cap</span>
              <ArrowRight className="w-4 h-4 text-blue-400" />
            </button>
          )}

          {/* Smart Budget ratios */}
          {budgetProjection.hasSmartBudget ? (
            <div className="grid grid-cols-2 gap-3">
              <div className="p-3.5 rounded-2xl bg-black/25 border border-white/5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                  Share of Income
                </p>
                <p className="text-xl font-bold font-mono tabular-nums text-white mt-1">
                  {budgetProjection.percentOfIncome !== undefined
                    ? `${budgetProjection.percentOfIncome}%`
                    : '—'}
                </p>
                <p className="text-[11px] text-gray-500 mt-0.5">
                  of {fmtINR(budgetProjection.monthlyIncome)}/mo
                </p>
              </div>
              <div className="p-3.5 rounded-2xl bg-black/25 border border-white/5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                  Share of Planned Spend
                </p>
                <p className="text-xl font-bold font-mono tabular-nums text-white mt-1">
                  {budgetProjection.percentOfPlannedOutflow !== undefined
                    ? `${budgetProjection.percentOfPlannedOutflow}%`
                    : '—'}
                </p>
                <p className="text-[11px] text-gray-500 mt-0.5">
                  of {fmtINR(budgetProjection.plannedBudgetOutflow)}/mo
                </p>
              </div>
            </div>
          ) : (
            <Link
              href="/budgets/smart"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-400 hover:text-blue-300"
            >
              Open Smart Budget to auto-link income & categories
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          )}

          {/* Unbudgeted Warning */}
          {budgetProjection.unbudgetedItems.length > 0 && (
            <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="text-xs text-amber-200/90 space-y-1">
                <p className="font-semibold text-amber-300">
                  {budgetProjection.unbudgetedItems.length} item
                  {budgetProjection.unbudgetedItems.length === 1 ? '' : 's'} not covered by your Smart Budget
                </p>
                <p className="text-[11px] text-amber-200/80">
                  {budgetProjection.unbudgetedItems
                    .slice(0, 4)
                    .map((i) => i.name)
                    .join(', ')}
                  {budgetProjection.unbudgetedItems.length > 4
                    ? ` +${budgetProjection.unbudgetedItems.length - 4} more`
                    : ''}
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Peak Spike & Sinking Fund Reserve */}
        <div className="bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl p-5 border border-white/5 space-y-4">
          <div>
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <PiggyBank className="w-4 h-4 text-emerald-400" />
              Sinking Fund & Peak Spikes
            </h3>
            <p className="text-xs text-gray-400 mt-0.5">
              Smooth out annual & quarterly renewals (like Prime or Insurance)
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/20">
              <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                Save Monthly
              </p>
              <p className="text-2xl font-bold font-mono tabular-nums text-white mt-1">
                {fmtINR(summary.sinkingFundMonthly)}
              </p>
              <p className="text-[11px] text-emerald-200/70 mt-1">
                for non-monthly renewals
              </p>
            </div>
            <div className="p-4 rounded-2xl bg-purple-500/10 border border-purple-500/20">
              <p className="text-[10px] font-bold uppercase tracking-wider text-purple-300">
                Peak Renewal Month
              </p>
              <p className="text-xl font-bold font-mono tabular-nums text-white mt-1">
                {budgetProjection.peakMonth
                  ? fmtINR(budgetProjection.peakMonth.totalOutflow)
                  : fmtINR(0)}
              </p>
              <p className="text-[11px] text-purple-200/70 mt-1">
                {budgetProjection.peakMonth
                  ? `${budgetProjection.peakMonth.label} (+${fmtINR(budgetProjection.peakMonth.extraAboveAvg)} vs avg)`
                  : 'No renewals yet'}
              </p>
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-black/25 border border-white/5 flex items-center justify-between text-xs">
            <div>
              <p className="text-gray-400">Pure Subscriptions vs Other Bills</p>
              <p className="text-[11px] text-gray-500 mt-0.5">
                Streaming/SaaS vs Utilities, Insurance, EMIs & SIPs
              </p>
            </div>
            <div className="text-right font-mono tabular-nums shrink-0">
              <p className="text-white font-bold">
                {fmtINR(summary.pureSubscriptionMonthly)}/mo
              </p>
              <p className="text-[11px] text-gray-400">
                +{fmtINR(summary.otherRecurringMonthly)} other
              </p>
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-black/25 border border-white/5 flex items-center justify-between text-xs">
            <span className="text-gray-400">Annualized Total Commitment</span>
            <span className="font-mono font-bold text-white">
              {fmtINR(summary.annualRunRate)}/yr
            </span>
          </div>
        </div>
      </div>

      {/* 12-Month Forecast Bar Chart */}
      <div className="bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl p-5 border border-white/5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-blue-400" />
              12-Month Renewal Forecast
            </h3>
            <p className="text-xs text-gray-400 mt-0.5">
              Click a bar to inspect exact renewals due that month · dashed line = monthly average
            </p>
          </div>
          <div className="flex items-center gap-3 text-[11px] text-gray-400">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-purple-500" /> Subscriptions
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-cyan-500" /> Bills / EMIs / SIPs
            </span>
          </div>
        </div>

        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={projection12m}
              margin={{ top: 10, right: 8, left: -10, bottom: 0 }}
              onClick={(state: any) => {
                if (state?.activePayload?.[0]?.payload) {
                  setSelectedMonth(state.activePayload[0].payload as MonthlyProjection);
                }
              }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fill: '#9ca3af', fontSize: 11 }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tick={{ fill: '#9ca3af', fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(v) => (v >= 1000 ? `₹${(v / 1000).toFixed(0)}k` : `₹${v}`)}
              />
              <Tooltip
                cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                contentStyle={{
                  backgroundColor: '#18181b',
                  border: '1px solid rgba(255,255,255,0.12)',
                  borderRadius: 16,
                  fontSize: 12,
                }}
                formatter={(value: any, name: any) => [
                  fmtINR(Number(value) || 0),
                  name === 'subscriptionsTotal' ? 'Subscriptions' : 'Other Recurring',
                ]}
              />
              {summary.monthlyRunRate > 0 && (
                <ReferenceLine
                  y={summary.monthlyRunRate}
                  stroke="#F59E0B"
                  strokeDasharray="4 4"
                  label={{
                    value: `Avg ${fmtINR(summary.monthlyRunRate)}`,
                    position: 'insideTopRight',
                    fill: '#FBBF24',
                    fontSize: 10,
                  }}
                />
              )}
              <Bar
                dataKey="subscriptionsTotal"
                stackId="a"
                fill="#8B5CF6"
                radius={[0, 0, 4, 4]}
                cursor="pointer"
              />
              <Bar
                dataKey="otherRecurringTotal"
                stackId="a"
                fill="#06B6D4"
                radius={[6, 6, 0, 0]}
                cursor="pointer"
              />
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Selected Month Drilldown */}
        {activeMonth && (
          <div className="p-4 rounded-2xl bg-black/30 border border-white/5 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-white">{activeMonth.label}</span>
                {activeMonth.isSpikeMonth && (
                  <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-[10px] font-bold text-amber-300">
                    Spike +{fmtINR(activeMonth.spikeDelta)}
                  </span>
                )}
              </div>
              <span className="text-sm font-bold font-mono text-white">
                {fmtINR(activeMonth.totalOutflow)}
              </span>
            </div>

            {activeMonth.items.length === 0 ? (
              <p className="text-xs text-gray-500">No renewals scheduled in this month.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {activeMonth.items.map((it, idx) => (
                  <div
                    key={`${it.id}-${idx}`}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/[0.03] border border-white/5"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-white truncate">{it.name}</p>
                      <p className="text-[10px] text-gray-400">
                        {new Date(it.date).toLocaleDateString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                        })}
                      </p>
                    </div>
                    <span className="text-xs font-mono font-bold text-gray-200 shrink-0">
                      {fmtINR(it.amount)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Breakdowns: By Category & By Payment Account */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <BreakdownCard title="Spend by Category" slices={summary.byCategory} />
        <BreakdownCard title="Spend by Payment Method" slices={summary.byAccount} />
      </div>
    </div>
  );
}

function BreakdownCard({
  title,
  slices,
}: {
  title: string;
  slices: SubscriptionSummary['byCategory'];
}) {
  return (
    <div className="bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl p-5 border border-white/5 space-y-3.5">
      <h3 className="text-sm font-bold text-white">{title}</h3>
      {slices.length === 0 ? (
        <p className="text-xs text-gray-500 py-4 text-center">No active commitments yet.</p>
      ) : (
        <div className="space-y-3">
          {slices.map((s) => (
            <div key={s.key} className="space-y-1">
              <div className="flex items-center justify-between text-xs gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: s.color }}
                  />
                  <span className="text-gray-200 truncate">{s.label}</span>
                  <span className="text-[10px] text-gray-500 shrink-0">({s.count})</span>
                </div>
                <div className="font-mono tabular-nums text-right shrink-0">
                  <span className="text-white font-semibold">{fmtINR(s.monthlyAmount)}/mo</span>
                  <span className="text-gray-500 text-[10px] ml-1.5">{s.sharePercent}%</span>
                </div>
              </div>
              <div className="h-1.5 rounded-full bg-white/5 overflow-hidden">
                <div
                  className="h-full rounded-full"
                  style={{ width: `${Math.max(4, s.sharePercent)}%`, backgroundColor: s.color }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
