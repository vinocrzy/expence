import { describe, it, expect } from 'vitest';
import {
  buildShoppingList,
  computeItemPriceHistory,
  computePantrySpendSummary,
  formatShoppingListText,
  formatUnitPriceLabel,
  getCheckInCandidates,
} from './pantry-insights';
import type { PantryItem, PantryLedgerEntry } from './db-types';

const now = new Date(2026, 11, 30); // Dec 30, 2026

const makeItem = (overrides: Partial<PantryItem>): PantryItem => ({
  id: 'item-1',
  docType: 'ITEM',
  householdId: 'hh1',
  canonicalName: 'Onion',
  aliases: ['Onion'],
  pantryCategory: 'VEGETABLES',
  status: 'IN_STOCK',
  quantity: 1000,
  baseUnit: 'g',
  defaultShelfLifeDays: 10,
  isStaple: true,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
  ...overrides,
});

const makeLedger = (overrides: Partial<PantryLedgerEntry>): PantryLedgerEntry => ({
  id: 'l-1',
  docType: 'LEDGER',
  householdId: 'hh1',
  pantryItemId: 'item-1',
  source: 'AUTO_TX',
  eventType: 'PURCHASE',
  date: '2026-12-01',
  createdAt: '2026-12-01T00:00:00Z',
  ...overrides,
});

describe('getCheckInCandidates', () => {
  it('returns aging IN_STOCK items and respects recent check-in snooze', () => {
    const items = [
      makeItem({ id: 'chicken', canonicalName: 'Chicken', pantryCategory: 'NON_VEG', defaultShelfLifeDays: 3, lastPurchasedDate: '2026-12-26' }),
      makeItem({ id: 'milk', canonicalName: 'Milk', pantryCategory: 'DAIRY', defaultShelfLifeDays: 2, lastPurchasedDate: '2026-12-28', lastCheckedDate: '2026-12-30' }),
      makeItem({ id: 'rice', canonicalName: 'Rice', pantryCategory: 'GROCERIES', defaultShelfLifeDays: 45, lastPurchasedDate: '2026-12-28' }),
    ];

    const res = getCheckInCandidates(items, now);
    expect(res.map((r) => r.item.id)).toEqual(['chicken']);
    expect(res[0].state).toBe('LIKELY_OUT');
  });
});

describe('buildShoppingList', () => {
  it('prioritizes OUT > LOW > OVERDUE staples and sums estimated cost', () => {
    const items = [
      makeItem({ id: 'a', canonicalName: 'Milk', pantryCategory: 'DAIRY', status: 'OUT', lastTotalPrice: 60 }),
      makeItem({ id: 'b', canonicalName: 'Onion', pantryCategory: 'VEGETABLES', status: 'LOW', lastTotalPrice: 40 }),
      makeItem({ id: 'c', canonicalName: 'Eggs', pantryCategory: 'NON_VEG', status: 'IN_STOCK', isStaple: true, avgReorderDays: 7, lastPurchasedDate: '2026-12-20', lastTotalPrice: 90 }),
      makeItem({ id: 'd', canonicalName: 'Rice', pantryCategory: 'GROCERIES', status: 'IN_STOCK', isStaple: true, defaultShelfLifeDays: 45, lastPurchasedDate: '2026-12-25', lastTotalPrice: 350 }),
    ];

    const list = buildShoppingList(items, now);
    expect(list.items.map((x) => x.item.canonicalName)).toEqual(['Milk', 'Onion', 'Eggs']);
    expect(list.outCount).toBe(1);
    expect(list.lowCount).toBe(1);
    expect(list.overdueCount).toBe(1);
    expect(list.estimatedTotal).toBe(190);

    const text = formatShoppingListText(list.items);
    expect(text).toContain('Milk');
    expect(text).toContain('Onion');
  });
});

describe('computeItemPriceHistory', () => {
  it('normalizes g/ml unit prices and computes inflation %', () => {
    const onion = makeItem({ id: 'onion', canonicalName: 'Onion', baseUnit: 'g' });
    const ledger = [
      makeLedger({ id: '1', pantryItemId: 'onion', date: '2026-11-01', quantityDelta: 1000, totalPrice: 40, unitPrice: 0.04, baseUnit: 'g' }),
      makeLedger({ id: '2', pantryItemId: 'onion', date: '2026-11-20', quantityDelta: 2000, totalPrice: 100, unitPrice: 0.05, baseUnit: 'g' }),
      makeLedger({ id: '3', pantryItemId: 'onion', date: '2026-12-15', quantityDelta: 1000, totalPrice: 60, unitPrice: 0.06, baseUnit: 'g' }),
    ];

    const history = computeItemPriceHistory(onion, ledger);
    expect(history.unitLabel).toBe('kg');
    expect(history.points.map((p) => p.normalizedPrice)).toEqual([40, 50, 60]);
    expect(history.totalSpent).toBe(200);
    expect(history.minPrice).toBe(40);
    expect(history.maxPrice).toBe(60);
    expect(history.changePercent).toBe(50);
    expect(formatUnitPriceLabel(0.06, 'g')).toBe('₹60/kg');

    const summary = computePantrySpendSummary([onion], ledger, 90, now);
    expect(summary.totalTrackedSpend).toBe(200);
    expect(summary.risingPrices).toHaveLength(1);
    expect(summary.risingPrices[0].item.canonicalName).toBe('Onion');
  });
});
