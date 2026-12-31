/**
 * smart-add-wasm.ts
 *
 * Lazy WebAssembly loader, UTF-8 bridge, and SSR-safe adapter for the Blood
 * `smart_add` kernel (`public/wasm/smart_add.wasm`).
 *
 * 100% offline, instant, zero-cost natural-language transaction parser with
 * full TypeScript parity fallback and Virtual Pantry item extraction.
 *
 * `householdId` stays untouched on every TypeScript/PouchDB object.
 */

import type { PantryBaseUnit, PantryCategory } from '../db-types';
import { parseGroceryDescription } from '../pantry-parser';
import {
  createLazyWasmLoader,
  fromPaiseRound2,
  instantiateBloodWasm,
  readWasmBytesCopy,
  withWasmAlloc,
  writeWasmBytes,
  type BloodWasmBaseExports,
} from './runtime';
import { loadPantryWasm } from './pantry-wasm';

// ── Public Types ─────────────────────────────────────────────────────────────

export interface ExtractedPantryItem {
  canonicalName: string;
  pantryCategory: PantryCategory;
  quantity?: number;
  baseUnit?: PantryBaseUnit;
  rawQuantity?: string;
  price?: number;
}

export type SmartTxType = 'EXPENSE' | 'INCOME' | 'TRANSFER' | 'INVESTMENT' | 'DEBT';

export interface ParseResult {
  amount?: number;
  date?: string; // YYYY-MM-DD
  description?: string;
  type?: SmartTxType;
  categoryName?: string;
  accountName?: string;
  transferAccountName?: string;
  isSplit?: boolean;
  splits?: Array<{
    amount: number;
    categoryName?: string;
    subCategoryName?: string;
    note?: string;
  }>;
  pantryItems?: ExtractedPantryItem[];
  confidence?: number; // 0..100
  source?: 'WASM' | 'TS';
}

export interface SmartAddContext {
  categories: string[];
  accounts: string[];
  referenceDate?: Date;
  recentTransactions?: Array<{
    description?: string;
    categoryName?: string;
    accountName?: string;
  }>;
}

// ── Enum Codes (match wasm/smart-add/src/smart_add.blood) ────────────────────

export const SA_RESULT_SIZE = 48;

export const TX_FROM_CODE: SmartTxType[] = [
  'EXPENSE',
  'INCOME',
  'TRANSFER',
  'INVESTMENT',
  'DEBT',
];

export const DATE_NONE = 0;
export const DATE_OFFSET = 1;
export const DATE_ABSOLUTE = 2;
export const DATE_MONTH_DAY = 3;

export const GROUP_PATTERNS: Record<number, RegExp> = {
  1: /grocer|kirana|provision|supermarket|veg|pantry|mart/i, // GROCERIES
  2: /food|dining|restaurant|meal|cafe|eat|snack|tea|coffee/i, // FOOD
  3: /transport|travel|commute|fuel|petrol|diesel|cab|auto|ride/i, // TRANSPORT
  4: /entertain|movie|media|subscript|fun|ott|stream/i, // ENTERTAINMENT
  5: /shop|cloth|retail|fashion|apparel|order/i, // SHOPPING
  6: /hous|rent|home|maint|society/i, // HOUSING
  7: /utilit|bill|electric|internet|wifi|phone|mobile|recharge|power|gas/i, // UTILITIES
  8: /health|medic|doctor|hospital|pharma|fitness|gym|clinic/i, // HEALTH
  9: /salary|income|earning|paycheck|freelance|bonus|refund/i, // INCOME
  10: /invest|sip|mutual|stock|equity|saving|wealth/i, // INVESTMENT
  11: /debt|loan|emi|repay|credit/i, // DEBT
  12: /educat|school|course|book|tuition|college|fee/i, // EDUCATION
  13: /personal|salon|groom|care|beauty|spa/i, // PERSONAL_CARE
};

// ── Wasm Exports & Loader ────────────────────────────────────────────────────

export interface SmartAddWasmExports extends BloodWasmBaseExports {
  sa_extract_amount_paise: (textPtr: number, textLen: number) => bigint;
  sa_detect_type: (textPtr: number, textLen: number) => number;
  sa_suggest_category_group: (textPtr: number, textLen: number) => number;
  sa_match_candidate: (
    textPtr: number,
    textLen: number,
    blobPtr: number,
    blobLen: number,
    outScorePtr: number,
    outScoreLen: number,
  ) => number;
  sa_parse_transaction: (
    textPtr: number,
    textLen: number,
    catsPtr: number,
    catsLen: number,
    accsPtr: number,
    accsLen: number,
    outPtr: number,
    outLen: number,
  ) => number;
}

const encoder = new TextEncoder();
const loader = createLazyWasmLoader<SmartAddWasmExports>('/wasm/smart_add.wasm');

export function instantiateSmartAddWasm(bytes: BufferSource): SmartAddWasmExports {
  return instantiateBloodWasm<SmartAddWasmExports>(bytes);
}

export async function loadSmartAddWasm(
  url = '/wasm/smart_add.wasm',
): Promise<SmartAddWasmExports | null> {
  // Warm pantry.wasm alongside smart_add.wasm opportunistically
  void loadPantryWasm();
  return loader.load(url);
}

export function getLoadedSmartAddWasm(): SmartAddWasmExports | null {
  return loader.get();
}

export function setSmartAddWasmForTests(instance: SmartAddWasmExports | null): void {
  loader.set(instance);
}

// ── Shared Helpers ───────────────────────────────────────────────────────────

function formatYMD(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function resolveDate(mode: number, value: number, refDate: Date): string | undefined {
  if (mode === DATE_NONE) return undefined;
  if (mode === DATE_OFFSET) {
    const d = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate() + value);
    return formatYMD(d);
  }
  if (mode === DATE_ABSOLUTE) {
    const y = Math.floor(value / 10000);
    const m = Math.floor((value % 10000) / 100);
    const day = value % 100;
    if (y >= 2000 && m >= 1 && m <= 12 && day >= 1 && day <= 31) {
      return `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
    return undefined;
  }
  if (mode === DATE_MONTH_DAY) {
    const m = Math.floor(value / 100);
    const day = value % 100;
    if (m >= 1 && m <= 12 && day >= 1 && day <= 31) {
      const y = refDate.getFullYear();
      return `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  return undefined;
}

function resolveCategoryByGroup(group: number, categories: string[]): string | undefined {
  const pattern = GROUP_PATTERNS[group];
  if (!pattern || categories.length === 0) return undefined;
  return categories.find((c) => pattern.test(c));
}

function inferFromRecentTransactions(
  text: string,
  context: SmartAddContext,
): { categoryName?: string; accountName?: string } {
  const recents = context.recentTransactions;
  if (!recents || recents.length === 0) return {};

  const stop = new Set([
    'spent', 'paid', 'bought', 'got', 'received', 'transferred', 'from', 'with',
    'using', 'via', 'for', 'the', 'and', 'today', 'yesterday', 'tomorrow', 'total',
    'bill', 'cost', 'amount', 'rs', 'inr', 'card', 'account',
  ]);
  const tokens = text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 4 && !stop.has(t) && !/^\d+$/.test(t));

  if (tokens.length === 0) return {};

  const catScores = new Map<string, number>();
  const accScores = new Map<string, number>();

  for (const tx of recents.slice(0, 120)) {
    const desc = (tx.description || '').toLowerCase();
    if (!desc) continue;
    let hits = 0;
    for (const tok of tokens) {
      if (desc.includes(tok)) hits += 1;
    }
    if (hits > 0) {
      if (tx.categoryName && context.categories.includes(tx.categoryName)) {
        catScores.set(tx.categoryName, (catScores.get(tx.categoryName) || 0) + hits);
      }
      if (tx.accountName && context.accounts.includes(tx.accountName)) {
        accScores.set(tx.accountName, (accScores.get(tx.accountName) || 0) + hits);
      }
    }
  }

  let bestCat: string | undefined;
  let bestCatScore = 0;
  catScores.forEach((s, k) => {
    if (s > bestCatScore) {
      bestCatScore = s;
      bestCat = k;
    }
  });

  let bestAcc: string | undefined;
  let bestAccScore = 0;
  accScores.forEach((s, k) => {
    if (s > bestAccScore) {
      bestAccScore = s;
      bestAcc = k;
    }
  });

  return { categoryName: bestCat, accountName: bestAcc };
}

function buildCleanDescription(raw: string, accounts: string[]): string {
  let s = raw.trim();

  // Strip common leading action verbs & amount (e.g. "Spent ₹450 at Zepto on ...")
  s = s.replace(
    /^(spent|paid|bought|ordered|got|received|earned|transferred|moved|invested|credited|debited)\s+(?:(?:rs\.?|inr|₹|\$|€|£)\s*)?\d[\d,]*(?:\.\d+)?\s*(?:k|lakh|lakhs|lac|lacs)?\s*/i,
    '',
  );

  // Strip trailing date tokens
  s = s.replace(/\b(today|yesterday|yday|tomorrow|tmrw|day before yesterday)\b/gi, '');
  s = s.replace(/\bon\s+\d{4}-\d{1,2}-\d{1,2}\b/gi, '');
  s = s.replace(/\bon\s+\d{1,2}[/-]\d{1,2}[/-]\d{4}\b/gi, '');
  s = s.replace(/\bon\s+\d{1,2}(?:st|nd|rd|th)?\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\b/gi, '');

  // Strip "via <account>" / "using <account>" suffix
  if (accounts.length > 0) {
    s = s.replace(/\b(via|using|from)\s+[a-z0-9\s&_-]+$/i, (full) => {
      const lower = full.toLowerCase();
      return accounts.some((a) => {
        const firstWord = a.toLowerCase().split(/\s+/)[0];
        return firstWord.length >= 3 && lower.includes(firstWord);
      })
        ? ''
        : full;
    });
  }

  // Strip leading prepositions like "at ", "on ", "for ", "in "
  s = s.replace(/^(at|on|for|in|to)\s+/i, '');

  // Turn "Zepto on 1L milk, 12 eggs" -> "Zepto: 1L milk, 12 eggs"
  s = s.replace(/^([A-Za-z][A-Za-z0-9\s&'-]{1,24}?)\s+on\s+(.+)$/i, '$1: $2');

  // Cleanup stray punctuation & spaces
  s = s.replace(/\s+/g, ' ').replace(/^[:,\-\s]+|[:,\-\s]+$/g, '').trim();

  if (!s) return raw.trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// ── TypeScript Fallback Helpers (parity with Blood kernel) ───────────────────

function extractAmountPaiseTS(text: string): bigint {
  let bestPaise = BigInt(-1);
  let bestPrio = 0;

  const re = /(?:(₹|rs\.?|inr|\$|€|£)\s*)?(\d[\d,]*(?:\.\d+)?)\s*(k|lakhs?|lacs?)?/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const full = match[0];
    const start = match.index;
    const end = start + full.length;
    const curr = match[1];
    const numStr = match[2].replace(/,/g, '');
    const multStr = (match[3] || '').toLowerCase();

    const prevChar = start > 0 ? text[start - 1] : '';
    const nextChar = end < text.length ? text[end] : '';

    if (!curr && (prevChar === '-' || prevChar === '/' || nextChar === '-' || nextChar === '/' || nextChar === '%')) {
      continue;
    }
    if (!curr && /[a-z]/i.test(prevChar)) continue;

    const after = text.slice(end).trimStart();
    const afterWord = after.match(/^([a-z]+)/i)?.[1]?.toLowerCase() || '';
    const beforeWord = text.slice(0, start).trimEnd().match(/([a-z:]+)$/i)?.[1]?.toLowerCase().replace(/:$/, '') || '';

    const unitWords = new Set([
      'kg', 'kgs', 'kilo', 'g', 'gm', 'gms', 'gram', 'grams', 'l', 'ltr', 'liter',
      'litre', 'litres', 'ml', 'pcs', 'pc', 'piece', 'pieces', 'pack', 'packs', 'pkt',
      'packet', 'packets', 'dozen', 'doz', 'egg', 'eggs', 'st', 'nd', 'rd', 'th',
      'am', 'pm', 'km', 'gb', 'mb', 'hr', 'hrs', 'min', 'mins',
      'jan', 'january', 'feb', 'february', 'mar', 'march', 'apr', 'april', 'may',
      'jun', 'june', 'jul', 'july', 'aug', 'august', 'sep', 'sept', 'september',
      'oct', 'october', 'nov', 'november', 'dec', 'december',
    ]);
    const verbWords = new Set([
      'total', 'spent', 'paid', 'pay', 'cost', 'bill', 'amount', 'amt', 'for', 'of',
      'got', 'received', 'earned', 'credited', 'debited', 'transferred', 'sent',
      'invested', 'salary', 'refund', 'bonus', 'cashback', 'worth',
    ]);

    if (!curr && !multStr) {
      if (unitWords.has(afterWord) || unitWords.has(beforeWord)) continue;
      if (/^20[23]\d$/.test(numStr) && !verbWords.has(beforeWord)) continue;
    }

    let mult = 1;
    if (multStr === 'k') mult = 1000;
    else if (multStr.startsWith('la')) mult = 100000;

    const val = parseFloat(numStr) * mult;
    if (!Number.isFinite(val) || val <= 0) continue;
    const paise = BigInt(Math.round(val * 100));

    const prio = curr ? 3 : verbWords.has(beforeWord) ? 2 : 1;
    if (prio > bestPrio || (prio === bestPrio && prio !== 2 && paise > bestPaise)) {
      bestPrio = prio;
      bestPaise = paise;
    }
  }

  return bestPaise;
}

function detectTypeTS(text: string): SmartTxType {
  const s = text.toLowerCase();
  if (/\b(transfer|transferred|moved|withdrew|atm|deposited)\b/.test(s)) return 'TRANSFER';
  if (/\b(salary|received|credited|earned|income|bonus|refund|cashback|dividend|paycheck|reimbursed|freelance)\b/.test(s)) return 'INCOME';
  if (/\b(invested|sip|mutual|stock|stocks|shares|equity|nifty|etf|ppf|nps|zerodha|groww)\b/.test(s)) return 'INVESTMENT';
  if (/\b(emi|loan|repaid|borrowed|lent|repayment|debt)\b/.test(s)) return 'DEBT';
  return 'EXPENSE';
}

function detectDateTS(text: string): { mode: number; value: number } {
  const s = text.toLowerCase();
  if (/\bday\s+before\s+yesterday\b/.test(s)) return { mode: DATE_OFFSET, value: -2 };
  if (/\b(yesterday|yday)\b/.test(s)) return { mode: DATE_OFFSET, value: -1 };
  if (/\b(tomorrow|tmrw)\b/.test(s)) return { mode: DATE_OFFSET, value: 1 };
  if (/\btoday\b/.test(s)) return { mode: DATE_OFFSET, value: 0 };

  const iso = text.match(/\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/);
  if (iso) {
    return { mode: DATE_ABSOLUTE, value: Number(iso[1]) * 10000 + Number(iso[2]) * 100 + Number(iso[3]) };
  }
  const dmy = text.match(/\b(\d{1,2})[-/](\d{1,2})[-/](20\d{2})\b/);
  if (dmy) {
    return { mode: DATE_ABSOLUTE, value: Number(dmy[3]) * 10000 + Number(dmy[2]) * 100 + Number(dmy[1]) };
  }
  const months: Record<string, number> = {
    jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
    may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8,
    sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
  };
  const dm = text.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\b/i);
  if (dm) {
    return { mode: DATE_MONTH_DAY, value: (months[dm[2].toLowerCase()] || 1) * 100 + Number(dm[1]) };
  }
  const md = text.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\s+(\d{1,2})(?:st|nd|rd|th)?\b/i);
  if (md) {
    return { mode: DATE_MONTH_DAY, value: (months[md[1].toLowerCase()] || 1) * 100 + Number(md[2]) };
  }
  return { mode: DATE_NONE, value: 0 };
}

function suggestGroupTS(text: string): number {
  const s = text.toLowerCase();
  if (/\b(zepto|blinkit|instamart|bigbasket|dmart|grocer|groceries|supermarket|kirana|milk|eggs?|onions?|tomato|potato|rice|dal|veggies|vegetables|fruits|chicken|mutton|fish|curd|paneer|bread)\b/.test(s)) return 1;
  if (/\b(swiggy|zomato|dinner|lunch|breakfast|coffee|tea|starbucks|restaurant|cafe|pizza|burger|biryani|snacks?|food|hotel)\b/.test(s)) return 2;
  if (/\b(uber|ola|rapido|lyft|petrol|diesel|fuel|gas|bus|train|metro|auto|cab|parking|toll|flight)\b/.test(s)) return 3;
  if (/\b(electricity|electric|eb|power|water|wifi|internet|broadband|recharge|mobile|phone|airtel|jio|cylinder|lpg)\b/.test(s)) return 7;
  if (/\b(rent|maintenance|society|plumber|electrician)\b/.test(s)) return 6;
  if (/\b(netflix|spotify|prime|hotstar|movies?|cinema|theatre|game|steam)\b/.test(s)) return 4;
  if (/\b(amazon|flipkart|myntra|ajio|mall|clothes|shirt|shoes|shopping)\b/.test(s)) return 5;
  if (/\b(doctor|hospital|clinic|pharmacy|medicines?|apollo|gym|fitness|tablet)\b/.test(s)) return 8;
  if (/\b(school|tuition|course|udemy|books?|college|fees)\b/.test(s)) return 12;
  if (/\b(salon|haircut|barber|spa|cosmetics)\b/.test(s)) return 13;
  if (/\b(salary|paycheck|dividend|bonus|freelance|cashback|refund)\b/.test(s)) return 9;
  if (/\b(sip|mutual|stocks?|zerodha|groww|etf|ppf|nps)\b/.test(s)) return 10;
  if (/\b(emi|loan|repayment)\b/.test(s)) return 11;
  return 0;
}

function editDistanceTS(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const prev = Array.from({ length: n + 1 }, (_, i) => i);
  const curr = new Array<number>(n + 1).fill(0);
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= n; j++) prev[j] = curr[j];
  }
  return prev[n];
}

function matchCandidateTS(text: string, candidates: string[]): { idx: number; score: number } {
  const lowerText = text.toLowerCase();
  const stop = new Set(['to', 'in', 'on', 'at', 'of', 'by', 'or', 'an', 'my', 'is', 'for', 'and', 'the', 'via', 'from', 'with', 'using', 'paid', 'spent', 'bought', 'account']);
  const textTokens = lowerText.split(/[^a-z0-9]+/).filter((t) => t.length >= 3 && !stop.has(t));

  let bestIdx = -1;
  let bestScore = 0;
  let bestLen = 0;

  for (let i = 0; i < candidates.length; i++) {
    const cand = candidates[i];
    const cl = cand.toLowerCase();
    const esc = cl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    let score = 0;
    if (new RegExp(`(^|[^a-z0-9])${esc}($|[^a-z0-9])`).test(lowerText)) {
      score = Math.min(99, 94 + (cl.length >= 12 ? 4 : cl.length >= 8 ? 2 : 0));
    } else {
      const cTokens = cl.split(/[^a-z0-9]+/).filter((t) => t.length >= 3 && !stop.has(t));
      let matched = 0;
      for (const ct of cTokens) {
        if (textTokens.includes(ct)) {
          matched += 1;
          score = Math.max(score, 85);
          continue;
        }
        const maxD = ct.length >= 6 ? 2 : ct.length >= 4 ? 1 : 0;
        if (maxD === 0) continue;
        for (const tt of textTokens) {
          if (Math.abs(tt.length - ct.length) > maxD) continue;
          const d = editDistanceTS(tt, ct);
          if (d <= maxD) {
            matched += 1;
            score = Math.max(score, d === 1 ? 72 : 62);
            break;
          }
        }
      }
      if (matched > 1 && cTokens.length > 1) score = Math.min(92, score + 6);
    }

    if (score > bestScore || (score === bestScore && score > 0 && cand.length > bestLen)) {
      bestScore = score;
      bestIdx = i;
      bestLen = cand.length;
    }
  }

  return { idx: bestIdx, score: bestScore };
}

// ── Wasm Execution Helper ────────────────────────────────────────────────────

function runWasmKernel(
  wasm: SmartAddWasmExports,
  text: string,
  categories: string[],
  accounts: string[],
) {
  const textBytes = encoder.encode(text);
  const catsBytes = encoder.encode(categories.join('\n'));
  const accsBytes = encoder.encode(accounts.join('\n'));

  return withWasmAlloc(wasm, textBytes.byteLength, (tPtr) => {
    writeWasmBytes(wasm, tPtr, textBytes);
    return withWasmAlloc(wasm, catsBytes.byteLength, (cPtr) => {
      writeWasmBytes(wasm, cPtr, catsBytes);
      return withWasmAlloc(wasm, accsBytes.byteLength, (aPtr) => {
        writeWasmBytes(wasm, aPtr, accsBytes);
        return withWasmAlloc(wasm, SA_RESULT_SIZE, (oPtr) => {
          wasm.sa_parse_transaction(
            tPtr,
            textBytes.byteLength,
            cPtr,
            catsBytes.byteLength,
            aPtr,
            accsBytes.byteLength,
            oPtr,
            SA_RESULT_SIZE,
          );
          const out = readWasmBytesCopy(wasm, oPtr, SA_RESULT_SIZE);
          const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
          return {
            amountPaise: dv.getBigInt64(0, true),
            dateValue: dv.getInt32(8, true),
            categoryIdx: dv.getInt32(12, true),
            accountIdx: dv.getInt32(16, true),
            txType: TX_FROM_CODE[out[20]] || 'EXPENSE',
            confidence: out[21],
            dateMode: out[22],
            categoryGroup: out[23],
            categoryScore: dv.getInt32(24, true),
            accountScore: dv.getInt32(28, true),
            hasSplitHint: out[36] === 1,
          };
        });
      });
    });
  });
}

function matchOneWithWasmOrTS(
  wasm: SmartAddWasmExports | null,
  text: string,
  candidates: string[],
): { idx: number; score: number } {
  if (candidates.length === 0) return { idx: -1, score: 0 };
  if (!wasm) return matchCandidateTS(text, candidates);
  const textBytes = encoder.encode(text);
  const blobBytes = encoder.encode(candidates.join('\n'));
  return withWasmAlloc(wasm, textBytes.byteLength, (tPtr) => {
    writeWasmBytes(wasm, tPtr, textBytes);
    return withWasmAlloc(wasm, blobBytes.byteLength, (bPtr) => {
      writeWasmBytes(wasm, bPtr, blobBytes);
      return withWasmAlloc(wasm, 4, (sPtr) => {
        const idx = wasm.sa_match_candidate(
          tPtr,
          textBytes.byteLength,
          bPtr,
          blobBytes.byteLength,
          sPtr,
          4,
        );
        const sb = readWasmBytesCopy(wasm, sPtr, 4);
        const score = new DataView(sb.buffer, sb.byteOffset, sb.byteLength).getInt32(0, true);
        return { idx, score };
      });
    });
  });
}

function extractAmountPaiseWithWasmOrTS(
  wasm: SmartAddWasmExports | null,
  text: string,
): bigint {
  if (!wasm) return extractAmountPaiseTS(text);
  const textBytes = encoder.encode(text);
  return withWasmAlloc(wasm, textBytes.byteLength, (tPtr) => {
    writeWasmBytes(wasm, tPtr, textBytes);
    return wasm.sa_extract_amount_paise(tPtr, textBytes.byteLength);
  });
}

function parseSplits(
  wasm: SmartAddWasmExports | null,
  text: string,
  totalAmount: number | undefined,
  categories: string[],
): Array<{ amount: number; categoryName?: string; note?: string }> | undefined {
  // Split on commas, semicolons, newlines, or " and "
  const rawParts = text
    .split(/[,;\n:]|\band\b|\+/i)
    .map((p) => p.trim())
    .filter((p) => p.length >= 2);

  if (rawParts.length < 2) return undefined;

  const parsed: Array<{ amount: number; categoryName?: string; note?: string; isTotal: boolean }> = [];
  for (const rawPart of rawParts) {
    let part = rawPart;
    let inlineTotalPart: string | null = null;
    const trailingTotal =
      /^(.*?)\s+\b(grand\s*total|net\s*total|order\s*total|bill\s*total|amount\s*paid|total\s*amount|total)\b\s*[:\-–=]?\s*(.+)$/i.exec(
        rawPart,
      );
    if (trailingTotal && trailingTotal[1].trim() && !/^(?:sub|net|grand|order|bill|item|cart|bag|final)$/i.test(trailingTotal[1].trim())) {
      part = trailingTotal[1].trim();
      inlineTotalPart = trailingTotal[3].trim();
    }

    const isTotal = !inlineTotalPart && /\btotal\b/i.test(part);
    const paise = extractAmountPaiseWithWasmOrTS(wasm, part);
    if (paise > BigInt(0)) {
      const amt = fromPaiseRound2(paise);
      const catMatch = matchOneWithWasmOrTS(wasm, part, categories);
      let categoryName = catMatch.idx >= 0 ? categories[catMatch.idx] : undefined;
      if (!categoryName) {
        const grp = wasm
          ? withWasmAlloc(wasm, encoder.encode(part).byteLength, (pPtr) => {
              const b = encoder.encode(part);
              writeWasmBytes(wasm, pPtr, b);
              return wasm.sa_suggest_category_group(pPtr, b.byteLength);
            })
          : suggestGroupTS(part);
        categoryName = resolveCategoryByGroup(grp, categories);
      }
      const note = part
        .replace(/(?:(?:rs\.?|inr|₹|\$|€|£)\s*)?\d[\d,]*(?:\.\d+)?\s*(?:k|lakhs?|lacs?)?/gi, '')
        .replace(/\b(for|total|split|spent|paid|on|at)\b/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
      parsed.push({
        amount: amt,
        categoryName,
        note: note ? note.charAt(0).toUpperCase() + note.slice(1) : undefined,
        isTotal,
      });
    }

    if (inlineTotalPart) {
      const totalPaise = extractAmountPaiseWithWasmOrTS(wasm, inlineTotalPart);
      if (totalPaise > BigInt(0)) {
        parsed.push({ amount: fromPaiseRound2(totalPaise), isTotal: true });
      }
    }
  }

  const items = parsed.filter((p) => !p.isTotal);
  if (items.length < 2) return undefined;

  const sum = Math.round(items.reduce((s, i) => s + i.amount, 0) * 100) / 100;
  // Require consistency with total if total was explicitly stated
  if (totalAmount && totalAmount > 0 && Math.abs(sum - totalAmount) > 1) {
    // Allow when all non-total items are clearly split lines without a conflicting total
    const hasExplicitTotalLine = parsed.some((p) => p.isTotal);
    if (hasExplicitTotalLine) return undefined;
  }

  return items.map(({ amount, categoryName, note }) => ({ amount, categoryName, note }));
}

// ── Main Public API ──────────────────────────────────────────────────────────

export function parseTransactionSmartSync(
  rawText: string,
  context: SmartAddContext,
  wasmOverride?: SmartAddWasmExports | null,
): ParseResult | null {
  const text = rawText.trim();
  if (!text) return null;

  const wasm = wasmOverride !== undefined ? wasmOverride : loader.get();
  const refDate = context.referenceDate || new Date();

  let amountPaise: bigint;
  let dateMode: number;
  let dateValue: number;
  let categoryIdx: number;
  let accountIdx: number;
  let txType: SmartTxType;
  let confidence: number;
  let categoryGroup: number;
  let hasSplitHint: boolean;
  let source: 'WASM' | 'TS';

  if (wasm) {
    const res = runWasmKernel(wasm, text, context.categories, context.accounts);
    amountPaise = res.amountPaise;
    dateMode = res.dateMode;
    dateValue = res.dateValue;
    categoryIdx = res.categoryIdx;
    accountIdx = res.accountIdx;
    txType = res.txType;
    confidence = res.confidence;
    categoryGroup = res.categoryGroup;
    hasSplitHint = res.hasSplitHint;
    source = 'WASM';
  } else {
    amountPaise = extractAmountPaiseTS(text);
    const dt = detectDateTS(text);
    dateMode = dt.mode;
    dateValue = dt.value;
    const cm = matchCandidateTS(text, context.categories);
    categoryIdx = cm.idx;
    const am = matchCandidateTS(text, context.accounts);
    accountIdx = am.idx;
    txType = detectTypeTS(text);
    categoryGroup = suggestGroupTS(text);
    hasSplitHint = /\bsplit\b/i.test(text) || /[,;\band\b]/i.test(text);
    confidence = 0;
    if (amountPaise > BigInt(0)) confidence += 45;
    if (categoryIdx >= 0) confidence += 25;
    else if (categoryGroup > 0) confidence += 18;
    if (accountIdx >= 0) confidence += 15;
    if (dateMode !== DATE_NONE) confidence += 10;
    if (txType !== 'EXPENSE') confidence += 5;
    confidence = Math.min(100, confidence);
    source = 'TS';
  }

  let amount = amountPaise > BigInt(0) ? fromPaiseRound2(amountPaise) : undefined;
  const date = resolveDate(dateMode, dateValue, refDate) || formatYMD(refDate);

  let categoryName = categoryIdx >= 0 ? context.categories[categoryIdx] : undefined;
  let accountName = accountIdx >= 0 ? context.accounts[accountIdx] : undefined;

  // Fallback 1: canonical keyword category group -> user's category name
  if (!categoryName && categoryGroup > 0) {
    categoryName = resolveCategoryByGroup(categoryGroup, context.categories);
  }

  // Fallback 2: lightweight learning from user's recent transactions
  if (!categoryName || !accountName) {
    const learned = inferFromRecentTransactions(text, context);
    if (!categoryName && learned.categoryName) {
      categoryName = learned.categoryName;
      confidence = Math.min(100, confidence + 15);
    }
    if (!accountName && learned.accountName) {
      accountName = learned.accountName;
      confidence = Math.min(100, confidence + 10);
    }
  }

  // Transfer destination detection ("from HDFC to Savings")
  let transferAccountName: string | undefined;
  if (txType === 'TRANSFER' && context.accounts.length >= 2) {
    const fromToMatch = text.match(/\bfrom\s+(.+?)\s+\bto\s+(.+?)(?:\s+(?:today|yesterday|on\s+\d|$)|$)/i);
    if (fromToMatch) {
      const fm = matchOneWithWasmOrTS(wasm, fromToMatch[1], context.accounts);
      const tm = matchOneWithWasmOrTS(wasm, fromToMatch[2], context.accounts);
      if (fm.idx >= 0) accountName = context.accounts[fm.idx];
      if (tm.idx >= 0 && context.accounts[tm.idx] !== accountName) {
        transferAccountName = context.accounts[tm.idx];
      }
    } else {
      const toOnly = text.match(/\bto\s+(.+?)(?:\s+(?:today|yesterday|on\s+\d|$)|$)/i);
      if (toOnly) {
        const tm = matchOneWithWasmOrTS(wasm, toOnly[1], context.accounts);
        if (tm.idx >= 0 && context.accounts[tm.idx] !== accountName) {
          transferAccountName = context.accounts[tm.idx];
        }
      }
    }
  }

  // Split detection (e.g. "500 total, 200 food, 300 fuel")
  const splits =
    txType !== 'TRANSFER' && (hasSplitHint || /[,;\n]/.test(text))
      ? parseSplits(wasm, text, amount, context.categories)
      : undefined;
  const isSplit = Boolean(splits && splits.length >= 2);
  if (isSplit && splits) {
    const splitSum = Math.round(splits.reduce((s, i) => s + i.amount, 0) * 100) / 100;
    if (!amount || amount <= 0) amount = splitSum;
    confidence = Math.min(100, confidence + 10);
  }

  // Grocery / Virtual Pantry item extraction (reuses offline pantry-parser)
  let pantryItems: ExtractedPantryItem[] | undefined;
  if (txType === 'EXPENSE') {
    const pantry = parseGroceryDescription(text);
    const matched = pantry.items.filter((i) => i.matchedCatalog);
    if (matched.length > 0) {
      pantryItems = matched.map((p) => ({
        canonicalName: p.canonicalName,
        pantryCategory: p.pantryCategory,
        quantity: p.quantity,
        baseUnit: p.baseUnit,
        rawQuantity: p.rawQuantity,
        price: p.price,
      }));
    }
  }

  const description = buildCleanDescription(text, context.accounts);

  // If literally nothing useful was extracted, return null
  if (!amount && !categoryName && !accountName && !pantryItems) {
    return null;
  }

  return {
    amount,
    date,
    description,
    type: txType,
    categoryName,
    accountName,
    transferAccountName,
    isSplit: isSplit || undefined,
    splits: isSplit ? splits : undefined,
    pantryItems,
    confidence,
    source,
  };
}

export async function parseTransactionSmart(
  rawText: string,
  context: SmartAddContext,
  wasmOverride?: SmartAddWasmExports | null,
): Promise<ParseResult | null> {
  if (wasmOverride === undefined && !loader.get()) {
    await loadSmartAddWasm();
  }
  return parseTransactionSmartSync(rawText, context, wasmOverride);
}

/**
 * Extracts a single monetary amount (in rupees) using Blood Wasm `sa_extract_amount_paise`
 * with TS fallback. Automatically ignores grocery quantities (e.g. 2kg, 500ml) and dates.
 */
export function extractAmountLocal(
  text: string,
  wasmOverride?: SmartAddWasmExports | null,
): number | undefined {
  const cleaned = text.trim();
  if (!cleaned) return undefined;
  const wasm = wasmOverride !== undefined ? wasmOverride : loader.get();
  const paise = extractAmountPaiseWithWasmOrTS(wasm, cleaned);
  return paise > BigInt(0) ? fromPaiseRound2(paise) : undefined;
}

/**
 * Local Wasm-first category suggestion for a transaction description.
 * Used by TransactionModal on blur without any network call.
 */
export function suggestCategoryLocal(
  description: string,
  categories: string[],
  wasmOverride?: SmartAddWasmExports | null,
): string | null {
  const text = description.trim();
  if (!text || categories.length === 0) return null;

  const wasm = wasmOverride !== undefined ? wasmOverride : loader.get();
  const direct = matchOneWithWasmOrTS(wasm, text, categories);
  if (direct.idx >= 0 && direct.score >= 70) {
    return categories[direct.idx];
  }

  const grp = wasm
    ? withWasmAlloc(wasm, encoder.encode(text).byteLength, (pPtr) => {
        const b = encoder.encode(text);
        writeWasmBytes(wasm, pPtr, b);
        return wasm.sa_suggest_category_group(pPtr, b.byteLength);
      })
    : suggestGroupTS(text);

  return resolveCategoryByGroup(grp, categories) || null;
}
