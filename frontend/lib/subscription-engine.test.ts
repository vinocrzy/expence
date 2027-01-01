import { describe, expect, it } from 'vitest';
import type { Budget, RecurringTransaction, Transaction } from './db-types';
import {
  advanceDueDate,
  computeBudgetProjection,
  computeRenewalAlerts,
  computeSubscriptionSummary,
  detectDuplicateProviders,
  detectPriceHikes,
  findMatchingTransactions,
  getActionableAlerts,
  getAnnualizedCost,
  getMonthlyEquivalent,
  inferKind,
  projectCashflow12Months,
} from './subscription-engine';

const makeSub = (overrides: Partial<RecurringTransaction>): RecurringTransaction => ({
  id: 'sub-1',
  name: 'Netflix',
  amount: 499,
  type: 'EXPENSE',
  frequency: 'MONTHLY',
  startDate: '2027-01-01T09:00:00.000Z',
  nextDueDate: '2027-01-10T09:00:00.000Z',
  householdId: 'hh-1',
  status: 'ACTIVE',
  ...overrides,
});

describe('advanceDueDate', () => {
  it('avoids month-end drift using billingAnchorDay', () => {
    const feb = advanceDueDate('2027-01-31T09:00:00.000Z', 'MONTHLY', 31);
    expect(feb.getFullYear()).toBe(2027);
    expect(feb.getMonth()).toBe(1); // Feb
    expect(feb.getDate()).toBe(28);

    const mar = advanceDueDate(feb, 'MONTHLY', 31);
    expect(mar.getMonth()).toBe(2); // Mar
    expect(mar.getDate()).toBe(31);
  });

  it('handles leap year Feb 29', () => {
    const feb2024 = advanceDueDate('2024-01-31T09:00:00', 'MONTHLY', 31);
    expect(feb2024.getMonth()).toBe(1);
    expect(feb2024.getDate()).toBe(29);
  });

  it('supports all frequencies including DAILY, BI_MONTHLY, HALF_YEARLY, CUSTOM', () => {
    const base = '2027-01-15T09:00:00';
    expect(advanceDueDate(base, 'DAILY').getDate()).toBe(16);
    expect(advanceDueDate(base, 'WEEKLY').getDate()).toBe(22);
    expect(advanceDueDate(base, 'BI_MONTHLY', 15).getMonth()).toBe(2);
    expect(advanceDueDate(base, 'QUARTERLY', 15).getMonth()).toBe(3);
    expect(advanceDueDate(base, 'HALF_YEARLY', 15).getMonth()).toBe(6);
    expect(advanceDueDate(base, 'YEARLY', 15).getFullYear()).toBe(2028);

    const custom = advanceDueDate(base, 'CUSTOM', undefined, 45);
    expect(Math.round((custom.getTime() - new Date(base).getTime()) / 86_400_000)).toBe(45);
  });
});

describe('legacy inference & cost normalization', () => {
  it('infers kind cleanly for legacy records', () => {
    expect(inferKind(makeSub({ name: 'Netflix' }))).toBe('SUBSCRIPTION');
    expect(inferKind(makeSub({ name: 'LIC Policy Premium' }))).toBe('INSURANCE');
    expect(inferKind(makeSub({ name: 'Car Loan EMI' }))).toBe('EMI');
    expect(inferKind(makeSub({ name: 'Airtel Broadband' }))).toBe('UTILITY');
    expect(inferKind(makeSub({ name: 'Salary', type: 'INCOME' }))).toBe('INCOME');
    expect(inferKind(makeSub({ name: 'Nifty SIP', type: 'INVESTMENT' }))).toBe('SIP');
  });

  it('normalizes costs and respects shared plan myShareAmount', () => {
    const prime = makeSub({ name: 'Amazon Prime', amount: 1499, frequency: 'YEARLY' });
    expect(Math.round(getMonthlyEquivalent(prime))).toBe(125);
    expect(Math.round(getAnnualizedCost(prime))).toBe(1499);

    const sharedNetflix = makeSub({
      name: 'Netflix Family',
      amount: 649,
      sharedMembers: 4,
      myShareAmount: 162,
    });
    expect(getMonthlyEquivalent(sharedNetflix)).toBe(162);
  });
});

describe('renewal alerts', () => {
  const now = new Date('2027-01-10T12:00:00');

  it('classifies OVERDUE, DUE_TODAY, TRIAL_ENDING, DUE_SOON, UPCOMING accurately', () => {
    const items = [
      makeSub({ id: 'overdue', name: 'Old Bill', nextDueDate: '2027-01-08T09:00:00' }),
      makeSub({ id: 'today', name: 'Netflix', nextDueDate: '2027-01-10T09:00:00' }),
      makeSub({
        id: 'trial',
        name: 'Apple One',
        status: 'TRIAL',
        trialEndsAt: '2027-01-12T09:00:00',
        nextDueDate: '2027-01-12T09:00:00',
      }),
      makeSub({
        id: 'soon',
        name: 'Prime',
        frequency: 'YEARLY',
        reminderDaysBefore: 14,
        nextDueDate: '2027-01-20T09:00:00',
      }),
      makeSub({
        id: 'later',
        name: 'Spotify',
        reminderDaysBefore: 3,
        nextDueDate: '2027-01-28T09:00:00',
      }),
      makeSub({
        id: 'snoozed',
        name: 'Snoozed Sub',
        nextDueDate: '2027-01-11T09:00:00',
        snoozedUntil: '2027-01-15T09:00:00',
      }),
      makeSub({
        id: 'paused',
        name: 'Paused Sub',
        status: 'PAUSED',
        nextDueDate: '2027-01-01T09:00:00',
      }),
    ];

    const all = computeRenewalAlerts(items, now, undefined, { includeSnoozed: true });
    const byId = Object.fromEntries(all.map((a) => [a.item.id, a]));
    expect(byId.overdue.severity).toBe('OVERDUE');
    expect(byId.today.severity).toBe('DUE_TODAY');
    expect(byId.trial.severity).toBe('TRIAL_ENDING');
    expect(byId.soon.severity).toBe('DUE_SOON');
    expect(byId.later.severity).toBe('UPCOMING');
    expect(byId.paused).toBeUndefined();

    const actionable = getActionableAlerts(items, now);
    expect(actionable.map((a) => a.item.id)).toEqual(['overdue', 'today', 'trial', 'soon']);
  });
});

describe('summary, 12-month projection & budget headroom', () => {
  const now = new Date('2027-01-01T10:00:00');

  it('computes summary, spike months, and Smart Budget headroom', () => {
    const items: RecurringTransaction[] = [
      makeSub({
        id: 'netflix',
        name: 'Netflix',
        kind: 'SUBSCRIPTION',
        amount: 500,
        frequency: 'MONTHLY',
        categoryId: 'cat-ent',
        nextDueDate: '2027-01-05T09:00:00',
        lastPaidDate: '2027-01-01T08:00:00',
        lastPaidAmount: 500,
      }),
      makeSub({
        id: 'prime',
        name: 'Amazon Prime',
        kind: 'SUBSCRIPTION',
        amount: 1200,
        frequency: 'YEARLY',
        categoryId: 'cat-unbudgeted',
        nextDueDate: '2027-03-10T09:00:00',
      }),
    ];

    const summary = computeSubscriptionSummary(items, [], [], now);
    expect(summary.monthlyRunRate).toBe(600); // 500 + 1200/12
    expect(summary.annualRunRate).toBe(7200);
    expect(summary.paidThisMonth).toBe(500);
    expect(summary.remainingThisMonth).toBe(500);
    expect(summary.sinkingFundMonthly).toBe(100);

    const proj = projectCashflow12Months(items, now, 12);
    expect(proj).toHaveLength(12);
    const march = proj.find((p) => p.monthKey === '2027-03');
    expect(march?.totalOutflow).toBe(1700);
    expect(march?.isSpikeMonth).toBe(true);

    const smartBudget: Budget = {
      id: 'b-1',
      name: 'Family Plan',
      householdId: 'hh-1',
      status: 'ACTIVE',
      budgetStrategy: 'SMART',
      budgetMode: 'RECURRING',
      smartIncomeSources: [
        {
          id: 'inc-1',
          name: 'Salary',
          expectedAmount: 60000,
          isGuaranteed: true,
          frequency: 'MONTHLY',
        },
      ],
      smartItems: [
        {
          id: 'si-1',
          name: 'Entertainment',
          bucket: 'FIXED',
          amountMode: 'EXACT',
          amount: 1000,
          cadenceMonths: 1,
          categoryId: 'cat-ent',
        },
      ],
    };

    const budgetProj = computeBudgetProjection(items, [smartBudget], [], [], {
      id: 'settings_hh-1',
      householdId: 'hh-1',
      salaryCycle: { cycleType: 'CALENDAR' },
      subscriptions: { monthlyCap: 500 },
    }, now);

    expect(budgetProj.hasSmartBudget).toBe(true);
    expect(budgetProj.percentOfIncome).toBe(1); // 600 / 60000
    expect(budgetProj.isOverCap).toBe(true); // 600 > 500
    expect(budgetProj.unbudgetedItems.map((i) => i.id)).toEqual(['prime']);
  });
});

describe('anomalies & transaction matching', () => {
  it('detects price hikes and duplicate providers', () => {
    const items = [
      makeSub({
        id: 'n1',
        name: 'Netflix',
        provider: 'Netflix',
        priceHistory: [
          { date: '2026-06-01T00:00:00.000Z', amount: 499 },
          { date: '2027-01-01T00:00:00.000Z', amount: 649 },
        ],
      }),
      makeSub({
        id: 'n2',
        name: 'Netflix Mobile',
        provider: 'Netflix',
        amount: 149,
      }),
    ];

    const hikes = detectPriceHikes(items);
    expect(hikes).toHaveLength(1);
    expect(hikes[0].delta).toBe(150);
    expect(hikes[0].percentChange).toBe(30);

    const dups = detectDuplicateProviders(items);
    expect(dups).toHaveLength(1);
    expect(dups[0].items).toHaveLength(2);
  });

  it('finds unlinked matching auto-pay transactions', () => {
    const sub = makeSub({
      id: 'nf',
      name: 'Netflix',
      provider: 'Netflix',
      amount: 499,
      linkedTxIds: ['tx-old'],
    });
    const txs: Transaction[] = [
      {
        id: 'tx-old',
        amount: 499,
        type: 'EXPENSE',
        description: 'Netflix India',
        date: '2026-12-25T10:00:00.000Z',
        accountId: 'acc-1',
        householdId: 'hh-1',
      },
      {
        id: 'tx-match',
        amount: 499,
        type: 'EXPENSE',
        description: 'AUTOPAY NETFLIX.COM',
        date: '2027-01-01T10:00:00.000Z',
        accountId: 'acc-1',
        householdId: 'hh-1',
      },
    ];

    const matches = findMatchingTransactions(sub, txs, 45, new Date('2027-01-02T10:00:00.000Z'));
    expect(matches.map((t) => t.id)).toEqual(['tx-match']);
  });
});
