'use client';

import clsx from 'clsx';

export interface MoneyAllocationBarProps {
  income: number;
  expense: number;
  debt: number;
  investment: number;
  /** Net cash moved into the piggy bank account in this period (already part of Cash Saved). */
  piggySaved?: number;
  /** Bank -> Credit Card transfers (debt cleared). Shown as info only; excluded from outflow to avoid double-counting. */
  creditCardPayments?: number;
  title?: string;
  subtitle?: string;
  compact?: boolean;
  className?: string;
}

const fmtINR = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

/**
 * Reusable Money Allocation Bar:
 *   Income = Living Spend (EXPENSE) + Debt (DEBT) + Investments (INVESTMENT) + Cash Saved
 *
 * When a Piggy Bank has net inflows in the period, Cash Saved is split visually
 * into Piggy Bank + Free Cash (zero double-counting: Piggy + Free Cash === Cash Saved).
 */
export default function MoneyAllocationBar({
  income,
  expense,
  debt,
  investment,
  piggySaved = 0,
  creditCardPayments = 0,
  title = 'Money Allocation',
  subtitle = 'Every rupee of income split into Living, Debt, Wealth & Cash Saved',
  compact = false,
  className,
}: MoneyAllocationBarProps) {
  const totalOutflow = expense + debt + investment;
  const cashSaved = income - totalOutflow;
  const realSavings = investment + cashSaved;

  const hasPiggySplit = piggySaved !== 0;
  // Positive piggySaved carves out of Cash Saved (zero double-counting!)
  const piggyPositive = Math.max(0, piggySaved);
  const freeCash = hasPiggySplit ? cashSaved - piggyPositive : cashSaved;

  const cashRate = income > 0 ? (cashSaved / income) * 100 : 0;
  const investRate = income > 0 ? (investment / income) * 100 : 0;
  const realRate = income > 0 ? (realSavings / income) * 100 : 0;

  const denom = Math.max(income, totalOutflow, 1);
  const expW = (Math.max(0, expense) / denom) * 100;
  const debtW = (Math.max(0, debt) / denom) * 100;
  const invW = (Math.max(0, investment) / denom) * 100;

  // Bar widths: keep Piggy + Free Cash strictly capped to positive Cash Saved slice
  const positiveCashPool = Math.max(0, cashSaved);
  const barPiggy = hasPiggySplit ? Math.min(piggyPositive, positiveCashPool) : 0;
  const barFree = hasPiggySplit ? Math.max(0, positiveCashPool - barPiggy) : positiveCashPool;
  const piggyW = (barPiggy / denom) * 100;
  const freeW = (barFree / denom) * 100;

  const slices = [
    {
      key: 'expense',
      label: 'Living',
      amount: expense,
      pct: income > 0 ? (expense / income) * 100 : 0,
      barCls: 'bg-rose-500',
      dotCls: 'bg-rose-500',
      textCls: 'text-rose-300',
      width: expW,
    },
    {
      key: 'debt',
      label: 'Debt',
      amount: debt,
      pct: income > 0 ? (debt / income) * 100 : 0,
      barCls: 'bg-purple-500',
      dotCls: 'bg-purple-500',
      textCls: 'text-purple-300',
      width: debtW,
    },
    {
      key: 'investment',
      label: 'Invested',
      amount: investment,
      pct: investRate,
      barCls: 'bg-cyan-400',
      dotCls: 'bg-cyan-400',
      textCls: 'text-cyan-300',
      width: invW,
    },
    ...(hasPiggySplit
      ? [
          {
            key: 'piggy',
            label: 'Piggy Bank',
            amount: piggySaved,
            pct: income > 0 ? (piggySaved / income) * 100 : 0,
            barCls: piggySaved >= 0 ? 'bg-pink-400' : 'bg-red-500',
            dotCls: piggySaved >= 0 ? 'bg-pink-400' : 'bg-red-500',
            textCls: piggySaved >= 0 ? 'text-pink-300' : 'text-red-400',
            width: piggyW,
          },
          {
            key: 'free-cash',
            label: freeCash >= 0 ? 'Free Cash' : 'Drawn Prior',
            amount: freeCash,
            pct: income > 0 ? (freeCash / income) * 100 : 0,
            barCls: freeCash >= 0 ? 'bg-emerald-400' : 'bg-red-500',
            dotCls: freeCash >= 0 ? 'bg-emerald-400' : 'bg-red-500',
            textCls: freeCash >= 0 ? 'text-emerald-300' : 'text-red-400',
            width: freeW,
          },
        ]
      : [
          {
            key: 'cash',
            label: cashSaved >= 0 ? 'Cash Saved' : 'Deficit',
            amount: cashSaved,
            pct: cashRate,
            barCls: cashSaved >= 0 ? 'bg-emerald-400' : 'bg-red-500',
            dotCls: cashSaved >= 0 ? 'bg-emerald-400' : 'bg-red-500',
            textCls: cashSaved >= 0 ? 'text-emerald-300' : 'text-red-400',
            width: freeW,
          },
        ]),
  ];

  return (
    <div
      className={clsx(
        'bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl shadow-2xl',
        compact ? 'p-4 space-y-3' : 'p-5 space-y-4',
        className,
      )}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className={clsx('font-bold text-white', compact ? 'text-sm' : 'text-base')}>
            {title}
          </h3>
          {!compact && <p className="text-xs text-gray-500 mt-0.5">{subtitle}</p>}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <span
            className={clsx(
              'px-2.5 py-1 rounded-xl text-[11px] font-mono font-bold border',
              realRate >= 20
                ? 'bg-emerald-500/15 border-emerald-500/25 text-emerald-300'
                : realRate >= 0
                ? 'bg-cyan-500/15 border-cyan-500/25 text-cyan-200'
                : 'bg-red-500/15 border-red-500/25 text-red-300',
            )}
          >
            Real Savings {income > 0 ? `${Math.round(realRate)}%` : '—'}
          </span>
          <span
            className={clsx(
              'px-2.5 py-1 rounded-xl text-[11px] font-mono font-bold border',
              cashSaved >= 0
                ? 'bg-white/5 border-white/10 text-gray-200'
                : 'bg-red-500/15 border-red-500/25 text-red-300',
            )}
          >
            Cash {cashSaved < 0 ? '-' : ''}
            {fmtINR(Math.abs(cashSaved))}
            {income > 0 ? ` (${Math.round(cashRate)}%)` : ''}
          </span>
        </div>
      </div>

      {/* Stacked Allocation Bar */}
      <div className="h-3 w-full bg-white/5 rounded-full overflow-hidden flex">
        {slices.map((s) =>
          s.width > 0 ? (
            <div
              key={s.key}
              className={clsx('h-full transition-all duration-700', s.barCls)}
              style={{ width: `${Math.min(100, s.width)}%` }}
              title={`${s.label}: ${fmtINR(s.amount)} (${s.pct.toFixed(1)}%)`}
            />
          ) : null,
        )}
      </div>

      {/* Legend Grid */}
      <div
        className={clsx(
          'grid grid-cols-2 gap-2.5',
          hasPiggySplit ? 'sm:grid-cols-5' : 'sm:grid-cols-4',
        )}
      >
        {slices.map((s) => (
          <div
            key={s.key}
            className="rounded-2xl bg-black/35 border border-white/5 px-3 py-2.5 min-w-0"
          >
            <div className="flex items-center justify-between gap-1.5">
              <span className="flex items-center gap-1.5 text-[11px] font-semibold text-gray-400 truncate">
                <span className={clsx('w-2 h-2 rounded-full shrink-0', s.dotCls)} />
                {s.label}
              </span>
              <span className={clsx('text-[10px] font-mono font-bold tabular-nums shrink-0', s.textCls)}>
                {income > 0 ? `${Math.round(s.pct)}%` : '—'}
              </span>
            </div>
            <p className="text-sm font-bold font-mono tabular-nums text-white mt-1 truncate">
              {s.amount < 0 ? '-' : ''}
              {fmtINR(Math.abs(s.amount))}
            </p>
          </div>
        ))}
      </div>

      {creditCardPayments > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/5 text-[11px] text-gray-400">
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-purple-400 shrink-0" />
            Card debt cleared:{' '}
            <span className="font-mono font-bold text-purple-300 tabular-nums">
              {fmtINR(creditCardPayments)}
            </span>
          </span>
          <span className="text-gray-500">
            Excluded from outflow (card purchases already counted)
          </span>
        </div>
      )}
    </div>
  );
}
