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

import type { Category, PantryBaseUnit, PantryCategory } from '../db-types';
import {
  formatPantryQuantity,
  PANTRY_CATEGORY_META,
  parseGroceryDescription,
  type ParsedPantryCandidate,
} from '../pantry-parser';
import { roundCurrency, suggestCategoryForSplitNote } from '../split-utils';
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

export interface ReceiptSplitLine {
  amount: number;
  categoryName?: string;
  subCategoryName?: string;
  note?: string;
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
const TRAILING_TOTAL_RE =
  /^(.*?)\s+\b(grand\s*total|net\s*total|order\s*total|bill\s*total|amount\s*paid|total\s*amount|total)\b\s*[:\-–=]?\s*(.+)$/i;
const NON_ITEM_TOTAL_PREFIX_RE = /^(?:sub|net|grand|order|bill|item|cart|bag|final)$/i;
const IGNORE_LINE_RE =
  /\b(sub\s*total|gst|cgst|sgst|tax|delivery\s*(?:fee|charge)|handling\s*(?:fee|charge)|platform\s*fee|packaging\s*(?:fee|charge)|discount|coupon|promo|savings?|saved|tip|order\s*id|invoice\s*(?:no|#|number)|thank\s*you)\b/i;

function detectStoreName(text: string): string | undefined {
  for (const s of KNOWN_STORES) {
    if (s.re.test(text)) return s.name;
  }
  return undefined;
}

function stripLeadingStorePrefix(line: string): string {
  const match = /^([^:\-–]{2,28})[:\-–]\s+(.+)$/.exec(line);
  if (!match) return line;
  const left = match[1].trim();
  const right = match[2].trim();
  if (right && KNOWN_STORES.some((s) => s.re.test(left))) {
    return right;
  }
  return line;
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

  for (const rawLine of lines) {
    let line = stripLeadingStorePrefix(rawLine);

    if (/\bsub\s*total\b/i.test(line)) {
      continue;
    }

    // Handle inline trailing total on the same chunk (e.g. "1 kg Tomato rs.50 total rs.450")
    const trailingTotal = TRAILING_TOTAL_RE.exec(line);
    if (trailingTotal) {
      const before = trailingTotal[1].trim();
      const after = trailingTotal[3].trim();
      if (before && !NON_ITEM_TOTAL_PREFIX_RE.test(before)) {
        const amt = extractAmountLocal(after, smartAddWasm);
        if (amt && amt > 0) totalAmount = amt;
        line = before;
      } else {
        const amt = extractAmountLocal(after, smartAddWasm);
        if (amt && amt > 0) totalAmount = amt;
        continue;
      }
    } else if (TOTAL_LINE_RE.test(line)) {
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

        // Upgrade non-catalog items with a close catalog typo match (e.g. "Banna" -> "Banana")
        if (!base.matchedCatalog && pantryWasm && base.canonicalName.length >= 3) {
          const nameLower = base.canonicalName.toLowerCase();
          const maxDist = nameLower.length >= 6 ? 2 : 1;
          const fuzzy = fuzzyMatchCatalogWasm(nameLower, maxDist, pantryWasm);
          if (fuzzy) {
            const cat = fuzzy.item;
            const meta = PANTRY_CATEGORY_META[cat.pantryCategory];
            pushUnique({
              canonicalName: cat.canonicalName,
              pantryCategory: cat.pantryCategory,
              quantity: qtyOverride ? qtyOverride.quantity : base.quantity,
              baseUnit: qtyOverride ? qtyOverride.baseUnit : base.baseUnit ?? cat.defaultUnit,
              rawQuantity: base.rawQuantity,
              rawText: base.rawText,
              price: priceForItem,
              shelfLifeDays: cat.shelfLifeDays ?? meta.defaultShelfLifeDays,
              confidence: fuzzy.distance === 0 ? 0.9 : fuzzy.distance === 1 ? 0.82 : 0.72,
              isStaple: cat.isStaple,
            });
            continue;
          }
        }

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

const PANTRY_CATEGORY_SPLIT_HINTS: Record<PantryCategory, string[]> = {
  FRUITS: ['fruit', 'produce', 'fresh'],
  VEGETABLES: ['veg', 'veggie', 'sabzi', 'produce', 'fresh'],
  NON_VEG: ['non veg', 'non-veg', 'nonveg', 'meat', 'poultry', 'chicken', 'fish', 'egg', 'protein'],
  DAIRY: ['dairy', 'milk', 'bakery'],
  ESSENTIALS: ['essential', 'household', 'cleaning', 'toilet', 'home', 'personal'],
  GROCERIES: ['grocer', 'kirana', 'provision', 'supermarket', 'pantry', 'staple'],
};

const normalizeHintText = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

function matchCategoryByPantryGroup(
  item: ReceiptWasmItem,
  categories: Category[],
  fallbackCategoryName?: string,
): { categoryName?: string; subCategoryName?: string } {
  const active = categories.filter((c) => c.isActive !== false && (!c.type || c.type === 'EXPENSE'));
  const hints = PANTRY_CATEGORY_SPLIT_HINTS[item.pantryCategory] || [];

  // 1. Prefer sub-category match (e.g. Groceries > Fruits)
  for (const hint of hints) {
    const normHint = normalizeHintText(hint);
    for (const cat of active) {
      const sub = (cat.subCategories || []).find((sc) =>
        normalizeHintText(sc.name).includes(normHint),
      );
      if (sub) return { categoryName: cat.name, subCategoryName: sub.name };
    }
  }

  // 2. Then parent category match (e.g. Fruits, Vegetables, Non-Veg)
  for (const hint of hints) {
    const normHint = normalizeHintText(hint);
    const cat = active.find((c) => normalizeHintText(c.name).includes(normHint));
    if (cat) return { categoryName: cat.name };
  }

  // 3. Fallback to general offline split category suggestion
  const suggested = suggestCategoryForSplitNote(item.canonicalName, active);
  if (suggested) {
    const cat = active.find((c) => c.id === suggested.categoryId);
    const sub = suggested.subCategoryId
      ? cat?.subCategories?.find((sc) => sc.id === suggested.subCategoryId)
      : undefined;
    if (cat) return { categoryName: cat.name, subCategoryName: sub?.name };
  }

  // 4. Fallback to the overall bill category (e.g. Groceries)
  return { categoryName: fallbackCategoryName };
}

/**
 * Converts an itemized receipt into split transaction lines when at least two
 * line items carry explicit prices. Adds a remainder line when the stated bill
 * total exceeds the sum of extracted item prices (e.g. delivery fee or tax).
 */
export function buildSplitsFromReceiptItems(
  receipt: ReceiptWasmResult,
  categories: Category[],
  fallbackCategoryName?: string,
): ReceiptSplitLine[] | undefined {
  const pricedItems = receipt.items.filter(
    (item) => typeof item.price === 'number' && Number.isFinite(item.price) && item.price > 0,
  );
  if (pricedItems.length < 2) return undefined;

  const splits: ReceiptSplitLine[] = pricedItems.map((item) => {
    const qty = formatPantryQuantity(item.quantity, item.baseUnit);
    const note = qty ? `${qty} ${item.canonicalName}` : item.canonicalName;
    const target = matchCategoryByPantryGroup(item, categories, fallbackCategoryName);
    return {
      amount: roundCurrency(item.price!),
      categoryName: target.categoryName,
      ...(target.subCategoryName ? { subCategoryName: target.subCategoryName } : {}),
      note,
    };
  });

  const pricedSum = roundCurrency(splits.reduce((sum, s) => sum + s.amount, 0));
  if (receipt.totalAmount && receipt.totalAmount > 0) {
    const diff = roundCurrency(receipt.totalAmount - pricedSum);
    if (diff > 0.01) {
      const unpricedNames = receipt.items
        .filter((item) => !item.price || item.price <= 0)
        .map((item) => item.canonicalName);
      const note =
        unpricedNames.length > 0
          ? `Other items (${unpricedNames.slice(0, 3).join(', ')})`
          : 'Fees / charges / other';
      splits.push({
        amount: diff,
        categoryName: fallbackCategoryName,
        note,
      });
    }
  }

  return splits;
}
