import { TrendingUp, TrendingDown, Wallet, PiggyBank } from 'lucide-react';
import { cn } from '@/lib/utils';

interface StatsRowProps {
  availableBalance: number;
  netWorth: number;
  totalIncome: number;
  totalExpense: number;
  totalInvestment?: number;
  totalDebt?: number;
  /** Cash left unallocated this period: income − expense − debt − investment */
  freeCashFlow?: number;
  cashSavingsRate?: number;
  investmentRate?: number;
  /** Real savings rate incl. investments: (investment + freeCashFlow) / income * 100 */
  savingsRate: number;
  /** Net cash moved into piggy bank during this period (subset of freeCashFlow) */
  piggySaved?: number;
  loading?: boolean;
}

const fmt = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

export default function StatsRow({
  availableBalance,
  netWorth,
  totalIncome,
  totalExpense,
  totalInvestment = 0,
  totalDebt = 0,
  freeCashFlow,
  cashSavingsRate,
  investmentRate,
  savingsRate,
  piggySaved = 0,
  loading,
}: StatsRowProps) {
  const cashSaved =
    freeCashFlow !== undefined
      ? freeCashFlow
      : totalIncome - totalExpense - totalDebt - totalInvestment;
  const cashRate =
    cashSavingsRate !== undefined
      ? cashSavingsRate
      : totalIncome > 0
      ? (cashSaved / totalIncome) * 100
      : 0;
  const investPct =
    investmentRate !== undefined
      ? investmentRate
      : totalIncome > 0
      ? (totalInvestment / totalIncome) * 100
      : 0;
  const piggyPct =
    totalIncome > 0 && piggySaved > 0
      ? Math.min(Math.max(0, cashRate), (piggySaved / totalIncome) * 100)
      : 0;
  const freeCashPct = Math.max(0, Math.max(0, cashRate) - piggyPct);
  if (loading) {
    return (
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {[1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className={cn(
              'bg-[#1c1c1e]/80 rounded-3xl p-5 border border-white/5 animate-pulse flex flex-col justify-between min-h-[128px]',
              i === 1 && 'col-span-2 lg:col-span-1'
            )}
          >
            <div className="h-3.5 w-24 bg-white/10 rounded-full" />
            <div className="space-y-2 mt-4">
              <div className="h-7 w-32 bg-white/10 rounded-lg" />
              <div className="h-3 w-20 bg-white/5 rounded-full" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
      {/* Available Balance (Hero) */}
      <div className="col-span-2 lg:col-span-1 bg-gradient-to-br from-blue-500 to-purple-600 rounded-3xl p-5 text-white shadow-xl shadow-blue-950/30 relative overflow-hidden">
        <div className="absolute -top-10 -right-10 w-28 h-28 bg-white/10 rounded-full blur-2xl pointer-events-none" />
        <div className="relative z-10 flex flex-col justify-between h-full min-h-[116px]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-blue-100 text-xs font-bold uppercase tracking-wider">
              Available Cash
            </span>
            <div className="p-1.5 bg-white/15 rounded-xl backdrop-blur-md">
              <Wallet className="w-4 h-4 text-white" />
            </div>
          </div>
          <div className="mt-3">
            <h2 className="text-3xl font-bold font-mono tabular-nums tracking-tight text-white">
              {fmt(availableBalance)}
            </h2>
            <p className="text-[11px] text-blue-100/80 font-mono mt-1">
              Net Worth {fmt(netWorth)}
            </p>
          </div>
        </div>
      </div>

      {/* Income (30D) */}
      <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-4 sm:p-5 flex flex-col justify-between min-h-[116px] hover:border-white/10 transition-colors">
        <div className="flex items-center justify-between gap-2">
          <span className="text-gray-400 text-[11px] font-bold uppercase tracking-wider">
            Income · 30D
          </span>
          <div className="p-1.5 bg-emerald-500/15 rounded-xl">
            <TrendingUp className="w-4 h-4 text-emerald-400" />
          </div>
        </div>
        <div className="mt-3">
          <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-white truncate">
            {fmt(totalIncome)}
          </p>
          <p className="text-[11px] text-emerald-400/80 mt-1">Inflows recorded</p>
        </div>
      </div>

      {/* Expense (30D) */}
      <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-4 sm:p-5 flex flex-col justify-between min-h-[116px] hover:border-white/10 transition-colors">
        <div className="flex items-center justify-between gap-2">
          <span className="text-gray-400 text-[11px] font-bold uppercase tracking-wider">
            Spent · 30D
          </span>
          <div className="p-1.5 bg-rose-500/15 rounded-xl">
            <TrendingDown className="w-4 h-4 text-rose-400" />
          </div>
        </div>
        <div className="mt-3">
          <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-white truncate">
            {fmt(totalExpense)}
          </p>
          <p className="text-[11px] text-gray-500 font-mono mt-1">
            Avg {fmt(totalExpense / 30)}/day
          </p>
        </div>
      </div>

      {/* Dual Savings Rate (30D): Real Savings (incl. Investments) + Cash Saved */}
      <div className="col-span-2 lg:col-span-1 bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-4 sm:p-5 flex flex-col justify-between min-h-[116px] hover:border-white/10 transition-colors">
        <div className="flex items-center justify-between gap-2">
          <span className="text-gray-400 text-[11px] font-bold uppercase tracking-wider">
            Real Savings Rate
          </span>
          <div className="p-1.5 bg-purple-500/15 rounded-xl">
            <PiggyBank className="w-4 h-4 text-purple-400" />
          </div>
        </div>
        <div className="mt-3">
          <div className="flex items-baseline justify-between gap-2">
            <p
              className={cn(
                'text-xl sm:text-2xl font-bold font-mono tabular-nums',
                savingsRate >= 20
                  ? 'text-emerald-400'
                  : savingsRate >= 0
                  ? 'text-amber-400'
                  : 'text-red-400'
              )}
            >
              {totalIncome > 0 ? `${Math.round(savingsRate)}%` : '—'}
            </p>
            <span
              className={cn(
                'text-[11px] font-mono tabular-nums truncate',
                cashSaved >= 0 ? 'text-emerald-300/90' : 'text-red-400'
              )}
              title="Cash left in bank after expenses, debt, and investments"
            >
              {totalIncome > 0
                ? `${cashSaved < 0 ? '-' : ''}Cash ${fmt(Math.abs(cashSaved))}`
                : 'No income'}
            </span>
          </div>
          {totalIncome > 0 && (
            <p className="text-[10px] text-gray-500 font-mono mt-0.5 truncate">
              {Math.round(investPct)}% inv ·{' '}
              {piggySaved > 0 ? (
                <>
                  <span className="text-pink-300/90">{fmt(piggySaved)} piggy</span> ·{' '}
                  {fmt(Math.max(0, cashSaved - piggySaved))} free
                </>
              ) : (
                `${Math.round(cashRate)}% cash`
              )}
            </p>
          )}
          <div className="w-full h-1.5 bg-white/5 rounded-full overflow-hidden mt-1.5 flex">
            <div
              className="h-full bg-cyan-400 transition-all duration-700"
              style={{ width: `${Math.max(0, Math.min(100, investPct))}%` }}
            />
            {piggyPct > 0 && (
              <div
                className="h-full bg-pink-400 transition-all duration-700"
                style={{ width: `${Math.max(0, Math.min(100 - Math.max(0, investPct), piggyPct))}%` }}
              />
            )}
            <div
              className={cn(
                'h-full transition-all duration-700',
                cashRate >= 0 ? 'bg-emerald-400' : 'bg-red-500'
              )}
              style={{
                width: `${Math.max(
                  0,
                  Math.min(100 - Math.max(0, investPct) - piggyPct, freeCashPct)
                )}%`,
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
