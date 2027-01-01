/**
 * Analytics and Financial Calculations
 * Business logic moved from backend to frontend for local-first architecture
 */

import { transactionService, accountService, categoryService } from './localdb-services';
import type { Transaction, Category } from './db-types';
import { piggyFlow } from './piggy-bank';

// ============================================
// ANALYTICS CALCULATIONS
// ============================================

export interface MonthlyStats {
  month: string;
  income: number;
  expense: number;
  investment: number;
  debt: number;
  net: number;
}

export interface CategoryBreakdown {
  categoryId: string;
  categoryName: string;
  color?: string;
  amount: number;
  percentage: number;
  transactionCount: number;
}

export interface TrendData {
  date: string;
  income: number;
  expense: number;
  investment: number;
  debt: number;
}

/**
 * Collects IDs of categories marked as unaccountable (excluded from analytics/spending calculations).
 */
export function getUnaccountableCategoryIds(
  categories: Pick<Category, 'id' | 'isUnaccountable'>[]
): Set<string> {
  const ids = new Set<string>();
  for (const cat of categories) {
    if (cat.isUnaccountable) ids.add(cat.id);
  }
  return ids;
}

/**
 * Computes monthly stats from in-memory transactions and categories,
 * excluding transactions (or split portions) belonging to unaccountable categories.
 */
export function computeMonthlyStats(
  transactions: Transaction[],
  categories: Category[] = []
): MonthlyStats[] {
  const unaccountableIds = getUnaccountableCategoryIds(categories);
  const monthlyMap = new Map<string, { income: number; expense: number; investment: number; debt: number }>();

  const addAmount = (monthKey: string, type: Transaction['type'], amount: number) => {
    if (!amount) return;
    if (!monthlyMap.has(monthKey)) {
      monthlyMap.set(monthKey, { income: 0, expense: 0, investment: 0, debt: 0 });
    }
    const stats = monthlyMap.get(monthKey)!;
    if (type === 'INCOME') {
      stats.income += amount;
    } else if (type === 'EXPENSE') {
      stats.expense += amount;
    } else if (type === 'INVESTMENT') {
      stats.investment += amount;
    } else if (type === 'DEBT') {
      stats.debt += amount;
    }
  };

  transactions.forEach((t) => {
    const date = new Date(t.date);
    const monthKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

    if (t.isSplit && t.splits && t.splits.length > 0) {
      t.splits.forEach((split) => {
        if (split.categoryId && unaccountableIds.has(split.categoryId)) return;
        addAmount(monthKey, t.type, split.amount);
      });
    } else {
      if (t.categoryId && unaccountableIds.has(t.categoryId)) return;
      addAmount(monthKey, t.type, t.amount);
    }
  });

  // Convert to array
  return Array.from(monthlyMap.entries()).map(([month, stats]) => ({
    month,
    income: stats.income,
    expense: stats.expense,
    investment: stats.investment,
    debt: stats.debt,
    net: stats.income - stats.expense,
  })).sort((a, b) => a.month.localeCompare(b.month));
}

/**
 * Calculate monthly stats for a date range
 */
export async function calculateMonthlyStats(
  householdId: string,
  startDate: Date,
  endDate: Date
): Promise<MonthlyStats[]> {
  const [transactions, categories] = await Promise.all([
    transactionService.getByDateRange(householdId, startDate, endDate),
    categoryService.getAll(householdId),
  ]);

  return computeMonthlyStats(transactions, categories);
}

/**
 * Computes category breakdown from in-memory transactions and categories,
 * excluding unaccountable categories (and Investment/Debt categories for expenses).
 * Percentages are calculated against the included total.
 */
export function computeCategoryBreakdown(
  transactions: Transaction[],
  categories: Category[],
  type: 'INCOME' | 'EXPENSE' = 'EXPENSE'
): CategoryBreakdown[] {
  const categoryLookup = new Map(categories.map(c => [c.id, c]));
  const filtered = transactions.filter((t) => t.type === type);

  // Group by category
  const categoryMap = new Map<string, { amount: number; count: number }>();

  const shouldExclude = (categoryId: string): boolean => {
    const category = categoryLookup.get(categoryId);
    if (!category) return false;
    if (category.isUnaccountable) return true;
    if (type === 'EXPENSE' && (category.type === 'INVESTMENT' || category.type === 'DEBT')) {
      return true;
    }
    return false;
  };

  filtered.forEach((t) => {
    if (t.isSplit && t.splits && t.splits.length > 0) {
        t.splits.forEach(split => {
            const categoryId = split.categoryId || 'uncategorized';
            if (shouldExclude(categoryId)) return;

            if (!categoryMap.has(categoryId)) {
                categoryMap.set(categoryId, { amount: 0, count: 0 });
            }
            const cat = categoryMap.get(categoryId)!;
            cat.amount += split.amount;
            cat.count += 1;
        });
    } else {
        const categoryId = t.categoryId || 'uncategorized';
        if (shouldExclude(categoryId)) return;

        if (!categoryMap.has(categoryId)) {
            categoryMap.set(categoryId, { amount: 0, count: 0 });
        }
        const cat = categoryMap.get(categoryId)!;
        cat.amount += t.amount;
        cat.count += 1;
    }
  });

  const total = Array.from(categoryMap.values()).reduce((sum, data) => sum + data.amount, 0);

  // Convert to array
  return Array.from(categoryMap.entries())
    .map(([categoryId, data]) => {
      const category = categoryLookup.get(categoryId);
      return {
        categoryId,
        categoryName: category?.name || (categoryId === 'uncategorized' ? 'Uncategorized' : 'Unknown'),
        color: category?.color,
        amount: data.amount,
        percentage: total > 0 ? (data.amount / total) * 100 : 0,
        transactionCount: data.count,
      };
    })
    .sort((a, b) => b.amount - a.amount);
}

/**
 * Calculate category breakdown for expenses
 */
export async function calculateCategoryBreakdown(
  householdId: string,
  startDate: Date,
  endDate: Date,
  type: 'INCOME' | 'EXPENSE' = 'EXPENSE'
): Promise<CategoryBreakdown[]> {
  const [transactions, categories] = await Promise.all([
    transactionService.getByDateRange(householdId, startDate, endDate),
    categoryService.getAll(householdId)
  ]);

  return computeCategoryBreakdown(transactions, categories, type);
}

/**
 * Calculate sub-category breakdown for a specific category
 */
export async function calculateSubCategoryBreakdown(
  householdId: string,
  startDate: Date,
  endDate: Date,
  categoryId: string
): Promise<CategoryBreakdown[]> {
  const [transactions, category] = await Promise.all([
    transactionService.getByDateRange(householdId, startDate, endDate),
    categoryService.getById(categoryId)
  ]);

  if (!category || category.isUnaccountable) return [];

  // Filter transactions that are either directly in this category OR have a split in this category
  const filtered = transactions.filter((t) => {
      if (t.type !== 'EXPENSE') return false;
      if (t.categoryId === categoryId) return true;
      if (t.isSplit && t.splits) {
          return t.splits.some(s => s.categoryId === categoryId);
      }
      return false;
  });

  const total = filtered.reduce((sum, t) => {
      if (t.isSplit && t.splits) {
          // Only count the portions belonging to this category
          return sum + t.splits
            .filter(s => s.categoryId === categoryId)
            .reduce((sSum, s) => sSum + s.amount, 0);
      }
      return sum + t.amount;
  }, 0);

  // Group by sub-category
  const subCategoryMap = new Map<string, { amount: number; count: number }>();

  filtered.forEach((t) => {
    if (t.isSplit && t.splits) {
        t.splits.forEach(s => {
            if (s.categoryId === categoryId) {
                const subId = s.subCategoryId || 'unspecified'; 
                
                if (!subCategoryMap.has(subId)) {
                    subCategoryMap.set(subId, { amount: 0, count: 0 });
                }
                const sub = subCategoryMap.get(subId)!;
                sub.amount += s.amount;
                sub.count += 1;
            }
        });
    } else {
        const subId = t.subCategoryId || 'unspecified';
        if (!subCategoryMap.has(subId)) {
            subCategoryMap.set(subId, { amount: 0, count: 0 });
        }
        const sub = subCategoryMap.get(subId)!;
        sub.amount += t.amount;
        sub.count += 1;
    }
  });

  // Convert to array
  return Array.from(subCategoryMap.entries())
    .map(([subId, data]) => {
      const subName = category.subCategories?.find(sc => sc.id === subId)?.name || (subId === 'unspecified' ? 'Unspecified' : 'Unknown');
      
      return {
        categoryId: subId, // Using subId as ID for consistency in UI
        categoryName: subName,
        color: category.color, // Inherit parent color
        amount: data.amount,
        percentage: total > 0 ? (data.amount / total) * 100 : 0,
        transactionCount: data.count,
      };
    })
    .sort((a, b) => b.amount - a.amount);
}

/**
 * Computes daily/weekly trends from in-memory transactions.
 */
export function computeTrends(
  transactions: Transaction[],
  granularity: 'daily' | 'weekly' = 'daily'
): TrendData[] {
  // Group by date
  const trendMap = new Map<string, { income: number; expense: number; investment: number; debt: number }>();

  transactions.forEach((t) => {
    let dateKey: string;
    const date = new Date(t.date);
    
    if (granularity === 'daily') {
      dateKey = date.toISOString().split('T')[0];
    } else {
      // Weekly: start of week
      const d = new Date(date);
      const day = d.getDay();
      const diff = d.getDate() - day;
      const weekStart = new Date(d.setDate(diff));
      dateKey = weekStart.toISOString().split('T')[0];
    }

    if (!trendMap.has(dateKey)) {
      trendMap.set(dateKey, { income: 0, expense: 0, investment: 0, debt: 0 });
    }

    const trend = trendMap.get(dateKey)!;
    if (t.type === 'INCOME') {
      trend.income += t.amount;
    } else if (t.type === 'EXPENSE') {
      trend.expense += t.amount;
    } else if (t.type === 'INVESTMENT') {
      trend.investment += t.amount;
    } else if (t.type === 'DEBT') {
      trend.debt += t.amount;
    }
  });

  // Convert to array and sort
  return Array.from(trendMap.entries())
    .map(([date, data]) => ({
      date,
      income: data.income,
      expense: data.expense,
      investment: data.investment,
      debt: data.debt,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Calculate daily/weekly trends
 */
export async function calculateTrends(
  householdId: string,
  startDate: Date,
  endDate: Date,
  granularity: 'daily' | 'weekly' = 'daily'
): Promise<TrendData[]> {
  const transactions = await transactionService.getByDateRange(
    householdId,
    startDate,
    endDate
  );

  return computeTrends(transactions, granularity);
}

/**
 * Calculate savings rate
 */
export async function calculateSavingsRate(
  householdId: string,
  startDate: Date,
  endDate: Date
): Promise<number> {
  const income = await transactionService.getTotalIncome(householdId, startDate, endDate);
  const expense = await transactionService.getTotalExpense(householdId, startDate, endDate);
  
  if (income === 0) return 0;
  return ((income - expense) / income) * 100;
}

/**
 * Get top spending categories
 */
export async function getTopSpendingCategories(
  householdId: string,
  startDate: Date,
  endDate: Date,
  limit: number = 5
): Promise<CategoryBreakdown[]> {
  const breakdown = await calculateCategoryBreakdown(householdId, startDate, endDate, 'EXPENSE');
  return breakdown.slice(0, limit);
}

/**
 * Calculate net worth (sum of all account balances)
 */
export async function calculateNetWorth(householdId: string): Promise<number> {
  const accountBalance = await accountService.calculateTotalBalance(householdId);
  
  // Get all-time investments
  // Note: specific date range 'all time' - using a wide range
  const start = new Date(0); 
  const end = new Date();
  end.setFullYear(end.getFullYear() + 100); // Future proof

  const investments = await transactionService.getTotalInvestments(householdId, start, end);

  return accountBalance + investments;
}

export async function calculateTotalInvestments(
  householdId: string,
  startDate?: Date,
  endDate?: Date
): Promise<number> {
    const start = startDate || new Date(0);
    const end = endDate || new Date(); 
    end.setHours(23,59,59,999);
    if (!endDate) end.setFullYear(end.getFullYear() + 100);

    return transactionService.getTotalInvestments(householdId, start, end);
}

/**
 * Canonical 4-slice cash flow & dual savings breakdown:
 *   Income = Expense + Debt + Investment + Free Cash Saved
 *   Real Savings = Investment + Free Cash Saved (= Income − Expense − Debt)
 */
export interface CashFlowBreakdown {
  /** Living expenses + debt repayments + investments */
  totalOutflow: number;
  /** Cash left in bank after living expenses, debt repayments, and investments */
  freeCashFlow: number;
  /** % of income kept as unallocated cash this period */
  cashSavingsRate: number;
  /** % of income moved into investments/assets (Gold, SIP, Stocks, etc.) */
  investmentRate: number;
  /** Total wealth preserved: investments + cash left in bank */
  realSavingsAmount: number;
  /** True savings rate including investments: (investment + freeCashFlow) / income * 100 */
  realSavingsRate: number;
}

export function computeCashFlowBreakdown(
  income: number,
  expense: number,
  investment: number = 0,
  debt: number = 0,
): CashFlowBreakdown {
  const totalOutflow = expense + debt + investment;
  const freeCashFlow = income - totalOutflow;
  const realSavingsAmount = investment + freeCashFlow; // === income - expense - debt
  const cashSavingsRate = income > 0 ? (freeCashFlow / income) * 100 : 0;
  const investmentRate = income > 0 ? (investment / income) * 100 : 0;
  const realSavingsRate = income > 0 ? (realSavingsAmount / income) * 100 : 0;

  return {
    totalOutflow,
    freeCashFlow,
    cashSavingsRate,
    investmentRate,
    realSavingsAmount,
    realSavingsRate,
  };
}

/**
 * Net cash moved into (+) or out of (−) the user's piggy bank account
 * for the given transactions, reusing the canonical piggyFlow helper.
 */
export function computePiggyNetFlow(
  transactions: Transaction[],
  piggyAccountId?: string | null,
): number {
  if (!piggyAccountId) return 0;
  return transactions.reduce((sum, tx) => sum + piggyFlow(tx, piggyAccountId), 0);
}

/**
 * True when a TRANSFER moves money into a credit card (paying down card debt
 * rather than transferring between liquid bank/cash accounts).
 */
export function isCreditCardPayment(
  tx: Pick<Transaction, 'type' | 'transferAccountId'>,
  creditCardIds?: ReadonlySet<string> | string[],
): boolean {
  if (tx.type !== 'TRANSFER' || !tx.transferAccountId || !creditCardIds) return false;
  return Array.isArray(creditCardIds)
    ? creditCardIds.includes(tx.transferAccountId)
    : creditCardIds.has(tx.transferAccountId);
}

/**
 * Total credit card debt cleared via Bank -> Credit Card transfers in the given transactions.
 * Kept separate from totalOutflow / totalDebt so card purchases aren't double-counted.
 */
export function computeCreditCardPayments(
  transactions: Transaction[],
  creditCardIds?: ReadonlySet<string> | string[],
): number {
  if (!creditCardIds) return 0;
  const idSet = creditCardIds instanceof Set ? creditCardIds : new Set(creditCardIds);
  if (idSet.size === 0) return 0;
  return transactions
    .filter((tx) => isCreditCardPayment(tx, idSet))
    .reduce((sum, tx) => sum + tx.amount, 0);
}

/**
 * Get cash flow summary
 */
export interface CashFlowSummary {
  totalIncome: number;
  totalExpense: number;
  totalInvestment: number;
  totalDebt: number;
  /** Bank -> Credit Card transfers (debt cleared). Excluded from totalOutflow to avoid double-counting card expenses. */
  creditCardPayments: number;
  totalOutflow: number;
  /** Cash left after expense, debt, and investment */
  freeCashFlow: number;
  /** Cash saved rate (% of income left unspent/uninvested) */
  cashSavingsRate: number;
  /** % of income invested (Gold, SIP, etc.) */
  investmentRate: number;
  /** Cash saved + invested */
  realSavingsAmount: number;
  /** Real savings rate incl. investments */
  realSavingsRate: number;
  /** Alias for freeCashFlow (cash left in bank) */
  netCashFlow: number;
  /** Alias for realSavingsRate (wealth-building rate incl. investments) */
  savingsRate: number;
  averageDailyIncome: number;
  averageDailyExpense: number;
}

/**
 * Computes cash flow summary from in-memory transactions already scoped to [startDate, endDate].
 */
export function computeCashFlowSummary(
  transactions: Transaction[],
  startDate: Date,
  endDate: Date,
  creditCardIds?: ReadonlySet<string> | string[],
): CashFlowSummary {
  const income = transactions
    .filter(t => t.type === 'INCOME')
    .reduce((sum, t) => sum + t.amount, 0);
  const expense = transactions
    .filter(t => t.type === 'EXPENSE')
    .reduce((sum, t) => sum + t.amount, 0);
  const investment = transactions
    .filter(t => t.type === 'INVESTMENT')
    .reduce((sum, t) => sum + t.amount, 0);
  const debt = transactions
    .filter(t => t.type === 'DEBT')
    .reduce((sum, t) => sum + t.amount, 0);
  const creditCardPayments = computeCreditCardPayments(transactions, creditCardIds);

  const breakdown = computeCashFlowBreakdown(income, expense, investment, debt);
  const days = Math.ceil((endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24));

  return {
    totalIncome: income,
    totalExpense: expense,
    totalInvestment: investment,
    totalDebt: debt,
    creditCardPayments,
    totalOutflow: breakdown.totalOutflow,
    freeCashFlow: breakdown.freeCashFlow,
    cashSavingsRate: breakdown.cashSavingsRate,
    investmentRate: breakdown.investmentRate,
    realSavingsAmount: breakdown.realSavingsAmount,
    realSavingsRate: breakdown.realSavingsRate,
    netCashFlow: breakdown.freeCashFlow,
    savingsRate: breakdown.realSavingsRate,
    averageDailyIncome: days > 0 ? income / days : 0,
    averageDailyExpense: days > 0 ? expense / days : 0,
  };
}

export async function getCashFlowSummary(
  householdId: string,
  startDate: Date,
  endDate: Date
): Promise<CashFlowSummary> {
  const transactions = await transactionService.getByDateRange(householdId, startDate, endDate);
  return computeCashFlowSummary(transactions, startDate, endDate);
}

// ============================================
// FINANCIAL CALCULATIONS
// ============================================

/**
 * Calculate EMI (Equated Monthly Installment)
 */
export function calculateEMI(
  principal: number,
  annualInterestRate: number,
  tenureMonths: number
): number {
  const monthlyRate = annualInterestRate / 12 / 100;
  
  if (monthlyRate === 0) {
    return principal / tenureMonths;
  }
  
  const emi = 
    (principal * monthlyRate * Math.pow(1 + monthlyRate, tenureMonths)) /
    (Math.pow(1 + monthlyRate, tenureMonths) - 1);
  
  return Math.round(emi * 100) / 100;
}

/**
 * Calculate loan amortization schedule
 */
export interface AmortizationEntry {
  month: number;
  emiAmount: number;
  principalPaid: number;
  interestPaid: number;
  remainingBalance: number;
}

export function calculateAmortizationSchedule(
  principal: number,
  annualInterestRate: number,
  tenureMonths: number
): AmortizationEntry[] {
  const emi = calculateEMI(principal, annualInterestRate, tenureMonths);
  const monthlyRate = annualInterestRate / 12 / 100;
  
  const schedule: AmortizationEntry[] = [];
  let remainingBalance = principal;
  
  for (let month = 1; month <= tenureMonths; month++) {
    const interestPaid = remainingBalance * monthlyRate;
    const principalPaid = emi - interestPaid;
    remainingBalance -= principalPaid;
    
    schedule.push({
      month,
      emiAmount: emi,
      principalPaid: Math.round(principalPaid * 100) / 100,
      interestPaid: Math.round(interestPaid * 100) / 100,
      remainingBalance: Math.max(0, Math.round(remainingBalance * 100) / 100),
    });
  }
  
  return schedule;
}

/**
 * Calculate credit card interest
 */
export function calculateCreditCardInterest(
  outstandingAmount: number,
  annualInterestRate: number,
  days: number = 30
): number {
  const dailyRate = annualInterestRate / 365 / 100;
  return outstandingAmount * dailyRate * days;
}

/**
 * Calculate compound interest
 */
export function calculateCompoundInterest(
  principal: number,
  annualRate: number,
  years: number,
  compoundingFrequency: number = 12
): number {
  const rate = annualRate / 100;
  const amount = principal * Math.pow(
    1 + rate / compoundingFrequency,
    compoundingFrequency * years
  );
  return Math.round(amount * 100) / 100;
}

/**
 * Calculate budget utilization percentage
 */
export function calculateBudgetUtilization(spent: number, budgeted: number): number {
  if (budgeted === 0) return 0;
  return (spent / budgeted) * 100;
}

/**
 * Format currency
 */
export function formatCurrency(amount: number, currency: string = 'INR'): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
}

/**
 * Format percentage
 */
export function formatPercentage(value: number, decimals: number = 1): string {
  return `${value.toFixed(decimals)}%`;
}
