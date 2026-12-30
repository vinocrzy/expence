'use client';

import { useEffect, useState } from 'react';
import clsx from 'clsx';
import {
  AlertTriangle,
  BarChart2,
  CheckCircle2,
  Info,
  Layers,
  Zap,
} from 'lucide-react';
import { loadReportsWasm } from '@/lib/wasm/reports-wasm';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { GlassCard, GlassChartTooltip, formatCompactINR, formatINR } from '@/components/analytics/shared';
import type { ReportBreakdownSection, ReportChart, ReportInsight, ReportKPI, ReportTone } from '@/lib/reports';

function formatKpiDisplay(kpi: ReportKPI): string {
  if (typeof kpi.value === 'string') return kpi.value;
  switch (kpi.format) {
    case 'currency':
      return formatINR(kpi.value, false);
    case 'signed_currency':
      return formatINR(kpi.value, true);
    case 'percent':
      return `${kpi.value.toFixed(1)}%`;
    case 'signed_percent':
      return `${kpi.value > 0 ? '+' : ''}${kpi.value.toFixed(1)}%`;
    case 'number':
      return kpi.value.toLocaleString('en-IN');
    default:
      return String(kpi.value);
  }
}

const TONE_CLASSES: Record<ReportTone, { border: string; value: string; dot: string }> = {
  neutral: { border: 'border-white/5', value: 'text-white', dot: 'bg-gray-400' },
  positive: { border: 'border-emerald-500/20', value: 'text-emerald-300', dot: 'bg-emerald-400' },
  negative: { border: 'border-rose-500/20', value: 'text-rose-300', dot: 'bg-rose-400' },
  warning: { border: 'border-amber-500/20', value: 'text-amber-300', dot: 'bg-amber-400' },
  info: { border: 'border-blue-500/20', value: 'text-blue-300', dot: 'bg-blue-400' },
  purple: { border: 'border-purple-500/20', value: 'text-purple-300', dot: 'bg-purple-400' },
};

export function ReportKpiGrid({ kpis }: { kpis: ReportKPI[] }) {
  const [wasmReady, setWasmReady] = useState(false);

  useEffect(() => {
    let active = true;
    loadReportsWasm().then((mod) => {
      if (active && mod) setWasmReady(true);
    });
    return () => {
      active = false;
    };
  }, []);

  if (!kpis.length) return null;
  return (
    <div className="space-y-2">
      {wasmReady && (
        <div className="flex justify-end">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono bg-fuchsia-500/10 text-fuchsia-300 border border-fuchsia-500/20">
            <Zap className="w-2.5 h-2.5" /> reports.wasm ready
          </span>
        </div>
      )}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      {kpis.map((kpi) => {
        const tone = TONE_CLASSES[kpi.tone || 'neutral'];
        return (
          <div
            key={kpi.id}
            className={clsx(
              'bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl p-4 border shadow-xl flex flex-col justify-between gap-2',
              tone.border
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider truncate">
                {kpi.label}
              </span>
              <span className={clsx('w-2 h-2 rounded-full shrink-0', tone.dot)} />
            </div>
            <div>
              <div
                className={clsx(
                  'text-lg sm:text-xl font-bold font-mono tabular-nums tracking-tight truncate',
                  tone.value
                )}
                title={formatKpiDisplay(kpi)}
              >
                {formatKpiDisplay(kpi)}
              </div>
              {kpi.subtext && (
                <p className="text-[11px] text-gray-500 mt-1 truncate">{kpi.subtext}</p>
              )}
            </div>
          </div>
        );
      })}
      </div>
    </div>
  );
}

export function ReportInsightsStrip({ insights }: { insights: ReportInsight[] }) {
  if (!insights.length) return null;
  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
      {insights.map((ins, idx) => {
        const styles =
          ins.tone === 'positive'
            ? {
                border: 'border-emerald-500/20 bg-emerald-500/[0.06]',
                icon: 'text-emerald-400',
                Icon: CheckCircle2,
              }
            : ins.tone === 'warning'
            ? {
                border: 'border-amber-500/20 bg-amber-500/[0.06]',
                icon: 'text-amber-400',
                Icon: AlertTriangle,
              }
            : {
                border: 'border-blue-500/20 bg-blue-500/[0.06]',
                icon: 'text-blue-400',
                Icon: Info,
              };
        const Icon = styles.Icon;
        return (
          <div
            key={idx}
            className={clsx('rounded-2xl border p-3.5 flex items-start gap-2.5', styles.border)}
          >
            <Icon className={clsx('w-4 h-4 shrink-0 mt-0.5', styles.icon)} />
            <div className="min-w-0">
              <p className="text-xs font-bold text-white leading-snug">{ins.title}</p>
              <p className="text-[11px] text-gray-400 mt-0.5 leading-relaxed">{ins.detail}</p>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function ReportChartPanel({ chart }: { chart?: ReportChart }) {
  if (!chart || !chart.data.length) return null;
  const isPercentSeries = chart.series[0]?.label.includes('%');

  return (
    <GlassCard glow="blue">
      <div className="flex items-start justify-between gap-3 mb-4">
        <div>
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <BarChart2 className="w-4 h-4 text-blue-400" />
            {chart.title}
          </h3>
          {chart.subtitle && <p className="text-[11px] text-gray-500 mt-0.5">{chart.subtitle}</p>}
        </div>
      </div>

      <div className="w-full h-64">
        <ResponsiveContainer width="100%" height="100%">
          {chart.kind === 'HORIZONTAL_BAR' ? (
            <BarChart
              data={chart.data}
              layout="vertical"
              margin={{ top: 4, right: 20, left: 10, bottom: 4 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" horizontal={false} />
              <XAxis
                type="number"
                tick={{ fill: '#9ca3af', fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(v) =>
                  isPercentSeries ? `${Number(v).toFixed(0)}%` : formatCompactINR(Number(v))
                }
              />
              <YAxis
                type="category"
                dataKey="name"
                width={100}
                tick={{ fill: '#d1d5db', fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(v) => {
                  const s = String(v);
                  return s.length > 14 ? `${s.slice(0, 13)}…` : s;
                }}
              />
              <Tooltip
                cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                content={
                  <GlassChartTooltip
                    formatter={(val) =>
                      isPercentSeries ? `${val.toFixed(2)}%` : formatINR(val)
                    }
                  />
                }
              />
              <Bar dataKey={chart.series[0].key} name={chart.series[0].label} radius={[0, 8, 8, 0]} maxBarSize={22}>
                {chart.data.map((entry, idx) => (
                  <Cell key={idx} fill={String(entry.color || chart.series[0].color)} />
                ))}
              </Bar>
            </BarChart>
          ) : (
            <BarChart data={chart.data} margin={{ top: 4, right: 12, left: 0, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" vertical={false} />
              <XAxis
                dataKey="name"
                tick={{ fill: '#9ca3af', fontSize: 11 }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tick={{ fill: '#9ca3af', fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                width={56}
                tickFormatter={(v) => formatCompactINR(Number(v))}
              />
              <Tooltip
                cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                content={<GlassChartTooltip formatter={(val) => formatINR(val)} />}
              />
              {chart.series.length > 1 && (
                <Legend
                  wrapperStyle={{ fontSize: '11px', color: '#9ca3af' }}
                  iconType="circle"
                />
              )}
              {chart.series.map((s) => (
                <Bar
                  key={s.key}
                  dataKey={s.key}
                  name={s.label}
                  fill={s.color}
                  radius={[6, 6, 0, 0]}
                  maxBarSize={28}
                />
              ))}
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>
    </GlassCard>
  );
}

export function ReportBreakdownsPanel({ breakdowns }: { breakdowns: ReportBreakdownSection[] }) {
  if (!breakdowns.length) return null;
  return (
    <div className={clsx('grid grid-cols-1 gap-4', breakdowns.length > 1 && 'lg:grid-cols-2')}>
      {breakdowns.slice(0, 2).map((section) => (
        <GlassCard key={section.id} className="p-4 sm:p-5">
          <div className="flex items-center justify-between mb-3">
            <h4 className="text-sm font-bold text-white flex items-center gap-2">
              <Layers className="w-4 h-4 text-purple-400" />
              {section.title}
            </h4>
            <span className="text-xs font-mono font-bold text-gray-300 tabular-nums">
              {formatINR(section.total)}
            </span>
          </div>
          <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
            {section.items.slice(0, 10).map((item) => (
              <div key={item.id} className="space-y-1">
                <div className="flex items-center justify-between text-xs gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: item.color || '#3b82f6' }}
                    />
                    <span className="text-gray-200 truncate">{item.label}</span>
                    <span className="text-[10px] text-gray-500 font-mono shrink-0">
                      ({item.count})
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 font-mono tabular-nums">
                    <span className="text-white font-semibold">{formatINR(item.amount)}</span>
                    <span className="text-[10px] text-gray-400 w-10 text-right">
                      {item.percentage.toFixed(1)}%
                    </span>
                  </div>
                </div>
                <div className="w-full h-1.5 rounded-full bg-white/5 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{
                      width: `${Math.max(2, Math.min(100, item.percentage))}%`,
                      backgroundColor: item.color || '#3b82f6',
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </GlassCard>
      ))}
    </div>
  );
}
