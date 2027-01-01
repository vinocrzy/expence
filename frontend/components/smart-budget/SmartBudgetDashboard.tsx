'use client';

import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import clsx from 'clsx';
import {
  Sparkles,
  ShieldCheck,
  AlertTriangle,
  TrendingUp,
  Lock,
  ShoppingBasket,
  CalendarClock,
  SlidersHorizontal,
  BarChart3,
  LayoutGrid,
  Layers,
  CheckCircle2,
  Clock,
  Info,
  Zap,
  ArrowUpRight,
  Wallet,
  Landmark,
  PiggyBank,
  PartyPopper,
  Tag,
} from 'lucide-react';
import MoneyAllocationBar from '@/components/dashboard/MoneyAllocationBar';
import {
  ResponsiveContainer,
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ReferenceLine,
} from 'recharts';
import type {
  Budget,
  Category,
  HouseholdSettings,
  SmartRangeStrategy,
  Transaction,
} from '@/lib/db-types';
import {
  CADENCE_LABELS,
  calculateSmartBudgetSnapshot,
  formatYearMonthLabel,
  simulateSmartBudget,
  type SmartInsight,
  type SmartItemSnapshot,
} from '@/lib/smart-budget-engine';
import {
  loadSmartBudgetWasm,
  runSmartBudgetStressLab,
} from '@/lib/wasm/smart-budget-wasm';
import { loadPantryWasm } from '@/lib/wasm/pantry-wasm';
import {
  suggestBudgetAdjustmentsFromPantry,
  type BudgetInflationSuggestion,
} from '@/lib/wasm/pantry-budget-bridge';
import { pantryService } from '@/lib/pantry-service';

const fmtINR = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const fmtShortINR = (n: number) => {
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 100000) return `${sign}₹${(abs / 100000).toFixed(abs % 100000 === 0 ? 0 : 1)}L`;
  if (abs >= 1000) return `${sign}₹${(abs / 1000).toFixed(abs % 1000 === 0 ? 0 : 1)}k`;
  return `${sign}₹${Math.round(abs)}`;
};

type SmartTab = 'overview' | 'buckets' | 'forecast' | 'simulator';

interface Props {
  budget: Budget;
  transactions: Transaction[];
  categories: Category[];
  viewDate: Date;
  settings?: HouseholdSettings | null;
  onEdit: () => void;
}

export default function SmartBudgetDashboard({
  budget,
  transactions,
  categories,
  viewDate,
  settings,
  onEdit,
}: Props) {
  const [tab, setTab] = useState<SmartTab>('overview');
  const [baseOnlyView, setBaseOnlyView] = useState(false);

  // What-If Simulator controls
  const [varIncomeFactor, setVarIncomeFactor] = useState(1);
  const [varExpenseFactor, setVarExpenseFactor] = useState(1);
  const [simStrategy, setSimStrategy] = useState<SmartRangeStrategy>('CONSERVATIVE');
  const [extraGoal, setExtraGoal] = useState(0);
  const [wasmReady, setWasmReady] = useState(false);
  const [mcSeed, setMcSeed] = useState(20261230);
  const [inflationSuggestions, setInflationSuggestions] = useState<BudgetInflationSuggestion[]>([]);

  useEffect(() => {
    let active = true;
    loadSmartBudgetWasm().then((mod) => {
      if (active && mod) setWasmReady(true);
    });
    return () => {
      active = false;
    };
  }, []);

  // Cross-feature Blood Wasm bridge: Pantry price inflation -> Smart Budget suggestions
  useEffect(() => {
    if (tab !== 'simulator' || !budget.householdId) return;
    let active = true;
    (async () => {
      try {
        const [pantryWasm, items, ledger] = await Promise.all([
          loadPantryWasm(),
          pantryService.getItems(budget.householdId),
          pantryService.getLedger(budget.householdId),
        ]);
        if (!active) return;
        const suggestions = suggestBudgetAdjustmentsFromPantry(
          budget,
          items,
          ledger,
          { minInflationPct: 5 },
          pantryWasm,
        );
        setInflationSuggestions(suggestions);
      } catch {
        if (active) setInflationSuggestions([]);
      }
    })();
    return () => {
      active = false;
    };
  }, [tab, budget]);

  const stressLab = useMemo(
    () =>
      runSmartBudgetStressLab(budget, viewDate, {
        horizonMonths: 12,
        strategyOverride: simStrategy,
        trials: 5000,
        seed: BigInt(mcSeed),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [budget, viewDate, simStrategy, mcSeed, wasmReady],
  );

  const snap = useMemo(
    () =>
      calculateSmartBudgetSnapshot(
        budget,
        transactions,
        categories,
        viewDate,
        settings,
      ),
    [budget, transactions, categories, viewDate, settings],
  );

  const sim = useMemo(
    () =>
      simulateSmartBudget(budget, {
        variableIncomeFactor: varIncomeFactor,
        variableExpenseFactor: varExpenseFactor,
        rangeStrategy: simStrategy,
        extraMonthlyGoal: extraGoal,
      }),
    [budget, varIncomeFactor, varExpenseFactor, simStrategy, extraGoal],
  );

  const activeIncome = baseOnlyView
    ? snap.guaranteedIncomeTotal
    : snap.expectedIncomeTotal;
  const activeCashSaved = baseOnlyView
    ? snap.projectedCashSavedBaseOnly
    : snap.projectedCashSavedFull;
  const activeCashRate = baseOnlyView
    ? snap.cashSavingsRateBaseOnlyPct
    : snap.cashSavingsRateFullPct;
  const activeRealSavings = baseOnlyView
    ? snap.projectedRealSavingsBaseOnly
    : snap.projectedRealSavingsFull;
  const activeRealSavingsRate = baseOnlyView
    ? snap.realSavingsRateBaseOnlyPct
    : snap.realSavingsRateFullPct;

  const statusPill = (itemSnap: SmartItemSnapshot) => {
    const isInvestment = itemSnap.item.bucket === 'INVESTMENT';
    const map: Record<
      SmartItemSnapshot['status'],
      { label: string; cls: string }
    > = {
      ON_TRACK: {
        label: isInvestment ? 'Target Pending' : 'On Track',
        cls: 'bg-blue-500/15 text-blue-300 border-blue-500/20',
      },
      NEAR_LIMIT: { label: 'Near Limit', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/25' },
      OVER_BUDGET: { label: 'Over Plan', cls: 'bg-red-500/15 text-red-300 border-red-500/25' },
      PAID: { label: 'Paid', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25' },
      GOAL_MET: { label: 'Goal Met', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25' },
      DUE_NOW: { label: 'Due This Month', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/25' },
      RESERVING: {
        label: isInvestment
          ? `${itemSnap.percentUsed}% Funded`
          : itemSnap.monthsUntilDue === 1
          ? 'Due Next Mo'
          : `Due in ${itemSnap.monthsUntilDue} mo`,
        cls: isInvestment
          ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/20'
          : 'bg-purple-500/15 text-purple-300 border-purple-500/20',
      },
      READY: { label: 'Funded', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25' },
      UNDERFUNDED: { label: 'Shortfall', cls: 'bg-red-500/15 text-red-300 border-red-500/25' },
      SAVED_BUFFER: {
        label: `Saved ${fmtINR(itemSnap.varianceFromCeiling)}`,
        cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25',
      },
    };
    const cfg = map[itemSnap.status];
    return (
      <span
        className={clsx(
          'px-2 py-0.5 rounded-full text-[10px] font-bold border whitespace-nowrap',
          cfg.cls,
        )}
      >
        {cfg.label}
      </span>
    );
  };

  const renderInsightCard = (insight: SmartInsight) => {
    const styles = {
      success: 'bg-emerald-500/10 border-emerald-500/20 text-emerald-100',
      info: 'bg-blue-500/10 border-blue-500/20 text-blue-100',
      warning: 'bg-amber-500/10 border-amber-500/25 text-amber-100',
      danger: 'bg-red-500/10 border-red-500/25 text-red-100',
    };
    const Icon =
      insight.category === 'OCCASION'
        ? PartyPopper
        : insight.severity === 'success'
        ? ShieldCheck
        : insight.severity === 'danger' || insight.severity === 'warning'
        ? AlertTriangle
        : Info;
    const iconColor =
      insight.category === 'OCCASION' && insight.severity === 'info'
        ? 'text-pink-400'
        : insight.severity === 'success'
        ? 'text-emerald-400'
        : insight.severity === 'danger'
        ? 'text-red-400'
        : insight.severity === 'warning'
        ? 'text-amber-400'
        : 'text-blue-400';

    return (
      <div
        key={insight.id}
        className={clsx(
          'p-4 rounded-2xl border flex items-start gap-3',
          styles[insight.severity],
        )}
      >
        <Icon className={clsx('w-4 h-4 shrink-0 mt-0.5', iconColor)} />
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-bold text-white">{insight.title}</p>
            {insight.metric && (
              <span className={clsx('text-xs font-mono font-bold shrink-0', iconColor)}>
                {insight.metric}
              </span>
            )}
          </div>
          <p className="text-xs text-gray-300/90 mt-1 leading-relaxed">
            {insight.description}
          </p>
        </div>
      </div>
    );
  };

  const renderItemCard = (itemSnap: SmartItemSnapshot) => {
    const isSinking = itemSnap.item.bucket === 'SINKING';
    const isOccasion = itemSnap.isOccasion;
    const isVariable = itemSnap.item.bucket === 'VARIABLE';
    const isDebt = itemSnap.item.bucket === 'DEBT';
    const isInvestment = itemSnap.item.bucket === 'INVESTMENT';
    const isRange = itemSnap.item.amountMode === 'RANGE';

    const progressPct = isSinking
      ? itemSnap.occurrenceTarget > 0
        ? Math.min(
            100,
            Math.round(
              ((itemSnap.isDueThisMonth && itemSnap.actualSpent > 0
                ? itemSnap.actualSpent
                : itemSnap.reserveSavedSoFar) /
                itemSnap.occurrenceTarget) *
                100,
            ),
          )
        : 0
      : Math.min(100, itemSnap.percentUsed);

    const barColor = isInvestment
      ? itemSnap.status === 'GOAL_MET'
        ? 'bg-emerald-400'
        : 'bg-gradient-to-r from-cyan-400 to-emerald-400'
      : itemSnap.status === 'OVER_BUDGET'
      ? 'bg-red-500'
      : itemSnap.status === 'SAVED_BUFFER' || itemSnap.status === 'PAID' || itemSnap.status === 'READY'
      ? 'bg-emerald-500'
      : itemSnap.status === 'NEAR_LIMIT' || itemSnap.status === 'DUE_NOW'
      ? 'bg-amber-400'
      : isDebt
      ? 'bg-purple-500'
      : isOccasion
      ? 'bg-gradient-to-r from-pink-500 to-rose-400'
      : isSinking
      ? 'bg-indigo-500'
      : isVariable
      ? 'bg-gradient-to-r from-cyan-400 to-blue-500'
      : 'bg-blue-500';

    return (
      <div
        key={itemSnap.item.id}
        className="bg-black/40 border border-white/5 rounded-2xl p-4 space-y-3"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-bold text-white truncate">
                {itemSnap.item.name}
              </p>
              {statusPill(itemSnap)}
              {isOccasion && itemSnap.item.isVariableDate && (
                <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-pink-500/15 text-pink-300 border border-pink-500/20 whitespace-nowrap">
                  Variable Date
                </span>
              )}
              {isOccasion && itemSnap.isCatchUpRequired && (
                <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/25 whitespace-nowrap">
                  Save {fmtINR(itemSnap.runwayMonthlyNeeded)}/mo
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-gray-400 mt-1">
              {isSinking && (
                <span>
                  {CADENCE_LABELS[itemSnap.item.cadenceMonths]} · Next:{' '}
                  <strong className="text-gray-200">
                    {formatYearMonthLabel(itemSnap.nextDueYM)}
                  </strong>
                </span>
              )}
              {isRange && (
                <span className="font-mono text-gray-400">
                  Range {fmtINR(itemSnap.occurrenceMin)}–{fmtINR(itemSnap.occurrenceMax)}
                </span>
              )}
              {itemSnap.categoryName && (
                <span className="text-gray-500">
                  · {itemSnap.categoryIcon ? `${itemSnap.categoryIcon} ` : ''}
                  {itemSnap.categoryName}
                </span>
              )}
              {isOccasion && itemSnap.item.matchTags && itemSnap.item.matchTags.length > 0 && (
                <span className="inline-flex items-center gap-1 text-[10px] text-pink-300/80">
                  <Tag className="w-2.5 h-2.5" />
                  {itemSnap.item.matchTags.slice(0, 2).join(', ')}
                </span>
              )}
            </div>
          </div>

          <div className="text-right shrink-0 font-mono tabular-nums">
            {isSinking ? (
              <>
                <p className="text-sm font-bold text-white">
                  {itemSnap.isDueThisMonth && itemSnap.actualSpent > 0
                    ? fmtINR(itemSnap.actualSpent)
                    : fmtINR(itemSnap.reserveSavedSoFar)}
                </p>
                <p className="text-[10px] text-gray-500">
                  of {fmtINR(itemSnap.occurrenceTarget)} · {fmtINR(itemSnap.monthlyPlanned)}/mo
                </p>
              </>
            ) : (
              <>
                <p className="text-sm font-bold text-white">
                  {fmtINR(itemSnap.actualSpent)}
                </p>
                <p className="text-[10px] text-gray-500">
                  of {fmtINR(itemSnap.monthlyPlanned)}/mo
                </p>
              </>
            )}
          </div>
        </div>

        {/* Progress Bar (+ Day-of-Month pace marker for Variable items) */}
        <div className="relative h-2 bg-white/5 rounded-full overflow-hidden">
          <div
            className={clsx('h-full rounded-full transition-all duration-500', barColor)}
            style={{ width: `${progressPct}%` }}
          />
          {isVariable && snap.expectedPacePct > 0 && snap.expectedPacePct < 100 && (
            <div
              className="absolute top-0 bottom-0 w-0.5 bg-white/60"
              style={{ left: `${snap.expectedPacePct}%` }}
              title={`Day-of-month pace: ${snap.expectedPacePct}%`}
            />
          )}
        </div>

        <div className="flex items-center justify-between text-[11px] text-gray-500">
          <span>
            {isInvestment
              ? itemSnap.remaining > 0
                ? `${fmtINR(itemSnap.remaining)} more to hit goal`
                : `Goal met${itemSnap.remaining < 0 ? ` (+${fmtINR(Math.abs(itemSnap.remaining))} bonus!)` : '!'}`
              : isSinking
              ? itemSnap.isDueThisMonth && itemSnap.actualSpent > 0
                ? itemSnap.varianceFromCeiling > 0 && isRange
                  ? `Under max by ${fmtINR(itemSnap.varianceFromCeiling)}${isOccasion ? ' · stays in pool' : ''}`
                  : 'Settled for this cycle'
                : isOccasion && itemSnap.isCatchUpRequired
                ? `Catch-up: ${fmtINR(itemSnap.runwayMonthlyNeeded)}/mo now (steady ${fmtINR(itemSnap.monthlyPlanned)}/mo)`
                : `Reserve target: ${fmtINR(itemSnap.monthlyPlanned)}/mo`
              : itemSnap.remaining >= 0
              ? `${fmtINR(itemSnap.remaining)} left`
              : `Over by ${fmtINR(Math.abs(itemSnap.remaining))}`}
          </span>
          {itemSnap.matchedTransactions.length > 0 && (
            <span>
              {itemSnap.matchedTransactions.length} tx matched
            </span>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex bg-[#1c1c1e]/80 backdrop-blur-xl p-1 rounded-2xl border border-white/5 overflow-x-auto">
          {(
            [
              { id: 'overview', label: 'Overview', icon: LayoutGrid },
              { id: 'buckets', label: 'Buckets', icon: Layers },
              { id: 'forecast', label: '12M Forecast', icon: BarChart3 },
              { id: 'simulator', label: 'What-If', icon: SlidersHorizontal },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={clsx(
                  'flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap',
                  tab === t.id
                    ? 'bg-gradient-to-r from-blue-500/25 to-purple-500/25 text-white border border-blue-500/30'
                    : 'text-gray-400 hover:text-white border border-transparent',
                )}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        <button
          onClick={onEdit}
          className="px-3.5 py-2 rounded-2xl bg-[#1c1c1e]/80 border border-white/10 text-xs font-bold text-gray-300 hover:text-white transition-colors"
        >
          Configure Plan
        </button>
      </div>

      {/* ────────────────────── TAB 1: OVERVIEW ────────────────────── */}
      {tab === 'overview' && (
        <div className="space-y-6">
          {/* Hero Surplus & Stress-Test Card */}
          <div className="bg-gradient-to-br from-blue-600/90 via-indigo-600/90 to-purple-700/90 rounded-3xl p-6 shadow-2xl shadow-blue-950/40 relative overflow-hidden">
            <div className="absolute -right-12 -top-12 w-52 h-52 bg-white/10 rounded-full blur-3xl pointer-events-none" />
            <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-5">
              <div>
                <div className="flex items-center gap-2 mb-2">
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white/15 text-white text-[10px] font-bold uppercase tracking-wider">
                    <Sparkles className="w-3 h-3" /> Dual Savings Plan
                  </span>
                  <span className="text-xs text-blue-100/90">
                    {baseOnlyView ? 'Base Salary Stress Test' : 'Full Expected Income'}
                  </span>
                </div>
                <p className="text-4xl sm:text-5xl font-bold font-mono tabular-nums text-white tracking-tight">
                  {activeRealSavingsRate}%
                  <span className="text-base font-sans font-medium text-blue-100/85 ml-2">
                    Real Savings Rate
                  </span>
                </p>
                <p className="text-xs text-blue-100/90 mt-2 leading-relaxed">
                  <strong className="font-mono">{fmtINR(activeRealSavings)}</strong> saved total ={' '}
                  <strong className="font-mono">{fmtINR(snap.investmentTotal)}</strong> invested +{' '}
                  <strong className="font-mono">
                    {activeCashSaved < 0 ? '-' : ''}
                    {fmtINR(Math.abs(activeCashSaved))}
                  </strong>{' '}
                  cash left ({activeCashRate}%) · out of{' '}
                  <strong className="font-mono">{fmtINR(activeIncome)}</strong>
                </p>
              </div>

              {/* Base-Salary Stress Test Toggle */}
              <div className="flex flex-col items-start md:items-end gap-2 shrink-0">
                <div className="inline-flex bg-black/30 backdrop-blur-xl p-1 rounded-2xl border border-white/15">
                  <button
                    onClick={() => setBaseOnlyView(false)}
                    className={clsx(
                      'px-3 py-1.5 rounded-xl text-xs font-bold transition-all',
                      !baseOnlyView
                        ? 'bg-white text-black'
                        : 'text-white/75 hover:text-white',
                    )}
                  >
                    Full ({fmtShortINR(snap.expectedIncomeTotal)})
                  </button>
                  <button
                    onClick={() => setBaseOnlyView(true)}
                    className={clsx(
                      'px-3 py-1.5 rounded-xl text-xs font-bold transition-all',
                      baseOnlyView
                        ? 'bg-white text-black'
                        : 'text-white/75 hover:text-white',
                    )}
                  >
                    Base Only ({fmtShortINR(snap.guaranteedIncomeTotal)})
                  </button>
                </div>
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-white/90">
                  {snap.isBaseIncomeSelfSufficient ? (
                    <>
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-300" />
                      100% safe even if freelance = ₹0
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-300" />
                      Needs variable income to balance
                    </>
                  )}
                </span>
              </div>
            </div>
          </div>

          {/* 4-Slice Planned Allocation Bar */}
          <MoneyAllocationBar
            income={activeIncome}
            expense={snap.livingExpenseOutflow}
            debt={snap.debtTotal}
            investment={snap.investmentTotal}
            title={baseOnlyView ? 'Planned Allocation (Base Salary Only)' : 'Planned Monthly Allocation'}
            subtitle="Living (Fixed + Dynamic + Sinking) · Debt / EMIs · Investments · Cash Saved"
          />

          {/* Bucket Summary Grid */}
          <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 sm:gap-4">
            <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-4 space-y-1.5">
              <div className="flex items-center justify-between text-blue-400">
                <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                  Fixed Living
                </span>
                <Lock className="w-4 h-4" />
              </div>
              <p className="text-xl font-bold font-mono tabular-nums text-white">
                {fmtINR(snap.fixedTotal)}
              </p>
              <p className="text-[11px] text-gray-500">
                {fmtINR(snap.actualFixedSpent)} paid
              </p>
            </div>

            <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-4 space-y-1.5">
              <div className="flex items-center justify-between text-emerald-400">
                <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                  Dynamic
                </span>
                <ShoppingBasket className="w-4 h-4" />
              </div>
              <p className="text-xl font-bold font-mono tabular-nums text-white">
                {fmtINR(snap.variableTotal)}
              </p>
              <p className="text-[11px] text-gray-500">
                {fmtINR(snap.actualVariableSpent)} spent · ~{fmtINR(snap.dailySafeVariableSpend)}/d
              </p>
            </div>

            <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-4 space-y-1.5">
              <div className="flex items-center justify-between text-indigo-400">
                <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                  Sinking
                </span>
                <CalendarClock className="w-4 h-4" />
              </div>
              <p className="text-xl font-bold font-mono tabular-nums text-white">
                {fmtINR(snap.sinkingReserveTotal)}
                <span className="text-xs text-gray-500 font-sans">/mo</span>
              </p>
              <p className="text-[11px] text-gray-500">
                {snap.sinkingBillsDueThisMonth > 0
                  ? `${fmtINR(snap.sinkingBillsDueThisMonth)} due now`
                  : 'No bill due now'}
              </p>
            </div>

            <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-purple-500/20 rounded-3xl p-4 space-y-1.5">
              <div className="flex items-center justify-between text-purple-400">
                <span className="text-[10px] font-bold uppercase tracking-wider text-purple-300">
                  Debt / EMIs
                </span>
                <Landmark className="w-4 h-4" />
              </div>
              <p className="text-xl font-bold font-mono tabular-nums text-white">
                {fmtINR(snap.debtTotal)}
              </p>
              <p className="text-[11px] text-gray-500">
                {fmtINR(snap.actualDebtPaid)} paid
              </p>
            </div>

            <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-cyan-500/20 rounded-3xl p-4 space-y-1.5">
              <div className="flex items-center justify-between text-cyan-400">
                <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-300">
                  Invest Goals
                </span>
                <PiggyBank className="w-4 h-4" />
              </div>
              <p className="text-xl font-bold font-mono tabular-nums text-white">
                {fmtINR(snap.investmentTotal)}
              </p>
              <p className="text-[11px] text-cyan-300/80">
                {fmtINR(snap.actualInvestmentPaid)} invested
              </p>
            </div>

            <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-4 space-y-1.5">
              <div className="flex items-center justify-between text-emerald-400">
                <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                  Safe-to-Spend
                </span>
                <Wallet className="w-4 h-4" />
              </div>
              <p
                className={clsx(
                  'text-xl font-bold font-mono tabular-nums',
                  snap.safeToSpendRemaining >= 0 ? 'text-emerald-400' : 'text-red-400',
                )}
              >
                {fmtINR(snap.safeToSpendRemaining)}
              </p>
              <p className="text-[11px] text-gray-500">
                After bills, debt & goals
              </p>
            </div>
          </div>

          {/* Income Streams Pulse + Smart Insights */}
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
            {/* Income Streams */}
            <div className="lg:col-span-2 bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-emerald-400" />
                  Income Streams
                </h3>
                <span className="text-xs font-mono text-gray-400">
                  {fmtINR(snap.actualIncomeReceived)} / {fmtINR(snap.expectedIncomeTotal)}
                </span>
              </div>

              <div className="space-y-3">
                {snap.incomeStatuses.map((inc) => {
                  const pct =
                    inc.monthlyExpected > 0
                      ? Math.min(100, Math.round((inc.actualReceived / inc.monthlyExpected) * 100))
                      : 0;
                  return (
                    <div key={inc.source.id} className="bg-black/40 border border-white/5 rounded-2xl p-3.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-white truncate">
                            {inc.source.name}
                          </p>
                          <span
                            className={clsx(
                              'inline-flex items-center gap-1 text-[10px] font-bold',
                              inc.source.isGuaranteed ? 'text-emerald-400' : 'text-amber-400',
                            )}
                          >
                            {inc.source.isGuaranteed ? (
                              <>
                                <CheckCircle2 className="w-3 h-3" /> Guaranteed
                              </>
                            ) : (
                              <>
                                <Zap className="w-3 h-3" /> Variable
                              </>
                            )}
                          </span>
                        </div>
                        <div className="text-right font-mono tabular-nums shrink-0">
                          <p className="text-sm font-bold text-white">
                            {fmtINR(inc.actualReceived)}
                          </p>
                          <p className="text-[10px] text-gray-500">
                            of {fmtINR(inc.monthlyExpected)}
                          </p>
                        </div>
                      </div>
                      <div className="h-1.5 bg-white/5 rounded-full overflow-hidden">
                        <div
                          className={clsx(
                            'h-full rounded-full transition-all',
                            inc.source.isGuaranteed ? 'bg-emerald-500' : 'bg-amber-400',
                          )}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
                {snap.incomeStatuses.length === 0 && (
                  <p className="text-xs text-gray-500">
                    No income sources configured yet. Tap Configure Plan to add salary & freelance streams.
                  </p>
                )}
              </div>

              {snap.nextSpikeMonth && (
                <button
                  onClick={() => setTab('forecast')}
                  className="w-full p-3.5 rounded-2xl bg-purple-500/10 border border-purple-500/25 flex items-center justify-between gap-3 text-left hover:bg-purple-500/15 transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Clock className="w-4 h-4 text-purple-300 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-white truncate">
                        Next Spike: {snap.nextSpikeMonth.label} ({fmtINR(snap.nextSpikeMonth.sinkingBillsDue)})
                      </p>
                      <p className="text-[10px] text-purple-200/80 truncate">
                        {snap.nextSpikeMonth.dueBillNames.join(' + ')}
                      </p>
                    </div>
                  </div>
                  <ArrowUpRight className="w-4 h-4 text-purple-300 shrink-0" />
                </button>
              )}

              {/* Occasion Radar / Quiet Month Awareness */}
              {snap.occasionItems.length > 0 && (
                <button
                  onClick={() => setTab(snap.isQuietMonth ? 'forecast' : 'buckets')}
                  className={clsx(
                    'w-full p-3.5 rounded-2xl border flex items-center justify-between gap-3 text-left transition-colors',
                    snap.isQuietMonth
                      ? 'bg-emerald-500/10 border-emerald-500/25 hover:bg-emerald-500/15'
                      : 'bg-pink-500/10 border-pink-500/25 hover:bg-pink-500/15',
                  )}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <PartyPopper
                      className={clsx(
                        'w-4 h-4 shrink-0',
                        snap.isQuietMonth ? 'text-emerald-300' : 'text-pink-300',
                      )}
                    />
                    <div className="min-w-0">
                      {snap.isQuietMonth ? (
                        <>
                          <p className="text-xs font-bold text-white truncate">
                            Quiet Month · No Occasions Due
                          </p>
                          <p className="text-[10px] text-emerald-200/80 truncate">
                            {snap.nextOccasion
                              ? `Great time to save for ${snap.nextOccasion.item.name} (${formatYearMonthLabel(snap.nextOccasion.nextDueYM)})`
                              : 'Extra room in your monthly plan'}
                          </p>
                        </>
                      ) : snap.nextOccasion ? (
                        <>
                          <p className="text-xs font-bold text-white truncate">
                            {snap.nextOccasion.item.name} ·{' '}
                            {snap.nextOccasion.monthsUntilDue === 0
                              ? 'This Month'
                              : snap.nextOccasion.monthsUntilDue === 1
                              ? 'Next Month'
                              : `In ${snap.nextOccasion.monthsUntilDue} mo`}
                          </p>
                          <p className="text-[10px] text-pink-200/80 truncate">
                            {fmtINR(snap.nextOccasion.reserveSavedSoFar)} /{' '}
                            {fmtINR(snap.nextOccasion.occurrenceTarget)} saved
                            {snap.nextOccasion.isCatchUpRequired
                              ? ` · Save ${fmtINR(snap.nextOccasion.runwayMonthlyNeeded)}/mo`
                              : ''}
                          </p>
                        </>
                      ) : null}
                    </div>
                  </div>
                  <ArrowUpRight
                    className={clsx(
                      'w-4 h-4 shrink-0',
                      snap.isQuietMonth ? 'text-emerald-300' : 'text-pink-300',
                    )}
                  />
                </button>
              )}
            </div>

            {/* Smart Guidance Insights */}
            <div className="lg:col-span-3 bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-purple-400" />
                  Smart Guidance & Alerts
                </h3>
                <span className="text-[11px] text-gray-500">
                  Day {snap.daysElapsed} of {snap.daysInMonth}
                </span>
              </div>
              <div className="space-y-2.5">
                {snap.insights.map(renderInsightCard)}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ────────────────────── TAB 2: BUCKETS ────────────────────── */}
      {tab === 'buckets' && (
        <div className="space-y-6">
          {/* Investments & Wealth Goals (inverted emerald goal semantics!) */}
          <section className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-cyan-500/20 rounded-3xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/25 flex items-center justify-center text-cyan-300">
                  <PiggyBank className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">Investments &amp; Wealth Goals</h3>
                  <p className="text-[11px] text-gray-400">
                    Gold, SIP, Stocks &amp; FD — reaching ≥100% is a win and counts toward your Real Savings Rate.
                  </p>
                </div>
              </div>
              <span className="text-xs font-mono text-cyan-300 font-bold">
                {fmtINR(snap.actualInvestmentPaid)} / {fmtINR(snap.investmentTotal)}
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {snap.investmentItems.map(renderItemCard)}
            </div>
            {snap.investmentItems.length === 0 && (
              <p className="text-xs text-gray-500">No investment goals configured yet. Add Gold/SIP goals in Configure Plan.</p>
            )}
          </section>

          {/* Debt & Loan Obligations */}
          <section className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-purple-500/20 rounded-3xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-purple-500/15 border border-purple-500/25 flex items-center justify-center text-purple-300">
                  <Landmark className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">Debt &amp; Loan Repayments</h3>
                  <p className="text-[11px] text-gray-400">
                    Mandatory EMIs &amp; credit debt outflows — tracked separately from living expenses.
                  </p>
                </div>
              </div>
              <span className="text-xs font-mono text-purple-300 font-bold">
                {fmtINR(snap.actualDebtPaid)} / {fmtINR(snap.debtTotal)}
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {snap.debtItems.map(renderItemCard)}
            </div>
            {snap.debtItems.length === 0 && (
              <p className="text-xs text-gray-500">No debt or EMI obligations added yet.</p>
            )}
          </section>

          {/* Special Occasions & Seasonal Funds */}
          {snap.occasionItems.length > 0 && (
            <section className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-pink-500/20 rounded-3xl p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-pink-500/15 border border-pink-500/25 flex items-center justify-center text-pink-300">
                    <PartyPopper className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-white">
                      Special Occasions &amp; Seasonal Fund
                    </h3>
                    <p className="text-[11px] text-gray-400">
                      Steady target {fmtINR(snap.occasionReserveTotal)}/mo
                      {snap.occasionRunwayMonthlyTotal > snap.occasionReserveTotal * 1.15
                        ? ` · Catch-up now: ${fmtINR(snap.occasionRunwayMonthlyTotal)}/mo`
                        : ' · Keeps heavy months stress-free'}
                    </p>
                  </div>
                </div>
                <span className="text-xs font-mono text-pink-300 font-bold shrink-0">
                  {snap.occasionDueThisMonth > 0
                    ? `${fmtINR(snap.occasionDueThisMonth)} due this mo`
                    : 'Quiet Month'}
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {snap.occasionItems.map(renderItemCard)}
              </div>
            </section>
          )}

          {/* Sinking Funds (Periodic Bills) */}
          <section className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-purple-500/15 border border-purple-500/20 flex items-center justify-center text-purple-400">
                  <CalendarClock className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">Periodic Bills &amp; Sinking Funds</h3>
                  <p className="text-[11px] text-gray-400">
                    Reserve {fmtINR(snap.billSinkingReserveTotal)}/mo so bi-monthly &amp; quarterly bills never shock your budget.
                  </p>
                </div>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {snap.sinkingBillItems.map(renderItemCard)}
            </div>
            {snap.sinkingBillItems.length === 0 && (
              <p className="text-xs text-gray-500">No periodic bills added yet.</p>
            )}
          </section>

          {/* Dynamic Monthly Essentials */}
          <section className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
                  <ShoppingBasket className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">Dynamic Monthly Essentials</h3>
                  <p className="text-[11px] text-gray-400">
                    White marker shows day-of-month pace ({snap.expectedPacePct}%).
                  </p>
                </div>
              </div>
              <span className="text-xs font-mono text-emerald-400 font-bold">
                {fmtINR(snap.actualVariableSpent)} / {fmtINR(snap.variableTotal)}
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {snap.variableItems.map(renderItemCard)}
            </div>
          </section>

          {/* Fixed Monthly Commitments */}
          <section className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-500/15 border border-blue-500/20 flex items-center justify-center text-blue-400">
                  <Lock className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">Fixed Monthly Commitments</h3>
                  <p className="text-[11px] text-gray-400">
                    Predictable EMIs, rent & bills locked at {fmtINR(snap.fixedTotal)}/mo.
                  </p>
                </div>
              </div>
              <span className="text-xs font-mono text-blue-400 font-bold">
                {fmtINR(snap.actualFixedSpent)} / {fmtINR(snap.fixedTotal)}
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {snap.fixedItems.map(renderItemCard)}
            </div>
          </section>

          {/* Unplanned Expenses */}
          {snap.unplannedExpenses.amount > 0 && (
            <section className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-amber-500/20 rounded-3xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-amber-300 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4" /> Unmatched / Unplanned Spending
                </h3>
                <span className="font-mono font-bold text-amber-300 text-sm">
                  {fmtINR(snap.unplannedExpenses.amount)}
                </span>
              </div>
              <p className="text-xs text-gray-400">
                These expenses didn&apos;t match a linked category or keyword in your plan. Edit item keywords to auto-track them.
              </p>
              <div className="divide-y divide-white/5 max-h-56 overflow-y-auto">
                {snap.unplannedExpenses.transactions.slice(0, 10).map((tx) => (
                  <div key={tx.id} className="flex items-center justify-between py-2 text-xs">
                    <span className="text-gray-200 truncate pr-3">
                      {tx.description || 'Expense'}
                    </span>
                    <span className="font-mono text-white shrink-0">
                      {fmtINR(tx.amount)}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* ────────────────────── TAB 3: 12M FORECAST ────────────────────── */}
      {tab === 'forecast' && (
        <div className="space-y-6">
          <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-white">
                  12-Month Cashflow, Bills &amp; Occasions
                </h3>
                <p className="text-xs text-gray-400">
                  Spot quiet low-spend months (save ahead!) and heavy occasion/bill spikes. Dashed line is your smoothed plan ({fmtINR(snap.monthlyPlannedOutflow)}/mo).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[10px] font-bold text-gray-400">
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-blue-500" /> Base Monthly
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-amber-400" /> Periodic Bills
                </span>
                {snap.occasionItems.length > 0 && (
                  <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-pink-500" /> Occasions
                  </span>
                )}
                <span className="flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-emerald-400" /> Reserve Pool
                </span>
              </div>
            </div>

            {/* Quiet vs Heavy vs Peak 12-Month Intensity Strip */}
            {snap.occasionItems.length > 0 && (
              <div className="grid grid-cols-4 sm:grid-cols-6 lg:grid-cols-12 gap-1.5">
                {snap.forecast.map((m) => {
                  const pillCls =
                    m.monthIntensity === 'PEAK'
                      ? 'bg-pink-500/20 border-pink-500/35 text-pink-200'
                      : m.monthIntensity === 'HEAVY'
                      ? 'bg-amber-500/15 border-amber-500/30 text-amber-200'
                      : m.monthIntensity === 'QUIET'
                      ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-200'
                      : 'bg-white/[0.03] border-white/10 text-gray-300';
                  const tagText =
                    m.monthIntensity === 'PEAK'
                      ? 'Peak'
                      : m.monthIntensity === 'HEAVY'
                      ? 'Heavy'
                      : m.monthIntensity === 'QUIET'
                      ? 'Quiet'
                      : 'Normal';
                  return (
                    <div
                      key={m.yearMonth}
                      className={clsx(
                        'rounded-xl border px-2 py-1.5 text-center',
                        pillCls,
                      )}
                      title={
                        m.dueOccasionNames.length > 0
                          ? `${m.label}: ${m.dueOccasionNames.join(', ')} (${fmtINR(m.occasionSpendDue)})`
                          : `${m.label}: ${tagText}`
                      }
                    >
                      <p className="text-[10px] font-bold text-white/90 truncate">
                        {m.label.split(' ')[0]}
                      </p>
                      <p className="text-[9px] font-semibold opacity-90">{tagText}</p>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={snap.forecast} margin={{ top: 10, right: 12, left: -8, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
                  <XAxis dataKey="label" tick={{ fill: '#9ca3af', fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis
                    tickFormatter={(v) => fmtShortINR(Number(v))}
                    tick={{ fill: '#9ca3af', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#09090b',
                      borderColor: 'rgba(255,255,255,0.12)',
                      borderRadius: '14px',
                      fontSize: '12px',
                      color: '#fff',
                    }}
                    formatter={(value: any, name: any) => [fmtINR(Number(value)), name]}
                  />
                  <ReferenceLine
                    y={snap.monthlyPlannedOutflow}
                    stroke="#a855f7"
                    strokeDasharray="4 4"
                    label={{ value: 'Smoothed', fill: '#c084fc', fontSize: 10, position: 'insideTopRight' }}
                  />
                  <Bar
                    dataKey="nonSinkingOutflow"
                    stackId="outflow"
                    name="Base Monthly"
                    fill="#3b82f6"
                    radius={[0, 0, 0, 0]}
                    maxBarSize={32}
                  />
                  <Bar
                    dataKey="essentialSinkingBillsDue"
                    stackId="outflow"
                    name="Periodic Bills"
                    fill="#f59e0b"
                    radius={snap.occasionItems.length === 0 ? [8, 8, 0, 0] : [0, 0, 0, 0]}
                    maxBarSize={32}
                  />
                  {snap.occasionItems.length > 0 && (
                    <Bar
                      dataKey="occasionSpendDue"
                      stackId="outflow"
                      name="Special Occasions"
                      fill="#ec4899"
                      radius={[8, 8, 0, 0]}
                      maxBarSize={32}
                    />
                  )}
                  <Line
                    type="monotone"
                    dataKey="reservePoolBalance"
                    name="Sinking & Occasion Pool"
                    stroke="#34d399"
                    strokeWidth={2.5}
                    dot={{ r: 3, fill: '#34d399' }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Month-by-Month Schedule Table */}
          <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl overflow-hidden">
            <div className="px-5 py-4 border-b border-white/5 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-white">
                Upcoming Bills &amp; Occasions Calendar
              </h3>
              {snap.sinkingItems.length > 0 && (
                <span
                  className={clsx(
                    'px-2.5 py-0.5 rounded-full text-[10px] font-bold border',
                    snap.occasionPoolMinBalance >= 0
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25'
                      : 'bg-amber-500/15 text-amber-300 border-amber-500/25',
                  )}
                >
                  {snap.occasionPoolMinBalance >= 0
                    ? `Pool Healthy (Min ${fmtINR(snap.occasionPoolMinBalance)})`
                    : `Pool Dip Alert (${fmtINR(snap.occasionPoolMinBalance)})`}
                </span>
              )}
            </div>
            <div className="divide-y divide-white/5">
              {snap.forecast.map((m) => (
                <div
                  key={m.yearMonth}
                  className={clsx(
                    'px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs',
                    m.monthIntensity === 'PEAK'
                      ? 'bg-pink-500/[0.07]'
                      : m.isSpikeMonth || m.monthIntensity === 'HEAVY'
                      ? 'bg-amber-500/[0.06]'
                      : m.monthIntensity === 'QUIET'
                      ? 'bg-emerald-500/[0.03]'
                      : '',
                  )}
                >
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="font-bold text-white w-16 shrink-0">{m.label}</span>
                    {m.monthIntensity === 'PEAK' && (
                      <span className="px-2 py-0.5 rounded-full bg-pink-500/20 text-pink-300 text-[10px] font-bold shrink-0">
                        PEAK
                      </span>
                    )}
                    {m.monthIntensity === 'HEAVY' && (
                      <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[10px] font-bold shrink-0">
                        {m.dueOccasionNames.length > 0 ? 'OCCASION' : 'SPIKE'}
                      </span>
                    )}
                    {m.monthIntensity === 'QUIET' && (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 text-[10px] font-bold shrink-0">
                        QUIET
                      </span>
                    )}
                    <span className="text-gray-400 truncate">
                      {m.dueBillNames.length > 0
                        ? m.dueBillNames.join(' · ')
                        : m.monthIntensity === 'QUIET'
                        ? 'No occasions — great month to save ahead'
                        : 'Regular monthly bills only'}
                    </span>
                  </div>
                  <div className="flex items-center gap-4 font-mono tabular-nums shrink-0 sm:ml-auto">
                    <span className="text-gray-300">
                      Out: <strong className="text-white">{fmtINR(m.totalCashOutflow)}</strong>
                    </span>
                    <span
                      className={clsx(
                        'font-bold w-24 text-right',
                        m.netCashflow >= 0 ? 'text-emerald-400' : 'text-red-400',
                      )}
                    >
                      {m.netCashflow >= 0 ? '+' : ''}
                      {fmtINR(m.netCashflow)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ────────────────────── TAB 4: WHAT-IF SIMULATOR ────────────────────── */}
      {tab === 'simulator' && (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
          <div className="lg:col-span-3 bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-6 space-y-6">
            <div>
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-purple-400" />
                Live Scenario Stress-Tester
              </h3>
              <p className="text-xs text-gray-400 mt-1">
                Drag sliders to test freelance dry spells, grocery inflation, or range-bill strategies.
              </p>
            </div>

            {/* Variable Income Slider */}
            <div className="space-y-2">
              <div className="flex justify-between text-xs">
                <span className="font-bold text-gray-300">Variable / Freelance Income</span>
                <span className="font-mono font-bold text-amber-300">
                  {Math.round(varIncomeFactor * 100)}% ({fmtINR(snap.variableIncomeTotal * varIncomeFactor)})
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1.5}
                step={0.1}
                value={varIncomeFactor}
                onChange={(e) => setVarIncomeFactor(Number(e.target.value))}
                className="w-full accent-amber-400"
              />
              <div className="flex justify-between text-[10px] text-gray-500">
                <span>₹0 (Worst Case)</span>
                <span>100% (Expected)</span>
                <span>150% (Great Month)</span>
              </div>
            </div>

            {/* Dynamic Expenses Slider */}
            <div className="space-y-2">
              <div className="flex justify-between text-xs">
                <span className="font-bold text-gray-300">Dynamic Essentials (Fuel, Veg, Fruit, Meat)</span>
                <span className="font-mono font-bold text-cyan-300">
                  {Math.round(varExpenseFactor * 100)}% ({fmtINR(sim.variable)})
                </span>
              </div>
              <input
                type="range"
                min={0.7}
                max={1.6}
                step={0.05}
                value={varExpenseFactor}
                onChange={(e) => setVarExpenseFactor(Number(e.target.value))}
                className="w-full accent-cyan-400"
              />
              <div className="flex justify-between text-[10px] text-gray-500">
                <span>-30%</span>
                <span>Baseline</span>
                <span>+60% Inflation</span>
              </div>
            </div>

            {/* Range Bill Mode */}
            <div className="space-y-2">
              <span className="text-xs font-bold text-gray-300 block">
                Range-Based Bills Mode (e.g. EB ₹3k–₹5k)
              </span>
              <div className="grid grid-cols-3 gap-2">
                {(['MINIMUM', 'AVERAGE', 'CONSERVATIVE'] as SmartRangeStrategy[]).map(
                  (mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setSimStrategy(mode)}
                      className={clsx(
                        'py-2.5 px-3 rounded-xl text-xs font-bold border transition-all',
                        simStrategy === mode
                          ? 'bg-purple-500/20 border-purple-500/50 text-purple-200'
                          : 'bg-black/40 border-white/5 text-gray-400 hover:text-white',
                      )}
                    >
                      {mode === 'MINIMUM'
                        ? 'Min (Low)'
                        : mode === 'AVERAGE'
                        ? 'Average'
                        : 'Max (Safe)'}
                    </button>
                  ),
                )}
              </div>
            </div>

            {/* Extra Goal / Loan Prepay Slider */}
            <div className="space-y-2">
              <div className="flex justify-between text-xs">
                <span className="font-bold text-gray-300">Extra Loan Prepay / SIP Goal</span>
                <span className="font-mono font-bold text-emerald-300">
                  {fmtINR(extraGoal)}/mo
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={50000}
                step={1000}
                value={extraGoal}
                onChange={(e) => setExtraGoal(Number(e.target.value))}
                className="w-full accent-emerald-400"
              />
            </div>

            <button
              type="button"
              onClick={() => {
                setVarIncomeFactor(1);
                setVarExpenseFactor(1);
                setSimStrategy('CONSERVATIVE');
                setExtraGoal(0);
              }}
              className="text-xs font-bold text-gray-400 hover:text-white transition-colors"
            >
              Reset to baseline
            </button>
          </div>

          {/* Simulation Result Card */}
          <motion.div
            layout
            className={clsx(
              'lg:col-span-2 rounded-3xl p-6 border flex flex-col justify-between gap-6',
              sim.afterGoalLeftover >= 0
                ? 'bg-gradient-to-br from-emerald-500/15 to-blue-600/10 border-emerald-500/25'
                : 'bg-gradient-to-br from-red-500/15 to-orange-600/10 border-red-500/30',
            )}
          >
            <div>
              <span
                className={clsx(
                  'inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full border mb-4',
                  sim.afterGoalLeftover >= 0
                    ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                    : 'bg-red-500/15 border-red-500/30 text-red-300',
                )}
              >
                {sim.afterGoalLeftover >= 0 ? (
                  <>
                    <ShieldCheck className="w-3 h-3" /> Scenario Sustainable
                  </>
                ) : (
                  <>
                    <AlertTriangle className="w-3 h-3" /> Monthly Deficit
                  </>
                )}
              </span>

              <p className="text-xs text-gray-400">Simulated Real Savings Rate</p>
              <p className="text-4xl font-bold font-mono tabular-nums text-white mt-1">
                {sim.savingsRatePct}%
              </p>
              <p
                className={clsx(
                  'text-xs font-mono mt-1',
                  sim.deltaFromBaseline >= 0 ? 'text-emerald-400' : 'text-amber-400',
                )}
              >
                {fmtINR(sim.realSavings)} total ({fmtINR(sim.investment)} inv + {sim.afterGoalLeftover < 0 ? '-' : ''}
                {fmtINR(Math.abs(sim.afterGoalLeftover))} cash · {sim.cashSavingsRatePct}%)
              </p>
            </div>

            <div className="space-y-2.5 text-xs border-t border-white/10 pt-4 font-mono">
              <div className="flex justify-between">
                <span className="text-gray-400 font-sans">Income</span>
                <span className="text-white">{fmtINR(sim.income)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-400 font-sans">Fixed Living</span>
                <span className="text-white">-{fmtINR(sim.fixed)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-400 font-sans">Debt / EMIs</span>
                <span className="text-purple-300">-{fmtINR(sim.debt)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-400 font-sans">Dynamic Essentials</span>
                <span className="text-white">-{fmtINR(sim.variable)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-400 font-sans">Sinking Reserves</span>
                <span className="text-white">-{fmtINR(sim.sinkingReserve)}</span>
              </div>
              <div className="flex justify-between text-cyan-300">
                <span className="font-sans">Investments (Gold/SIP)</span>
                <span>-{fmtINR(sim.investment)}</span>
              </div>
              {extraGoal > 0 && (
                <div className="flex justify-between text-emerald-300">
                  <span className="font-sans">Extra Prepay / SIP</span>
                  <span>-{fmtINR(extraGoal)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-white/10 pt-2.5 text-sm font-bold">
                <span className="text-white font-sans">Free Cash Left</span>
                <span
                  className={
                    sim.afterGoalLeftover >= 0 ? 'text-emerald-400' : 'text-red-400'
                  }
                >
                  {sim.afterGoalLeftover < 0 ? '-' : ''}
                  {fmtINR(Math.abs(sim.afterGoalLeftover))}
                </span>
              </div>
            </div>

            {/* Blood + WebAssembly Stress Lab */}
            <div className="mt-5 pt-4 border-t border-white/10 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5 text-fuchsia-400" />
                  <span className="text-[11px] font-bold text-white uppercase tracking-wider">
                    Stress Lab
                  </span>
                </div>
                <span
                  className={clsx(
                    'px-2 py-0.5 rounded-full text-[10px] font-mono border',
                    stressLab.engine === 'wasm'
                      ? 'bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/25'
                      : 'bg-white/5 text-gray-400 border-white/10',
                  )}
                >
                  {stressLab.engine === 'wasm'
                    ? `Blood Wasm · ${stressLab.elapsedMs.toFixed(2)} ms`
                    : 'TS fallback'}
                </span>
              </div>

              <div className="rounded-xl bg-black/30 border border-white/5 p-3 flex items-center justify-between">
                <div>
                  <p className="text-[10px] text-gray-400">Optimal Sinking Reserve</p>
                  <p className="text-[10px] text-gray-500">
                    Min monthly so pool stays ≥ ₹0
                  </p>
                </div>
                <span className="text-sm font-mono font-bold text-purple-300 tabular-nums">
                  {fmtINR(stressLab.minSinkingMonthly)}/mo
                </span>
              </div>

              {stressLab.trials > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] text-gray-400">
                    <span>{stressLab.trials.toLocaleString('en-IN')} Monte Carlo runs</span>
                    <button
                      type="button"
                      onClick={() => setMcSeed((s) => s + 1)}
                      className="text-fuchsia-300 hover:text-fuchsia-200 underline underline-offset-2"
                    >
                      Re-roll
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 text-center font-mono">
                    <div className="rounded-lg bg-red-500/10 border border-red-500/20 py-1.5 px-1">
                      <p className="text-[9px] font-sans text-red-300/80">P10 (Low)</p>
                      <p className="text-[11px] font-bold text-red-200 tabular-nums">
                        {fmtShortINR(stressLab.p10Surplus)}
                      </p>
                    </div>
                    <div className="rounded-lg bg-blue-500/10 border border-blue-500/20 py-1.5 px-1">
                      <p className="text-[9px] font-sans text-blue-300/80">P50 (Mid)</p>
                      <p className="text-[11px] font-bold text-blue-200 tabular-nums">
                        {fmtShortINR(stressLab.p50Surplus)}
                      </p>
                    </div>
                    <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/20 py-1.5 px-1">
                      <p className="text-[9px] font-sans text-emerald-300/80">P90 (High)</p>
                      <p className="text-[11px] font-bold text-emerald-200 tabular-nums">
                        {fmtShortINR(stressLab.p90Surplus)}
                      </p>
                    </div>
                  </div>
                  <p className="text-[10px] text-gray-400 text-right font-mono">
                    {stressLab.positiveRatePct.toFixed(1)}% months cashflow-positive
                  </p>
                </div>
              )}

              {inflationSuggestions.length > 0 && (
                <div className="rounded-xl bg-amber-500/10 border border-amber-500/20 p-3 space-y-2">
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="font-semibold text-amber-300 flex items-center gap-1">
                      <TrendingUp className="w-3 h-3" /> Pantry Price Drift
                    </span>
                    <span className="font-mono text-amber-300/70">
                      {inflationSuggestions[0].engine === 'wasm' ? 'Pantry Wasm' : 'TS'}
                    </span>
                  </div>
                  {inflationSuggestions.slice(0, 3).map((s) => (
                    <div
                      key={s.smartItemId}
                      className="flex items-center justify-between gap-2 text-[11px]"
                    >
                      <span className="text-gray-200 truncate">
                        {s.smartItemName}{' '}
                        <span className="text-amber-300 font-mono">
                          +{s.inflationPct.toFixed(1)}%
                        </span>
                      </span>
                      <span className="font-mono text-gray-300 whitespace-nowrap tabular-nums">
                        {fmtShortINR(s.currentMaxAmount)} →{' '}
                        <strong className="text-amber-200">
                          {fmtShortINR(s.suggestedMaxAmount)}
                        </strong>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}
