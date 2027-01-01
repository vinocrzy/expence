/**
 * subscription-engine.ts
 *
 * Pure, framework-agnostic Subscriptions & Recurring Billing Engine:
 *  • Calendar-safe renewal date progression (prevents Jan 31 -> Mar 3 drift)
 *  • Normalized monthly & annual spend run-rate (shared-plan aware)
 *  • Early renewal & free-trial alert classification with snooze support
 *  • 12-month cashflow projection with peak renewal spikes & sinking-fund math
 *  • Smart Budget & dedicated Subscription Cap headroom projection
 *  • Price-hike detection, duplicate provider warnings, & auto-pay txn matching
 *
 * Zero React or DB imports — safe to run anywhere and unit test with Vitest.
 */

import type {
  Budget,
  Category,
  HouseholdSettings,
  RecurringFrequency,
  RecurringKind,
  RecurringStatus,
  RecurringTransaction,
  SubscriptionSettings,
  Transaction,
} from './db-types';
import { calculateSmartBudgetSnapshot } from './smart-budget-engine';

// ─────────────────────────────────────────────────────────────────────────────
// LABELS & CONSTANTS
// ─────────────────────────────────────────────────────────────────────────────

export const FREQUENCY_LABELS: Record<RecurringFrequency, string> = {
  DAILY: 'Daily',
  WEEKLY: 'Weekly',
  MONTHLY: 'Monthly',
  BI_MONTHLY: 'Bi-Monthly',
  QUARTERLY: 'Quarterly',
  HALF_YEARLY: 'Half-Yearly',
  YEARLY: 'Yearly',
  CUSTOM: 'Custom',
};

export const FREQUENCY_SHORT: Record<RecurringFrequency, string> = {
  DAILY: '/day',
  WEEKLY: '/wk',
  MONTHLY: '/mo',
  BI_MONTHLY: '/2mo',
  QUARTERLY: '/qtr',
  HALF_YEARLY: '/6mo',
  YEARLY: '/yr',
  CUSTOM: '/cycle',
};

export const KIND_LABELS: Record<RecurringKind, string> = {
  SUBSCRIPTION: 'Subscription',
  UTILITY: 'Utility & Bill',
  INSURANCE: 'Insurance',
  EMI: 'EMI & Loan',
  SIP: 'SIP & Investment',
  INCOME: 'Recurring Income',
};

export const STATUS_LABELS: Record<RecurringStatus, string> = {
  ACTIVE: 'Active',
  TRIAL: 'Free Trial',
  PAUSED: 'Paused',
  CANCELLED: 'Cancelled',
  COMPLETED: 'Completed',
};

export const DEFAULT_REMINDER_BY_FREQUENCY: Record<RecurringFrequency, number> = {
  DAILY: 1,
  WEEKLY: 2,
  MONTHLY: 3,
  BI_MONTHLY: 5,
  QUARTERLY: 7,
  HALF_YEARLY: 10,
  YEARLY: 14,
  CUSTOM: 3,
};

// ─────────────────────────────────────────────────────────────────────────────
// NORMALIZATION HELPERS (LEGACY-SAFE)
// ─────────────────────────────────────────────────────────────────────────────

export function inferKind(item: Pick<RecurringTransaction, 'kind' | 'type' | 'name'>): RecurringKind {
  if (item.kind) return item.kind;
  if (item.type === 'INCOME') return 'INCOME';
  if (item.type === 'INVESTMENT') return 'SIP';
  if (item.type === 'DEBT') return 'EMI';
  const lower = (item.name || '').toLowerCase();
  if (/insurance|lic\b|policy|premium/.test(lower)) return 'INSURANCE';
  if (/emi\b|loan/.test(lower)) return 'EMI';
  if (/sip\b|mutual fund/.test(lower)) return 'SIP';
  if (/broadband|wifi|fiber|electricity|eb bill|water|gas|mobile|postpaid|rent/.test(lower)) {
    return 'UTILITY';
  }
  return 'SUBSCRIPTION';
}

export function getEffectiveStatus(item: Pick<RecurringTransaction, 'status'>): RecurringStatus {
  return item.status ?? 'ACTIVE';
}

export function isLiveStatus(status: RecurringStatus): boolean {
  return status === 'ACTIVE' || status === 'TRIAL';
}

export function isOutflowItem(item: Pick<RecurringTransaction, 'type' | 'kind' | 'name'>): boolean {
  if (item.type === 'INCOME') return false;
  if (inferKind(item) === 'INCOME') return false;
  return true;
}

/**
 * Returns the user's personal cost per billing cycle.
 * Respects `myShareAmount` for shared family plans (e.g. Netflix 4-way split).
 */
export function getEffectiveAmount(
  item: Pick<RecurringTransaction, 'amount' | 'myShareAmount'>,
): number {
  const full = Math.max(0, Number(item.amount) || 0);
  if (item.myShareAmount !== undefined && item.myShareAmount !== null && item.myShareAmount >= 0) {
    return Number(item.myShareAmount);
  }
  return full;
}

export function getEffectiveReminderDays(
  item: Pick<RecurringTransaction, 'reminderDaysBefore' | 'frequency'>,
  settings?: SubscriptionSettings,
): number {
  if (typeof item.reminderDaysBefore === 'number' && item.reminderDaysBefore >= 0) {
    return item.reminderDaysBefore;
  }
  if (typeof settings?.defaultReminderDays === 'number' && settings.defaultReminderDays >= 0) {
    return settings.defaultReminderDays;
  }
  return DEFAULT_REMINDER_BY_FREQUENCY[item.frequency] ?? 3;
}

export function getNormalizedProvider(
  item: Pick<RecurringTransaction, 'provider' | 'name'>,
): string {
  return (item.provider || item.name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .trim();
}

// ─────────────────────────────────────────────────────────────────────────────
// CALENDAR-SAFE DATE MATH
// ─────────────────────────────────────────────────────────────────────────────

function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function toYearMonthKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function daysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}

/** Whole calendar days from `from` to `to` (negative if `to` is in the past). */
export function calendarDaysBetween(from: Date, to: Date): number {
  const a = startOfLocalDay(from).getTime();
  const b = startOfLocalDay(to).getTime();
  return Math.round((b - a) / 86_400_000);
}

function addMonthsClamped(date: Date, months: number, anchorDay?: number): Date {
  const targetDay = anchorDay && anchorDay >= 1 && anchorDay <= 31 ? anchorDay : date.getDate();
  const totalMonths = date.getFullYear() * 12 + date.getMonth() + months;
  const year = Math.floor(totalMonths / 12);
  const month = ((totalMonths % 12) + 12) % 12;
  const day = Math.min(targetDay, daysInMonth(year, month));
  return new Date(year, month, day, date.getHours(), date.getMinutes(), date.getSeconds());
}

/**
 * Advances a billing date by one cycle without month-end drift.
 * Example: Jan 31 with anchorDay=31 -> Feb 28 (or 29 in leap year) -> Mar 31.
 */
export function advanceDueDate(
  currentDateInput: string | Date,
  frequency: RecurringFrequency,
  anchorDay?: number,
  customIntervalDays?: number,
): Date {
  const current =
    typeof currentDateInput === 'string' ? new Date(currentDateInput) : new Date(currentDateInput);
  if (Number.isNaN(current.getTime())) {
    return new Date();
  }

  switch (frequency) {
    case 'DAILY': {
      const next = new Date(current);
      next.setDate(next.getDate() + 1);
      return next;
    }
    case 'WEEKLY': {
      const next = new Date(current);
      next.setDate(next.getDate() + 7);
      return next;
    }
    case 'MONTHLY':
      return addMonthsClamped(current, 1, anchorDay ?? current.getDate());
    case 'BI_MONTHLY':
      return addMonthsClamped(current, 2, anchorDay ?? current.getDate());
    case 'QUARTERLY':
      return addMonthsClamped(current, 3, anchorDay ?? current.getDate());
    case 'HALF_YEARLY':
      return addMonthsClamped(current, 6, anchorDay ?? current.getDate());
    case 'YEARLY':
      return addMonthsClamped(current, 12, anchorDay ?? current.getDate());
    case 'CUSTOM': {
      const step = Math.max(1, Math.round(customIntervalDays || 30));
      const next = new Date(current);
      next.setDate(next.getDate() + step);
      return next;
    }
    default:
      return addMonthsClamped(current, 1, anchorDay ?? current.getDate());
  }
}

/**
 * Returns the first renewal date >= referenceStart, advancing from nextDueDate if needed.
 * Note: For alert classification we keep the raw overdue nextDueDate!
 * This helper is used when projecting future months beyond the current cycle.
 */
export function getOccurrencesInWindow(
  item: RecurringTransaction,
  windowStart: Date,
  windowEnd: Date,
  maxIterations = 400,
): Date[] {
  const status = getEffectiveStatus(item);
  if (!isLiveStatus(status)) return [];
  const startMs = startOfLocalDay(windowStart).getTime();
  const endMs = new Date(
    windowEnd.getFullYear(),
    windowEnd.getMonth(),
    windowEnd.getDate(),
    23,
    59,
    59,
    999,
  ).getTime();

  let cursor = new Date(item.nextDueDate || item.startDate);
  if (Number.isNaN(cursor.getTime())) return [];

  const anchor = item.billingAnchorDay ?? cursor.getDate();
  const hits: Date[] = [];

  for (let i = 0; i < maxIterations; i++) {
    const ms = cursor.getTime();
    if (ms > endMs) break;
    if (ms >= startMs) {
      hits.push(new Date(cursor));
    }
    const next = advanceDueDate(cursor, item.frequency, anchor, item.customIntervalDays);
    if (next.getTime() <= ms) break; // safety guard
    cursor = next;
  }
  return hits;
}

// ─────────────────────────────────────────────────────────────────────────────
// COST NORMALIZATION
// ─────────────────────────────────────────────────────────────────────────────

export function getMonthlyEquivalent(item: RecurringTransaction): number {
  const amount = getEffectiveAmount(item);
  switch (item.frequency) {
    case 'DAILY':
      return amount * (365 / 12);
    case 'WEEKLY':
      return amount * (52 / 12);
    case 'MONTHLY':
      return amount;
    case 'BI_MONTHLY':
      return amount / 2;
    case 'QUARTERLY':
      return amount / 3;
    case 'HALF_YEARLY':
      return amount / 6;
    case 'YEARLY':
      return amount / 12;
    case 'CUSTOM': {
      const days = Math.max(1, item.customIntervalDays || 30);
      return amount * (365 / 12 / days);
    }
    default:
      return amount;
  }
}

export function getAnnualizedCost(item: RecurringTransaction): number {
  return getMonthlyEquivalent(item) * 12;
}

// ─────────────────────────────────────────────────────────────────────────────
// EARLY RENEWAL ALERT ENGINE
// ─────────────────────────────────────────────────────────────────────────────

export type RenewalAlertSeverity =
  | 'OVERDUE'
  | 'DUE_TODAY'
  | 'TRIAL_ENDING'
  | 'DUE_SOON'
  | 'UPCOMING';

export interface RenewalAlert {
  item: RecurringTransaction;
  severity: RenewalAlertSeverity;
  daysUntilDue: number;
  targetDate: string; // trialEndsAt for TRIAL_ENDING, else nextDueDate
  reminderDays: number;
  effectiveAmount: number;
  isSnoozed: boolean;
  isTrialEnding: boolean;
  message: string;
}

const SEVERITY_RANK: Record<RenewalAlertSeverity, number> = {
  OVERDUE: 0,
  DUE_TODAY: 1,
  TRIAL_ENDING: 2,
  DUE_SOON: 3,
  UPCOMING: 4,
};

/**
 * Classifies every live outflow (and optionally income) item for renewal urgency.
 * Respects `snoozedUntil` so snoozed alerts stay quiet until the snooze date passes.
 */
export function computeRenewalAlerts(
  items: RecurringTransaction[],
  now: Date = new Date(),
  settings?: SubscriptionSettings,
  options?: { includeIncome?: boolean; includeSnoozed?: boolean },
): RenewalAlert[] {
  const includeIncome = options?.includeIncome ?? false;
  const includeSnoozed = options?.includeSnoozed ?? false;
  const todayStart = startOfLocalDay(now).getTime();

  const alerts: RenewalAlert[] = [];

  for (const item of items) {
    const status = getEffectiveStatus(item);
    if (!isLiveStatus(status)) continue;
    if (!includeIncome && !isOutflowItem(item)) continue;

    const reminderDays = getEffectiveReminderDays(item, settings);
    const effectiveAmount = getEffectiveAmount(item);
    const snoozedUntilMs = item.snoozedUntil ? startOfLocalDay(new Date(item.snoozedUntil)).getTime() : 0;
    const isSnoozed = Boolean(snoozedUntilMs && snoozedUntilMs > todayStart);

    // Check trial expiry first when status === 'TRIAL' and trialEndsAt is set
    const isTrialWithEnd = status === 'TRIAL' && Boolean(item.trialEndsAt);
    const targetIso = isTrialWithEnd ? (item.trialEndsAt as string) : item.nextDueDate;
    const targetDate = new Date(targetIso);
    if (Number.isNaN(targetDate.getTime())) continue;

    const daysUntilDue = calendarDaysBetween(now, targetDate);
    let severity: RenewalAlertSeverity;
    let isTrialEnding = false;
    let message: string;

    if (daysUntilDue < 0) {
      severity = 'OVERDUE';
      const ago = Math.abs(daysUntilDue);
      message = isTrialWithEnd
        ? `Trial ended ${ago}d ago`
        : `Overdue by ${ago} day${ago === 1 ? '' : 's'}`;
    } else if (daysUntilDue === 0) {
      severity = 'DUE_TODAY';
      message = isTrialWithEnd ? 'Free trial ends today' : 'Due today';
    } else if (isTrialWithEnd && daysUntilDue <= Math.max(reminderDays, 3)) {
      severity = 'TRIAL_ENDING';
      isTrialEnding = true;
      message = `Trial ends in ${daysUntilDue} day${daysUntilDue === 1 ? '' : 's'}`;
    } else if (daysUntilDue <= reminderDays) {
      severity = 'DUE_SOON';
      message =
        daysUntilDue === 1
          ? 'Renews tomorrow'
          : `Renews in ${daysUntilDue} days`;
    } else {
      severity = 'UPCOMING';
      message = `In ${daysUntilDue} days`;
    }

    if (isSnoozed && !includeSnoozed) {
      continue;
    }

    alerts.push({
      item,
      severity,
      daysUntilDue,
      targetDate: targetIso,
      reminderDays,
      effectiveAmount,
      isSnoozed,
      isTrialEnding,
      message,
    });
  }

  return alerts.sort((a, b) => {
    const rankDiff = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
    if (rankDiff !== 0) return rankDiff;
    return a.daysUntilDue - b.daysUntilDue;
  });
}

/** Alerts that actively need user attention (excludes distant UPCOMING and snoozed). */
export function getActionableAlerts(
  items: RecurringTransaction[],
  now: Date = new Date(),
  settings?: SubscriptionSettings,
): RenewalAlert[] {
  return computeRenewalAlerts(items, now, settings, {
    includeIncome: false,
    includeSnoozed: false,
  }).filter((a) => a.severity !== 'UPCOMING');
}

// ─────────────────────────────────────────────────────────────────────────────
// SUMMARY, BREAKDOWNS & INSIGHTS
// ─────────────────────────────────────────────────────────────────────────────

export interface BreakdownSlice {
  key: string;
  label: string;
  color: string;
  monthlyAmount: number;
  annualAmount: number;
  count: number;
  sharePercent: number;
}

export interface SubscriptionSummary {
  monthlyRunRate: number;
  annualRunRate: number;
  /** Outflows strictly for kind === 'SUBSCRIPTION' */
  pureSubscriptionMonthly: number;
  /** Outflows for other recurring commitments (UTILITY, INSURANCE, EMI, SIP) */
  otherRecurringMonthly: number;
  monthlyIncome: number;
  remainingThisMonth: number;
  paidThisMonth: number;
  overdueTotal: number;
  activeCount: number;
  trialCount: number;
  pausedCount: number;
  cancelledCount: number;
  alertCount: number;
  overdueCount: number;
  dueTodayCount: number;
  dueSoonCount: number;
  trialEndingCount: number;
  /** Potential monthly reserve for non-monthly items (quarterly/half-yearly/yearly) */
  sinkingFundMonthly: number;
  byCategory: BreakdownSlice[];
  byKind: BreakdownSlice[];
  byAccount: BreakdownSlice[];
}

const KIND_COLORS: Record<RecurringKind, string> = {
  SUBSCRIPTION: '#8B5CF6',
  UTILITY: '#06B6D4',
  INSURANCE: '#F59E0B',
  EMI: '#EF4444',
  SIP: '#10B981',
  INCOME: '#3B82F6',
};

export function computeSubscriptionSummary(
  items: RecurringTransaction[],
  categories: Category[] = [],
  accounts: { id: string; name: string }[] = [],
  now: Date = new Date(),
  settings?: SubscriptionSettings,
): SubscriptionSummary {
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const accMap = new Map(accounts.map((a) => [a.id, a]));

  const currentMonthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const currentMonthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
  const currentYm = toYearMonthKey(now);

  let monthlyRunRate = 0;
  let pureSubscriptionMonthly = 0;
  let otherRecurringMonthly = 0;
  let monthlyIncome = 0;
  let remainingThisMonth = 0;
  let paidThisMonth = 0;
  let overdueTotal = 0;
  let sinkingFundMonthly = 0;

  let activeCount = 0;
  let trialCount = 0;
  let pausedCount = 0;
  let cancelledCount = 0;

  const catBuckets = new Map<string, BreakdownSlice>();
  const kindBuckets = new Map<string, BreakdownSlice>();
  const accBuckets = new Map<string, BreakdownSlice>();

  const addBucket = (
    map: Map<string, BreakdownSlice>,
    key: string,
    label: string,
    color: string,
    monthly: number,
  ) => {
    const existing = map.get(key);
    if (existing) {
      existing.monthlyAmount += monthly;
      existing.annualAmount += monthly * 12;
      existing.count += 1;
    } else {
      map.set(key, {
        key,
        label,
        color,
        monthlyAmount: monthly,
        annualAmount: monthly * 12,
        count: 1,
        sharePercent: 0,
      });
    }
  };

  for (const item of items) {
    const status = getEffectiveStatus(item);
    if (status === 'PAUSED') {
      pausedCount++;
      continue;
    }
    if (status === 'CANCELLED' || status === 'COMPLETED') {
      cancelledCount++;
      continue;
    }
    if (status === 'TRIAL') trialCount++;
    else activeCount++;

    const monthly = getMonthlyEquivalent(item);
    const effAmount = getEffectiveAmount(item);
    const kind = inferKind(item);

    if (!isOutflowItem(item)) {
      monthlyIncome += monthly;
      continue;
    }

    // Paid this month check
    if (item.lastPaidDate) {
      const paidDate = new Date(item.lastPaidDate);
      if (!Number.isNaN(paidDate.getTime()) && toYearMonthKey(paidDate) === currentYm) {
        paidThisMonth += item.lastPaidAmount ?? effAmount;
      }
    }

    // Trial items are tracked separately from committed run-rate once paid/active?
    // Include active & trials in run-rate so users see what hits when trials convert.
    monthlyRunRate += monthly;
    if (kind === 'SUBSCRIPTION') pureSubscriptionMonthly += monthly;
    else otherRecurringMonthly += monthly;

    if (
      item.frequency === 'BI_MONTHLY' ||
      item.frequency === 'QUARTERLY' ||
      item.frequency === 'HALF_YEARLY' ||
      item.frequency === 'YEARLY'
    ) {
      sinkingFundMonthly += monthly;
    }

    // Overdue total
    const dueDate = new Date(item.nextDueDate);
    if (!Number.isNaN(dueDate.getTime()) && calendarDaysBetween(now, dueDate) < 0) {
      overdueTotal += effAmount;
    }

    // Remaining occurrences falling inside the current calendar month (from today onwards)
    const todayStart = startOfLocalDay(now);
    const occStart = todayStart > currentMonthStart ? todayStart : currentMonthStart;
    const occ = getOccurrencesInWindow(item, occStart, currentMonthEnd);
    remainingThisMonth += occ.length * effAmount;

    // Breakdowns
    const cat = item.categoryId ? catMap.get(item.categoryId) : undefined;
    addBucket(
      catBuckets,
      cat?.id ?? 'uncategorized',
      cat?.name ?? 'Uncategorized',
      cat?.color ?? '#64748B',
      monthly,
    );

    addBucket(kindBuckets, kind, KIND_LABELS[kind], KIND_COLORS[kind], monthly);

    const acc = item.accountId ? accMap.get(item.accountId) : undefined;
    addBucket(
      accBuckets,
      acc?.id ?? 'unassigned',
      acc?.name ?? 'Unassigned',
      acc ? '#3B82F6' : '#64748B',
      monthly,
    );
  }

  const finalize = (map: Map<string, BreakdownSlice>) =>
    Array.from(map.values())
      .map((s) => ({
        ...s,
        monthlyAmount: Math.round(s.monthlyAmount),
        annualAmount: Math.round(s.annualAmount),
        sharePercent: monthlyRunRate > 0 ? Math.round((s.monthlyAmount / monthlyRunRate) * 100) : 0,
      }))
      .sort((a, b) => b.monthlyAmount - a.monthlyAmount);

  const actionable = getActionableAlerts(items, now, settings);

  return {
    monthlyRunRate: Math.round(monthlyRunRate),
    annualRunRate: Math.round(monthlyRunRate * 12),
    pureSubscriptionMonthly: Math.round(pureSubscriptionMonthly),
    otherRecurringMonthly: Math.round(otherRecurringMonthly),
    monthlyIncome: Math.round(monthlyIncome),
    remainingThisMonth: Math.round(remainingThisMonth),
    paidThisMonth: Math.round(paidThisMonth),
    overdueTotal: Math.round(overdueTotal),
    activeCount,
    trialCount,
    pausedCount,
    cancelledCount,
    alertCount: actionable.length,
    overdueCount: actionable.filter((a) => a.severity === 'OVERDUE').length,
    dueTodayCount: actionable.filter((a) => a.severity === 'DUE_TODAY').length,
    dueSoonCount: actionable.filter((a) => a.severity === 'DUE_SOON').length,
    trialEndingCount: actionable.filter((a) => a.severity === 'TRIAL_ENDING').length,
    sinkingFundMonthly: Math.round(sinkingFundMonthly),
    byCategory: finalize(catBuckets),
    byKind: finalize(kindBuckets),
    byAccount: finalize(accBuckets),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 12-MONTH CASHFLOW PROJECTION
// ─────────────────────────────────────────────────────────────────────────────

export interface MonthlyProjectionItem {
  id: string;
  name: string;
  amount: number;
  date: string;
  kind: RecurringKind;
  frequency: RecurringFrequency;
}

export interface MonthlyProjection {
  monthKey: string; // YYYY-MM
  label: string; // e.g. "Jan 27"
  subscriptionsTotal: number;
  otherRecurringTotal: number;
  totalOutflow: number;
  totalIncome: number;
  averageRunRate: number;
  /** Positive when this month exceeds the flat monthly run-rate (e.g. annual renewals). */
  spikeDelta: number;
  isSpikeMonth: boolean;
  items: MonthlyProjectionItem[];
}

export function projectCashflow12Months(
  items: RecurringTransaction[],
  now: Date = new Date(),
  monthsCount = 12,
): MonthlyProjection[] {
  const liveOutflows = items.filter((i) => isLiveStatus(getEffectiveStatus(i)) && isOutflowItem(i));
  const averageRunRate = Math.round(
    liveOutflows.reduce((sum, i) => sum + getMonthlyEquivalent(i), 0),
  );

  const projections: MonthlyProjection[] = [];

  for (let offset = 0; offset < monthsCount; offset++) {
    const start = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    const end = new Date(now.getFullYear(), now.getMonth() + offset + 1, 0, 23, 59, 59, 999);
    const monthKey = toYearMonthKey(start);
    const label = start.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });

    let subscriptionsTotal = 0;
    let otherRecurringTotal = 0;
    let totalIncome = 0;
    const monthItems: MonthlyProjectionItem[] = [];

    for (const item of items) {
      if (!isLiveStatus(getEffectiveStatus(item))) continue;
      const occurrences = getOccurrencesInWindow(item, start, end);
      if (occurrences.length === 0) continue;

      const effAmount = getEffectiveAmount(item);
      const kind = inferKind(item);
      for (const d of occurrences) {
        if (!isOutflowItem(item)) {
          totalIncome += effAmount;
          continue;
        }
        if (kind === 'SUBSCRIPTION') subscriptionsTotal += effAmount;
        else otherRecurringTotal += effAmount;

        monthItems.push({
          id: item.id,
          name: item.name,
          amount: Math.round(effAmount),
          date: d.toISOString(),
          kind,
          frequency: item.frequency,
        });
      }
    }

    monthItems.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    const totalOutflow = Math.round(subscriptionsTotal + otherRecurringTotal);
    const spikeDelta = totalOutflow - averageRunRate;

    projections.push({
      monthKey,
      label,
      subscriptionsTotal: Math.round(subscriptionsTotal),
      otherRecurringTotal: Math.round(otherRecurringTotal),
      totalOutflow,
      totalIncome: Math.round(totalIncome),
      averageRunRate,
      spikeDelta,
      isSpikeMonth: averageRunRate > 0 && totalOutflow > averageRunRate * 1.2,
      items: monthItems,
    });
  }

  return projections;
}

// ─────────────────────────────────────────────────────────────────────────────
// SMART BUDGET & CAP PROJECTION
// ─────────────────────────────────────────────────────────────────────────────

export interface BudgetProjection {
  hasSmartBudget: boolean;
  smartBudgetName?: string;
  monthlyIncome: number;
  plannedBudgetOutflow: number;
  monthlyRunRate: number;
  pureSubscriptionMonthly: number;
  /** Optional user-defined monthly subscription cap */
  monthlyCap?: number;
  capUtilizationPercent?: number;
  capRemaining?: number;
  isOverCap: boolean;
  /** % of Smart Budget income consumed by subscriptions/recurring */
  percentOfIncome?: number;
  /** % of Smart Budget planned outflow consumed by subscriptions/recurring */
  percentOfPlannedOutflow?: number;
  /** Highest upcoming month within the next 12 months */
  peakMonth?: { label: string; totalOutflow: number; extraAboveAvg: number };
  /** Active outflow items whose category isn't covered in the Smart Budget */
  unbudgetedItems: RecurringTransaction[];
}

export function computeBudgetProjection(
  items: RecurringTransaction[],
  budgets: Budget[],
  transactions: Transaction[],
  categories: Category[],
  householdSettings?: HouseholdSettings | null,
  now: Date = new Date(),
): BudgetProjection {
  const liveOutflows = items.filter((i) => isLiveStatus(getEffectiveStatus(i)) && isOutflowItem(i));
  const monthlyRunRate = Math.round(
    liveOutflows.reduce((sum, i) => sum + getMonthlyEquivalent(i), 0),
  );
  const pureSubscriptionMonthly = Math.round(
    liveOutflows
      .filter((i) => inferKind(i) === 'SUBSCRIPTION')
      .reduce((sum, i) => sum + getMonthlyEquivalent(i), 0),
  );

  const monthlyCap = householdSettings?.subscriptions?.monthlyCap;
  const hasCap = typeof monthlyCap === 'number' && monthlyCap > 0;
  // Cap applies to pure subscriptions if user tracks other EMIs/SIPs too?
  // Compare pure subscriptions if any exist, otherwise full run rate.
  const capComparisonValue = pureSubscriptionMonthly > 0 ? pureSubscriptionMonthly : monthlyRunRate;

  const projections = projectCashflow12Months(items, now, 12);
  let peak: MonthlyProjection | undefined;
  for (const p of projections) {
    if (!peak || p.totalOutflow > peak.totalOutflow) {
      peak = p;
    }
  }

  const primarySmart = budgets.find(
    (b) => !b.isArchived && b.status === 'ACTIVE' && b.budgetStrategy === 'SMART',
  );

  if (!primarySmart) {
    return {
      hasSmartBudget: false,
      monthlyIncome: 0,
      plannedBudgetOutflow: 0,
      monthlyRunRate,
      pureSubscriptionMonthly,
      monthlyCap: hasCap ? monthlyCap : undefined,
      capUtilizationPercent: hasCap ? Math.round((capComparisonValue / monthlyCap) * 100) : undefined,
      capRemaining: hasCap ? Math.round(monthlyCap - capComparisonValue) : undefined,
      isOverCap: hasCap ? capComparisonValue > monthlyCap : false,
      peakMonth: peak
        ? {
            label: peak.label,
            totalOutflow: peak.totalOutflow,
            extraAboveAvg: Math.max(0, peak.totalOutflow - monthlyRunRate),
          }
        : undefined,
      unbudgetedItems: [],
    };
  }

  const snap = calculateSmartBudgetSnapshot(primarySmart, transactions, categories, now, householdSettings);
  const coveredCategoryIds = new Set(
    (primarySmart.smartItems || [])
      .map((s) => s.categoryId)
      .filter((id): id is string => Boolean(id)),
  );

  const unbudgetedItems =
    coveredCategoryIds.size > 0
      ? liveOutflows.filter((i) => !i.categoryId || !coveredCategoryIds.has(i.categoryId))
      : [];

  return {
    hasSmartBudget: true,
    smartBudgetName: primarySmart.name,
    monthlyIncome: Math.round(snap.expectedIncomeTotal),
    plannedBudgetOutflow: Math.round(snap.monthlyPlannedOutflow),
    monthlyRunRate,
    pureSubscriptionMonthly,
    monthlyCap: hasCap ? monthlyCap : undefined,
    capUtilizationPercent: hasCap ? Math.round((capComparisonValue / monthlyCap) * 100) : undefined,
    capRemaining: hasCap ? Math.round(monthlyCap - capComparisonValue) : undefined,
    isOverCap: hasCap ? capComparisonValue > monthlyCap : false,
    percentOfIncome:
      snap.expectedIncomeTotal > 0
        ? Math.round((monthlyRunRate / snap.expectedIncomeTotal) * 100)
        : undefined,
    percentOfPlannedOutflow:
      snap.monthlyPlannedOutflow > 0
        ? Math.round((monthlyRunRate / snap.monthlyPlannedOutflow) * 100)
        : undefined,
    peakMonth: peak
      ? {
          label: peak.label,
          totalOutflow: peak.totalOutflow,
          extraAboveAvg: Math.max(0, peak.totalOutflow - monthlyRunRate),
        }
      : undefined,
    unbudgetedItems,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// ANOMALIES: PRICE HIKES, DUPLICATES & AUTO-PAY RECONCILIATION
// ─────────────────────────────────────────────────────────────────────────────

export interface PriceHikeInsight {
  item: RecurringTransaction;
  previousAmount: number;
  currentAmount: number;
  delta: number;
  percentChange: number;
  date: string;
}

export function detectPriceHikes(items: RecurringTransaction[]): PriceHikeInsight[] {
  const hikes: PriceHikeInsight[] = [];
  for (const item of items) {
    if (!isLiveStatus(getEffectiveStatus(item))) continue;
    const hist = item.priceHistory;
    if (!hist || hist.length < 2) continue;
    const sorted = [...hist].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    const prev = sorted[sorted.length - 2];
    const latest = sorted[sorted.length - 1];
    if (latest.amount > prev.amount && prev.amount > 0) {
      const delta = latest.amount - prev.amount;
      hikes.push({
        item,
        previousAmount: prev.amount,
        currentAmount: latest.amount,
        delta: Math.round(delta),
        percentChange: Math.round((delta / prev.amount) * 100),
        date: latest.date,
      });
    }
  }
  return hikes.sort((a, b) => b.percentChange - a.percentChange);
}

export function detectDuplicateProviders(items: RecurringTransaction[]): {
  provider: string;
  items: RecurringTransaction[];
}[] {
  const groups = new Map<string, RecurringTransaction[]>();
  for (const item of items) {
    if (!isLiveStatus(getEffectiveStatus(item))) continue;
    const key = getNormalizedProvider(item);
    if (!key || key.length < 3) continue;
    const list = groups.get(key) || [];
    list.push(item);
    groups.set(key, list);
  }
  return Array.from(groups.entries())
    .filter(([, list]) => list.length > 1)
    .map(([provider, list]) => ({ provider, items: list }));
}

/**
 * Finds recent unlinked transactions that likely correspond to a subscription charge
 * (useful when a credit card auto-pay already landed in Transactions).
 */
export function findMatchingTransactions(
  item: RecurringTransaction,
  transactions: Transaction[],
  lookbackDays = 45,
  now: Date = new Date(),
): Transaction[] {
  const linked = new Set(item.linkedTxIds || []);
  const keywords = [item.provider, item.name]
    .filter((s): s is string => Boolean(s && s.trim().length >= 3))
    .map((s) => s.toLowerCase().trim());

  const targetAmount = Math.max(0, Number(item.amount) || 0);
  const cutoffMs = now.getTime() - lookbackDays * 86_400_000;

  return transactions
    .filter((tx) => {
      if (linked.has(tx.id)) return false;
      if (tx.type !== item.type) return false;
      const txMs = new Date(tx.date).getTime();
      if (Number.isNaN(txMs) || txMs < cutoffMs) return false;

      const desc = (tx.description || '').toLowerCase();
      const nameMatch = keywords.some((kw) => desc.includes(kw));
      const amountDiff = targetAmount > 0 ? Math.abs(tx.amount - targetAmount) / targetAmount : 1;
      const amountClose = amountDiff <= 0.05;

      return (nameMatch && amountClose) || (nameMatch && amountDiff <= 0.25);
    })
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    .slice(0, 5);
}
