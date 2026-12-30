export type ReportCategory =
  | 'OVERVIEW'
  | 'TRANSACTIONS'
  | 'ACCOUNTS'
  | 'PLANNING'
  | 'PORTFOLIO';

export type ReportType =
  | 'CONSOLIDATED'
  | 'CASH_FLOW'
  | 'EXPENSE'
  | 'INCOME'
  | 'INVESTMENT'
  | 'DEBT'
  | 'ACCOUNT_SUMMARY'
  | 'CREDIT_CARD'
  | 'LOAN'
  | 'BUDGET_VS_ACTUAL'
  | 'TRIP_EVENT'
  | 'YEARLY_SUMMARY'
  | 'PORTFOLIO_HOLDINGS'
  | 'PORTFOLIO_PERFORMANCE';

export type ReportFormat = 'PDF' | 'EXCEL' | 'CSV';

export type DatePreset =
  | 'THIS_MONTH'
  | 'LAST_MONTH'
  | 'THIS_QUARTER'
  | 'LAST_3_MONTHS'
  | 'LAST_6_MONTHS'
  | 'THIS_YEAR'
  | 'LAST_YEAR'
  | 'THIS_FY'
  | 'ALL_TIME'
  | 'CUSTOM';

export type ReportSortField = 'date' | 'amount' | 'category' | 'account' | 'description';
export type ReportSortDir = 'asc' | 'desc';

export type ReportColumnType =
  | 'text'
  | 'date'
  | 'currency'
  | 'signed_currency'
  | 'percent'
  | 'signed_percent'
  | 'number'
  | 'badge';

export interface ReportFilters {
  startDate: string; // YYYY-MM-DD (local)
  endDate: string;   // YYYY-MM-DD (local)
  accountIds?: string[];
  categoryIds?: string[];
  tags?: string[];
  searchQuery?: string;
  includeUnaccountable?: boolean;
  includeTransfers?: boolean;
  sortBy?: ReportSortField;
  sortDir?: ReportSortDir;
}

export interface ReportColumn {
  key: string;
  label: string;
  type: ReportColumnType;
  align?: 'left' | 'center' | 'right';
}

export type ReportCellValue = string | number | null | undefined;
export type ReportRow = Record<string, ReportCellValue>;

export interface ReportTable {
  id: string;
  title: string;
  subtitle?: string;
  columns: ReportColumn[];
  rows: ReportRow[];
  totals?: ReportRow;
  emptyMessage?: string;
}

export type ReportTone = 'neutral' | 'positive' | 'negative' | 'warning' | 'info' | 'purple';

export interface ReportKPI {
  id: string;
  label: string;
  value: number | string;
  format: 'currency' | 'signed_currency' | 'percent' | 'signed_percent' | 'number' | 'text';
  subtext?: string;
  tone?: ReportTone;
}

export interface ReportBreakdownItem {
  id: string;
  label: string;
  amount: number;
  percentage: number;
  count: number;
  color?: string;
}

export interface ReportBreakdownSection {
  id: string;
  title: string;
  total: number;
  items: ReportBreakdownItem[];
}

export interface ReportChartSeries {
  key: string;
  label: string;
  color: string;
}

export interface ReportChart {
  kind: 'BAR_COMPARISON' | 'HORIZONTAL_BAR';
  title: string;
  subtitle?: string;
  series: ReportChartSeries[];
  data: Array<Record<string, string | number>>;
}

export interface ReportInsight {
  tone: 'positive' | 'warning' | 'info';
  title: string;
  detail: string;
}

export interface ReportMeta {
  type: ReportType;
  category: ReportCategory;
  title: string;
  subtitle: string;
  periodLabel: string;
  startDate: string;
  endDate: string;
  generatedAt: string;
  filterSummary: string[];
  recordCount: number;
  usesDateRange: boolean;
}

export interface ReportResult {
  meta: ReportMeta;
  kpis: ReportKPI[];
  insights: ReportInsight[];
  chart?: ReportChart;
  breakdowns: ReportBreakdownSection[];
  tables: ReportTable[];
}

export interface ReportDefinition {
  type: ReportType;
  category: ReportCategory;
  name: string;
  shortName: string;
  description: string;
  usesDateRange: boolean;
  supportsAccountFilter: boolean;
  supportsCategoryFilter: boolean;
  supportsTagFilter: boolean;
  supportsSearch: boolean;
  supportsUnaccountableToggle: boolean;
  supportsTransferToggle: boolean;
  accent: string;
  iconKey:
    | 'consolidated'
    | 'cashflow'
    | 'expense'
    | 'income'
    | 'investment'
    | 'debt'
    | 'accounts'
    | 'cards'
    | 'loans'
    | 'budgets'
    | 'trips'
    | 'yearly'
    | 'holdings'
    | 'performance';
}

export const REPORT_DEFINITIONS: ReportDefinition[] = [
  {
    type: 'CONSOLIDATED',
    category: 'OVERVIEW',
    name: 'Consolidated Statement',
    shortName: 'Consolidated',
    description: 'Opening & closing balances, transfers, flows, breakdowns & full ledger',
    usesDateRange: true,
    supportsAccountFilter: true,
    supportsCategoryFilter: false,
    supportsTagFilter: true,
    supportsSearch: true,
    supportsUnaccountableToggle: true,
    supportsTransferToggle: true,
    accent: 'blue',
    iconKey: 'consolidated',
  },
  {
    type: 'CASH_FLOW',
    category: 'OVERVIEW',
    name: 'Cash Flow & Savings',
    shortName: 'Cash Flow',
    description: 'Period inflows vs outflows, investments, debt & monthly savings rate',
    usesDateRange: true,
    supportsAccountFilter: true,
    supportsCategoryFilter: false,
    supportsTagFilter: true,
    supportsSearch: false,
    supportsUnaccountableToggle: true,
    supportsTransferToggle: false,
    accent: 'cyan',
    iconKey: 'cashflow',
  },
  {
    type: 'YEARLY_SUMMARY',
    category: 'OVERVIEW',
    name: 'Yearly Summary',
    shortName: 'Yearly',
    description: '12-month matrix of income, spend, invest, debt & savings rate',
    usesDateRange: true,
    supportsAccountFilter: true,
    supportsCategoryFilter: true,
    supportsTagFilter: true,
    supportsSearch: false,
    supportsUnaccountableToggle: true,
    supportsTransferToggle: false,
    accent: 'indigo',
    iconKey: 'yearly',
  },
  {
    type: 'EXPENSE',
    category: 'TRANSACTIONS',
    name: 'Expense Ledger',
    shortName: 'Expenses',
    description: 'Split-aware outflow ledger with category share & sub-categories',
    usesDateRange: true,
    supportsAccountFilter: true,
    supportsCategoryFilter: true,
    supportsTagFilter: true,
    supportsSearch: true,
    supportsUnaccountableToggle: true,
    supportsTransferToggle: false,
    accent: 'rose',
    iconKey: 'expense',
  },
  {
    type: 'INCOME',
    category: 'TRANSACTIONS',
    name: 'Income Ledger',
    shortName: 'Income',
    description: 'Earnings & inflows grouped by source category and account',
    usesDateRange: true,
    supportsAccountFilter: true,
    supportsCategoryFilter: true,
    supportsTagFilter: true,
    supportsSearch: true,
    supportsUnaccountableToggle: true,
    supportsTransferToggle: false,
    accent: 'emerald',
    iconKey: 'income',
  },
  {
    type: 'INVESTMENT',
    category: 'TRANSACTIONS',
    name: 'Investment Ledger',
    shortName: 'Investments',
    description: 'Capital allocated across SIPs, stocks, FDs & investment categories',
    usesDateRange: true,
    supportsAccountFilter: true,
    supportsCategoryFilter: true,
    supportsTagFilter: true,
    supportsSearch: true,
    supportsUnaccountableToggle: false,
    supportsTransferToggle: false,
    accent: 'purple',
    iconKey: 'investment',
  },
  {
    type: 'DEBT',
    category: 'TRANSACTIONS',
    name: 'Debt Payments Ledger',
    shortName: 'Debt Log',
    description: 'Loan EMIs, repayments and debt service transactions',
    usesDateRange: true,
    supportsAccountFilter: true,
    supportsCategoryFilter: true,
    supportsTagFilter: true,
    supportsSearch: true,
    supportsUnaccountableToggle: false,
    supportsTransferToggle: false,
    accent: 'amber',
    iconKey: 'debt',
  },
  {
    type: 'ACCOUNT_SUMMARY',
    category: 'ACCOUNTS',
    name: 'Account Summary',
    shortName: 'Accounts',
    description: 'Bank & cash balances with period opening, inflows, outflows & net move',
    usesDateRange: true,
    supportsAccountFilter: true,
    supportsCategoryFilter: false,
    supportsTagFilter: false,
    supportsSearch: true,
    supportsUnaccountableToggle: false,
    supportsTransferToggle: true,
    accent: 'cyan',
    iconKey: 'accounts',
  },
  {
    type: 'CREDIT_CARD',
    category: 'ACCOUNTS',
    name: 'Credit Card Status',
    shortName: 'Credit Cards',
    description: 'Limits, dues, utilization %, billing dates & period spend vs payments',
    usesDateRange: true,
    supportsAccountFilter: true,
    supportsCategoryFilter: false,
    supportsTagFilter: false,
    supportsSearch: true,
    supportsUnaccountableToggle: false,
    supportsTransferToggle: false,
    accent: 'amber',
    iconKey: 'cards',
  },
  {
    type: 'LOAN',
    category: 'ACCOUNTS',
    name: 'Loans & Gold Liabilities',
    shortName: 'Loans',
    description: 'EMI, bullet, yearly-interest, overdraft & gold loan LTV/accrued interest',
    usesDateRange: false,
    supportsAccountFilter: false,
    supportsCategoryFilter: false,
    supportsTagFilter: false,
    supportsSearch: true,
    supportsUnaccountableToggle: false,
    supportsTransferToggle: false,
    accent: 'purple',
    iconKey: 'loans',
  },
  {
    type: 'BUDGET_VS_ACTUAL',
    category: 'PLANNING',
    name: 'Budget vs Actual',
    shortName: 'Budgets',
    description: 'Live spend computed from transactions against limits (salary-cycle aware)',
    usesDateRange: true,
    supportsAccountFilter: false,
    supportsCategoryFilter: true,
    supportsTagFilter: false,
    supportsSearch: true,
    supportsUnaccountableToggle: false,
    supportsTransferToggle: false,
    accent: 'orange',
    iconKey: 'budgets',
  },
  {
    type: 'TRIP_EVENT',
    category: 'PLANNING',
    name: 'Trips & Events',
    shortName: 'Trips/Events',
    description: 'Live event budgets plus spending grouped by occasion tags',
    usesDateRange: true,
    supportsAccountFilter: true,
    supportsCategoryFilter: false,
    supportsTagFilter: true,
    supportsSearch: true,
    supportsUnaccountableToggle: false,
    supportsTransferToggle: false,
    accent: 'teal',
    iconKey: 'trips',
  },
  {
    type: 'PORTFOLIO_HOLDINGS',
    category: 'PORTFOLIO',
    name: 'Portfolio Holdings',
    shortName: 'Holdings',
    description: 'Current stocks/ETFs, cost basis, market value, STCG/LTCG & unrealised P&L',
    usesDateRange: false,
    supportsAccountFilter: false,
    supportsCategoryFilter: false,
    supportsTagFilter: false,
    supportsSearch: true,
    supportsUnaccountableToggle: false,
    supportsTransferToggle: false,
    accent: 'purple',
    iconKey: 'holdings',
  },
  {
    type: 'PORTFOLIO_PERFORMANCE',
    category: 'PORTFOLIO',
    name: 'Portfolio Performance',
    shortName: 'Performance',
    description: 'Ranked returns, XIRR, dividends & closed/realised positions ledger',
    usesDateRange: false,
    supportsAccountFilter: false,
    supportsCategoryFilter: false,
    supportsTagFilter: false,
    supportsSearch: true,
    supportsUnaccountableToggle: false,
    supportsTransferToggle: false,
    accent: 'emerald',
    iconKey: 'performance',
  },
];

export const REPORT_DEFINITION_MAP: Record<ReportType, ReportDefinition> = Object.fromEntries(
  REPORT_DEFINITIONS.map((d) => [d.type, d])
) as Record<ReportType, ReportDefinition>;

export const REPORT_CATEGORY_LABELS: Record<ReportCategory, string> = {
  OVERVIEW: 'Overview',
  TRANSACTIONS: 'Ledgers',
  ACCOUNTS: 'Accounts & Debt',
  PLANNING: 'Budgets & Events',
  PORTFOLIO: 'Portfolio',
};
