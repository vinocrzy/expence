import { describe, expect, it } from 'vitest';
import type { Account, Budget, Category, CreditCard, Loan, Transaction } from '../db-types';
import {
  buildReportFilename,
  getPresetDateRange,
  isDateKeyInRange,
  normalizeDateRange,
  toLocalDateKey,
} from './dateUtils';
import { buildReport, type ReportDataset } from './reportEngine';
import { buildCsvString } from './csvGenerator';

const categories: Category[] = [
  {
    id: 'cat-food',
    name: 'Food',
    type: 'EXPENSE',
    color: '#f43f5e',
    householdId: 'hh-1',
    subCategories: [{ id: 'sub-groceries', name: 'Groceries' }],
  },
  {
    id: 'cat-rent',
    name: 'Rent',
    type: 'EXPENSE',
    color: '#3b82f6',
    householdId: 'hh-1',
  },
  {
    id: 'cat-hidden',
    name: 'Reimbursable',
    type: 'EXPENSE',
    isUnaccountable: true,
    householdId: 'hh-1',
  },
  {
    id: 'cat-salary',
    name: 'Salary',
    type: 'INCOME',
    color: '#10b981',
    householdId: 'hh-1',
  },
  {
    id: 'cat-sip',
    name: 'Mutual Funds',
    type: 'INVESTMENT',
    color: '#a855f7',
    householdId: 'hh-1',
  },
];

const accounts: Account[] = [
  {
    id: 'acc-bank',
    name: 'HDFC Savings',
    type: 'SAVINGS',
    balance: 100000,
    currency: 'INR',
    householdId: 'hh-1',
  },
  {
    id: 'acc-cash',
    name: 'Cash Wallet',
    type: 'CASH',
    balance: 5000,
    currency: 'INR',
    householdId: 'hh-1',
  },
];

const creditCards: CreditCard[] = [
  {
    id: 'cc-1',
    name: 'Regalia',
    bankName: 'HDFC',
    lastFourDigits: '1234',
    creditLimit: 200000,
    currentOutstanding: 20000,
    paymentDueDay: 15,
    householdId: 'hh-1',
  },
];

const transactions: Transaction[] = [
  // Period: Nov 2026
  {
    id: 'tx-salary',
    amount: 80000,
    type: 'INCOME',
    description: 'November Salary',
    date: '2026-11-01',
    categoryId: 'cat-salary',
    accountId: 'acc-bank',
    householdId: 'hh-1',
  },
  {
    id: 'tx-rent',
    amount: 20000,
    type: 'EXPENSE',
    description: 'Apartment Rent',
    date: '2026-11-05',
    categoryId: 'cat-rent',
    accountId: 'acc-bank',
    householdId: 'hh-1',
  },
  {
    id: 'tx-split',
    amount: 3000,
    type: 'EXPENSE',
    description: 'Supermarket',
    date: '2026-11-10',
    accountId: 'cc-1',
    isSplit: true,
    splits: [
      { id: 's1', amount: 2000, categoryId: 'cat-food', subCategoryId: 'sub-groceries', note: 'Veggies' },
      { id: 's2', amount: 1000, categoryId: 'cat-hidden', note: 'Office snacks' },
    ],
    tags: ['Weekly'],
    householdId: 'hh-1',
  },
  {
    id: 'tx-transfer-cash',
    amount: 5000,
    type: 'TRANSFER',
    description: 'ATM Withdrawal',
    date: '2026-11-12',
    accountId: 'acc-bank',
    transferAccountId: 'acc-cash',
    householdId: 'hh-1',
  },
  {
    id: 'tx-cc-bill',
    amount: 10000,
    type: 'TRANSFER',
    description: 'Card Bill Payment',
    date: '2026-11-15',
    accountId: 'acc-bank',
    transferAccountId: 'cc-1',
    householdId: 'hh-1',
  },
  {
    id: 'tx-sip',
    amount: 15000,
    type: 'INVESTMENT',
    description: 'Index Fund SIP',
    date: '2026-11-18',
    categoryId: 'cat-sip',
    accountId: 'acc-bank',
    householdId: 'hh-1',
  },
  {
    id: 'tx-goa',
    amount: 8000,
    type: 'EXPENSE',
    description: 'Goa Flight',
    date: '2026-11-22',
    categoryId: 'cat-food',
    accountId: 'cc-1',
    tags: ['Goa Trip'],
    householdId: 'hh-1',
  },
  // Post-period transaction (Dec 2026) — MUST be rolled back for Nov 30 closing balance!
  {
    id: 'tx-dec-income',
    amount: 5000,
    type: 'INCOME',
    description: 'Dec Bonus',
    date: '2026-12-02',
    categoryId: 'cat-salary',
    accountId: 'acc-bank',
    householdId: 'hh-1',
  },
];

const budgets: Budget[] = [
  {
    id: 'b-monthly',
    name: 'Household Monthly',
    budgetMode: 'RECURRING',
    status: 'ACTIVE',
    totalBudget: 25000,
    budgetLimitConfig: [
      { categoryId: 'cat-rent', amount: 20000 },
      { categoryId: 'cat-food', amount: 5000 },
    ],
    householdId: 'hh-1',
  },
  {
    id: 'b-goa',
    name: 'Goa Holiday',
    budgetMode: 'EVENT',
    status: 'ACTIVE',
    startDate: '2026-11-20',
    endDate: '2026-11-25',
    totalBudget: 12000,
    householdId: 'hh-1',
  },
];

const loans: Loan[] = [
  {
    id: 'loan-emi',
    name: 'Car Loan',
    lender: 'ICICI',
    repaymentMode: 'EMI',
    principal: 500000,
    interestRate: 9,
    tenureMonths: 60,
    startDate: '2025-01-01',
    emiAmount: 10379,
    outstandingPrincipal: 420000,
    status: 'ACTIVE',
    householdId: 'hh-1',
  },
  {
    id: 'loan-gold',
    name: 'Gold Overdraft',
    lender: 'Muthoot',
    repaymentMode: 'BULLET',
    principal: 100000,
    interestRate: 12,
    tenureMonths: 12,
    startDate: '2026-10-01',
    outstandingPrincipal: 100000,
    status: 'ACTIVE',
    goldDetails: {
      items: [{ id: 'g1', description: 'Chain', netWeightGrams: 20, karat: 22 }],
      ratePerGram24K: 7500,
      rateUpdatedAt: '2026-11-30',
      ltvCapPercent: 75,
    },
    householdId: 'hh-1',
  },
];

const baseDataset: ReportDataset = {
  transactions,
  accounts,
  creditCards,
  categories,
  loans,
  budgets,
  now: new Date(2026, 11, 5), // Dec 5, 2026
};

describe('report dateUtils', () => {
  it('formats local dates without UTC drift', () => {
    const d = new Date(2026, 11, 1); // Dec 1 local
    expect(toLocalDateKey(d)).toBe('2026-12-01');
  });

  it('checks inclusive calendar ranges cleanly', () => {
    expect(isDateKeyInRange('2026-11-01', '2026-11-01', '2026-11-30')).toBe(true);
    expect(isDateKeyInRange('2026-11-30T23:59:59', '2026-11-01', '2026-11-30')).toBe(true);
    expect(isDateKeyInRange('2026-12-01', '2026-11-01', '2026-11-30')).toBe(false);
  });

  it('swaps reversed date ranges', () => {
    expect(normalizeDateRange('2026-12-31', '2026-12-01')).toEqual({
      startDate: '2026-12-01',
      endDate: '2026-12-31',
    });
  });

  it('computes Indian Financial Year preset accurately', () => {
    const fy = getPresetDateRange('THIS_FY', new Date(2026, 1, 15)); // Feb 2026 -> FY 2025-26
    expect(fy.startDate).toBe('2025-04-01');
    expect(fy.endDate).toBe('2026-03-31');
    expect(fy.label).toBe('FY 2025-26');
  });

  it('builds collision-free filenames', () => {
    expect(buildReportFilename('EXPENSE', 'EXCEL', '2026-11-01', '2026-11-30', true)).toBe(
      'pockettogether-expense-2026-11-01_to_2026-11-30.xlsx'
    );
    expect(buildReportFilename('EXPENSE', 'CSV', '2026-11-01', '2026-11-30', true)).toBe(
      'pockettogether-expense-2026-11-01_to_2026-11-30.csv'
    );
  });
});

describe('reportEngine', () => {
  it('flattens splits and excludes unaccountable categories by default', () => {
    const report = buildReport(
      'EXPENSE',
      { startDate: '2026-11-01', endDate: '2026-11-30', includeUnaccountable: false },
      baseDataset
    );
    // Rent (20000) + Food split (2000) + Goa (8000) = 30000 (excludes 1000 Reimbursable)
    expect(report.kpis.find((k) => k.id === 'total')?.value).toBe(30000);
    expect(report.tables[0].rows).toHaveLength(3);

    const withHidden = buildReport(
      'EXPENSE',
      { startDate: '2026-11-01', endDate: '2026-11-30', includeUnaccountable: true },
      baseDataset
    );
    expect(withHidden.kpis.find((k) => k.id === 'total')?.value).toBe(31000);
    expect(withHidden.tables[0].rows).toHaveLength(4);
  });

  it('reconstructs consolidated balances accurately including transfers & post-period rollback', () => {
    const report = buildReport(
      'CONSOLIDATED',
      { startDate: '2026-11-01', endDate: '2026-11-30', tags: ['Goa Trip'] },
      baseDataset
    );
    const positions = report.tables.find((t) => t.id === 'positions')!;
    const bank = positions.rows.find((r) => r.name === 'HDFC Savings')!;
    // Live balance 100000 minus Dec bonus 5000 = closing Nov balance 95000
    expect(bank.closing).toBe(95000);
    // Nov inflows: 80000 salary. Outflows: 20000 rent + 5000 ATM + 10000 CC bill + 15000 SIP = 50000
    // Opening Nov balance = 95000 - (80000 - 50000) = 65000
    // Note: tag filter MUST NOT corrupt opening/closing balance math!
    expect(bank.inflow).toBe(80000);
    expect(bank.outflow).toBe(50000);
    expect(bank.opening).toBe(65000);

    const cash = positions.rows.find((r) => r.name === 'Cash Wallet')!;
    expect(cash.closing).toBe(5000);
    expect(cash.inflow).toBe(5000);
    expect(cash.opening).toBe(0);

    const card = positions.rows.find((r) => r.name === 'Regalia (Card)')!;
    // Current outstanding 20000 -> closing liability -20000
    // Spend 3000 + 8000 = 11000, payment transfer in = 10000
    // Opening outstanding = 20000 - (11000 - 10000) = 19000 -> -19000
    expect(card.closing).toBe(-20000);
    expect(card.outflow).toBe(11000);
    expect(card.inflow).toBe(10000);
    expect(card.opening).toBe(-19000);
  });

  it('distinguishes bank-to-card transfers as Card Payment (Debt Cleared) without double-counting', () => {
    const report = buildReport(
      'CONSOLIDATED',
      { startDate: '2026-11-01', endDate: '2026-11-30' },
      baseDataset
    );
    const ledger = report.tables.find((t) => t.id === 'ledger')!;
    const ccRow = ledger.rows.find((r) => r.id === 'tx-cc-bill')!;
    const cashRow = ledger.rows.find((r) => r.id === 'tx-transfer-cash')!;

    expect(ccRow.category).toBe('Card Payment (Debt Cleared)');
    expect(ccRow.type).toBe('CARD PAYMENT');
    expect(cashRow.category).toBe('Transfer');
    expect(cashRow.type).toBe('TRANSFER');
    expect(report.insights.some((i) => i.title.includes('Card debt cleared: ₹10,000'))).toBe(true);
    // Expense KPI excludes the ₹10,000 bill payment (20000 rent + 2000 food split + 8000 Goa = 30000)
    expect(report.kpis.find((k) => k.id === 'expense')?.value).toBe(30000);
  });

  it('computes live Budget vs Actual using transactions instead of stale totalSpent', () => {
    const report = buildReport(
      'BUDGET_VS_ACTUAL',
      { startDate: '2026-11-01', endDate: '2026-11-30' },
      baseDataset
    );
    const budgetRow = report.tables[0].rows[0];
    // Rent (20000) + Food (2000 split + 8000 Goa) = 30000 vs 25000 planned -> OVER
    expect(budgetRow.planned).toBe(25000);
    expect(budgetRow.actual).toBe(30000);
    expect(budgetRow.variance).toBe(-5000);
    expect(budgetRow.status).toBe('OVER');
  });

  it('computes live Trip/Event budgets and tag breakdown', () => {
    const report = buildReport(
      'TRIP_EVENT',
      { startDate: '2026-11-01', endDate: '2026-11-30' },
      baseDataset
    );
    const eventRow = report.tables.find((t) => t.id === 'events')!.rows[0];
    expect(eventRow.name).toBe('Goa Holiday');
    expect(eventRow.actual).toBe(8000);
    expect(eventRow.remaining).toBe(4000);
    expect(report.breakdowns[0].items.some((i) => i.label === 'Goa Trip' && i.amount === 8000)).toBe(true);
  });

  it('computes modern ledger loans and gold LTV snapshots', () => {
    const report = buildReport(
      'LOAN',
      { startDate: '2026-11-01', endDate: '2026-11-30' },
      baseDataset
    );
    const goldRow = report.tables[0].rows.find((r) => r.name === 'Gold Overdraft')!;
    expect(Number(goldRow.accruedInterest)).toBeGreaterThan(0);
    expect(report.tables.some((t) => t.id === 'gold_loans')).toBe(true);
  });

  it('generates 12-month Yearly Summary matrix respecting filters', () => {
    const report = buildReport(
      'YEARLY_SUMMARY',
      { startDate: '2026-01-01', endDate: '2026-12-31' },
      baseDataset
    );
    expect(report.tables[0].rows).toHaveLength(12);
    const nov = report.tables[0].rows[10];
    expect(nov.income).toBe(80000);
    expect(nov.expense).toBe(30000);
    expect(nov.investment).toBe(15000);
  });

  it('escapes RFC-4180 CSV properly', () => {
    const report = buildReport(
      'EXPENSE',
      { startDate: '2026-11-01', endDate: '2026-11-30' },
      {
        ...baseDataset,
        transactions: [
          {
            id: 'tx-csv',
            amount: 1250.5,
            type: 'EXPENSE',
            description: 'Coffee, "Special" Roast',
            date: '2026-11-03',
            categoryId: 'cat-food',
            accountId: 'acc-cash',
            householdId: 'hh-1',
          },
        ],
      }
    );
    const csv = buildCsvString(report);
    expect(csv).toContain('"Coffee, ""Special"" Roast"');
    expect(csv).toContain('1250.50');
  });
});
