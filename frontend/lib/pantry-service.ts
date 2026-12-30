/**
 * pantry-service.ts
 *
 * Local-first PouchDB service for the Virtual Pantry / Smart Grocery Inventory.
 * Uses the single `pantryDB` collection with `docType` discriminators:
 *   - 'ITEM'   : current household inventory state
 *   - 'LEDGER' : append-only movement log (idempotent by transactionId)
 *   - 'REVIEW' : tracks which transactions were ingested or skipped
 */

import { v4 as uuidv4 } from 'uuid';
import { pantryDB, initDB } from './pouchdb';
import { events, EVENTS } from './events';
import { householdSettingsService } from './localdb-services';
import type {
  Category,
  PantryBaseUnit,
  PantryCategory,
  PantryItem,
  PantryLedgerEntry,
  PantryLedgerSource,
  PantrySettings,
  PantryStatus,
  PantryTransactionReview,
  Transaction,
} from './db-types';
import {
  classifyGroceryTransaction,
  DEFAULT_PANTRY_SETTINGS,
  findCatalogMatch,
  PANTRY_CATEGORY_META,
  type ClassifiedGroceryTransaction,
  type ParsedPantryCandidate,
} from './pantry-parser';

initDB();

const roundQty = (n: number): number => Math.round(n * 100) / 100;

const normalizeNameKey = (name: string): string =>
  name
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

const toDateOnly = (dateStr?: string): string => {
  if (!dateStr) return new Date().toISOString().split('T')[0];
  return dateStr.length >= 10 ? dateStr.slice(0, 10) : dateStr;
};

/**
 * Computes median gap in days between distinct sorted purchase dates.
 * Returns undefined when fewer than 2 distinct dates exist.
 */
function computeMedianReorderDays(dates: string[]): number | undefined {
  const uniqueSorted = Array.from(new Set(dates.map(toDateOnly))).sort();
  if (uniqueSorted.length < 2) return undefined;

  const gaps: number[] = [];
  for (let i = 1; i < uniqueSorted.length; i++) {
    const prev = new Date(`${uniqueSorted[i - 1]}T00:00:00`).getTime();
    const curr = new Date(`${uniqueSorted[i]}T00:00:00`).getTime();
    const diffDays = Math.round((curr - prev) / 86_400_000);
    if (diffDays > 0) gaps.push(diffDays);
  }
  if (gaps.length === 0) return undefined;
  gaps.sort((a, b) => a - b);
  const mid = Math.floor(gaps.length / 2);
  return gaps.length % 2 === 1 ? gaps[mid] : Math.round((gaps[mid - 1] + gaps[mid]) / 2);
}

export interface IngestItemInput {
  canonicalName: string;
  pantryCategory: PantryCategory;
  quantity?: number;
  baseUnit?: PantryBaseUnit;
  rawQuantity?: string;
  rawText?: string;
  price?: number;
  shelfLifeDays?: number;
  confidence?: number;
  isStaple?: boolean;
}

export interface PendingScanResult {
  autoReady: ClassifiedGroceryTransaction[];
  needsReview: ClassifiedGroceryTransaction[];
  totalMatched: number;
}

export const pantryService = {
  // ── Reads ────────────────────────────────────────────────────────────────

  async getItems(householdId: string): Promise<PantryItem[]> {
    const result = await pantryDB.find({
      selector: {
        householdId: { $eq: householdId },
        docType: { $eq: 'ITEM' },
      },
    });
    return (result.docs as unknown as PantryItem[]).sort((a, b) =>
      a.canonicalName.localeCompare(b.canonicalName),
    );
  },

  async getLedger(householdId: string, pantryItemId?: string): Promise<PantryLedgerEntry[]> {
    const selector: Record<string, any> = {
      householdId: { $eq: householdId },
      docType: { $eq: 'LEDGER' },
    };
    if (pantryItemId) {
      selector.pantryItemId = { $eq: pantryItemId };
    }
    const result = await pantryDB.find({ selector });
    return (result.docs as unknown as PantryLedgerEntry[]).sort((a, b) =>
      b.date.localeCompare(a.date),
    );
  },

  async getReviews(householdId: string): Promise<PantryTransactionReview[]> {
    const result = await pantryDB.find({
      selector: {
        householdId: { $eq: householdId },
        docType: { $eq: 'REVIEW' },
      },
    });
    return result.docs as unknown as PantryTransactionReview[];
  },

  async getSettings(householdId: string): Promise<PantrySettings> {
    const hs = await householdSettingsService.get(householdId);
    return {
      ...DEFAULT_PANTRY_SETTINGS,
      ...(hs?.pantry ?? {}),
    };
  },

  async updateSettings(
    householdId: string,
    patch: Partial<PantrySettings>,
  ): Promise<PantrySettings> {
    const current = await this.getSettings(householdId);
    const next: PantrySettings = {
      ...current,
      ...patch,
    };
    await householdSettingsService.upsert(householdId, { pantry: next });
    events.emit(EVENTS.SETTINGS_CHANGED);
    events.emit(EVENTS.PANTRY_CHANGED);
    return next;
  },

  // ── Item CRUD ────────────────────────────────────────────────────────────

  async addOrMergeManualItem(
    householdId: string,
    input: {
      canonicalName: string;
      pantryCategory: PantryCategory;
      quantity?: number;
      baseUnit?: PantryBaseUnit;
      status?: PantryStatus;
      isStaple?: boolean;
      notes?: string;
      lastTotalPrice?: number;
    },
  ): Promise<PantryItem> {
    const items = await this.getItems(householdId);
    const cleanName = input.canonicalName.trim();
    const key = normalizeNameKey(cleanName);
    const catalog = findCatalogMatch(cleanName);
    const now = new Date().toISOString();
    const today = toDateOnly(now);

    const existing = items.find(
      (i) =>
        normalizeNameKey(i.canonicalName) === key ||
        i.aliases.some((a) => normalizeNameKey(a) === key),
    );

    if (existing) {
      const sameUnit =
        !input.baseUnit || !existing.baseUnit || input.baseUnit === existing.baseUnit;
      const nextQty =
        input.quantity !== undefined
          ? sameUnit && existing.status !== 'OUT' && existing.quantity !== undefined
            ? roundQty(existing.quantity + input.quantity)
            : roundQty(input.quantity)
          : existing.quantity;

      const updated: PantryItem = {
        ...existing,
        pantryCategory: input.pantryCategory,
        status: input.status ?? 'IN_STOCK',
        quantity: nextQty,
        baseUnit: input.baseUnit ?? existing.baseUnit ?? catalog?.defaultUnit,
        lastPurchasedDate: input.status === 'OUT' ? existing.lastPurchasedDate : today,
        lastTotalPrice: input.lastTotalPrice ?? existing.lastTotalPrice,
        isStaple: input.isStaple ?? existing.isStaple,
        notes: input.notes ?? existing.notes,
        aliases: existing.aliases.includes(cleanName)
          ? existing.aliases
          : [...existing.aliases, cleanName],
        updatedAt: now,
      };
      await pantryDB.put(updated as any);

      const ledgerEntry: PantryLedgerEntry = {
        id: uuidv4(),
        _id: `ledger_${uuidv4()}`,
        docType: 'LEDGER',
        householdId,
        pantryItemId: existing.id,
        source: 'MANUAL',
        eventType: 'PURCHASE',
        quantityDelta: input.quantity,
        baseUnit: input.baseUnit ?? existing.baseUnit,
        totalPrice: input.lastTotalPrice,
        date: today,
        createdAt: now,
      };
      await pantryDB.put(ledgerEntry as any);
      events.emit(EVENTS.PANTRY_CHANGED);
      return updated;
    }

    const id = `item_${uuidv4()}`;
    const newItem: PantryItem = {
      id,
      _id: id,
      docType: 'ITEM',
      householdId,
      canonicalName: cleanName,
      aliases: [cleanName],
      pantryCategory: input.pantryCategory,
      status: input.status ?? 'IN_STOCK',
      quantity: input.quantity !== undefined ? roundQty(input.quantity) : undefined,
      baseUnit: input.baseUnit ?? catalog?.defaultUnit,
      lastPurchasedDate: input.status === 'OUT' ? undefined : today,
      lastTotalPrice: input.lastTotalPrice,
      defaultShelfLifeDays:
        catalog?.shelfLifeDays ?? PANTRY_CATEGORY_META[input.pantryCategory].defaultShelfLifeDays,
      isStaple: input.isStaple ?? Boolean(catalog?.isStaple),
      autoTracked: false,
      notes: input.notes,
      createdAt: now,
      updatedAt: now,
    };

    await pantryDB.put(newItem as any);
    const ledgerEntry: PantryLedgerEntry = {
      id: uuidv4(),
      _id: `ledger_${uuidv4()}`,
      docType: 'LEDGER',
      householdId,
      pantryItemId: id,
      source: 'MANUAL',
      eventType: 'PURCHASE',
      quantityDelta: input.quantity,
      baseUnit: newItem.baseUnit,
      totalPrice: input.lastTotalPrice,
      date: today,
      createdAt: now,
    };
    await pantryDB.put(ledgerEntry as any);
    events.emit(EVENTS.PANTRY_CHANGED);
    return newItem;
  },

  async updateItem(
    itemId: string,
    patch: Partial<
      Pick<
        PantryItem,
        | 'canonicalName'
        | 'pantryCategory'
        | 'status'
        | 'quantity'
        | 'baseUnit'
        | 'defaultShelfLifeDays'
        | 'isStaple'
        | 'notes'
        | 'lastTotalPrice'
        | 'lastPurchasedDate'
        | 'lastCheckedDate'
      >
    >,
  ): Promise<PantryItem> {
    const doc = (await pantryDB.get(itemId)) as unknown as PantryItem;
    const now = new Date().toISOString();
    const updated: PantryItem = {
      ...doc,
      ...patch,
      updatedAt: now,
    };
    await pantryDB.put(updated as any);
    events.emit(EVENTS.PANTRY_CHANGED);
    return updated;
  },

  async updateStatus(itemId: string, status: PantryStatus): Promise<PantryItem> {
    const doc = (await pantryDB.get(itemId)) as unknown as PantryItem;
    const now = new Date().toISOString();
    const updated: PantryItem = {
      ...doc,
      status,
      ...(status === 'OUT' && doc.quantity !== undefined ? { quantity: 0 } : {}),
      updatedAt: now,
    };
    await pantryDB.put(updated as any);

    const ledgerEntry: PantryLedgerEntry = {
      id: uuidv4(),
      _id: `ledger_${uuidv4()}`,
      docType: 'LEDGER',
      householdId: doc.householdId,
      pantryItemId: doc.id,
      source: 'CONSUMED',
      eventType: 'SET_STATUS',
      date: toDateOnly(now),
      rawText: status,
      createdAt: now,
    };
    await pantryDB.put(ledgerEntry as any);
    events.emit(EVENTS.PANTRY_CHANGED);
    return updated;
  },

  async markStillHave(itemId: string): Promise<PantryItem> {
    const doc = (await pantryDB.get(itemId)) as unknown as PantryItem;
    const now = new Date().toISOString();
    const updated: PantryItem = {
      ...doc,
      status: 'IN_STOCK',
      lastCheckedDate: toDateOnly(now),
      updatedAt: now,
    };
    await pantryDB.put(updated as any);
    events.emit(EVENTS.PANTRY_CHANGED);
    return updated;
  },

  async adjustQuantity(itemId: string, delta: number): Promise<PantryItem> {
    const doc = (await pantryDB.get(itemId)) as unknown as PantryItem;
    const now = new Date().toISOString();
    const current = doc.quantity ?? 0;
    const nextQty = roundQty(Math.max(0, current + delta));
    const nextStatus: PantryStatus =
      nextQty <= 0 ? 'OUT' : doc.status === 'OUT' ? 'IN_STOCK' : doc.status;

    const updated: PantryItem = {
      ...doc,
      quantity: nextQty,
      status: nextStatus,
      updatedAt: now,
    };
    await pantryDB.put(updated as any);

    const ledgerEntry: PantryLedgerEntry = {
      id: uuidv4(),
      _id: `ledger_${uuidv4()}`,
      docType: 'LEDGER',
      householdId: doc.householdId,
      pantryItemId: doc.id,
      source: 'ADJUSTMENT',
      eventType: delta >= 0 ? 'PURCHASE' : 'CONSUME',
      quantityDelta: delta,
      baseUnit: doc.baseUnit,
      date: toDateOnly(now),
      createdAt: now,
    };
    await pantryDB.put(ledgerEntry as any);
    events.emit(EVENTS.PANTRY_CHANGED);
    return updated;
  },

  async deleteItem(itemId: string): Promise<void> {
    const doc = (await pantryDB.get(itemId)) as any;
    await pantryDB.remove(doc);

    // Clean up associated ledger entries
    const ledgerRes = await pantryDB.find({
      selector: {
        householdId: { $eq: doc.householdId },
        docType: { $eq: 'LEDGER' },
        pantryItemId: { $eq: itemId },
      },
    });
    if (ledgerRes.docs.length > 0) {
      await pantryDB.bulkDocs(
        ledgerRes.docs.map((d: any) => ({ ...d, _deleted: true })),
      );
    }
    events.emit(EVENTS.PANTRY_CHANGED);
  },

  // ── Transaction Scanning & Idempotent Ingestion ──────────────────────────

  async scanPendingTransactions(
    transactions: Transaction[],
    categories: Category[],
    householdId: string,
    options?: { lookbackDays?: number; settings?: PantrySettings },
  ): Promise<PendingScanResult> {
    const [settings, reviews, ledgerRes] = await Promise.all([
      options?.settings ? Promise.resolve(options.settings) : this.getSettings(householdId),
      this.getReviews(householdId),
      this.getLedger(householdId),
    ]);

    const lookbackDays = options?.lookbackDays ?? settings.lookbackDays ?? 30;
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - lookbackDays);
    const cutoffDate = toDateOnly(cutoff.toISOString());

    const processedTxIds = new Set<string>();
    for (const r of reviews) processedTxIds.add(r.transactionId);
    for (const l of ledgerRes) {
      if (l.transactionId) processedTxIds.add(l.transactionId);
    }

    const autoReady: ClassifiedGroceryTransaction[] = [];
    const needsReview: ClassifiedGroceryTransaction[] = [];

    for (const tx of transactions) {
      if (processedTxIds.has(tx.id)) continue;
      if (toDateOnly(tx.date) < cutoffDate) continue;

      const classified = classifyGroceryTransaction(tx, categories, settings);
      if (!classified) continue;

      if (!classified.needsReview && classified.parsedItems.length > 0 && classified.confidence >= 0.8) {
        autoReady.push(classified);
      } else {
        needsReview.push(classified);
      }
    }

    // Sort newest first
    autoReady.sort((a, b) => b.transaction.date.localeCompare(a.transaction.date));
    needsReview.sort((a, b) => b.transaction.date.localeCompare(a.transaction.date));

    return {
      autoReady,
      needsReview,
      totalMatched: autoReady.length + needsReview.length,
    };
  },

  async ingestTransactionItems(
    householdId: string,
    transaction: Transaction,
    items: IngestItemInput[],
    options?: { splitId?: string; source?: PantryLedgerSource; emitEvent?: boolean },
  ): Promise<PantryItem[]> {
    if (items.length === 0) {
      await this.markTransactionReviewed(householdId, transaction.id, 'SKIPPED', 'No items added');
      return [];
    }

    const existingItems = await this.getItems(householdId);
    const existingLedger = await this.getLedger(householdId);
    const itemByKey = new Map<string, PantryItem>();
    for (const it of existingItems) {
      itemByKey.set(normalizeNameKey(it.canonicalName), it);
      for (const alias of it.aliases) {
        itemByKey.set(normalizeNameKey(alias), it);
      }
    }

    // Prevent duplicate ingestion for the same transaction
    const alreadyIngested = existingLedger.some(
      (l) =>
        l.transactionId === transaction.id &&
        (options?.splitId ? l.splitId === options.splitId : !l.splitId),
    );
    if (alreadyIngested) {
      return [];
    }

    const now = new Date().toISOString();
    const txDate = toDateOnly(transaction.date);
    const source: PantryLedgerSource = options?.source ?? 'AUTO_TX';
    const touchedItems: PantryItem[] = [];
    const docsToSave: any[] = [];

    // Helper to track purchase dates per item for avgReorderDays learning
    const datesByItemId = new Map<string, string[]>();
    for (const l of existingLedger) {
      if (l.eventType === 'PURCHASE') {
        const list = datesByItemId.get(l.pantryItemId) ?? [];
        list.push(l.date);
        datesByItemId.set(l.pantryItemId, list);
      }
    }

    for (const input of items) {
      const cleanName = input.canonicalName.trim();
      if (!cleanName) continue;
      const key = normalizeNameKey(cleanName);
      const catalog = findCatalogMatch(cleanName);
      const existing = itemByKey.get(key);

      let itemId: string;
      let targetItem: PantryItem;

      if (existing) {
        itemId = existing.id;
        const purchaseDates = [...(datesByItemId.get(itemId) ?? []), txDate];
        datesByItemId.set(itemId, purchaseDates);
        const avgReorderDays = computeMedianReorderDays(purchaseDates);

        const sameUnit =
          !input.baseUnit || !existing.baseUnit || input.baseUnit === existing.baseUnit;
        const shouldResetOldQty = existing.status === 'OUT' || !existing.lastPurchasedDate;
        const nextQty =
          input.quantity !== undefined
            ? sameUnit && !shouldResetOldQty && existing.quantity !== undefined
              ? roundQty(existing.quantity + input.quantity)
              : roundQty(input.quantity)
            : existing.quantity;

        const isNewerPurchase =
          !existing.lastPurchasedDate || txDate >= existing.lastPurchasedDate;

        targetItem = {
          ...existing,
          status: isNewerPurchase ? 'IN_STOCK' : existing.status,
          quantity: nextQty,
          baseUnit: input.baseUnit ?? existing.baseUnit ?? catalog?.defaultUnit,
          lastPurchasedDate: isNewerPurchase ? txDate : existing.lastPurchasedDate,
          lastRawQuantity: isNewerPurchase
            ? input.rawQuantity ?? existing.lastRawQuantity
            : existing.lastRawQuantity,
          lastTotalPrice: isNewerPurchase
            ? input.price ?? existing.lastTotalPrice
            : existing.lastTotalPrice,
          lastUnitPrice:
            isNewerPurchase && input.price && input.quantity && input.quantity > 0
              ? Math.round((input.price / input.quantity) * 10000) / 10000
              : existing.lastUnitPrice,
          avgReorderDays: avgReorderDays ?? existing.avgReorderDays,
          aliases: existing.aliases.some((a) => normalizeNameKey(a) === key)
            ? existing.aliases
            : [...existing.aliases, cleanName],
          updatedAt: now,
        };
      } else {
        itemId = `item_${uuidv4()}`;
        const unitPrice =
          input.price && input.quantity && input.quantity > 0
            ? Math.round((input.price / input.quantity) * 10000) / 10000
            : undefined;

        targetItem = {
          id: itemId,
          _id: itemId,
          docType: 'ITEM',
          householdId,
          canonicalName: cleanName,
          aliases: [cleanName],
          pantryCategory: input.pantryCategory,
          status: 'IN_STOCK',
          quantity: input.quantity !== undefined ? roundQty(input.quantity) : undefined,
          baseUnit: input.baseUnit ?? catalog?.defaultUnit,
          lastPurchasedDate: txDate,
          lastRawQuantity: input.rawQuantity,
          lastTotalPrice: input.price,
          lastUnitPrice: unitPrice,
          defaultShelfLifeDays:
            input.shelfLifeDays ??
            catalog?.shelfLifeDays ??
            PANTRY_CATEGORY_META[input.pantryCategory].defaultShelfLifeDays,
          isStaple: input.isStaple ?? Boolean(catalog?.isStaple),
          autoTracked: true,
          createdAt: now,
          updatedAt: now,
        };
        itemByKey.set(key, targetItem);
        datesByItemId.set(itemId, [txDate]);
      }

      // Replace existing queued version of targetItem if duplicate in same batch
      const prevIdx = docsToSave.findIndex((d) => d._id === targetItem._id);
      if (prevIdx >= 0) {
        docsToSave[prevIdx] = targetItem;
      } else {
        docsToSave.push(targetItem);
      }
      itemByKey.set(key, targetItem);
      touchedItems.push(targetItem);

      const ledgerId = `ledger_${uuidv4()}`;
      const ledgerEntry: PantryLedgerEntry = {
        id: ledgerId,
        _id: ledgerId,
        docType: 'LEDGER',
        householdId,
        pantryItemId: itemId,
        transactionId: transaction.id,
        splitId: options?.splitId,
        source,
        eventType: 'PURCHASE',
        quantityDelta: input.quantity,
        baseUnit: input.baseUnit ?? targetItem.baseUnit,
        rawText: input.rawText ?? transaction.description,
        totalPrice: input.price,
        unitPrice:
          input.price && input.quantity && input.quantity > 0
            ? Math.round((input.price / input.quantity) * 10000) / 10000
            : undefined,
        date: txDate,
        confidence: input.confidence,
        createdAt: now,
      };
      docsToSave.push(ledgerEntry);
    }

    // Mark review doc so transaction doesn't re-appear in pending queue
    const reviewId = `review_${transaction.id}`;
    let existingReview: PantryTransactionReview | undefined;
    try {
      existingReview = (await pantryDB.get(reviewId)) as unknown as PantryTransactionReview;
    } catch (e: any) {
      if (e.status !== 404) throw e;
    }
    const reviewDoc: PantryTransactionReview = {
      id: reviewId,
      _id: reviewId,
      docType: 'REVIEW',
      householdId,
      transactionId: transaction.id,
      outcome: 'INGESTED',
      reviewedAt: now,
      ...(existingReview?._rev ? { _rev: existingReview._rev } : {}),
    };
    docsToSave.push(reviewDoc);

    await pantryDB.bulkDocs(docsToSave);
    if (options?.emitEvent !== false) {
      events.emit(EVENTS.PANTRY_CHANGED);
    }
    return touchedItems;
  },

  async applyBatchAutoIngest(
    householdId: string,
    candidates: ClassifiedGroceryTransaction[],
  ): Promise<{ transactionsProcessed: number; itemsTouched: number }> {
    let transactionsProcessed = 0;
    let itemsTouched = 0;

    for (const c of candidates) {
      if (c.parsedItems.length === 0) continue;
      const mapped: IngestItemInput[] = c.parsedItems.map((p: ParsedPantryCandidate) => ({
        canonicalName: p.canonicalName,
        pantryCategory: p.pantryCategory,
        quantity: p.quantity,
        baseUnit: p.baseUnit,
        rawQuantity: p.rawQuantity,
        rawText: p.rawText,
        price: p.price,
        shelfLifeDays: p.shelfLifeDays,
        confidence: p.confidence,
        isStaple: p.isStaple,
      }));
      const touched = await this.ingestTransactionItems(householdId, c.transaction, mapped, {
        source: 'AUTO_TX',
        emitEvent: false,
      });
      if (touched.length > 0) {
        transactionsProcessed++;
        itemsTouched += touched.length;
      }
    }

    if (transactionsProcessed > 0) {
      events.emit(EVENTS.PANTRY_CHANGED);
    }
    return { transactionsProcessed, itemsTouched };
  },

  async markTransactionReviewed(
    householdId: string,
    transactionId: string,
    outcome: 'INGESTED' | 'SKIPPED',
    note?: string,
  ): Promise<void> {
    const reviewId = `review_${transactionId}`;
    let existing: PantryTransactionReview | undefined;
    try {
      existing = (await pantryDB.get(reviewId)) as unknown as PantryTransactionReview;
    } catch (e: any) {
      if (e.status !== 404) throw e;
    }

    const reviewDoc: PantryTransactionReview = {
      id: reviewId,
      _id: reviewId,
      docType: 'REVIEW',
      householdId,
      transactionId,
      outcome,
      note,
      reviewedAt: new Date().toISOString(),
      ...(existing?._rev ? { _rev: existing._rev } : {}),
    };
    await pantryDB.put(reviewDoc as any);
    events.emit(EVENTS.PANTRY_CHANGED);
  },

  /**
   * Reverses ledger entries created for a deleted/modified transaction.
   */
  async removeEntriesForTransaction(householdId: string, transactionId: string): Promise<void> {
    const ledgerRes = await pantryDB.find({
      selector: {
        householdId: { $eq: householdId },
        docType: { $eq: 'LEDGER' },
        transactionId: { $eq: transactionId },
      },
    });
    const entries = ledgerRes.docs as unknown as PantryLedgerEntry[];

    const docsToSave: any[] = [];
    for (const entry of entries) {
      if (entry.quantityDelta && entry.quantityDelta > 0) {
        try {
          const item = (await pantryDB.get(entry.pantryItemId)) as unknown as PantryItem;
          const nextQty = roundQty(Math.max(0, (item.quantity ?? 0) - entry.quantityDelta));
          docsToSave.push({
            ...item,
            quantity: nextQty,
            status: nextQty <= 0 ? 'OUT' : item.status,
            updatedAt: new Date().toISOString(),
          });
        } catch (e: any) {
          if (e.status !== 404) throw e;
        }
      }
      docsToSave.push({ ...entry, _deleted: true });
    }

    try {
      const review = await pantryDB.get(`review_${transactionId}`);
      docsToSave.push({ ...review, _deleted: true });
    } catch (e: any) {
      if (e.status !== 404) throw e;
    }

    if (docsToSave.length > 0) {
      await pantryDB.bulkDocs(docsToSave);
      events.emit(EVENTS.PANTRY_CHANGED);
    }
  },

  /**
   * Manually links an existing recorded expense transaction (or a portion of it)
   * to a specific pantry item so it feeds into the item's price chart & history.
   *
   * Allows mapping ONE transaction (e.g. a supermarket bill) to multiple
   * different pantry items, while blocking duplicate links for the exact same
   * (transactionId, pantryItemId) pair.
   */
  async linkTransactionToItem(
    householdId: string,
    input: {
      pantryItemId: string;
      transaction: Transaction;
      price: number;
      quantity?: number;
      baseUnit?: PantryBaseUnit;
      rawQuantity?: string;
    },
  ): Promise<PantryLedgerEntry> {
    const item = (await pantryDB.get(input.pantryItemId)) as unknown as PantryItem;
    const itemLedger = await this.getLedger(householdId, input.pantryItemId);

    const alreadyLinked = itemLedger.some(
      (l) => l.transactionId === input.transaction.id && l.eventType === 'PURCHASE',
    );
    if (alreadyLinked) {
      throw new Error('This transaction is already linked to this item.');
    }

    const now = new Date().toISOString();
    const txDate = toDateOnly(input.transaction.date);
    const effectiveUnit = input.baseUnit ?? item.baseUnit;
    const cleanQty =
      input.quantity !== undefined && Number.isFinite(input.quantity) && input.quantity > 0
        ? roundQty(input.quantity)
        : undefined;
    const cleanPrice =
      Number.isFinite(input.price) && input.price >= 0 ? roundQty(input.price) : 0;
    const unitPrice =
      cleanQty !== undefined && cleanQty > 0 && cleanPrice > 0
        ? Math.round((cleanPrice / cleanQty) * 10000) / 10000
        : undefined;

    const ledgerId = `ledger_${uuidv4()}`;
    const entry: PantryLedgerEntry = {
      id: ledgerId,
      _id: ledgerId,
      docType: 'LEDGER',
      householdId,
      pantryItemId: item.id,
      transactionId: input.transaction.id,
      source: 'MANUAL',
      eventType: 'PURCHASE',
      quantityDelta: cleanQty,
      baseUnit: effectiveUnit,
      rawText: input.transaction.description || input.rawQuantity,
      totalPrice: cleanPrice,
      unitPrice,
      date: txDate,
      confidence: 1,
      createdAt: now,
    };

    const allPurchaseDates = [
      ...itemLedger.filter((l) => l.eventType === 'PURCHASE').map((l) => l.date),
      txDate,
    ];
    const avgReorderDays = computeMedianReorderDays(allPurchaseDates);
    const isNewerPurchase = !item.lastPurchasedDate || txDate >= item.lastPurchasedDate;

    const updatedItem: PantryItem = {
      ...item,
      baseUnit: item.baseUnit ?? effectiveUnit,
      lastPurchasedDate: isNewerPurchase ? txDate : item.lastPurchasedDate,
      lastTotalPrice: isNewerPurchase ? cleanPrice : item.lastTotalPrice,
      lastUnitPrice: isNewerPurchase && unitPrice !== undefined ? unitPrice : item.lastUnitPrice,
      lastRawQuantity:
        isNewerPurchase && input.rawQuantity ? input.rawQuantity : item.lastRawQuantity,
      avgReorderDays: avgReorderDays ?? item.avgReorderDays,
      updatedAt: now,
    };

    await pantryDB.bulkDocs([entry as any, updatedItem as any]);
    events.emit(EVENTS.PANTRY_CHANGED);
    return entry;
  },

  /**
   * Removes a single ledger entry (e.g. an unlinked manual transaction) and
   * recalculates the item's latest price metadata and reorder cadence.
   */
  async unlinkLedgerEntry(ledgerId: string): Promise<void> {
    const entry = (await pantryDB.get(ledgerId)) as unknown as PantryLedgerEntry;
    const item = (await pantryDB.get(entry.pantryItemId)) as unknown as PantryItem;

    await pantryDB.remove(entry as any);

    // Recompute purchase-derived stats from remaining purchase entries
    const remainingLedger = (await this.getLedger(entry.householdId, entry.pantryItemId)).filter(
      (l) => l.id !== ledgerId && l.eventType === 'PURCHASE',
    );
    const avgReorderDays = computeMedianReorderDays(remainingLedger.map((l) => l.date));
    const latest = remainingLedger[0]; // getLedger returns sorted desc by date

    const updatedItem: PantryItem = {
      ...item,
      lastPurchasedDate: latest?.date,
      lastTotalPrice: latest?.totalPrice,
      lastUnitPrice: latest?.unitPrice,
      avgReorderDays,
      updatedAt: new Date().toISOString(),
    };

    await pantryDB.put(updatedItem as any);
    events.emit(EVENTS.PANTRY_CHANGED);
  },
};
