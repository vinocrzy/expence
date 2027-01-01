import { describe, expect, it, vi } from 'vitest';

vi.mock('./localdb-services', () => ({
  transactionService: {},
  accountService: {},
  categoryService: {},
}));

import {
  computeCashFlowBreakdown,
  computeCashFlowSummary,
  computeCategoryBreakdown,
  computeCreditCardPayments,
  computeMonthlyStats,
  computePiggyNetFlow,
  getUnaccountableCategoryIds,
  isCreditCardPayment,
} from './analytics';
import type { Category, Transaction } from './db-types';

const categories: Category[] = [
  { id: 'cat-food', name: 'Food', type: 'EXPENSE', color: '#ef4444', householdId: 'h1' },
  { id: 'cat-travel', name: 'Travel', type: 'EXPENSE', color: '#3b82f6', householdId: 'h1' },
  {
    id: 'cat-reimburse',
    name: 'Reimbursable',
    type: 'EXPENSE',
    color: '#f59e0b',
    isUnaccountable: true,
    householdId: 'h1',
  },
  { id: 'cat-invest', name: 'Mutual Funds', type: 'INVESTMENT', color: '#10b981', householdId: 'h1' },
  { id: 'cat-salary', name: 'Salary', type: 'INCOME', color: '#22c55e', householdId: 'h1' },
  {
    id: 'cat-cashback',
    name: 'Cashback',
    type: 'INCOME',
    color: '#8b5cf6',
    isUnaccountable: true,
    householdId: 'h1',
  },
];

const transactions: Transaction[] = [
  {
    id: 'tx-1',
    amount: 600,
    type: 'EXPENSE',
    date: '2026-12-10T10:00:00.000Z',
    categoryId: 'cat-food',
    accountId: 'acc-1',
    householdId: 'h1',
  },
  {
    id: 'tx-2',
    amount: 400,
    type: 'EXPENSE',
    date: '2026-12-11T10:00:00.000Z',
    categoryId: 'cat-travel',
    accountId: 'acc-1',
    householdId: 'h1',
  },
  {
    id: 'tx-3',
    amount: 1000,
    type: 'EXPENSE',
    date: '2026-12-12T10:00:00.000Z',
    categoryId: 'cat-reimburse',
    accountId: 'acc-1',
    householdId: 'h1',
  },
  {
    id: 'tx-4',
    amount: 500,
    type: 'EXPENSE',
    date: '2026-12-13T10:00:00.000Z',
    accountId: 'acc-1',
    householdId: 'h1',
    isSplit: true,
    splits: [
      { id: 's-1', amount: 200, categoryId: 'cat-food' },
      { id: 's-2', amount: 300, categoryId: 'cat-reimburse' },
    ],
  },
  {
    id: 'tx-5',
    amount: 250,
    type: 'EXPENSE',
    date: '2026-12-14T10:00:00.000Z',
    categoryId: 'cat-invest',
    accountId: 'acc-1',
    householdId: 'h1',
  },
  {
    id: 'tx-6',
    amount: 5000,
    type: 'INCOME',
    date: '2026-12-01T10:00:00.000Z',
    categoryId: 'cat-salary',
    accountId: 'acc-1',
    householdId: 'h1',
  },
  {
    id: 'tx-7',
    amount: 500,
    type: 'INCOME',
    date: '2026-12-02T10:00:00.000Z',
    categoryId: 'cat-cashback',
    accountId: 'acc-1',
    householdId: 'h1',
  },
];

describe('unaccountable category filtering in analytics', () => {
  it('collects only IDs of categories marked unaccountable', () => {
    const ids = getUnaccountableCategoryIds(categories);
    expect(Array.from(ids).sort()).toEqual(['cat-cashback', 'cat-reimburse']);
  });

  it('excludes unaccountable and investment/debt categories from expense breakdown and renormalizes percentages', () => {
    const breakdown = computeCategoryBreakdown(transactions, categories, 'EXPENSE');

    expect(breakdown.map((b) => b.categoryId)).toEqual(['cat-food', 'cat-travel']);
    expect(breakdown[0].amount).toBe(800); // 600 + 200 split
    expect(breakdown[0].transactionCount).toBe(2);
    expect(breakdown[1].amount).toBe(400);
    expect(breakdown[0].percentage).toBeCloseTo((800 / 1200) * 100, 5);
    expect(breakdown[1].percentage).toBeCloseTo((400 / 1200) * 100, 5);
  });

  it('excludes unaccountable categories and split portions from monthly stats', () => {
    const stats = computeMonthlyStats(transactions, categories);
    expect(stats).toHaveLength(1);
    expect(stats[0]).toEqual({
      month: '2026-12',
      income: 5000, // excludes 500 cashback
      expense: 1450, // 600 food + 400 travel + 200 food split + 250 invest (excludes 1000 + 300 reimbursable)
      investment: 0,
      debt: 0,
      net: 3550,
    });
  });

  it('excludes unaccountable categories from income breakdown too', () => {
    const breakdown = computeCategoryBreakdown(transactions, categories, 'INCOME');
    expect(breakdown.map((b) => b.categoryId)).toEqual(['cat-salary']);
    expect(breakdown[0].amount).toBe(5000);
    expect(breakdown[0].percentage).toBe(100);
  });
});

describe('dual savings rate and 4-slice cash flow breakdown', () => {
  it('computes both cash saved and real savings rate (with investments) cleanly', () => {
    // Income ₹1,00,000 = Living ₹50,000 + Debt ₹25,000 + Investment (Gold) ₹20,000 + Cash Saved ₹5,000
    const res = computeCashFlowBreakdown(100000, 50000, 20000, 25000);

    expect(res.totalOutflow).toBe(95000);
    expect(res.freeCashFlow).toBe(5000);
    expect(res.cashSavingsRate).toBeCloseTo(5, 5);
    expect(res.investmentRate).toBeCloseTo(20, 5);
    expect(res.realSavingsAmount).toBe(25000); // 20k gold + 5k cash left
    expect(res.realSavingsRate).toBeCloseTo(25, 5);
  });

  it('includes DEBT and INVESTMENT in computeCashFlowSummary free cash and real savings', () => {
    const mixed: Transaction[] = [
      { id: 'i1', amount: 100000, type: 'INCOME', date: '2026-12-01T10:00:00Z', accountId: 'a1', householdId: 'h1' },
      { id: 'e1', amount: 50000, type: 'EXPENSE', date: '2026-12-05T10:00:00Z', accountId: 'a1', householdId: 'h1' },
      { id: 'd1', amount: 25000, type: 'DEBT', date: '2026-12-06T10:00:00Z', accountId: 'a1', householdId: 'h1' },
      { id: 'v1', amount: 20000, type: 'INVESTMENT', date: '2026-12-07T10:00:00Z', accountId: 'a1', householdId: 'h1' },
    ];
    const summary = computeCashFlowSummary(
      mixed,
      new Date('2026-12-01T00:00:00Z'),
      new Date('2026-12-31T23:59:59Z'),
    );

    expect(summary.totalOutflow).toBe(95000);
    expect(summary.freeCashFlow).toBe(5000);
    expect(summary.netCashFlow).toBe(5000);
    expect(summary.cashSavingsRate).toBeCloseTo(5, 5);
    expect(summary.investmentRate).toBeCloseTo(20, 5);
    expect(summary.realSavingsRate).toBeCloseTo(25, 5);
    expect(summary.savingsRate).toBeCloseTo(25, 5);
  });

  it('tracks piggy bank net flow inside cash saved without double-counting', () => {
    const txs: Transaction[] = [
      { id: 'i1', amount: 100000, type: 'INCOME', date: '2026-12-01T10:00:00Z', accountId: 'bank', householdId: 'h1' },
      { id: 'e1', amount: 50000, type: 'EXPENSE', date: '2026-12-02T10:00:00Z', accountId: 'bank', householdId: 'h1' },
      { id: 'd1', amount: 25000, type: 'DEBT', date: '2026-12-03T10:00:00Z', accountId: 'bank', householdId: 'h1' },
      { id: 'v1', amount: 15000, type: 'INVESTMENT', date: '2026-12-04T10:00:00Z', accountId: 'bank', householdId: 'h1' },
      // Transfer ₹6,000 into piggy bank, spend ₹0 from it
      { id: 't1', amount: 6000, type: 'TRANSFER', date: '2026-12-05T10:00:00Z', accountId: 'bank', transferAccountId: 'piggy', householdId: 'h1' },
      // Unrelated transfer ignored
      { id: 't2', amount: 2000, type: 'TRANSFER', date: '2026-12-06T10:00:00Z', accountId: 'bank', transferAccountId: 'other', householdId: 'h1' },
    ];

    const summary = computeCashFlowSummary(
      txs,
      new Date('2026-12-01T00:00:00Z'),
      new Date('2026-12-31T23:59:59Z'),
    );
    const piggySaved = computePiggyNetFlow(txs, 'piggy');

    expect(piggySaved).toBe(6000);
    expect(summary.freeCashFlow).toBe(10000); // 6k piggy + 4k free cash
    expect(summary.freeCashFlow - piggySaved).toBe(4000);
    expect(summary.realSavingsRate).toBeCloseTo(25, 5); // 15k gold + 10k cash (zero double-counting)
  });

  it('tracks Bank -> Credit Card transfers as card debt cleared without double-counting outflow', () => {
    const txs: Transaction[] = [
      { id: 'i1', amount: 100000, type: 'INCOME', date: '2026-12-01T10:00:00Z', accountId: 'bank-1', householdId: 'h1' },
      // Spend ₹15,000 on credit card
      { id: 'e1', amount: 15000, type: 'EXPENSE', date: '2026-12-05T10:00:00Z', accountId: 'cc-1', householdId: 'h1' },
      // Transfer ₹15,000 from bank to credit card (bill payment / debt clearing)
      { id: 'p1', amount: 15000, type: 'TRANSFER', date: '2026-12-15T10:00:00Z', accountId: 'bank-1', transferAccountId: 'cc-1', householdId: 'h1' },
      // Transfer ₹5,000 from bank to another bank (internal transfer)
      { id: 't1', amount: 5000, type: 'TRANSFER', date: '2026-12-16T10:00:00Z', accountId: 'bank-1', transferAccountId: 'bank-2', householdId: 'h1' },
    ];
    const cardIds = new Set(['cc-1']);

    expect(isCreditCardPayment(txs[2], cardIds)).toBe(true);
    expect(isCreditCardPayment(txs[3], cardIds)).toBe(false);
    expect(isCreditCardPayment(txs[1], cardIds)).toBe(false);
    expect(computeCreditCardPayments(txs, cardIds)).toBe(15000);

    const summary = computeCashFlowSummary(
      txs,
      new Date('2026-12-01T00:00:00Z'),
      new Date('2026-12-31T23:59:59Z'),
      cardIds,
    );

    expect(summary.totalExpense).toBe(15000);
    expect(summary.totalDebt).toBe(0);
    expect(summary.creditCardPayments).toBe(15000);
    // Outflow stays ₹15,000 (card spend counted once; bill payment not double-counted)
    expect(summary.totalOutflow).toBe(15000);
    expect(summary.freeCashFlow).toBe(85000);
    expect(summary.realSavingsRate).toBeCloseTo(85, 5);
  });
});
