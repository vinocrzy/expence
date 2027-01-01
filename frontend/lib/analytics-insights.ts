/**
 * Deep Analytics & Insights Engine (100% local-first, pure functions)
 *
 * Computes period-over-period comparisons, cumulative spend pacing,
 * moving averages, category trends/movers, day-of-week & heatmap behavior,
 * ticket-size distribution, payment method splits, budget performance,
 * financial health scoring, and ranked actionable insights.
 *
 * Always respects `category.isUnaccountable` (including split portions).
 */

import {
  format,
  eachDayOfInterval,
  startOfDay,
  endOfDay,
  startOfMonth,
  endOfMonth,
  subDays,
  subMonths,
  differenceInCalendarDays,
  getDay,
} from 'date-fns';
import type {
  Transaction,
  Category,
  Account,
  CreditCard,
  Budget,
  HouseholdSettings,
} from './db-types';
import {
  computeCashFlowBreakdown,
  computeCreditCardPayments,
  getUnaccountableCategoryIds,
} from './analytics';
import { getBudgetPeriodWindow, calculateBudgetSpent } from './budget-engine';
import type { StockTransaction, Holding } from './portfolio/types';

// ── Types ────────────────────────────────────────────────────────────────────

export type AnalyticsRange =
  | 'THIS_MONTH'
  | '30D'
  | '3M'
  | '6M'
  | '1Y'
  | 'ALL'
  | 'CUSTOM';

export interface DateWindow {
  start: Date;
  end: Date;
  prevStart: Date | null;
  prevEnd: Date | null;
  label: string;
  prevLabel: string;
  days: number;
}

export interface AnalyticsFilters {
  categoryIds: string[];
  tagIds: string[];
  accountIds: string[];
}

export interface PeriodSummary {
  income: number;
  expense: number;
  investment: number;
  debt: number;
  /** Bank -> Credit Card transfers (debt cleared). Excluded from totalOutflow to avoid double-counting card expenses. */
  creditCardPayments: number;
  totalOutflow: number;
  /** Cash left after living expenses, debt repayments, and investments */
  freeCashFlow: number;
  /** % of income kept as unallocated cash */
  cashSavingsRate: number;
  /** % of income deployed into investments/assets */
  investmentRate: number;
  /** Wealth saved: investments + cash left (= income - expense - debt) */
  realSavingsAmount: number;
  /** True savings rate including investments */
  realSavingsRate: number;
  /** Alias for freeCashFlow (cash left in bank) */
  netCashFlow: number;
  /** Alias for realSavingsRate (wealth-building rate incl. investments) */
  savingsRate: number; // % (-inf..100)
  avgDailyExpense: number;
  projectedMonthlyExpense: number;
  expenseTxCount: number;
  incomeTxCount: number;
  avgTicket: number;
  medianTicket: number;
  maxExpense: number;
  activeSpendDays: number;
  zeroSpendDays: number;
}

export interface PeriodDeltas {
  incomePct: number | null;
  expensePct: number | null;
  investmentPct: number | null;
  debtPct: number | null;
  netPct: number | null;
  savingsRatePts: number | null; // percentage-point delta (real savings rate)
  cashSavingsRatePts: number | null; // percentage-point delta (cash saved rate)
  avgDailyPct: number | null;
}

export interface MonthlyPoint {
  key: string; // yyyy-MM
  label: string; // Dec or Dec '26
  income: number;
  expense: number;
  investment: number;
  debt: number;
  totalOutflow: number;
  freeCashFlow: number;
  cashSavingsRate: number;
  realSavingsRate: number;
  net: number;
  savingsRate: number;
}

export interface DailyPacePoint {
  dateKey: string; // yyyy-MM-dd
  label: string; // Dec 12
  dayIndex: number; // 1..N
  income: number;
  expense: number;
  movingAvg7: number;
  cumulativeExpense: number;
  prevCumulativeExpense: number | null;
}

export interface SubCategoryStat {
  subCategoryId: string;
  name: string;
  amount: number;
  percentage: number;
  txCount: number;
}

export interface CategoryStat {
  categoryId: string;
  name: string;
  color: string;
  amount: number;
  prevAmount: number;
  deltaAmount: number;
  deltaPct: number | null;
  percentage: number;
  txCount: number;
  avgTicket: number;
  maxTx: number;
  hasSubCategories: boolean;
  subCategories: SubCategoryStat[];
}

export interface CategoryTrendData {
  series: { key: string; name: string; color: string }[];
  points: Record<string, string | number>[];
}

export interface TagStat {
  tag: string;
  amount: number;
  txCount: number;
  avgTicket: number;
  percentage: number;
}

export interface PaymentMethodStat {
  id: string;
  name: string;
  kind: 'CARD' | 'ACCOUNT' | 'UNKNOWN';
  amount: number;
  txCount: number;
  percentage: number;
  color: string;
}

export interface DayOfWeekStat {
  dayIndex: number; // 0=Sun..6=Sat
  day: string; // Mon..Sun
  total: number;
  avgPerOccurrence: number;
  txCount: number;
  isWeekend: boolean;
}

export interface WeekendSplit {
  weekendTotal: number;
  weekdayTotal: number;
  weekendAvgPerDay: number;
  weekdayAvgPerDay: number;
  weekendAvgPerTx: number;
  weekdayAvgPerTx: number;
  weekendSharePct: number;
  weekendCount: number;
  weekdayCount: number;
}

export interface HeatmapDay {
  dateKey: string;
  label: string;
  amount: number;
  txCount: number;
  level: 0 | 1 | 2 | 3 | 4;
  dayOfWeek: number; // 0=Sun..6=Sat
}

export interface SizeBucket {
  label: string;
  count: number;
  total: number;
  percentage: number;
}

export interface TopDescriptionStat {
  label: string;
  total: number;
  count: number;
  avg: number;
  categoryName: string;
  categoryColor: string;
}

export interface LargestExpenseItem {
  id: string;
  date: string;
  description: string;
  amount: number;
  categoryId?: string;
  categoryName: string;
  categoryColor: string;
  accountName: string;
}

export interface BudgetPerformanceItem {
  id: string;
  name: string;
  mode: string;
  budgeted: number;
  spent: number;
  pct: number;
  projectedPct: number;
  status: 'SAFE' | 'WARNING' | 'OVER';
  daysLeft: number;
}

export interface HealthPillar {
  label: string;
  score: number; // 0..100
  detail: string;
  status: 'good' | 'fair' | 'poor';
}

export interface FinancialHealthScore {
  score: number;
  grade: 'Excellent' | 'Good' | 'Fair' | 'Needs Work';
  pillars: HealthPillar[];
}

export type RichInsightType = 'WARNING' | 'ACHIEVEMENT' | 'TIP' | 'OBSERVATION';
export type RichInsightPriority = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';

export interface RichInsight {
  id: string;
  type: RichInsightType;
  priority: RichInsightPriority;
  title: string;
  message: string;
  metric?: string;
  tag: string;
  score: number;
  relatedCategoryId?: string;
}

export interface PortfolioDeploymentPoint {
  key: string; // yyyy-MM
  label: string;
  bought: number;
  sold: number;
  net: number;
}

export interface DeepAnalyticsResult {
  window: DateWindow;
  summary: PeriodSummary;
  prevSummary: PeriodSummary | null;
  deltas: PeriodDeltas;
  monthlySeries: MonthlyPoint[];
  dailySeries: DailyPacePoint[];
  categoryBreakdown: CategoryStat[];
  categoryMovers: {
    risers: CategoryStat[];
    fallers: CategoryStat[];
  };
  categoryTrends: CategoryTrendData;
  tagBreakdown: TagStat[];
  paymentMethodSplit: PaymentMethodStat[];
  dayOfWeek: DayOfWeekStat[];
  weekendSplit: WeekendSplit;
  heatmapDays: HeatmapDay[];
  sizeBuckets: SizeBucket[];
  topDescriptions: TopDescriptionStat[];
  largestExpenses: LargestExpenseItem[];
  budgetPerformance: BudgetPerformanceItem[];
  healthScore: FinancialHealthScore;
  insights: RichInsight[];
  accountableExpenseTransactions: Transaction[];
}

// ── Palette ──────────────────────────────────────────────────────────────────

export const ANALYTICS_COLORS = [
  '#3b82f6', // blue
  '#8b5cf6', // purple
  '#06b6d4', // cyan
  '#10b981', // emerald
  '#f59e0b', // amber
  '#f43f5e', // rose
  '#6366f1', // indigo
  '#14b8a6', // teal
  '#ec4899', // pink
  '#84cc16', // lime
];

// ── Date Window Builder ──────────────────────────────────────────────────────

export function buildDateWindow(
  range: AnalyticsRange,
  customStart?: string,
  customEnd?: string,
  allTransactions: Transaction[] = [],
  now: Date = new Date()
): DateWindow {
  const todayEnd = endOfDay(now);

  if (range === 'CUSTOM' && customStart && customEnd) {
    const start = startOfDay(new Date(customStart));
    const end = endOfDay(new Date(customEnd));
    const safeStart = start <= end ? start : startOfDay(new Date(customEnd));
    const safeEnd = start <= end ? end : endOfDay(new Date(customStart));
    const days = Math.max(1, differenceInCalendarDays(safeEnd, safeStart) + 1);
    const prevEnd = endOfDay(subDays(safeStart, 1));
    const prevStart = startOfDay(subDays(prevEnd, days - 1));
    return {
      start: safeStart,
      end: safeEnd,
      prevStart,
      prevEnd,
      label: `${format(safeStart, 'd MMM')} – ${format(safeEnd, 'd MMM yyyy')}`,
      prevLabel: `vs prior ${days}d`,
      days,
    };
  }

  if (range === 'THIS_MONTH') {
    const start = startOfMonth(now);
    const end = todayEnd;
    const days = Math.max(1, differenceInCalendarDays(end, start) + 1);
    const prevMonthRef = subMonths(now, 1);
    const prevStart = startOfMonth(prevMonthRef);
    const prevMonthEnd = endOfMonth(prevMonthRef);
    // Match elapsed day-count into previous month for fair apples-to-apples comparison
    const matchedPrevEnd = endOfDay(subDays(prevStart, -(days - 1)));
    const prevEnd = matchedPrevEnd > prevMonthEnd ? prevMonthEnd : matchedPrevEnd;
    return {
      start,
      end,
      prevStart,
      prevEnd,
      label: format(start, 'MMMM yyyy'),
      prevLabel: `vs ${format(prevStart, 'MMM')} 1–${format(prevEnd, 'd')}`,
      days,
    };
  }

  if (range === 'ALL') {
    let minDate = subMonths(now, 11);
    for (const t of allTransactions) {
      const d = new Date(t.date);
      if (!Number.isNaN(d.getTime()) && d < minDate) minDate = d;
    }
    const start = startOfDay(minDate);
    const days = Math.max(1, differenceInCalendarDays(todayEnd, start) + 1);
    return {
      start,
      end: todayEnd,
      prevStart: null,
      prevEnd: null,
      label: `${format(start, 'MMM yyyy')} – ${format(todayEnd, 'MMM yyyy')}`,
      prevLabel: 'Full history',
      days,
    };
  }

  let start: Date;
  let prevLabel: string;
  if (range === '30D') {
    start = startOfDay(subDays(now, 29));
    prevLabel = 'vs prior 30d';
  } else if (range === '3M') {
    start = startOfDay(startOfMonth(subMonths(now, 2)));
    prevLabel = 'vs prior 3M';
  } else if (range === '6M') {
    start = startOfDay(startOfMonth(subMonths(now, 5)));
    prevLabel = 'vs prior 6M';
  } else {
    // 1Y
    start = startOfDay(startOfMonth(subMonths(now, 11)));
    prevLabel = 'vs prior 1Y';
  }

  const days = Math.max(1, differenceInCalendarDays(todayEnd, start) + 1);
  const prevEnd = endOfDay(subDays(start, 1));
  const prevStart = startOfDay(subDays(prevEnd, days - 1));

  return {
    start,
    end: todayEnd,
    prevStart,
    prevEnd,
    label: `${format(start, 'd MMM yy')} – ${format(todayEnd, 'd MMM yy')}`,
    prevLabel,
    days,
  };
}

// ── Internal Helpers ─────────────────────────────────────────────────────────

interface ExpensePiece {
  amount: number;
  categoryId: string;
  subCategoryId?: string;
}

function pctChange(curr: number, prev: number): number | null {
  if (prev === 0) return curr === 0 ? 0 : null;
  return ((curr - prev) / Math.abs(prev)) * 100;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function extractAccountablePieces(
  tx: Transaction,
  unaccountableIds: Set<string>,
  categoryLookup: Map<string, Category>,
  excludeInvDebtForExpense: boolean,
  categoryFilterSet: Set<string> | null
): ExpensePiece[] {
  const checkInclude = (catId: string): boolean => {
    if (catId && unaccountableIds.has(catId)) return false;
    if (excludeInvDebtForExpense && tx.type === 'EXPENSE') {
      const cat = categoryLookup.get(catId);
      if (cat && (cat.type === 'INVESTMENT' || cat.type === 'DEBT')) return false;
    }
    if (categoryFilterSet && !categoryFilterSet.has(catId || 'uncategorized')) {
      return false;
    }
    return true;
  };

  if (tx.isSplit && tx.splits && tx.splits.length > 0) {
    const pieces: ExpensePiece[] = [];
    for (const s of tx.splits) {
      const catId = s.categoryId || 'uncategorized';
      if (checkInclude(catId) && s.amount > 0) {
        pieces.push({
          amount: s.amount,
          categoryId: catId,
          subCategoryId: (s as { subCategoryId?: string }).subCategoryId,
        });
      }
    }
    return pieces;
  }

  const catId = tx.categoryId || 'uncategorized';
  if (!checkInclude(catId) || tx.amount <= 0) return [];
  return [{ amount: tx.amount, categoryId: catId, subCategoryId: tx.subCategoryId }];
}

function matchesNonCategoryFilters(
  tx: Transaction,
  filters: AnalyticsFilters
): boolean {
  if (filters.tagIds.length > 0) {
    if (!tx.tags || !tx.tags.some((t) => filters.tagIds.includes(t))) return false;
  }
  if (filters.accountIds.length > 0) {
    if (!filters.accountIds.includes(tx.accountId)) return false;
  }
  return true;
}

function getAccountableTotal(
  tx: Transaction,
  unaccountableIds: Set<string>,
  categoryLookup: Map<string, Category>,
  excludeInvDebtForExpense: boolean,
  categoryFilterSet: Set<string> | null
): number {
  const pieces = extractAccountablePieces(
    tx,
    unaccountableIds,
    categoryLookup,
    excludeInvDebtForExpense,
    categoryFilterSet
  );
  return pieces.reduce((sum, p) => sum + p.amount, 0);
}

function computeSummaryForSlice(
  txs: Transaction[],
  days: number,
  unaccountableIds: Set<string>,
  categoryLookup: Map<string, Category>,
  categoryFilterSet: Set<string> | null,
  rangeEnd: Date,
  now: Date,
  creditCardIds?: ReadonlySet<string>
): PeriodSummary {
  let income = 0;
  let expense = 0;
  let investment = 0;
  let debt = 0;
  let incomeTxCount = 0;
  const expenseAmounts: number[] = [];
  const spendDays = new Set<string>();
  const creditCardPayments = computeCreditCardPayments(txs, creditCardIds);

  for (const t of txs) {
    if (t.type === 'TRANSFER') continue;
    if (t.type === 'EXPENSE') {
      const amt = getAccountableTotal(t, unaccountableIds, categoryLookup, false, categoryFilterSet);
      if (amt <= 0) continue;
      expense += amt;
      expenseAmounts.push(amt);
      spendDays.add(format(new Date(t.date), 'yyyy-MM-dd'));
    } else if (t.type === 'INCOME') {
      // Category filter only filters expenses unless user intentionally picked income categories
      const amt = getAccountableTotal(t, unaccountableIds, categoryLookup, false, null);
      if (amt <= 0) continue;
      income += amt;
      incomeTxCount++;
    } else if (t.type === 'INVESTMENT') {
      const amt = getAccountableTotal(t, unaccountableIds, categoryLookup, false, null);
      if (amt <= 0) continue;
      investment += amt;
    } else if (t.type === 'DEBT') {
      const amt = getAccountableTotal(t, unaccountableIds, categoryLookup, false, null);
      if (amt <= 0) continue;
      debt += amt;
    }
  }

  const breakdown = computeCashFlowBreakdown(income, expense, investment, debt);
  const netCashFlow = breakdown.freeCashFlow;
  const savingsRate = breakdown.realSavingsRate;
  const safeDays = Math.max(1, days);
  const avgDailyExpense = expense / safeDays;

  // Projected monthly expense: if current month, extrapolate to total days in month; else 30-day run-rate
  const isCurrentMonthSpan =
    rangeEnd.getFullYear() === now.getFullYear() &&
    rangeEnd.getMonth() === now.getMonth() &&
    days <= 31;
  const daysInMonth = endOfMonth(now).getDate();
  const projectedMonthlyExpense = isCurrentMonthSpan
    ? avgDailyExpense * daysInMonth
    : avgDailyExpense * 30;

  const avgTicket =
    expenseAmounts.length > 0 ? expense / expenseAmounts.length : 0;
  const maxExpense =
    expenseAmounts.length > 0 ? Math.max(...expenseAmounts) : 0;

  return {
    income,
    expense,
    investment,
    debt,
    creditCardPayments,
    totalOutflow: breakdown.totalOutflow,
    freeCashFlow: breakdown.freeCashFlow,
    cashSavingsRate: breakdown.cashSavingsRate,
    investmentRate: breakdown.investmentRate,
    realSavingsAmount: breakdown.realSavingsAmount,
    realSavingsRate: breakdown.realSavingsRate,
    netCashFlow,
    savingsRate,
    avgDailyExpense,
    projectedMonthlyExpense,
    expenseTxCount: expenseAmounts.length,
    incomeTxCount,
    avgTicket,
    medianTicket: median(expenseAmounts),
    maxExpense,
    activeSpendDays: spendDays.size,
    zeroSpendDays: Math.max(0, safeDays - spendDays.size),
  };
}

// ── Main Engine ──────────────────────────────────────────────────────────────

export interface ComputeDeepAnalyticsInput {
  transactions: Transaction[];
  categories: Category[];
  accounts: Account[];
  creditCards: CreditCard[];
  budgets: Budget[];
  settings?: HouseholdSettings | null;
  window: DateWindow;
  filters: AnalyticsFilters;
  now?: Date;
}

export function computeDeepAnalytics({
  transactions,
  categories,
  accounts,
  creditCards,
  budgets,
  settings,
  window,
  filters,
  now = new Date(),
}: ComputeDeepAnalyticsInput): DeepAnalyticsResult {
  const unaccountableIds = getUnaccountableCategoryIds(categories);
  const categoryLookup = new Map(categories.map((c) => [c.id, c]));
  const categoryFilterSet =
    filters.categoryIds.length > 0 ? new Set(filters.categoryIds) : null;

  const accountLookup = new Map<string, { name: string; kind: 'ACCOUNT' | 'CARD' }>();
  for (const a of accounts) {
    accountLookup.set(a.id, { name: a.name, kind: 'ACCOUNT' });
  }
  for (const c of creditCards) {
    accountLookup.set(c.id, {
      name: c.name || c.bankName || 'Credit Card',
      kind: 'CARD',
    });
  }

  // Filter transactions for current & previous windows
  const currentTxs: Transaction[] = [];
  const prevTxs: Transaction[] = [];
  const allFilteredTxs: Transaction[] = []; // For heatmap (91-day lookback)

  for (const t of transactions) {
    if (!matchesNonCategoryFilters(t, filters)) continue;
    allFilteredTxs.push(t);
    const d = new Date(t.date);
    if (d >= window.start && d <= window.end) {
      currentTxs.push(t);
    } else if (
      window.prevStart &&
      window.prevEnd &&
      d >= window.prevStart &&
      d <= window.prevEnd
    ) {
      prevTxs.push(t);
    }
  }

  // Accountable expense list (for inline inspector)
  const accountableExpenseTransactions = currentTxs
    .filter((t) => {
      if (t.type !== 'EXPENSE') return false;
      return (
        getAccountableTotal(t, unaccountableIds, categoryLookup, true, categoryFilterSet) > 0
      );
    })
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  const creditCardIds = new Set(creditCards.map((c) => c.id));

  // 1. Summary & Deltas
  const summary = computeSummaryForSlice(
    currentTxs,
    window.days,
    unaccountableIds,
    categoryLookup,
    categoryFilterSet,
    window.end,
    now,
    creditCardIds
  );

  const prevDays =
    window.prevStart && window.prevEnd
      ? Math.max(1, differenceInCalendarDays(window.prevEnd, window.prevStart) + 1)
      : window.days;

  const prevSummary =
    window.prevStart && window.prevEnd
      ? computeSummaryForSlice(
          prevTxs,
          prevDays,
          unaccountableIds,
          categoryLookup,
          categoryFilterSet,
          window.prevEnd,
          now,
          creditCardIds
        )
      : null;

  const deltas: PeriodDeltas = prevSummary
    ? {
        incomePct: pctChange(summary.income, prevSummary.income),
        expensePct: pctChange(summary.expense, prevSummary.expense),
        investmentPct: pctChange(summary.investment, prevSummary.investment),
        debtPct: pctChange(summary.debt, prevSummary.debt),
        netPct: pctChange(summary.netCashFlow, prevSummary.netCashFlow),
        savingsRatePts:
          prevSummary.income > 0 && summary.income > 0
            ? summary.realSavingsRate - prevSummary.realSavingsRate
            : null,
        cashSavingsRatePts:
          prevSummary.income > 0 && summary.income > 0
            ? summary.cashSavingsRate - prevSummary.cashSavingsRate
            : null,
        avgDailyPct: pctChange(summary.avgDailyExpense, prevSummary.avgDailyExpense),
      }
    : {
        incomePct: null,
        expensePct: null,
        investmentPct: null,
        debtPct: null,
        netPct: null,
        savingsRatePts: null,
        cashSavingsRatePts: null,
        avgDailyPct: null,
      };

  // 2. Monthly Series (keyed by yyyy-MM to avoid year collisions!)
  const spansMultipleYears =
    window.start.getFullYear() !== window.end.getFullYear();
  const monthMap = new Map<
    string,
    { income: number; expense: number; investment: number; debt: number }
  >();

  let cursor = startOfMonth(window.start);
  const lastMonth = startOfMonth(window.end);
  while (cursor <= lastMonth) {
    const key = format(cursor, 'yyyy-MM');
    monthMap.set(key, { income: 0, expense: 0, investment: 0, debt: 0 });
    cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
  }

  for (const t of currentTxs) {
    const key = format(new Date(t.date), 'yyyy-MM');
    const bucket = monthMap.get(key);
    if (!bucket) continue;
    if (t.type === 'EXPENSE') {
      bucket.expense += getAccountableTotal(t, unaccountableIds, categoryLookup, false, categoryFilterSet);
    } else if (t.type === 'INCOME') {
      bucket.income += getAccountableTotal(t, unaccountableIds, categoryLookup, false, null);
    } else if (t.type === 'INVESTMENT') {
      bucket.investment += getAccountableTotal(t, unaccountableIds, categoryLookup, false, null);
    } else if (t.type === 'DEBT') {
      bucket.debt += getAccountableTotal(t, unaccountableIds, categoryLookup, false, null);
    }
  }

  const monthlySeries: MonthlyPoint[] = Array.from(monthMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, v]) => {
      const [y, m] = key.split('-').map(Number);
      const d = new Date(y, m - 1, 1);
      const breakdown = computeCashFlowBreakdown(v.income, v.expense, v.investment, v.debt);
      return {
        key,
        label: spansMultipleYears ? format(d, "MMM ''yy") : format(d, 'MMM'),
        income: v.income,
        expense: v.expense,
        investment: v.investment,
        debt: v.debt,
        totalOutflow: breakdown.totalOutflow,
        freeCashFlow: breakdown.freeCashFlow,
        cashSavingsRate: breakdown.cashSavingsRate,
        realSavingsRate: breakdown.realSavingsRate,
        net: breakdown.freeCashFlow,
        savingsRate: breakdown.realSavingsRate,
      };
    });

  // 3. Daily Series + 7-Day Moving Avg + Cumulative Spend Pace vs Previous Period
  const dailyExpenseMap = new Map<string, number>();
  const dailyIncomeMap = new Map<string, number>();

  for (const t of currentTxs) {
    const dk = format(new Date(t.date), 'yyyy-MM-dd');
    if (t.type === 'EXPENSE') {
      const amt = getAccountableTotal(t, unaccountableIds, categoryLookup, false, categoryFilterSet);
      dailyExpenseMap.set(dk, (dailyExpenseMap.get(dk) || 0) + amt);
    } else if (t.type === 'INCOME') {
      const amt = getAccountableTotal(t, unaccountableIds, categoryLookup, false, null);
      dailyIncomeMap.set(dk, (dailyIncomeMap.get(dk) || 0) + amt);
    }
  }

  const prevDailyExpenseByIdx = new Map<number, number>();
  if (window.prevStart && window.prevEnd) {
    for (const t of prevTxs) {
      if (t.type !== 'EXPENSE') continue;
      const amt = getAccountableTotal(t, unaccountableIds, categoryLookup, false, categoryFilterSet);
      if (amt <= 0) continue;
      const idx = differenceInCalendarDays(startOfDay(new Date(t.date)), startOfDay(window.prevStart));
      if (idx >= 0) {
        prevDailyExpenseByIdx.set(idx, (prevDailyExpenseByIdx.get(idx) || 0) + amt);
      }
    }
  }

  const effectiveDailyStart =
    window.days > 180 ? subDays(window.end, 179) : window.start;
  const intervalDays = eachDayOfInterval({
    start: startOfDay(effectiveDailyStart),
    end: startOfDay(window.end),
  });

  let runningCum = 0;
  let runningPrevCum = 0;
  const rollingExpenses: number[] = [];

  const dailySeries: DailyPacePoint[] = intervalDays.map((day, idx) => {
    const dk = format(day, 'yyyy-MM-dd');
    const exp = dailyExpenseMap.get(dk) || 0;
    const inc = dailyIncomeMap.get(dk) || 0;
    runningCum += exp;
    rollingExpenses.push(exp);
    const slice = rollingExpenses.slice(Math.max(0, rollingExpenses.length - 7));
    const movingAvg7 = slice.reduce((a, b) => a + b, 0) / slice.length;

    let prevCumulativeExpense: number | null = null;
    if (window.prevStart && window.days <= 180) {
      runningPrevCum += prevDailyExpenseByIdx.get(idx) || 0;
      prevCumulativeExpense = runningPrevCum;
    }

    return {
      dateKey: dk,
      label: format(day, 'd MMM'),
      dayIndex: idx + 1,
      income: inc,
      expense: exp,
      movingAvg7,
      cumulativeExpense: runningCum,
      prevCumulativeExpense,
    };
  });

  // 4. Category Breakdown (with Sub-category breakdown & Prev Period comparison)
  const catCurrMap = new Map<
    string,
    {
      amount: number;
      txCount: number;
      maxTx: number;
      subs: Map<string, { amount: number; txCount: number }>;
    }
  >();
  const catPrevMap = new Map<string, number>();

  for (const t of currentTxs) {
    if (t.type !== 'EXPENSE') continue;
    const pieces = extractAccountablePieces(
      t,
      unaccountableIds,
      categoryLookup,
      true,
      categoryFilterSet
    );
    for (const p of pieces) {
      if (!catCurrMap.has(p.categoryId)) {
        catCurrMap.set(p.categoryId, {
          amount: 0,
          txCount: 0,
          maxTx: 0,
          subs: new Map(),
        });
      }
      const entry = catCurrMap.get(p.categoryId)!;
      entry.amount += p.amount;
      entry.txCount += 1;
      if (p.amount > entry.maxTx) entry.maxTx = p.amount;

      const subKey = p.subCategoryId || 'unspecified';
      if (!entry.subs.has(subKey)) {
        entry.subs.set(subKey, { amount: 0, txCount: 0 });
      }
      const subEntry = entry.subs.get(subKey)!;
      subEntry.amount += p.amount;
      subEntry.txCount += 1;
    }
  }

  for (const t of prevTxs) {
    if (t.type !== 'EXPENSE') continue;
    const pieces = extractAccountablePieces(
      t,
      unaccountableIds,
      categoryLookup,
      true,
      categoryFilterSet
    );
    for (const p of pieces) {
      catPrevMap.set(p.categoryId, (catPrevMap.get(p.categoryId) || 0) + p.amount);
    }
  }

  const totalCatExpense = Array.from(catCurrMap.values()).reduce(
    (s, c) => s + c.amount,
    0
  );

  const allCategoryIds = new Set([...catCurrMap.keys(), ...catPrevMap.keys()]);

  const categoryBreakdown: CategoryStat[] = Array.from(catCurrMap.entries())
    .map(([categoryId, data], idx) => {
      const cat = categoryLookup.get(categoryId);
      const prevAmount = catPrevMap.get(categoryId) || 0;
      const deltaAmount = data.amount - prevAmount;
      const subCategories: SubCategoryStat[] = Array.from(data.subs.entries())
        .map(([subId, sv]) => {
          const subName =
            cat?.subCategories?.find((sc) => sc.id === subId)?.name ||
            (subId === 'unspecified' ? 'Unspecified' : 'Other');
          return {
            subCategoryId: subId,
            name: subName,
            amount: sv.amount,
            percentage: data.amount > 0 ? (sv.amount / data.amount) * 100 : 0,
            txCount: sv.txCount,
          };
        })
        .sort((a, b) => b.amount - a.amount);

      return {
        categoryId,
        name:
          cat?.name ||
          (categoryId === 'uncategorized' ? 'Uncategorized' : 'Other'),
        color: cat?.color || ANALYTICS_COLORS[idx % ANALYTICS_COLORS.length],
        amount: data.amount,
        prevAmount,
        deltaAmount,
        deltaPct: pctChange(data.amount, prevAmount),
        percentage: totalCatExpense > 0 ? (data.amount / totalCatExpense) * 100 : 0,
        txCount: data.txCount,
        avgTicket: data.txCount > 0 ? data.amount / data.txCount : 0,
        maxTx: data.maxTx,
        hasSubCategories:
          (cat?.subCategories?.length ?? 0) > 0 ||
          subCategories.some((s) => s.subCategoryId !== 'unspecified'),
        subCategories,
      };
    })
    .sort((a, b) => b.amount - a.amount);

  // Category Movers (includes categories that dropped to 0)
  const moverCandidates: CategoryStat[] = Array.from(allCategoryIds).map(
    (categoryId, idx) => {
      const existing = categoryBreakdown.find((c) => c.categoryId === categoryId);
      if (existing) return existing;
      const cat = categoryLookup.get(categoryId);
      const prevAmount = catPrevMap.get(categoryId) || 0;
      return {
        categoryId,
        name:
          cat?.name ||
          (categoryId === 'uncategorized' ? 'Uncategorized' : 'Other'),
        color: cat?.color || ANALYTICS_COLORS[idx % ANALYTICS_COLORS.length],
        amount: 0,
        prevAmount,
        deltaAmount: -prevAmount,
        deltaPct: prevAmount > 0 ? -100 : 0,
        percentage: 0,
        txCount: 0,
        avgTicket: 0,
        maxTx: 0,
        hasSubCategories: false,
        subCategories: [],
      };
    }
  );

  const risers = moverCandidates
    .filter((c) => c.deltaAmount > 0)
    .sort((a, b) => b.deltaAmount - a.deltaAmount)
    .slice(0, 5);

  const fallers = moverCandidates
    .filter((c) => c.deltaAmount < 0)
    .sort((a, b) => a.deltaAmount - b.deltaAmount)
    .slice(0, 5);

  // 5. Category Trend Over Time (Top 5 categories stacked area)
  const top5 = categoryBreakdown.slice(0, 5);
  const top5Ids = new Set(top5.map((c) => c.categoryId));
  const useWeeklyTrend = monthlySeries.length <= 2;

  const trendBuckets = new Map<string, { label: string; values: Record<string, number> }>();
  if (useWeeklyTrend) {
    // Group into ~week buckets inside window
    const startMs = window.start.getTime();
    const bucketCount = Math.max(1, Math.ceil(window.days / 7));
    for (let i = 0; i < bucketCount; i++) {
      const bStart = new Date(startMs + i * 7 * 86400000);
      const key = `W${String(i + 1).padStart(2, '0')}`;
      trendBuckets.set(key, {
        label: format(bStart, 'd MMM'),
        values: {},
      });
    }
    for (const t of currentTxs) {
      if (t.type !== 'EXPENSE') continue;
      const diff = Math.max(0, differenceInCalendarDays(new Date(t.date), window.start));
      const idx = Math.min(bucketCount - 1, Math.floor(diff / 7));
      const key = `W${String(idx + 1).padStart(2, '0')}`;
      const bucket = trendBuckets.get(key);
      if (!bucket) continue;
      const pieces = extractAccountablePieces(t, unaccountableIds, categoryLookup, true, categoryFilterSet);
      for (const p of pieces) {
        if (!top5Ids.has(p.categoryId)) continue;
        bucket.values[p.categoryId] = (bucket.values[p.categoryId] || 0) + p.amount;
      }
    }
  } else {
    for (const m of monthlySeries) {
      trendBuckets.set(m.key, { label: m.label, values: {} });
    }
    for (const t of currentTxs) {
      if (t.type !== 'EXPENSE') continue;
      const key = format(new Date(t.date), 'yyyy-MM');
      const bucket = trendBuckets.get(key);
      if (!bucket) continue;
      const pieces = extractAccountablePieces(t, unaccountableIds, categoryLookup, true, categoryFilterSet);
      for (const p of pieces) {
        if (!top5Ids.has(p.categoryId)) continue;
        bucket.values[p.categoryId] = (bucket.values[p.categoryId] || 0) + p.amount;
      }
    }
  }

  const categoryTrends: CategoryTrendData = {
    series: top5.map((c) => ({ key: c.categoryId, name: c.name, color: c.color })),
    points: Array.from(trendBuckets.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, b]) => {
        const row: Record<string, string | number> = { label: b.label };
        for (const s of top5) {
          row[s.categoryId] = Math.round(b.values[s.categoryId] || 0);
        }
        return row;
      }),
  };

  // 6. Tag Breakdown
  const tagMap = new Map<string, { amount: number; txCount: number }>();
  for (const t of currentTxs) {
    if (t.type !== 'EXPENSE' || !t.tags || t.tags.length === 0) continue;
    const amt = getAccountableTotal(t, unaccountableIds, categoryLookup, true, categoryFilterSet);
    if (amt <= 0) continue;
    for (const tag of t.tags) {
      if (!tagMap.has(tag)) tagMap.set(tag, { amount: 0, txCount: 0 });
      const entry = tagMap.get(tag)!;
      entry.amount += amt;
      entry.txCount += 1;
    }
  }

  const tagBreakdown: TagStat[] = Array.from(tagMap.entries())
    .map(([tag, v]) => ({
      tag,
      amount: v.amount,
      txCount: v.txCount,
      avgTicket: v.txCount > 0 ? v.amount / v.txCount : 0,
      percentage: summary.expense > 0 ? (v.amount / summary.expense) * 100 : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  // 7. Payment Method / Account Split
  const pmMap = new Map<string, { amount: number; txCount: number }>();
  for (const t of currentTxs) {
    if (t.type !== 'EXPENSE') continue;
    const amt = getAccountableTotal(t, unaccountableIds, categoryLookup, false, categoryFilterSet);
    if (amt <= 0) continue;
    const accId = t.accountId || 'unknown';
    if (!pmMap.has(accId)) pmMap.set(accId, { amount: 0, txCount: 0 });
    const entry = pmMap.get(accId)!;
    entry.amount += amt;
    entry.txCount += 1;
  }
  const pmTotal = Array.from(pmMap.values()).reduce((s, v) => s + v.amount, 0);
  const paymentMethodSplit: PaymentMethodStat[] = Array.from(pmMap.entries())
    .map(([id, v], i) => {
      const meta = accountLookup.get(id);
      return {
        id,
        name: meta?.name || 'Other Account',
        kind: (meta?.kind ?? 'UNKNOWN') as PaymentMethodStat['kind'],
        amount: v.amount,
        txCount: v.txCount,
        percentage: pmTotal > 0 ? (v.amount / pmTotal) * 100 : 0,
        color:
          meta?.kind === 'CARD'
            ? '#f59e0b'
            : ANALYTICS_COLORS[i % ANALYTICS_COLORS.length],
      };
    })
    .sort((a, b) => b.amount - a.amount);

  // 8. Day-of-Week Pattern & Weekend Split
  const dowLabels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const dowTotals = Array(7).fill(0);
  const dowCounts = Array(7).fill(0);
  const dowOccurrences = Array(7).fill(0);

  const allWindowDays = eachDayOfInterval({
    start: startOfDay(window.start),
    end: startOfDay(window.end),
  });
  for (const d of allWindowDays) {
    dowOccurrences[getDay(d)] += 1;
  }

  let weekendTotal = 0;
  let weekdayTotal = 0;
  let weekendCount = 0;
  let weekdayCount = 0;

  for (const t of currentTxs) {
    if (t.type !== 'EXPENSE') continue;
    const amt = getAccountableTotal(t, unaccountableIds, categoryLookup, false, categoryFilterSet);
    if (amt <= 0) continue;
    const dow = getDay(new Date(t.date));
    dowTotals[dow] += amt;
    dowCounts[dow] += 1;
    if (dow === 0 || dow === 6) {
      weekendTotal += amt;
      weekendCount += 1;
    } else {
      weekdayTotal += amt;
      weekdayCount += 1;
    }
  }

  // Order Mon..Sun for intuitive financial reading
  const monSunOrder = [1, 2, 3, 4, 5, 6, 0];
  const dayOfWeek: DayOfWeekStat[] = monSunOrder.map((idx) => ({
    dayIndex: idx,
    day: dowLabels[idx],
    total: dowTotals[idx],
    avgPerOccurrence:
      dowOccurrences[idx] > 0 ? dowTotals[idx] / dowOccurrences[idx] : 0,
    txCount: dowCounts[idx],
    isWeekend: idx === 0 || idx === 6,
  }));

  const weekendDays = Math.max(1, dowOccurrences[0] + dowOccurrences[6]);
  const weekdayDays = Math.max(
    1,
    dowOccurrences[1] +
      dowOccurrences[2] +
      dowOccurrences[3] +
      dowOccurrences[4] +
      dowOccurrences[5]
  );
  const totalWeWd = weekendTotal + weekdayTotal;

  const weekendSplit: WeekendSplit = {
    weekendTotal,
    weekdayTotal,
    weekendAvgPerDay: weekendTotal / weekendDays,
    weekdayAvgPerDay: weekdayTotal / weekdayDays,
    weekendAvgPerTx: weekendCount > 0 ? weekendTotal / weekendCount : 0,
    weekdayAvgPerTx: weekdayCount > 0 ? weekdayTotal / weekdayCount : 0,
    weekendSharePct: totalWeWd > 0 ? (weekendTotal / totalWeWd) * 100 : 0,
    weekendCount,
    weekdayCount,
  };

  // 9. Spending Intensity Heatmap (last 91 days = 13 weeks ending at window.end)
  const heatmapEnd = startOfDay(window.end > now ? now : window.end);
  const heatmapStart = subDays(heatmapEnd, 90);
  const hmMap = new Map<string, { amount: number; count: number }>();

  for (const t of allFilteredTxs) {
    if (t.type !== 'EXPENSE') continue;
    const d = new Date(t.date);
    if (d < heatmapStart || d > endOfDay(heatmapEnd)) continue;
    const amt = getAccountableTotal(t, unaccountableIds, categoryLookup, false, categoryFilterSet);
    if (amt <= 0) continue;
    const key = format(d, 'yyyy-MM-dd');
    if (!hmMap.has(key)) hmMap.set(key, { amount: 0, count: 0 });
    const entry = hmMap.get(key)!;
    entry.amount += amt;
    entry.count += 1;
  }

  const nonZeroHm = Array.from(hmMap.values())
    .map((v) => v.amount)
    .filter((v) => v > 0)
    .sort((a, b) => a - b);

  const q1 = nonZeroHm[Math.floor(nonZeroHm.length * 0.25)] ?? 0;
  const q2 = nonZeroHm[Math.floor(nonZeroHm.length * 0.5)] ?? 0;
  const q3 = nonZeroHm[Math.floor(nonZeroHm.length * 0.75)] ?? 0;

  const heatmapDays: HeatmapDay[] = eachDayOfInterval({
    start: heatmapStart,
    end: heatmapEnd,
  }).map((d) => {
    const key = format(d, 'yyyy-MM-dd');
    const info = hmMap.get(key);
    const amount = info?.amount || 0;
    let level: 0 | 1 | 2 | 3 | 4 = 0;
    if (amount > 0) {
      if (amount <= q1) level = 1;
      else if (amount <= q2) level = 2;
      else if (amount <= q3) level = 3;
      else level = 4;
    }
    return {
      dateKey: key,
      label: format(d, 'd MMM yyyy'),
      amount,
      txCount: info?.count || 0,
      level,
      dayOfWeek: getDay(d),
    };
  });

  // 10. Transaction Size Distribution
  const bucketDefs = [
    { label: '< ₹200', min: 0, max: 200 },
    { label: '₹200–500', min: 200, max: 500 },
    { label: '₹500–2k', min: 500, max: 2000 },
    { label: '₹2k–5k', min: 2000, max: 5000 },
    { label: '₹5k–15k', min: 5000, max: 15000 },
    { label: '₹15k+', min: 15000, max: Infinity },
  ];
  const bucketAcc = bucketDefs.map((b) => ({ label: b.label, count: 0, total: 0 }));

  let txBucketTotalCount = 0;
  for (const t of currentTxs) {
    if (t.type !== 'EXPENSE') continue;
    const amt = getAccountableTotal(t, unaccountableIds, categoryLookup, false, categoryFilterSet);
    if (amt <= 0) continue;
    const bIdx = bucketDefs.findIndex((b) => amt >= b.min && amt < b.max);
    if (bIdx >= 0) {
      bucketAcc[bIdx].count += 1;
      bucketAcc[bIdx].total += amt;
      txBucketTotalCount += 1;
    }
  }
  const sizeBuckets: SizeBucket[] = bucketAcc.map((b) => ({
    ...b,
    percentage:
      txBucketTotalCount > 0 ? (b.count / txBucketTotalCount) * 100 : 0,
  }));

  // 11. Top Descriptions / Merchants
  const descMap = new Map<
    string,
    { label: string; total: number; count: number; catCounts: Map<string, number> }
  >();
  for (const t of currentTxs) {
    if (t.type !== 'EXPENSE') continue;
    const raw = (t.description || '').trim();
    if (!raw) continue;
    const amt = getAccountableTotal(t, unaccountableIds, categoryLookup, true, categoryFilterSet);
    if (amt <= 0) continue;
    const key = raw.toLowerCase().replace(/\s+/g, ' ');
    if (!descMap.has(key)) {
      descMap.set(key, { label: raw, total: 0, count: 0, catCounts: new Map() });
    }
    const entry = descMap.get(key)!;
    entry.total += amt;
    entry.count += 1;
    if (t.isSplit && t.splits && t.splits.length > 0) {
      for (const s of t.splits) {
        if (s.categoryId) {
          entry.catCounts.set(s.categoryId, (entry.catCounts.get(s.categoryId) || 0) + 1);
        }
      }
    } else if (t.categoryId) {
      entry.catCounts.set(t.categoryId, (entry.catCounts.get(t.categoryId) || 0) + 1);
    }
  }
  const topDescriptions: TopDescriptionStat[] = Array.from(descMap.values())
    .sort((a, b) => b.total - a.total)
    .slice(0, 8)
    .map((v) => {
      const topCatId = Array.from(v.catCounts.entries()).sort(
        (a, b) => b[1] - a[1]
      )[0]?.[0];
      const cat = topCatId ? categoryLookup.get(topCatId) : undefined;
      return {
        label: v.label,
        total: v.total,
        count: v.count,
        avg: v.count > 0 ? v.total / v.count : 0,
        categoryName: cat?.name || 'Expense',
        categoryColor: cat?.color || '#6b7280',
      };
    });

  // 12. Largest Expenses
  const largestExpenses: LargestExpenseItem[] = currentTxs
    .filter((t) => t.type === 'EXPENSE')
    .map((t) => {
      const amt = getAccountableTotal(t, unaccountableIds, categoryLookup, true, categoryFilterSet);
      const cat = t.categoryId ? categoryLookup.get(t.categoryId) : undefined;
      const acc = accountLookup.get(t.accountId);
      return {
        id: t.id,
        date: t.date,
        description: t.description || cat?.name || 'Expense',
        amount: amt,
        categoryId: t.categoryId,
        categoryName: cat?.name || (t.isSplit ? 'Split Expense' : 'Uncategorized'),
        categoryColor: cat?.color || '#6b7280',
        accountName: acc?.name || 'Account',
      };
    })
    .filter((x) => x.amount > 0)
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 8);

  // 13. Budget Performance (active budgets covering `now`)
  const budgetPerformance: BudgetPerformanceItem[] = budgets
    .filter((b) => !b.isArchived && (b.totalBudget ?? 0) > 0)
    .map((b) => {
      const win = getBudgetPeriodWindow(b, now, settings);
      const budgeted =
        b.budgetLimitConfig && b.budgetLimitConfig.length > 0
          ? b.budgetLimitConfig.reduce((s, l) => s + l.amount, 0)
          : b.totalBudget || 0;
      const spent = calculateBudgetSpent(b, transactions, win.start, win.end);
      const pct = budgeted > 0 ? (spent / budgeted) * 100 : 0;
      const totalDays = Math.max(1, differenceInCalendarDays(win.end, win.start) + 1);
      const elapsed = Math.min(
        totalDays,
        Math.max(1, differenceInCalendarDays(now, win.start) + 1)
      );
      const daysLeft = Math.max(0, totalDays - elapsed);
      const projectedPct = budgeted > 0 ? ((spent / elapsed) * totalDays / budgeted) * 100 : 0;
      const status: 'SAFE' | 'WARNING' | 'OVER' =
        pct >= 100 ? 'OVER' : pct >= 80 || projectedPct > 105 ? 'WARNING' : 'SAFE';

      return {
        id: b.id,
        name: b.name,
        mode: b.budgetMode || 'RECURRING',
        budgeted,
        spent,
        pct,
        projectedPct,
        status,
        daysLeft,
      };
    })
    .sort((a, b) => b.pct - a.pct);

  // 14. Financial Health Score (0–100)
  const pillars: HealthPillar[] = [];

  // Pillar A: Savings Rate
  const srScore =
    summary.income > 0
      ? Math.max(0, Math.min(100, (summary.savingsRate / 30) * 100))
      : summary.expense === 0
      ? 70
      : 35;
  pillars.push({
    label: 'Savings Rate',
    score: Math.round(srScore),
    detail:
      summary.income > 0
        ? `${summary.savingsRate.toFixed(0)}% of income saved (target 30%)`
        : 'No income recorded in period',
    status: srScore >= 70 ? 'good' : srScore >= 40 ? 'fair' : 'poor',
  });

  // Pillar B: Spending Pace vs Prior Period
  let paceScore = 72;
  let paceDetail = 'Need prior period data to compare';
  if (prevSummary && prevSummary.avgDailyExpense > 0) {
    const ratio = summary.avgDailyExpense / prevSummary.avgDailyExpense;
    paceScore = Math.max(0, Math.min(100, Math.round(100 - Math.max(0, (ratio - 0.85) * 120))));
    const pct = (ratio - 1) * 100;
    paceDetail =
      pct <= 0
        ? `${Math.abs(pct).toFixed(0)}% lower daily spend vs prior`
        : `${pct.toFixed(0)}% faster daily spend vs prior`;
  }
  pillars.push({
    label: 'Spend Pace',
    score: paceScore,
    detail: paceDetail,
    status: paceScore >= 70 ? 'good' : paceScore >= 45 ? 'fair' : 'poor',
  });

  // Pillar C: Wealth Building (Investments share)
  const invRate =
    summary.income > 0
      ? (summary.investment / summary.income) * 100
      : summary.investment > 0
      ? 20
      : 0;
  const invScore = Math.max(20, Math.min(100, Math.round((invRate / 20) * 100)));
  pillars.push({
    label: 'Investing',
    score: invScore,
    detail:
      summary.income > 0
        ? `${invRate.toFixed(0)}% of income invested (target 20%)`
        : summary.investment > 0
        ? `₹${Math.round(summary.investment).toLocaleString('en-IN')} invested`
        : 'No investments logged yet',
    status: invScore >= 70 ? 'good' : invScore >= 40 ? 'fair' : 'poor',
  });

  // Pillar D: Budget Discipline (or category concentration fallback)
  let discScore = 75;
  let discDetail = 'No active budgets set';
  if (budgetPerformance.length > 0) {
    const overCount = budgetPerformance.filter((b) => b.status === 'OVER').length;
    const warnCount = budgetPerformance.filter((b) => b.status === 'WARNING').length;
    discScore = Math.max(
      15,
      Math.round(
        100 -
          (overCount / budgetPerformance.length) * 65 -
          (warnCount / budgetPerformance.length) * 25
      )
    );
    discDetail = `${budgetPerformance.length - overCount}/${budgetPerformance.length} budgets within limit`;
  } else if (categoryBreakdown.length > 0) {
    const topShare = categoryBreakdown[0].percentage;
    discScore = Math.max(30, Math.min(95, Math.round(115 - topShare * 1.1)));
    discDetail = `Top category is ${topShare.toFixed(0)}% of spend`;
  }
  pillars.push({
    label: 'Discipline',
    score: discScore,
    detail: discDetail,
    status: discScore >= 70 ? 'good' : discScore >= 45 ? 'fair' : 'poor',
  });

  // Pillar E: Debt Load
  const debtRatio = summary.income > 0 ? (summary.debt / summary.income) * 100 : 0;
  const debtScore =
    summary.debt === 0
      ? 95
      : Math.max(15, Math.min(100, Math.round(100 - Math.max(0, debtRatio - 10) * 2)));
  pillars.push({
    label: 'Debt Load',
    score: debtScore,
    detail:
      summary.debt === 0
        ? 'Zero debt outflows this period'
        : summary.income > 0
        ? `${debtRatio.toFixed(0)}% of income toward debt`
        : `₹${Math.round(summary.debt).toLocaleString('en-IN')} debt paid`,
    status: debtScore >= 70 ? 'good' : debtScore >= 45 ? 'fair' : 'poor',
  });

  const overallScore = Math.round(
    pillars.reduce((s, p) => s + p.score, 0) / pillars.length
  );
  const grade: FinancialHealthScore['grade'] =
    overallScore >= 80
      ? 'Excellent'
      : overallScore >= 65
      ? 'Good'
      : overallScore >= 45
      ? 'Fair'
      : 'Needs Work';

  const healthScore: FinancialHealthScore = {
    score: overallScore,
    grade,
    pillars,
  };

  // 15. Rich Actionable Insights Engine
  const insights: RichInsight[] = [];

  // Burn rate projection
  if (summary.income > 0 && summary.expense > summary.income) {
    insights.push({
      id: 'overspend',
      type: 'WARNING',
      priority: 'CRITICAL',
      title: 'Spending exceeds income',
      message: `Outflows are ₹${Math.round(summary.expense - summary.income).toLocaleString('en-IN')} above recorded income in this window.`,
      metric: `${summary.savingsRate.toFixed(0)}% rate`,
      tag: 'Cashflow',
      score: 98,
    });
  } else if (
    summary.income > 0 &&
    summary.projectedMonthlyExpense > summary.income &&
    window.days <= 31
  ) {
    insights.push({
      id: 'burn-pace-critical',
      type: 'WARNING',
      priority: 'HIGH',
      title: 'High burn rate detected',
      message: `At ₹${Math.round(summary.avgDailyExpense).toLocaleString('en-IN')}/day, projected month-end spend could top your income by ₹${Math.round(summary.projectedMonthlyExpense - summary.income).toLocaleString('en-IN')}.`,
      metric: `₹${Math.round(summary.projectedMonthlyExpense / 1000).toFixed(1)}k proj`,
      tag: 'Pace',
      score: 92,
    });
  } else if (summary.income > 0 && summary.savingsRate >= 25) {
    insights.push({
      id: 'savings-strong',
      type: 'ACHIEVEMENT',
      priority: 'HIGH',
      title: 'Strong savings momentum',
      message: `You retained ${summary.savingsRate.toFixed(1)}% of income — ₹${Math.round(summary.netCashFlow).toLocaleString('en-IN')} net positive cashflow.`,
      metric: `${summary.savingsRate.toFixed(0)}% saved`,
      tag: 'Savings',
      score: 85,
    });
  }

  // Savings rate delta
  if (deltas.savingsRatePts !== null && Math.abs(deltas.savingsRatePts) >= 5) {
    const up = deltas.savingsRatePts > 0;
    insights.push({
      id: 'savings-shift',
      type: up ? 'ACHIEVEMENT' : 'WARNING',
      priority: up ? 'MEDIUM' : 'HIGH',
      title: up ? 'Savings rate climbed' : 'Savings rate dipped',
      message: `Savings rate moved ${up ? 'up' : 'down'} by ${Math.abs(deltas.savingsRatePts).toFixed(1)} pts compared to ${window.prevLabel.replace('vs ', '')}.`,
      metric: `${up ? '+' : ''}${deltas.savingsRatePts.toFixed(1)} pts`,
      tag: 'Savings',
      score: up ? 76 : 84,
    });
  }

  // Biggest category riser
  const topRiser = risers.find((r) => r.deltaAmount >= 500 && r.prevAmount > 0);
  if (topRiser) {
    insights.push({
      id: `cat-rise-${topRiser.categoryId}`,
      type: 'WARNING',
      priority: 'HIGH',
      title: `${topRiser.name} spend surged`,
      message: `Up ₹${Math.round(topRiser.deltaAmount).toLocaleString('en-IN')} (${topRiser.deltaPct ? `+${topRiser.deltaPct.toFixed(0)}%` : 'new'}) compared to the previous period.`,
      metric: `+₹${Math.round(topRiser.deltaAmount).toLocaleString('en-IN')}`,
      tag: 'Category',
      score: 82,
      relatedCategoryId: topRiser.categoryId,
    });
  }

  // Biggest category drop (win!)
  const topFaller = fallers.find((f) => Math.abs(f.deltaAmount) >= 500 && f.prevAmount > 0);
  if (topFaller) {
    insights.push({
      id: `cat-drop-${topFaller.categoryId}`,
      type: 'ACHIEVEMENT',
      priority: 'MEDIUM',
      title: `Saved on ${topFaller.name}`,
      message: `Down ₹${Math.round(Math.abs(topFaller.deltaAmount)).toLocaleString('en-IN')} (${Math.abs(topFaller.deltaPct || 0).toFixed(0)}%) vs the previous period.`,
      metric: `-₹${Math.round(Math.abs(topFaller.deltaAmount)).toLocaleString('en-IN')}`,
      tag: 'Category',
      score: 72,
      relatedCategoryId: topFaller.categoryId,
    });
  }

  // Category dominance
  if (categoryBreakdown.length > 0 && categoryBreakdown[0].percentage >= 35) {
    const top = categoryBreakdown[0];
    insights.push({
      id: 'cat-concentration',
      type: 'OBSERVATION',
      priority: 'MEDIUM',
      title: `${top.name} dominates spend`,
      message: `${top.percentage.toFixed(0)}% of your accountable spending went to ${top.name} across ${top.txCount} transactions.`,
      metric: `${top.percentage.toFixed(0)}% share`,
      tag: 'Category',
      score: 68,
      relatedCategoryId: top.categoryId,
    });
  }

  // Weekend surge
  if (
    weekendSplit.weekendCount >= 3 &&
    weekendSplit.weekdayCount >= 3 &&
    weekendSplit.weekendAvgPerDay > weekendSplit.weekdayAvgPerDay * 1.4
  ) {
    const ratio = weekendSplit.weekendAvgPerDay / Math.max(1, weekendSplit.weekdayAvgPerDay);
    insights.push({
      id: 'weekend-surge',
      type: 'OBSERVATION',
      priority: 'MEDIUM',
      title: 'Weekend spending spike',
      message: `Your daily spend on Sat–Sun is ${ratio.toFixed(1)}× higher than weekdays (₹${Math.round(weekendSplit.weekendAvgPerDay).toLocaleString('en-IN')} vs ₹${Math.round(weekendSplit.weekdayAvgPerDay).toLocaleString('en-IN')}/day).`,
      metric: `${ratio.toFixed(1)}× higher`,
      tag: 'Behavior',
      score: 66,
    });
  }

  // Peak Day of Week
  const peakDow = [...dayOfWeek].sort((a, b) => b.total - a.total)[0];
  if (peakDow && peakDow.total > 0 && summary.expense > 0) {
    const share = (peakDow.total / summary.expense) * 100;
    if (share >= 22) {
      insights.push({
        id: 'peak-dow',
        type: 'OBSERVATION',
        priority: 'LOW',
        title: `${peakDow.day} is your highest spend day`,
        message: `${share.toFixed(0)}% of total expenses happened on ${peakDow.day}s (₹${Math.round(peakDow.total).toLocaleString('en-IN')} across ${peakDow.txCount} entries).`,
        metric: `${share.toFixed(0)}% on ${peakDow.day}`,
        tag: 'Behavior',
        score: 52,
      });
    }
  }

  // Unusual spike anomaly (> 4x median or avg, at least 8 tx)
  if (summary.expenseTxCount >= 8 && largestExpenses.length > 0) {
    const threshold = Math.max(summary.avgTicket * 4, summary.medianTicket * 5, 2500);
    const spikes = largestExpenses.filter((tx) => tx.amount > threshold);
    if (spikes.length > 0) {
      const topSpike = spikes[0];
      insights.push({
        id: `anomaly-${topSpike.id}`,
        type: 'WARNING',
        priority: 'MEDIUM',
        title: 'Outlier expense detected',
        message: `"${topSpike.description}" (₹${Math.round(topSpike.amount).toLocaleString('en-IN')}) is ${(topSpike.amount / Math.max(1, summary.avgTicket)).toFixed(1)}× your average transaction size.`,
        metric: `${(topSpike.amount / Math.max(1, summary.avgTicket)).toFixed(1)}× avg`,
        tag: 'Anomaly',
        score: 78,
        relatedCategoryId: topSpike.categoryId,
      });
    }
  }

  // Small frequent leak (< ₹500 transactions)
  const microBucket = sizeBuckets.slice(0, 2);
  const microCount = microBucket.reduce((s, b) => s + b.count, 0);
  const microTotal = microBucket.reduce((s, b) => s + b.total, 0);
  if (microCount >= 10 && summary.expense > 0 && (microTotal / summary.expense) * 100 >= 12) {
    insights.push({
      id: 'micro-spends',
      type: 'TIP',
      priority: 'MEDIUM',
      title: 'Small spends add up fast',
      message: `${microCount} purchases under ₹500 totaled ₹${Math.round(microTotal).toLocaleString('en-IN')} (${((microTotal / summary.expense) * 100).toFixed(0)}% of total spend).`,
      metric: `${microCount} small tx`,
      tag: 'Habit',
      score: 64,
    });
  }

  // Credit card dependency
  const cardSpend = paymentMethodSplit
    .filter((p) => p.kind === 'CARD')
    .reduce((s, p) => s + p.amount, 0);
  const cardShare = summary.expense > 0 ? (cardSpend / summary.expense) * 100 : 0;
  if (cardShare >= 50 && cardSpend > 0) {
    insights.push({
      id: 'card-share',
      type: 'TIP',
      priority: 'MEDIUM',
      title: 'High credit card share',
      message: `${cardShare.toFixed(0)}% of expenses (₹${Math.round(cardSpend).toLocaleString('en-IN')}) were charged to credit cards. Keep an eye on statement due dates.`,
      metric: `${cardShare.toFixed(0)}% card`,
      tag: 'Credit',
      score: 62,
    });
  }

  // Zero-spend days achievement
  if (window.days >= 7 && summary.zeroSpendDays >= Math.ceil(window.days * 0.3)) {
    insights.push({
      id: 'no-spend-days',
      type: 'ACHIEVEMENT',
      priority: 'LOW',
      title: `${summary.zeroSpendDays} zero-spend days`,
      message: `You kept spending to ₹0 on ${((summary.zeroSpendDays / window.days) * 100).toFixed(0)}% of the days in this period.`,
      metric: `${summary.zeroSpendDays} days`,
      tag: 'Habit',
      score: 58,
    });
  }

  // Budget alerts
  const overBudget = budgetPerformance.find((b) => b.status === 'OVER');
  if (overBudget) {
    insights.push({
      id: `budget-over-${overBudget.id}`,
      type: 'WARNING',
      priority: 'CRITICAL',
      title: `Budget exceeded: ${overBudget.name}`,
      message: `You've spent ₹${Math.round(overBudget.spent).toLocaleString('en-IN')} of ₹${Math.round(overBudget.budgeted).toLocaleString('en-IN')} (${overBudget.pct.toFixed(0)}%).`,
      metric: `${overBudget.pct.toFixed(0)}% used`,
      tag: 'Budget',
      score: 94,
    });
  }

  // Sort insights by priority then score
  const pRank: Record<RichInsightPriority, number> = {
    CRITICAL: 4,
    HIGH: 3,
    MEDIUM: 2,
    LOW: 1,
  };
  insights.sort((a, b) => {
    if (pRank[a.priority] !== pRank[b.priority]) {
      return pRank[b.priority] - pRank[a.priority];
    }
    return b.score - a.score;
  });

  return {
    window,
    summary,
    prevSummary,
    deltas,
    monthlySeries,
    dailySeries,
    categoryBreakdown,
    categoryMovers: { risers, fallers },
    categoryTrends,
    tagBreakdown,
    paymentMethodSplit,
    dayOfWeek,
    weekendSplit,
    heatmapDays,
    sizeBuckets,
    topDescriptions,
    largestExpenses,
    budgetPerformance,
    healthScore,
    insights,
    accountableExpenseTransactions,
  };
}

// ── Portfolio Extra Analytics ────────────────────────────────────────────────

export function computePortfolioDeploymentTimeline(
  stockTransactions: StockTransaction[]
): PortfolioDeploymentPoint[] {
  const map = new Map<string, { bought: number; sold: number }>();

  for (const tx of stockTransactions) {
    const d = new Date(tx.date);
    if (Number.isNaN(d.getTime())) continue;
    const key = format(d, 'yyyy-MM');
    if (!map.has(key)) map.set(key, { bought: 0, sold: 0 });
    const gross = tx.quantity * tx.price + (tx.charges || 0);
    const entry = map.get(key)!;
    if (tx.type === 'BUY') entry.bought += gross;
    else entry.sold += tx.quantity * tx.price;
  }

  const keys = Array.from(map.keys()).sort();
  if (keys.length === 0) return [];
  const multiYear = keys[0].slice(0, 4) !== keys[keys.length - 1].slice(0, 4);

  return keys.map((key) => {
    const [y, m] = key.split('-').map(Number);
    const v = map.get(key)!;
    return {
      key,
      label: multiYear
        ? format(new Date(y, m - 1, 1), "MMM ''yy")
        : format(new Date(y, m - 1, 1), 'MMM'),
      bought: Math.round(v.bought),
      sold: Math.round(v.sold),
      net: Math.round(v.bought - v.sold),
    };
  });
}

export function computeHoldingConcentration(holdings: Holding[], totalValue: number) {
  if (holdings.length === 0 || totalValue <= 0) {
    return { top1Pct: 0, top3Pct: 0, top5Pct: 0, winnersCount: 0, losersCount: 0 };
  }
  const sorted = [...holdings].sort((a, b) => b.currentValue - a.currentValue);
  const sumTop = (n: number) =>
    sorted.slice(0, n).reduce((s, h) => s + h.currentValue, 0);
  return {
    top1Pct: (sumTop(1) / totalValue) * 100,
    top3Pct: (sumTop(3) / totalValue) * 100,
    top5Pct: (sumTop(5) / totalValue) * 100,
    winnersCount: holdings.filter((h) => h.unrealisedPnL > 0).length,
    losersCount: holdings.filter((h) => h.unrealisedPnL < 0).length,
  };
}
