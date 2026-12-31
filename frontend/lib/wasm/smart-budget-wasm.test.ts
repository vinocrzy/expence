import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Budget, Category } from '../db-types';
import {
  buildSmartTemplates,
  calculateSmartBudgetSnapshot,
  getEffectiveOccurrenceAmount,
  getExpectedReserveBalance,
  getIncomeMonthlyEquivalent,
  getMonthlyReserve,
  syncSmartBudgetTotals,
} from '../smart-budget-engine';
import {
  encodeBudgetItems,
  encodeIncomeSources,
  INCOME_INPUT_STRIDE,
  ITEM_INPUT_STRIDE,
  packBudgetForWasm,
} from './smart-budget-codec';
import {
  computeSmartBudgetForecastWasm,
  effectiveOccurrenceWasm,
  expectedReserveSavedWasm,
  incomeMonthlyEquivWasm,
  instantiateSmartBudgetWasm,
  monthlyReserveWasm,
  type SmartBudgetWasmExports,
} from './smart-budget-wasm';

const sampleCategories: Category[] = [
  {
    id: 'cat-groceries',
    name: 'Groceries',
    type: 'EXPENSE',
    householdId: 'h1',
    subCategories: [
      { id: 'sub-veg', name: 'Vegetables' },
      { id: 'sub-fruits', name: 'Fruits' },
      { id: 'sub-nonveg', name: 'Non-Veg' },
    ],
  },
  { id: 'cat-utilities', name: 'Utilities', type: 'EXPENSE', householdId: 'h1' },
  { id: 'cat-insurance', name: 'Insurance', type: 'EXPENSE', householdId: 'h1' },
  { id: 'cat-salary', name: 'Salary', type: 'INCOME', householdId: 'h1' },
];

const createScenarioBudget = (refDate = new Date('2026-12-15')): Budget => {
  const tpl = buildSmartTemplates(sampleCategories, refDate).find(
    (t) => t.id === 'salaried-freelance-household',
  )!;
  return {
    id: 'b-smart-1',
    name: 'My Smart Household Plan',
    budgetMode: 'RECURRING',
    budgetStrategy: 'SMART',
    status: 'ACTIVE',
    householdId: 'h1',
    smartIncomeSources: tpl.incomeSources,
    smartItems: tpl.items,
    smartSettings: tpl.settings,
    ...syncSmartBudgetTotals(tpl.items),
  };
};

const wasmPath = path.resolve(__dirname, '../../public/wasm/smart_budget.wasm');
const hasWasmArtifact = fs.existsSync(wasmPath);

function loadLocalWasm(): SmartBudgetWasmExports {
  const buf = fs.readFileSync(wasmPath);
  return instantiateSmartBudgetWasm(new Uint8Array(buf));
}

describe('smart-budget-codec', () => {
  it('packs income sources and budget items with exact aligned strides and preserves householdId', () => {
    const budget = createScenarioBudget();
    const env = packBudgetForWasm(budget);

    expect(env.householdId).toBe('h1');
    expect(env.budgetId).toBe('b-smart-1');
    expect(env.incomes.byteLength).toBe(env.incomeCount * INCOME_INPUT_STRIDE);
    expect(env.items.byteLength).toBe(env.itemCount * ITEM_INPUT_STRIDE);
    expect(encodeIncomeSources([]).byteLength).toBe(0);
    expect(encodeBudgetItems([]).byteLength).toBe(0);
  });

  it('ts-fallback matches calculateSmartBudgetSnapshot totals and preserves householdId', () => {
    const refDate = new Date('2026-12-15');
    const budget = createScenarioBudget(refDate);
    const snap = calculateSmartBudgetSnapshot(budget, [], sampleCategories, refDate);
    const res = computeSmartBudgetForecastWasm(budget, refDate, 12, undefined, null);

    expect(res.engine).toBe('ts-fallback');
    expect(res.householdId).toBe('h1');
    expect(res.summary.expectedIncomeTotal).toBe(snap.expectedIncomeTotal);
    expect(res.summary.guaranteedIncomeTotal).toBe(snap.guaranteedIncomeTotal);
    expect(res.summary.variableIncomeTotal).toBe(snap.variableIncomeTotal);
    expect(res.summary.fixedTotal).toBe(snap.fixedTotal + snap.debtTotal);
    expect(res.summary.variableTotal).toBe(snap.variableTotal);
    expect(res.summary.sinkingReserveTotal).toBe(snap.sinkingReserveTotal);
    expect(res.summary.monthlyPlannedOutflow).toBe(snap.livingExpenseOutflow + snap.debtTotal);
    expect(res.summary.projectedSurplusFull).toBe(snap.projectedRealSavingsFull);
    expect(res.summary.projectedSurplusBaseOnly).toBe(snap.projectedRealSavingsBaseOnly);
    expect(res.forecast).toHaveLength(12);
  });
});

describe.skipIf(!hasWasmArtifact)('smart-budget Blood Wasm shadow parity', () => {
  it('matches scalar TS helpers for every income & item in the user scenario', () => {
    const wasm = loadLocalWasm();
    const refDate = new Date('2026-12-15');
    const budget = createScenarioBudget(refDate);

    for (const src of budget.smartIncomeSources ?? []) {
      expect(incomeMonthlyEquivWasm(src, wasm)).toBe(getIncomeMonthlyEquivalent(src));
    }

    for (const item of budget.smartItems ?? []) {
      for (const strategy of ['CONSERVATIVE', 'AVERAGE', 'MINIMUM'] as const) {
        expect(effectiveOccurrenceWasm(item, strategy, wasm)).toBe(
          getEffectiveOccurrenceAmount(item, strategy),
        );
        expect(monthlyReserveWasm(item, strategy, wasm)).toBe(
          getMonthlyReserve(item, strategy),
        );
        expect(expectedReserveSavedWasm(item, '2026-12', strategy, wasm)).toBe(
          getExpectedReserveBalance(item, '2026-12', strategy).expectedSaved,
        );
      }
    }
  });

  it('matches full Smart Budget snapshot summary and 12-month forecast', () => {
    const wasm = loadLocalWasm();
    const refDate = new Date('2026-12-15');
    const budget = createScenarioBudget(refDate);
    const snap = calculateSmartBudgetSnapshot(budget, [], sampleCategories, refDate);
    const res = computeSmartBudgetForecastWasm(budget, refDate, 12, undefined, wasm);

    expect(res.engine).toBe('wasm');
    expect(res.householdId).toBe('h1');
    expect(res.summary.expectedIncomeTotal).toBe(snap.expectedIncomeTotal);
    expect(res.summary.guaranteedIncomeTotal).toBe(snap.guaranteedIncomeTotal);
    expect(res.summary.variableIncomeTotal).toBe(snap.variableIncomeTotal);
    expect(res.summary.fixedTotal).toBe(snap.fixedTotal + snap.debtTotal);
    expect(res.summary.variableTotal).toBe(snap.variableTotal);
    expect(res.summary.sinkingReserveTotal).toBe(snap.sinkingReserveTotal);
    expect(res.summary.monthlyPlannedOutflow).toBe(snap.livingExpenseOutflow + snap.debtTotal);
    expect(res.summary.projectedSurplusFull).toBe(snap.projectedRealSavingsFull);
    expect(res.summary.projectedSurplusBaseOnly).toBe(snap.projectedRealSavingsBaseOnly);
    expect(res.forecast).toHaveLength(12);
    expect(res.forecast[0].yearMonth).toBe('2026-12');
    expect(res.forecast[1].yearMonth).toBe('2027-01');
  });
});
