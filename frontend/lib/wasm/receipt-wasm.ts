/**
 * receipt-wasm.ts
 *
 * Composes PocketTogether's two Blood WebAssembly kernels:
 *   - `pantry.wasm`    -> `pn_parse_qty_unit` & `pn_best_fuzzy_match` (qty/unit + typo recovery)
 *   - `smart_add.wasm` -> `sa_extract_amount_paise` (line price, grand total, date extraction)
 * with the offline `pantry-parser` catalog for pasted grocery bill / order text.
 *
 * 100% offline, instant, zero network/API keys required.
 */

import type { PantryBaseUnit, PantryCategory } from '../db-types';
import {
  PANTRY_CATEGORY_META,
  parseGroceryDescription,
  type ParsedPantryCandidate,
} from '../pantry-parser';
import {
  fuzzyMatchCatalogWasm,
  loadPantryWasm,
  parseQtyUnitWasm,
  type PantryWasmExports,
} from './pantry-wasm';
import {
  extractAmountLocal,
  loadSmartAddWasm,
  parseTransactionSmartSync,
  type SmartAddWasmExports,
} from './smart-add-wasm';

export interface ReceiptWasmItem {
  canonicalName: string;
  pantryCategory: PantryCategory;
  quantity?: number;
  baseUnit?: PantryBaseUnit;
  rawQuantity?: string;
  rawText?: string;
  price?: number;
  shelfLifeDays?: number;
  confidence: number;
  isStaple?: boolean;
}

export interface ReceiptWasmResult {
  storeName?: string;
  date?: string; // YYYY-MM-DD
  totalAmount?: number;
  items: ReceiptWasmItem[];
  engine: 'wasm' | 'ts-fallback';
}

const KNOWN_STORES: Array<{ re: RegExp; name: string }> = [
  { re: /\bzepto\b/i, name: 'Zepto' },
  { re: /\bblinkit\b/i, name: 'Blinkit' },
  { re: /\binstamart\b/i, name: 'Swiggy Instamart' },
  { re: /\bbig\s*basket\b/i, name: 'BigBasket' },
  { re: /\bd\s*mart\b/i, name: 'DMart' },
  { re: /\breliance\s*smart\b/i, name: 'Reliance Smart' },
  { re: /\bjio\s*mart\b/i, name: 'JioMart' },
  { re: /\bswiggy\b/i, name: 'Swiggy' },
  { re: /\bmore\s*supermarket\b/i, name: 'More Supermarket' },
  { re: /\bspencer'?s?\b/i, name: "Spencer's" },
  { re: /\bnilgiris\b/i, name: 'Nilgiris' },
  { re: /\bamazon\s*fresh\b/i, name: 'Amazon Fresh' },
  { re: /\bflipkart\s*grocery\b/i, name: 'Flipkart Grocery' },
];

const TOTAL_LINE_RE = /\b(grand\s*total|net\s*total|order\s*total|bill\s*total|amount\s*paid|total\s*amount|total)\b/i;
const IGNORE_LINE_RE =
  /\b(sub\s*total|gst|cgst|sgst|tax|delivery\s*(?:fee|charge)|handling\s*(?:fee|charge)|platform\s*fee|packaging\s*(?:fee|charge)|discount|coupon|promo|savings?|saved|tip|order\s*id|invoice\s*(?:no|#|number)|thank\s*you)\b/i;

function detectStoreName(text: string): string | undefined {
  for (const s of KNOWN_STORES) {
    if (s.re.test(text)) return s.name;
  }
  return undefined;
}

function stripQtyAndPrice(line: string): string {
  return line
    .replace(/(?:(?:rs\.?|inr|₹|\$|€|£)\s*)?\d[\d,]*(?:\.\d+)?\s*(?:kg|kgs|kilo|g|gm|gms|gram|grams|l|ltr|liter|litre|litres|ml|pcs|pc|piece|pieces|pack|packs|pkt|packet|packets|dozen|doz|k)?/gi, ' ')
    .replace(/\b(half|quarter|a|an|of|and|for)\b/gi, ' ')
    .replace(/[^\p{L}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function mapParsedItem(p: ParsedPantryCandidate, price?: number): ReceiptWasmItem {
  return {
    canonicalName: p.canonicalName,
    pantryCategory: p.pantryCategory,
    quantity: p.quantity,
    baseUnit: p.baseUnit,
    rawQuantity: p.rawQuantity,
    rawText: p.rawText,
    price: price ?? p.price,
    shelfLifeDays: p.shelfLifeDays,
    confidence: p.confidence,
    isStaple: p.isStaple,
  };
}

export async function warmReceiptWasm(): Promise<{
  pantryReady: boolean;
  smartAddReady: boolean;
}> {
  const [pn, sa] = await Promise.all([loadPantryWasm(), loadSmartAddWasm()]);
  return { pantryReady: Boolean(pn), smartAddReady: Boolean(sa) };
}

export async function parseReceiptTextWasm(
  rawText: string,
  overrides?: {
    pantryWasm?: PantryWasmExports | null;
    smartAddWasm?: SmartAddWasmExports | null;
  },
): Promise<ReceiptWasmResult> {
  const text = rawText.trim();
  if (!text) {
    return { items: [], engine: 'ts-fallback' };
  }

  const pantryWasm =
    overrides?.pantryWasm !== undefined ? overrides.pantryWasm : await loadPantryWasm();
  const smartAddWasm =
    overrides?.smartAddWasm !== undefined ? overrides.smartAddWasm : await loadSmartAddWasm();
  const usingWasm = Boolean(pantryWasm || smartAddWasm);

  const storeName = detectStoreName(text);

  // Explicit date detection (only if the text actually contains one)
  let detectedDate: string | undefined;
  const hasDateHint =
    /\b(today|yesterday|yday|tomorrow|20\d{2}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]20\d{2}|(?:jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\s+\d{1,2}|\d{1,2}(?:st|nd|rd|th)?\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*)\b/i.test(
      text,
    );
  if (hasDateHint) {
    const parsed = parseTransactionSmartSync(text, { categories: [], accounts: [] }, smartAddWasm);
    if (parsed?.date) detectedDate = parsed.date;
  }

  // Split into lines; if single-line comma-separated list, split on commas
  const lines = text.includes('\n')
    ? text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
    : text.split(/[,;]+/).map((l) => l.trim()).filter(Boolean);

  let totalAmount: number | undefined;
  const items: ReceiptWasmItem[] = [];
  const seenKeys = new Set<string>();

  const pushUnique = (item: ReceiptWasmItem) => {
    const key = `${item.canonicalName.toLowerCase()}|${item.baseUnit || ''}|${item.quantity || ''}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    items.push(item);
  };

  for (const line of lines) {
    if (TOTAL_LINE_RE.test(line)) {
      const amt = extractAmountLocal(line, smartAddWasm);
      if (amt && amt > 0) totalAmount = amt;
      continue;
    }
    if (IGNORE_LINE_RE.test(line)) {
      continue;
    }
    // Skip pure store header line (e.g. "Zepto" or "Blinkit Order Summary")
    if (
      KNOWN_STORES.some((s) => s.re.test(line)) &&
      !/\d/.test(line) &&
      line.split(/\s+/).length <= 4
    ) {
      continue;
    }

    const linePrice = extractAmountLocal(line, smartAddWasm);
    const offline = parseGroceryDescription(line);
    const wasmQty = pantryWasm ? parseQtyUnitWasm(line, pantryWasm) : null;

    if (offline.items.length > 0) {
      for (let i = 0; i < offline.items.length; i++) {
        const base = offline.items[i];
        const qtyOverride =
          offline.items.length === 1 && !base.quantity && wasmQty ? wasmQty : null;
        const priceForItem =
          offline.items.length === 1 ? base.price ?? linePrice : base.price;
        pushUnique({
          ...mapParsedItem(base, priceForItem),
          quantity: qtyOverride ? qtyOverride.quantity : base.quantity,
          baseUnit: qtyOverride ? qtyOverride.baseUnit : base.baseUnit,
        });
      }
      continue;
    }

    // Typo-recovery fallback via pantry.wasm Levenshtein matcher (e.g. "2kg tamator ₹80")
    if (pantryWasm) {
      const candidatePhrase = stripQtyAndPrice(line);
      if (candidatePhrase.length >= 3) {
        const tokens = candidatePhrase.split(/\s+/).filter((t) => t.length >= 3);
        const match =
          fuzzyMatchCatalogWasm(candidatePhrase, 2, pantryWasm) ||
          tokens
            .map((t) => fuzzyMatchCatalogWasm(t, t.length >= 6 ? 2 : 1, pantryWasm))
            .find((m) => m !== null) ||
          null;

        if (match) {
          const cat = match.item;
          const meta = PANTRY_CATEGORY_META[cat.pantryCategory];
          pushUnique({
            canonicalName: cat.canonicalName,
            pantryCategory: cat.pantryCategory,
            quantity: wasmQty?.quantity,
            baseUnit: wasmQty?.baseUnit ?? cat.defaultUnit,
            rawText: line,
            price: linePrice,
            shelfLifeDays: cat.shelfLifeDays ?? meta.defaultShelfLifeDays,
            confidence: match.distance === 0 ? 0.9 : match.distance === 1 ? 0.82 : 0.72,
            isStaple: cat.isStaple,
          });
        }
      }
    }
  }

  // Fallback total: sum of extracted line item prices
  if (!totalAmount || totalAmount <= 0) {
    const sum = items.reduce((s, i) => s + (i.price || 0), 0);
    if (sum > 0) totalAmount = Math.round(sum * 100) / 100;
  }

  return {
    storeName,
    date: detectedDate,
    totalAmount,
    items,
    engine: usingWasm ? 'wasm' : 'ts-fallback',
  };
}
