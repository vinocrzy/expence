'use client';

import React from 'react';
import clsx from 'clsx';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  Info,
  Minus,
  Sparkles,
  BarChart3,
} from 'lucide-react';
import type { RichInsight } from '@/lib/analytics-insights';

// ── Currency Formatters (Indian numbering) ───────────────────────────────────

export function formatINR(value: number, signed = false): string {
  const abs = Math.abs(Math.round(value));
  const formatted = abs.toLocaleString('en-IN');
  if (value < 0) return `-₹${formatted}`;
  if (signed && value > 0) return `+₹${formatted}`;
  return `₹${formatted}`;
}

export function formatCompactINR(value: number, signed = false): string {
  const sign = value < 0 ? '-' : signed && value > 0 ? '+' : '';
  const abs = Math.abs(value);
  if (abs >= 1_00_00_000) return `${sign}₹${(abs / 1_00_00_000).toFixed(2)}Cr`;
  if (abs >= 1_00_000) return `${sign}₹${(abs / 1_00_000).toFixed(abs >= 10_00_000 ? 1 : 2)}L`;
  if (abs >= 1_000) return `${sign}₹${(abs / 1_000).toFixed(abs >= 10_000 ? 0 : 1)}k`;
  return `${sign}₹${Math.round(abs)}`;
}

// ── Dark Glass Card ──────────────────────────────────────────────────────────

interface GlassCardProps {
  children: React.ReactNode;
  className?: string;
  glow?: 'blue' | 'purple' | 'emerald' | 'amber' | 'rose' | 'none';
}

const GLOW_MAP: Record<NonNullable<GlassCardProps['glow']>, string> = {
  blue: 'bg-blue-500/10',
  purple: 'bg-purple-500/10',
  emerald: 'bg-emerald-500/10',
  amber: 'bg-amber-500/10',
  rose: 'bg-rose-500/10',
  none: '',
};

export function GlassCard({ children, className, glow = 'none' }: GlassCardProps) {
  return (
    <div
      className={clsx(
        'bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-5 shadow-2xl relative overflow-hidden',
        className
      )}
    >
      {glow !== 'none' && (
        <div
          className={clsx(
            'absolute -top-24 -right-24 w-48 h-48 rounded-full blur-3xl pointer-events-none',
            GLOW_MAP[glow]
          )}
        />
      )}
      <div className="relative z-10">{children}</div>
    </div>
  );
}

// ── Section Header ───────────────────────────────────────────────────────────

export function SectionHeader({
  icon: Icon,
  title,
  subtitle,
  iconColor = 'text-blue-400',
  right,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  subtitle?: string;
  iconColor?: string;
  right?: React.ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-3 mb-4">
      <div className="min-w-0">
        <h3 className="text-base font-bold text-white flex items-center gap-2">
          <span className="w-7 h-7 rounded-xl bg-white/5 border border-white/5 flex items-center justify-center shrink-0">
            <Icon className={clsx('w-4 h-4', iconColor)} />
          </span>
          <span className="truncate">{title}</span>
        </h3>
        {subtitle && (
          <p className="text-xs text-gray-500 mt-0.5 pl-9 truncate">{subtitle}</p>
        )}
      </div>
      {right && <div className="shrink-0">{right}</div>}
    </div>
  );
}

// ── Delta Badge ──────────────────────────────────────────────────────────────

export function DeltaBadge({
  value,
  suffix = '%',
  invert = false,
  label,
}: {
  value: number | null;
  suffix?: string;
  /** When true, negative delta is good (e.g. spending decreased). */
  invert?: boolean;
  label?: string;
}) {
  if (value === null || !Number.isFinite(value)) {
    return label ? (
      <span className="text-[11px] text-gray-500 font-medium">{label}</span>
    ) : null;
  }

  const rounded = Math.abs(value) < 0.1 ? 0 : value;
  const isZero = rounded === 0;
  const isPositive = rounded > 0;
  const isGood = invert ? !isPositive : isPositive;

  return (
    <span
      className={clsx(
        'inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-lg text-[11px] font-mono font-semibold tabular-nums',
        isZero
          ? 'bg-white/5 text-gray-400'
          : isGood
          ? 'bg-emerald-500/15 text-emerald-400'
          : 'bg-red-500/15 text-red-400'
      )}
    >
      {isZero ? (
        <Minus className="w-3 h-3" />
      ) : isPositive ? (
        <ArrowUpRight className="w-3 h-3" />
      ) : (
        <ArrowDownRight className="w-3 h-3" />
      )}
      {Math.abs(rounded).toFixed(suffix === ' pts' ? 1 : 0)}
      {suffix}
    </span>
  );
}

// ── KPI Card ─────────────────────────────────────────────────────────────────

export function KpiCard({
  title,
  value,
  subtext,
  icon: Icon,
  iconClass,
  iconBg,
  delta = null,
  deltaSuffix = '%',
  invertDelta = false,
  progressPct,
  progressColor = 'from-blue-500 to-purple-600',
  highlightBorder,
}: {
  title: string;
  value: string;
  subtext?: string;
  icon: React.ComponentType<{ className?: string }>;
  iconClass: string;
  iconBg: string;
  delta?: number | null;
  deltaSuffix?: string;
  invertDelta?: boolean;
  progressPct?: number;
  progressColor?: string;
  highlightBorder?: string;
}) {
  return (
    <div
      className={clsx(
        'bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl p-4 border shadow-xl flex flex-col justify-between gap-2.5 transition-all hover:border-white/10 active:scale-[0.98]',
        highlightBorder || 'border-white/5'
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider truncate">
          {title}
        </span>
        <div
          className={clsx(
            'w-8 h-8 rounded-2xl flex items-center justify-center shrink-0',
            iconBg
          )}
        >
          <Icon className={clsx('w-4 h-4', iconClass)} />
        </div>
      </div>

      <div>
        <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-white tracking-tight truncate">
          {value}
        </div>
        <div className="flex items-center justify-between gap-2 mt-1.5 min-h-[20px]">
          <span className="text-[11px] text-gray-500 truncate">{subtext}</span>
          <DeltaBadge value={delta} suffix={deltaSuffix} invert={invertDelta} />
        </div>
      </div>

      {typeof progressPct === 'number' && (
        <div className="w-full h-1.5 bg-white/5 rounded-full overflow-hidden">
          <div
            className={clsx(
              'h-full rounded-full bg-gradient-to-r transition-all duration-700',
              progressColor
            )}
            style={{ width: `${Math.max(0, Math.min(100, progressPct))}%` }}
          />
        </div>
      )}
    </div>
  );
}

// ── Recharts Dark Glass Tooltip ──────────────────────────────────────────────

export function GlassChartTooltip({
  active,
  payload,
  label,
  formatter,
  hideZero = false,
}: {
  active?: boolean;
  payload?: Array<{
    name?: string;
    value?: number | string;
    color?: string;
    dataKey?: string;
  }>;
  label?: string;
  formatter?: (val: number, name: string, dataKey?: string) => string;
  hideZero?: boolean;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const rows = hideZero
    ? payload.filter((p) => Number(p.value) !== 0)
    : payload;
  if (rows.length === 0) return null;

  return (
    <div className="bg-[#0b0b0d]/95 backdrop-blur-xl border border-white/10 px-3.5 py-2.5 rounded-2xl shadow-2xl min-w-[140px]">
      {label && (
        <p className="text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-1.5">
          {label}
        </p>
      )}
      <div className="space-y-1">
        {rows.map((entry, idx) => {
          const num = Number(entry.value ?? 0);
          const name = String(entry.name || entry.dataKey || '');
          const display = formatter ? formatter(num, name, entry.dataKey) : formatINR(num);
          return (
            <div key={idx} className="flex items-center justify-between gap-4 text-xs">
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: entry.color || '#3b82f6' }}
                />
                <span className="text-gray-300 truncate">{name}</span>
              </div>
              <span className="font-mono font-bold text-white tabular-nums shrink-0">
                {display}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── Health / Risk Circular Gauge ─────────────────────────────────────────────

export function ScoreRing({
  score,
  label,
  sublabel,
  size = 112,
  strokeWidth = 9,
  color = '#3b82f6',
}: {
  score: number;
  label: string;
  sublabel?: string;
  size?: number;
  strokeWidth?: number;
  color?: string;
}) {
  const clamped = Math.max(0, Math.min(100, score));
  const r = (size - strokeWidth) / 2;
  const circ = 2 * Math.PI * r;
  const dashOffset = circ - (clamped / 100) * circ;

  return (
    <div className="relative flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="rgba(255,255,255,0.06)"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={dashOffset}
          className="transition-all duration-700"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="text-2xl font-bold font-mono tabular-nums text-white leading-none">
          {Math.round(clamped)}
        </span>
        <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mt-1">
          {label}
        </span>
        {sublabel && (
          <span className="text-[9px] text-gray-500 mt-0.5">{sublabel}</span>
        )}
      </div>
    </div>
  );
}

// ── Insight Card ─────────────────────────────────────────────────────────────

export function InsightCard({
  insight,
  compact = false,
  onClick,
}: {
  insight: RichInsight;
  compact?: boolean;
  onClick?: () => void;
}) {
  const styles = {
    WARNING: {
      border: 'border-amber-500/20',
      bg: 'bg-amber-500/[0.06]',
      iconBg: 'bg-amber-500/15',
      iconColor: 'text-amber-400',
      metricBg: 'bg-amber-500/15 text-amber-300',
      Icon: AlertTriangle,
    },
    ACHIEVEMENT: {
      border: 'border-emerald-500/20',
      bg: 'bg-emerald-500/[0.06]',
      iconBg: 'bg-emerald-500/15',
      iconColor: 'text-emerald-400',
      metricBg: 'bg-emerald-500/15 text-emerald-300',
      Icon: CheckCircle2,
    },
    TIP: {
      border: 'border-purple-500/20',
      bg: 'bg-purple-500/[0.06]',
      iconBg: 'bg-purple-500/15',
      iconColor: 'text-purple-400',
      metricBg: 'bg-purple-500/15 text-purple-300',
      Icon: Sparkles,
    },
    OBSERVATION: {
      border: 'border-blue-500/20',
      bg: 'bg-blue-500/[0.06]',
      iconBg: 'bg-blue-500/15',
      iconColor: 'text-blue-400',
      metricBg: 'bg-blue-500/15 text-blue-300',
      Icon: Info,
    },
  }[insight.type];

  const Icon = styles.Icon;

  return (
    <div
      onClick={onClick}
      className={clsx(
        'rounded-2xl border transition-all',
        styles.border,
        styles.bg,
        compact ? 'p-3.5' : 'p-4',
        onClick && 'cursor-pointer hover:bg-white/10 active:scale-[0.98]'
      )}
    >
      <div className="flex items-start gap-3">
        <div
          className={clsx(
            'rounded-xl flex items-center justify-center shrink-0 mt-0.5',
            styles.iconBg,
            compact ? 'w-7 h-7' : 'w-8 h-8'
          )}
        >
          <Icon className={clsx(styles.iconColor, compact ? 'w-3.5 h-3.5' : 'w-4 h-4')} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h4 className="text-sm font-semibold text-white leading-snug">
              {insight.title}
            </h4>
            <div className="flex items-center gap-1.5 shrink-0">
              {insight.priority === 'CRITICAL' && (
                <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-md bg-red-500/20 text-red-300 border border-red-500/30">
                  Critical
                </span>
              )}
              {insight.metric && (
                <span
                  className={clsx(
                    'text-[10px] font-mono font-bold px-2 py-0.5 rounded-lg tabular-nums',
                    styles.metricBg
                  )}
                >
                  {insight.metric}
                </span>
              )}
            </div>
          </div>
          <p className="text-xs text-gray-400 mt-1 leading-relaxed">
            {insight.message}
          </p>
          {!compact && (
            <span className="inline-block text-[10px] uppercase tracking-wider text-gray-500 font-bold mt-2">
              {insight.tag}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Empty State ──────────────────────────────────────────────────────────────

export function EmptyChart({
  text = 'No data in this period',
  height = 'h-48',
}: {
  text?: string;
  height?: string;
}) {
  return (
    <div
      className={clsx(
        'flex flex-col items-center justify-center gap-2 text-gray-500',
        height
      )}
    >
      <div className="w-10 h-10 rounded-2xl bg-white/5 flex items-center justify-center">
        <BarChart3 className="w-5 h-5 opacity-40" />
      </div>
      <p className="text-xs font-medium">{text}</p>
    </div>
  );
}
