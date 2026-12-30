import { describe, it, expect } from 'vitest';
import {
  classifyGroceryTransaction,
  formatPantryQuantity,
  getDaysSincePurchase,
  getFreshnessState,
  getQuickPickItems,
  parseGroceryDescription,
} from './pantry-parser';
import type { Category, Transaction } from './db-types';

const categories: Category[] = [
  {
    id: 'cat-groceries',
    name: 'Groceries',
    type: 'EXPENSE',
    householdId: 'hh1',
    subCategories: [
      { id: 'sub-veg', name: 'Vegetables' },
      { id: 'sub-fruits', name: 'Fruits' },
      { id: 'sub-nonveg', name: 'Non-Veg' },
    ],
  },
  {
    id: 'cat-dining',
    name: 'Dining Out',
    type: 'EXPENSE',
    householdId: 'hh1',
  },
  {
    id: 'cat-personal',
    name: 'Personal Care',
    type: 'EXPENSE',
    householdId: 'hh1',
  },
  {
    id: 'cat-transport',
    name: 'Transport',
    type: 'EXPENSE',
    householdId: 'hh1',
  },
];

const makeTx = (overrides: Partial<Transaction>): Transaction => ({
  id: 'tx-1',
  amount: 500,
  type: 'EXPENSE',
  description: '',
  date: '2026-12-28',
  categoryId: 'cat-groceries',
  accountId: 'acc-1',
  householdId: 'hh1',
  ...overrides,
});

describe('parseGroceryDescription', () => {
  it('extracts items, normalizes units, and resolves aliases', () => {
    const result = parseGroceryDescription('2kg onions, half kg tamatar, 1L milk, 1 dozen eggs');
    expect(result.needsReview).toBe(false);
    expect(result.items).toHaveLength(4);

    const byName = new Map(result.items.map((i) => [i.canonicalName, i]));
    expect(byName.get('Onion')).toMatchObject({
      pantryCategory: 'VEGETABLES',
      quantity: 2000,
      baseUnit: 'g',
    });
    expect(byName.get('Tomato')).toMatchObject({
      pantryCategory: 'VEGETABLES',
      quantity: 500,
      baseUnit: 'g',
    });
    expect(byName.get('Milk')).toMatchObject({
      pantryCategory: 'DAIRY',
      quantity: 1000,
      baseUnit: 'ml',
    });
    expect(byName.get('Eggs')).toMatchObject({
      pantryCategory: 'NON_VEG',
      quantity: 12,
      baseUnit: 'pcs',
    });
  });

  it('handles natural language preambles like Smart Add input', () => {
    const result = parseGroceryDescription('Spent 450 at Zepto on milk, eggs, and bread');
    expect(result.items.map((i) => i.canonicalName)).toEqual(['Milk', 'Eggs', 'Bread']);
    expect(result.needsReview).toBe(false);
  });

  it('handles space-separated catalog items without commas', () => {
    const result = parseGroceryDescription('onion tomato potato carrot');
    expect(result.items.map((i) => i.canonicalName)).toEqual([
      'Onion',
      'Tomato',
      'Potato',
      'Carrot',
    ]);
  });

  it('does not confuse coriander powder with coriander leaves', () => {
    const result = parseGroceryDescription('200g coriander powder, 1 bunch coriander leaves');
    const names = result.items.map((i) => i.canonicalName);
    expect(names).toContain('Coriander Powder');
    expect(names).toContain('Coriander Leaves');
  });

  it('flags vague descriptions for review instead of inventing fake items', () => {
    expect(parseGroceryDescription('Vegetables').needsReview).toBe(true);
    expect(parseGroceryDescription('Vegetables').items).toHaveLength(0);
    expect(parseGroceryDescription('BigBasket').items).toHaveLength(0);
    expect(parseGroceryDescription('BigBasket').needsReview).toBe(true);
  });

  it('keeps unknown custom items when an explicit quantity is provided', () => {
    const result = parseGroceryDescription('2 packs quinoa');
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      canonicalName: 'Quinoa',
      quantity: 2,
      baseUnit: 'pack',
      matchedCatalog: false,
    });
  });

  it('extracts inline rupee prices', () => {
    const result = parseGroceryDescription('onion 1kg ₹40, tomato 500g rs 25');
    expect(result.items[0].price).toBe(40);
    expect(result.items[1].price).toBe(25);
  });
});

describe('classifyGroceryTransaction', () => {
  it('ignores non-expense transactions', () => {
    const tx = makeTx({ type: 'INCOME', description: 'Milk refund' });
    expect(classifyGroceryTransaction(tx, categories)).toBeNull();
  });

  it('matches tracked category and extracts items', () => {
    const tx = makeTx({ description: '1kg chicken, 500g onion, 1kg tomato' });
    const res = classifyGroceryTransaction(tx, categories, {
      trackedCategoryIds: ['cat-groceries'],
    });
    expect(res).not.toBeNull();
    expect(res?.reason).toBe('TRACKED_CATEGORY');
    expect(res?.needsReview).toBe(false);
    expect(res?.parsedItems).toHaveLength(3);
  });

  it('auto-detects grocery category names when no explicit settings exist', () => {
    const tx = makeTx({ description: 'Vegetables', subCategoryId: 'sub-veg', amount: 300 });
    const res = classifyGroceryTransaction(tx, categories);
    expect(res).not.toBeNull();
    expect(res?.reason).toBe('CATEGORY_NAME');
    expect(res?.fallbackPantryCategory).toBe('VEGETABLES');
    expect(res?.needsReview).toBe(true);
  });

  it('handles split transactions without pulling non-grocery slices', () => {
    const tx = makeTx({
      description: 'DMart monthly run',
      amount: 1100,
      isSplit: true,
      splits: [
        { id: 'sp-1', amount: 800, categoryId: 'cat-groceries', note: '5kg rice, 2L cooking oil' },
        { id: 'sp-2', amount: 300, categoryId: 'cat-personal', note: 'face wash' },
      ],
    });
    const res = classifyGroceryTransaction(tx, categories);
    expect(res).not.toBeNull();
    expect(res?.pantryAmount).toBe(800);
    expect(res?.matchedSplitIds).toEqual(['sp-1']);
    expect(res?.parsedItems.map((i) => i.canonicalName)).toEqual(['Rice', 'Cooking Oil']);
  });

  it('rejects dining-out and cooked-food transactions mentioning raw ingredients', () => {
    const tx1 = makeTx({
      categoryId: 'cat-dining',
      description: 'Chicken biryani and egg roll',
    });
    expect(classifyGroceryTransaction(tx1, categories)).toBeNull();

    const tx2 = makeTx({
      categoryId: 'cat-transport',
      description: 'Chicken biryani dinner',
    });
    expect(classifyGroceryTransaction(tx2, categories)).toBeNull();
  });

  it('recognizes quick-commerce merchants even under generic category', () => {
    const tx = makeTx({
      categoryId: undefined,
      description: 'Zepto: 500ml milk, 1 dozen bananas',
      amount: 120,
    });
    const res = classifyGroceryTransaction(tx, categories);
    expect(res).not.toBeNull();
    expect(res?.reason).toBe('MERCHANT_KEYWORD');
    expect(res?.parsedItems.map((i) => i.canonicalName)).toEqual(['Milk', 'Banana']);
  });
});

describe('display and freshness helpers', () => {
  it('formats quantities nicely across units', () => {
    expect(formatPantryQuantity(1500, 'g')).toBe('1.5 kg');
    expect(formatPantryQuantity(500, 'g')).toBe('500 g');
    expect(formatPantryQuantity(1000, 'ml')).toBe('1 L');
    expect(formatPantryQuantity(250, 'ml')).toBe('250 ml');
    expect(formatPantryQuantity(12, 'pcs')).toBe('12 pcs');
    expect(formatPantryQuantity(1, 'pcs')).toBe('1 pc');
    expect(formatPantryQuantity(2, 'pack')).toBe('2 packs');
    expect(formatPantryQuantity(undefined, 'g')).toBe('');
  });

  it('computes freshness states relative to shelf life', () => {
    const now = new Date(2026, 11, 30); // Dec 30, 2026
    expect(getDaysSincePurchase('2026-12-27', now)).toBe(3);

    expect(
      getFreshnessState(
        { pantryCategory: 'NON_VEG', status: 'IN_STOCK', lastPurchasedDate: '2026-12-30', defaultShelfLifeDays: 3 },
        now,
      ).state,
    ).toBe('FRESH');

    expect(
      getFreshnessState(
        { pantryCategory: 'NON_VEG', status: 'IN_STOCK', lastPurchasedDate: '2026-12-28', defaultShelfLifeDays: 3 },
        now,
      ).state,
    ).toBe('CHECK_SOON');

    expect(
      getFreshnessState(
        { pantryCategory: 'NON_VEG', status: 'IN_STOCK', lastPurchasedDate: '2026-12-26', defaultShelfLifeDays: 3 },
        now,
      ).state,
    ).toBe('LIKELY_OUT');
  });

  it('returns quick-pick items filtered by category', () => {
    const picks = getQuickPickItems('VEGETABLES', [], 5);
    expect(picks.length).toBe(5);
    expect(picks.every((p) => p.pantryCategory === 'VEGETABLES')).toBe(true);
  });
});
