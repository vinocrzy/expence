import { describe, expect, it, vi } from 'vitest';

vi.mock('./localdb-services', () => ({
  transactionService: {},
  accountService: {},
  categoryService: {},
}));

import {
  buildDateWindow,
  computeDeepAnalytics,
  computePortfolioDeploymentTimeline,
} from './analytics-insights';
import type { Category, Transaction, Account, CreditCard } from './db-types';
import type { StockTransaction } from './portfolio/types';

const categories: Category[] = [
  {
    id: 'cat-food',
    name: 'Food',
    type: 'EXPENSE',
    color: '#ef4444',
    householdId: 'h1',
    subCategories: [
      { id: 'sub-groceries', name: 'Groceries' },
      { id: 'sub-dining', name: 'Dining' },
    ],
  },
  { id: 'cat-travel', name: 'Travel', type: 'EXPENSE', color: '#3b82f6', householdId: 'h1' },
  {
    id: 'cat-reimburse',
    name: 'Reimbursable',
    type: 'EXPENSE',
    color: '#f59e0b',
    isUnaccountable: true,
    householdId: 'h1',
  },
  { id: 'cat-salary', name: 'Salary', type: 'INCOME', color: '#10b981', householdId: 'h1' },
];

const accounts: Account[] = [
  { id: 'acc-bank', name: 'HDFC Savings', type: 'SAVINGS', currency: 'INR', householdId: 'h1' },
];

const creditCards: CreditCard[] = [
  { id: 'cc-1', name: 'Axis Ace', householdId: 'h1' },
];

const now = new Date('2026-12-20T12:00:00.000Z');

const transactions: Transaction[] = [
  // Current month
  {
    id: 't1',
    amount: 50000,
    type: 'INCOME',
    date: '2026-12-01T10:00:00.000Z',
    categoryId: 'cat-salary',
    accountId: 'acc-bank',
    householdId: 'h1',
  },
  {
    id: 't2',
    amount: 2000,
    type: 'EXPENSE',
    description: 'Swiggy',
    date: '2026-12-05T10:00:00.000Z', // Saturday
    categoryId: 'cat-food',
    subCategoryId: 'sub-dining',
    accountId: 'cc-1',
    tags: ['weekend'],
    householdId: 'h1',
  },
  {
    id: 't3',
    amount: 3000,
    type: 'EXPENSE',
    description: 'Supermarket',
    date: '2026-12-08T10:00:00.000Z',
    accountId: 'acc-bank',
    isSplit: true,
    splits: [
      { id: 's1', amount: 1200, categoryId: 'cat-food' },
      { id: 's2', amount: 1800, categoryId: 'cat-reimburse' },
    ],
    householdId: 'h1',
  },
  {
    id: 't4',
    amount: 5000,
    type: 'EXPENSE',
    description: 'Client Lunch',
    date: '2026-12-10T10:00:00.000Z',
    categoryId: 'cat-reimburse',
    accountId: 'cc-1',
    householdId: 'h1',
  },
  // Previous month (matched window Dec 1-20 vs Nov 1-20)
  {
    id: 'p1',
    amount: 1000,
    type: 'EXPENSE',
    description: 'Cafe',
    date: '2026-11-05T10:00:00.000Z',
    categoryId: 'cat-food',
    accountId: 'acc-bank',
    householdId: 'h1',
  },
  {
    id: 'p2',
    amount: 1500,
    type: 'EXPENSE',
    description: 'Cab',
    date: '2026-11-06T10:00:00.000Z',
    categoryId: 'cat-travel',
    accountId: 'acc-bank',
    householdId: 'h1',
  },
];

describe('computeDeepAnalytics', () => {
  it('excludes unaccountable categories & splits, computes deltas and subcategories', () => {
    const window = buildDateWindow('THIS_MONTH', undefined, undefined, transactions, now);
    const result = computeDeepAnalytics({
      transactions,
      categories,
      accounts,
      creditCards,
      budgets: [],
      window,
      filters: { categoryIds: [], tagIds: [], accountIds: [] },
      now,
    });

    // Current accountable expense: 2000 (Swiggy) + 1200 (Food split). Excludes 1800 + 5000 reimbursable.
    expect(result.summary.expense).toBe(3200);
    expect(result.summary.income).toBe(50000);
    expect(result.summary.netCashFlow).toBe(46800);
    expect(result.summary.savingsRate).toBeCloseTo(93.6, 1);

    // Previous matched window: 1000 (Food) + 1500 (Travel) = 2500
    expect(result.prevSummary?.expense).toBe(2500);
    expect(result.deltas.expensePct).toBeCloseTo(28, 1);

    // Category breakdown & movers
    expect(result.categoryBreakdown).toHaveLength(1);
    expect(result.categoryBreakdown[0].name).toBe('Food');
    expect(result.categoryBreakdown[0].amount).toBe(3200);
    expect(result.categoryBreakdown[0].prevAmount).toBe(1000);
    expect(result.categoryBreakdown[0].subCategories.map((s) => s.name)).toContain('Dining');
    expect(result.categoryMovers.risers[0].name).toBe('Food');
    expect(result.categoryMovers.fallers[0].name).toBe('Travel');

    // Payment method split
    expect(result.paymentMethodSplit.find((p) => p.kind === 'CARD')?.amount).toBe(2000);
    expect(result.paymentMethodSplit.find((p) => p.kind === 'ACCOUNT')?.amount).toBe(1200);

    // Tag breakdown
    expect(result.tagBreakdown).toHaveLength(1);
    expect(result.tagBreakdown[0].tag).toBe('weekend');
    expect(result.tagBreakdown[0].amount).toBe(2000);

    // Health score generated cleanly
    expect(result.healthScore.score).toBeGreaterThan(0);
    expect(result.healthScore.pillars).toHaveLength(5);
  });

  it('keys monthly series with yyyy-MM so multi-year windows do not collide', () => {
    const multiYearTxs: Transaction[] = [
      {
        id: 'm1',
        amount: 500,
        type: 'EXPENSE',
        date: '2025-12-10T10:00:00.000Z',
        categoryId: 'cat-food',
        accountId: 'acc-bank',
        householdId: 'h1',
      },
      {
        id: 'm2',
        amount: 900,
        type: 'EXPENSE',
        date: '2026-12-10T10:00:00.000Z',
        categoryId: 'cat-food',
        accountId: 'acc-bank',
        householdId: 'h1',
      },
    ];
    const window = buildDateWindow('ALL', undefined, undefined, multiYearTxs, now);
    const result = computeDeepAnalytics({
      transactions: multiYearTxs,
      categories,
      accounts,
      creditCards,
      budgets: [],
      window,
      filters: { categoryIds: [], tagIds: [], accountIds: [] },
      now,
    });

    const dec25 = result.monthlySeries.find((m) => m.key === '2025-12');
    const dec26 = result.monthlySeries.find((m) => m.key === '2026-12');
    expect(dec25?.expense).toBe(500);
    expect(dec26?.expense).toBe(900);
    expect(dec25?.label).not.toBe(dec26?.label);
  });

  it('aggregates portfolio deployment timeline across months', () => {
    const stx: StockTransaction[] = [
      {
        _id: 's1',
        type: 'BUY',
        symbol: 'TCS',
        exchange: 'NSE',
        quantity: 2,
        price: 3500,
        charges: 20,
        date: '2026-11-10T00:00:00.000Z',
        createdAt: '2026-11-10T00:00:00.000Z',
      },
      {
        _id: 's2',
        type: 'SELL',
        symbol: 'TCS',
        exchange: 'NSE',
        quantity: 1,
        price: 3800,
        date: '2026-12-10T00:00:00.000Z',
        createdAt: '2026-12-10T00:00:00.000Z',
      },
    ];
    const timeline = computePortfolioDeploymentTimeline(stx);
    expect(timeline).toHaveLength(2);
    expect(timeline[0].bought).toBe(7020);
    expect(timeline[1].sold).toBe(3800);
  });
});
