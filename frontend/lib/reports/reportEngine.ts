import type {
  Account,
  Budget,
  Category,
  CreditCard,
  HouseholdSettings,
  Loan,
  Transaction,
} from '../db-types';
import type { MarketQuote, StockTransaction } from '../portfolio/types';
import { calculateHoldings } from '../portfolio/holdings-calculator';
import {
  calculateBudgetSpent,
  filterActiveCategories,
  getBudgetPeriodWindow,
} from '../budget-engine';
import {
  computeLedgerPosition,
  getGoldSnapshot,
  getNextLedgerDue,
  isLedgerMode,
} from '../loan-math';
import { getSplitPieces, roundCurrency, transactionMatchesCategories } from '../split-utils';
import {
  formatDisplayDate,
  formatPeriodLabel,
  isDateKeyInRange,
  normalizeDateKey,
  normalizeDateRange,
  parseSafeDate,
} from './dateUtils';
import {
  REPORT_DEFINITION_MAP,
  type ReportBreakdownItem,
  type ReportBreakdownSection,
  type ReportChart,
  type ReportFilters,
  type ReportInsight,
  type ReportKPI,
  type ReportResult,
  type ReportRow,
  type ReportTable,
  type ReportType,
} from './types';

export interface ReportDataset {
  transactions: Transaction[];
  accounts: Account[];
  creditCards: CreditCard[];
  categories: Category[];
  loans: Loan[];
  budgets: Budget[];
  settings?: HouseholdSettings | null;
  stockTransactions?: StockTransaction[];
  quotes?: Record<string, MarketQuote>;
  now?: Date;
}

const CHART_COLORS = [
  '#3b82f6', // blue
  '#a855f7', // purple
  '#10b981', // emerald
  '#f59e0b', // amber
  '#f43f5e', // rose
  '#06b6d4', // cyan
  '#6366f1', // indigo
  '#14b8a6', // teal
  '#ec4899', // pink
  '#84cc16', // lime
];

const fmtINRCompact = (value: number): string => {
  const abs = Math.abs(Math.round(value));
  const prefix = value < 0 ? '-₹' : '₹';
  return `${prefix}${abs.toLocaleString('en-IN')}`;
};

function buildLookup(
  accounts: Account[],
  creditCards: CreditCard[],
  categories: Category[]
) {
  const accountMap = new Map<string, string>();
  const accountTypeMap = new Map<string, 'ACCOUNT' | 'CARD'>();
  const activeAccountIds = new Set<string>();
  const cardIds = new Set<string>();

  for (const a of accounts) {
    accountMap.set(a.id, a.name);
    accountTypeMap.set(a.id, 'ACCOUNT');
    if (!a.isArchived) activeAccountIds.add(a.id);
  }
  for (const c of creditCards) {
    accountMap.set(c.id, c.name);
    accountTypeMap.set(c.id, 'CARD');
    cardIds.add(c.id);
  }

  const categoryMap = new Map<string, Category>(categories.map((c) => [c.id, c]));
  const unaccountableIds = new Set<string>(
    categories.filter((c) => c.isUnaccountable).map((c) => c.id)
  );

  const getCategoryLabel = (categoryId?: string, subCategoryId?: string): string => {
    if (!categoryId || categoryId === 'uncategorized') return 'Uncategorized';
    const cat = categoryMap.get(categoryId);
    if (!cat) return 'Unknown';
    if (subCategoryId && cat.subCategories?.length) {
      const sub = cat.subCategories.find((s) => s.id === subCategoryId);
      if (sub) return `${cat.name}: ${sub.name}`;
    }
    return cat.name;
  };

  const getParentCategoryLabel = (categoryId?: string): string => {
    if (!categoryId || categoryId === 'uncategorized') return 'Uncategorized';
    return categoryMap.get(categoryId)?.name || 'Unknown';
  };

  const getCategoryColor = (categoryId?: string): string | undefined => {
    if (!categoryId) return undefined;
    return categoryMap.get(categoryId)?.color;
  };

  return {
    accountMap,
    accountTypeMap,
    activeAccountIds,
    cardIds,
    categoryMap,
    unaccountableIds,
    getCategoryLabel,
    getParentCategoryLabel,
    getCategoryColor,
  };
}

function buildFilterSummary(
  filters: ReportFilters,
  accountMap: Map<string, string>,
  categoryMap: Map<string, Category>,
  def: (typeof REPORT_DEFINITION_MAP)[ReportType]
): string[] {
  const tags: string[] = [];
  if (def.supportsAccountFilter && filters.accountIds?.length) {
    const names = filters.accountIds.map((id) => accountMap.get(id) || id);
    tags.push(`Accounts: ${names.length <= 2 ? names.join(', ') : `${names.length} selected`}`);
  }
  if (def.supportsCategoryFilter && filters.categoryIds?.length) {
    const names = filters.categoryIds.map((id) => categoryMap.get(id)?.name || id);
    tags.push(`Categories: ${names.length <= 2 ? names.join(', ') : `${names.length} selected`}`);
  }
  if (def.supportsTagFilter && filters.tags?.length) {
    tags.push(`Tags: ${filters.tags.join(', ')}`);
  }
  if (def.supportsUnaccountableToggle) {
    tags.push(
      filters.includeUnaccountable ? 'Incl. unaccountable categories' : 'Excl. unaccountable categories'
    );
  }
  if (def.supportsTransferToggle && filters.includeTransfers === false) {
    tags.push('Transfers hidden from ledger');
  }
  if (def.supportsSearch && filters.searchQuery?.trim()) {
    tags.push(`Search: "${filters.searchQuery.trim()}"`);
  }
  return tags;
}

function buildBreakdownFromMap(
  id: string,
  title: string,
  map: Map<string, { label: string; amount: number; count: number; color?: string }>
): ReportBreakdownSection {
  const total = roundCurrency(Array.from(map.values()).reduce((s, v) => s + v.amount, 0));
  const items: ReportBreakdownItem[] = Array.from(map.entries())
    .sort((a, b) => b[1].amount - a[1].amount)
    .map(([key, v], idx) => ({
      id: key,
      label: v.label,
      amount: roundCurrency(v.amount),
      percentage: total > 0 ? roundCurrency((v.amount / total) * 100) : 0,
      count: v.count,
      color: v.color || CHART_COLORS[idx % CHART_COLORS.length],
    }));

  return { id, title, total, items };
}

function addToMap(
  map: Map<string, { label: string; amount: number; count: number; color?: string }>,
  key: string,
  label: string,
  amount: number,
  color?: string
) {
  const existing = map.get(key);
  if (existing) {
    existing.amount = roundCurrency(existing.amount + amount);
    existing.count += 1;
  } else {
    map.set(key, { label, amount: roundCurrency(amount), count: 1, color });
  }
}

function matchesSearch(haystack: Array<string | number | undefined | null>, query?: string): boolean {
  const q = query?.trim().toLowerCase();
  if (!q) return true;
  return haystack.some((item) => item !== undefined && item !== null && String(item).toLowerCase().includes(q));
}

function sortRows(rows: ReportRow[], sortBy?: string, sortDir: 'asc' | 'desc' = 'desc'): ReportRow[] {
  if (!sortBy) return rows;
  const mul = sortDir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const av = a[sortBy];
    const bv = b[sortBy];
    if (typeof av === 'number' && typeof bv === 'number') {
      return (av - bv) * mul;
    }
    return String(av ?? '').localeCompare(String(bv ?? '')) * mul;
  });
}

function txBelongsToAccounts(tx: Transaction, accountIds?: string[]): boolean {
  if (!accountIds?.length) return true;
  if (accountIds.includes(tx.accountId)) return true;
  if (tx.type === 'TRANSFER' && tx.transferAccountId && accountIds.includes(tx.transferAccountId)) {
    return true;
  }
  return false;
}

function txMatchesTags(tx: Transaction, tags?: string[]): boolean {
  if (!tags?.length) return true;
  return Boolean(tx.tags?.some((t) => tags.includes(t)));
}

function shouldExcludeCategoryForExpense(
  categoryId: string | undefined,
  categoryMap: Map<string, Category>,
  includeUnaccountable: boolean
): boolean {
  if (!categoryId) return false;
  const cat = categoryMap.get(categoryId);
  if (!cat) return false;
  if (!includeUnaccountable && cat.isUnaccountable) return true;
  if (cat.type === 'INVESTMENT' || cat.type === 'DEBT') return true;
  return false;
}

function computeBalanceAtDates(
  accounts: Account[],
  creditCards: CreditCard[],
  allTransactions: Transaction[],
  startDate: string,
  endDate: string
) {
  const validTxs = allTransactions.filter((t) => Boolean(normalizeDateKey(t.date)));

  // Transactions strictly after endDate (to roll back from current live balance to closing balance at endDate)
  const txAfterEnd = validTxs.filter((t) => normalizeDateKey(t.date) > endDate);
  // Transactions inside [startDate, endDate] (to roll back from closing balance to opening balance at startDate)
  const txInPeriod = validTxs.filter((t) => isDateKeyInRange(t.date, startDate, endDate));

  const accountRows = accounts.map((acc) => {
    // Bank account balance change signed delta for a transaction `t`:
    //   source account: INCOME +amt, everything else (EXPENSE/INVESTMENT/DEBT/TRANSFER) -amt
    //   transfer destination: TRANSFER +amt
    const delta = (t: Transaction): number => {
      let d = 0;
      if (t.accountId === acc.id) {
        d += t.type === 'INCOME' ? t.amount : -t.amount;
      }
      if (t.type === 'TRANSFER' && t.transferAccountId === acc.id) {
        d += t.amount;
      }
      return d;
    };

    const afterDelta = txAfterEnd.reduce((s, t) => s + delta(t), 0);
    const closingBalance = roundCurrency((acc.balance || 0) - afterDelta);

    let income = 0;
    let expense = 0;
    let investment = 0;
    let debt = 0;
    let transferIn = 0;
    let transferOut = 0;

    for (const t of txInPeriod) {
      if (t.accountId === acc.id) {
        if (t.type === 'INCOME') income += t.amount;
        else if (t.type === 'EXPENSE') expense += t.amount;
        else if (t.type === 'INVESTMENT') investment += t.amount;
        else if (t.type === 'DEBT') debt += t.amount;
        else if (t.type === 'TRANSFER') transferOut += t.amount;
      }
      if (t.type === 'TRANSFER' && t.transferAccountId === acc.id) {
        transferIn += t.amount;
      }
    }

    const totalInflow = roundCurrency(income + transferIn);
    const totalOutflow = roundCurrency(expense + investment + debt + transferOut);
    const openingBalance = roundCurrency(closingBalance - (totalInflow - totalOutflow));
    const netChange = roundCurrency(closingBalance - openingBalance);

    return {
      account: acc,
      openingBalance,
      income: roundCurrency(income),
      expense: roundCurrency(expense),
      investment: roundCurrency(investment),
      debt: roundCurrency(debt),
      transferIn: roundCurrency(transferIn),
      transferOut: roundCurrency(transferOut),
      totalInflow,
      totalOutflow,
      closingBalance,
      netChange,
    };
  });

  const cardRows = creditCards.map((card) => {
    // Credit card outstanding delta (positive = increases debt owed):
    //   source card: EXPENSE/DEBT +amt, INCOME/TRANSFER/INVESTMENT -amt (refund/payment)
    //   transfer destination (bill payment from bank -> card): -amt
    const debtDelta = (t: Transaction): number => {
      let d = 0;
      if (t.accountId === card.id) {
        d += t.type === 'EXPENSE' || t.type === 'DEBT' ? t.amount : -t.amount;
      }
      if (t.type === 'TRANSFER' && t.transferAccountId === card.id) {
        d -= t.amount;
      }
      return d;
    };

    const afterDelta = txAfterEnd.reduce((s, t) => s + debtDelta(t), 0);
    const closingOutstanding = roundCurrency((card.currentOutstanding || 0) - afterDelta);

    let spend = 0;
    let payments = 0;
    for (const t of txInPeriod) {
      if (t.accountId === card.id) {
        if (t.type === 'EXPENSE' || t.type === 'DEBT') spend += t.amount;
        else payments += t.amount;
      }
      if (t.type === 'TRANSFER' && t.transferAccountId === card.id) {
        payments += t.amount;
      }
    }

    const openingOutstanding = roundCurrency(closingOutstanding - (spend - payments));

    return {
      card,
      openingOutstanding,
      spend: roundCurrency(spend),
      payments: roundCurrency(payments),
      closingOutstanding,
      netChange: roundCurrency(-(closingOutstanding - openingOutstanding)),
    };
  });

  return { accountRows, cardRows };
}

function getMonthKeysInRange(startKey: string, endKey: string): string[] {
  const s = parseSafeDate(startKey);
  const e = parseSafeDate(endKey);
  if (!s || !e) return [];
  const keys: string[] = [];
  const cursor = new Date(s.getFullYear(), s.getMonth(), 1);
  const endMonth = new Date(e.getFullYear(), e.getMonth(), 1);
  while (cursor <= endMonth && keys.length < 36) {
    keys.push(`${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`);
    cursor.setMonth(cursor.getMonth() + 1);
  }
  return keys;
}

function monthKeyLabel(key: string): string {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(y, m - 1, 1);
  return d.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
}

function buildMeta(
  type: ReportType,
  filters: ReportFilters,
  startDate: string,
  endDate: string,
  now: Date,
  recordCount: number,
  lookup: ReturnType<typeof buildLookup>,
  subtitleOverride?: string
) {
  const def = REPORT_DEFINITION_MAP[type];
  const periodLabel = def.usesDateRange ? formatPeriodLabel(startDate, endDate) : `As of ${formatDisplayDate(now)}`;
  return {
    type,
    category: def.category,
    title: def.name,
    subtitle: subtitleOverride || periodLabel,
    periodLabel,
    startDate,
    endDate,
    generatedAt: now.toISOString(),
    filterSummary: buildFilterSummary(filters, lookup.accountMap, lookup.categoryMap, def),
    recordCount,
    usesDateRange: def.usesDateRange,
  };
}

/**
 * Pure report builder. Transforms in-memory local-first records into a unified
 * ReportResult consumed identically by the UI preview, PDF, Excel, and CSV exporters.
 */
export function buildReport(
  type: ReportType,
  rawFilters: ReportFilters,
  dataset: ReportDataset
): ReportResult {
  const now = dataset.now ?? new Date();
  const { startDate, endDate } = normalizeDateRange(rawFilters.startDate, rawFilters.endDate);
  const filters: ReportFilters = {
    ...rawFilters,
    startDate,
    endDate,
    includeUnaccountable: rawFilters.includeUnaccountable ?? false,
    includeTransfers: rawFilters.includeTransfers ?? true,
    sortBy: rawFilters.sortBy ?? 'date',
    sortDir: rawFilters.sortDir ?? 'desc',
  };

  const lookup = buildLookup(dataset.accounts, dataset.creditCards, dataset.categories);
  const activeAccounts = dataset.accounts.filter((a) => !a.isArchived);
  const activeCards = dataset.creditCards.filter((c) => !c.isArchived);

  switch (type) {
    // ────────────────────────────────────────────────────────────────────────
    // 1. TRANSACTION LEDGER REPORTS (EXPENSE / INCOME / INVESTMENT / DEBT)
    // ────────────────────────────────────────────────────────────────────────
    case 'EXPENSE':
    case 'INCOME':
    case 'INVESTMENT':
    case 'DEBT': {
      const parentMatched = dataset.transactions.filter((t) => {
        if (t.type !== type) return false;
        if (!isDateKeyInRange(t.date, startDate, endDate)) return false;
        if (!txBelongsToAccounts(t, filters.accountIds)) return false;
        if (!txMatchesTags(t, filters.tags)) return false;
        if (filters.categoryIds?.length && !transactionMatchesCategories(t, filters.categoryIds)) {
          return false;
        }
        return true;
      });

      const breakdownMap = new Map<string, { label: string; amount: number; count: number; color?: string }>();
      const accountBreakdownMap = new Map<string, { label: string; amount: number; count: number; color?: string }>();
      const rows: ReportRow[] = [];
      let totalAmount = 0;

      for (const tx of parentMatched) {
        const pieces = getSplitPieces(tx);
        const dateKey = normalizeDateKey(tx.date);
        const accountName = lookup.accountMap.get(tx.accountId) || 'Unknown';
        const tagsStr = tx.tags?.length ? tx.tags.join(', ') : '';

        for (const piece of pieces) {
          // Category filter at split level
          if (filters.categoryIds?.length && !filters.categoryIds.includes(piece.categoryId)) {
            continue;
          }
          // Unaccountable filter
          if (!filters.includeUnaccountable && lookup.unaccountableIds.has(piece.categoryId)) {
            continue;
          }

          const categoryLabel = lookup.getCategoryLabel(piece.categoryId, piece.subCategoryId);
          const parentCatLabel = lookup.getParentCategoryLabel(piece.categoryId);
          const description = tx.isSplit
            ? [tx.description || 'Split', piece.note].filter(Boolean).join(' · ') + ' (Split)'
            : tx.description || categoryLabel;

          if (!matchesSearch([description, categoryLabel, accountName, tagsStr, tx.createdByName], filters.searchQuery)) {
            continue;
          }

          totalAmount = roundCurrency(totalAmount + piece.amount);
          addToMap(
            breakdownMap,
            piece.categoryId || 'uncategorized',
            parentCatLabel,
            piece.amount,
            lookup.getCategoryColor(piece.categoryId)
          );
          addToMap(accountBreakdownMap, tx.accountId, accountName, piece.amount);

          rows.push({
            id: `${tx.id}-${rows.length}`,
            date: dateKey,
            description,
            category: categoryLabel,
            account: accountName,
            tags: tagsStr || '-',
            member: tx.createdByName || '-',
            amount: roundCurrency(piece.amount),
          });
        }
      }

      const sortedRows = sortRows(rows, filters.sortBy, filters.sortDir);
      const breakdown = buildBreakdownFromMap(
        'category_breakdown',
        type === 'INCOME' ? 'By Source Category' : 'By Category',
        breakdownMap
      );
      const accountBreakdown = buildBreakdownFromMap('account_breakdown', 'By Account / Card', accountBreakdownMap);

      const startMs = parseSafeDate(startDate)?.getTime() ?? 0;
      const endMs = parseSafeDate(endDate)?.getTime() ?? 0;
      const days = Math.max(1, Math.round((endMs - startMs) / 86_400_000) + 1);
      const avgPerItem = sortedRows.length > 0 ? totalAmount / sortedRows.length : 0;
      const avgPerDay = totalAmount / days;
      const topCat = breakdown.items[0];
      const largestRow = [...sortedRows].sort((a, b) => Number(b.amount) - Number(a.amount))[0];

      const kpis: ReportKPI[] = [
        {
          id: 'total',
          label:
            type === 'INCOME'
              ? 'Total Income'
              : type === 'EXPENSE'
              ? 'Total Expenses'
              : type === 'INVESTMENT'
              ? 'Total Invested'
              : 'Total Debt Paid',
          value: totalAmount,
          format: 'currency',
          tone:
            type === 'INCOME'
              ? 'positive'
              : type === 'EXPENSE'
              ? 'negative'
              : type === 'INVESTMENT'
              ? 'purple'
              : 'warning',
        },
        {
          id: 'count',
          label: 'Line Items',
          value: sortedRows.length,
          format: 'number',
          subtext: `${parentMatched.length} transaction${parentMatched.length === 1 ? '' : 's'}`,
          tone: 'info',
        },
        {
          id: 'avg_day',
          label: 'Daily Average',
          value: roundCurrency(avgPerDay),
          format: 'currency',
          subtext: `Over ${days} day${days === 1 ? '' : 's'}`,
          tone: 'neutral',
        },
        {
          id: 'top_cat',
          label: type === 'INCOME' ? 'Top Source' : 'Top Category',
          value: topCat ? `${topCat.label} (${topCat.percentage.toFixed(0)}%)` : 'None',
          format: 'text',
          subtext: topCat ? fmtINRCompact(topCat.amount) : undefined,
          tone: 'neutral',
        },
      ];

      const insights: ReportInsight[] = [];
      if (topCat) {
        insights.push({
          tone: type === 'INCOME' ? 'positive' : 'info',
          title: `${topCat.label} leads at ${topCat.percentage.toFixed(1)}%`,
          detail: `${fmtINRCompact(topCat.amount)} across ${topCat.count} item${topCat.count === 1 ? '' : 's'}.`,
        });
      }
      if (largestRow && Number(largestRow.amount) > 0) {
        insights.push({
          tone: type === 'INCOME' ? 'positive' : 'warning',
          title: `Largest single entry: ${fmtINRCompact(Number(largestRow.amount))}`,
          detail: `${largestRow.description} on ${formatDisplayDate(String(largestRow.date))} (${largestRow.account}).`,
        });
      }
      if (sortedRows.length > 0) {
        insights.push({
          tone: 'info',
          title: `Average entry size is ${fmtINRCompact(avgPerItem)}`,
          detail: `Across ${breakdown.items.length} categor${breakdown.items.length === 1 ? 'y' : 'ies'} and ${accountBreakdown.items.length} account${accountBreakdown.items.length === 1 ? '' : 's'}.`,
        });
      }

      const chart: ReportChart | undefined = breakdown.items.length
        ? {
            kind: 'HORIZONTAL_BAR',
            title: type === 'INCOME' ? 'Income by Source' : 'Top Categories',
            subtitle: `Total ${fmtINRCompact(totalAmount)}`,
            series: [{ key: 'amount', label: 'Amount', color: type === 'INCOME' ? '#10b981' : type === 'EXPENSE' ? '#f43f5e' : type === 'INVESTMENT' ? '#a855f7' : '#f59e0b' }],
            data: breakdown.items.slice(0, 8).map((item) => ({
              name: item.label,
              amount: item.amount,
              percentage: item.percentage,
              color: item.color || '#3b82f6',
            })),
          }
        : undefined;

      const ledgerTable: ReportTable = {
        id: 'ledger',
        title: 'Transaction Ledger',
        columns: [
          { key: 'date', label: 'Date', type: 'date' },
          { key: 'description', label: 'Description', type: 'text' },
          { key: 'category', label: 'Category', type: 'text' },
          { key: 'account', label: 'Account / Card', type: 'text' },
          { key: 'tags', label: 'Tags', type: 'text' },
          { key: 'amount', label: 'Amount', type: 'currency', align: 'right' },
        ],
        rows: sortedRows,
        totals: {
          date: '',
          description: `Total (${sortedRows.length} items)`,
          category: '',
          account: '',
          tags: '',
          amount: totalAmount,
        },
        emptyMessage: 'No matching transactions for the selected period and filters.',
      };

      const breakdownTable: ReportTable = {
        id: 'category_table',
        title: type === 'INCOME' ? 'Source Breakdown' : 'Category Breakdown',
        columns: [
          { key: 'label', label: 'Category', type: 'text' },
          { key: 'count', label: 'Count', type: 'number', align: 'right' },
          { key: 'amount', label: 'Amount', type: 'currency', align: 'right' },
          { key: 'percentage', label: 'Share %', type: 'percent', align: 'right' },
        ],
        rows: breakdown.items.map((item) => ({
          label: item.label,
          count: item.count,
          amount: item.amount,
          percentage: item.percentage,
        })),
        totals: {
          label: 'Total',
          count: breakdown.items.reduce((s, i) => s + i.count, 0),
          amount: breakdown.total,
          percentage: breakdown.total > 0 ? 100 : 0,
        },
        emptyMessage: 'No category breakdown available.',
      };

      return {
        meta: buildMeta(type, filters, startDate, endDate, now, sortedRows.length, lookup),
        kpis,
        insights,
        chart,
        breakdowns: [breakdown, accountBreakdown].filter((b) => b.items.length > 0),
        tables: [ledgerTable, breakdownTable],
      };
    }

    // ────────────────────────────────────────────────────────────────────────
    // 2. CONSOLIDATED STATEMENT
    // ────────────────────────────────────────────────────────────────────────
    case 'CONSOLIDATED': {
      const selectedAccSet = filters.accountIds?.length ? new Set(filters.accountIds) : null;
      const scopedAccounts = selectedAccSet
        ? activeAccounts.filter((a) => selectedAccSet.has(a.id))
        : activeAccounts;
      const scopedCards = selectedAccSet
        ? activeCards.filter((c) => selectedAccSet.has(c.id))
        : activeCards;

      // Exact balance reconstruction uses ALL unfiltered transactions for accuracy
      const { accountRows, cardRows } = computeBalanceAtDates(
        scopedAccounts,
        scopedCards,
        dataset.transactions,
        startDate,
        endDate
      );

      // Filtered transactions in period for flows, breakdowns & ledger
      const txInPeriod = dataset.transactions.filter((t) => {
        if (!isDateKeyInRange(t.date, startDate, endDate)) return false;
        if (!txBelongsToAccounts(t, filters.accountIds)) return false;
        if (!txMatchesTags(t, filters.tags)) return false;
        return true;
      });

      const expenseMap = new Map<string, { label: string; amount: number; count: number; color?: string }>();
      const incomeMap = new Map<string, { label: string; amount: number; count: number; color?: string }>();
      const investmentMap = new Map<string, { label: string; amount: number; count: number; color?: string }>();
      const debtMap = new Map<string, { label: string; amount: number; count: number; color?: string }>();

      let totalIncome = 0;
      let totalExpense = 0;
      let totalInvestment = 0;
      let totalDebt = 0;
      let totalCardPayments = 0;

      const ledgerRows: ReportRow[] = [];

      for (const tx of txInPeriod) {
        const accountName = lookup.accountMap.get(tx.accountId) || 'Unknown';
        const destName = tx.transferAccountId ? lookup.accountMap.get(tx.transferAccountId) || 'Unknown' : '';
        const dateKey = normalizeDateKey(tx.date);

        if (tx.type === 'TRANSFER') {
          const isCardPayment = Boolean(tx.transferAccountId && lookup.cardIds.has(tx.transferAccountId));
          if (isCardPayment) {
            totalCardPayments = roundCurrency(totalCardPayments + tx.amount);
          }
          if (filters.includeTransfers !== false) {
            const desc = tx.description || (isCardPayment ? `Card Payment · ${destName}` : `Transfer to ${destName}`);
            const searchTokens = isCardPayment
              ? [desc, accountName, destName, 'TRANSFER', 'CARD PAYMENT', 'DEBT']
              : [desc, accountName, destName, 'TRANSFER'];
            if (matchesSearch(searchTokens, filters.searchQuery)) {
              ledgerRows.push({
                id: tx.id,
                date: dateKey,
                account: `${accountName} → ${destName || '?'}`,
                category: isCardPayment ? 'Card Payment (Debt Cleared)' : 'Transfer',
                description: desc,
                type: isCardPayment ? 'CARD PAYMENT' : 'TRANSFER',
                amount: roundCurrency(tx.amount),
              });
            }
          }
          continue;
        }

        const pieces = getSplitPieces(tx);
        for (const piece of pieces) {
          const catLabel = lookup.getCategoryLabel(piece.categoryId, piece.subCategoryId);
          const parentLabel = lookup.getParentCategoryLabel(piece.categoryId);
          const catColor = lookup.getCategoryColor(piece.categoryId);
          const desc = tx.isSplit
            ? [tx.description || 'Split', piece.note].filter(Boolean).join(' · ') + ' (Split)'
            : tx.description || catLabel;

          // Respect unaccountable category setting for income/expense totals & breakdowns
          const isExcludedExpense =
            tx.type === 'EXPENSE' &&
            shouldExcludeCategoryForExpense(piece.categoryId, lookup.categoryMap, Boolean(filters.includeUnaccountable));
          const isExcludedIncome =
            tx.type === 'INCOME' &&
            !filters.includeUnaccountable &&
            lookup.unaccountableIds.has(piece.categoryId);

          if (tx.type === 'INCOME' && !isExcludedIncome) {
            totalIncome = roundCurrency(totalIncome + piece.amount);
            addToMap(incomeMap, piece.categoryId || 'uncategorized', parentLabel, piece.amount, catColor);
          } else if (tx.type === 'EXPENSE' && !isExcludedExpense) {
            totalExpense = roundCurrency(totalExpense + piece.amount);
            addToMap(expenseMap, piece.categoryId || 'uncategorized', parentLabel, piece.amount, catColor);
          } else if (tx.type === 'INVESTMENT') {
            totalInvestment = roundCurrency(totalInvestment + piece.amount);
            addToMap(investmentMap, piece.categoryId || 'uncategorized', parentLabel, piece.amount, catColor);
          } else if (tx.type === 'DEBT') {
            totalDebt = roundCurrency(totalDebt + piece.amount);
            addToMap(debtMap, piece.categoryId || 'uncategorized', parentLabel, piece.amount, catColor);
          }

          if (matchesSearch([desc, catLabel, accountName, tx.type], filters.searchQuery)) {
            ledgerRows.push({
              id: `${tx.id}-${ledgerRows.length}`,
              date: dateKey,
              account: accountName,
              category: catLabel,
              description: desc,
              type: tx.type,
              amount: roundCurrency(piece.amount),
            });
          }
        }
      }

      const netCashFlow = roundCurrency(totalIncome - totalExpense);
      const netAfterAllocations = roundCurrency(totalIncome - totalExpense - totalInvestment - totalDebt);
      const savingsRate = totalIncome > 0 ? roundCurrency((netCashFlow / totalIncome) * 100) : 0;
      const closingNetPosition = roundCurrency(
        accountRows.reduce((s, r) => s + r.closingBalance, 0) -
          cardRows.reduce((s, r) => s + r.closingOutstanding, 0)
      );
      const openingNetPosition = roundCurrency(
        accountRows.reduce((s, r) => s + r.openingBalance, 0) -
          cardRows.reduce((s, r) => s + r.openingOutstanding, 0)
      );

      const positionRows: ReportRow[] = [
        ...accountRows.map((r) => ({
          name: r.account.name,
          kind: 'Asset',
          opening: r.openingBalance,
          inflow: r.totalInflow,
          outflow: r.totalOutflow,
          closing: r.closingBalance,
          netChange: r.netChange,
        })),
        ...cardRows.map((r) => ({
          name: `${r.card.name} (Card)`,
          kind: 'Liability',
          opening: roundCurrency(-r.openingOutstanding),
          inflow: r.payments,
          outflow: r.spend,
          closing: roundCurrency(-r.closingOutstanding),
          netChange: r.netChange,
        })),
      ];

      const kpis: ReportKPI[] = [
        {
          id: 'income',
          label: 'Total Income',
          value: totalIncome,
          format: 'currency',
          tone: 'positive',
        },
        {
          id: 'expense',
          label: 'Total Expense',
          value: totalExpense,
          format: 'currency',
          tone: 'negative',
        },
        {
          id: 'invest_debt',
          label: 'Invest & Debt',
          value: roundCurrency(totalInvestment + totalDebt),
          format: 'currency',
          subtext: `Inv ${fmtINRCompact(totalInvestment)} · Debt ${fmtINRCompact(totalDebt)}`,
          tone: 'purple',
        },
        {
          id: 'net_flow',
          label: 'Net After All',
          value: netAfterAllocations,
          format: 'signed_currency',
          subtext: totalIncome > 0 ? `Savings rate ${savingsRate.toFixed(1)}%` : undefined,
          tone: netAfterAllocations >= 0 ? 'positive' : 'negative',
        },
      ];

      const expenseBreakdown = buildBreakdownFromMap('expense_breakdown', 'Expense Breakdown', expenseMap);
      const incomeBreakdown = buildBreakdownFromMap('income_breakdown', 'Income Breakdown', incomeMap);
      const investmentBreakdown = buildBreakdownFromMap('investment_breakdown', 'Investment Breakdown', investmentMap);
      const debtBreakdown = buildBreakdownFromMap('debt_breakdown', 'Debt Breakdown', debtMap);

      const insights: ReportInsight[] = [];
      insights.push({
        tone: closingNetPosition >= openingNetPosition ? 'positive' : 'warning',
        title: `Liquid net position ${closingNetPosition >= openingNetPosition ? 'grew' : 'changed'} by ${fmtINRCompact(closingNetPosition - openingNetPosition)}`,
        detail: `Opened at ${fmtINRCompact(openingNetPosition)} and closed at ${fmtINRCompact(closingNetPosition)} (bank/cash minus card dues).`,
      });
      if (totalIncome > 0) {
        insights.push({
          tone: savingsRate >= 20 ? 'positive' : savingsRate >= 0 ? 'info' : 'warning',
          title: `Savings rate: ${savingsRate.toFixed(1)}%`,
          detail: `Kept ${fmtINRCompact(netCashFlow)} before investments (${fmtINRCompact(totalInvestment)}) and debt (${fmtINRCompact(totalDebt)}).`,
        });
      }
      if (totalCardPayments > 0) {
        insights.push({
          tone: 'info',
          title: `Card debt cleared: ${fmtINRCompact(totalCardPayments)}`,
          detail: `Paid from bank to credit card(s). Excluded from expenses and debt outflow to avoid double-counting card purchases.`,
        });
      }
      if (expenseBreakdown.items[0]) {
        const top = expenseBreakdown.items[0];
        insights.push({
          tone: 'info',
          title: `Top expense: ${top.label} (${top.percentage.toFixed(1)}%)`,
          detail: `${fmtINRCompact(top.amount)} across ${top.count} line item${top.count === 1 ? '' : 's'}.`,
        });
      }

      const positionsTable: ReportTable = {
        id: 'positions',
        title: 'Account & Card Balances',
        subtitle: 'Reconstructed from current balances & full ledger (transfers included)',
        columns: [
          { key: 'name', label: 'Account / Card', type: 'text' },
          { key: 'kind', label: 'Type', type: 'badge' },
          { key: 'opening', label: 'Opening', type: 'signed_currency', align: 'right' },
          { key: 'inflow', label: 'Inflows', type: 'currency', align: 'right' },
          { key: 'outflow', label: 'Outflows', type: 'currency', align: 'right' },
          { key: 'closing', label: 'Closing', type: 'signed_currency', align: 'right' },
          { key: 'netChange', label: 'Net Move', type: 'signed_currency', align: 'right' },
        ],
        rows: positionRows,
        totals: {
          name: 'Total Net Position',
          kind: '',
          opening: openingNetPosition,
          inflow: roundCurrency(positionRows.reduce((s, r) => s + Number(r.inflow || 0), 0)),
          outflow: roundCurrency(positionRows.reduce((s, r) => s + Number(r.outflow || 0), 0)),
          closing: closingNetPosition,
          netChange: roundCurrency(closingNetPosition - openingNetPosition),
        },
        emptyMessage: 'No active accounts or credit cards found.',
      };

      const ledgerTable: ReportTable = {
        id: 'ledger',
        title: 'Transaction Details',
        columns: [
          { key: 'date', label: 'Date', type: 'date' },
          { key: 'account', label: 'Account / Route', type: 'text' },
          { key: 'category', label: 'Category', type: 'text' },
          { key: 'description', label: 'Description', type: 'text' },
          { key: 'type', label: 'Type', type: 'badge' },
          { key: 'amount', label: 'Amount', type: 'currency', align: 'right' },
        ],
        rows: sortRows(ledgerRows, filters.sortBy, filters.sortDir),
        emptyMessage: 'No transactions in this period.',
      };

      const chart: ReportChart | undefined = expenseBreakdown.items.length
        ? {
            kind: 'HORIZONTAL_BAR',
            title: 'Expense Breakdown',
            subtitle: `Total expenses ${fmtINRCompact(totalExpense)}`,
            series: [{ key: 'amount', label: 'Amount', color: '#f43f5e' }],
            data: expenseBreakdown.items.slice(0, 8).map((i) => ({
              name: i.label,
              amount: i.amount,
              percentage: i.percentage,
              color: i.color || '#3b82f6',
            })),
          }
        : {
            kind: 'BAR_COMPARISON',
            title: 'Period Summary',
            series: [{ key: 'amount', label: 'Amount', color: '#3b82f6' }],
            data: [
              { name: 'Income', amount: totalIncome },
              { name: 'Expense', amount: totalExpense },
              { name: 'Invest', amount: totalInvestment },
              { name: 'Debt', amount: totalDebt },
            ],
          };

      return {
        meta: buildMeta(type, filters, startDate, endDate, now, ledgerRows.length, lookup),
        kpis,
        insights,
        chart,
        breakdowns: [expenseBreakdown, incomeBreakdown, investmentBreakdown, debtBreakdown].filter(
          (b) => b.items.length > 0
        ),
        tables: [positionsTable, ledgerTable],
      };
    }

    // ────────────────────────────────────────────────────────────────────────
    // 3. CASH FLOW & SAVINGS TREND
    // ────────────────────────────────────────────────────────────────────────
    case 'CASH_FLOW': {
      const monthKeys = getMonthKeysInRange(startDate, endDate);
      const buckets = new Map<
        string,
        { label: string; income: number; expense: number; investment: number; debt: number }
      >();
      for (const mk of monthKeys) {
        buckets.set(mk, { label: monthKeyLabel(mk), income: 0, expense: 0, investment: 0, debt: 0 });
      }

      const filteredTx = dataset.transactions.filter((t) => {
        if (t.type === 'TRANSFER') return false;
        if (!isDateKeyInRange(t.date, startDate, endDate)) return false;
        if (!txBelongsToAccounts(t, filters.accountIds)) return false;
        if (!txMatchesTags(t, filters.tags)) return false;
        return true;
      });

      for (const tx of filteredTx) {
        const key = normalizeDateKey(tx.date).slice(0, 7);
        if (!buckets.has(key)) {
          buckets.set(key, { label: monthKeyLabel(key), income: 0, expense: 0, investment: 0, debt: 0 });
        }
        const bucket = buckets.get(key)!;
        for (const piece of getSplitPieces(tx)) {
          if (tx.type === 'INCOME') {
            if (!filters.includeUnaccountable && lookup.unaccountableIds.has(piece.categoryId)) continue;
            bucket.income = roundCurrency(bucket.income + piece.amount);
          } else if (tx.type === 'EXPENSE') {
            if (shouldExcludeCategoryForExpense(piece.categoryId, lookup.categoryMap, Boolean(filters.includeUnaccountable))) {
              continue;
            }
            bucket.expense = roundCurrency(bucket.expense + piece.amount);
          } else if (tx.type === 'INVESTMENT') {
            bucket.investment = roundCurrency(bucket.investment + piece.amount);
          } else if (tx.type === 'DEBT') {
            bucket.debt = roundCurrency(bucket.debt + piece.amount);
          }
        }
      }

      const sortedEntries = Array.from(buckets.entries()).sort((a, b) => a[0].localeCompare(b[0]));
      const rows: ReportRow[] = sortedEntries.map(([key, b]) => {
        const netSavings = roundCurrency(b.income - b.expense);
        const netCashFlow = roundCurrency(b.income - b.expense - b.investment - b.debt);
        const savingsRate = b.income > 0 ? roundCurrency((netSavings / b.income) * 100) : 0;
        return {
          month: key,
          label: b.label,
          income: b.income,
          expense: b.expense,
          investment: b.investment,
          debt: b.debt,
          netSavings,
          netCashFlow,
          savingsRate,
        };
      });

      const totalIncome = roundCurrency(rows.reduce((s, r) => s + Number(r.income), 0));
      const totalExpense = roundCurrency(rows.reduce((s, r) => s + Number(r.expense), 0));
      const totalInvestment = roundCurrency(rows.reduce((s, r) => s + Number(r.investment), 0));
      const totalDebt = roundCurrency(rows.reduce((s, r) => s + Number(r.debt), 0));
      const netSavings = roundCurrency(totalIncome - totalExpense);
      const netCashFlow = roundCurrency(totalIncome - totalExpense - totalInvestment - totalDebt);
      const savingsRate = totalIncome > 0 ? roundCurrency((netSavings / totalIncome) * 100) : 0;

      const bestMonth = [...rows].sort((a, b) => Number(b.netCashFlow) - Number(a.netCashFlow))[0];

      return {
        meta: buildMeta(type, filters, startDate, endDate, now, rows.length, lookup),
        kpis: [
          { id: 'income', label: 'Total Inflows', value: totalIncome, format: 'currency', tone: 'positive' },
          { id: 'expense', label: 'Total Expenses', value: totalExpense, format: 'currency', tone: 'negative' },
          {
            id: 'savings_rate',
            label: 'Savings Rate',
            value: savingsRate,
            format: 'percent',
            subtext: `Saved ${fmtINRCompact(netSavings)}`,
            tone: savingsRate >= 20 ? 'positive' : savingsRate >= 0 ? 'warning' : 'negative',
          },
          {
            id: 'net',
            label: 'Net Cash Flow',
            value: netCashFlow,
            format: 'signed_currency',
            subtext: `After ${fmtINRCompact(totalInvestment)} inv & ${fmtINRCompact(totalDebt)} debt`,
            tone: netCashFlow >= 0 ? 'positive' : 'negative',
          },
        ],
        insights: [
          {
            tone: savingsRate >= 20 ? 'positive' : savingsRate >= 0 ? 'info' : 'warning',
            title:
              savingsRate >= 20
                ? `Strong ${savingsRate.toFixed(1)}% savings rate`
                : savingsRate >= 0
                ? `Savings rate at ${savingsRate.toFixed(1)}%`
                : `Deficit of ${fmtINRCompact(Math.abs(netSavings))}`,
            detail:
              totalIncome > 0
                ? `Average monthly income ${fmtINRCompact(totalIncome / Math.max(1, rows.length))} vs expense ${fmtINRCompact(totalExpense / Math.max(1, rows.length))}.`
                : 'No income transactions recorded in this period.',
          },
          ...(bestMonth
            ? [
                {
                  tone: 'info' as const,
                  title: `Strongest month: ${bestMonth.label}`,
                  detail: `Net cash flow of ${fmtINRCompact(Number(bestMonth.netCashFlow))}.`,
                },
              ]
            : []),
        ],
        chart: {
          kind: 'BAR_COMPARISON',
          title: 'Monthly Cash Flow',
          subtitle: 'Income vs Expenses vs Investments & Debt',
          series: [
            { key: 'income', label: 'Income', color: '#10b981' },
            { key: 'expense', label: 'Expense', color: '#f43f5e' },
            { key: 'investment', label: 'Investment', color: '#a855f7' },
            { key: 'debt', label: 'Debt', color: '#f59e0b' },
          ],
          data: rows.map((r) => ({
            name: String(r.label),
            income: Number(r.income),
            expense: Number(r.expense),
            investment: Number(r.investment),
            debt: Number(r.debt),
          })),
        },
        breakdowns: [],
        tables: [
          {
            id: 'cash_flow',
            title: 'Monthly Cash Flow Breakdown',
            columns: [
              { key: 'label', label: 'Month', type: 'text' },
              { key: 'income', label: 'Income', type: 'currency', align: 'right' },
              { key: 'expense', label: 'Expense', type: 'currency', align: 'right' },
              { key: 'investment', label: 'Investment', type: 'currency', align: 'right' },
              { key: 'debt', label: 'Debt', type: 'currency', align: 'right' },
              { key: 'netCashFlow', label: 'Net Flow', type: 'signed_currency', align: 'right' },
              { key: 'savingsRate', label: 'Savings %', type: 'percent', align: 'right' },
            ],
            rows,
            totals: {
              label: 'Total',
              income: totalIncome,
              expense: totalExpense,
              investment: totalInvestment,
              debt: totalDebt,
              netCashFlow,
              savingsRate,
            },
          },
        ],
      };
    }

    // ────────────────────────────────────────────────────────────────────────
    // 4. YEARLY SUMMARY (12-month matrix)
    // ────────────────────────────────────────────────────────────────────────
    case 'YEARLY_SUMMARY': {
      const year = (parseSafeDate(startDate) ?? now).getFullYear();
      const yearStart = `${year}-01-01`;
      const yearEnd = `${year}-12-31`;

      const months = Array.from({ length: 12 }, (_, idx) => ({
        month: new Date(year, idx, 1).toLocaleDateString('en-IN', { month: 'long' }),
        short: new Date(year, idx, 1).toLocaleDateString('en-IN', { month: 'short' }),
        income: 0,
        expense: 0,
        investment: 0,
        debt: 0,
      }));

      for (const tx of dataset.transactions) {
        if (tx.type === 'TRANSFER') continue;
        if (!isDateKeyInRange(tx.date, yearStart, yearEnd)) continue;
        if (!txBelongsToAccounts(tx, filters.accountIds)) continue;
        if (!txMatchesTags(tx, filters.tags)) continue;
        if (filters.categoryIds?.length && !transactionMatchesCategories(tx, filters.categoryIds)) continue;

        const d = parseSafeDate(tx.date);
        if (!d) continue;
        const mIdx = d.getMonth();

        for (const piece of getSplitPieces(tx)) {
          if (filters.categoryIds?.length && !filters.categoryIds.includes(piece.categoryId)) continue;
          if (tx.type === 'INCOME') {
            if (!filters.includeUnaccountable && lookup.unaccountableIds.has(piece.categoryId)) continue;
            months[mIdx].income = roundCurrency(months[mIdx].income + piece.amount);
          } else if (tx.type === 'EXPENSE') {
            if (shouldExcludeCategoryForExpense(piece.categoryId, lookup.categoryMap, Boolean(filters.includeUnaccountable))) {
              continue;
            }
            months[mIdx].expense = roundCurrency(months[mIdx].expense + piece.amount);
          } else if (tx.type === 'INVESTMENT') {
            months[mIdx].investment = roundCurrency(months[mIdx].investment + piece.amount);
          } else if (tx.type === 'DEBT') {
            months[mIdx].debt = roundCurrency(months[mIdx].debt + piece.amount);
          }
        }
      }

      const rows: ReportRow[] = months.map((m) => {
        const netFlow = roundCurrency(m.income - m.expense - m.investment - m.debt);
        const savingsRate = m.income > 0 ? roundCurrency(((m.income - m.expense) / m.income) * 100) : 0;
        return {
          month: m.month,
          income: m.income,
          expense: m.expense,
          investment: m.investment,
          debt: m.debt,
          netFlow,
          savingsRate,
        };
      });

      const totalIncome = roundCurrency(months.reduce((s, m) => s + m.income, 0));
      const totalExpense = roundCurrency(months.reduce((s, m) => s + m.expense, 0));
      const totalInvestment = roundCurrency(months.reduce((s, m) => s + m.investment, 0));
      const totalDebt = roundCurrency(months.reduce((s, m) => s + m.debt, 0));
      const totalNet = roundCurrency(totalIncome - totalExpense - totalInvestment - totalDebt);
      const totalSavingsRate = totalIncome > 0 ? roundCurrency(((totalIncome - totalExpense) / totalIncome) * 100) : 0;

      const activeMonths = months.filter((m) => m.income > 0 || m.expense > 0).length;
      const highestSpend = [...months].sort((a, b) => b.expense - a.expense)[0];

      return {
        meta: buildMeta(type, filters, yearStart, yearEnd, now, activeMonths, lookup, `Calendar Year ${year}`),
        kpis: [
          { id: 'income', label: `${year} Income`, value: totalIncome, format: 'currency', tone: 'positive' },
          { id: 'expense', label: `${year} Expenses`, value: totalExpense, format: 'currency', tone: 'negative' },
          { id: 'invest', label: `${year} Invested`, value: totalInvestment, format: 'currency', tone: 'purple' },
          {
            id: 'net',
            label: 'Net Cash Flow',
            value: totalNet,
            format: 'signed_currency',
            subtext: `Savings rate ${totalSavingsRate.toFixed(1)}%`,
            tone: totalNet >= 0 ? 'positive' : 'negative',
          },
        ],
        insights: [
          {
            tone: 'info',
            title: `${activeMonths} active month${activeMonths === 1 ? '' : 's'} in ${year}`,
            detail:
              activeMonths > 0
                ? `Avg monthly spend ${fmtINRCompact(totalExpense / activeMonths)} · Avg monthly income ${fmtINRCompact(totalIncome / activeMonths)}.`
                : `No transactions recorded in ${year}.`,
          },
          ...(highestSpend && highestSpend.expense > 0
            ? [
                {
                  tone: 'warning' as const,
                  title: `Highest spending month: ${highestSpend.month}`,
                  detail: `${fmtINRCompact(highestSpend.expense)} in expenses.`,
                },
              ]
            : []),
        ],
        chart: {
          kind: 'BAR_COMPARISON',
          title: `${year} Monthly Trend`,
          series: [
            { key: 'income', label: 'Income', color: '#10b981' },
            { key: 'expense', label: 'Expense', color: '#f43f5e' },
            { key: 'investment', label: 'Invest', color: '#a855f7' },
          ],
          data: months.map((m) => ({
            name: m.short,
            income: m.income,
            expense: m.expense,
            investment: m.investment,
          })),
        },
        breakdowns: [],
        tables: [
          {
            id: 'yearly',
            title: `${year} Monthly Matrix`,
            columns: [
              { key: 'month', label: 'Month', type: 'text' },
              { key: 'income', label: 'Income', type: 'currency', align: 'right' },
              { key: 'expense', label: 'Expense', type: 'currency', align: 'right' },
              { key: 'investment', label: 'Invest', type: 'currency', align: 'right' },
              { key: 'debt', label: 'Debt', type: 'currency', align: 'right' },
              { key: 'netFlow', label: 'Net Flow', type: 'signed_currency', align: 'right' },
              { key: 'savingsRate', label: 'Savings %', type: 'percent', align: 'right' },
            ],
            rows,
            totals: {
              month: `Total (${year})`,
              income: totalIncome,
              expense: totalExpense,
              investment: totalInvestment,
              debt: totalDebt,
              netFlow: totalNet,
              savingsRate: totalSavingsRate,
            },
          },
        ],
      };
    }

    // ────────────────────────────────────────────────────────────────────────
    // 5. ACCOUNT SUMMARY
    // ────────────────────────────────────────────────────────────────────────
    case 'ACCOUNT_SUMMARY': {
      const scoped = filters.accountIds?.length
        ? activeAccounts.filter((a) => filters.accountIds!.includes(a.id))
        : activeAccounts;

      const { accountRows } = computeBalanceAtDates(scoped, [], dataset.transactions, startDate, endDate);
      const rows: ReportRow[] = accountRows
        .filter((r) => matchesSearch([r.account.name, r.account.type, r.account.currency], filters.searchQuery))
        .map((r) => ({
          name: r.account.name,
          type: r.account.type,
          currency: r.account.currency || 'INR',
          opening: r.openingBalance,
          inflow: r.totalInflow,
          outflow: r.totalOutflow,
          current: roundCurrency(r.account.balance || 0),
          closing: r.closingBalance,
          netChange: r.netChange,
        }));

      const totalOpening = roundCurrency(rows.reduce((s, r) => s + Number(r.opening), 0));
      const totalClosing = roundCurrency(rows.reduce((s, r) => s + Number(r.closing), 0));
      const totalInflow = roundCurrency(rows.reduce((s, r) => s + Number(r.inflow), 0));
      const totalOutflow = roundCurrency(rows.reduce((s, r) => s + Number(r.outflow), 0));

      const breakdownMap = new Map<string, { label: string; amount: number; count: number }>();
      for (const r of rows) {
        if (Number(r.closing) > 0) {
          addToMap(breakdownMap, String(r.type), String(r.type), Number(r.closing));
        }
      }

      return {
        meta: buildMeta(type, filters, startDate, endDate, now, rows.length, lookup),
        kpis: [
          { id: 'accounts', label: 'Active Accounts', value: rows.length, format: 'number', tone: 'info' },
          { id: 'closing', label: 'Closing Balance', value: totalClosing, format: 'signed_currency', tone: totalClosing >= 0 ? 'positive' : 'negative' },
          { id: 'inflow', label: 'Period Inflows', value: totalInflow, format: 'currency', tone: 'positive' },
          { id: 'outflow', label: 'Period Outflows', value: totalOutflow, format: 'currency', tone: 'negative' },
        ],
        insights: [
          {
            tone: totalClosing >= totalOpening ? 'positive' : 'warning',
            title: `Net balance change: ${fmtINRCompact(totalClosing - totalOpening)}`,
            detail: `From ${fmtINRCompact(totalOpening)} opening to ${fmtINRCompact(totalClosing)} closing (includes transfers).`,
          },
        ],
        chart: rows.length
          ? {
              kind: 'HORIZONTAL_BAR',
              title: 'Balances by Account',
              series: [{ key: 'amount', label: 'Closing Balance', color: '#06b6d4' }],
              data: [...rows]
                .sort((a, b) => Number(b.closing) - Number(a.closing))
                .map((r, idx) => ({
                  name: String(r.name),
                  amount: Math.max(0, Number(r.closing)),
                  color: CHART_COLORS[idx % CHART_COLORS.length],
                })),
            }
          : undefined,
        breakdowns: [buildBreakdownFromMap('by_type', 'By Account Type', breakdownMap)].filter(
          (b) => b.items.length > 0
        ),
        tables: [
          {
            id: 'accounts',
            title: 'Account Balances & Movement',
            columns: [
              { key: 'name', label: 'Account', type: 'text' },
              { key: 'type', label: 'Type', type: 'badge' },
              { key: 'opening', label: 'Opening', type: 'signed_currency', align: 'right' },
              { key: 'inflow', label: 'Inflows', type: 'currency', align: 'right' },
              { key: 'outflow', label: 'Outflows', type: 'currency', align: 'right' },
              { key: 'closing', label: 'Closing', type: 'signed_currency', align: 'right' },
              { key: 'netChange', label: 'Net Move', type: 'signed_currency', align: 'right' },
            ],
            rows,
            totals: {
              name: 'Total',
              type: '',
              opening: totalOpening,
              inflow: totalInflow,
              outflow: totalOutflow,
              closing: totalClosing,
              netChange: roundCurrency(totalClosing - totalOpening),
            },
            emptyMessage: 'No active accounts found.',
          },
        ],
      };
    }

    // ────────────────────────────────────────────────────────────────────────
    // 6. CREDIT CARDS
    // ────────────────────────────────────────────────────────────────────────
    case 'CREDIT_CARD': {
      const scoped = filters.accountIds?.length
        ? activeCards.filter((c) => filters.accountIds!.includes(c.id))
        : activeCards;

      const { cardRows } = computeBalanceAtDates([], scoped, dataset.transactions, startDate, endDate);
      const rows: ReportRow[] = cardRows
        .filter((r) => matchesSearch([r.card.name, r.card.bankName, r.card.lastFourDigits], filters.searchQuery))
        .map((r) => {
          const limit = roundCurrency(r.card.creditLimit || 0);
          const outstanding = roundCurrency(r.card.currentOutstanding || 0);
          const utilization = limit > 0 ? roundCurrency((outstanding / limit) * 100) : 0;
          const available = roundCurrency(Math.max(0, limit - outstanding));
          return {
            name: r.card.lastFourDigits ? `${r.card.name} ••${r.card.lastFourDigits}` : r.card.name,
            bank: r.card.bankName || '-',
            limit,
            outstanding,
            available,
            utilization,
            periodSpend: r.spend,
            periodPayments: r.payments,
            dueDay: r.card.paymentDueDay ? `Day ${r.card.paymentDueDay}` : '-',
          };
        });

      const totalLimit = roundCurrency(rows.reduce((s, r) => s + Number(r.limit), 0));
      const totalDue = roundCurrency(rows.reduce((s, r) => s + Number(r.outstanding), 0));
      const totalSpend = roundCurrency(rows.reduce((s, r) => s + Number(r.periodSpend), 0));
      const totalPayments = roundCurrency(rows.reduce((s, r) => s + Number(r.periodPayments), 0));
      const overallUtil = totalLimit > 0 ? roundCurrency((totalDue / totalLimit) * 100) : 0;
      const highUtilCards = rows.filter((r) => Number(r.utilization) > 30);

      return {
        meta: buildMeta(type, filters, startDate, endDate, now, rows.length, lookup),
        kpis: [
          { id: 'limit', label: 'Total Credit Limit', value: totalLimit, format: 'currency', tone: 'info' },
          { id: 'due', label: 'Total Outstanding', value: totalDue, format: 'currency', tone: totalDue > 0 ? 'warning' : 'positive' },
          {
            id: 'util',
            label: 'Utilization',
            value: overallUtil,
            format: 'percent',
            subtext: overallUtil <= 30 ? 'Healthy (<30%)' : 'High utilization',
            tone: overallUtil <= 30 ? 'positive' : overallUtil <= 60 ? 'warning' : 'negative',
          },
          {
            id: 'spend',
            label: 'Period Spend',
            value: totalSpend,
            format: 'currency',
            subtext: `Paid ${fmtINRCompact(totalPayments)}`,
            tone: 'neutral',
          },
        ],
        insights: [
          {
            tone: highUtilCards.length > 0 ? 'warning' : 'positive',
            title:
              highUtilCards.length > 0
                ? `${highUtilCards.length} card${highUtilCards.length === 1 ? '' : 's'} above 30% utilization`
                : 'All credit cards under 30% utilization',
            detail:
              highUtilCards.length > 0
                ? `Consider paying down: ${highUtilCards.map((c) => `${c.name} (${Number(c.utilization).toFixed(0)}%)`).join(', ')}.`
                : 'Great credit score health across your cards.',
          },
        ],
        chart: rows.length
          ? {
              kind: 'HORIZONTAL_BAR',
              title: 'Utilization by Card',
              subtitle: `Overall ${overallUtil.toFixed(1)}%`,
              series: [{ key: 'amount', label: 'Outstanding', color: '#f59e0b' }],
              data: rows.map((r, idx) => ({
                name: String(r.name),
                amount: Number(r.outstanding),
                percentage: Number(r.utilization),
                color: Number(r.utilization) > 50 ? '#f43f5e' : Number(r.utilization) > 30 ? '#f59e0b' : CHART_COLORS[idx % CHART_COLORS.length],
              })),
            }
          : undefined,
        breakdowns: [],
        tables: [
          {
            id: 'cards',
            title: 'Credit Cards Summary',
            columns: [
              { key: 'name', label: 'Card', type: 'text' },
              { key: 'bank', label: 'Bank', type: 'text' },
              { key: 'limit', label: 'Limit', type: 'currency', align: 'right' },
              { key: 'outstanding', label: 'Outstanding', type: 'currency', align: 'right' },
              { key: 'utilization', label: 'Util %', type: 'percent', align: 'right' },
              { key: 'periodSpend', label: 'Period Spend', type: 'currency', align: 'right' },
              { key: 'periodPayments', label: 'Payments', type: 'currency', align: 'right' },
              { key: 'dueDay', label: 'Due Day', type: 'text', align: 'center' },
            ],
            rows,
            totals: {
              name: 'Total',
              bank: '',
              limit: totalLimit,
              outstanding: totalDue,
              utilization: overallUtil,
              periodSpend: totalSpend,
              periodPayments: totalPayments,
              dueDay: '',
            },
            emptyMessage: 'No active credit cards found.',
          },
        ],
      };
    }

    // ────────────────────────────────────────────────────────────────────────
    // 7. LOANS & GOLD LIABILITIES (supports EMI / BULLET / YEARLY / OVERDRAFT / GOLD)
    // ────────────────────────────────────────────────────────────────────────
    case 'LOAN': {
      const activeLoans = dataset.loans.filter((l) => !l.isArchived);
      const rows: ReportRow[] = [];
      const goldRows: ReportRow[] = [];

      let totalPrincipal = 0;
      let totalOutstanding = 0;
      let totalAccruedInterest = 0;
      let totalMonthlyEmi = 0;
      let activeCount = 0;
      let riskLoans = 0;

      for (const loan of activeLoans) {
        if (!matchesSearch([loan.name, loan.lender, loan.type, loan.repaymentMode, loan.status], filters.searchQuery)) {
          continue;
        }
        const mode = loan.repaymentMode || 'EMI';
        const isClosed = loan.status === 'CLOSED';
        const ledger = isLedgerMode(mode) && !isClosed ? computeLedgerPosition(loan, now) : null;
        const outstanding = isClosed ? 0 : roundCurrency(ledger ? ledger.principal : loan.outstandingPrincipal || 0);
        const accrued = isClosed ? 0 : roundCurrency(ledger ? ledger.accruedInterest : 0);
        const totalDue = roundCurrency(outstanding + accrued);
        const nextDue = !isClosed && isLedgerMode(mode) ? getNextLedgerDue(loan, now) : null;
        const gold = !isClosed ? getGoldSnapshot(loan, now) : null;

        totalPrincipal = roundCurrency(totalPrincipal + (loan.principal || 0));
        totalOutstanding = roundCurrency(totalOutstanding + outstanding);
        totalAccruedInterest = roundCurrency(totalAccruedInterest + accrued);
        if (!isClosed) {
          activeCount++;
          if (mode === 'EMI') totalMonthlyEmi = roundCurrency(totalMonthlyEmi + (loan.emiAmount || 0));
        }

        if (gold) {
          if (gold.risk !== 'SAFE') riskLoans++;
          goldRows.push({
            name: loan.name,
            lender: loan.lender || '-',
            pledgedValue: gold.pledgedValue,
            totalDue: gold.totalDue,
            ltv: gold.ltvPercent,
            cap: gold.ltvCapPercent,
            headroom: gold.priceDropHeadroomPercent,
            risk: gold.risk,
          });
        }

        rows.push({
          name: loan.name,
          lender: loan.lender || '-',
          mode: mode.replace('_', ' '),
          status: isClosed ? 'CLOSED' : 'ACTIVE',
          principal: roundCurrency(loan.principal || 0),
          rate: roundCurrency(loan.interestRate || 0),
          emi: mode === 'EMI' && !isClosed ? roundCurrency(loan.emiAmount || 0) : 0,
          outstanding,
          accruedInterest: accrued,
          totalDue,
          nextDue: nextDue ? formatDisplayDate(nextDue.date) : mode === 'EMI' && !isClosed ? 'Monthly EMI' : '-',
        });
      }

      const paidOffPct = totalPrincipal > 0 ? roundCurrency(((totalPrincipal - totalOutstanding) / totalPrincipal) * 100) : 0;

      const tables: ReportTable[] = [
        {
          id: 'loans',
          title: 'Loan Portfolio',
          columns: [
            { key: 'name', label: 'Loan', type: 'text' },
            { key: 'lender', label: 'Lender', type: 'text' },
            { key: 'mode', label: 'Mode', type: 'badge' },
            { key: 'status', label: 'Status', type: 'badge' },
            { key: 'principal', label: 'Principal', type: 'currency', align: 'right' },
            { key: 'rate', label: 'Rate %', type: 'percent', align: 'right' },
            { key: 'emi', label: 'EMI', type: 'currency', align: 'right' },
            { key: 'outstanding', label: 'Outstanding', type: 'currency', align: 'right' },
            { key: 'accruedInterest', label: 'Accrued Int.', type: 'currency', align: 'right' },
            { key: 'totalDue', label: 'Total Due', type: 'currency', align: 'right' },
          ],
          rows,
          totals: {
            name: 'Total',
            lender: '',
            mode: '',
            status: `${activeCount} active`,
            principal: totalPrincipal,
            rate: 0,
            emi: totalMonthlyEmi,
            outstanding: totalOutstanding,
            accruedInterest: totalAccruedInterest,
            totalDue: roundCurrency(totalOutstanding + totalAccruedInterest),
          },
          emptyMessage: 'No loans recorded.',
        },
      ];

      if (goldRows.length > 0) {
        tables.push({
          id: 'gold_loans',
          title: 'Gold Loan Collateral & LTV',
          columns: [
            { key: 'name', label: 'Loan', type: 'text' },
            { key: 'lender', label: 'Lender', type: 'text' },
            { key: 'pledgedValue', label: 'Gold Value', type: 'currency', align: 'right' },
            { key: 'totalDue', label: 'Total Due', type: 'currency', align: 'right' },
            { key: 'ltv', label: 'LTV %', type: 'percent', align: 'right' },
            { key: 'cap', label: 'Cap %', type: 'percent', align: 'right' },
            { key: 'headroom', label: 'Drop Buffer %', type: 'percent', align: 'right' },
            { key: 'risk', label: 'Risk', type: 'badge' },
          ],
          rows: goldRows,
        });
      }

      return {
        meta: buildMeta(type, filters, startDate, endDate, now, rows.length, lookup),
        kpis: [
          {
            id: 'total_due',
            label: 'Total Liability',
            value: roundCurrency(totalOutstanding + totalAccruedInterest),
            format: 'currency',
            subtext: totalAccruedInterest > 0 ? `Incl. ${fmtINRCompact(totalAccruedInterest)} accrued int.` : undefined,
            tone: 'negative',
          },
          { id: 'emi', label: 'Monthly EMIs', value: totalMonthlyEmi, format: 'currency', subtext: `${activeCount} active loans`, tone: 'warning' },
          { id: 'paid_pct', label: 'Principal Repaid', value: paidOffPct, format: 'percent', tone: 'positive' },
          { id: 'principal', label: 'Original Borrowed', value: totalPrincipal, format: 'currency', tone: 'info' },
        ],
        insights: [
          {
            tone: riskLoans > 0 ? 'warning' : 'positive',
            title:
              riskLoans > 0
                ? `${riskLoans} gold loan${riskLoans === 1 ? '' : 's'} near/above LTV cap`
                : `${paidOffPct.toFixed(1)}% of borrowed principal repaid`,
            detail:
              riskLoans > 0
                ? 'Review the Gold Loan Collateral & LTV table to avoid margin calls.'
                : `Remaining principal is ${fmtINRCompact(totalOutstanding)}.`,
          },
        ],
        chart: rows.length
          ? {
              kind: 'HORIZONTAL_BAR',
              title: 'Outstanding Due by Loan',
              series: [{ key: 'amount', label: 'Total Due', color: '#a855f7' }],
              data: rows
                .filter((r) => Number(r.totalDue) > 0)
                .sort((a, b) => Number(b.totalDue) - Number(a.totalDue))
                .map((r, idx) => ({
                  name: String(r.name),
                  amount: Number(r.totalDue),
                  color: CHART_COLORS[idx % CHART_COLORS.length],
                })),
            }
          : undefined,
        breakdowns: [],
        tables,
      };
    }

    // ────────────────────────────────────────────────────────────────────────
    // 8. BUDGET VS ACTUAL (LIVE calculation via budget-engine.ts!)
    // ────────────────────────────────────────────────────────────────────────
    case 'BUDGET_VS_ACTUAL': {
      const refDate = parseSafeDate(startDate) ?? now;
      const activeBudgets = dataset.budgets.filter((b) => !b.isArchived && b.status === 'ACTIVE');

      const summaryRows: ReportRow[] = [];
      const categoryRows: ReportRow[] = [];
      let totalBudgeted = 0;
      let totalSpent = 0;
      let overBudgetCount = 0;

      for (const budget of activeBudgets) {
        if (!matchesSearch([budget.name, budget.budgetMode, budget.period], filters.searchQuery)) continue;

        const { start, end } = getBudgetPeriodWindow(budget, refDate, dataset.settings);
        const startKey = normalizeDateKey(start);
        const endKey = normalizeDateKey(end);
        const activeLimits = budget.budgetLimitConfig?.length
          ? filterActiveCategories(budget.budgetLimitConfig, start)
          : [];

        const planned = activeLimits.length
          ? roundCurrency(activeLimits.reduce((s, c) => s + (c.amount || 0), 0))
          : roundCurrency(budget.totalBudget || 0);

        const actual = roundCurrency(calculateBudgetSpent(budget, dataset.transactions, start, end));
        const variance = roundCurrency(planned - actual);
        const utilization = planned > 0 ? roundCurrency((actual / planned) * 100) : 0;
        const status = actual > planned ? 'OVER' : utilization >= 85 ? 'NEAR LIMIT' : 'ON TRACK';
        if (actual > planned) overBudgetCount++;

        totalBudgeted = roundCurrency(totalBudgeted + planned);
        totalSpent = roundCurrency(totalSpent + actual);

        summaryRows.push({
          name: budget.name,
          mode: budget.budgetMode || 'RECURRING',
          window: `${formatDisplayDate(startKey)} - ${formatDisplayDate(endKey)}`,
          planned,
          actual,
          variance,
          utilization,
          status,
        });

        // Per-category breakdown within this budget
        for (const limit of activeLimits) {
          if (filters.categoryIds?.length && !filters.categoryIds.includes(limit.categoryId)) continue;
          const catName = lookup.getParentCategoryLabel(limit.categoryId);
          let catSpent = 0;
          for (const tx of dataset.transactions) {
            if (tx.type !== 'EXPENSE') continue;
            if (!isDateKeyInRange(tx.date, startKey, endKey)) continue;
            for (const piece of getSplitPieces(tx)) {
              if (piece.categoryId === limit.categoryId) {
                catSpent = roundCurrency(catSpent + piece.amount);
              }
            }
          }
          const catVar = roundCurrency(limit.amount - catSpent);
          const catUtil = limit.amount > 0 ? roundCurrency((catSpent / limit.amount) * 100) : 0;
          categoryRows.push({
            budget: budget.name,
            category: catName,
            planned: roundCurrency(limit.amount),
            actual: catSpent,
            variance: catVar,
            utilization: catUtil,
            status: catSpent > limit.amount ? 'OVER' : catUtil >= 85 ? 'NEAR LIMIT' : 'ON TRACK',
          });
        }
      }

      const totalVariance = roundCurrency(totalBudgeted - totalSpent);
      const overallUtil = totalBudgeted > 0 ? roundCurrency((totalSpent / totalBudgeted) * 100) : 0;
      const cycleMode = dataset.settings?.salaryCycle?.cycleType === 'SALARY' ? 'Salary Cycle' : 'Calendar Month';

      const tables: ReportTable[] = [
        {
          id: 'budgets',
          title: 'Active Budgets Summary',
          subtitle: `Computed live from transactions (${cycleMode})`,
          columns: [
            { key: 'name', label: 'Budget', type: 'text' },
            { key: 'mode', label: 'Mode', type: 'badge' },
            { key: 'window', label: 'Window', type: 'text' },
            { key: 'planned', label: 'Planned', type: 'currency', align: 'right' },
            { key: 'actual', label: 'Actual', type: 'currency', align: 'right' },
            { key: 'variance', label: 'Remaining', type: 'signed_currency', align: 'right' },
            { key: 'utilization', label: 'Used %', type: 'percent', align: 'right' },
            { key: 'status', label: 'Status', type: 'badge' },
          ],
          rows: summaryRows,
          totals: {
            name: 'Total',
            mode: '',
            window: '',
            planned: totalBudgeted,
            actual: totalSpent,
            variance: totalVariance,
            utilization: overallUtil,
            status: overBudgetCount > 0 ? `${overBudgetCount} over` : 'ON TRACK',
          },
          emptyMessage: 'No active budgets found.',
        },
      ];

      if (categoryRows.length > 0) {
        tables.push({
          id: 'budget_categories',
          title: 'Category Limit vs Actual',
          columns: [
            { key: 'budget', label: 'Budget', type: 'text' },
            { key: 'category', label: 'Category', type: 'text' },
            { key: 'planned', label: 'Limit', type: 'currency', align: 'right' },
            { key: 'actual', label: 'Spent', type: 'currency', align: 'right' },
            { key: 'variance', label: 'Remaining', type: 'signed_currency', align: 'right' },
            { key: 'utilization', label: 'Used %', type: 'percent', align: 'right' },
            { key: 'status', label: 'Status', type: 'badge' },
          ],
          rows: categoryRows.sort((a, b) => Number(b.utilization) - Number(a.utilization)),
        });
      }

      return {
        meta: buildMeta(
          type,
          filters,
          startDate,
          endDate,
          now,
          summaryRows.length,
          lookup,
          `${formatPeriodLabel(startDate, endDate)} · ${cycleMode}`
        ),
        kpis: [
          { id: 'planned', label: 'Total Budgeted', value: totalBudgeted, format: 'currency', tone: 'info' },
          { id: 'actual', label: 'Actual Spent', value: totalSpent, format: 'currency', tone: totalSpent > totalBudgeted ? 'negative' : 'warning' },
          { id: 'remaining', label: 'Remaining', value: totalVariance, format: 'signed_currency', tone: totalVariance >= 0 ? 'positive' : 'negative' },
          { id: 'util', label: 'Utilization', value: overallUtil, format: 'percent', subtext: `${overBudgetCount} over budget`, tone: overallUtil > 100 ? 'negative' : overallUtil >= 85 ? 'warning' : 'positive' },
        ],
        insights: [
          {
            tone: overBudgetCount > 0 ? 'warning' : 'positive',
            title:
              overBudgetCount > 0
                ? `${overBudgetCount} budget${overBudgetCount === 1 ? '' : 's'} exceeded planned limit`
                : 'All active budgets are within limit',
            detail: `Overall utilization is ${overallUtil.toFixed(1)}% (${fmtINRCompact(totalSpent)} of ${fmtINRCompact(totalBudgeted)}).`,
          },
        ],
        chart: categoryRows.length
          ? {
              kind: 'BAR_COMPARISON',
              title: 'Planned vs Actual by Category',
              series: [
                { key: 'planned', label: 'Planned', color: '#3b82f6' },
                { key: 'actual', label: 'Actual', color: '#f97316' },
              ],
              data: categoryRows.slice(0, 10).map((r) => ({
                name: String(r.category),
                planned: Number(r.planned),
                actual: Number(r.actual),
              })),
            }
          : summaryRows.length
          ? {
              kind: 'BAR_COMPARISON',
              title: 'Budget vs Actual',
              series: [
                { key: 'planned', label: 'Planned', color: '#3b82f6' },
                { key: 'actual', label: 'Actual', color: '#f97316' },
              ],
              data: summaryRows.map((r) => ({
                name: String(r.name),
                planned: Number(r.planned),
                actual: Number(r.actual),
              })),
            }
          : undefined,
        breakdowns: [],
        tables,
      };
    }

    // ────────────────────────────────────────────────────────────────────────
    // 9. TRIPS & EVENTS (Event Budgets + Tag-Grouped Spending)
    // ────────────────────────────────────────────────────────────────────────
    case 'TRIP_EVENT': {
      const eventBudgets = dataset.budgets.filter((b) => b.budgetMode === 'EVENT' && !b.isArchived);
      const eventRows: ReportRow[] = eventBudgets
        .filter((b) => matchesSearch([b.name, b.status], filters.searchQuery))
        .map((b) => {
          const { start, end } = getBudgetPeriodWindow(b, now, dataset.settings);
          const actual = roundCurrency(calculateBudgetSpent(b, dataset.transactions, start, end));
          const planned = roundCurrency(b.totalBudget || 0);
          return {
            name: b.name,
            startDate: b.startDate ? normalizeDateKey(b.startDate) : '',
            endDate: b.endDate ? normalizeDateKey(b.endDate) : '',
            planned,
            actual,
            remaining: roundCurrency(planned - actual),
            status: b.status || 'ACTIVE',
          };
        });

      const tagMap = new Map<string, { label: string; amount: number; count: number }>();
      const taggedTxRows: ReportRow[] = [];
      for (const tx of dataset.transactions) {
        if (!tx.tags?.length) continue;
        if (!isDateKeyInRange(tx.date, startDate, endDate)) continue;
        if (!txBelongsToAccounts(tx, filters.accountIds)) continue;
        if (!txMatchesTags(tx, filters.tags)) continue;
        if (!matchesSearch([tx.description, tx.tags.join(' '), lookup.accountMap.get(tx.accountId)], filters.searchQuery)) continue;

        for (const tag of tx.tags) {
          if (filters.tags?.length && !filters.tags.includes(tag)) continue;
          addToMap(tagMap, tag, tag, tx.amount);
        }

        taggedTxRows.push({
          date: normalizeDateKey(tx.date),
          description: tx.description || lookup.getCategoryLabel(tx.categoryId, tx.subCategoryId),
          tags: tx.tags.join(', '),
          account: lookup.accountMap.get(tx.accountId) || 'Unknown',
          type: tx.type,
          amount: roundCurrency(tx.amount),
        });
      }

      const tagBreakdown = buildBreakdownFromMap('tag_breakdown', 'Spending by Tag / Occasion', tagMap);
      const totalEventSpent = roundCurrency(eventRows.reduce((s, r) => s + Number(r.actual), 0));
      const totalTaggedSpend = tagBreakdown.total;

      return {
        meta: buildMeta(type, filters, startDate, endDate, now, eventRows.length + taggedTxRows.length, lookup),
        kpis: [
          { id: 'events', label: 'Event Budgets', value: eventRows.length, format: 'number', tone: 'info' },
          { id: 'event_spent', label: 'Event Spend', value: totalEventSpent, format: 'currency', tone: 'warning' },
          { id: 'tags', label: 'Unique Tags', value: tagBreakdown.items.length, format: 'number', tone: 'purple' },
          { id: 'tagged_total', label: 'Tagged Spend', value: totalTaggedSpend, format: 'currency', subtext: 'In selected period', tone: 'positive' },
        ],
        insights: [
          ...(tagBreakdown.items[0]
            ? [
                {
                  tone: 'info' as const,
                  title: `Top tagged event: ${tagBreakdown.items[0].label}`,
                  detail: `${fmtINRCompact(tagBreakdown.items[0].amount)} across ${tagBreakdown.items[0].count} transactions.`,
                },
              ]
            : []),
        ],
        chart: tagBreakdown.items.length
          ? {
              kind: 'HORIZONTAL_BAR',
              title: 'Spending by Tag',
              series: [{ key: 'amount', label: 'Amount', color: '#14b8a6' }],
              data: tagBreakdown.items.slice(0, 8).map((i) => ({
                name: i.label,
                amount: i.amount,
                percentage: i.percentage,
                color: i.color || '#14b8a6',
              })),
            }
          : undefined,
        breakdowns: [tagBreakdown].filter((b) => b.items.length > 0),
        tables: [
          {
            id: 'events',
            title: 'Event & Trip Budgets',
            columns: [
              { key: 'name', label: 'Event', type: 'text' },
              { key: 'startDate', label: 'Start', type: 'date' },
              { key: 'endDate', label: 'End', type: 'date' },
              { key: 'planned', label: 'Budget', type: 'currency', align: 'right' },
              { key: 'actual', label: 'Spent', type: 'currency', align: 'right' },
              { key: 'remaining', label: 'Remaining', type: 'signed_currency', align: 'right' },
              { key: 'status', label: 'Status', type: 'badge' },
            ],
            rows: eventRows,
            emptyMessage: 'No event budgets configured.',
          },
          {
            id: 'tagged_transactions',
            title: 'Tagged Transactions',
            columns: [
              { key: 'date', label: 'Date', type: 'date' },
              { key: 'description', label: 'Description', type: 'text' },
              { key: 'tags', label: 'Tags', type: 'text' },
              { key: 'account', label: 'Account', type: 'text' },
              { key: 'type', label: 'Type', type: 'badge' },
              { key: 'amount', label: 'Amount', type: 'currency', align: 'right' },
            ],
            rows: sortRows(taggedTxRows, 'date', 'desc'),
            emptyMessage: 'No tagged transactions in this period.',
          },
        ],
      };
    }

    // ────────────────────────────────────────────────────────────────────────
    // 10. PORTFOLIO HOLDINGS & PERFORMANCE
    // ────────────────────────────────────────────────────────────────────────
    case 'PORTFOLIO_HOLDINGS':
    case 'PORTFOLIO_PERFORMANCE': {
      const txns = dataset.stockTransactions || [];
      const quotes = dataset.quotes || {};
      const { holdings, closedPositions, summary } = calculateHoldings({
        transactions: txns,
        quotes,
      });

      const list =
        type === 'PORTFOLIO_PERFORMANCE'
          ? [...holdings].sort((a, b) => b.unrealisedPnLPercent - a.unrealisedPnLPercent)
          : [...holdings].sort((a, b) => b.currentValue - a.currentValue);

      const filteredHoldings = list.filter((h) =>
        matchesSearch([h.symbol, h.name, h.exchange, h.type], filters.searchQuery)
      );

      const topGainer = [...holdings].sort((a, b) => b.unrealisedPnLPercent - a.unrealisedPnLPercent)[0];
      const topLoser = [...holdings].sort((a, b) => a.unrealisedPnLPercent - b.unrealisedPnLPercent)[0];

      const holdingsRows: ReportRow[] =
        type === 'PORTFOLIO_HOLDINGS'
          ? filteredHoldings.map((h) => ({
              symbol: h.symbol,
              exchange: h.exchange,
              units: h.totalUnits,
              avgBuy: roundCurrency(h.avgBuyPrice),
              ltp: roundCurrency(h.currentPrice),
              invested: roundCurrency(h.investedValue),
              current: roundCurrency(h.currentValue),
              pnl: roundCurrency(h.unrealisedPnL),
              pnlPct: roundCurrency(h.unrealisedPnLPercent),
              ltcgUnits: h.ltcgUnits,
              stcgUnits: h.stcgUnits,
            }))
          : filteredHoldings.map((h) => ({
              symbol: h.symbol,
              exchange: h.exchange,
              invested: roundCurrency(h.investedValue),
              current: roundCurrency(h.currentValue),
              pnl: roundCurrency(h.unrealisedPnL),
              pnlPct: roundCurrency(h.unrealisedPnLPercent),
              realised: roundCurrency(h.realisedPnLNet),
              dividends: roundCurrency(h.dividendsReceived),
              xirr: h.xirr !== null ? roundCurrency(h.xirr) : null,
              since: normalizeDateKey(h.firstBuyDate),
            }));

      const tables: ReportTable[] = [
        type === 'PORTFOLIO_HOLDINGS'
          ? {
              id: 'holdings',
              title: 'Open Holdings',
              columns: [
                { key: 'symbol', label: 'Symbol', type: 'text' },
                { key: 'exchange', label: 'Exch', type: 'badge' },
                { key: 'units', label: 'Qty', type: 'number', align: 'right' },
                { key: 'avgBuy', label: 'Avg Buy', type: 'currency', align: 'right' },
                { key: 'ltp', label: 'LTP', type: 'currency', align: 'right' },
                { key: 'invested', label: 'Invested', type: 'currency', align: 'right' },
                { key: 'current', label: 'Current', type: 'currency', align: 'right' },
                { key: 'pnl', label: 'P&L', type: 'signed_currency', align: 'right' },
                { key: 'pnlPct', label: 'Return %', type: 'signed_percent', align: 'right' },
              ],
              rows: holdingsRows,
              totals: {
                symbol: `Total (${filteredHoldings.length})`,
                exchange: '',
                units: '',
                avgBuy: '',
                ltp: '',
                invested: roundCurrency(summary.totalInvestment),
                current: roundCurrency(summary.totalCurrentValue),
                pnl: roundCurrency(summary.totalUnrealisedPnL),
                pnlPct: roundCurrency(summary.totalUnrealisedPnLPercent),
              },
              emptyMessage: 'No stock holdings recorded yet.',
            }
          : {
              id: 'performance',
              title: 'Holdings Return Ranking',
              columns: [
                { key: 'symbol', label: 'Symbol', type: 'text' },
                { key: 'exchange', label: 'Exch', type: 'badge' },
                { key: 'invested', label: 'Invested', type: 'currency', align: 'right' },
                { key: 'current', label: 'Current', type: 'currency', align: 'right' },
                { key: 'pnl', label: 'Unrealised', type: 'signed_currency', align: 'right' },
                { key: 'pnlPct', label: 'Return %', type: 'signed_percent', align: 'right' },
                { key: 'realised', label: 'Realised', type: 'signed_currency', align: 'right' },
                { key: 'dividends', label: 'Dividends', type: 'currency', align: 'right' },
                { key: 'xirr', label: 'XIRR %', type: 'signed_percent', align: 'right' },
              ],
              rows: holdingsRows,
              totals: {
                symbol: 'Total Portfolio',
                exchange: '',
                invested: roundCurrency(summary.totalInvestment),
                current: roundCurrency(summary.totalCurrentValue),
                pnl: roundCurrency(summary.totalUnrealisedPnL),
                pnlPct: roundCurrency(summary.totalUnrealisedPnLPercent),
                realised: roundCurrency(summary.totalRealisedPnLNet),
                dividends: roundCurrency(summary.totalDividends),
                xirr: summary.portfolioXirr !== null ? roundCurrency(summary.portfolioXirr) : null,
              },
              emptyMessage: 'No portfolio performance data available.',
            },
      ];

      if (type === 'PORTFOLIO_PERFORMANCE' && closedPositions.length > 0) {
        tables.push({
          id: 'closed_positions',
          title: 'Closed / Realised Positions',
          columns: [
            { key: 'symbol', label: 'Symbol', type: 'text' },
            { key: 'sellDate', label: 'Sell Date', type: 'date' },
            { key: 'qty', label: 'Qty', type: 'number', align: 'right' },
            { key: 'buyValue', label: 'Buy Value', type: 'currency', align: 'right' },
            { key: 'sellValue', label: 'Sell Value', type: 'currency', align: 'right' },
            { key: 'realisedNet', label: 'Net P&L', type: 'signed_currency', align: 'right' },
            { key: 'term', label: 'Term', type: 'badge' },
          ],
          rows: closedPositions.map((cp) => ({
            symbol: cp.symbol,
            sellDate: normalizeDateKey(cp.sellDate),
            qty: cp.quantity,
            buyValue: roundCurrency(cp.buyValue),
            sellValue: roundCurrency(cp.sellValue),
            realisedNet: roundCurrency(cp.realisedPnLNet),
            term: cp.term,
          })),
        });
      }

      return {
        meta: buildMeta(type, filters, startDate, endDate, now, filteredHoldings.length, lookup),
        kpis: [
          { id: 'invested', label: 'Invested', value: roundCurrency(summary.totalInvestment), format: 'currency', tone: 'info' },
          { id: 'current', label: 'Current Value', value: roundCurrency(summary.totalCurrentValue), format: 'currency', tone: 'purple' },
          {
            id: 'pnl',
            label: 'Unrealised P&L',
            value: roundCurrency(summary.totalUnrealisedPnL),
            format: 'signed_currency',
            subtext: `${summary.totalUnrealisedPnLPercent >= 0 ? '+' : ''}${summary.totalUnrealisedPnLPercent.toFixed(2)}%`,
            tone: summary.totalUnrealisedPnL >= 0 ? 'positive' : 'negative',
          },
          {
            id: 'total_ret',
            label: 'Total Return',
            value: roundCurrency(summary.totalReturn),
            format: 'signed_currency',
            subtext:
              summary.portfolioXirr !== null
                ? `XIRR ${summary.portfolioXirr.toFixed(2)}%`
                : `Realised ${fmtINRCompact(summary.totalRealisedPnLNet)}`,
            tone: summary.totalReturn >= 0 ? 'positive' : 'negative',
          },
        ],
        insights: [
          ...(topGainer
            ? [
                {
                  tone: topGainer.unrealisedPnL >= 0 ? ('positive' as const) : ('info' as const),
                  title: `Top performer: ${topGainer.symbol} (${topGainer.unrealisedPnLPercent >= 0 ? '+' : ''}${topGainer.unrealisedPnLPercent.toFixed(1)}%)`,
                  detail: `Unrealised P&L of ${fmtINRCompact(topGainer.unrealisedPnL)} on ${topGainer.totalUnits} shares.`,
                },
              ]
            : []),
          ...(topLoser && topLoser.symbol !== topGainer?.symbol
            ? [
                {
                  tone: topLoser.unrealisedPnL < 0 ? ('warning' as const) : ('info' as const),
                  title: `Laggard: ${topLoser.symbol} (${topLoser.unrealisedPnLPercent >= 0 ? '+' : ''}${topLoser.unrealisedPnLPercent.toFixed(1)}%)`,
                  detail: `Unrealised P&L of ${fmtINRCompact(topLoser.unrealisedPnL)}.`,
                },
              ]
            : []),
        ],
        chart: filteredHoldings.length
          ? {
              kind: 'HORIZONTAL_BAR',
              title: type === 'PORTFOLIO_HOLDINGS' ? 'Allocation by Value' : 'Return % by Holding',
              series: [
                {
                  key: 'amount',
                  label: type === 'PORTFOLIO_HOLDINGS' ? 'Current Value' : 'Return %',
                  color: '#a855f7',
                },
              ],
              data: filteredHoldings.slice(0, 10).map((h, idx) => ({
                name: h.symbol,
                amount:
                  type === 'PORTFOLIO_HOLDINGS'
                    ? roundCurrency(h.currentValue)
                    : roundCurrency(h.unrealisedPnLPercent),
                color:
                  type === 'PORTFOLIO_HOLDINGS'
                    ? CHART_COLORS[idx % CHART_COLORS.length]
                    : h.unrealisedPnLPercent >= 0
                    ? '#10b981'
                    : '#f43f5e',
              })),
            }
          : undefined,
        breakdowns: [],
        tables,
      };
    }

    default:
      throw new Error(`Unsupported report type: ${type}`);
  }
}
