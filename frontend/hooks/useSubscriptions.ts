'use client';

/**
 * useSubscriptions
 * Reactive local-first hook combining subscriptions, budgets, transactions,
 * categories, accounts, credit cards, and household settings into one
 * computed view model with coalesced event reloads.
 */

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  accountService,
  creditCardService,
  getHouseholdId,
} from '@/lib/localdb-services';
import { subscriptionService } from '@/lib/subscription-service';
import {
  computeBudgetProjection,
  computeRenewalAlerts,
  computeSubscriptionSummary,
  detectDuplicateProviders,
  detectPriceHikes,
  getActionableAlerts,
  projectCashflow12Months,
} from '@/lib/subscription-engine';
import {
  useBudgets,
  useCategories,
  useHouseholdSettings,
  useTransactions,
} from './useLocalData';
import type {
  Account,
  CreditCard,
  RecurringTransaction,
  SubscriptionSettings,
  Transaction,
} from '@/lib/db-types';
import { events, EVENTS } from '@/lib/events';

function createCoalescedRunner(fn: () => void) {
  let scheduled = false;
  return () => {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      fn();
    });
  };
}

export interface PaymentAccountOption {
  id: string;
  name: string;
  currency: string;
  isCard: boolean;
}

export function useSubscriptions() {
  const [items, setItems] = useState<RecurringTransaction[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [creditCards, setCreditCards] = useState<CreditCard[]>([]);
  const [loading, setLoading] = useState(true);
  const seqRef = useRef(0);

  const { categories, loading: catsLoading } = useCategories();
  const { budgets, loading: budgetsLoading } = useBudgets();
  const { transactions, loading: txLoading } = useTransactions();
  const { settings: householdSettings, loading: settingsLoading } = useHouseholdSettings();

  const loadData = useCallback(async () => {
    const seq = ++seqRef.current;
    try {
      const householdId = await getHouseholdId();
      if (!householdId) {
        if (seq === seqRef.current) setLoading(false);
        return;
      }
      const [subs, accs, cards] = await Promise.all([
        subscriptionService.getAll(householdId),
        accountService.getAllActive(householdId),
        creditCardService.getAllActive(householdId),
      ]);
      if (seq !== seqRef.current) return;
      subs.sort(
        (a, b) =>
          new Date(a.nextDueDate).getTime() - new Date(b.nextDueDate).getTime(),
      );
      setItems(subs);
      setAccounts(accs);
      setCreditCards(cards);
    } catch (err) {
      console.error('Failed to load subscriptions:', err);
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
    const runner = createCoalescedRunner(loadData);
    const unsubs = [
      events.on(EVENTS.RECURRING_CHANGED, runner),
      events.on(EVENTS.ACCOUNTS_CHANGED, runner),
      events.on(EVENTS.CREDIT_CARDS_CHANGED, runner),
      events.on(EVENTS.SETTINGS_CHANGED, runner),
    ];
    return () => unsubs.forEach((fn) => fn());
  }, [loadData]);

  const subSettings: SubscriptionSettings | undefined = householdSettings?.subscriptions;

  // Opt-in browser notification digest once per day while app is open
  useEffect(() => {
    if (loading || settingsLoading || items.length === 0) return;
    if (!subSettings?.browserNotifications) return;
    void subscriptionService.maybeSendBrowserDigest(items, subSettings);
  }, [loading, settingsLoading, items, subSettings]);

  const paymentOptions: PaymentAccountOption[] = useMemo(
    () => [
      ...accounts.map((a) => ({
        id: a.id,
        name: a.name,
        currency: a.currency || 'INR',
        isCard: false,
      })),
      ...creditCards.map((c) => ({
        id: c.id,
        name: c.lastFourDigits ? `${c.name} ••${c.lastFourDigits}` : c.name,
        currency: 'INR',
        isCard: true,
      })),
    ],
    [accounts, creditCards],
  );

  const summary = useMemo(
    () => computeSubscriptionSummary(items, categories, paymentOptions, new Date(), subSettings),
    [items, categories, paymentOptions, subSettings],
  );

  const alerts = useMemo(
    () => computeRenewalAlerts(items, new Date(), subSettings, { includeIncome: false, includeSnoozed: true }),
    [items, subSettings],
  );

  const actionableAlerts = useMemo(
    () => getActionableAlerts(items, new Date(), subSettings),
    [items, subSettings],
  );

  const projection12m = useMemo(
    () => projectCashflow12Months(items, new Date(), 12),
    [items],
  );

  const budgetProjection = useMemo(
    () => computeBudgetProjection(items, budgets, transactions, categories, householdSettings, new Date()),
    [items, budgets, transactions, categories, householdSettings],
  );

  const priceHikes = useMemo(() => detectPriceHikes(items), [items]);
  const duplicates = useMemo(() => detectDuplicateProviders(items), [items]);

  const createSubscription = useCallback(
    async (data: Omit<RecurringTransaction, 'id' | 'createdAt' | 'updatedAt' | 'householdId'>) => {
      return subscriptionService.create(data);
    },
    [],
  );

  const updateSubscription = useCallback(
    async (id: string, data: Partial<RecurringTransaction>) => {
      return subscriptionService.update(id, data);
    },
    [],
  );

  const deleteSubscription = useCallback(async (id: string) => {
    return subscriptionService.delete(id);
  }, []);

  const markPaid = useCallback(
    async (id: string, payload: { accountId: string; amount?: number; date?: string; note?: string }) => {
      return subscriptionService.markPaid(id, payload);
    },
    [],
  );

  const linkTransaction = useCallback(
    async (item: RecurringTransaction, tx: Transaction) => {
      return subscriptionService.linkExistingTransaction(item, tx);
    },
    [],
  );

  const pauseSubscription = useCallback(async (id: string) => subscriptionService.pause(id), []);
  const resumeSubscription = useCallback(async (id: string) => subscriptionService.resume(id), []);
  const cancelSubscription = useCallback(async (id: string) => subscriptionService.cancel(id), []);
  const convertTrial = useCallback(async (id: string) => subscriptionService.convertTrialToActive(id), []);
  const snoozeAlert = useCallback(async (id: string, days = 2) => subscriptionService.snoozeAlert(id, days), []);
  const clearSnooze = useCallback(async (id: string) => subscriptionService.clearSnooze(id), []);
  const updateSettings = useCallback(
    async (patch: Partial<SubscriptionSettings>) => subscriptionService.updateSettings(patch),
    [],
  );

  return {
    items,
    categories,
    accounts,
    creditCards,
    paymentOptions,
    transactions,
    budgets,
    settings: subSettings,
    householdSettings,
    loading: loading || catsLoading || budgetsLoading || txLoading || settingsLoading,
    summary,
    alerts,
    actionableAlerts,
    projection12m,
    budgetProjection,
    priceHikes,
    duplicates,
    reload: loadData,
    createSubscription,
    updateSubscription,
    deleteSubscription,
    markPaid,
    linkTransaction,
    pauseSubscription,
    resumeSubscription,
    cancelSubscription,
    convertTrial,
    snoozeAlert,
    clearSnooze,
    updateSettings,
  };
}

/** Lightweight alert count hook for Navbar badges and Dashboard. */
export function useSubscriptionAlertCount(): number {
  const [count, setCount] = useState(0);

  const refresh = useCallback(async () => {
    try {
      const householdId = await getHouseholdId();
      if (!householdId) return;
      const [subs, settings] = await Promise.all([
        subscriptionService.getAll(householdId),
        import('@/lib/localdb-services').then((m) => m.householdSettingsService.get(householdId)),
      ]);
      const actionable = getActionableAlerts(subs, new Date(), settings?.subscriptions);
      setCount(actionable.length);
    } catch {
      // keep previous count silently
    }
  }, []);

  useEffect(() => {
    refresh();
    const runner = createCoalescedRunner(refresh);
    const unsubs = [
      events.on(EVENTS.RECURRING_CHANGED, runner),
      events.on(EVENTS.ACCOUNTS_CHANGED, runner),
      events.on(EVENTS.CREDIT_CARDS_CHANGED, runner),
      events.on(EVENTS.SETTINGS_CHANGED, runner),
    ];
    return () => unsubs.forEach((fn) => fn());
  }, [refresh]);

  return count;
}
