'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { getHouseholdId } from '@/lib/localdb-services';
import { pantryService, type IngestItemInput, type PendingScanResult } from '@/lib/pantry-service';
import { DEFAULT_PANTRY_SETTINGS, getFreshnessState } from '@/lib/pantry-parser';
import {
  buildShoppingList,
  computePantrySpendSummary,
  getCheckInCandidates,
} from '@/lib/pantry-insights';
import { events, EVENTS } from '@/lib/events';
import type {
  Category,
  PantryItem,
  PantryLedgerEntry,
  PantrySettings,
  PantryStatus,
  Transaction,
} from '@/lib/db-types';

export function usePantry(transactions: Transaction[], categories: Category[]) {
  const [items, setItems] = useState<PantryItem[]>([]);
  const [ledger, setLedger] = useState<PantryLedgerEntry[]>([]);
  const [settings, setSettings] = useState<PantrySettings>(DEFAULT_PANTRY_SETTINGS);
  const [pendingScan, setPendingScan] = useState<PendingScanResult>({
    autoReady: [],
    needsReview: [],
    totalMatched: 0,
  });
  const [loading, setLoading] = useState(true);
  const loadSeqRef = useRef(0);

  const loadAll = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    try {
      const householdId = await getHouseholdId();
      const [loadedItems, loadedLedger, loadedSettings] = await Promise.all([
        pantryService.getItems(householdId),
        pantryService.getLedger(householdId),
        pantryService.getSettings(householdId),
      ]);
      const scan = await pantryService.scanPendingTransactions(
        transactions,
        categories,
        householdId,
        { settings: loadedSettings },
      );

      if (seq === loadSeqRef.current) {
        setItems(loadedItems);
        setLedger(loadedLedger);
        setSettings(loadedSettings);
        setPendingScan(scan);
      }
    } catch (err) {
      console.error('Failed to load pantry data:', err);
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, [transactions, categories]);

  useEffect(() => {
    loadAll();
    const unsubs = [
      events.on(EVENTS.PANTRY_CHANGED, loadAll),
      events.on(EVENTS.TRANSACTIONS_CHANGED, loadAll),
      events.on(EVENTS.CATEGORIES_CHANGED, loadAll),
      events.on(EVENTS.SETTINGS_CHANGED, loadAll),
    ];
    return () => unsubs.forEach((fn) => fn());
  }, [loadAll]);

  const stats = useMemo(() => {
    const inStock = items.filter((i) => i.status === 'IN_STOCK').length;
    const low = items.filter((i) => i.status === 'LOW').length;
    const out = items.filter((i) => i.status === 'OUT').length;
    const checkSoon = items.filter(
      (i) => i.status === 'IN_STOCK' && getFreshnessState(i).state === 'CHECK_SOON',
    ).length;
    return {
      total: items.length,
      inStock,
      low,
      out,
      checkSoon,
      pendingReview: pendingScan.totalMatched,
      autoReadyCount: pendingScan.autoReady.length,
      needsReviewCount: pendingScan.needsReview.length,
    };
  }, [items, pendingScan]);

  const addOrMergeManualItem = useCallback(
    async (input: Parameters<typeof pantryService.addOrMergeManualItem>[1]) => {
      const householdId = await getHouseholdId();
      return pantryService.addOrMergeManualItem(householdId, input);
    },
    [],
  );

  const updateItem = useCallback(
    async (itemId: string, patch: Parameters<typeof pantryService.updateItem>[1]) => {
      return pantryService.updateItem(itemId, patch);
    },
    [],
  );

  const checkInItems = useMemo(() => getCheckInCandidates(items), [items]);
  const shoppingList = useMemo(() => buildShoppingList(items), [items]);
  const spendSummary = useMemo(
    () => computePantrySpendSummary(items, ledger, 90),
    [items, ledger],
  );

  const markStillHave = useCallback(async (itemId: string) => {
    return pantryService.markStillHave(itemId);
  }, []);

  const updateStatus = useCallback(async (itemId: string, status: PantryStatus) => {
    return pantryService.updateStatus(itemId, status);
  }, []);

  const adjustQuantity = useCallback(async (itemId: string, delta: number) => {
    return pantryService.adjustQuantity(itemId, delta);
  }, []);

  const deleteItem = useCallback(async (itemId: string) => {
    return pantryService.deleteItem(itemId);
  }, []);

  const ingestTransaction = useCallback(
    async (transaction: Transaction, parsedItems: IngestItemInput[]) => {
      const householdId = await getHouseholdId();
      return pantryService.ingestTransactionItems(householdId, transaction, parsedItems, {
        source: 'AUTO_TX',
      });
    },
    [],
  );

  const applyBatchAutoIngest = useCallback(async () => {
    const householdId = await getHouseholdId();
    return pantryService.applyBatchAutoIngest(householdId, pendingScan.autoReady);
  }, [pendingScan.autoReady]);

  const skipTransaction = useCallback(async (transactionId: string) => {
    const householdId = await getHouseholdId();
    return pantryService.markTransactionReviewed(householdId, transactionId, 'SKIPPED');
  }, []);

  const updateSettings = useCallback(async (patch: Partial<PantrySettings>) => {
    const householdId = await getHouseholdId();
    return pantryService.updateSettings(householdId, patch);
  }, []);

  const linkTransactionToItem = useCallback(
    async (input: {
      pantryItemId: string;
      transaction: Transaction;
      price: number;
      quantity?: number;
      baseUnit?: PantryItem['baseUnit'];
      rawQuantity?: string;
    }) => {
      const householdId = await getHouseholdId();
      return pantryService.linkTransactionToItem(householdId, input);
    },
    [],
  );

  const unlinkLedgerEntry = useCallback(async (ledgerId: string) => {
    return pantryService.unlinkLedgerEntry(ledgerId);
  }, []);

  return {
    items,
    ledger,
    settings,
    pendingScan,
    stats,
    checkInItems,
    shoppingList,
    spendSummary,
    loading,
    refresh: loadAll,
    addOrMergeManualItem,
    updateItem,
    updateStatus,
    markStillHave,
    adjustQuantity,
    deleteItem,
    ingestTransaction,
    applyBatchAutoIngest,
    skipTransaction,
    linkTransactionToItem,
    unlinkLedgerEntry,
    updateSettings,
  };
}
