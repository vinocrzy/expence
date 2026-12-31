/**
 * Smart Split Transaction Utilities
 * Pure, framework-agnostic helpers shared across TransactionModal, Daily Tally,
 * Budget Engine, Analytics, Reports, and Transaction list/card views.
 */

import type { Category, Transaction, TransactionSplit } from './db-types';

export const SPLIT_EPSILON = 0.01;

export const roundCurrency = (n: number): number => {
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
};

export const generateSplitId = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `split_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
};

export const createEmptySplit = (
  amount: number = 0,
  categoryId: string = '',
  note: string = '',
  subCategoryId?: string
): TransactionSplit => ({
  id: generateSplitId(),
  amount: roundCurrency(amount),
  categoryId,
  ...(subCategoryId ? { subCategoryId } : {}),
  note,
});

export interface SplitPiece {
  amount: number;
  categoryId: string;
  subCategoryId?: string;
  note?: string;
}

/**
 * Returns the normalized category allocations for any transaction.
 * For split transactions, yields each split item. Otherwise yields the single transaction.
 */
export function getSplitPieces(
  tx: Pick<Transaction, 'amount' | 'categoryId' | 'subCategoryId' | 'isSplit' | 'splits'>
): SplitPiece[] {
  if (tx.isSplit && tx.splits && tx.splits.length > 0) {
    return tx.splits.map((s) => ({
      amount: Number(s.amount) || 0,
      categoryId: s.categoryId || 'uncategorized',
      subCategoryId: s.subCategoryId,
      note: s.note,
    }));
  }
  return [
    {
      amount: Number(tx.amount) || 0,
      categoryId: tx.categoryId || 'uncategorized',
      subCategoryId: tx.subCategoryId,
    },
  ];
}

/**
 * Returns the portion of a transaction belonging to `trackedCategoryIds`.
 * If `trackedCategoryIds` is null, returns the full transaction amount.
 */
export function getSplitCategoryAmount(
  tx: Pick<Transaction, 'amount' | 'categoryId' | 'subCategoryId' | 'isSplit' | 'splits'>,
  trackedCategoryIds: Set<string> | null
): number {
  if (!trackedCategoryIds) return Number(tx.amount) || 0;
  return getSplitPieces(tx).reduce(
    (sum, piece) => (trackedCategoryIds.has(piece.categoryId) ? sum + piece.amount : sum),
    0
  );
}

/**
 * True if a transaction directly or via any split matches one of `categoryIds`.
 */
export function transactionMatchesCategories(
  tx: Pick<Transaction, 'categoryId' | 'isSplit' | 'splits'>,
  categoryIds: string[]
): boolean {
  if (!categoryIds || categoryIds.length === 0) return true;
  if (tx.isSplit && tx.splits && tx.splits.length > 0) {
    return tx.splits.some((s) => categoryIds.includes(s.categoryId || ''));
  }
  return categoryIds.includes(tx.categoryId || '');
}

/**
 * Sum of split line items, rounded to 2 decimal places (avoids float drift).
 */
export function sumSplits(splits: Pick<TransactionSplit, 'amount'>[]): number {
  return roundCurrency(
    splits.reduce((sum, s) => {
      const val = Number(s.amount);
      return sum + (Number.isFinite(val) && val > 0 ? val : 0);
    }, 0)
  );
}

export interface SplitSummary {
  total: number;
  sum: number;
  remaining: number;
  isBalanced: boolean;
  isOverAllocated: boolean;
  isUnderAllocated: boolean;
  hasInvalidAmount: boolean;
  hasMissingCategory: boolean;
  hasDuplicateCategories: boolean;
  percentAllocated: number;
  isValid: boolean;
  errorMessage: string | null;
}

/**
 * Computes live allocation math and validation status for a split editor.
 */
export function computeSplitSummary(
  totalAmount: number,
  splits: TransactionSplit[],
  options?: { minSplits?: number }
): SplitSummary {
  const minSplits = options?.minSplits ?? 2;
  const total = roundCurrency(Number.isFinite(totalAmount) && totalAmount > 0 ? totalAmount : 0);
  const sum = sumSplits(splits);
  const rawRemaining = roundCurrency(total - sum);
  const isBalanced = total > 0 && Math.abs(rawRemaining) < SPLIT_EPSILON;
  const remaining = isBalanced ? 0 : rawRemaining;
  const isOverAllocated = remaining < -SPLIT_EPSILON;
  const isUnderAllocated = total > 0 && remaining > SPLIT_EPSILON;
  const hasInvalidAmount = splits.some(
    (s) => !Number.isFinite(Number(s.amount)) || Number(s.amount) <= 0
  );
  const hasMissingCategory = splits.some((s) => !s.categoryId);

  const seenKeys = new Set<string>();
  let hasDuplicateCategories = false;
  for (const s of splits) {
    if (!s.categoryId) continue;
    const key = `${s.categoryId}::${s.subCategoryId || ''}`;
    if (seenKeys.has(key)) {
      hasDuplicateCategories = true;
      break;
    }
    seenKeys.add(key);
  }

  let errorMessage: string | null = null;
  if (total <= 0) {
    errorMessage = 'Enter a total amount greater than 0';
  } else if (splits.length < minSplits) {
    errorMessage = `Add at least ${minSplits} split items`;
  } else if (hasInvalidAmount) {
    errorMessage = 'Each split item must have an amount greater than 0';
  } else if (hasMissingCategory) {
    errorMessage = 'Select a category for every split item';
  } else if (isOverAllocated) {
    errorMessage = `Split total exceeds transaction total by ${Math.abs(remaining).toFixed(2)}`;
  } else if (isUnderAllocated) {
    errorMessage = `${remaining.toFixed(2)} is still unallocated`;
  }

  const percentAllocated = total > 0 ? Math.min(100, Math.max(0, (sum / total) * 100)) : 0;

  return {
    total,
    sum,
    remaining,
    isBalanced,
    isOverAllocated,
    isUnderAllocated,
    hasInvalidAmount,
    hasMissingCategory,
    hasDuplicateCategories,
    percentAllocated,
    isValid: errorMessage === null,
    errorMessage,
  };
}

/**
 * Splits `totalAmount` equally across all rows, assigning any rounding remainder
 * to the last row so the sum matches `totalAmount` exactly.
 */
export function distributeEqually(
  totalAmount: number,
  splits: TransactionSplit[]
): TransactionSplit[] {
  const count = splits.length;
  const total = roundCurrency(totalAmount);
  if (count === 0 || total <= 0) return splits;

  const base = Math.floor((total / count) * 100) / 100;
  let allocated = 0;

  return splits.map((split, index) => {
    if (index === count - 1) {
      return { ...split, amount: roundCurrency(total - allocated) };
    }
    allocated = roundCurrency(allocated + base);
    return { ...split, amount: base };
  });
}

/**
 * Assigns the remaining unallocated amount to an existing row (`targetId`)
 * or appends a new row carrying that remainder.
 */
export function allocateRemainder(
  totalAmount: number,
  splits: TransactionSplit[],
  targetId?: string,
  fallbackCategoryId: string = ''
): TransactionSplit[] {
  const total = roundCurrency(totalAmount);
  if (targetId) {
    const othersSum = sumSplits(splits.filter((s) => s.id !== targetId));
    const needed = roundCurrency(Math.max(0, total - othersSum));
    return splits.map((s) => (s.id === targetId ? { ...s, amount: needed } : s));
  }
  const currentSum = sumSplits(splits);
  const remaining = roundCurrency(total - currentSum);
  if (remaining <= 0) return splits;
  return [...splits, createEmptySplit(remaining, fallbackCategoryId, '')];
}

/**
 * Merges rows that share the same categoryId + subCategoryId, combining their
 * amounts and joining distinct notes with ", ".
 */
export function mergeDuplicateSplits(splits: TransactionSplit[]): TransactionSplit[] {
  const grouped = new Map<string, TransactionSplit>();

  for (const s of splits) {
    const key = s.categoryId ? `${s.categoryId}::${s.subCategoryId || ''}` : `__empty_${s.id}`;
    const existing = grouped.get(key);
    const cleanNote = (s.note || '').trim();
    if (!existing) {
      grouped.set(key, {
        ...s,
        amount: roundCurrency(Number(s.amount) || 0),
        note: cleanNote,
      });
    } else {
      const existingNotes = (existing.note || '')
        .split(',')
        .map((n) => n.trim())
        .filter(Boolean);
      if (cleanNote && !existingNotes.includes(cleanNote)) {
        existingNotes.push(cleanNote);
      }
      grouped.set(key, {
        ...existing,
        amount: roundCurrency((Number(existing.amount) || 0) + (Number(s.amount) || 0)),
        note: existingNotes.join(', '),
      });
    }
  }

  return Array.from(grouped.values());
}

/**
 * Cleans split rows before saving to PouchDB.
 */
export function normalizeSplits(splits: TransactionSplit[]): TransactionSplit[] {
  return splits.map((s) => {
    const trimmedNote = s.note?.trim();
    return {
      id: s.id || generateSplitId(),
      amount: roundCurrency(Number(s.amount) || 0),
      categoryId: s.categoryId,
      ...(s.subCategoryId ? { subCategoryId: s.subCategoryId } : {}),
      ...(trimmedNote ? { note: trimmedNote } : {}),
    };
  });
}

/**
 * Validates a split transaction payload before persisting.
 */
export function validateSplitPayload(
  totalAmount: number,
  splits: TransactionSplit[] | undefined,
  options?: { minSplits?: number }
): { valid: boolean; error?: string } {
  if (!splits || splits.length === 0) {
    return { valid: false, error: 'Split transaction requires at least two split items.' };
  }
  const summary = computeSplitSummary(totalAmount, splits, options);
  return summary.isValid ? { valid: true } : { valid: false, error: summary.errorMessage || 'Invalid split' };
}

/**
 * Resolves a human-readable category label for a split line (e.g. "Groceries › Fruits").
 */
export function getSplitCategoryLabel(
  split: Pick<TransactionSplit, 'categoryId' | 'subCategoryId'>,
  categories: Category[]
): string {
  const cat = categories.find((c) => c.id === split.categoryId);
  if (!cat) return 'Uncategorized';
  if (split.subCategoryId && cat.subCategories?.length) {
    const sub = cat.subCategories.find((sc) => sc.id === split.subCategoryId);
    if (sub) return `${cat.name} › ${sub.name}`;
  }
  return cat.name;
}

/**
 * Compact preview string for TransactionCard / TransactionList / Shared views.
 * e.g. "Split · Fruits, Vegetables +2"
 */
export function getSplitPreviewLabel(
  splits: TransactionSplit[] | undefined,
  categories: Category[],
  maxNames: number = 2
): string {
  if (!splits || splits.length === 0) return 'Split Transaction';

  const uniqueNames: string[] = [];
  for (const s of splits) {
    const cat = categories.find((c) => c.id === s.categoryId);
    let label = cat?.name || 'Uncategorized';
    if (s.subCategoryId && cat?.subCategories?.length) {
      const sub = cat.subCategories.find((sc) => sc.id === s.subCategoryId);
      if (sub) label = sub.name;
    }
    if (!uniqueNames.includes(label)) {
      uniqueNames.push(label);
    }
  }

  if (uniqueNames.length === 0) return `Split (${splits.length})`;
  const shown = uniqueNames.slice(0, maxNames).join(', ');
  const rest = uniqueNames.length - maxNames;
  return rest > 0 ? `Split · ${shown} +${rest}` : `Split · ${shown}`;
}

// ── Offline Smart Category Suggestion ───────────────────────────────────────

export interface SplitCategorySuggestion {
  categoryId: string;
  subCategoryId?: string;
  reason: 'name' | 'history' | 'keyword';
}

const KEYWORD_GROUPS: Array<{ keywords: string[]; categoryHints: string[] }> = [
  {
    keywords: ['fruit', 'apple', 'banana', 'orange', 'mango', 'grape', 'berry', 'melon', 'papaya', 'pomegranate', 'kiwi', 'pear', 'guava'],
    categoryHints: ['fruit', 'produce', 'fresh', 'grocer'],
  },
  {
    keywords: ['veg', 'veggie', 'vegetable', 'tomato', 'onion', 'potato', 'carrot', 'spinach', 'greens', 'coriander', 'pepper', 'beans', 'okra', 'cabbage', 'cauliflower', 'garlic', 'ginger', 'lemon', 'chilli', 'broccoli', 'mushroom'],
    categoryHints: ['veg', 'produce', 'fresh', 'grocer'],
  },
  {
    keywords: ['chicken', 'mutton', 'lamb', 'fish', 'salmon', 'prawn', 'shrimp', 'crab', 'meat', 'poultry', 'egg', 'non veg', 'nonveg'],
    categoryHints: ['non veg', 'non-veg', 'nonveg', 'meat', 'poultry', 'fish', 'protein', 'grocer'],
  },
  {
    keywords: ['milk', 'curd', 'yogurt', 'paneer', 'cheese', 'butter', 'ghee', 'egg', 'bread', 'rice', 'dal', 'lentil', 'atta', 'flour', 'oil', 'sugar', 'salt', 'tea', 'coffee', 'spice', 'masala', 'pasta', 'noodle', 'oats', 'cereal', 'grocer', 'supermarket', 'mart', 'ration', 'provision', 'kitchen', 'staple'],
    categoryHints: ['grocer', 'dairy', 'pantry', 'food', 'supermarket', 'provision'],
  },
  {
    keywords: ['soap', 'detergent', 'shampoo', 'conditioner', 'toothpaste', 'brush', 'tissue', 'paper', 'towel', 'cleaner', 'floor', 'dish', 'vim', 'harpic', 'mop', 'broom', 'bucket', 'trash', 'garbage', 'foil', 'wrap', 'bulb', 'battery', 'candle', 'mosquito', 'household', 'home'],
    categoryHints: ['household', 'home', 'cleaning', 'toilet', 'personal', 'essentials', 'utilities'],
  },
  {
    keywords: ['snack', 'chips', 'biscuit', 'cookie', 'chocolate', 'candy', 'ice cream', 'juice', 'soda', 'drink', 'beverage', 'bakery', 'cake'],
    categoryHints: ['snack', 'food', 'dining', 'grocer', 'beverage', 'bakery'],
  },
  {
    keywords: ['medicine', 'tablet', 'syrup', 'vitamin', 'pharmacy', 'medical', 'bandage', 'first aid', 'ointment', 'clinic', 'health'],
    categoryHints: ['health', 'medical', 'pharmacy', 'medicine'],
  },
  {
    keywords: ['diaper', 'formula', 'wipes', 'baby', 'toy'],
    categoryHints: ['baby', 'kids', 'child', 'family', 'household'],
  },
  {
    keywords: ['pet', 'dog', 'cat', 'litter', 'kibble'],
    categoryHints: ['pet'],
  },
  {
    keywords: ['lotion', 'cream', 'facewash', 'makeup', 'skincare', 'perfume', 'deodorant', 'razor', 'sanitary', 'cosmetic'],
    categoryHints: ['personal', 'care', 'beauty', 'groom', 'toilet'],
  },
  {
    keywords: ['pen', 'notebook', 'paper', 'folder', 'stationery', 'book', 'marker'],
    categoryHints: ['stationery', 'office', 'education', 'books', 'shopping'],
  },
];

const normalizeText = (s: string) => s.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * Suggests the best matching category (and optional sub-category) for a split note,
 * working 100% offline using category names, household history, and supermarket keywords.
 */
export function suggestCategoryForSplitNote(
  note: string,
  categories: Category[],
  recentTransactions: Transaction[] = []
): SplitCategorySuggestion | null {
  const query = normalizeText(note);
  if (!query || query.length < 2 || categories.length === 0) return null;

  const activeCategories = categories.filter((c) => c.isActive !== false);
  const validCatIds = new Set(activeCategories.map((c) => c.id));

  // 1. Exact / substring match on sub-category names first (more specific!)
  for (const cat of activeCategories) {
    for (const sub of cat.subCategories || []) {
      const subName = normalizeText(sub.name);
      if (subName && (query.includes(subName) || (query.length >= 3 && subName.includes(query)))) {
        return { categoryId: cat.id, subCategoryId: sub.id, reason: 'name' };
      }
    }
  }

  // 2. Exact / substring match on category names
  for (const cat of activeCategories) {
    const catName = normalizeText(cat.name);
    if (catName && (query.includes(catName) || (query.length >= 3 && catName.includes(query)))) {
      return { categoryId: cat.id, reason: 'name' };
    }
  }

  // 3. History match from past split notes and descriptions
  if (recentTransactions.length > 0) {
    const hitCounts = new Map<string, { categoryId: string; subCategoryId?: string; count: number }>();
    const bump = (catId: string, subId?: string) => {
      if (!validCatIds.has(catId)) return;
      const key = `${catId}::${subId || ''}`;
      const existing = hitCounts.get(key);
      if (existing) existing.count += 1;
      else hitCounts.set(key, { categoryId: catId, subCategoryId: subId, count: 1 });
    };

    for (const tx of recentTransactions) {
      if (tx.isSplit && tx.splits) {
        for (const s of tx.splits) {
          const sNote = normalizeText(s.note || '');
          if (sNote && (sNote === query || sNote.includes(query) || (sNote.length >= 3 && query.includes(sNote)))) {
            bump(s.categoryId, s.subCategoryId);
          }
        }
      } else if (tx.categoryId && tx.description) {
        const desc = normalizeText(tx.description);
        if (desc && (desc === query || (query.length >= 3 && desc.includes(query)))) {
          bump(tx.categoryId, tx.subCategoryId);
        }
      }
    }

    const best = Array.from(hitCounts.values()).sort((a, b) => b.count - a.count)[0];
    if (best) {
      return { categoryId: best.categoryId, subCategoryId: best.subCategoryId, reason: 'history' };
    }
  }

  // 4. Built-in supermarket/everyday keyword map matched against user's real categories/sub-categories
  for (const group of KEYWORD_GROUPS) {
    const matchedKeyword = group.keywords.some((kw) => query.includes(kw));
    if (!matchedKeyword) continue;

    for (const hint of group.categoryHints) {
      // Prefer sub-category match (e.g., Groceries > Fruits)
      for (const cat of activeCategories) {
        const sub = (cat.subCategories || []).find((sc) => normalizeText(sc.name).includes(hint));
        if (sub) {
          return { categoryId: cat.id, subCategoryId: sub.id, reason: 'keyword' };
        }
      }
      // Then parent category match (e.g., Fruits, Vegetables, Household)
      const cat = activeCategories.find((c) => normalizeText(c.name).includes(hint));
      if (cat) {
        return { categoryId: cat.id, reason: 'keyword' };
      }
    }
  }

  return null;
}

/**
 * Generates a neat default description for a split transaction when user leaves description blank.
 */
export function buildDefaultSplitDescription(
  splits: TransactionSplit[],
  categories: Category[]
): string {
  if (!splits.length) return 'Split Transaction';
  const labels = splits
    .map((s) => {
      const cat = categories.find((c) => c.id === s.categoryId);
      if (s.subCategoryId && cat?.subCategories?.length) {
        const sub = cat.subCategories.find((sc) => sc.id === s.subCategoryId);
        if (sub) return sub.name;
      }
      return cat?.name;
    })
    .filter((x): x is string => Boolean(x));

  const unique = Array.from(new Set(labels));
  if (unique.length === 0) return 'Split Transaction';
  if (unique.length <= 2) return unique.join(' & ');
  return `${unique[0]}, ${unique[1]} +${unique.length - 2}`;
}
