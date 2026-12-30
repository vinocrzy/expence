/**
 * pantry-wasm.ts
 *
 * Lazy WebAssembly loader, UTF-8 bridge, and SSR-safe adapter for the Blood
 * `pantry` kernel (`public/wasm/pantry.wasm`).
 *
 * `householdId` stays intact on every TypeScript/PouchDB object.
 */

import type { PantryBaseUnit, PantryItem, PantryStatus } from '../db-types';
import {
  getDaysSincePurchase,
  getFreshnessState,
  PANTRY_CATALOG,
  PANTRY_CATEGORY_META,
  type CatalogItem,
  type FreshnessState,
} from '../pantry-parser';
import { getCheckInCandidates } from '../pantry-insights';

// ── Enum Codes (match wasm/pantry/src/pantry.blood) ──────────────────────────

export const PANTRY_STATUS_CODE: Record<PantryStatus, number> = {
  IN_STOCK: 0,
  LOW: 1,
  OUT: 2,
};

export const FRESHNESS_FROM_CODE: FreshnessState[] = [
  'FRESH',
  'CHECK_SOON',
  'LIKELY_OUT',
  'UNKNOWN',
];

export const UNIT_TO_CODE: Record<PantryBaseUnit, number> = {
  g: 0,
  ml: 1,
  pcs: 2,
  pack: 3,
};

export const UNIT_FROM_CODE: PantryBaseUnit[] = ['g', 'ml', 'pcs', 'pack'];

export const PANTRY_ITEM_INPUT_STRIDE = 24;

// ── Wasm Exports ─────────────────────────────────────────────────────────────

export interface PantryWasmExports {
  memory: WebAssembly.Memory;
  __wasm_call_ctors?: () => void;
  blood_alloc: (size: number, align: number) => number;
  blood_free: (ptr: number, size: number) => void;
  pn_freshness_state: (status: number, daysSince: number, expectedDays: number) => number;
  pn_shopping_priority: (
    status: number,
    freshness: number,
    isStaple: number,
    hasLearned: number,
    daysSinceCheck: number,
  ) => number;
  pn_normalize_unit_price_paise: (unitPricePaise: bigint, baseUnit: number) => bigint;
  pn_price_change_bps: (earliestPaise: bigint, latestPaise: bigint) => bigint;
  pn_rank_checkins: (
    itemsPtr: number,
    itemsLen: number,
    maxOut: number,
    outIndicesPtr: number,
    outIndicesLen: number,
  ) => number;
  pn_edit_distance: (aPtr: number, aLen: number, bPtr: number, bLen: number) => number;
  pn_best_fuzzy_match: (
    queryPtr: number,
    queryLen: number,
    blobPtr: number,
    blobLen: number,
    maxDist: number,
    outDistPtr: number,
    outDistLen: number,
  ) => number;
  pn_parse_qty_unit: (
    textPtr: number,
    textLen: number,
    outUnitPtr: number,
    outUnitLen: number,
  ) => bigint;
}

// ── Loader ───────────────────────────────────────────────────────────────────

const encoder = new TextEncoder();
let cachedExports: PantryWasmExports | null = null;
let loadPromise: Promise<PantryWasmExports | null> | null = null;

export function instantiatePantryWasm(bytes: BufferSource): PantryWasmExports {
  const mod = new WebAssembly.Module(bytes);
  const instance = new WebAssembly.Instance(mod, {});
  const exports = instance.exports as unknown as PantryWasmExports;
  if (typeof exports.__wasm_call_ctors === 'function') {
    exports.__wasm_call_ctors();
  }
  return exports;
}

export async function loadPantryWasm(
  url: string = '/wasm/pantry.wasm',
): Promise<PantryWasmExports | null> {
  if (cachedExports) return cachedExports;
  if (typeof window === 'undefined' || typeof WebAssembly === 'undefined') {
    return null;
  }
  if (!loadPromise) {
    loadPromise = (async () => {
      try {
        const res = await fetch(url);
        if (!res.ok) return null;
        const exports = instantiatePantryWasm(await res.arrayBuffer());
        cachedExports = exports;
        return exports;
      } catch {
        return null;
      }
    })();
  }
  return loadPromise;
}

function withAlloc<T>(wasm: PantryWasmExports, size: number, fn: (ptr: number) => T): T {
  const n = Math.max(1, size);
  const ptr = wasm.blood_alloc(n, 16) >>> 0;
  if (ptr === 0) throw new Error(`Pantry Wasm blood_alloc(${n}, 16) returned NULL`);
  try {
    return fn(ptr);
  } finally {
    wasm.blood_free(ptr, n);
  }
}

// ── Catalog Blob Index (Built once for single-crossing fuzzy lookup) ─────────

interface CatalogIndex {
  blobBytes: Uint8Array;
  itemsByLine: CatalogItem[];
}

let defaultCatalogIndex: CatalogIndex | null = null;

function getDefaultCatalogIndex(): CatalogIndex {
  if (defaultCatalogIndex) return defaultCatalogIndex;
  const lines: string[] = [];
  const itemsByLine: CatalogItem[] = [];
  for (const item of PANTRY_CATALOG) {
    lines.push(item.canonicalName.toLowerCase());
    itemsByLine.push(item);
    for (const alias of item.aliases) {
      lines.push(alias.toLowerCase());
      itemsByLine.push(item);
    }
  }
  defaultCatalogIndex = {
    blobBytes: encoder.encode(lines.join('\n')),
    itemsByLine,
  };
  return defaultCatalogIndex;
}

// ── Numeric Packers ──────────────────────────────────────────────────────────

export function encodePantryItems(items: PantryItem[], now: Date = new Date()): Uint8Array {
  const buf = new ArrayBuffer(items.length * PANTRY_ITEM_INPUT_STRIDE);
  const view = new DataView(buf);

  items.forEach((item, i) => {
    const base = i * PANTRY_ITEM_INPUT_STRIDE;
    const expectedDays =
      item.avgReorderDays ??
      item.defaultShelfLifeDays ??
      PANTRY_CATEGORY_META[item.pantryCategory].defaultShelfLifeDays;
    const daysSince = getDaysSincePurchase(item.lastPurchasedDate, now);
    const daysSinceCheck = item.lastCheckedDate
      ? getDaysSincePurchase(item.lastCheckedDate, now)
      : null;

    view.setInt32(base + 0, daysSince ?? -1, true);
    view.setInt32(base + 4, Math.max(1, Math.floor(expectedDays)), true);
    view.setInt32(base + 8, daysSinceCheck ?? -1, true);
    view.setUint8(base + 12, PANTRY_STATUS_CODE[item.status] ?? 0);
    view.setUint8(base + 13, item.isStaple ? 1 : 0);
    view.setUint8(base + 14, item.avgReorderDays !== undefined ? 1 : 0);
    view.setUint8(base + 15, UNIT_TO_CODE[item.baseUnit ?? 'pack'] ?? 3);
    view.setBigInt64(
      base + 16,
      BigInt(Math.round((item.lastTotalPrice ?? 0) * 100)),
      true,
    );
  });

  return new Uint8Array(buf);
}

// ── High-Level API (Preserves householdId!) ──────────────────────────────────

export function rankCheckInItemsWasm(
  items: PantryItem[],
  now: Date = new Date(),
  limit: number = 6,
  explicitWasm?: PantryWasmExports | null,
): { engine: 'wasm' | 'ts-fallback'; items: PantryItem[] } {
  const wasm = explicitWasm === undefined ? cachedExports : explicitWasm;
  if (!wasm) {
    return {
      engine: 'ts-fallback',
      items: getCheckInCandidates(items, now, limit).map((c) => c.item),
    };
  }

  const encoded = encodePantryItems(items, now);
  const outLen = Math.max(4, limit * 4);
  return withAlloc(wasm, encoded.byteLength, (itemsPtr) =>
    withAlloc(wasm, outLen, (outPtr) => {
      if (encoded.byteLength > 0) {
        new Uint8Array(wasm.memory.buffer).set(encoded, itemsPtr);
      }
      const count = wasm.pn_rank_checkins(
        itemsPtr,
        encoded.byteLength,
        limit,
        outPtr,
        outLen,
      );
      if (count < 0) {
        throw new Error(`pn_rank_checkins failed with code ${count}`);
      }
      const outBytes = new Uint8Array(wasm.memory.buffer).slice(outPtr, outPtr + count * 4);
      const dv = new DataView(outBytes.buffer, outBytes.byteOffset, outBytes.byteLength);
      const ranked: PantryItem[] = [];
      for (let i = 0; i < count; i++) {
        const idx = dv.getInt32(i * 4, true);
        if (items[idx]) ranked.push(items[idx]);
      }
      return { engine: 'wasm', items: ranked };
    }),
  );
}

export function freshnessStateWasm(
  item: Pick<PantryItem, 'lastPurchasedDate' | 'defaultShelfLifeDays' | 'avgReorderDays' | 'pantryCategory' | 'status'>,
  now: Date = new Date(),
  explicitWasm?: PantryWasmExports | null,
): FreshnessState {
  const wasm = explicitWasm === undefined ? cachedExports : explicitWasm;
  if (!wasm) return getFreshnessState(item, now).state;
  const expectedDays =
    item.avgReorderDays ??
    item.defaultShelfLifeDays ??
    PANTRY_CATEGORY_META[item.pantryCategory].defaultShelfLifeDays;
  const daysSince = getDaysSincePurchase(item.lastPurchasedDate, now);
  const code = wasm.pn_freshness_state(
    PANTRY_STATUS_CODE[item.status] ?? 0,
    daysSince ?? -1,
    Math.max(1, Math.floor(expectedDays)),
  );
  return FRESHNESS_FROM_CODE[code] ?? 'UNKNOWN';
}

export interface FuzzyCatalogMatch {
  item: CatalogItem;
  distance: number;
}

/**
 * Offline typo-tolerant grocery lookup across PANTRY_CATALOG in a single Wasm call.
 * Example: "tamator" -> Tomato (distance 1), "chiken" -> Chicken (distance 1).
 */
export function fuzzyMatchCatalogWasm(
  query: string,
  maxDistance: number = 2,
  explicitWasm?: PantryWasmExports | null,
): FuzzyCatalogMatch | null {
  const wasm = explicitWasm === undefined ? cachedExports : explicitWasm;
  const cleaned = query.trim().toLowerCase();
  if (!wasm || !cleaned) return null;

  const { blobBytes, itemsByLine } = getDefaultCatalogIndex();
  const qBytes = encoder.encode(cleaned);

  return withAlloc(wasm, qBytes.byteLength, (qPtr) =>
    withAlloc(wasm, blobBytes.byteLength, (bPtr) =>
      withAlloc(wasm, 4, (distPtr) => {
        new Uint8Array(wasm.memory.buffer).set(qBytes, qPtr);
        new Uint8Array(wasm.memory.buffer).set(blobBytes, bPtr);
        const idx = wasm.pn_best_fuzzy_match(
          qPtr,
          qBytes.byteLength,
          bPtr,
          blobBytes.byteLength,
          maxDistance,
          distPtr,
          4,
        );
        if (idx < 0 || !itemsByLine[idx]) return null;
        const dist = new DataView(wasm.memory.buffer).getInt32(distPtr, true);
        return { item: itemsByLine[idx], distance: dist };
      }),
    ),
  );
}

/**
 * Parses leading grocery quantity & unit ("2kg", "half kg", "1.5L", "1 dozen").
 */
export function parseQtyUnitWasm(
  text: string,
  wasm: PantryWasmExports,
): { quantity: number; baseUnit: PantryBaseUnit } | null {
  const bytes = encoder.encode(text);
  return withAlloc(wasm, bytes.byteLength, (ptr) =>
    withAlloc(wasm, 1, (uPtr) => {
      if (bytes.byteLength > 0) {
        new Uint8Array(wasm.memory.buffer).set(bytes, ptr);
      }
      const qty = wasm.pn_parse_qty_unit(ptr, bytes.byteLength, uPtr, 1);
      if (qty < BigInt(0)) return null;
      const unitCode = new Uint8Array(wasm.memory.buffer)[uPtr];
      return {
        quantity: Number(qty),
        baseUnit: UNIT_FROM_CODE[unitCode] ?? 'pcs',
      };
    }),
  );
}
