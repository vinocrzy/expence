import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { PantryItem } from '../db-types';
import { getFreshnessState } from '../pantry-parser';
import { getCheckInCandidates } from '../pantry-insights';
import {
  freshnessStateWasm,
  fuzzyMatchCatalogWasm,
  instantiatePantryWasm,
  parseQtyUnitWasm,
  rankCheckInItemsWasm,
  type PantryWasmExports,
} from './pantry-wasm';

const wasmPath = path.resolve(__dirname, '../../public/wasm/pantry.wasm');
const hasWasm = fs.existsSync(wasmPath);

function loadPantry(): PantryWasmExports {
  return instantiatePantryWasm(new Uint8Array(fs.readFileSync(wasmPath)));
}

const makeItem = (overrides: Partial<PantryItem>): PantryItem => ({
  id: 'p0',
  docType: 'ITEM',
  householdId: 'h1',
  canonicalName: 'Item',
  aliases: [],
  pantryCategory: 'GROCERIES',
  status: 'IN_STOCK',
  isStaple: true,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  ...overrides,
});

const sampleItems: PantryItem[] = [
  makeItem({
    id: 'p1',
    canonicalName: 'Milk',
    pantryCategory: 'DAIRY',
    baseUnit: 'ml',
    defaultShelfLifeDays: 10,
    lastPurchasedDate: '2026-12-22', // 8 days ago (ratio 0.8)
  }),
  makeItem({
    id: 'p2',
    canonicalName: 'Onion',
    pantryCategory: 'VEGETABLES',
    baseUnit: 'g',
    defaultShelfLifeDays: 10,
    lastPurchasedDate: '2026-12-18', // 12 days ago, snoozed
    lastCheckedDate: '2026-12-29',
  }),
  makeItem({
    id: 'p3',
    canonicalName: 'Tomato',
    pantryCategory: 'VEGETABLES',
    baseUnit: 'g',
    defaultShelfLifeDays: 10,
    lastPurchasedDate: '2026-12-19', // 11 days ago (ratio 1.1)
  }),
];

describe.skipIf(!hasWasm)('pantry Blood Wasm parity & fuzzy lab', () => {
  it('matches TS freshness state and check-in ranking while preserving householdId', () => {
    const wasm = loadPantry();
    const now = new Date('2026-12-30');

    for (const item of sampleItems) {
      expect(freshnessStateWasm(item, now, wasm)).toBe(getFreshnessState(item, now).state);
    }

    const tsRanked = getCheckInCandidates(sampleItems, now, 6).map((c) => c.item.id);
    const wasmRanked = rankCheckInItemsWasm(sampleItems, now, 6, wasm);
    expect(wasmRanked.engine).toBe('wasm');
    expect(wasmRanked.items.map((i) => i.id)).toEqual(tsRanked);
    expect(wasmRanked.items[0].householdId).toBe('h1');
  });

  it('recovers Indian grocery typos via offline Blood Wasm fuzzy search', () => {
    const wasm = loadPantry();
    expect(fuzzyMatchCatalogWasm('tamator', 2, wasm)?.item.canonicalName).toBe('Tomato');
    expect(fuzzyMatchCatalogWasm('chiken', 2, wasm)?.item.canonicalName).toBe('Chicken');
    expect(fuzzyMatchCatalogWasm('onoin', 2, wasm)?.item.canonicalName).toBe('Onion');
  });

  it('parses leading grocery quantities and units', () => {
    const wasm = loadPantry();
    expect(parseQtyUnitWasm('2kg onions', wasm)).toEqual({ quantity: 2000, baseUnit: 'g' });
    expect(parseQtyUnitWasm('half kg tamatar', wasm)).toEqual({ quantity: 500, baseUnit: 'g' });
    expect(parseQtyUnitWasm('1.5L milk', wasm)).toEqual({ quantity: 1500, baseUnit: 'ml' });
    expect(parseQtyUnitWasm('1 dozen eggs', wasm)).toEqual({ quantity: 12, baseUnit: 'pcs' });
  });
});
