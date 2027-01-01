export interface Account {
  id: string;
  name: string;
  type: string; // CHECKING, SAVINGS, etc.
  balance?: number;
  currency: string;
  isArchived?: boolean;
  /** When true, excluded from the app unless Incognito Mode is enabled in Settings. */
  isIncognito?: boolean;
  /** The one account the user treats as their savings "piggy bank". */
  isPiggyBank?: boolean;
  /** Monthly savings goal for the piggy bank account. */
  piggyMonthlyGoal?: number;
  householdId: string;
  userId?: string; // ID of the user who owns/created this account
  createdByName?: string; // Name of the creator
  createdAt?: string;
  updatedAt?: string;
  _rev?: string; // PouchDB revision
  _id?: string;  // PouchDB ID (same as id usually)
}

export interface TransactionSplit {
  id: string;
  amount: number;
  categoryId: string;
  subCategoryId?: string;
  note?: string;
}

export interface Transaction {
  id: string;
  amount: number;
  type: 'INCOME' | 'EXPENSE' | 'TRANSFER' | 'INVESTMENT' | 'DEBT';
  description?: string;
  date: string;
  categoryId?: string;
  subCategoryId?: string; // New: Sub-category ID
  accountId: string;
  householdId: string;
  userId?: string; // ID of the user who made the transaction
  createdByName?: string; // Name of the user
  userColor?: string; // Visual indicator for the user
  createdAt?: string;
  updatedAt?: string;
  _rev?: string;
  isSplit?: boolean;
  splits?: TransactionSplit[];
  transferAccountId?: string; // ID of the destination account for transfers
  tags?: string[]; // Free-form tags for occasion/event tracking (e.g. "Valentine's Day", "Goa Trip")
}

export interface Category {
  id: string;
  name: string;
  type?: 'INCOME' | 'EXPENSE' | 'INVESTMENT' | 'DEBT';
  icon?: string;
  color?: string;
  subCategories?: { id: string; name: string }[]; // New: Sub-categories
  isActive?: boolean; // Default true
  /** When true, excluded from expense calculations in Category Expenses, Top Spending, and Analytics. */
  isUnaccountable?: boolean;
  householdId: string;
  createdAt?: string;
  updatedAt?: string;
  _rev?: string;
}

export interface CreditCardStatement {
  id: string;
  statementDate: string;
  cycleStart: string;
  cycleEnd: string;
  dueDate: string;
  closingBalance: number;
  minimumDue: number;
  totalPayments: number;
  status: 'PAID' | 'UNPAID' | 'OVERDUE' | 'PARTIAL';
}

export interface CreditCard {
  id: string;
  name: string;
  bankName?: string;
  lastFourDigits?: string;
  billingCycle?: number;
  paymentDueDay?: number;
  creditLimit?: number;
  currentOutstanding?: number;
  apr?: number;
  statements?: CreditCardStatement[];
  isArchived?: boolean;
  /** When true, excluded from the app unless Incognito Mode is enabled in Settings. */
  isIncognito?: boolean;
  householdId: string;
  createdAt?: string;
  updatedAt?: string;
  _rev?: string;
}

/**
 * EMI: reducing-balance monthly instalments.
 * BULLET: principal + interest paid at maturity.
 * YEARLY_INTEREST: interest paid every year, principal at maturity.
 * OVERDRAFT: revolving limit against gold; interest only on the drawn balance.
 */
export type LoanRepaymentMode = 'EMI' | 'BULLET' | 'YEARLY_INTEREST' | 'OVERDRAFT';

export type LoanPaymentKind = 'EMI' | 'PAYMENT' | 'PREPAYMENT' | 'DRAW' | 'CLOSURE';

/** A single ledger entry stored on the Loan document. */
export interface LoanPayment {
  id: string;
  date: string;
  kind: LoanPaymentKind;
  /** Cash amount moved (for DRAW this is the amount drawn). */
  amount: number;
  /** Portion that reduced the principal (negative for DRAW). */
  principalPaid: number;
  interestPaid: number;
  note?: string;
}

export interface GoldItem {
  id: string;
  description: string;
  grossWeightGrams?: number;
  netWeightGrams: number;
  karat: number;
  /** True once the item has been returned to the borrower (part-release). */
  released?: boolean;
}

export interface GoldRateEntry {
  date: string;
  /** INR per gram of 24K gold */
  ratePerGram24K: number;
}

export interface GoldLoanDetails {
  items: GoldItem[];
  /** Latest INR/gram (24K) rate used for valuation */
  ratePerGram24K: number;
  rateUpdatedAt: string;
  rateHistory?: GoldRateEntry[];
  /** Maximum LTV (%) the lender allows; breaching it risks auction */
  ltvCapPercent: number;
  /** Sanctioned limit for OVERDRAFT mode */
  overdraftLimit?: number;
  pledgeStatus?: 'PLEDGED' | 'PART_RELEASED' | 'RELEASED' | 'AUCTIONED';
  branch?: string;
}

export interface LoanFees {
  processingFee?: number;
  gst?: number;
  otherCharges?: number;
}

export interface Loan {
  id: string;
  name: string;
  lender?: string;
  type?: string; 
  principal: number;
  interestRate: number;
  tenureMonths: number;
  startDate: string;
  initialPaidEmis?: number;
  paidEmis?: number; // Number of EMIs paid via app
  emiAmount?: number;
  outstandingPrincipal: number;
  status?: 'ACTIVE' | 'CLOSED';
  repaymentMode?: LoanRepaymentMode;
  maturityDate?: string;
  fees?: LoanFees;
  payments?: LoanPayment[];
  goldDetails?: GoldLoanDetails;
  linkedAccountId?: string;
  isArchived?: boolean;
  householdId: string;
  createdAt?: string;
  updatedAt?: string;
  _rev?: string;
}

export interface BudgetPlanItem {
  id: string;
  name: string;
  unitAmount?: number;
  quantity?: number;
  totalAmount?: number;
}

export interface SubCategoryLimit {
  subCategoryId: string;
  amount: number;
}

export interface BudgetCategoryLimit {
  categoryId: string;
  amount: number;
  /** Optional per-sub-category spend limits within this parent category */
  subCategoryLimits?: SubCategoryLimit[];
  /**
   * Optional expiry: the LAST month (YYYY-MM) this category is active.
   * If set and the current period month is after this value, the category
   * is automatically excluded from budget calculations and the edit UI.
   * Leave undefined / empty for a permanent recurring category.
   */
  activeUntil?: string;
}

// ── Envelope Strategy ─────────────────────────────────────────────────────────

/** Per-envelope allocation + rollover config (parallel to BudgetCategoryLimit) */
export interface EnvelopeConfig {
  categoryId: string;
  /** Allocated spend limit for this envelope in the current period */
  allocated: number;
  /** Whether leftover funds roll over into the next period */
  rolloverEnabled?: boolean;
  /** Accumulated rollover amount carried in from the previous period */
  rolloverAmount?: number;
}

/** A fund movement between two envelopes within the same budget */
export interface EnvelopeTransfer {
  id: string;
  fromCategoryId: string;
  toCategoryId: string;
  amount: number;
  date: string; // ISO
  note?: string;
}

/** Runtime state of a single envelope (not persisted – computed on render) */
export interface EnvelopeState {
  categoryId: string;
  categoryName: string;
  categoryColor: string;
  categoryIcon?: string;
  allocated: number;
  spent: number;
  /** Net transfer in (+) / out (−) for this period */
  netTransfer: number;
  rollover: number;
  /** allocated + rollover + netTransfer − spent */
  available: number;
  rolloverEnabled: boolean;
  isOverBudget: boolean;
}

// ── Smart Budget Engine ──────────────────────────────────────────────────────

export type SmartIncomeFrequency = 'MONTHLY' | 'BI_MONTHLY' | 'QUARTERLY' | 'HALF_YEARLY' | 'YEARLY';

export interface SmartIncomeSource {
  id: string;
  /** Human label, e.g. "Full-Time Salary", "Freelance Projects" */
  name: string;
  /** Expected amount per occurrence */
  expectedAmount: number;
  /** Optional min/max for variable income sources */
  minAmount?: number;
  maxAmount?: number;
  /** true = predictable base income (salary); false = variable/bonus (freelance) */
  isGuaranteed: boolean;
  frequency: SmartIncomeFrequency;
  /** Optional day of month income typically lands (1-31) */
  creditDay?: number;
  /** Optional linked INCOME category for auto-tracking actual credits */
  categoryId?: string;
  /** Optional case-insensitive keywords matched against transaction descriptions */
  matchKeywords?: string[];
}

export type SmartItemBucket = 'FIXED' | 'VARIABLE' | 'SINKING' | 'DEBT' | 'INVESTMENT';
export type SmartItemKind = 'BILL' | 'OCCASION';
export type SmartAmountMode = 'EXACT' | 'RANGE';
export type SmartRangeStrategy = 'CONSERVATIVE' | 'AVERAGE' | 'MINIMUM';
export type SmartCadenceMonths = 1 | 2 | 3 | 6 | 12;

export interface SmartBudgetItem {
  id: string;
  name: string;
  bucket: SmartItemBucket;
  /** Optional subtype for SINKING items: 'BILL' (default, e.g. EB/LIC) or 'OCCASION' (e.g. Valentine's, Diwali, Anniversary) */
  itemKind?: SmartItemKind;
  amountMode: SmartAmountMode;
  /** Used when amountMode === 'EXACT' (or as fallback target) */
  amount: number;
  /** Used when amountMode === 'RANGE' (e.g. EB bill ₹3,000 – ₹5,000) */
  minAmount?: number;
  maxAmount?: number;
  /** How a range is converted into a monthly plan target (default CONSERVATIVE) */
  rangeStrategy?: SmartRangeStrategy;
  /** Months between bills: 1=monthly, 2=bi-monthly, 3=quarterly, 6=half-yearly, 12=yearly */
  cadenceMonths: SmartCadenceMonths;
  /** Next month (YYYY-MM) when a periodic bill actually falls due */
  nextDueMonth?: string;
  /** Optional day of month bill is due (1-31) */
  dueDay?: number;
  /** true for floating-date festivals (e.g. Diwali, Pongal, Eid) whose month may shift yearly */
  isVariableDate?: boolean;
  /** Optional linked EXPENSE category ID */
  categoryId?: string;
  /** Optional linked sub-category ID (e.g. Groceries > Fruits) */
  subCategoryId?: string;
  /** Optional keywords for smart offline description matching (e.g. ['eb', 'tneb']) */
  matchKeywords?: string[];
  /** Optional tags matched against Transaction.tags (case-insensitive) to avoid double-counting occasions */
  matchTags?: string[];
  /** Already saved reserve balance when setting up mid-cycle */
  reserveBalanceOffset?: number;
  isEssential?: boolean;
  notes?: string;
}

export interface SmartBudgetSettings {
  /** Target monthly savings percentage (e.g. 20 = 20% of income) */
  savingsTargetPercent?: number;
  /** Show base-salary-only safety check by default */
  stressTestGuaranteedOnly?: boolean;
}

// ── Budget ────────────────────────────────────────────────────────────────────

export interface Budget {
  id: string;
  name: string;
  budgetMode?: 'EVENT' | 'RECURRING' | 'CATEGORY';
  categoryId?: string; // Legacy/Single Mode
  budgetLimitConfig?: BudgetCategoryLimit[]; // Standard Multi-Category Mode
  period?: string;
  startDate?: string;
  endDate?: string;
  totalBudget?: number;
  totalSpent?: number;
  status?: string;
  isArchived?: boolean;
  householdId: string;
  createdAt?: string;
  updatedAt?: string;
  planItems?: BudgetPlanItem[];
  _rev?: string;

  // ── Strategy selector ───────────────────────────────────────────────────────
  /** 'STANDARD' (default / legacy), 'ENVELOPE', or 'SMART' */
  budgetStrategy?: 'STANDARD' | 'ENVELOPE' | 'SMART';
  /** Per-envelope allocation + rollover settings (when budgetStrategy === 'ENVELOPE') */
  envelopeConfig?: EnvelopeConfig[];
  /** Fund transfers between envelopes – stored on the budget doc for offline safety */
  envelopeTransfers?: EnvelopeTransfer[];

  // ── Smart Budget Engine addon fields (when budgetStrategy === 'SMART') ──────
  smartIncomeSources?: SmartIncomeSource[];
  smartItems?: SmartBudgetItem[];
  smartSettings?: SmartBudgetSettings;
}

export interface Household {
  id: string; 
  name: string;
  ownerId: string; 
  inviteCode: string; 
  members: {
      userId: string;
      name: string;
      email: string;
      role: 'OWNER' | 'ADMIN' | 'MEMBER' | 'GUEST';
      joinedAt: string;
  }[];
  createdAt: string;
  updatedAt: string;
  _rev?: string;
  _id?: string;
}

export interface SharedTransaction {
    id: string;
    date: string;
    amount: number;
    type: string;
    categoryName: string;
    description: string;
    accountName: string;
    user: string;
}

export interface SharedAccountBalance {
    id: string;
    name: string;
    type: string;
    balance: number;
    currency: string;
}

export interface SharedBudget {
    id: string;
    name: string;
    totalBudget: number;
    totalSpent: number;
}

// ── Salary-Cycle / Household Settings ────────────────────────────────────────

/**
 * Controls whether RECURRING budgets use strict calendar-month windows or
 * salary-cycle windows (last-working-day-of-month to last-working-day-of-month).
 */
export interface SalaryCycleSettings {
  /**
   * CALENDAR – standard Jan 1 → Jan 31 windows (default, backward-compatible).
   * SALARY   – window runs from the last working day of the previous month
   *            up to (but not including) the last working day of the current
   *            month, reflecting how salary is credited at end-of-month and
   *            consumed the following month.
   */
  cycleType: 'CALENDAR' | 'SALARY';
}

/**
 * Placeholder for future multi-income support (not used in phase 1).
 * Stored on HouseholdSettings so the data model is forward-compatible.
 */
export interface IncomeSourceRule {
  id: string;
  /** Human-readable label, e.g. "Primary Salary" */
  name: string;
  /** How the credit date is calculated for this source */
  cycleType: 'LAST_WORKING_DAY';
  /** Optional: restrict to a specific account */
  accountId?: string;
}

/**
 * Per-household settings document stored in settingsDB.
 * One document per household; _id is always `settings_<householdId>`.
 */
export interface HouseholdSettings {
  id: string;
  householdId: string;
  salaryCycle: SalaryCycleSettings;
  /** When true, incognito accounts/cards and their transactions are included across the app. Defaults to false. */
  incognitoMode?: boolean;
  /** Future: additional income sources beyond the primary salary */
  incomeSourceRules?: IncomeSourceRule[];
  /** Virtual Pantry / Smart Grocery Inventory preferences */
  pantry?: PantrySettings;
  /** Subscriptions & Recurring preferences */
  subscriptions?: SubscriptionSettings;
  createdAt?: string;
  updatedAt?: string;
  _rev?: string;
  _id?: string;
}

// ── Virtual Pantry / Smart Grocery Inventory ─────────────────────────────────

export type PantryCategory =
  | 'GROCERIES'
  | 'VEGETABLES'
  | 'FRUITS'
  | 'NON_VEG'
  | 'DAIRY'
  | 'ESSENTIALS';

export type PantryStatus = 'IN_STOCK' | 'LOW' | 'OUT';

export type PantryBaseUnit = 'g' | 'ml' | 'pcs' | 'pack';

export type PantryLedgerSource =
  | 'AUTO_TX'
  | 'AI_RECEIPT'
  | 'MANUAL'
  | 'CONSUMED'
  | 'ADJUSTMENT';

export type PantryLedgerEventType =
  | 'PURCHASE'
  | 'CONSUME'
  | 'EXPIRE'
  | 'SET_STATUS';

export interface PantryItem {
  id: string;
  docType: 'ITEM';
  householdId: string;
  canonicalName: string;
  aliases: string[];
  pantryCategory: PantryCategory;
  status: PantryStatus;
  quantity?: number;
  baseUnit?: PantryBaseUnit;
  lastPurchasedDate?: string; // YYYY-MM-DD
  lastCheckedDate?: string; // YYYY-MM-DD (last "Still have" check-in)
  lastUnitPrice?: number; // price per base unit (e.g. per g/ml/pcs) or per pack
  lastTotalPrice?: number;
  lastRawQuantity?: string; // e.g. "2 kg", "1 dozen"
  defaultShelfLifeDays?: number;
  avgReorderDays?: number;
  isStaple: boolean;
  autoTracked?: boolean;
  notes?: string;
  createdAt: string;
  updatedAt: string;
  _id?: string;
  _rev?: string;
}

export interface PantryLedgerEntry {
  id: string;
  docType: 'LEDGER';
  householdId: string;
  pantryItemId: string;
  transactionId?: string;
  splitId?: string;
  source: PantryLedgerSource;
  eventType: PantryLedgerEventType;
  quantityDelta?: number;
  baseUnit?: PantryBaseUnit;
  rawText?: string;
  unitPrice?: number;
  totalPrice?: number;
  date: string; // YYYY-MM-DD
  confidence?: number;
  createdAt: string;
  _id?: string;
  _rev?: string;
}

export interface PantryTransactionReview {
  id: string;
  docType: 'REVIEW';
  householdId: string;
  transactionId: string;
  outcome: 'INGESTED' | 'SKIPPED';
  note?: string;
  reviewedAt: string;
  _id?: string;
  _rev?: string;
}

export interface PantrySettings {
  /** User-selected EXPENSE category IDs that feed the virtual pantry */
  trackedCategoryIds: string[];
  /** Optional sub-category IDs for finer filtering (e.g. Groceries > Fruits) */
  trackedSubCategoryIds: string[];
  /** Automatically ingest high-confidence grocery transactions during scans */
  autoIngestEnabled: boolean;
  /** Default scan window in days when reviewing past transactions */
  lookbackDays: number;
}

export interface SubscriptionSettings {
  /** Optional dedicated monthly subscription spend cap (INR). */
  monthlyCap?: number;
  /** Default early renewal reminder window in days. */
  defaultReminderDays?: number;
  /** Opt-in browser Notification API reminders while the app is open/visited. */
  browserNotifications?: boolean;
  /** ISO date (YYYY-MM-DD) when the daily browser notification digest was last shown. */
  lastAlertDigestDate?: string;
}

export type RecurringKind =
  | 'SUBSCRIPTION'
  | 'UTILITY'
  | 'INSURANCE'
  | 'EMI'
  | 'SIP'
  | 'INCOME';

export type RecurringFrequency =
  | 'DAILY'
  | 'WEEKLY'
  | 'MONTHLY'
  | 'BI_MONTHLY'
  | 'QUARTERLY'
  | 'HALF_YEARLY'
  | 'YEARLY'
  | 'CUSTOM';

export type RecurringStatus =
  | 'ACTIVE'
  | 'TRIAL'
  | 'PAUSED'
  | 'CANCELLED'
  | 'COMPLETED';

export interface SubscriptionPriceChange {
  date: string; // ISO
  amount: number;
  note?: string;
}

export interface RecurringTransaction {
  id: string;
  name: string; // "Netflix", "Amazon Prime", "LIC Policy", "Car Loan EMI"
  amount: number;
  type: 'EXPENSE' | 'INVESTMENT' | 'DEBT' | 'INCOME' | 'TRANSFER';
  frequency: RecurringFrequency;
  /** Used when frequency === 'CUSTOM' */
  customIntervalDays?: number;
  /** Preferred day of month (1-31) to prevent month-end drift (e.g. Jan 31 -> Feb 28 -> Mar 31) */
  billingAnchorDay?: number;
  startDate: string;
  nextDueDate: string;
  categoryId?: string;
  subCategoryId?: string;
  accountId?: string; // Bank account or credit card ID
  autoPay?: boolean;
  status?: RecurringStatus;
  description?: string;
  lastPaidDate?: string;
  lastPaidAmount?: number;
  householdId: string;
  userId?: string;
  createdAt?: string;
  updatedAt?: string;
  _rev?: string;
  _id?: string;

  // ── Subscription-specific metadata (all optional for legacy compatibility) ──
  kind?: RecurringKind;
  provider?: string; // Normalized service/provider name (e.g. "Netflix")
  planName?: string; // e.g. "Standard 1080p", "Prime Annual"
  brandColor?: string; // Hex color for badge accent
  icon?: string; // Emoji or short monogram
  reminderDaysBefore?: number; // Early renewal alert window in days
  snoozedUntil?: string; // ISO date until which early alert is snoozed
  trialEndsAt?: string; // ISO date for free-trial expiry alert
  pausedAt?: string;
  cancelledAt?: string;
  cancelUrl?: string;
  /** Total members sharing a family/group plan (e.g. 4 for Netflix/YouTube Family). */
  sharedMembers?: number;
  /** Your personal share of the bill if split with others. */
  myShareAmount?: number;
  /** Audit trail of subscription amount changes / price hikes. */
  priceHistory?: SubscriptionPriceChange[];
  /** Linked transaction IDs created or reconciled for this subscription. */
  linkedTxIds?: string[];
  notes?: string;
}
