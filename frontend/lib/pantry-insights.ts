/**
 * pantry-insights.ts
 *
 * Pure, framework-agnostic intelligence helpers for Virtual Pantry Phase 3:
 *  • Freshness check-in nudges ("Still have / Low / Out?")
 *  • Auto-generated Shopping List from OUT / LOW / overdue items
 *  • Per-item unit price trends & inflation alerts
 *  • Category spend & reorder-cadence summaries
 *
 * Zero React or DB imports — safe in components, hooks, workers, and tests.
 */

import type {
  PantryBaseUnit,
  PantryCategory,
  PantryItem,
  PantryLedgerEntry,
} from './db-types';
import {
  formatPantryQuantity,
  getDaysSincePurchase,
  getFreshnessState,
  PANTRY_CATEGORIES,
  PANTRY_CATEGORY_META,
} from './pantry-parser';

const round2 = (n: number): number => Math.round(n * 100) / 100;

// ─────────────────────────────────────────────────────────────────────────────
// FRESHNESS CHECK-IN NUDGES
// ─────────────────────────────────────────────────────────────────────────────

export interface CheckInCandidate {
  item: PantryItem;
  daysSince: number;
  expectedDays: number;
  urgencyRatio: number; // >= 0.7 for CHECK_SOON, >= 1.0 for LIKELY_OUT
  state: 'CHECK_SOON' | 'LIKELY_OUT';
}

/**
 * Finds IN_STOCK items that are approaching or past their expected shelf life /
 * learned reorder cadence, skipping items the user recently confirmed ("Still have").
 */
export function getCheckInCandidates(
  items: PantryItem[],
  now: Date = new Date(),
  limit: number = 6,
): CheckInCandidate[] {
  const candidates: CheckInCandidate[] = [];

  for (const item of items) {
    if (item.status !== 'IN_STOCK') continue;
    const freshness = getFreshnessState(item, now);
    if (freshness.daysSince === null) continue;
    if (freshness.state !== 'CHECK_SOON' && freshness.state !== 'LIKELY_OUT') continue;

    // Respect recent "Still have" confirmations (snooze for 3 days or 50% of shelf life)
    if (item.lastCheckedDate) {
      const daysSinceCheck = getDaysSincePurchase(item.lastCheckedDate, now);
      const snoozeDays = Math.max(2, Math.min(5, Math.floor(freshness.expectedDays * 0.5)));
      if (daysSinceCheck !== null && daysSinceCheck < snoozeDays) {
        continue;
      }
    }

    const urgencyRatio =
      freshness.expectedDays > 0 ? freshness.daysSince / freshness.expectedDays : 1;

    candidates.push({
      item,
      daysSince: freshness.daysSince,
      expectedDays: freshness.expectedDays,
      urgencyRatio: round2(urgencyRatio),
      state: freshness.state,
    });
  }

  return candidates
    .sort((a, b) => b.urgencyRatio - a.urgencyRatio || b.daysSince - a.daysSince)
    .slice(0, limit);
}

// ─────────────────────────────────────────────────────────────────────────────
// AUTO SHOPPING LIST
// ─────────────────────────────────────────────────────────────────────────────

export type ShoppingReason = 'OUT_OF_STOCK' | 'RUNNING_LOW' | 'OVERDUE';

export interface ShoppingListItem {
  item: PantryItem;
  reason: ShoppingReason;
  priority: number; // 1 = highest
  estimatedPrice?: number;
  daysSincePurchase: number | null;
  expectedDays: number;
  suggestedQuantity?: number;
  suggestedUnit?: PantryBaseUnit;
}

export interface ShoppingListSummary {
  items: ShoppingListItem[];
  outCount: number;
  lowCount: number;
  overdueCount: number;
  estimatedTotal: number;
}

/**
 * Generates a prioritized shopping list from OUT, LOW, and overdue staple items.
 */
export function buildShoppingList(
  items: PantryItem[],
  now: Date = new Date(),
): ShoppingListSummary {
  const list: ShoppingListItem[] = [];

  for (const item of items) {
    const freshness = getFreshnessState(item, now);

    if (item.status === 'OUT') {
      list.push({
        item,
        reason: 'OUT_OF_STOCK',
        priority: 1,
        estimatedPrice: item.lastTotalPrice,
        daysSincePurchase: freshness.daysSince,
        expectedDays: freshness.expectedDays,
        suggestedQuantity: item.lastRawQuantity ? undefined : undefined,
        suggestedUnit: item.baseUnit,
      });
      continue;
    }

    if (item.status === 'LOW') {
      list.push({
        item,
        reason: 'RUNNING_LOW',
        priority: 2,
        estimatedPrice: item.lastTotalPrice,
        daysSincePurchase: freshness.daysSince,
        expectedDays: freshness.expectedDays,
        suggestedUnit: item.baseUnit,
      });
      continue;
    }

    // Only auto-suggest overdue IN_STOCK items when they are staples or have learned cadence
    if (
      item.status === 'IN_STOCK' &&
      (item.isStaple || item.avgReorderDays !== undefined) &&
      freshness.state === 'LIKELY_OUT'
    ) {
      // Skip if user explicitly checked it recently
      if (item.lastCheckedDate) {
        const daysSinceCheck = getDaysSincePurchase(item.lastCheckedDate, now);
        if (daysSinceCheck !== null && daysSinceCheck < 3) continue;
      }
      list.push({
        item,
        reason: 'OVERDUE',
        priority: 3,
        estimatedPrice: item.lastTotalPrice,
        daysSincePurchase: freshness.daysSince,
        expectedDays: freshness.expectedDays,
        suggestedUnit: item.baseUnit,
      });
    }
  }

  list.sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    if (a.item.pantryCategory !== b.item.pantryCategory) {
      return a.item.pantryCategory.localeCompare(b.item.pantryCategory);
    }
    return a.item.canonicalName.localeCompare(b.item.canonicalName);
  });

  const estimatedTotal = round2(
    list.reduce((sum, entry) => sum + (entry.estimatedPrice ?? 0), 0),
  );

  return {
    items: list,
    outCount: list.filter((i) => i.reason === 'OUT_OF_STOCK').length,
    lowCount: list.filter((i) => i.reason === 'RUNNING_LOW').length,
    overdueCount: list.filter((i) => i.reason === 'OVERDUE').length,
    estimatedTotal,
  };
}

/**
 * Formats checked shopping list items as clean copyable text for WhatsApp/Notes.
 */
export function formatShoppingListText(items: ShoppingListItem[]): string {
  if (items.length === 0) return '';
  const byCategory = new Map<PantryCategory, ShoppingListItem[]>();
  for (const entry of items) {
    const arr = byCategory.get(entry.item.pantryCategory) ?? [];
    arr.push(entry);
    byCategory.set(entry.item.pantryCategory, arr);
  }

  const sections: string[] = ['Grocery List:'];
  for (const cat of PANTRY_CATEGORIES) {
    const group = byCategory.get(cat);
    if (!group || group.length === 0) continue;
    sections.push(`\n${PANTRY_CATEGORY_META[cat].shortLabel}:`);
    for (const entry of group) {
      const hint = entry.item.lastRawQuantity
        ? ` (${entry.item.lastRawQuantity})`
        : formatPantryQuantity(entry.item.quantity, entry.item.baseUnit)
        ? ` (${entry.item.baseUnit === 'g' || entry.item.baseUnit === 'ml' ? 'restock' : entry.item.baseUnit})`
        : '';
      sections.push(`- ${entry.item.canonicalName}${hint}`);
    }
  }
  return sections.join('\n');
}

// ─────────────────────────────────────────────────────────────────────────────
// PRICE HISTORY & INFLATION TRENDS
// ─────────────────────────────────────────────────────────────────────────────

export interface PricePoint {
  ledgerId: string;
  transactionId?: string;
  source?: string;
  date: string;
  label: string;
  normalizedPrice: number; // ₹ per kg / ₹ per L / ₹ per pc / ₹ per pack
  totalPrice?: number;
  quantity?: number;
  baseUnit?: PantryBaseUnit;
  rawText?: string;
}

export interface ItemPriceHistory {
  item: PantryItem;
  unitLabel: string; // e.g. "kg", "L", "pc", "pack"
  points: PricePoint[];
  totalSpent: number;
  purchaseCount: number;
  latestPrice?: number;
  avgPrice?: number;
  minPrice?: number;
  maxPrice?: number;
  changePercent?: number; // vs earliest recorded point
}

/**
 * Converts a per-base-unit price (e.g. ₹/g or ₹/ml) into a human-friendly
 * market unit price (₹/kg or ₹/L).
 */
export function normalizeUnitPrice(
  unitPrice: number,
  baseUnit?: PantryBaseUnit,
): { value: number; unitLabel: string } {
  if (baseUnit === 'g') {
    return { value: round2(unitPrice * 1000), unitLabel: 'kg' };
  }
  if (baseUnit === 'ml') {
    return { value: round2(unitPrice * 1000), unitLabel: 'L' };
  }
  if (baseUnit === 'pcs') {
    return { value: round2(unitPrice), unitLabel: 'pc' };
  }
  return { value: round2(unitPrice), unitLabel: 'pack' };
}

export function formatUnitPriceLabel(
  unitPrice?: number,
  baseUnit?: PantryBaseUnit,
): string {
  if (unitPrice === undefined || !Number.isFinite(unitPrice) || unitPrice <= 0) return '';
  const { value, unitLabel } = normalizeUnitPrice(unitPrice, baseUnit);
  return `₹${value >= 10 ? Math.round(value) : value}/${unitLabel}`;
}

function shortDateLabel(dateStr: string): string {
  const d = new Date(dateStr.length === 10 ? `${dateStr}T00:00:00` : dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

export function computeItemPriceHistory(
  item: PantryItem,
  ledger: PantryLedgerEntry[],
): ItemPriceHistory {
  const purchases = ledger
    .filter((l) => l.pantryItemId === item.id && l.eventType === 'PURCHASE')
    .sort((a, b) => a.date.localeCompare(b.date));

  const points: PricePoint[] = [];
  let totalSpent = 0;

  for (const entry of purchases) {
    if (entry.totalPrice && entry.totalPrice > 0) {
      totalSpent += entry.totalPrice;
    }

    const effectiveBaseUnit = entry.baseUnit ?? item.baseUnit;
    let rawUnitPrice: number | undefined;
    if (entry.unitPrice && entry.unitPrice > 0) {
      rawUnitPrice = entry.unitPrice;
    } else if (entry.totalPrice && entry.totalPrice > 0 && entry.quantityDelta && entry.quantityDelta > 0) {
      rawUnitPrice = entry.totalPrice / entry.quantityDelta;
    }

    if (rawUnitPrice !== undefined) {
      const normalized = normalizeUnitPrice(rawUnitPrice, effectiveBaseUnit);
      points.push({
        ledgerId: entry.id,
        transactionId: entry.transactionId,
        source: entry.source,
        date: entry.date,
        label: shortDateLabel(entry.date),
        normalizedPrice: normalized.value,
        totalPrice: entry.totalPrice,
        quantity: entry.quantityDelta,
        baseUnit: effectiveBaseUnit,
        rawText: entry.rawText,
      });
    } else if (entry.totalPrice && entry.totalPrice > 0) {
      points.push({
        ledgerId: entry.id,
        transactionId: entry.transactionId,
        source: entry.source,
        date: entry.date,
        label: shortDateLabel(entry.date),
        normalizedPrice: round2(entry.totalPrice),
        totalPrice: entry.totalPrice,
        baseUnit: effectiveBaseUnit,
        rawText: entry.rawText,
      });
    }
  }

  const unitLabel =
    item.baseUnit === 'g'
      ? 'kg'
      : item.baseUnit === 'ml'
      ? 'L'
      : item.baseUnit === 'pcs'
      ? 'pc'
      : 'pack';

  if (points.length === 0) {
    return {
      item,
      unitLabel,
      points: [],
      totalSpent: round2(totalSpent),
      purchaseCount: purchases.length,
    };
  }

  const prices = points.map((p) => p.normalizedPrice);
  const latestPrice = prices[prices.length - 1];
  const firstPrice = prices[0];
  const minPrice = Math.min(...prices);
  const maxPrice = Math.max(...prices);
  const avgPrice = round2(prices.reduce((s, p) => s + p, 0) / prices.length);
  const changePercent =
    points.length >= 2 && firstPrice > 0
      ? round2(((latestPrice - firstPrice) / firstPrice) * 100)
      : undefined;

  return {
    item,
    unitLabel,
    points,
    totalSpent: round2(totalSpent),
    purchaseCount: purchases.length,
    latestPrice,
    avgPrice,
    minPrice,
    maxPrice,
    changePercent,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// HOUSEHOLD PANTRY SPEND SUMMARY
// ─────────────────────────────────────────────────────────────────────────────

export interface CategorySpendRow {
  category: PantryCategory;
  label: string;
  totalSpent: number;
  purchaseCount: number;
  sharePercent: number;
}

export interface PantrySpendSummary {
  totalTrackedSpend: number;
  categoryBreakdown: CategorySpendRow[];
  risingPrices: ItemPriceHistory[];
  frequentStaples: Array<{ item: PantryItem; purchaseCount: number; avgReorderDays?: number }>;
}

export function computePantrySpendSummary(
  items: PantryItem[],
  ledger: PantryLedgerEntry[],
  days: number = 90,
  now: Date = new Date(),
): PantrySpendSummary {
  const cutoff = new Date(now);
  cutoff.setDate(cutoff.getDate() - days);
  const cutoffDate = cutoff.toISOString().slice(0, 10);

  const itemMap = new Map(items.map((i) => [i.id, i]));
  const recentPurchases = ledger.filter(
    (l) => l.eventType === 'PURCHASE' && l.date >= cutoffDate,
  );

  const spendByCat = new Map<PantryCategory, { spend: number; count: number }>();
  const countByItem = new Map<string, number>();
  let totalSpend = 0;

  for (const entry of recentPurchases) {
    const item = itemMap.get(entry.pantryItemId);
    if (!item) continue;
    countByItem.set(item.id, (countByItem.get(item.id) ?? 0) + 1);
    const amount = entry.totalPrice ?? 0;
    const curr = spendByCat.get(item.pantryCategory) ?? { spend: 0, count: 0 };
    curr.spend += amount;
    curr.count += 1;
    spendByCat.set(item.pantryCategory, curr);
    totalSpend += amount;
  }

  const categoryBreakdown: CategorySpendRow[] = PANTRY_CATEGORIES.map((cat) => {
    const stat = spendByCat.get(cat) ?? { spend: 0, count: 0 };
    return {
      category: cat,
      label: PANTRY_CATEGORY_META[cat].shortLabel,
      totalSpent: round2(stat.spend),
      purchaseCount: stat.count,
      sharePercent: totalSpend > 0 ? round2((stat.spend / totalSpend) * 100) : 0,
    };
  })
    .filter((r) => r.purchaseCount > 0 || r.totalSpent > 0)
    .sort((a, b) => b.totalSpent - a.totalSpent || b.purchaseCount - a.purchaseCount);

  const histories = items.map((item) => computeItemPriceHistory(item, ledger));
  const risingPrices = histories
    .filter((h) => h.changePercent !== undefined && h.changePercent > 0 && h.points.length >= 2)
    .sort((a, b) => (b.changePercent ?? 0) - (a.changePercent ?? 0))
    .slice(0, 5);

  const frequentStaples = items
    .map((item) => ({
      item,
      purchaseCount: countByItem.get(item.id) ?? 0,
      avgReorderDays: item.avgReorderDays,
    }))
    .filter((r) => r.purchaseCount >= 2 || r.avgReorderDays !== undefined)
    .sort((a, b) => b.purchaseCount - a.purchaseCount)
    .slice(0, 6);

  return {
    totalTrackedSpend: round2(totalSpend),
    categoryBreakdown,
    risingPrices,
    frequentStaples,
  };
}
