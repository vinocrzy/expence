'use server';

import { GoogleGenerativeAI } from '@google/generative-ai';
import type { PantryBaseUnit, PantryCategory } from '@/lib/db-types';

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY || '');

const MODELS_TO_TRY = ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-1.5-flash'];

export interface ExtractedPantryItem {
  canonicalName: string;
  pantryCategory: PantryCategory;
  quantity?: number;
  baseUnit?: PantryBaseUnit;
  rawQuantity?: string;
  price?: number;
}

export interface ParseResult {
  amount?: number;
  date?: string; // YYYY-MM-DD
  description?: string;
  type?: 'EXPENSE' | 'INCOME' | 'TRANSFER' | 'INVESTMENT' | 'DEBT';
  categoryName?: string;
  accountName?: string;
  isSplit?: boolean;
  splits?: Array<{
    amount: number;
    categoryName?: string;
    note?: string;
  }>;
  pantryItems?: ExtractedPantryItem[];
}

export interface ReceiptParseResult {
  storeName?: string;
  date?: string; // YYYY-MM-DD
  totalAmount?: number;
  items: ExtractedPantryItem[];
}

const VALID_PANTRY_CATEGORIES = new Set<PantryCategory>([
  'GROCERIES',
  'VEGETABLES',
  'FRUITS',
  'NON_VEG',
  'DAIRY',
  'ESSENTIALS',
]);

const VALID_BASE_UNITS = new Set<PantryBaseUnit>(['g', 'ml', 'pcs', 'pack']);

function sanitizePantryItems(raw: unknown): ExtractedPantryItem[] {
  if (!Array.isArray(raw)) return [];
  const clean: ExtractedPantryItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const name = typeof rec.canonicalName === 'string' ? rec.canonicalName.trim() : '';
    if (!name) continue;
    const cat =
      typeof rec.pantryCategory === 'string' &&
      VALID_PANTRY_CATEGORIES.has(rec.pantryCategory as PantryCategory)
        ? (rec.pantryCategory as PantryCategory)
        : 'GROCERIES';
    const unit =
      typeof rec.baseUnit === 'string' && VALID_BASE_UNITS.has(rec.baseUnit as PantryBaseUnit)
        ? (rec.baseUnit as PantryBaseUnit)
        : undefined;
    const qty =
      typeof rec.quantity === 'number' && Number.isFinite(rec.quantity) && rec.quantity > 0
        ? rec.quantity
        : undefined;
    const price =
      typeof rec.price === 'number' && Number.isFinite(rec.price) && rec.price >= 0
        ? rec.price
        : undefined;
    clean.push({
      canonicalName: name,
      pantryCategory: cat,
      quantity: qty,
      baseUnit: qty !== undefined ? unit : unit,
      rawQuantity: typeof rec.rawQuantity === 'string' ? rec.rawQuantity.trim() : undefined,
      price,
    });
  }
  return clean;
}

function cleanJsonResponse(text: string): string {
  return text.replace(/```json/gi, '').replace(/```/g, '').trim();
}

async function generateWithFallback(parts: any[]): Promise<string | null> {
  if (!process.env.GEMINI_API_KEY) {
    console.error('GEMINI_API_KEY is missing');
    return null;
  }

  let result;
  for (const modelName of MODELS_TO_TRY) {
    try {
      const model = genAI.getGenerativeModel({ model: modelName });
      result = await model.generateContent(parts);
      break;
    } catch (e: any) {
      if (e.message?.includes('404') || e.message?.includes('not found')) {
        console.warn(`Model ${modelName} not found, trying next...`);
        continue;
      }
      throw e;
    }
  }

  if (!result) {
    throw new Error('404 Model not found: All attempted Gemini models failed.');
  }

  const response = await result.response;
  return cleanJsonResponse(response.text());
}

function handleGeminiError(error: any, context: string) {
  if (
    error.message?.includes('API key not valid') ||
    error.toString().includes('API_KEY_INVALID')
  ) {
    console.error(`${context}: Invalid API Key.`);
    return;
  }
  if (error.message?.includes('404') || error.message?.includes('not found')) {
    console.error(`${context}: Gemini model not found.`);
    return;
  }
  console.error(`${context}:`, error);
}

export async function isGeminiConfigured(): Promise<boolean> {
  return !!process.env.GEMINI_API_KEY;
}

export async function parseTransactionWithGemini(
  text: string,
  context: { categories: string[]; accounts: string[] },
): Promise<ParseResult | null> {
  if (!process.env.GEMINI_API_KEY) {
    console.error('GEMINI_API_KEY is missing');
    return null;
  }

  try {
    const prompt = `
    You are a financial and grocery-inventory assistant. Parse the following natural language transaction into a structured JSON object.

    User Input: "${text}"

    Context:
    - Available Categories: ${context.categories.join(', ')}
    - Available Accounts: ${context.accounts.join(', ')}

    Rules:
    1. Extract 'amount', 'date' (YYYY-MM-DD, default to today if not specified), 'description', 'type' (EXPENSE, INCOME, TRANSFER, INVESTMENT, DEBT).
    2. Match 'categoryName' from the provided list if possible. If not found, use a reasonable guess or leave empty.
    3. Match 'accountName' from the provided list.
    4. If the input implies multiple items with specific amounts for different categories (e.g. "500 total, 200 for food, 300 for fuel"), set 'isSplit' to true and fill 'splits' array. Sum of splits must equal total amount.
    5. If this is a raw grocery/vegetable/fruit/dairy/non-veg/household-essential purchase (NOT cooked restaurant food or dining out), ALSO populate 'pantryItems' with normalized individual items:
       - canonicalName: clean singular/common English name (e.g. "Onion", "Tomato", "Milk", "Eggs", "Chicken", "Rice", "Cooking Oil").
       - pantryCategory: one of GROCERIES, VEGETABLES, FRUITS, NON_VEG, DAIRY, ESSENTIALS.
       - Normalize units to base units: kg -> g (multiply by 1000), L/litre -> ml (multiply by 1000), dozen -> pcs (multiply by 12).
       - Omit 'quantity' if not explicitly mentioned. Include 'rawQuantity' (e.g. "2 kg") and 'price' if mentioned.
    6. Return ONLY the raw JSON object, no markdown formatting.

    JSON Structure:
    {
      "amount": number,
      "date": "YYYY-MM-DD",
      "description": "string",
      "type": "string",
      "categoryName": "string",
      "accountName": "string",
      "isSplit": boolean,
      "splits": [ { "amount": number, "categoryName": "string", "note": "string" } ],
      "pantryItems": [
        {
          "canonicalName": "string",
          "pantryCategory": "GROCERIES|VEGETABLES|FRUITS|NON_VEG|DAIRY|ESSENTIALS",
          "quantity": number,
          "baseUnit": "g|ml|pcs|pack",
          "rawQuantity": "string",
          "price": number
        }
      ]
    }
    `;

    const raw = await generateWithFallback([prompt]);
    if (!raw) return null;

    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      ...(parsed as ParseResult),
      pantryItems: sanitizePantryItems(parsed.pantryItems),
    };
  } catch (error: any) {
    handleGeminiError(error, 'Gemini Parse Error');
    return null;
  }
}

export async function parseGroceryReceiptWithGemini(input: {
  text?: string;
  imageBase64?: string;
  mimeType?: string;
}): Promise<ReceiptParseResult | null> {
  if (!process.env.GEMINI_API_KEY) {
    return null;
  }

  const hasText = Boolean(input.text?.trim());
  const hasImage = Boolean(input.imageBase64 && input.mimeType);
  if (!hasText && !hasImage) return null;

  try {
    const prompt = `
    You are a smart grocery receipt parser for an Indian household pantry app.
    Extract all individual grocery, vegetable, fruit, dairy, non-vegetarian, and household essential items from the provided receipt text or order screenshot.

    Rules:
    1. Ignore taxes, delivery fees, handling charges, discounts, coupons, tips, and order totals in the 'items' list.
    2. Normalize each item:
       - canonicalName: clean common English name (e.g. "Onion", "Tomato", "Toor Dal", "Wheat Flour", "Chicken", "Eggs", "Milk", "Dishwash Liquid"). Remove brand clutter unless helpful.
       - pantryCategory: strictly one of GROCERIES, VEGETABLES, FRUITS, NON_VEG, DAIRY, ESSENTIALS.
       - Normalize units: kg -> g (x1000), L/litre -> ml (x1000), dozen -> pcs (x12). Keep g, ml, pcs, or pack.
       - rawQuantity: original display string (e.g. "1 kg", "500 ml", "1 pack").
       - price: line item price as number if visible.
    3. Extract 'storeName', 'date' (YYYY-MM-DD if visible), and 'totalAmount' (final grand total number if visible).
    4. Return ONLY raw JSON with no markdown code fences.

    JSON Structure:
    {
      "storeName": "string",
      "date": "YYYY-MM-DD",
      "totalAmount": number,
      "items": [
        {
          "canonicalName": "string",
          "pantryCategory": "GROCERIES|VEGETABLES|FRUITS|NON_VEG|DAIRY|ESSENTIALS",
          "quantity": number,
          "baseUnit": "g|ml|pcs|pack",
          "rawQuantity": "string",
          "price": number
        }
      ]
    }
    ${hasText ? `\nReceipt / Order Text:\n"""\n${input.text!.trim()}\n"""` : ''}
    `;

    const parts: any[] = [prompt];
    if (hasImage) {
      parts.push({
        inlineData: {
          data: input.imageBase64!,
          mimeType: input.mimeType!,
        },
      });
    }

    const raw = await generateWithFallback(parts);
    if (!raw) return null;

    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      storeName: typeof parsed.storeName === 'string' ? parsed.storeName.trim() : undefined,
      date: typeof parsed.date === 'string' ? parsed.date.trim() : undefined,
      totalAmount:
        typeof parsed.totalAmount === 'number' && Number.isFinite(parsed.totalAmount)
          ? parsed.totalAmount
          : undefined,
      items: sanitizePantryItems(parsed.items),
    };
  } catch (error: any) {
    handleGeminiError(error, 'Gemini Receipt Parse Error');
    return null;
  }
}
