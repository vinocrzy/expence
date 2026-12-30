/**
 * pantry-budget-bridge.ts
 *
 * Cross-feature Blood Wasm bridge connecting Pantry unit-price inflation trends
 * (`pn_price_change_bps`) to Smart Budget dynamic essential range suggestions.
 *
 * Pure and SSR-safe — preserves `householdId` on every input and suggestion.
 */

import type {
  Budget,
  PantryCategory,
  PantryItem,
  PantryLedgerEntry,
  SmartBudgetItem,
} from '../db-types';
import { computeItemPriceHistory } from '../pantry-insights';
import type { PantryWasmExports } from './pantry-wasm';

export interface BudgetInflationSuggestion {
  householdId: string;
  budgetId: string;
  smartItemId: string;
  smartItemName: string;
  pantryCategory: PantryCategory;
  /** Weighted average price change across tracked items in basis points (e.g. 1250 = +12.5%) */
  inflationBps: number;
  inflationPct: number;
  currentMaxAmount: number;
  suggestedMaxAmount: number;
  sampleItemCount: number;
  engine: 'wasm' | 'ts-fallback';
}

const PANTRY_CATEGORY_KEYWORDS: Record<PantryCategory, string[]> = {
  GROCERIES: ['grocery', 'groceries', 'kirana', 'ration', 'staple', 'supermarket'],
  VEGETABLES: ['veg', 'vegetable', 'vegetables', 'veggies', 'sabzi'],
  FRUITS: ['fruit', 'fruits'],
  NON_VEG: ['non-veg', 'nonveg', 'meat', 'chicken', 'fish', 'mutton', 'egg'],
  DAIRY: ['dairy', 'milk', 'bakery', 'bread'],
  ESSENTIALS: ['essential', 'essentials', 'household', 'cleaning'],
};

function matchPantryCategory(item: SmartBudgetItem): PantryCategory | null {
  const hay = `${item.name} ${(item.matchKeywords ?? []).join(' ')}`.toLowerCase();
  for (const [cat, words] of Object.entries(PANTRY_CATEGORY_KEYWORDS) as Array<
    [PantryCategory, string[]]
  >) {
    if (words.some((w) => hay.includes(w))) return cat;
  }
  return null;
}

/**
 * Computes inflation-adjusted upper bounds for Smart Budget variable essentials
 * using Pantry purchase history and Blood Wasm `pn_price_change_bps`.
 * Only emits suggestions when inflation >= `minInflationPct` (default 5%).
 */
export function suggestBudgetAdjustmentsFromPantry(
  budget: Budget,
  pantryItems: PantryItem[],
  ledger: PantryLedgerEntry[],
  options: { minInflationPct?: number } = {},
  pantryWasm?: PantryWasmExports | null,
): BudgetInflationSuggestion[] {
  const minBps = Math.round((options.minInflationPct ?? 5) * 100);
  const smartItems = budget.smartItems ?? [];
  if (smartItems.length === 0 || pantryItems.length === 0 || ledger.length === 0) {
    return [];
  }

  // Group item-level price change bps by PantryCategory
  const byCategory = new Map<PantryCategory, number[]>();
  for (const pItem of pantryItems) {
    const history = computeItemPriceHistory(pItem, ledger);
    if (history.points.length < 2) continue;
    const earliest = history.points[0].normalizedPrice;
    const latest = history.points[history.points.length - 1].normalizedPrice;
    if (!(earliest > 0) || !(latest > 0)) continue;

    const bps = pantryWasm
      ? Number(
          pantryWasm.pn_price_change_bps(
            BigInt(Math.round(earliest * 100)),
            BigInt(Math.round(latest * 100)),
          ),
        )
      : Math.round(((latest - earliest) / earliest) * 10000);

    const list = byCategory.get(pItem.pantryCategory) ?? [];
    list.push(bps);
    byCategory.set(pItem.pantryCategory, list);
  }

  const suggestions: BudgetInflationSuggestion[] = [];
  for (const smartItem of smartItems) {
    if (smartItem.bucket !== 'VARIABLE') continue;
    const cat = matchPantryCategory(smartItem);
    if (!cat) continue;
    const samples = byCategory.get(cat);
    if (!samples || samples.length === 0) continue;

    const avgBps = Math.round(samples.reduce((a, b) => a + b, 0) / samples.length);
    if (avgBps < minBps) continue;

    const currentMax =
      smartItem.amountMode === 'RANGE'
        ? smartItem.maxAmount ?? smartItem.amount
        : smartItem.amount;
    if (!(currentMax > 0)) continue;

    const suggestedMax = Math.round((currentMax * (10000 + avgBps)) / 10000);
    if (suggestedMax <= currentMax) continue;

    suggestions.push({
      householdId: budget.householdId,
      budgetId: budget.id,
      smartItemId: smartItem.id,
      smartItemName: smartItem.name,
      pantryCategory: cat,
      inflationBps: avgBps,
      inflationPct: avgBps / 100,
      currentMaxAmount: currentMax,
      suggestedMaxAmount: suggestedMax,
      sampleItemCount: samples.length,
      engine: pantryWasm ? 'wasm' : 'ts-fallback',
    });
  }

  return suggestions.sort((a, b) => b.inflationBps - a.inflationBps);
}
