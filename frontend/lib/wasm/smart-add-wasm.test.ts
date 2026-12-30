import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  instantiateSmartAddWasm,
  parseTransactionSmartSync,
  suggestCategoryLocal,
  type SmartAddWasmExports,
} from './smart-add-wasm';

const wasmPath = path.resolve(__dirname, '../../public/wasm/smart_add.wasm');
const hasWasm = fs.existsSync(wasmPath);

function loadSmartAdd(): SmartAddWasmExports {
  return instantiateSmartAddWasm(new Uint8Array(fs.readFileSync(wasmPath)));
}

const categories = ['Groceries', 'Food & Dining', 'Transport', 'Utilities', 'Salary', 'Investments', 'Loans'];
const accounts = ['HDFC Savings', 'ICICI Credit Card', 'Cash Wallet'];
const refDate = new Date(2026, 11, 30); // 2026-12-30

describe('smart-add-wasm parity & parsing', () => {
  const cases = [
    {
      label: 'Zepto grocery expense with quantities and account',
      input: 'Spent 450 at Zepto on 1L milk, 12 eggs, and 1kg onion via HDFC yesterday',
      expectedAmount: 450,
      expectedType: 'EXPENSE',
      expectedDate: '2026-12-29',
      expectedCategory: 'Groceries',
      expectedAccount: 'HDFC Savings',
    },
    {
      label: 'Formatted INR bill with decimals',
      input: 'Paid Rs. 1,250.50 for electricity bill via ICICI',
      expectedAmount: 1250.5,
      expectedType: 'EXPENSE',
      expectedCategory: 'Utilities',
      expectedAccount: 'ICICI Credit Card',
    },
    {
      label: 'Income with k suffix',
      input: 'Received salary 50k today',
      expectedAmount: 50000,
      expectedType: 'INCOME',
      expectedDate: '2026-12-30',
      expectedCategory: 'Salary',
    },
    {
      label: 'Investment detection',
      input: 'Invested 10000 in mutual fund SIP on 12 Dec',
      expectedAmount: 10000,
      expectedType: 'INVESTMENT',
      expectedDate: '2026-12-12',
      expectedCategory: 'Investments',
    },
    {
      label: 'Transfer between accounts',
      input: 'Transferred 5000 from HDFC to Cash Wallet',
      expectedAmount: 5000,
      expectedType: 'TRANSFER',
      expectedAccount: 'HDFC Savings',
      expectedTransferTo: 'Cash Wallet',
    },
    {
      label: 'Typo fuzzy category matching',
      input: 'Paid 600 for grocries using cash',
      expectedAmount: 600,
      expectedType: 'EXPENSE',
      expectedCategory: 'Groceries',
      expectedAccount: 'Cash Wallet',
    },
  ];

  it('parses accurately with TS fallback', () => {
    for (const c of cases) {
      const res = parseTransactionSmartSync(c.input, { categories, accounts, referenceDate: refDate }, null);
      expect(res, c.label).not.toBeNull();
      expect(res?.source).toBe('TS');
      expect(res?.amount, `${c.label} amount`).toBe(c.expectedAmount);
      expect(res?.type, `${c.label} type`).toBe(c.expectedType);
      if (c.expectedDate) expect(res?.date, `${c.label} date`).toBe(c.expectedDate);
      if (c.expectedCategory) expect(res?.categoryName, `${c.label} category`).toBe(c.expectedCategory);
      if (c.expectedAccount) expect(res?.accountName, `${c.label} account`).toBe(c.expectedAccount);
      if (c.expectedTransferTo) expect(res?.transferAccountName, `${c.label} transferTo`).toBe(c.expectedTransferTo);
    }
  });

  it('extracts splits and pantry items locally', () => {
    const splitRes = parseTransactionSmartSync(
      '500 total, 200 food, 300 fuel',
      { categories, accounts, referenceDate: refDate },
      null,
    );
    expect(splitRes?.amount).toBe(500);
    expect(splitRes?.isSplit).toBe(true);
    expect(splitRes?.splits?.length).toBe(2);

    const pantryRes = parseTransactionSmartSync(
      'Spent 450 at Zepto on 1L milk, 12 eggs, and 1kg onion',
      { categories, accounts, referenceDate: refDate },
      null,
    );
    expect(pantryRes?.pantryItems?.length).toBeGreaterThanOrEqual(3);
  });

  it('infers category from recent transactions when keywords miss', () => {
    const res = parseTransactionSmartSync(
      'Spent 680 at Thalappakatti',
      {
        categories,
        accounts,
        referenceDate: refDate,
        recentTransactions: [
          { description: 'Dindigul Thalappakatti dinner', categoryName: 'Food & Dining', accountName: 'HDFC Savings' },
        ],
      },
      null,
    );
    expect(res?.categoryName).toBe('Food & Dining');
    expect(res?.accountName).toBe('HDFC Savings');
  });

  it.skipIf(!hasWasm)('matches TS fallback parity with compiled smart_add.wasm', () => {
    const wasm = loadSmartAdd();
    for (const c of cases) {
      const wasmRes = parseTransactionSmartSync(c.input, { categories, accounts, referenceDate: refDate }, wasm);
      const tsRes = parseTransactionSmartSync(c.input, { categories, accounts, referenceDate: refDate }, null);
      expect(wasmRes?.source).toBe('WASM');
      expect(wasmRes?.amount, `${c.label} wasm amount`).toBe(tsRes?.amount);
      expect(wasmRes?.type, `${c.label} wasm type`).toBe(tsRes?.type);
      expect(wasmRes?.date, `${c.label} wasm date`).toBe(tsRes?.date);
      expect(wasmRes?.categoryName, `${c.label} wasm category`).toBe(tsRes?.categoryName);
      expect(wasmRes?.accountName, `${c.label} wasm account`).toBe(tsRes?.accountName);
      expect(wasmRes?.transferAccountName, `${c.label} wasm transferTo`).toBe(tsRes?.transferAccountName);
    }

    expect(suggestCategoryLocal('Uber ride to office', categories, wasm)).toBe('Transport');
    expect(suggestCategoryLocal('Netflix monthly', categories, wasm)).toBeNull();
  });
});
