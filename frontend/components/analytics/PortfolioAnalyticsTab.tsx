'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  BarChart3,
  Briefcase,
  ExternalLink,
  Layers,
  PieChart as PieIcon,
  ShieldAlert,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Zap,
} from 'lucide-react';
import {
  computeFifoSymbolWasm,
  loadHoldingsWasm,
  type HoldingsWasmExports,
} from '@/lib/wasm/holdings-wasm';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { motion } from 'framer-motion';
import clsx from 'clsx';
import { differenceInCalendarDays } from 'date-fns';
import { fadeInUp, staggerContainer } from '@/lib/motion';
import type {
  Holding,
  PortfolioAnalytics,
  PortfolioSummary,
  StockTransaction,
} from '@/lib/portfolio/types';
import {
  calculateRiskScore,
  getPerformanceRating,
  type PortfolioInsight,
} from '@/lib/portfolio/portfolio-analytics';
import {
  ANALYTICS_COLORS,
  computeHoldingConcentration,
  computePortfolioDeploymentTimeline,
} from '@/lib/analytics-insights';
import {
  EmptyChart,
  GlassCard,
  GlassChartTooltip,
  KpiCard,
  ScoreRing,
  SectionHeader,
  formatCompactINR,
  formatINR,
} from './shared';

interface PortfolioAnalyticsTabProps {
  holdings: Holding[];
  summary: PortfolioSummary;
  analytics: PortfolioAnalytics | null;
  insights: PortfolioInsight[];
  transactions: StockTransaction[];
}

export default function PortfolioAnalyticsTab({
  holdings,
  summary,
  analytics,
  insights,
  transactions,
}: PortfolioAnalyticsTabProps) {
  const [pnlMode, setPnlMode] = useState<'PERCENT' | 'AMOUNT'>('PERCENT');
  const [holdingsWasm, setHoldingsWasm] = useState<HoldingsWasmExports | null>(null);

  useEffect(() => {
    let active = true;
    loadHoldingsWasm().then((mod) => {
      if (active && mod) setHoldingsWasm(mod);
    });
    return () => {
      active = false;
    };
  }, []);

  const wasmTaxCheck = useMemo(() => {
    if (!holdingsWasm || transactions.length === 0) return null;
    const today = new Date().toISOString().slice(0, 10);
    const bySymbol = new Map<string, StockTransaction[]>();
    for (const tx of transactions) {
      const k = `${tx.exchange}_${tx.symbol}`;
      const list = bySymbol.get(k) ?? [];
      list.push(tx);
      bySymbol.set(k, list);
    }
    let stcgShares = 0;
    let ltcgShares = 0;
    for (const list of bySymbol.values()) {
      const res = computeFifoSymbolWasm(list, today, holdingsWasm);
      stcgShares += res.stcgQty;
      ltcgShares += res.ltcgQty;
    }
    return { stcgShares, ltcgShares };
  }, [holdingsWasm, transactions]);

  const sortedHoldings = useMemo(
    () => [...holdings].sort((a, b) => b.currentValue - a.currentValue),
    [holdings]
  );

  const concentration = useMemo(
    () => computeHoldingConcentration(holdings, summary.totalCurrentValue),
    [holdings, summary.totalCurrentValue]
  );

  const deploymentTimeline = useMemo(
    () => computePortfolioDeploymentTimeline(transactions),
    [transactions]
  );

  const riskScore = useMemo(() => {
    if (holdings.length === 0 || !analytics) return 0;
    return calculateRiskScore(
      holdings,
      analytics.diversification,
      analytics.concentrationRisk
    );
  }, [holdings, analytics]);

  const rating = getPerformanceRating(summary.totalUnrealisedPnLPercent);

  const riskColor =
    riskScore >= 65 ? '#ef4444' : riskScore >= 35 ? '#f59e0b' : '#10b981';
  const riskLabel =
    riskScore >= 65 ? 'High Risk' : riskScore >= 35 ? 'Moderate' : 'Balanced';

  const allocationData = useMemo(
    () =>
      sortedHoldings.map((h, i) => ({
        name: h.symbol,
        value: Math.round(h.currentValue),
        invested: Math.round(h.investedValue),
        pnl: Math.round(h.unrealisedPnL),
        pnlPct: h.unrealisedPnLPercent,
        pct:
          summary.totalCurrentValue > 0
            ? (h.currentValue / summary.totalCurrentValue) * 100
            : 0,
        color: ANALYTICS_COLORS[i % ANALYTICS_COLORS.length],
        daysHeld: h.firstBuyDate
          ? Math.max(0, differenceInCalendarDays(new Date(), new Date(h.firstBuyDate)))
          : 0,
      })),
    [sortedHoldings, summary.totalCurrentValue]
  );

  const gainersLosers = useMemo(() => {
    return [...holdings]
      .filter((h) => h.unrealisedPnL !== 0)
      .sort((a, b) =>
        pnlMode === 'PERCENT'
          ? b.unrealisedPnLPercent - a.unrealisedPnLPercent
          : b.unrealisedPnL - a.unrealisedPnL
      )
      .slice(0, 10)
      .map((h) => ({
        symbol: h.symbol,
        value:
          pnlMode === 'PERCENT'
            ? Number(h.unrealisedPnLPercent.toFixed(2))
            : Math.round(h.unrealisedPnL),
        fill: h.unrealisedPnL >= 0 ? '#10b981' : '#f43f5e',
      }));
  }, [holdings, pnlMode]);

  if (summary.totalHoldings === 0) {
    return (
      <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-12 flex flex-col items-center justify-center gap-4 text-center">
        <div className="w-14 h-14 rounded-2xl bg-white/5 flex items-center justify-center">
          <Briefcase className="w-7 h-7 text-gray-500" />
        </div>
        <div>
          <h3 className="text-lg font-bold text-white">No Portfolio Holdings Yet</h3>
          <p className="text-sm text-gray-400 mt-1">
            Add your equity trades to unlock allocation, P&L, concentration, and deployment analytics.
          </p>
        </div>
        <Link
          href="/portfolio"
          className="flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-gradient-to-r from-blue-500 to-purple-600 text-white text-sm font-bold shadow-lg"
        >
          Open Portfolio <ExternalLink className="w-4 h-4" />
        </Link>
      </div>
    );
  }

  return (
    <motion.div
      variants={staggerContainer}
      initial="initial"
      animate="animate"
      className="space-y-5"
    >
      {holdingsWasm && (
        <div className="flex justify-end">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono bg-fuchsia-500/10 text-fuchsia-300 border border-fuchsia-500/20">
            <Zap className="w-2.5 h-2.5" />
            holdings.wasm
            {wasmTaxCheck
              ? ` · LTCG ${Math.round(wasmTaxCheck.ltcgShares)} / STCG ${Math.round(wasmTaxCheck.stcgShares)} sh`
              : ' · ready'}
          </span>
        </div>
      )}
      {/* ── Hero KPIs ───────────────────────────────────────────────────── */}
      <motion.div
        variants={fadeInUp}
        className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3"
      >
        <KpiCard
          title="Invested"
          value={formatCompactINR(summary.totalInvestment)}
          subtext={`${summary.totalHoldings} holdings`}
          icon={Layers}
          iconClass="text-blue-400"
          iconBg="bg-blue-500/15"
        />
        <KpiCard
          title="Current Value"
          value={formatCompactINR(summary.totalCurrentValue)}
          subtext={`Rating: ${rating}`}
          icon={Briefcase}
          iconClass="text-purple-400"
          iconBg="bg-purple-500/15"
        />
        <KpiCard
          title="Total P&L"
          value={formatCompactINR(summary.totalUnrealisedPnL, true)}
          subtext={`${summary.totalUnrealisedPnLPercent >= 0 ? '+' : ''}${summary.totalUnrealisedPnLPercent.toFixed(2)}% overall`}
          icon={summary.totalUnrealisedPnL >= 0 ? TrendingUp : TrendingDown}
          iconClass={
            summary.totalUnrealisedPnL >= 0 ? 'text-emerald-400' : 'text-red-400'
          }
          iconBg={
            summary.totalUnrealisedPnL >= 0
              ? 'bg-emerald-500/15'
              : 'bg-red-500/15'
          }
          highlightBorder={
            summary.totalUnrealisedPnL >= 0
              ? 'border-emerald-500/20'
              : 'border-red-500/20'
          }
        />
        <KpiCard
          title="Today P&L"
          value={formatCompactINR(analytics?.todayPnL ?? 0, true)}
          subtext={`${(analytics?.todayPnLPercent ?? 0) >= 0 ? '+' : ''}${(analytics?.todayPnLPercent ?? 0).toFixed(2)}% today`}
          icon={Activity}
          iconClass={
            (analytics?.todayPnL ?? 0) >= 0 ? 'text-emerald-400' : 'text-red-400'
          }
          iconBg={
            (analytics?.todayPnL ?? 0) >= 0
              ? 'bg-emerald-500/15'
              : 'bg-red-500/15'
          }
        />
        <KpiCard
          title="Win / Loss"
          value={`${concentration.winnersCount} / ${concentration.losersCount}`}
          subtext={`Top stock: ${concentration.top1Pct.toFixed(0)}%`}
          icon={ShieldAlert}
          iconClass="text-amber-400"
          iconBg="bg-amber-500/15"
        />
      </motion.div>

      {/* ── Risk Gauge & Portfolio Insights ─────────────────────────────── */}
      <motion.div variants={fadeInUp}>
        <GlassCard glow="purple">
          <div className="flex flex-col lg:flex-row gap-6 items-start lg:items-center">
            <div className="flex items-center gap-4 lg:pr-6 lg:border-r lg:border-white/5 w-full lg:w-auto shrink-0">
              <ScoreRing
                score={riskScore}
                label={riskLabel}
                sublabel="Risk Index"
                color={riskColor}
              />
              <div className="space-y-2.5 flex-1 lg:w-48">
                {[
                  { label: 'Top 1 Weight', val: concentration.top1Pct, warn: 40 },
                  { label: 'Top 3 Weight', val: concentration.top3Pct, warn: 75 },
                  { label: 'Top 5 Weight', val: concentration.top5Pct, warn: 90 },
                ].map((c) => (
                  <div key={c.label} className="space-y-0.5">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-gray-400">{c.label}</span>
                      <span
                        className={clsx(
                          'font-mono font-bold tabular-nums',
                          c.val > c.warn ? 'text-amber-400' : 'text-white'
                        )}
                      >
                        {c.val.toFixed(1)}%
                      </span>
                    </div>
                    <div className="h-1.5 bg-white/5 rounded-full overflow-hidden">
                      <div
                        className={clsx(
                          'h-full rounded-full transition-all duration-700',
                          c.val > c.warn ? 'bg-amber-400' : 'bg-blue-500'
                        )}
                        style={{ width: `${Math.min(100, c.val)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex-1 w-full min-w-0">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-purple-400" />
                  <span className="text-xs font-bold uppercase tracking-wider text-gray-300">
                    Portfolio Signals ({insights.length})
                  </span>
                </div>
                <Link
                  href="/portfolio"
                  className="text-xs font-semibold text-blue-400 hover:text-blue-300 flex items-center gap-1"
                >
                  Manage <ExternalLink className="w-3 h-3" />
                </Link>
              </div>
              {insights.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {insights.slice(0, 4).map((ins, i) => (
                    <div
                      key={i}
                      className={clsx(
                        'p-3 rounded-2xl border',
                        ins.type === 'warning'
                          ? 'bg-amber-500/[0.06] border-amber-500/20'
                          : ins.type === 'error'
                          ? 'bg-red-500/[0.06] border-red-500/20'
                          : ins.type === 'success'
                          ? 'bg-emerald-500/[0.06] border-emerald-500/20'
                          : 'bg-blue-500/[0.06] border-blue-500/20'
                      )}
                    >
                      <p className="text-xs font-bold text-white">{ins.title}</p>
                      <p className="text-[11px] text-gray-400 mt-0.5 leading-relaxed">
                        {ins.message}
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-gray-500">
                  Portfolio looks healthy and well-balanced with no urgent risk flags.
                </p>
              )}
            </div>
          </div>
        </GlassCard>
      </motion.div>

      {/* ── Allocation Donut + Invested vs Current ──────────────────────── */}
      <motion.div variants={fadeInUp} className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <GlassCard className="lg:col-span-5">
          <SectionHeader
            icon={PieIcon}
            title="Asset Allocation"
            subtitle="Portfolio weight by market value"
            iconColor="text-purple-400"
          />
          <div className="h-[240px] relative">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={allocationData}
                  cx="50%"
                  cy="50%"
                  innerRadius={62}
                  outerRadius={90}
                  paddingAngle={2.5}
                  dataKey="value"
                  nameKey="name"
                  stroke="none"
                >
                  {allocationData.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} style={{ outline: 'none' }} />
                  ))}
                </Pie>
                <Tooltip
                  content={
                    <GlassChartTooltip
                      formatter={(val) =>
                        `${formatINR(val)} (${((val / Math.max(1, summary.totalCurrentValue)) * 100).toFixed(1)}%)`
                      }
                    />
                  }
                />
              </PieChart>
            </ResponsiveContainer>
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <span className="text-[10px] font-bold uppercase tracking-wider text-gray-500">
                Value
              </span>
              <span className="text-lg font-bold font-mono tabular-nums text-white">
                {formatCompactINR(summary.totalCurrentValue)}
              </span>
            </div>
          </div>
        </GlassCard>

        <GlassCard className="lg:col-span-7" glow="blue">
          <SectionHeader
            icon={BarChart3}
            title="Invested vs Current Value"
            subtitle="Compare capital deployed against market value per holding"
            iconColor="text-blue-400"
          />
          <div className="h-[240px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={allocationData.slice(0, 8)}
                margin={{ top: 8, right: 6, left: -12, bottom: 0 }}
                barGap={3}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" vertical={false} />
                <XAxis
                  dataKey="name"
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
                  tickFormatter={(v) => formatCompactINR(v)}
                />
                <Tooltip content={<GlassChartTooltip />} />
                <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '8px' }} iconType="circle" />
                <Bar dataKey="invested" name="Invested" fill="#52525b" radius={[4, 4, 0, 0]} maxBarSize={20} />
                <Bar dataKey="value" name="Current" fill="#3b82f6" radius={[4, 4, 0, 0]} maxBarSize={20} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </GlassCard>
      </motion.div>

      {/* ── Gainers & Losers + Deployment Timeline ──────────────────────── */}
      <motion.div variants={fadeInUp} className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <GlassCard className="lg:col-span-6">
          <SectionHeader
            icon={Activity}
            title="Gainers & Losers"
            subtitle="Zero-baseline performance spread"
            iconColor="text-emerald-400"
            right={
              <div className="flex bg-white/5 rounded-xl p-0.5 border border-white/5">
                {(['PERCENT', 'AMOUNT'] as const).map((m) => (
                  <button
                    key={m}
                    onClick={() => setPnlMode(m)}
                    className={clsx(
                      'px-2.5 py-1 text-[11px] font-semibold rounded-lg transition-colors',
                      pnlMode === m
                        ? 'bg-gradient-to-r from-blue-500 to-purple-600 text-white'
                        : 'text-gray-400 hover:text-white'
                    )}
                  >
                    {m === 'PERCENT' ? '%' : '₹'}
                  </button>
                ))}
              </div>
            }
          />
          {gainersLosers.length > 0 ? (
            <div style={{ height: Math.max(220, gainersLosers.length * 36) }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={gainersLosers}
                  layout="vertical"
                  margin={{ top: 4, right: 20, left: 4, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" horizontal={false} />
                  <XAxis
                    type="number"
                    stroke="#525252"
                    tick={{ fontSize: 10, fill: '#71717a' }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v) =>
                      pnlMode === 'PERCENT' ? `${v}%` : formatCompactINR(v)
                    }
                  />
                  <YAxis
                    type="category"
                    dataKey="symbol"
                    width={78}
                    stroke="#a1a1aa"
                    tick={{ fontSize: 11, fill: '#e4e4e7' }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <ReferenceLine x={0} stroke="rgba(255,255,255,0.25)" />
                  <Tooltip
                    cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                    content={
                      <GlassChartTooltip
                        formatter={(val) =>
                          pnlMode === 'PERCENT'
                            ? `${val >= 0 ? '+' : ''}${val.toFixed(2)}%`
                            : formatINR(val, true)
                        }
                      />
                    }
                  />
                  <Bar dataKey="value" name={pnlMode === 'PERCENT' ? 'Return' : 'P&L'} radius={[4, 4, 4, 4]} barSize={18}>
                    {gainersLosers.map((entry) => (
                      <Cell key={entry.symbol} fill={entry.fill} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptyChart height="h-[220px]" text="No unrealised P&L variance yet" />
          )}
        </GlassCard>

        <GlassCard className="lg:col-span-6">
          <SectionHeader
            icon={TrendingUp}
            title="Capital Deployment Timeline"
            subtitle="Monthly buys vs sells"
            iconColor="text-cyan-400"
          />
          {deploymentTimeline.length > 0 ? (
            <div className="h-[240px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={deploymentTimeline}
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
                  <Bar dataKey="bought" name="Bought" fill="#3b82f6" radius={[4, 4, 0, 0]} maxBarSize={24} />
                  <Bar dataKey="sold" name="Sold" fill="#f59e0b" radius={[4, 4, 0, 0]} maxBarSize={24} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptyChart height="h-[240px]" text="No stock trade history yet" />
          )}
        </GlassCard>
      </motion.div>

      {/* ── Holdings Breakdown Table ────────────────────────────────────── */}
      <motion.div variants={fadeInUp}>
        <GlassCard>
          <SectionHeader
            icon={Layers}
            title="Holdings Detail"
            subtitle="Weight, cost basis, current value & return"
            iconColor="text-blue-400"
          />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-[10px] font-bold uppercase tracking-wider text-gray-500 border-b border-white/5">
                  <th className="text-left pb-3">Symbol</th>
                  <th className="text-right pb-3">Weight</th>
                  <th className="text-right pb-3 hidden sm:table-cell">Invested</th>
                  <th className="text-right pb-3">Current</th>
                  <th className="text-right pb-3">P&L</th>
                  <th className="text-right pb-3 hidden md:table-cell">Age</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {allocationData.map((row) => (
                  <tr key={row.name} className="hover:bg-white/[0.03] transition-colors">
                    <td className="py-3 pr-2">
                      <div className="flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: row.color }}
                        />
                        <span className="font-semibold text-white">{row.name}</span>
                      </div>
                    </td>
                    <td className="py-3 text-right font-mono text-gray-300 tabular-nums">
                      {row.pct.toFixed(1)}%
                    </td>
                    <td className="py-3 text-right font-mono text-gray-400 tabular-nums hidden sm:table-cell">
                      {formatINR(row.invested)}
                    </td>
                    <td className="py-3 text-right font-mono font-bold text-white tabular-nums">
                      {formatINR(row.value)}
                    </td>
                    <td className="py-3 text-right font-mono tabular-nums">
                      <span
                        className={clsx(
                          'font-bold block',
                          row.pnl >= 0 ? 'text-emerald-400' : 'text-red-400'
                        )}
                      >
                        {formatCompactINR(row.pnl, true)}
                      </span>
                      <span
                        className={clsx(
                          'text-[10px]',
                          row.pnl >= 0 ? 'text-emerald-500/80' : 'text-red-500/80'
                        )}
                      >
                        {row.pnlPct >= 0 ? '+' : ''}
                        {row.pnlPct.toFixed(1)}%
                      </span>
                    </td>
                    <td className="py-3 text-right font-mono text-xs text-gray-500 tabular-nums hidden md:table-cell">
                      {row.daysHeld}d
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </GlassCard>
      </motion.div>
    </motion.div>
  );
}
