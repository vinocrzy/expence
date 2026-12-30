/**
 * Local-First Hooks
 * React hooks wrapping local database services for easy component usage
 */

'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  transactionService,
  accountService,
  categoryService,
  creditCardService,
  loanService,
  budgetService,
  sharedDataService,
  householdSettingsService,
  getHouseholdId,
} from '@/lib/localdb-services';
import { filterVisibleAccounts, filterVisibleCreditCards } from '@/lib/incognito';
import {
  calculateMonthlyStats,
  calculateCategoryBreakdown,
  type MonthlyStats,
  type CategoryBreakdown,
} from '@/lib/analytics';
import type { 
  Transaction, 
  Account, 
  Category,
  CreditCard,
  Loan,
  Budget,
  HouseholdSettings,
} from '@/lib/db-types';
import { events, EVENTS } from '@/lib/events';
import { computePiggyStats } from '@/lib/piggy-bank';

// Coalesce synchronous bursts of events (e.g. tx + account + card) into a single
// microtask reload so mutations don't trigger 3x redundant PouchDB reads.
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

const sortTransactionsDesc = (list: Transaction[]) =>
  [...list].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

// Helper to get role
const getUserRole = () => {
    if (typeof window !== 'undefined') {
        return localStorage.getItem('household_role') || 'OWNER';
    }
    return 'OWNER';
};

// ============================================
// TRANSACTION HOOKS
// ============================================

// ============================================
// TRANSACTION HOOKS
// ============================================

export function useTransactions(options?: { includeIncognito?: boolean }) {
  const includeIncognito = options?.includeIncognito ?? false;
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);
  const loadSeqRef = useRef(0);

  const loadTransactions = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    try {
      const householdId = await getHouseholdId();
      const data = await transactionService.getAll(householdId, { includeIncognito });
      if (seq === loadSeqRef.current) {
        setTransactions(data);
      }
    } catch (error) {
      console.error('Failed to load transactions:', error);
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, [includeIncognito]);

  useEffect(() => {
    loadTransactions();
    const scheduledReload = createCoalescedRunner(loadTransactions);
    const unsubs = [
      events.on(EVENTS.TRANSACTIONS_CHANGED, scheduledReload),
      events.on(EVENTS.ACCOUNTS_CHANGED, scheduledReload),
      events.on(EVENTS.CREDIT_CARDS_CHANGED, scheduledReload),
      events.on(EVENTS.SETTINGS_CHANGED, scheduledReload),
    ];
    return () => unsubs.forEach(fn => fn());
  }, [loadTransactions]);

  const addTransaction = useCallback(async (data: Omit<Transaction, 'id' | 'createdAt' | 'updatedAt' | 'householdId'>) => {
    const transaction = await transactionService.create(data);
    loadSeqRef.current++;
    setTransactions(prev => sortTransactionsDesc([transaction, ...prev.filter(t => t.id !== transaction.id)]));
    events.emit(EVENTS.TRANSACTIONS_CHANGED);
    events.emit(EVENTS.ACCOUNTS_CHANGED); // Adding transaction might change account balance
    events.emit(EVENTS.CREDIT_CARDS_CHANGED); // ...or a credit card's outstanding
    return transaction;
  }, []);

  const updateTransaction = useCallback(async (id: string, data: Partial<Transaction>) => {
    const updated = await transactionService.update(id, data);
    loadSeqRef.current++;
    setTransactions(prev => sortTransactionsDesc(prev.map(t => (t.id === id ? updated : t))));
    events.emit(EVENTS.TRANSACTIONS_CHANGED);
    events.emit(EVENTS.ACCOUNTS_CHANGED);
    events.emit(EVENTS.CREDIT_CARDS_CHANGED);
    return updated;
  }, []);

  const deleteTransaction = useCallback(async (id: string) => {
    await transactionService.delete(id);
    loadSeqRef.current++;
    setTransactions(prev => prev.filter(t => t.id !== id));
    events.emit(EVENTS.TRANSACTIONS_CHANGED);
    events.emit(EVENTS.ACCOUNTS_CHANGED);
    events.emit(EVENTS.CREDIT_CARDS_CHANGED);
  }, []);

  return {
    transactions,
    loading,
    addTransaction,
    updateTransaction,
    deleteTransaction,
    refresh: loadTransactions,
  };
}

// ============================================
// ACCOUNT HOOKS
// ============================================

export function useAccounts(options?: { includeIncognito?: boolean }) {
  const includeIncognito = options?.includeIncognito ?? false;
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);

  const loadAccounts = useCallback(async () => {
    try {
      const householdId = await getHouseholdId();
      const [data, settings] = await Promise.all([
        accountService.getAll(householdId),
        includeIncognito ? Promise.resolve(null) : householdSettingsService.get(householdId),
      ]);
      const visible = includeIncognito
        ? data
        : filterVisibleAccounts(data, Boolean(settings?.incognitoMode));
      setAccounts(visible);
    } catch (error) {
      console.error('Failed to load accounts:', error);
    } finally {
      setLoading(false);
    }
  }, [includeIncognito]);

  useEffect(() => {
    loadAccounts();
    const scheduledReload = createCoalescedRunner(loadAccounts);
    const unsubs = [
      events.on(EVENTS.ACCOUNTS_CHANGED, scheduledReload),
      events.on(EVENTS.SETTINGS_CHANGED, scheduledReload),
    ];
    return () => unsubs.forEach(fn => fn());
  }, [loadAccounts]);

  const addAccount = useCallback(async (data: Omit<Account, 'id' | 'createdAt' | 'updatedAt' | 'householdId'>) => {
    const account = await accountService.create(data);
    events.emit(EVENTS.ACCOUNTS_CHANGED);
    return account;
  }, []);

  const updateAccount = useCallback(async (id: string, data: Partial<Account>) => {
    await accountService.update(id, data);
    events.emit(EVENTS.ACCOUNTS_CHANGED);
  }, []);

  const deleteAccount = useCallback(async (id: string) => {
    await accountService.delete(id);
    events.emit(EVENTS.ACCOUNTS_CHANGED);
  }, []);

  return {
    accounts,
    loading,
    addAccount,
    updateAccount,
    deleteAccount,
    refresh: loadAccounts,
  };
}

// ============================================
// CATEGORY HOOKS
// ============================================

export function useCategories() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);

  const loadCategories = useCallback(async () => {
    try {
      const householdId = await getHouseholdId();
      const data = await categoryService.getAll(householdId);
      setCategories(data);
    } catch (error) {
      console.error('Failed to load categories:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCategories();
    return events.on(EVENTS.CATEGORIES_CHANGED, loadCategories);
  }, [loadCategories]);

  const addCategory = useCallback(async (data: Omit<Category, 'id' | 'createdAt' | 'updatedAt' | 'householdId'>) => {
    // householdId is handled by the service internally
    const category = await categoryService.create(data);
    setCategories(prev => [...prev.filter(c => c.id !== category.id), category]);
    events.emit(EVENTS.CATEGORIES_CHANGED);
    return category;
  }, []);

  const updateCategory = useCallback(async (id: string, data: Partial<Category>) => {
    const updated = await categoryService.update(id, data);
    setCategories(prev => prev.map(c => (c.id === id ? updated : c)));
    events.emit(EVENTS.CATEGORIES_CHANGED);
    return updated;
  }, []);

  const deleteCategory = useCallback(async (id: string) => {
    await categoryService.delete(id);
    setCategories(prev => prev.filter(c => c.id !== id));
    events.emit(EVENTS.CATEGORIES_CHANGED);
  }, []);

  return {
    categories,
    loading,
    addCategory,
    updateCategory,
    deleteCategory,
    refresh: loadCategories,
  };
}

// ============================================
// CREDIT CARD HOOKS
// ============================================

export function useCreditCards(options?: { includeIncognito?: boolean }) {
  const includeIncognito = options?.includeIncognito ?? false;
  const [creditCards, setCreditCards] = useState<CreditCard[]>([]);
  const [loading, setLoading] = useState(true);

  const loadCreditCards = useCallback(async () => {
    try {
      const householdId = await getHouseholdId();
      const [data, settings] = await Promise.all([
        creditCardService.getAll(householdId),
        includeIncognito ? Promise.resolve(null) : householdSettingsService.get(householdId),
      ]);
      const visible = includeIncognito
        ? data
        : filterVisibleCreditCards(data, Boolean(settings?.incognitoMode));
      setCreditCards(visible);
    } catch (error) {
      console.error('Failed to load credit cards:', error);
    } finally {
      setLoading(false);
    }
  }, [includeIncognito]);

  useEffect(() => {
    loadCreditCards();
    const scheduledReload = createCoalescedRunner(loadCreditCards);
    const unsubs = [
      events.on(EVENTS.CREDIT_CARDS_CHANGED, scheduledReload),
      events.on(EVENTS.SETTINGS_CHANGED, scheduledReload),
    ];
    return () => unsubs.forEach(fn => fn());
  }, [loadCreditCards]);

  const addCreditCard = useCallback(async (data: Omit<CreditCard, 'id' | 'createdAt' | 'updatedAt' | 'householdId'>) => {
    // householdId is handled by the service internally
    const creditCard = await creditCardService.create(data);
    events.emit(EVENTS.CREDIT_CARDS_CHANGED);
    return creditCard;
  }, []);

  const updateCreditCard = useCallback(async (id: string, data: Partial<CreditCard>) => {
    await creditCardService.update(id, data);
    events.emit(EVENTS.CREDIT_CARDS_CHANGED);
  }, []);

  const deleteCreditCard = useCallback(async (id: string) => {
    await creditCardService.delete(id);
    events.emit(EVENTS.CREDIT_CARDS_CHANGED);
  }, []);

  return {
    creditCards,
    loading,
    addCreditCard,
    updateCreditCard,
    deleteCreditCard,
    refresh: loadCreditCards,
  };
}

// ============================================
// LOAN HOOKS
// ============================================

export function useLoans() {
  const [loans, setLoans] = useState<Loan[]>([]);
  const [loading, setLoading] = useState(true);

  const loadLoans = useCallback(async () => {
    try {
      const householdId = await getHouseholdId();
      const data = await loanService.getAll(householdId);
      setLoans(data);
    } catch (error) {
      console.error('Failed to load loans:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLoans();
    return events.on(EVENTS.LOANS_CHANGED, loadLoans);
  }, [loadLoans]);

  const addLoan = useCallback(async (data: Omit<Loan, 'id' | 'createdAt' | 'updatedAt' | 'householdId'>) => {
    // householdId is handled by the service internally
    const loan = await loanService.create(data);
    events.emit(EVENTS.LOANS_CHANGED);
    return loan;
  }, []);

  const updateLoan = useCallback(async (id: string, data: Partial<Loan>) => {
    await loanService.update(id, data);
    events.emit(EVENTS.LOANS_CHANGED);
  }, []);

  const deleteLoan = useCallback(async (id: string) => {
    await loanService.delete(id);
    events.emit(EVENTS.LOANS_CHANGED);
  }, []);

  return {
    loans,
    loading,
    addLoan,
    updateLoan,
    deleteLoan,
    refresh: loadLoans,
  };
}

// ============================================
// BUDGET HOOKS
// ============================================

export function useBudgets() {
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [loading, setLoading] = useState(true);

  const loadBudgets = useCallback(async () => {
    try {
      const householdId = await getHouseholdId();
      const data = await budgetService.getAll(householdId);
      setBudgets(data);
    } catch (error) {
      console.error('Failed to load budgets:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBudgets();
    return events.on(EVENTS.BUDGETS_CHANGED, loadBudgets);
  }, [loadBudgets]);

  const addBudget = useCallback(async (data: Omit<Budget, 'id' | 'createdAt' | 'updatedAt' | 'householdId'>) => {
    // householdId is handled by the service internally
    const budget = await budgetService.create(data);
    events.emit(EVENTS.BUDGETS_CHANGED);
    return budget;
  }, []);

  const updateBudget = useCallback(async (id: string, data: Partial<Budget>) => {
    await budgetService.update(id, data);
    events.emit(EVENTS.BUDGETS_CHANGED);
  }, []);

  const deleteBudget = useCallback(async (id: string) => {
    await budgetService.delete(id);
    events.emit(EVENTS.BUDGETS_CHANGED);
  }, []);

  return {
    budgets,
    loading,
    addBudget,
    updateBudget,
    deleteBudget,
    refresh: loadBudgets,
  };
}

// ============================================
// ANALYTICS HOOKS
// ============================================

export function useAnalytics(months: number = 12) {
  const [monthlyData, setMonthlyData] = useState<MonthlyStats[]>([]);
  const [categoryData, setCategoryData] = useState<CategoryBreakdown[]>([]);
  const [loading, setLoading] = useState(true);

  const loadAnalytics = useCallback(async () => {
    try {
      const householdId = await getHouseholdId();
      const endDate = new Date();
      const startDate = new Date();
      startDate.setMonth(startDate.getMonth() - months);

      // Load monthly stats
      const monthly = await calculateMonthlyStats(householdId, startDate, endDate);
      setMonthlyData(monthly);

      // Load category breakdown for the same period
      const categories = await calculateCategoryBreakdown(householdId, startDate, endDate);
      setCategoryData(categories);
    } catch (error) {
      console.error('Failed to load analytics:', error);
    } finally {
      setLoading(false);
    }
  }, [months]);

  useEffect(() => {
    loadAnalytics();
    const scheduledReload = createCoalescedRunner(loadAnalytics);
    const unsubs = [
      events.on(EVENTS.TRANSACTIONS_CHANGED, scheduledReload),
      events.on(EVENTS.ACCOUNTS_CHANGED, scheduledReload),
      events.on(EVENTS.CREDIT_CARDS_CHANGED, scheduledReload),
      events.on(EVENTS.CATEGORIES_CHANGED, scheduledReload),
      events.on(EVENTS.SETTINGS_CHANGED, scheduledReload),
    ];
    return () => unsubs.forEach(fn => fn());
  }, [loadAnalytics]);

  return {
    monthlyData,
    categoryData,
    loading,
    refresh: loadAnalytics,
  };
}

// ============================================
// HOUSEHOLD SETTINGS HOOK
// ============================================

/**
 * Provides the current household's salary-cycle settings and an updater.
 * Defaults to `cycleType: 'CALENDAR'` (backward-compatible) when no settings
 * document exists yet.
 */
export function useHouseholdSettings() {
  const [settings, setSettings] = useState<HouseholdSettings | null>(null);
  const [loading, setLoading] = useState(true);

  const loadSettings = useCallback(async () => {
    try {
      const householdId = await getHouseholdId();
      const data = await householdSettingsService.get(householdId);
      setSettings(data);
    } catch (error) {
      console.error('Failed to load household settings:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSettings();
    return events.on(EVENTS.SETTINGS_CHANGED, loadSettings);
  }, [loadSettings]);

  const updateSettings = useCallback(
    async (
      patch: Partial<Pick<HouseholdSettings['salaryCycle'], 'cycleType'>> & {
        incognitoMode?: boolean;
      },
    ) => {
      const householdId = await getHouseholdId();
      const updated = await householdSettingsService.upsert(householdId, patch);
      setSettings(updated);
      events.emit(EVENTS.SETTINGS_CHANGED);
    },
    [],
  );

  return {
    settings,
    incognitoMode: Boolean(settings?.incognitoMode),
    loading,
    updateSettings,
  };
}


// ============================================
// PIGGY BANK HOOK
// ============================================

export function usePiggyBank() {
  const { accounts, loading: accLoading, updateAccount } = useAccounts();
  const { transactions, loading: txLoading } = useTransactions();

  const piggy = useMemo(() => accounts.find(a => a.isPiggyBank && !a.isArchived), [accounts]);
  const stats = useMemo(
    () => (piggy ? computePiggyStats(transactions, piggy.id, piggy.piggyMonthlyGoal) : null),
    [piggy, transactions]
  );

  const setGoal = useCallback(
    async (goal: number | undefined) => {
      if (piggy) await updateAccount(piggy.id, { piggyMonthlyGoal: goal });
    },
    [piggy, updateAccount]
  );

  return { piggy, stats, loading: accLoading || txLoading, setGoal };
}
