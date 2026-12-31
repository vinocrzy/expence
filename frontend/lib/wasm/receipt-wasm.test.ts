import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Category } from '../db-types';
import { instantiatePantryWasm, type PantryWasmExports } from './pantry-wasm';
import { buildSplitsFromReceiptItems, parseReceiptTextWasm } from './receipt-wasm';
import {
  instantiateSmartAddWasm,
  parseTransactionSmartSync,
  type SmartAddWasmExports,
} from './smart-add-wasm';

const pantryWasmPath = path.resolve(__dirname, '../../public/wasm/pantry.wasm');
const smartAddWasmPath = path.resolve(__dirname, '../../public/wasm/smart_add.wasm');
const hasBothWasm = fs.existsSync(pantryWasmPath) && fs.existsSync(smartAddWasmPath);

const loadPantry = (): PantryWasmExports =>
  instantiatePantryWasm(new Uint8Array(fs.readFileSync(pantryWasmPath)));

const loadSmartAdd = (): SmartAddWasmExports =>
  instantiateSmartAddWasm(new Uint8Array(fs.readFileSync(smartAddWasmPath)));

const categoriesWithSubs: Category[] = [
  {
    id: 'cat-groceries',
    name: 'Groceries',
    type: 'EXPENSE',
    householdId: 'h1',
    subCategories: [
      { id: 'sub-fruits', name: 'Fruits' },
      { id: 'sub-veg', name: 'Vegetables' },
      { id: 'sub-nonveg', name: 'Non-Veg' },
      { id: 'sub-dairy', name: 'Dairy' },
    ],
  },
  { id: 'cat-dining', name: 'Food & Dining', type: 'EXPENSE', householdId: 'h1' },
];

const singleGroceriesCategory: Category[] = [
  { id: 'cat-groceries', name: 'Groceries', type: 'EXPENSE', householdId: 'h1' },
];

describe('receipt-wasm split-aware bill import', () => {
  const userBill =
    'Zepto: 3 pcs Banna rs.40, 1 pc Mushroom rs.60, 1 kg Chicken rs.300, 1 kg Tomato rs.50 total rs.450';

  it.skipIf(!hasBothWasm)(
    'parses store, inline total, typo item, and all 4 split rows with Blood Wasm',
    async () => {
      const pantryWasm = loadPantry();
      const smartAddWasm = loadSmartAdd();

      const receipt = await parseReceiptTextWasm(userBill, { pantryWasm, smartAddWasm });

      expect(receipt.engine).toBe('wasm');
      expect(receipt.storeName).toBe('Zepto');
      expect(receipt.totalAmount).toBe(450);
      expect(receipt.items).toHaveLength(4);

      expect(receipt.items.map((i) => ({
        name: i.canonicalName,
        qty: i.quantity,
        unit: i.baseUnit,
        price: i.price,
      }))).toEqual([
        { name: 'Banana', qty: 3, unit: 'pcs', price: 40 },
        { name: 'Mushroom', qty: 1, unit: 'pcs', price: 60 },
        { name: 'Chicken', qty: 1000, unit: 'g', price: 300 },
        { name: 'Tomato', qty: 1000, unit: 'g', price: 50 },
      ]);

      const splits = buildSplitsFromReceiptItems(receipt, categoriesWithSubs, 'Groceries');
      expect(splits).toEqual([
        { amount: 40, categoryName: 'Groceries', subCategoryName: 'Fruits', note: '3 pcs Banana' },
        { amount: 60, categoryName: 'Groceries', subCategoryName: 'Vegetables', note: '1 pc Mushroom' },
        { amount: 300, categoryName: 'Groceries', subCategoryName: 'Non-Veg', note: '1 kg Chicken' },
        { amount: 50, categoryName: 'Groceries', subCategoryName: 'Vegetables', note: '1 kg Tomato' },
      ]);

      const singleCatSplits = buildSplitsFromReceiptItems(
        receipt,
        singleGroceriesCategory,
        'Groceries',
      );
      expect(singleCatSplits?.map((s) => ({ amount: s.amount, cat: s.categoryName }))).toEqual([
        { amount: 40, cat: 'Groceries' },
        { amount: 60, cat: 'Groceries' },
        { amount: 300, cat: 'Groceries' },
        { amount: 50, cat: 'Groceries' },
      ]);
    },
  );

  it('adds a remainder split line when bill total exceeds item prices and skips subtotal', async () => {
    const text = 'Zepto\n2kg Onion ₹80\n1L Milk ₹54\nSub total ₹134\nDelivery fee ₹25\nTotal ₹159';
    const receipt = await parseReceiptTextWasm(text, { pantryWasm: null, smartAddWasm: null });

    expect(receipt.totalAmount).toBe(159);
    expect(receipt.items.map((i) => i.canonicalName)).toEqual(['Onion', 'Milk']);

    const splits = buildSplitsFromReceiptItems(receipt, categoriesWithSubs, 'Groceries');
    expect(splits).toEqual([
      { amount: 80, categoryName: 'Groceries', subCategoryName: 'Vegetables', note: '2 kg Onion' },
      { amount: 54, categoryName: 'Groceries', subCategoryName: 'Dairy', note: '1 L Milk' },
      { amount: 25, categoryName: 'Groceries', note: 'Fees / charges / other' },
    ]);
  });

  it('keeps single-item or unpriced bills as single transactions', async () => {
    const single = await parseReceiptTextWasm('Zepto: 1L milk rs.54 total rs.54', {
      pantryWasm: null,
      smartAddWasm: null,
    });
    expect(buildSplitsFromReceiptItems(single, categoriesWithSubs, 'Groceries')).toBeUndefined();

    const unpriced = await parseReceiptTextWasm('Zepto: onion, tomato, milk total rs.200', {
      pantryWasm: null,
      smartAddWasm: null,
    });
    expect(buildSplitsFromReceiptItems(unpriced, categoriesWithSubs, 'Groceries')).toBeUndefined();
  });

  it('preserves trailing inline total item inside smart-add parseSplits', () => {
    const res = parseTransactionSmartSync(
      '500 total, 200 food, 300 fuel',
      { categories: ['Food & Dining', 'Transport'], accounts: [] },
      null,
    );
    expect(res?.isSplit).toBe(true);
    expect(res?.splits?.length).toBe(2);

    const inlineTotalRes = parseTransactionSmartSync(
      '200 food, 300 fuel total 500',
      { categories: ['Food & Dining', 'Transport'], accounts: [] },
      null,
    );
    expect(inlineTotalRes?.amount).toBe(500);
    expect(inlineTotalRes?.isSplit).toBe(true);
    expect(inlineTotalRes?.splits?.map((s) => s.amount)).toEqual([200, 300]);
  });
});
