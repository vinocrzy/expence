import { describe, expect, it } from 'vitest';
import {
  allocateRemainder,
  buildDefaultSplitDescription,
  computeSplitSummary,
  distributeEqually,
  getSplitCategoryLabel,
  getSplitPreviewLabel,
  mergeDuplicateSplits,
  normalizeSplits,
  suggestCategoryForSplitNote,
  transactionMatchesCategories,
  validateSplitPayload,
} from './split-utils';
import {
  calculateBudgetSpent,
  calculateEnvelopeState,
  getBudgetExpenses,
} from './budget-engine';
import {
  computeTally,
  summarizeTally,
  type DraftTransaction,
} from './daily-tally';
import type { Budget, Category, Transaction } from './db-types';

const categories: Category[] = [
  {
    id: 'cat-groceries',
    name: 'Groceries',
    type: 'EXPENSE',
    color: '#22c55e',
    householdId: 'h1',
    subCategories: [
      { id: 'sub-fruits', name: 'Fruits' },
      { id: 'sub-veg', name: 'Vegetables' },
      { id: 'sub-staples', name: 'Staples' },
    ],
  },
  { id: 'cat-household', name: 'Household', type: 'EXPENSE', color: '#3b82f6', householdId: 'h1' },
  { id: 'cat-dining', name: 'Dining', type: 'EXPENSE', color: '#f97316', householdId: 'h1' },
  { id: 'cat-fruits', name: 'Fruits', type: 'EXPENSE', color: '#eab308', householdId: 'h1' },
];

describe('split-utils math and validation', () => {
  it('handles floating point sums cleanly without false mismatch errors', () => {
    const summary = computeSplitSummary(100, [
      { id: '1', amount: 33.33, categoryId: 'cat-groceries' },
      { id: '2', amount: 33.33, categoryId: 'cat-household' },
      { id: '3', amount: 33.34, categoryId: 'cat-dining' },
    ]);
    expect(summary.isBalanced).toBe(true);
    expect(summary.remaining).toBe(0);
    expect(summary.isValid).toBe(true);
    expect(summary.errorMessage).toBeNull();
  });

  it('flags missing category, under-allocation, over-allocation, and invalid amounts', () => {
    expect(
      computeSplitSummary(1000, [
        { id: '1', amount: 600, categoryId: 'cat-groceries' },
        { id: '2', amount: 200, categoryId: 'cat-household' },
      ]).isUnderAllocated
    ).toBe(true);

    expect(
      computeSplitSummary(1000, [
        { id: '1', amount: 700, categoryId: 'cat-groceries' },
        { id: '2', amount: 400, categoryId: 'cat-household' },
      ]).isOverAllocated
    ).toBe(true);

    expect(
      computeSplitSummary(1000, [
        { id: '1', amount: 500, categoryId: 'cat-groceries' },
        { id: '2', amount: 500, categoryId: '' },
      ]).hasMissingCategory
    ).toBe(true);

    expect(
      validateSplitPayload(1000, [{ id: '1', amount: 1000, categoryId: 'cat-groceries' }]).valid
    ).toBe(false);
  });

  it('distributes equally with exact rounding remainder on last row', () => {
    const rows = [
      { id: '1', amount: 0, categoryId: 'cat-groceries' },
      { id: '2', amount: 0, categoryId: 'cat-household' },
      { id: '3', amount: 0, categoryId: 'cat-dining' },
    ];
    const distributed = distributeEqually(100, rows);
    expect(distributed.map((r) => r.amount)).toEqual([33.33, 33.33, 33.34]);
  });

  it('allocates remaining balance into a target row or new row', () => {
    const base = [
      { id: '1', amount: 320, categoryId: 'cat-fruits' },
      { id: '2', amount: 280, categoryId: 'cat-groceries' },
      { id: '3', amount: 0, categoryId: 'cat-household' },
    ];
    const filled = allocateRemainder(2450, base, '3');
    expect(filled[2].amount).toBe(1850);

    const appended = allocateRemainder(2450, base.slice(0, 2), undefined, 'cat-household');
    expect(appended).toHaveLength(3);
    expect(appended[2].amount).toBe(1850);
    expect(appended[2].categoryId).toBe('cat-household');
  });

  it('merges duplicate category+subCategory rows and combines notes', () => {
    const merged = mergeDuplicateSplits([
      { id: '1', amount: 120, categoryId: 'cat-groceries', subCategoryId: 'sub-fruits', note: 'Apples' },
      { id: '2', amount: 200, categoryId: 'cat-groceries', subCategoryId: 'sub-fruits', note: 'Mangoes' },
      { id: '3', amount: 400, categoryId: 'cat-household', note: 'Detergent' },
    ]);
    expect(merged).toHaveLength(2);
    expect(merged[0].amount).toBe(320);
    expect(merged[0].note).toBe('Apples, Mangoes');
  });

  it('normalizes splits before saving', () => {
    const cleaned = normalizeSplits([
      { id: '1', amount: 320.004, categoryId: 'cat-groceries', subCategoryId: '', note: '  Apples  ' },
    ]);
    expect(cleaned[0].amount).toBe(320);
    expect(cleaned[0].note).toBe('Apples');
    expect('subCategoryId' in cleaned[0]).toBe(false);
  });
});

describe('split-utils smart suggestions and labels', () => {
  it('suggests categories/sub-categories offline from names, history, and keywords', () => {
    // Sub-category direct name match
    expect(suggestCategoryForSplitNote('Fresh Fruits', categories)).toEqual({
      categoryId: 'cat-groceries',
      subCategoryId: 'sub-fruits',
      reason: 'name',
    });

    // Keyword match to household
    expect(suggestCategoryForSplitNote('Surf detergent soap', categories)).toEqual({
      categoryId: 'cat-household',
      reason: 'keyword',
    });

    // History match overrides generic keyword fallback
    const history: Transaction[] = [
      {
        id: 'h1',
        amount: 500,
        type: 'EXPENSE',
        date: '2026-12-01T00:00:00.000Z',
        accountId: 'acc-1',
        householdId: 'h1',
        isSplit: true,
        splits: [
          { id: 'hs1', amount: 250, categoryId: 'cat-dining', note: 'Protein Bar' },
          { id: 'hs2', amount: 250, categoryId: 'cat-household', note: 'Tissues' },
        ],
      },
    ];
    expect(suggestCategoryForSplitNote('Protein Bar', categories, history)).toEqual({
      categoryId: 'cat-dining',
      subCategoryId: undefined,
      reason: 'history',
    });
  });

  it('builds compact preview labels and default descriptions', () => {
    const splits = [
      { id: '1', amount: 320, categoryId: 'cat-groceries', subCategoryId: 'sub-fruits' },
      { id: '2', amount: 280, categoryId: 'cat-groceries', subCategoryId: 'sub-veg' },
      { id: '3', amount: 1450, categoryId: 'cat-groceries', subCategoryId: 'sub-staples' },
      { id: '4', amount: 400, categoryId: 'cat-household' },
    ];
    expect(getSplitCategoryLabel(splits[0], categories)).toBe('Groceries › Fruits');
    expect(getSplitPreviewLabel(splits, categories, 2)).toBe('Split · Fruits, Vegetables +2');
    expect(buildDefaultSplitDescription(splits, categories)).toBe('Fruits, Vegetables +2');
  });

  it('matches split transactions when filtering by category', () => {
    const supermarketTx: Transaction = {
      id: 'tx-sm',
      amount: 2450,
      type: 'EXPENSE',
      date: '2026-12-15T10:00:00.000Z',
      accountId: 'acc-1',
      householdId: 'h1',
      description: 'Supermarket',
      isSplit: true,
      splits: [
        { id: 's1', amount: 320, categoryId: 'cat-groceries', subCategoryId: 'sub-fruits' },
        { id: 's2', amount: 400, categoryId: 'cat-household' },
      ],
    };
    expect(transactionMatchesCategories(supermarketTx, ['cat-household'])).toBe(true);
    expect(transactionMatchesCategories(supermarketTx, ['cat-dining'])).toBe(false);
  });
});

describe('budget engine split awareness', () => {
  const supermarketTx: Transaction = {
    id: 'tx-super',
    amount: 2450,
    type: 'EXPENSE',
    date: '2026-12-15T10:00:00.000Z',
    accountId: 'acc-1',
    householdId: 'h1',
    description: 'Supermarket',
    isSplit: true,
    splits: [
      { id: 's1', amount: 320, categoryId: 'cat-groceries', subCategoryId: 'sub-fruits', note: 'Fruits' },
      { id: 's2', amount: 280, categoryId: 'cat-groceries', subCategoryId: 'sub-veg', note: 'Vegetables' },
      { id: 's3', amount: 1450, categoryId: 'cat-groceries', subCategoryId: 'sub-staples', note: 'Rice & Oil' },
      { id: 's4', amount: 400, categoryId: 'cat-household', note: 'Detergent' },
    ],
  };

  const budget: Budget = {
    id: 'b1',
    name: 'Monthly Home',
    budgetMode: 'RECURRING',
    totalBudget: 5000,
    budgetLimitConfig: [{ categoryId: 'cat-groceries', amount: 4000 }],
    envelopeConfig: [
      { categoryId: 'cat-groceries', allocated: 4000, rolloverEnabled: false, rolloverAmount: 0 },
      { categoryId: 'cat-household', allocated: 1000, rolloverEnabled: false, rolloverAmount: 0 },
    ],
    householdId: 'h1',
  };

  const start = new Date('2026-12-01T00:00:00.000Z');
  const end = new Date('2026-12-31T23:59:59.999Z');

  it('counts only the tracked split portion in calculateBudgetSpent', () => {
    const matched = getBudgetExpenses(budget, [supermarketTx], start, end);
    expect(matched).toHaveLength(1);
    expect(calculateBudgetSpent(budget, [supermarketTx], start, end)).toBe(2050);
  });

  it('routes split portions to their exact envelopes', () => {
    const envelopes = calculateEnvelopeState(budget, [supermarketTx], categories, start, end);
    const groceries = envelopes.find((e) => e.categoryId === 'cat-groceries');
    const household = envelopes.find((e) => e.categoryId === 'cat-household');
    expect(groceries?.spent).toBe(2050);
    expect(groceries?.available).toBe(1950);
    expect(household?.spent).toBe(400);
    expect(household?.available).toBe(600);
  });
});

describe('daily tally with split draft transactions', () => {
  it('reconciles a single split supermarket draft against closing balance accurately', () => {
    const accounts = [{ id: 'acc-hdfc', balance: 10000 }];
    const closingBalances = { 'acc-hdfc': 7550 };
    const drafts: DraftTransaction[] = [
      {
        id: 'd1',
        accountId: 'acc-hdfc',
        type: 'EXPENSE',
        amount: 2450,
        description: 'Supermarket',
        isSplit: true,
        splits: [
          { id: 's1', amount: 320, categoryId: 'cat-groceries', subCategoryId: 'sub-fruits', note: 'Fruits' },
          { id: 's2', amount: 280, categoryId: 'cat-groceries', subCategoryId: 'sub-veg', note: 'Vegetables' },
          { id: 's3', amount: 1450, categoryId: 'cat-groceries', subCategoryId: 'sub-staples', note: 'Groceries' },
          { id: 's4', amount: 400, categoryId: 'cat-household', note: 'Household' },
        ],
      },
    ];

    const tallies = computeTally(accounts, closingBalances, drafts);
    const summary = summarizeTally(tallies, drafts);

    expect(tallies[0].change).toBe(-2450);
    expect(tallies[0].logged).toBe(-2450);
    expect(tallies[0].remaining).toBe(0);
    expect(tallies[0].isTallied).toBe(true);
    expect(summary.allTallied).toBe(true);
    expect(summary.expensesLogged).toBe(2450);
    expect(summary.splitTxCount).toBe(1);
    expect(summary.splitItemCount).toBe(4);
  });
});
