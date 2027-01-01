/**
 * smart-budget-engine.ts
 *
 * Pure, framework-agnostic Smart Budget Engine designed for real-life households:
 *  • Multi-income support (Guaranteed salary + Variable freelance/bonus)
 *  • Fixed monthly commitments (EMIs, rent, internet)
 *  • Dynamic / range-based monthly essentials (petrol, vegetables, fruits, non-veg)
 *  • Periodic & range-based sinking funds (bi-monthly EB bill ₹3k–₹5k, quarterly LIC ₹11k)
 *  • 12-month cashflow & peak-spike forecast with running reserve pool tracking
 *  • Guaranteed-income stress test ("what if freelance drops to ₹0?")
 *  • Split-aware + keyword-aware transaction matching without double-counting
 *  • Actionable insights & interactive What-If simulation
 *
 * Zero React or DB imports — safe to run in components, hooks, workers, and tests.
 */

import type {
  Budget,
  Category,
  HouseholdSettings,
  SmartBudgetItem,
  SmartBudgetSettings,
  SmartCadenceMonths,
  SmartIncomeFrequency,
  SmartIncomeSource,
  SmartRangeStrategy,
  Transaction,
} from './db-types';
import { getBudgetPeriodWindow } from './budget-engine';
import { getSplitPieces } from './split-utils';

// ─────────────────────────────────────────────────────────────────────────────
// CONSTANTS & HELPERS
// ─────────────────────────────────────────────────────────────────────────────

export const INCOME_FREQUENCY_MONTHS: Record<SmartIncomeFrequency, number> = {
  MONTHLY: 1,
  BI_MONTHLY: 2,
  QUARTERLY: 3,
  HALF_YEARLY: 6,
  YEARLY: 12,
};

export const isOccasionItem = (item: SmartBudgetItem): boolean =>
  item.bucket === 'SINKING' && item.itemKind === 'OCCASION';

export const CADENCE_LABELS: Record<SmartCadenceMonths, string> = {
  1: 'Monthly',
  2: 'Every 2 months',
  3: 'Quarterly (3 mo)',
  6: 'Half-yearly (6 mo)',
  12: 'Yearly (12 mo)',
};

export const toYearMonth = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

export const parseYearMonth = (ym: string): { year: number; month: number } | null => {
  const match = /^(\d{4})-(\d{2})$/.exec(ym.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1; // 0-indexed
  if (month < 0 || month > 11) return null;
  return { year, month };
};

/** Returns integer month index from year 0: year * 12 + month (0-indexed). */
export const yearMonthIndex = (ym: string): number | null => {
  const parsed = parseYearMonth(ym);
  if (!parsed) return null;
  return parsed.year * 12 + parsed.month;
};

export const addMonthsToYearMonth = (ym: string, offset: number): string => {
  const idx = yearMonthIndex(ym);
  if (idx === null) return ym;
  const next = idx + offset;
  const year = Math.floor(next / 12);
  const month = ((next % 12) + 12) % 12;
  return `${year}-${String(month + 1).padStart(2, '0')}`;
};

export const formatYearMonthLabel = (
  ym: string,
  style: 'short' | 'long' = 'short',
): string => {
  const parsed = parseYearMonth(ym);
  if (!parsed) return ym;
  const d = new Date(parsed.year, parsed.month, 1);
  return d.toLocaleDateString('en-IN', {
    month: style === 'long' ? 'long' : 'short',
    year: style === 'long' ? 'numeric' : '2-digit',
  });
};

const roundRupee = (n: number): number => (Number.isFinite(n) ? Math.round(n) : 0);

const normalizeText = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

// ─────────────────────────────────────────────────────────────────────────────
// AMOUNT & RESERVE MATH
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Normalizes a SmartIncomeSource to its monthly equivalent.
 */
export function getIncomeMonthlyEquivalent(source: SmartIncomeSource): number {
  const months = INCOME_FREQUENCY_MONTHS[source.frequency] || 1;
  const expected = Math.max(0, Number(source.expectedAmount) || 0);
  return roundRupee(expected / months);
}

/**
 * Effective amount bounds (min / avg / max) for one occurrence of a SmartBudgetItem.
 */
export function getItemOccurrenceRange(item: SmartBudgetItem): {
  min: number;
  avg: number;
  max: number;
} {
  if (item.amountMode === 'RANGE') {
    const rawMin = Math.max(0, Number(item.minAmount ?? item.amount) || 0);
    const rawMax = Math.max(rawMin, Number(item.maxAmount ?? rawMin) || rawMin);
    return {
      min: rawMin,
      avg: (rawMin + rawMax) / 2,
      max: rawMax,
    };
  }
  const exact = Math.max(0, Number(item.amount) || 0);
  return { min: exact, avg: exact, max: exact };
}

/**
 * Returns the planned amount for a single occurrence respecting `rangeStrategy`.
 * Defaults to CONSERVATIVE (ceiling) for RANGE items so variable spikes never surprise the user.
 */
export function getEffectiveOccurrenceAmount(
  item: SmartBudgetItem,
  strategyOverride?: SmartRangeStrategy,
): number {
  const { min, avg, max } = getItemOccurrenceRange(item);
  if (item.amountMode !== 'RANGE') return roundRupee(max);
  const strategy = strategyOverride ?? item.rangeStrategy ?? 'CONSERVATIVE';
  if (strategy === 'MINIMUM') return roundRupee(min);
  if (strategy === 'AVERAGE') return roundRupee(avg);
  return roundRupee(max);
}

/**
 * Returns the smoothed monthly reserve / budget allowance for any item.
 *  • Monthly fixed ₹30,000        → ₹30,000/mo
 *  • Bi-monthly EB ₹3,000–₹5,000  → ₹2,500/mo (CONSERVATIVE) / ₹2,000/mo (AVERAGE)
 *  • Quarterly LIC ₹11,000        → ₹3,667/mo
 */
export function getMonthlyReserve(
  item: SmartBudgetItem,
  strategyOverride?: SmartRangeStrategy,
): number {
  const cadence = Math.max(1, Number(item.cadenceMonths) || 1);
  const occurrence = getEffectiveOccurrenceAmount(item, strategyOverride);
  return roundRupee(occurrence / cadence);
}

/**
 * Exact (unrounded) monthly accrual for precise multi-month pool accumulation.
 */
function getExactMonthlyReserve(
  item: SmartBudgetItem,
  strategyOverride?: SmartRangeStrategy,
): number {
  const cadence = Math.max(1, Number(item.cadenceMonths) || 1);
  const occurrence = getEffectiveOccurrenceAmount(item, strategyOverride);
  return occurrence / cadence;
}

// ─────────────────────────────────────────────────────────────────────────────
// PERIODIC DUE SCHEDULE
// ─────────────────────────────────────────────────────────────────────────────

/**
 * True if `item` is scheduled to fall due in `targetYM` ("YYYY-MM").
 * Monthly items (cadence === 1) are always due every month.
 * Periodic items without `nextDueMonth` are assumed due at multiples of cadence starting now (caller passes fallback).
 */
export function isItemDueInMonth(
  item: SmartBudgetItem,
  targetYM: string,
  anchorFallbackYM?: string,
): boolean {
  const cadence = Math.max(1, Number(item.cadenceMonths) || 1);
  if (cadence === 1) return true;
  const targetIdx = yearMonthIndex(targetYM);
  const dueIdx = yearMonthIndex(item.nextDueMonth || anchorFallbackYM || targetYM);
  if (targetIdx === null || dueIdx === null) return false;
  const diff = targetIdx - dueIdx;
  return ((diff % cadence) + cadence) % cadence === 0;
}

/**
 * Number of months from `currentYM` until the next occurrence of `item` (0 = due this month).
 */
export function getMonthsUntilNextDue(
  item: SmartBudgetItem,
  currentYM: string,
): number {
  const cadence = Math.max(1, Number(item.cadenceMonths) || 1);
  if (cadence === 1) return 0;
  const curIdx = yearMonthIndex(currentYM);
  const dueIdx = yearMonthIndex(item.nextDueMonth || currentYM);
  if (curIdx === null || dueIdx === null) return 0;
  const diff = dueIdx - curIdx;
  return ((diff % cadence) + cadence) % cadence;
}

/**
 * Returns the next due month ("YYYY-MM") on or after `currentYM`.
 */
export function getNextDueYearMonth(
  item: SmartBudgetItem,
  currentYM: string,
): string {
  const monthsAway = getMonthsUntilNextDue(item, currentYM);
  return addMonthsToYearMonth(currentYM, monthsAway);
}

/**
 * Calculates how much of the sinking fund reserve should already be accumulated
 * *including* the current month's contribution so the target is ready in the due month.
 *
 * Example (Quarterly LIC ₹11,000, cadence 3, due in March):
 *  • Jan (2 months away) → 1 of 3 slices = ₹3,667 ready
 *  • Feb (1 month away)  → 2 of 3 slices = ₹7,333 ready
 *  • Mar (0 months away) → 3 of 3 slices = ₹11,000 ready
 */
export function getExpectedReserveBalance(
  item: SmartBudgetItem,
  currentYM: string,
  strategyOverride?: SmartRangeStrategy,
): {
  monthsUntilDue: number;
  slicesAccumulated: number;
  expectedSaved: number;
  targetAmount: number;
} {
  const cadence = Math.max(1, Number(item.cadenceMonths) || 1);
  const targetAmount = getEffectiveOccurrenceAmount(item, strategyOverride);
  if (cadence === 1) {
    return {
      monthsUntilDue: 0,
      slicesAccumulated: 1,
      expectedSaved: targetAmount,
      targetAmount,
    };
  }
  const monthsUntilDue = getMonthsUntilNextDue(item, currentYM);
  const slicesAccumulated = cadence - monthsUntilDue;
  const expectedSaved = roundRupee(
    (targetAmount * slicesAccumulated) / cadence,
  );
  return { monthsUntilDue, slicesAccumulated, expectedSaved, targetAmount };
}

// ─────────────────────────────────────────────────────────────────────────────
// TRANSACTION MATCHING (SPLIT-AWARE + KEYWORD-AWARE, NO DOUBLE-COUNTING)
// ─────────────────────────────────────────────────────────────────────────────

interface ExpensePieceRef {
  tx: Transaction;
  amount: number;
  categoryId: string;
  subCategoryId?: string;
  text: string;
  normalizedTags: string[];
}

const matchesKeyword = (text: string, keywords?: string[]): boolean => {
  if (!keywords || keywords.length === 0 || !text) return false;
  return keywords.some((raw) => {
    const kw = normalizeText(raw);
    return kw.length >= 2 && text.includes(kw);
  });
};

const matchesTag = (normalizedTxTags: string[], item: SmartBudgetItem): boolean => {
  if (normalizedTxTags.length === 0) return false;
  const candidateTags: string[] = [...(item.matchTags ?? [])];
  // Auto-match occasion name against transaction tags even if user didn't add explicit matchTags
  if (isOccasionItem(item) && item.name.trim()) {
    candidateTags.push(item.name);
  }
  if (candidateTags.length === 0) return false;
  return candidateTags.some((raw) => {
    const target = normalizeText(raw);
    if (target.length < 2) return false;
    return normalizedTxTags.some(
      (txTag) =>
        txTag === target ||
        (target.length >= 3 && (txTag.includes(target) || target.includes(txTag))),
    );
  });
};

/**
 * Scores how well a single expense piece matches a SmartBudgetItem.
 * Higher score wins so tag matches (e.g. "Valentine's Day") and specific sub-category
 * matches always beat broad parent-category matches — preventing double-counting!
 */
function scorePieceMatch(piece: ExpensePieceRef, item: SmartBudgetItem): number {
  const hasCat = Boolean(item.categoryId);
  const hasSub = Boolean(item.subCategoryId);
  const hasKw = Boolean(item.matchKeywords && item.matchKeywords.length > 0);

  // Highest priority: explicit occasion/event tag match (so a Valentine's dinner tagged
  // "Valentine's Day" fills the occasion fund instead of inflating normal Dining!)
  if (matchesTag(piece.normalizedTags, item)) return 120;

  const subMatches = hasSub && piece.subCategoryId === item.subCategoryId;
  const catMatches = hasCat && piece.categoryId === item.categoryId;
  const kwMatches = hasKw && matchesKeyword(piece.text, item.matchKeywords);

  if (subMatches && kwMatches) return 100;
  if (subMatches) return 90;
  if (catMatches && kwMatches) return 80;
  if (!hasSub && catMatches) {
    // Only match parent-only if this piece isn't matched more specifically elsewhere
    return 50;
  }
  if (kwMatches) {
    // Keyword match works even if the user didn't link a category yet!
    return hasCat ? 35 : 70;
  }
  return 0;
}

/**
 * Scores an INCOME transaction against a SmartIncomeSource.
 */
function scoreIncomeMatch(tx: Transaction, src: SmartIncomeSource): number {
  const text = normalizeText(tx.description || '');
  const catMatches = Boolean(src.categoryId && tx.categoryId === src.categoryId);
  const kwMatches = matchesKeyword(text, src.matchKeywords);
  const nameMatches = normalizeText(src.name).length >= 3 && text.includes(normalizeText(src.name));

  if (catMatches && (kwMatches || nameMatches)) return 100;
  if (kwMatches) return 80;
  if (nameMatches) return 60;
  if (catMatches) return 50;
  return 0;
}

// ─────────────────────────────────────────────────────────────────────────────
// SNAPSHOT TYPES
// ─────────────────────────────────────────────────────────────────────────────

export interface SmartIncomeStatus {
  source: SmartIncomeSource;
  monthlyExpected: number;
  actualReceived: number;
  gap: number;
  status: 'RECEIVED' | 'PARTIAL' | 'PENDING' | 'EXCEEDED';
  matchedTransactions: Transaction[];
}

export type SmartItemStatus =
  | 'ON_TRACK'
  | 'NEAR_LIMIT'
  | 'OVER_BUDGET'
  | 'PAID'
  | 'GOAL_MET'
  | 'DUE_NOW'
  | 'RESERVING'
  | 'READY'
  | 'UNDERFUNDED'
  | 'SAVED_BUFFER';

export interface SmartItemSnapshot {
  item: SmartBudgetItem;
  categoryName?: string;
  categoryColor?: string;
  categoryIcon?: string;
  /** Effective amount per occurrence (respecting range strategy) */
  occurrenceTarget: number;
  occurrenceMin: number;
  occurrenceMax: number;
  /** Smoothed monthly allowance / reserve */
  monthlyPlanned: number;
  monthlyMin: number;
  monthlyMax: number;
  /** Actual spending matched in the viewed period */
  actualSpent: number;
  /** For FIXED/VARIABLE: monthlyPlanned - actualSpent; for SINKING: occurrenceTarget - actualSpent when due */
  remaining: number;
  /** 0..∞ percentage spent against the relevant target */
  percentUsed: number;
  /** Positive means user spent LESS than ceiling/planned (buffer saved!) */
  varianceFromCeiling: number;
  isDueThisMonth: boolean;
  monthsUntilDue: number;
  nextDueYM: string;
  /** Sinking fund projected reserve ready (offset + accrued slices up to viewed month) */
  reserveSavedSoFar: number;
  reserveShortfall: number;
  /** true when item is a SINKING item with itemKind === 'OCCASION' */
  isOccasion: boolean;
  /** Runway-aware monthly save needed from NOW until due month (fixes short first-year runway like Jan -> Feb!) */
  runwayMonthlyNeeded: number;
  /** true when runwayMonthlyNeeded is meaningfully above the steady smoothed monthly reserve */
  isCatchUpRequired: boolean;
  status: SmartItemStatus;
  matchedTransactions: Transaction[];
}

export interface SmartInsight {
  id: string;
  severity: 'success' | 'info' | 'warning' | 'danger';
  category:
    | 'STRESS_TEST'
    | 'SPIKE'
    | 'PACING'
    | 'VARIANCE'
    | 'INCOME'
    | 'SAVINGS'
    | 'UNPLANNED'
    | 'OCCASION';
  title: string;
  description: string;
  metric?: string;
}

export type SmartMonthIntensity = 'QUIET' | 'NORMAL' | 'HEAVY' | 'PEAK';

export interface SmartMonthForecast {
  yearMonth: string;
  label: string;
  incomeExpected: number;
  guaranteedIncome: number;
  fixedOutflow: number;
  variableOutflow: number;
  /** Fixed + Debt + Variable + Investment (base non-sinking monthly outflow for stacked bars) */
  nonSinkingOutflow: number;
  /** Actual periodic bills due in this month (creates cashflow spikes!) */
  sinkingBillsDue: number;
  /** Essential non-occasion periodic bills due this month (e.g. EB, LIC) */
  essentialSinkingBillsDue: number;
  /** Special occasion spending due this month (e.g. Valentine's Day, Diwali, Anniversary) */
  occasionSpendDue: number;
  /** Smoothed monthly reserve contribution (bills + occasions) */
  sinkingReserveContribution: number;
  /** Smoothed monthly reserve contribution for occasions alone */
  occasionReserveContribution: number;
  dueBillNames: string[];
  dueOccasionNames: string[];
  /** Total cash leaving bank account this month */
  totalCashOutflow: number;
  /** Smoothed monthly budget cost */
  smoothedOutflow: number;
  netCashflow: number;
  netCashflowBaseOnly: number;
  isSpikeMonth: boolean;
  /** Relative month intensity badge: QUIET (low spend), NORMAL, HEAVY, or PEAK */
  monthIntensity: SmartMonthIntensity;
  /** Running reserve pool balance after paying due bills & occasions */
  reservePoolBalance: number;
}

export interface SmartBudgetSnapshot {
  periodStart: Date;
  periodEnd: Date;
  yearMonth: string;
  daysInMonth: number;
  daysElapsed: number;
  daysRemaining: number;
  expectedPacePct: number;

  // Income
  incomeStatuses: SmartIncomeStatus[];
  expectedIncomeTotal: number;
  guaranteedIncomeTotal: number;
  variableIncomeTotal: number;
  actualIncomeReceived: number;
  unmatchedIncomeTotal: number;

  // Buckets
  fixedItems: SmartItemSnapshot[];
  variableItems: SmartItemSnapshot[];
  sinkingItems: SmartItemSnapshot[];
  /** Essential non-occasion sinking bills (e.g. EB, LIC) */
  sinkingBillItems: SmartItemSnapshot[];
  /** Special occasions & seasonal goals (e.g. New Year, Valentine's, Diwali, Anniversary) */
  occasionItems: SmartItemSnapshot[];
  debtItems: SmartItemSnapshot[];
  investmentItems: SmartItemSnapshot[];

  // Totals
  fixedTotal: number;
  variableTotal: number;
  variableMinTotal: number;
  variableMaxTotal: number;
  sinkingReserveTotal: number;
  sinkingReserveAvgTotal: number;
  sinkingBillsDueThisMonth: number;
  /** Monthly smoothed reserve for essential periodic bills only */
  billSinkingReserveTotal: number;
  /** Monthly smoothed reserve for special occasions only */
  occasionReserveTotal: number;
  /** Runway-aware monthly save needed across upcoming unfunded occasions */
  occasionRunwayMonthlyTotal: number;
  /** Occasion spend scheduled in the viewed month */
  occasionDueThisMonth: number;
  /** Essential periodic bill spend scheduled in the viewed month */
  billSinkingDueThisMonth: number;
  debtTotal: number;
  investmentTotal: number;

  /** fixedTotal + variableTotal + sinkingReserveTotal (living consumption) */
  livingExpenseOutflow: number;
  /** livingExpenseOutflow + debtTotal + investmentTotal (total cash planned to leave bank) */
  monthlyPlannedOutflow: number;
  /** fixedTotal + variableTotal + sinkingBillsDueThisMonth + debtTotal + investmentTotal */
  rawCashOutflowPlannedThisMonth: number;

  actualFixedSpent: number;
  actualVariableSpent: number;
  actualSinkingPaid: number;
  actualDebtPaid: number;
  actualInvestmentPaid: number;
  unplannedExpenses: { amount: number; transactions: Transaction[] };
  unplannedDebt: { amount: number; transactions: Transaction[] };
  unplannedInvestments: { amount: number; transactions: Transaction[] };
  totalActualExpenses: number;

  // Dual Savings Metrics (Cash Saved vs Real Savings incl. Investments)
  /** Cash left in bank after living expenses, debt, and investment goals (full income) */
  projectedCashSavedFull: number;
  cashSavingsRateFullPct: number;
  /** Total wealth preserved: investments + cash left (full income) */
  projectedRealSavingsFull: number;
  realSavingsRateFullPct: number;
  /** Cash left in bank (guaranteed base salary only) */
  projectedCashSavedBaseOnly: number;
  cashSavingsRateBaseOnlyPct: number;
  /** Total wealth preserved (guaranteed base salary only) */
  projectedRealSavingsBaseOnly: number;
  realSavingsRateBaseOnlyPct: number;
  /** Live cash left in bank this period: income − (expense + debt + investment) */
  liveCashSaved: number;
  liveCashSavingsRatePct: number;
  /** Live real savings this period: investments + cash left */
  liveRealSavings: number;
  liveRealSavingsRatePct: number;

  // Surplus & safety (kept for compatibility; surplus = cash saved, savingsRate = real savings rate)
  projectedSurplusFull: number;
  projectedSurplusBaseOnly: number;
  savingsRateFullPct: number;
  savingsRateBaseOnlyPct: number;
  fixedToGuaranteedPct: number;
  /** Safe to spend on remaining variable essentials + discretionary this month */
  safeToSpendRemaining: number;
  /** Remaining allowance for variable essentials alone */
  variableRemaining: number;
  dailySafeVariableSpend: number;
  /** Actual cash surplus so far (actual income - actual expenses - debt - investment) */
  liveNetCashflow: number;

  /** Is the user's guaranteed salary alone enough to cover all fixed + dynamic + reserves? */
  isBaseIncomeSelfSufficient: boolean;
  /** Upcoming spike warning inside next 3 months, if any */
  nextSpikeMonth: SmartMonthForecast | null;
  /** true when user has occasions planned and this month has no occasions or bill spike */
  isQuietMonth: boolean;
  /** Soonest upcoming (or current-month) occasion snapshot */
  nextOccasion: SmartItemSnapshot | null;
  /** Next quiet month (0 occasions due) in the 12-month forecast */
  nextQuietMonth: SmartMonthForecast | null;
  /** Minimum projected reserve pool balance across the 12-month horizon */
  occasionPoolMinBalance: number;

  insights: SmartInsight[];
  forecast: SmartMonthForecast[];
}

// ─────────────────────────────────────────────────────────────────────────────
// CORE SNAPSHOT COMPUTATION
// ─────────────────────────────────────────────────────────────────────────────

export function calculateSmartBudgetSnapshot(
  budget: Budget,
  transactions: Transaction[],
  categories: Category[],
  viewDate: Date = new Date(),
  settings?: HouseholdSettings | null,
  strategyOverride?: SmartRangeStrategy,
): SmartBudgetSnapshot {
  const { start: periodStart, end: periodEnd } = getBudgetPeriodWindow(
    budget,
    viewDate,
    settings,
  );
  const yearMonth = toYearMonth(viewDate);

  // Days progress inside the period
  const msPerDay = 86_400_000;
  const daysInMonth = Math.max(
    1,
    Math.round((periodEnd.getTime() - periodStart.getTime()) / msPerDay) + 1,
  );
  const today = new Date();
  let daysElapsed = daysInMonth;
  if (today < periodStart) daysElapsed = 0;
  else if (today <= periodEnd) {
    const startMidnight = new Date(periodStart);
    startMidnight.setHours(0, 0, 0, 0);
    const todayMidnight = new Date(today);
    todayMidnight.setHours(0, 0, 0, 0);
    daysElapsed = Math.min(
      daysInMonth,
      Math.max(1, Math.round((todayMidnight.getTime() - startMidnight.getTime()) / msPerDay) + 1),
    );
  }
  const daysRemaining = Math.max(0, daysInMonth - daysElapsed);
  const expectedPacePct = Math.round((daysElapsed / daysInMonth) * 100);

  const catMap = new Map(categories.map((c) => [c.id, c]));
  const incomeSources = budget.smartIncomeSources ?? [];
  const items = budget.smartItems ?? [];

  // Period transactions
  const periodTxs = transactions.filter((t) => {
    const d = new Date(t.date);
    return d >= periodStart && d <= periodEnd;
  });
  const periodIncomes = periodTxs.filter((t) => t.type === 'INCOME');
  const periodExpenses = periodTxs.filter((t) => t.type === 'EXPENSE');
  const periodDebts = periodTxs.filter((t) => t.type === 'DEBT');
  const periodInvestments = periodTxs.filter((t) => t.type === 'INVESTMENT');

  // ── 1. Income Matching ────────────────────────────────────────────────────
  const incomeSpendBySource = new Map<string, { amount: number; txs: Transaction[] }>();
  for (const src of incomeSources) {
    incomeSpendBySource.set(src.id, { amount: 0, txs: [] });
  }
  let unmatchedIncomeTotal = 0;

  for (const tx of periodIncomes) {
    let bestSrc: SmartIncomeSource | null = null;
    let bestScore = 0;
    for (const src of incomeSources) {
      const score = scoreIncomeMatch(tx, src);
      if (score > bestScore) {
        bestScore = score;
        bestSrc = src;
      }
    }
    if (bestSrc) {
      const bucket = incomeSpendBySource.get(bestSrc.id)!;
      bucket.amount += Number(tx.amount) || 0;
      bucket.txs.push(tx);
    } else {
      unmatchedIncomeTotal += Number(tx.amount) || 0;
    }
  }

  const incomeStatuses: SmartIncomeStatus[] = incomeSources.map((source) => {
    const monthlyExpected = getIncomeMonthlyEquivalent(source);
    const rec = incomeSpendBySource.get(source.id)!;
    const actualReceived = roundRupee(rec.amount);
    const gap = roundRupee(monthlyExpected - actualReceived);
    let status: SmartIncomeStatus['status'] = 'PENDING';
    if (actualReceived === 0) status = 'PENDING';
    else if (actualReceived > monthlyExpected * 1.02) status = 'EXCEEDED';
    else if (actualReceived >= monthlyExpected * 0.98) status = 'RECEIVED';
    else status = 'PARTIAL';
    return {
      source,
      monthlyExpected,
      actualReceived,
      gap,
      status,
      matchedTransactions: rec.txs,
    };
  });

  const expectedIncomeTotal = incomeStatuses.reduce((s, x) => s + x.monthlyExpected, 0);
  const guaranteedIncomeTotal = incomeStatuses
    .filter((x) => x.source.isGuaranteed)
    .reduce((s, x) => s + x.monthlyExpected, 0);
  const variableIncomeTotal = expectedIncomeTotal - guaranteedIncomeTotal;
  const actualIncomeReceived = roundRupee(
    periodIncomes.reduce((s, t) => s + (Number(t.amount) || 0), 0),
  );

  // ── 2. Split-Aware, Type-Aware Outflow Matching ───────────────────────────
  const itemMatches = new Map<string, { amount: number; txs: Transaction[] }>();
  for (const item of items) {
    itemMatches.set(item.id, { amount: 0, txs: [] });
  }

  const expenseBucketItems = items.filter(
    (i) => i.bucket === 'FIXED' || i.bucket === 'VARIABLE' || i.bucket === 'SINKING',
  );
  const debtBucketItems = items.filter((i) => i.bucket === 'DEBT');
  const investmentBucketItems = items.filter((i) => i.bucket === 'INVESTMENT');

  const matchBucketTransactions = (
    txs: Transaction[],
    candidateItems: SmartBudgetItem[],
  ): { amount: number; transactions: Transaction[] } => {
    let unplanned = 0;
    const unplannedIds = new Set<string>();
    const unplannedList: Transaction[] = [];

    for (const tx of txs) {
      const pieces = getSplitPieces(tx);
      for (const piece of pieces) {
        const pieceRef: ExpensePieceRef = {
          tx,
          amount: piece.amount,
          categoryId: piece.categoryId,
          subCategoryId: piece.subCategoryId,
          text: normalizeText(`${tx.description || ''} ${piece.note || ''}`),
          normalizedTags: (tx.tags ?? []).map(normalizeText).filter(Boolean),
        };

        let bestItem: SmartBudgetItem | null = null;
        let bestScore = 0;
        for (const item of candidateItems) {
          const score = scorePieceMatch(pieceRef, item);
          if (score > bestScore) {
            bestScore = score;
            bestItem = item;
          }
        }

        if (bestItem) {
          const bucket = itemMatches.get(bestItem.id)!;
          bucket.amount += piece.amount;
          if (!bucket.txs.some((t) => t.id === tx.id)) {
            bucket.txs.push(tx);
          }
        } else {
          unplanned += piece.amount;
          if (!unplannedIds.has(tx.id)) {
            unplannedIds.add(tx.id);
            unplannedList.push(tx);
          }
        }
      }
    }

    return { amount: roundRupee(unplanned), transactions: unplannedList };
  };

  const unplannedExpRes = matchBucketTransactions(periodExpenses, expenseBucketItems);
  const unplannedDebtRes = matchBucketTransactions(periodDebts, debtBucketItems);
  const unplannedInvRes = matchBucketTransactions(periodInvestments, investmentBucketItems);

  const unplannedAmount = unplannedExpRes.amount;
  const unplannedTxs = unplannedExpRes.transactions;

  // ── 3. Build Item Snapshots ───────────────────────────────────────────────
  const buildSnapshot = (item: SmartBudgetItem): SmartItemSnapshot => {
    const cat = item.categoryId ? catMap.get(item.categoryId) : undefined;
    const range = getItemOccurrenceRange(item);
    const occurrenceTarget = getEffectiveOccurrenceAmount(item, strategyOverride);
    const cadence = Math.max(1, Number(item.cadenceMonths) || 1);
    const monthlyPlanned = getMonthlyReserve(item, strategyOverride);
    const monthlyMin = roundRupee(range.min / cadence);
    const monthlyMax = roundRupee(range.max / cadence);

    const match = itemMatches.get(item.id)!;
    const actualSpent = roundRupee(match.amount);
    const isDueThisMonth = isItemDueInMonth(item, yearMonth);
    const expectedRes = getExpectedReserveBalance(item, yearMonth, strategyOverride);
    const nextDueYM = getNextDueYearMonth(item, yearMonth);

    const isOccasion = isOccasionItem(item);

    // Reserve saved:
    //  • For regular BILL sinking funds: user's starting offset + accrued slices (unchanged legacy math)
    //  • For OCCASION items with explicit reserveBalanceOffset: use actual offset honestly so a
    //    newly added Feb Valentine's plan in Jan shows ₹0 saved & catch-up runway instead of pretending
    //    you already saved 11/12 months!
    const baseReserve = Math.max(0, Number(item.reserveBalanceOffset) || 0);
    const hasExplicitOccasionOffset = isOccasion && item.reserveBalanceOffset !== undefined;
    const rawReserve =
      item.bucket === 'SINKING'
        ? hasExplicitOccasionOffset
          ? Math.min(occurrenceTarget, baseReserve)
          : Math.min(occurrenceTarget, baseReserve + expectedRes.expectedSaved)
        : monthlyPlanned;
    const reserveSavedSoFar =
      item.bucket === 'SINKING' && isDueThisMonth && actualSpent > 0
        ? Math.max(0, roundRupee(rawReserve - actualSpent))
        : roundRupee(rawReserve);
    const reserveShortfall =
      item.bucket === 'SINKING'
        ? isDueThisMonth && actualSpent > 0
          ? 0
          : Math.max(0, occurrenceTarget - reserveSavedSoFar)
        : 0;

    // Runway-aware monthly save needed from NOW until due month (inclusive of due month)
    const monthsLeftInclNow = Math.max(1, expectedRes.monthsUntilDue + 1);
    const runwayMonthlyNeeded =
      item.bucket === 'SINKING'
        ? isDueThisMonth && actualSpent > 0
          ? 0
          : roundRupee(reserveShortfall / monthsLeftInclNow)
        : monthlyPlanned;
    const isCatchUpRequired =
      item.bucket === 'SINKING' &&
      !(isDueThisMonth && actualSpent > 0) &&
      reserveShortfall > 0 &&
      runwayMonthlyNeeded > monthlyPlanned * 1.15;

    // Relevant comparison target
    const targetForStatus =
      item.bucket === 'SINKING' ? occurrenceTarget : monthlyPlanned;
    const remaining = roundRupee(targetForStatus - actualSpent);
    const percentUsed =
      targetForStatus > 0 ? Math.round((actualSpent / targetForStatus) * 100) : 0;
    const varianceFromCeiling = roundRupee(range.max - actualSpent);

    let status: SmartItemStatus = 'ON_TRACK';
    if (item.bucket === 'SINKING') {
      if (isDueThisMonth && actualSpent > 0) {
        if (actualSpent > range.max) status = 'OVER_BUDGET';
        else if (item.amountMode === 'RANGE' && actualSpent < range.max) status = 'SAVED_BUFFER';
        else status = 'PAID';
      } else if (isDueThisMonth) {
        status = reserveSavedSoFar >= occurrenceTarget ? 'DUE_NOW' : 'UNDERFUNDED';
      } else if (reserveSavedSoFar >= occurrenceTarget) {
        status = 'READY';
      } else {
        status = 'RESERVING';
      }
    } else if (item.bucket === 'INVESTMENT') {
      // Inverted goal semantics: meeting or exceeding target is a win!
      if (actualSpent >= monthlyPlanned && monthlyPlanned > 0) status = 'GOAL_MET';
      else if (actualSpent > 0) status = 'RESERVING';
      else status = 'ON_TRACK';
    } else if (item.bucket === 'FIXED' || item.bucket === 'DEBT') {
      if (actualSpent === 0) status = 'ON_TRACK';
      else if (actualSpent > monthlyPlanned * 1.02) status = 'OVER_BUDGET';
      else if (actualSpent >= monthlyPlanned * 0.95) status = 'PAID';
      else status = 'ON_TRACK';
    } else {
      // VARIABLE
      if (actualSpent > monthlyMax) status = 'OVER_BUDGET';
      else if (actualSpent > monthlyPlanned) status = 'NEAR_LIMIT';
      else if (percentUsed >= 85) status = 'NEAR_LIMIT';
      else status = 'ON_TRACK';
    }

    return {
      item,
      categoryName: cat?.name,
      categoryColor: cat?.color,
      categoryIcon: cat?.icon,
      occurrenceTarget,
      occurrenceMin: roundRupee(range.min),
      occurrenceMax: roundRupee(range.max),
      monthlyPlanned,
      monthlyMin,
      monthlyMax,
      actualSpent,
      remaining,
      percentUsed,
      varianceFromCeiling,
      isDueThisMonth,
      monthsUntilDue: expectedRes.monthsUntilDue,
      nextDueYM,
      reserveSavedSoFar,
      reserveShortfall,
      isOccasion,
      runwayMonthlyNeeded,
      isCatchUpRequired,
      status,
      matchedTransactions: match.txs,
    };
  };

  const fixedItems = items.filter((i) => i.bucket === 'FIXED').map(buildSnapshot);
  const variableItems = items.filter((i) => i.bucket === 'VARIABLE').map(buildSnapshot);
  const sinkingItems = items.filter((i) => i.bucket === 'SINKING').map(buildSnapshot);
  const sinkingBillItems = sinkingItems.filter((s) => !s.isOccasion);
  const occasionItems = sinkingItems
    .filter((s) => s.isOccasion)
    .sort((a, b) => a.monthsUntilDue - b.monthsUntilDue);
  const debtItems = items.filter((i) => i.bucket === 'DEBT').map(buildSnapshot);
  const investmentItems = items.filter((i) => i.bucket === 'INVESTMENT').map(buildSnapshot);

  // ── 4. Aggregate Monthly Totals ───────────────────────────────────────────
  const fixedTotal = fixedItems.reduce((s, x) => s + x.monthlyPlanned, 0);
  const variableTotal = variableItems.reduce((s, x) => s + x.monthlyPlanned, 0);
  const variableMinTotal = variableItems.reduce((s, x) => s + x.monthlyMin, 0);
  const variableMaxTotal = variableItems.reduce((s, x) => s + x.monthlyMax, 0);
  const sinkingReserveTotal = sinkingItems.reduce((s, x) => s + x.monthlyPlanned, 0);
  const sinkingReserveAvgTotal = sinkingItems.reduce(
    (s, x) => s + getMonthlyReserve(x.item, 'AVERAGE'),
    0,
  );
  const sinkingBillsDueThisMonth = sinkingItems
    .filter((x) => x.isDueThisMonth)
    .reduce((s, x) => s + x.occurrenceTarget, 0);
  const billSinkingReserveTotal = sinkingBillItems.reduce((s, x) => s + x.monthlyPlanned, 0);
  const occasionReserveTotal = occasionItems.reduce((s, x) => s + x.monthlyPlanned, 0);
  const occasionRunwayMonthlyTotal = occasionItems.reduce(
    (s, x) => s + x.runwayMonthlyNeeded,
    0,
  );
  const occasionDueThisMonth = occasionItems
    .filter((x) => x.isDueThisMonth)
    .reduce((s, x) => s + x.occurrenceTarget, 0);
  const billSinkingDueThisMonth = sinkingBillItems
    .filter((x) => x.isDueThisMonth)
    .reduce((s, x) => s + x.occurrenceTarget, 0);
  const debtTotal = debtItems.reduce((s, x) => s + x.monthlyPlanned, 0);
  const investmentTotal = investmentItems.reduce((s, x) => s + x.monthlyPlanned, 0);

  const livingExpenseOutflow = fixedTotal + variableTotal + sinkingReserveTotal;
  const mandatoryOutflow = livingExpenseOutflow + debtTotal;
  const monthlyPlannedOutflow = mandatoryOutflow + investmentTotal;
  const rawCashOutflowPlannedThisMonth =
    fixedTotal + variableTotal + sinkingBillsDueThisMonth + debtTotal + investmentTotal;

  const actualFixedSpent = fixedItems.reduce((s, x) => s + x.actualSpent, 0);
  const actualVariableSpent = variableItems.reduce((s, x) => s + x.actualSpent, 0);
  const actualSinkingPaid = sinkingItems.reduce((s, x) => s + x.actualSpent, 0);
  const actualDebtPaid = roundRupee(
    debtItems.reduce((s, x) => s + x.actualSpent, 0) + unplannedDebtRes.amount,
  );
  const actualInvestmentPaid = roundRupee(
    investmentItems.reduce((s, x) => s + x.actualSpent, 0) + unplannedInvRes.amount,
  );
  const totalActualExpenses = roundRupee(
    actualFixedSpent + actualVariableSpent + actualSinkingPaid + unplannedAmount,
  );

  // Dual savings:
  //   Cash Saved = Income − (Expense + Debt + Investment)   [cash left in bank]
  //   Real Savings = Investment + Cash Saved (= Income − Expense − Debt)
  const projectedCashSavedFull = roundRupee(expectedIncomeTotal - monthlyPlannedOutflow);
  const projectedRealSavingsFull = roundRupee(projectedCashSavedFull + investmentTotal);
  const cashSavingsRateFullPct =
    expectedIncomeTotal > 0
      ? Math.round((projectedCashSavedFull / expectedIncomeTotal) * 1000) / 10
      : 0;
  const realSavingsRateFullPct =
    expectedIncomeTotal > 0
      ? Math.round((projectedRealSavingsFull / expectedIncomeTotal) * 1000) / 10
      : 0;

  const projectedCashSavedBaseOnly = roundRupee(
    guaranteedIncomeTotal - monthlyPlannedOutflow,
  );
  const projectedRealSavingsBaseOnly = roundRupee(
    projectedCashSavedBaseOnly + investmentTotal,
  );
  const cashSavingsRateBaseOnlyPct =
    guaranteedIncomeTotal > 0
      ? Math.round((projectedCashSavedBaseOnly / guaranteedIncomeTotal) * 1000) / 10
      : 0;
  const realSavingsRateBaseOnlyPct =
    guaranteedIncomeTotal > 0
      ? Math.round((projectedRealSavingsBaseOnly / guaranteedIncomeTotal) * 1000) / 10
      : 0;

  const projectedSurplusFull = projectedCashSavedFull;
  const projectedSurplusBaseOnly = projectedCashSavedBaseOnly;
  const savingsRateFullPct = realSavingsRateFullPct;
  const savingsRateBaseOnlyPct = realSavingsRateBaseOnlyPct;

  const fixedAndDebtTotal = fixedTotal + debtTotal;
  const fixedToGuaranteedPct =
    guaranteedIncomeTotal > 0
      ? Math.round((fixedAndDebtTotal / guaranteedIncomeTotal) * 100)
      : 0;

  // Safe-to-spend remaining: protects Fixed + Debt + Sinking Reserves + Investment Goals first!
  const activeIncomeBase =
    expectedIncomeTotal > 0
      ? actualIncomeReceived >= guaranteedIncomeTotal
        ? Math.max(actualIncomeReceived, expectedIncomeTotal)
        : expectedIncomeTotal
      : actualIncomeReceived;
  const safeToSpendRemaining = roundRupee(
    activeIncomeBase -
      fixedTotal -
      debtTotal -
      sinkingReserveTotal -
      investmentTotal -
      actualVariableSpent -
      unplannedAmount,
  );
  const variableRemaining = roundRupee(variableTotal - actualVariableSpent);
  const dailySafeVariableSpend =
    daysRemaining > 0
      ? roundRupee(Math.max(0, variableRemaining) / daysRemaining)
      : Math.max(0, variableRemaining);

  const liveCashSaved = roundRupee(
    actualIncomeReceived - totalActualExpenses - actualDebtPaid - actualInvestmentPaid,
  );
  const liveRealSavings = roundRupee(liveCashSaved + actualInvestmentPaid);
  const liveCashSavingsRatePct =
    actualIncomeReceived > 0
      ? Math.round((liveCashSaved / actualIncomeReceived) * 1000) / 10
      : 0;
  const liveRealSavingsRatePct =
    actualIncomeReceived > 0
      ? Math.round((liveRealSavings / actualIncomeReceived) * 1000) / 10
      : 0;
  const liveNetCashflow = liveCashSaved;
  // Base income self-sufficiency checks mandatory living + debt (excluding optional investment goals)
  const isBaseIncomeSelfSufficient = guaranteedIncomeTotal >= mandatoryOutflow;

  // ── 5. 12-Month Cashflow & Spike Forecast ─────────────────────────────────
  const forecast: SmartMonthForecast[] = [];
  // Seed reserve pool with already-accumulated expected reserves prior to this month
  // (plus user offsets) so the pool shows how sinking funds smooth every spike cleanly.
  let runningPool = sinkingItems.reduce((sum, s) => {
    const offset = Math.max(0, Number(s.item.reserveBalanceOffset) || 0);
    // For occasions with explicit reserveBalanceOffset, trust the honest saved balance
    if (s.isOccasion && s.item.reserveBalanceOffset !== undefined) {
      return sum + offset;
    }
    const cadence = Math.max(1, Number(s.item.cadenceMonths) || 1);
    const monthsUntil = s.monthsUntilDue;
    const preSlices = Math.max(0, cadence - monthsUntil - 1);
    const exactPre = preSlices * getExactMonthlyReserve(s.item, strategyOverride);
    return sum + exactPre + offset;
  }, 0);

  const nonSinkingOutflow = fixedTotal + debtTotal + variableTotal + investmentTotal;
  const avgOccasionPerOccurrence =
    occasionItems.length > 0
      ? occasionItems.reduce((s, o) => s + o.occurrenceTarget, 0) / occasionItems.length
      : 0;
  let occasionPoolMinBalance = Number.POSITIVE_INFINITY;

  for (let mOffset = 0; mOffset < 12; mOffset++) {
    const ym = addMonthsToYearMonth(yearMonth, mOffset);
    const dueBills = sinkingItems.filter((s) =>
      isItemDueInMonth(s.item, ym, yearMonth),
    );
    const dueEssentialBills = dueBills.filter((b) => !b.isOccasion);
    const dueOccasions = dueBills.filter((b) => b.isOccasion);

    const essentialSinkingBillsDue = dueEssentialBills.reduce(
      (s, b) => s + b.occurrenceTarget,
      0,
    );
    const occasionSpendDue = dueOccasions.reduce((s, b) => s + b.occurrenceTarget, 0);
    const sinkingBillsDue = essentialSinkingBillsDue + occasionSpendDue;

    const exactReserveAdd = sinkingItems.reduce(
      (s, b) => s + getExactMonthlyReserve(b.item, strategyOverride),
      0,
    );
    runningPool = runningPool + exactReserveAdd - sinkingBillsDue;
    if (runningPool < occasionPoolMinBalance) {
      occasionPoolMinBalance = runningPool;
    }

    const totalCashOutflow = nonSinkingOutflow + sinkingBillsDue;
    const smoothedOutflow = monthlyPlannedOutflow;
    // Spike month = actual sinking bills + occasions due exceed smoothed monthly reserve significantly
    const isSpikeMonth =
      sinkingBillsDue > 0 &&
      (dueBills.length >= 2 || sinkingBillsDue >= sinkingReserveTotal * 1.25);

    // Month Intensity (highlights Quiet months like March vs Heavy/Peak like Feb or Diwali!)
    let monthIntensity: SmartMonthIntensity = 'NORMAL';
    if (
      dueOccasions.length >= 2 ||
      (occasionSpendDue > 0 && occasionSpendDue >= Math.max(avgOccasionPerOccurrence * 1.3, occasionReserveTotal * 3)) ||
      (occasionSpendDue > 0 && isSpikeMonth && essentialSinkingBillsDue > 0)
    ) {
      monthIntensity = 'PEAK';
    } else if (occasionSpendDue > 0 || isSpikeMonth) {
      monthIntensity = 'HEAVY';
    } else if (occasionItems.length > 0 && occasionSpendDue === 0) {
      monthIntensity = 'QUIET';
    }

    forecast.push({
      yearMonth: ym,
      label: formatYearMonthLabel(ym, 'short'),
      incomeExpected: expectedIncomeTotal,
      guaranteedIncome: guaranteedIncomeTotal,
      fixedOutflow: fixedTotal,
      variableOutflow: variableTotal,
      nonSinkingOutflow,
      sinkingBillsDue,
      essentialSinkingBillsDue,
      occasionSpendDue,
      sinkingReserveContribution: sinkingReserveTotal,
      occasionReserveContribution: occasionReserveTotal,
      dueBillNames: dueBills.map((b) => b.item.name),
      dueOccasionNames: dueOccasions.map((b) => b.item.name),
      totalCashOutflow,
      smoothedOutflow,
      netCashflow: roundRupee(expectedIncomeTotal - totalCashOutflow),
      netCashflowBaseOnly: roundRupee(guaranteedIncomeTotal - totalCashOutflow),
      isSpikeMonth,
      monthIntensity,
      reservePoolBalance: roundRupee(runningPool),
    });
  }

  occasionPoolMinBalance = Number.isFinite(occasionPoolMinBalance)
    ? roundRupee(occasionPoolMinBalance)
    : 0;

  const nextSpikeMonth =
    forecast.slice(0, 6).find((m) => m.isSpikeMonth) ??
    forecast.find((m) => m.isSpikeMonth) ??
    null;
  const currentForecast = forecast[0] ?? null;
  const isQuietMonth =
    occasionItems.length > 0 &&
    occasionDueThisMonth === 0 &&
    !(currentForecast?.isSpikeMonth ?? false);
  const nextOccasion =
    occasionItems.find((o) => !(o.isDueThisMonth && o.actualSpent > 0)) ??
    occasionItems[0] ??
    null;
  const nextQuietMonth =
    forecast.slice(1).find((m) => m.monthIntensity === 'QUIET') ?? null;

  // ── 6. Smart Actionable Insights ──────────────────────────────────────────
  const insights: SmartInsight[] = [];

  // A. Guaranteed-income stress test
  if (guaranteedIncomeTotal > 0) {
    if (isBaseIncomeSelfSufficient) {
      insights.push({
        id: 'stress-safe',
        severity: 'success',
        category: 'STRESS_TEST',
        title: 'Base salary covers 100% of mandatory bills',
        description: `Fixed + Debt take ${fixedToGuaranteedPct}% of your ₹${guaranteedIncomeTotal.toLocaleString('en-IN')} guaranteed income. Even if variable income drops to ₹0, you still keep ₹${projectedRealSavingsBaseOnly.toLocaleString('en-IN')}/mo in real savings (${realSavingsRateBaseOnlyPct}% incl. investments).`,
        metric: `+₹${projectedRealSavingsBaseOnly.toLocaleString('en-IN')}`,
      });
    } else {
      const shortfall = Math.abs(projectedSurplusBaseOnly);
      insights.push({
        id: 'stress-risk',
        severity: 'danger',
        category: 'STRESS_TEST',
        title: 'Plan relies on variable income',
        description: `Your ₹${guaranteedIncomeTotal.toLocaleString('en-IN')} base income is ₹${shortfall.toLocaleString('en-IN')} short of monthly outflows. Build a 2–3 month buffer from your variable income.`,
        metric: `-₹${shortfall.toLocaleString('en-IN')}`,
      });
    }
  }

  // B. Fixed EMI/commitment burden check
  if (guaranteedIncomeTotal > 0 && fixedToGuaranteedPct > 65) {
      insights.push({
        id: 'fixed-heavy',
        severity: 'warning',
        category: 'STRESS_TEST',
        title: `High fixed + debt load (${fixedToGuaranteedPct}% of base)`,
        description: `₹${fixedAndDebtTotal.toLocaleString('en-IN')} goes to fixed commitments & loan EMIs every month. Consider directing cash surplus or freelance income toward closing your highest-interest loan first.`,
        metric: `${fixedToGuaranteedPct}%`,
      });
  }

  // C. Spike month protection insight
  if (nextSpikeMonth) {
    const isNow = nextSpikeMonth.yearMonth === yearMonth;
    const extraNeeded = Math.max(
      0,
      nextSpikeMonth.sinkingBillsDue - sinkingReserveTotal,
    );
    insights.push({
      id: 'upcoming-spike',
      severity: isNow ? 'warning' : 'info',
      category: 'SPIKE',
      title: isNow
        ? `Peak bill month right now (${nextSpikeMonth.label})`
        : `Upcoming bill spike in ${nextSpikeMonth.label}`,
      description: `${nextSpikeMonth.dueBillNames.join(' + ')} due together (₹${nextSpikeMonth.sinkingBillsDue.toLocaleString('en-IN')}). Parking ₹${sinkingReserveTotal.toLocaleString('en-IN')}/mo smooths this ₹${extraNeeded.toLocaleString('en-IN')} spike automatically.`,
      metric: `₹${nextSpikeMonth.sinkingBillsDue.toLocaleString('en-IN')}`,
    });
  }

  // C2. Special Occasion awareness (Quiet month opportunity, upcoming countdown, pool shortfall)
  if (occasionItems.length > 0) {
    // 1. Pre-occasion countdown for any occasion within 2 months
    const soonOccasion = occasionItems.find(
      (o) => o.monthsUntilDue <= 2 && !(o.isDueThisMonth && o.actualSpent > 0),
    );
    if (soonOccasion) {
      const timing =
        soonOccasion.monthsUntilDue === 0
          ? 'this month'
          : soonOccasion.monthsUntilDue === 1
          ? 'next month'
          : `in ${soonOccasion.monthsUntilDue} months`;
      const shortfallMsg =
        soonOccasion.reserveShortfall > 0
          ? soonOccasion.isCatchUpRequired
            ? `Saved ₹${soonOccasion.reserveSavedSoFar.toLocaleString('en-IN')} of ₹${soonOccasion.occurrenceTarget.toLocaleString('en-IN')} — set aside ₹${soonOccasion.runwayMonthlyNeeded.toLocaleString('en-IN')}/mo to be fully ready (steady rate after: ₹${soonOccasion.monthlyPlanned.toLocaleString('en-IN')}/mo).`
            : `Saved ₹${soonOccasion.reserveSavedSoFar.toLocaleString('en-IN')} of ₹${soonOccasion.occurrenceTarget.toLocaleString('en-IN')} — ₹${soonOccasion.runwayMonthlyNeeded.toLocaleString('en-IN')}/mo keeps you on track.`
          : `Fully funded at ₹${soonOccasion.reserveSavedSoFar.toLocaleString('en-IN')} — your regular monthly budget stays protected.`;
      insights.push({
        id: `occasion-soon-${soonOccasion.item.id}`,
        severity: soonOccasion.isCatchUpRequired
          ? 'warning'
          : soonOccasion.reserveShortfall === 0
          ? 'success'
          : 'info',
        category: 'OCCASION',
        title: `${soonOccasion.item.name} is ${timing} (${formatYearMonthLabel(soonOccasion.nextDueYM)})`,
        description: shortfallMsg,
        metric:
          soonOccasion.reserveShortfall > 0
            ? `₹${soonOccasion.runwayMonthlyNeeded.toLocaleString('en-IN')}/mo`
            : 'Funded',
      });
    }

    // 2. Quiet-Month Opportunity (e.g. March has 0 occasions!)
    if (isQuietMonth && nextOccasion) {
      const nextLabel = formatYearMonthLabel(nextOccasion.nextDueYM);
      insights.push({
        id: 'occasion-quiet-month',
        severity: 'success',
        category: 'OCCASION',
        title: `${formatYearMonthLabel(yearMonth, 'long')} is a quiet month`,
        description: `No special occasions scheduled this month — great window to pre-fund ${nextOccasion.item.name} (₹${nextOccasion.occurrenceTarget.toLocaleString('en-IN')} in ${nextLabel}) or boost your Piggy Bank.`,
        metric: 'Low Spend',
      });
    }

    // 3. Occasion/Sinking Pool shortfall warning if 12-month pool dips negative
    if (occasionPoolMinBalance < -100) {
      const lowestMonth = forecast.reduce((minM, m) =>
        m.reservePoolBalance < minM.reservePoolBalance ? m : minM,
      );
      insights.push({
        id: 'occasion-pool-dip',
        severity: 'warning',
        category: 'OCCASION',
        title: `Reserve pool dips negative in ${lowestMonth.label}`,
        description: `Upcoming bills & occasions push your pool to -₹${Math.abs(lowestMonth.reservePoolBalance).toLocaleString('en-IN')}. Add a starting reserve offset or increase monthly occasion savings ahead of ${lowestMonth.label}.`,
        metric: `-₹${Math.abs(lowestMonth.reservePoolBalance).toLocaleString('en-IN')}`,
      });
    }
  }

  // D. Variable range buffer savings (e.g. EB bill ₹3,600 vs ₹5,000 ceiling!)
  for (const s of sinkingItems) {
    if (s.status === 'SAVED_BUFFER' && s.varianceFromCeiling > 0) {
      insights.push({
        id: `buffer-${s.item.id}`,
        severity: 'success',
        category: s.isOccasion ? 'OCCASION' : 'VARIANCE',
        title: s.isOccasion
          ? `${s.item.name} finished under budget!`
          : `${s.item.name} came in under budget`,
        description: s.isOccasion
          ? `Spent ₹${s.actualSpent.toLocaleString('en-IN')} against your ₹${s.occurrenceMax.toLocaleString('en-IN')} ceiling — ₹${s.varianceFromCeiling.toLocaleString('en-IN')} stays in your Occasion Pool for the next celebration!`
          : `Paid ₹${s.actualSpent.toLocaleString('en-IN')} against your ₹${s.occurrenceMax.toLocaleString('en-IN')} ceiling — ₹${s.varianceFromCeiling.toLocaleString('en-IN')} buffer freed up!`,
        metric: `+₹${s.varianceFromCeiling.toLocaleString('en-IN')}`,
      });
    } else if (s.status === 'OVER_BUDGET') {
      insights.push({
        id: `over-${s.item.id}`,
        severity: 'danger',
        category: s.isOccasion ? 'OCCASION' : 'VARIANCE',
        title: `${s.item.name} exceeded planned ceiling`,
        description: `Paid ₹${s.actualSpent.toLocaleString('en-IN')} vs ₹${s.occurrenceMax.toLocaleString('en-IN')} target (+₹${(s.actualSpent - s.occurrenceMax).toLocaleString('en-IN')}). Consider raising its range max.`,
        metric: `-₹${(s.actualSpent - s.occurrenceMax).toLocaleString('en-IN')}`,
      });
    }
  }

  // E. Dynamic essential pacing warnings
  for (const v of variableItems) {
    if (v.status === 'OVER_BUDGET') {
      insights.push({
        id: `var-over-${v.item.id}`,
        severity: 'danger',
        category: 'PACING',
        title: `${v.item.name} is over target`,
        description: `Spent ₹${v.actualSpent.toLocaleString('en-IN')} of ₹${v.monthlyPlanned.toLocaleString('en-IN')} (${v.percentUsed}%).`,
        metric: `${v.percentUsed}%`,
      });
    } else if (v.actualSpent > 0 && expectedPacePct > 0 && v.percentUsed > expectedPacePct + 20 && daysRemaining > 3) {
      insights.push({
        id: `var-pace-${v.item.id}`,
        severity: 'warning',
        category: 'PACING',
        title: `${v.item.name} spending is running fast`,
        description: `Used ${v.percentUsed}% of monthly target with ${daysRemaining} days left (expected ~${expectedPacePct}%). ₹${Math.max(0, v.remaining).toLocaleString('en-IN')} left.`,
        metric: `${v.percentUsed}%`,
      });
    }
  }

  // F. Variable income status
  const pendingVariable = incomeStatuses.filter(
    (x) => !x.source.isGuaranteed && x.status === 'PENDING' && x.monthlyExpected > 0,
  );
  if (pendingVariable.length > 0 && expectedIncomeTotal > 0) {
    const pendingSum = pendingVariable.reduce((s, x) => s + x.monthlyExpected, 0);
    insights.push({
      id: 'variable-pending',
      severity: 'info',
      category: 'INCOME',
      title: `₹${pendingSum.toLocaleString('en-IN')} variable income pending`,
      description: `${pendingVariable.map((x) => x.source.name).join(', ')} hasn't landed yet. ${
        isBaseIncomeSelfSufficient
          ? 'All fixed bills and reserves stay safe without it.'
          : 'Hold discretionary spend until it arrives.'
      }`,
    });
  }

  // G. Dual savings target callout (Real Savings incl. investments + Cash Left)
  const targetPct = budget.smartSettings?.savingsTargetPercent ?? 20;
  if (expectedIncomeTotal > 0 && (projectedRealSavingsFull > 0 || projectedCashSavedFull !== 0)) {
    insights.push({
      id: 'savings-target',
      severity: realSavingsRateFullPct >= targetPct ? 'success' : 'warning',
      category: 'SAVINGS',
      title: `${realSavingsRateFullPct}% real savings rate (incl. investments)`,
      description:
        realSavingsRateFullPct >= targetPct
          ? `₹${investmentTotal.toLocaleString('en-IN')} invested + ₹${projectedCashSavedFull.toLocaleString('en-IN')} cash saved (${cashSavingsRateFullPct}%). Exceeds your ${targetPct}% target!`
          : `₹${investmentTotal.toLocaleString('en-IN')} invested + ₹${projectedCashSavedFull.toLocaleString('en-IN')} cash left (${cashSavingsRateFullPct}%). Below your ${targetPct}% target by ₹${Math.max(0, roundRupee((expectedIncomeTotal * targetPct) / 100 - projectedRealSavingsFull)).toLocaleString('en-IN')}/mo.`,
      metric: `${realSavingsRateFullPct}%`,
    });
  }

  // H. Unplanned spend alert
  if (unplannedAmount > 0) {
    insights.push({
      id: 'unplanned-spend',
      severity: unplannedAmount > variableTotal * 0.5 ? 'warning' : 'info',
      category: 'UNPLANNED',
      title: `₹${roundRupee(unplannedAmount).toLocaleString('en-IN')} unplanned spending`,
      description: `${unplannedTxs.length} transaction${unplannedTxs.length === 1 ? '' : 's'} didn't match any smart budget item. Link categories or keywords to track automatically.`,
      metric: `₹${roundRupee(unplannedAmount).toLocaleString('en-IN')}`,
    });
  }

  return {
    periodStart,
    periodEnd,
    yearMonth,
    daysInMonth,
    daysElapsed,
    daysRemaining,
    expectedPacePct,
    incomeStatuses,
    expectedIncomeTotal,
    guaranteedIncomeTotal,
    variableIncomeTotal,
    actualIncomeReceived,
    unmatchedIncomeTotal: roundRupee(unmatchedIncomeTotal),
    fixedItems,
    variableItems,
    sinkingItems,
    sinkingBillItems,
    occasionItems,
    debtItems,
    investmentItems,
    fixedTotal,
    variableTotal,
    variableMinTotal,
    variableMaxTotal,
    sinkingReserveTotal,
    sinkingReserveAvgTotal,
    sinkingBillsDueThisMonth,
    billSinkingReserveTotal,
    occasionReserveTotal,
    occasionRunwayMonthlyTotal,
    occasionDueThisMonth,
    billSinkingDueThisMonth,
    debtTotal,
    investmentTotal,
    livingExpenseOutflow,
    monthlyPlannedOutflow,
    rawCashOutflowPlannedThisMonth,
    actualFixedSpent,
    actualVariableSpent,
    actualSinkingPaid,
    actualDebtPaid,
    actualInvestmentPaid,
    unplannedExpenses: {
      amount: roundRupee(unplannedAmount),
      transactions: unplannedTxs,
    },
    unplannedDebt: unplannedDebtRes,
    unplannedInvestments: unplannedInvRes,
    totalActualExpenses,
    projectedCashSavedFull,
    cashSavingsRateFullPct,
    projectedRealSavingsFull,
    realSavingsRateFullPct,
    projectedCashSavedBaseOnly,
    cashSavingsRateBaseOnlyPct,
    projectedRealSavingsBaseOnly,
    realSavingsRateBaseOnlyPct,
    liveCashSaved,
    liveCashSavingsRatePct,
    liveRealSavings,
    liveRealSavingsRatePct,
    projectedSurplusFull,
    projectedSurplusBaseOnly,
    savingsRateFullPct,
    savingsRateBaseOnlyPct,
    fixedToGuaranteedPct,
    safeToSpendRemaining,
    variableRemaining,
    dailySafeVariableSpend,
    liveNetCashflow,
    isBaseIncomeSelfSufficient,
    nextSpikeMonth,
    isQuietMonth,
    nextOccasion,
    nextQuietMonth,
    occasionPoolMinBalance,
    insights,
    forecast,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// WHAT-IF SIMULATOR
// ─────────────────────────────────────────────────────────────────────────────

export interface WhatIfParams {
  /** Multiplier for variable income (0 = freelance drops to 0, 1 = 100%, 1.5 = +50%) */
  variableIncomeFactor: number;
  /** Multiplier for dynamic monthly essentials (1 = planned, 1.25 = +25% inflation) */
  variableExpenseFactor: number;
  /** Override strategy for range-based bills like EB */
  rangeStrategy: SmartRangeStrategy;
  /** Extra monthly loan prepayment or SIP simulated out of surplus */
  extraMonthlyGoal?: number;
}

export interface WhatIfResult {
  income: number;
  fixed: number;
  debt: number;
  variable: number;
  sinkingReserve: number;
  investment: number;
  totalOutflow: number;
  /** Cash left in bank after all outflows incl. investments */
  surplus: number;
  /** Real savings including investments (surplus + investment + extraMonthlyGoal) */
  realSavings: number;
  /** Real savings rate % incl. investments */
  savingsRatePct: number;
  /** Cash-only savings rate % (left in bank) */
  cashSavingsRatePct: number;
  isSafe: boolean;
  deltaFromBaseline: number;
  afterGoalLeftover: number;
}

export function simulateSmartBudget(
  budget: Budget,
  params: WhatIfParams,
): WhatIfResult {
  const incomeSources = budget.smartIncomeSources ?? [];
  const items = budget.smartItems ?? [];

  const guaranteed = incomeSources
    .filter((s) => s.isGuaranteed)
    .reduce((s, x) => s + getIncomeMonthlyEquivalent(x), 0);
  const variableInc = incomeSources
    .filter((s) => !s.isGuaranteed)
    .reduce((s, x) => s + getIncomeMonthlyEquivalent(x), 0);
  const simulatedIncome = roundRupee(
    guaranteed + variableInc * Math.max(0, params.variableIncomeFactor),
  );
  const baseIncome = guaranteed + variableInc;

  const fixed = items
    .filter((i) => i.bucket === 'FIXED')
    .reduce((s, i) => s + getMonthlyReserve(i, params.rangeStrategy), 0);
  const debt = items
    .filter((i) => i.bucket === 'DEBT')
    .reduce((s, i) => s + getMonthlyReserve(i, params.rangeStrategy), 0);
  const variableBase = items
    .filter((i) => i.bucket === 'VARIABLE')
    .reduce((s, i) => s + getMonthlyReserve(i, params.rangeStrategy), 0);
  const variable = roundRupee(
    variableBase * Math.max(0, params.variableExpenseFactor),
  );
  const sinkingReserve = items
    .filter((i) => i.bucket === 'SINKING')
    .reduce((s, i) => s + getMonthlyReserve(i, params.rangeStrategy), 0);
  const investment = items
    .filter((i) => i.bucket === 'INVESTMENT')
    .reduce((s, i) => s + getMonthlyReserve(i, params.rangeStrategy), 0);

  const baselineOutflow = items.reduce((s, i) => s + getMonthlyReserve(i), 0);
  const baselineSurplus = baseIncome - baselineOutflow;

  const totalOutflow = fixed + debt + variable + sinkingReserve + investment;
  const surplus = simulatedIncome - totalOutflow;
  const extra = Math.max(0, roundRupee(params.extraMonthlyGoal ?? 0));
  const afterGoalLeftover = surplus - extra;
  const realSavings = investment + surplus;
  const savingsRatePct =
    simulatedIncome > 0 ? Math.round((realSavings / simulatedIncome) * 1000) / 10 : 0;
  const cashSavingsRatePct =
    simulatedIncome > 0 ? Math.round((afterGoalLeftover / simulatedIncome) * 1000) / 10 : 0;

  return {
    income: simulatedIncome,
    fixed,
    debt,
    variable,
    sinkingReserve,
    investment,
    totalOutflow,
    surplus,
    realSavings,
    savingsRatePct,
    cashSavingsRatePct,
    isSafe: afterGoalLeftover >= 0,
    deltaFromBaseline: roundRupee(surplus - baselineSurplus),
    afterGoalLeftover,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// CATEGORY AUTO-MATCH & SYNC HELPERS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Finds the best existing category (and optional sub-category) matching a smart item's
 * name or keywords so templates seamlessly link to the user's real categories.
 */
export function autoMatchCategoryForItem(
  name: string,
  keywords: string[],
  categories: Category[],
  type: 'EXPENSE' | 'INCOME' | 'DEBT' | 'INVESTMENT' = 'EXPENSE',
): { categoryId?: string; subCategoryId?: string } {
  const pool = categories.filter(
    (c) => c.isActive !== false && (!c.type || c.type === type),
  );
  const searchTokens = [name, ...keywords].map(normalizeText).filter((t) => t.length >= 2);

  // 1. Sub-category match first (more specific!)
  for (const cat of pool) {
    for (const sub of cat.subCategories || []) {
      const subName = normalizeText(sub.name);
      if (subName && searchTokens.some((tok) => tok === subName || tok.includes(subName) || subName.includes(tok))) {
        return { categoryId: cat.id, subCategoryId: sub.id };
      }
    }
  }
  // 2. Category name match
  for (const cat of pool) {
    const catName = normalizeText(cat.name);
    if (catName && searchTokens.some((tok) => tok === catName || tok.includes(catName) || catName.includes(tok))) {
      return { categoryId: cat.id };
    }
  }
  return {};
}

/**
 * Computes the synced `totalBudget` scalar (monthly smoothed outflow) so existing
 * summary widgets and reports show accurate numbers for SMART budgets.
 * Intentionally returns an empty `budgetLimitConfig` so legacy `calculateBudgetSpent`
 * counts all household expenses rather than dropping keyword-matched items.
 */
export function syncSmartBudgetTotals(
  items: SmartBudgetItem[],
): { totalBudget: number } {
  const totalBudget = items.reduce((s, item) => s + getMonthlyReserve(item), 0);
  return { totalBudget: roundRupee(totalBudget) };
}

// ─────────────────────────────────────────────────────────────────────────────
// BUILT-IN SMART TEMPLATES
// ─────────────────────────────────────────────────────────────────────────────

export interface SmartBudgetTemplate {
  id: 'salaried-freelance-household' | 'salaried-starter' | 'blank';
  name: string;
  subtitle: string;
  incomeSources: SmartIncomeSource[];
  items: SmartBudgetItem[];
  settings: SmartBudgetSettings;
}

const nextYmOffset = (offset: number, refDate: Date = new Date()): string =>
  addMonthsToYearMonth(toYearMonth(refDate), offset);

export function buildSmartTemplates(
  categories: Category[] = [],
  refDate: Date = new Date(),
): SmartBudgetTemplate[] {
  const attachCat = (
    name: string,
    keywords: string[],
    type: 'EXPENSE' | 'INCOME' | 'DEBT' | 'INVESTMENT' = 'EXPENSE',
  ) => autoMatchCategoryForItem(name, keywords, categories, type);

  return [
    {
      id: 'salaried-freelance-household',
      name: 'Salary + Freelance, Debt & Gold/SIP',
      subtitle: '₹1L job + ₹30k freelance, EMIs (Debt), rent, dynamic groceries, bi-monthly EB, quarterly LIC & Gold/SIP goal.',
      incomeSources: [
        {
          id: 'inc-salary',
          name: 'Full-Time Job Salary',
          expectedAmount: 100000,
          isGuaranteed: true,
          frequency: 'MONTHLY',
          creditDay: 1,
          matchKeywords: ['salary', 'payroll', 'ctc'],
          ...attachCat('Salary', ['salary', 'payroll'], 'INCOME'),
        },
        {
          id: 'inc-freelance',
          name: 'Freelance Income',
          expectedAmount: 30000,
          minAmount: 0,
          maxAmount: 45000,
          isGuaranteed: false,
          frequency: 'MONTHLY',
          matchKeywords: ['freelance', 'client', 'consulting', 'project'],
          ...attachCat('Freelance', ['freelance', 'side'], 'INCOME'),
        },
      ],
      items: [
        // Debt / Loan Repayments (₹46,000)
        {
          id: 'fix-home-loan',
          name: 'Home Loan EMI',
          bucket: 'DEBT',
          amountMode: 'EXACT',
          amount: 30000,
          cadenceMonths: 1,
          dueDay: 5,
          isEssential: true,
          matchKeywords: ['home loan', 'housing loan', 'mortgage'],
          ...attachCat('Home Loan', ['home loan', 'emi', 'loan'], 'DEBT'),
        },
        {
          id: 'fix-personal-loan',
          name: 'Personal Loan EMI',
          bucket: 'DEBT',
          amountMode: 'EXACT',
          amount: 16000,
          cadenceMonths: 1,
          dueDay: 10,
          isEssential: true,
          matchKeywords: ['personal loan'],
          ...attachCat('Personal Loan', ['personal loan', 'emi'], 'DEBT'),
        },
        // Fixed Monthly Living (₹17,000)
        {
          id: 'fix-rent',
          name: 'House Rent',
          bucket: 'FIXED',
          amountMode: 'EXACT',
          amount: 16000,
          cadenceMonths: 1,
          dueDay: 1,
          isEssential: true,
          matchKeywords: ['rent', 'landlord'],
          ...attachCat('Rent', ['rent', 'housing']),
        },
        {
          id: 'fix-internet',
          name: 'Internet / Broadband',
          bucket: 'FIXED',
          amountMode: 'EXACT',
          amount: 1000,
          cadenceMonths: 1,
          dueDay: 15,
          isEssential: true,
          matchKeywords: ['internet', 'broadband', 'wifi', 'fiber', 'airtel', 'jio'],
          ...attachCat('Internet', ['internet', 'broadband', 'wifi', 'bill']),
        },
        // Dynamic Monthly Essentials (₹8,000)
        {
          id: 'var-petrol',
          name: 'Petrol / Fuel',
          bucket: 'VARIABLE',
          amountMode: 'EXACT',
          amount: 2000,
          cadenceMonths: 1,
          isEssential: true,
          matchKeywords: ['petrol', 'fuel', 'diesel', 'shell', 'hpcl', 'bpcl', 'iocl'],
          ...attachCat('Petrol', ['petrol', 'fuel', 'transport']),
        },
        {
          id: 'var-vegetables',
          name: 'Vegetables',
          bucket: 'VARIABLE',
          amountMode: 'RANGE',
          amount: 2000,
          minAmount: 1500,
          maxAmount: 2500,
          rangeStrategy: 'AVERAGE',
          cadenceMonths: 1,
          isEssential: true,
          matchKeywords: ['veg', 'vegetable', 'tomato', 'onion', 'greens', 'mandi'],
          ...attachCat('Vegetables', ['vegetable', 'veg', 'grocer']),
        },
        {
          id: 'var-fruits',
          name: 'Fruits',
          bucket: 'VARIABLE',
          amountMode: 'RANGE',
          amount: 2000,
          minAmount: 1500,
          maxAmount: 2500,
          rangeStrategy: 'AVERAGE',
          cadenceMonths: 1,
          isEssential: true,
          matchKeywords: ['fruit', 'apple', 'banana', 'orange', 'mango', 'grape'],
          ...attachCat('Fruits', ['fruit', 'grocer']),
        },
        {
          id: 'var-nonveg',
          name: 'Non-Veg (Chicken & Egg)',
          bucket: 'VARIABLE',
          amountMode: 'RANGE',
          amount: 2000,
          minAmount: 1500,
          maxAmount: 2500,
          rangeStrategy: 'AVERAGE',
          cadenceMonths: 1,
          isEssential: true,
          matchKeywords: ['chicken', 'egg', 'meat', 'mutton', 'fish', 'non veg', 'nonveg', 'poultry'],
          ...attachCat('Non-Veg', ['non veg', 'meat', 'chicken', 'egg', 'food']),
        },
        // Periodic Sinking Funds (₹6,167/mo conservative)
        {
          id: 'sink-eb',
          name: 'EB Electricity Bill',
          bucket: 'SINKING',
          amountMode: 'RANGE',
          amount: 5000,
          minAmount: 3000,
          maxAmount: 5000,
          rangeStrategy: 'CONSERVATIVE',
          cadenceMonths: 2,
          nextDueMonth: nextYmOffset(1, refDate),
          dueDay: 15,
          isEssential: true,
          matchKeywords: ['eb', 'electricity', 'tneb', 'bescom', 'power bill', 'current bill'],
          notes: 'Dynamic bi-monthly bill (₹3k–₹5k). Planning at ₹5k ceiling frees buffer when lower.',
          ...attachCat('Electricity', ['electricity', 'eb', 'power', 'utilities']),
        },
        {
          id: 'sink-lic',
          name: 'LIC Fixed Plan',
          bucket: 'SINKING',
          amountMode: 'EXACT',
          amount: 11000,
          cadenceMonths: 3,
          nextDueMonth: nextYmOffset(2, refDate),
          dueDay: 20,
          isEssential: true,
          matchKeywords: ['lic', 'insurance', 'premium'],
          notes: 'Quarterly fixed payment — auto-reserves ₹3,667 every month.',
          ...attachCat('LIC', ['lic', 'insurance']),
        },
        // Wealth & Investment Goals (₹20,000 — counts toward Real Savings Rate!)
        {
          id: 'inv-gold-sip',
          name: 'Gold & SIP Goal',
          bucket: 'INVESTMENT',
          amountMode: 'EXACT',
          amount: 20000,
          cadenceMonths: 1,
          isEssential: false,
          matchKeywords: ['gold', 'sip', 'mutual fund', 'nifty', 'sgb', 'etf'],
          notes: 'Wealth-building outflow — lowers free cash left, but counts toward your Real Savings Rate.',
          ...attachCat('Gold', ['gold', 'sip', 'mutual', 'investment'], 'INVESTMENT'),
        },
      ],
      settings: {
        savingsTargetPercent: 25,
        stressTestGuaranteedOnly: true,
      },
    },
    {
      id: 'salaried-starter',
      name: 'Simple Salaried + Periodic Bills',
      subtitle: 'Single fixed salary, rent, groceries, utilities & annual/quarterly sinking funds.',
      incomeSources: [
        {
          id: 'inc-main',
          name: 'Monthly Salary',
          expectedAmount: 75000,
          isGuaranteed: true,
          frequency: 'MONTHLY',
          creditDay: 1,
          matchKeywords: ['salary'],
          ...attachCat('Salary', ['salary'], 'INCOME'),
        },
      ],
      items: [
        {
          id: 'fix-rent',
          name: 'House Rent',
          bucket: 'FIXED',
          amountMode: 'EXACT',
          amount: 15000,
          cadenceMonths: 1,
          dueDay: 1,
          isEssential: true,
          matchKeywords: ['rent'],
          ...attachCat('Rent', ['rent']),
        },
        {
          id: 'var-groceries',
          name: 'Groceries',
          bucket: 'VARIABLE',
          amountMode: 'RANGE',
          amount: 8000,
          minAmount: 6500,
          maxAmount: 9500,
          rangeStrategy: 'AVERAGE',
          cadenceMonths: 1,
          isEssential: true,
          matchKeywords: ['grocery', 'groceries', 'supermarket'],
          ...attachCat('Groceries', ['grocer']),
        },
        {
          id: 'sink-insurance',
          name: 'Insurance / LIC',
          bucket: 'SINKING',
          amountMode: 'EXACT',
          amount: 12000,
          cadenceMonths: 6,
          nextDueMonth: nextYmOffset(3, refDate),
          isEssential: true,
          matchKeywords: ['insurance', 'lic'],
          ...attachCat('Insurance', ['insurance', 'lic']),
        },
      ],
      settings: {
        savingsTargetPercent: 20,
        stressTestGuaranteedOnly: true,
      },
    },
    {
      id: 'blank',
      name: 'Start From Scratch',
      subtitle: 'Add your own income streams, fixed bills, dynamic limits & sinking funds.',
      incomeSources: [
        {
          id: 'inc-1',
          name: 'Primary Income',
          expectedAmount: 0,
          isGuaranteed: true,
          frequency: 'MONTHLY',
          matchKeywords: ['salary'],
        },
      ],
      items: [],
      settings: {
        savingsTargetPercent: 20,
        stressTestGuaranteedOnly: true,
      },
    },
  ];
}

// ─────────────────────────────────────────────────────────────────────────────
// SPECIAL OCCASIONS PRESETS & "LEARN FROM LAST YEAR" HELPERS
// ─────────────────────────────────────────────────────────────────────────────

export interface OccasionPreset {
  id: string;
  name: string;
  /** Default 0-indexed month (0 = Jan ... 11 = Dec) */
  defaultMonth: number;
  minAmount: number;
  maxAmount: number;
  isVariableDate: boolean;
  matchTags: string[];
  matchKeywords: string[];
  notes: string;
}

export const OCCASION_PRESETS: OccasionPreset[] = [
  {
    id: 'new-year',
    name: 'New Year',
    defaultMonth: 0,
    minAmount: 3000,
    maxAmount: 6000,
    isVariableDate: false,
    matchTags: ['New Year', 'NYE'],
    matchKeywords: ['new year', 'nye'],
    notes: 'Celebration, dinner, and gifts at the start of the year.',
  },
  {
    id: 'pongal',
    name: 'Pongal / Sankranti',
    defaultMonth: 0,
    minAmount: 4000,
    maxAmount: 8000,
    isVariableDate: true,
    matchTags: ['Pongal', 'Sankranti'],
    matchKeywords: ['pongal', 'sankranti'],
    notes: 'Harvest festival shopping, sweets, and family gifts.',
  },
  {
    id: 'valentines-day',
    name: "Valentine's Day",
    defaultMonth: 1,
    minAmount: 3000,
    maxAmount: 6000,
    isVariableDate: false,
    matchTags: ["Valentine's Day", 'Valentine'],
    matchKeywords: ['valentine', 'rose', 'date night'],
    notes: 'Gifts, flowers, and dinner — keep your Feb budget protected!',
  },
  {
    id: 'wedding-anniversary',
    name: 'Wedding Anniversary',
    defaultMonth: 5,
    minAmount: 5000,
    maxAmount: 12000,
    isVariableDate: false,
    matchTags: ['Anniversary', 'Wedding Anniversary'],
    matchKeywords: ['anniversary'],
    notes: 'Update Next Due Month to match your anniversary month.',
  },
  {
    id: 'birthday',
    name: 'Birthday Celebration',
    defaultMonth: 6,
    minAmount: 3000,
    maxAmount: 8000,
    isVariableDate: false,
    matchTags: ['Birthday'],
    matchKeywords: ['birthday', 'bday', 'cake'],
    notes: 'Update Next Due Month to your target birthday month.',
  },
  {
    id: 'diwali',
    name: 'Diwali',
    defaultMonth: 9,
    minAmount: 12000,
    maxAmount: 25000,
    isVariableDate: true,
    matchTags: ['Diwali', 'Deepavali'],
    matchKeywords: ['diwali', 'deepavali', 'cracker', 'sweets'],
    notes: 'Floating festival date (Oct/Nov) — update Next Due Month each year.',
  },
  {
    id: 'christmas',
    name: 'Christmas',
    defaultMonth: 11,
    minAmount: 4000,
    maxAmount: 8000,
    isVariableDate: false,
    matchTags: ['Christmas', 'Xmas'],
    matchKeywords: ['christmas', 'xmas', 'santa'],
    notes: 'Gifts, treats, and year-end celebrations.',
  },
  {
    id: 'annual-trip',
    name: 'Annual Trip / Holiday',
    defaultMonth: 10,
    minAmount: 15000,
    maxAmount: 30000,
    isVariableDate: true,
    matchTags: ['Trip', 'Vacation', 'Holiday'],
    matchKeywords: ['trip', 'vacation', 'flight', 'hotel', 'resort'],
    notes: 'Save gradually all year for a stress-free getaway.',
  },
];

/**
 * Returns the next YYYY-MM on or after `refDate`'s month for the given 0-indexed month (0=Jan..11=Dec).
 */
export function getNextMonthOccurrence(
  targetMonth0Indexed: number,
  refDate: Date = new Date(),
): string {
  const safeMonth = ((targetMonth0Indexed % 12) + 12) % 12;
  const curMonth = refDate.getMonth();
  const year = safeMonth >= curMonth ? refDate.getFullYear() : refDate.getFullYear() + 1;
  return `${year}-${String(safeMonth + 1).padStart(2, '0')}`;
}

export interface OccasionHistorySuggestion {
  totalSpent: number;
  count: number;
  suggestedMin: number;
  suggestedMax: number;
  yearLabel: string;
}

/**
 * Scans past EXPENSE transactions matching an occasion's tags or keywords
 * and suggests a realistic min–max budget range ("Learn from last year").
 */
export function suggestOccasionRangeFromTransactions(
  matchTerms: string[],
  transactions: Transaction[],
  refDate: Date = new Date(),
): OccasionHistorySuggestion | null {
  const normalizedTerms = matchTerms.map(normalizeText).filter((t) => t.length >= 2);
  if (normalizedTerms.length === 0 || transactions.length === 0) return null;

  const cutoff = new Date(refDate);
  cutoff.setMonth(cutoff.getMonth() - 18);

  const matching = transactions.filter((tx) => {
    if (tx.type !== 'EXPENSE') return false;
    const d = new Date(tx.date);
    if (Number.isNaN(d.getTime()) || d < cutoff || d > refDate) return false;
    const normTags = (tx.tags ?? []).map(normalizeText).filter(Boolean);
    const normDesc = normalizeText(tx.description || '');
    return normalizedTerms.some(
      (term) =>
        normTags.some((tg) => tg === term || (term.length >= 3 && (tg.includes(term) || term.includes(tg)))) ||
        (term.length >= 3 && normDesc.includes(term)),
    );
  });

  if (matching.length === 0) return null;

  // Group by calendar year and use the most recent year with spend
  const byYear = new Map<number, number[]>();
  for (const tx of matching) {
    const yr = new Date(tx.date).getFullYear();
    const list = byYear.get(yr) ?? [];
    list.push(Number(tx.amount) || 0);
    byYear.set(yr, list);
  }
  const latestYear = Math.max(...byYear.keys());
  const amounts = byYear.get(latestYear) ?? [];
  const totalSpent = roundRupee(amounts.reduce((s, a) => s + a, 0));
  if (totalSpent <= 0) return null;

  // Round suggested range nicely to nearest ₹500
  const round500 = (n: number) => Math.max(500, Math.round(n / 500) * 500);
  const suggestedMin = round500(totalSpent * 0.85);
  const suggestedMax = round500(Math.max(totalSpent * 1.15, suggestedMin + 500));

  return {
    totalSpent,
    count: amounts.length,
    suggestedMin,
    suggestedMax,
    yearLabel: String(latestYear),
  };
}
