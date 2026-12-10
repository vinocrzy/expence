import type {
  GoldItem,
  GoldLoanDetails,
  Loan,
  LoanFees,
  LoanPayment,
  LoanRepaymentMode,
} from './db-types';

// ============================================
// Generic helpers
// ============================================

const MS_PER_DAY = 86_400_000;

export const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

/** Calendar day number (timezone-safe for both `YYYY-MM-DD` and full ISO strings). */
export function toDayNumber(value: string | Date): number {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split('-').map(Number);
    return Math.floor(Date.UTC(y, m - 1, d) / MS_PER_DAY);
  }
  const d = value instanceof Date ? value : new Date(value);
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / MS_PER_DAY);
}

export function daysBetween(from: string | Date, to: string | Date): number {
  return toDayNumber(to) - toDayNumber(from);
}

/** Adds calendar months, clamping to the last day of the target month (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(value: string | Date, months: number): Date {
  const base = value instanceof Date ? value : new Date(value);
  const result = new Date(base.getFullYear(), base.getMonth() + months, 1, base.getHours(), base.getMinutes());
  const lastDay = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
  result.setDate(Math.min(base.getDate(), lastDay));
  return result;
}

export function totalFees(fees?: LoanFees): number {
  if (!fees) return 0;
  return round2((fees.processingFee || 0) + (fees.gst || 0) + (fees.otherCharges || 0));
}

// ============================================
// EMI (reducing balance)
// ============================================

export function calculateEmi(principal: number, annualRatePercent: number, months: number): number {
  if (!(principal > 0) || !(months > 0)) return 0;
  const r = annualRatePercent / 12 / 100;
  if (r === 0) return round2(principal / months);
  const f = Math.pow(1 + r, months);
  return round2((principal * r * f) / (f - 1));
}

/** Splits an EMI-type payment into interest (on the current balance) and principal. */
export function allocateEmiPayment(
  balance: number,
  annualRatePercent: number,
  amount: number
): { interest: number; principal: number } {
  const monthlyInterest = round2(balance * (annualRatePercent / 12 / 100));
  const interest = Math.min(monthlyInterest, amount);
  const principal = Math.min(round2(amount - interest), balance);
  return { interest: round2(interest), principal: round2(Math.max(0, principal)) };
}

export function remainingEmiMonths(loan: Pick<Loan, 'tenureMonths' | 'initialPaidEmis' | 'paidEmis'>): number {
  return Math.max(0, loan.tenureMonths - (loan.initialPaidEmis || 0) - (loan.paidEmis || 0));
}

export interface EmiScheduleRow {
  id: string;
  emiNumber: number;
  dueDate: string;
  totalAmount: number;
  principalComponent: number;
  interestComponent: number;
  balance: number;
  status: 'PAID' | 'PENDING';
}

const MAX_SCHEDULE_ROWS = 600;

/**
 * Builds the full EMI timeline: paid rows (opening paid EMIs, legacy paid count, recorded payments)
 * followed by a projection from the real outstanding principal. Prepayments shorten the projection.
 */
export function buildEmiSchedule(loan: Loan): EmiScheduleRow[] {
  const r = loan.interestRate / 12 / 100;
  const emi = loan.emiAmount || calculateEmi(loan.principal, loan.interestRate, loan.tenureMonths);
  const rows: EmiScheduleRow[] = [];
  const due = (n: number) => addMonths(loan.startDate, n).toISOString();
  const push = (n: number, total: number, principal: number, interest: number, balance: number, status: 'PAID' | 'PENDING') => {
    rows.push({
      id: `emi_${n}`,
      emiNumber: n,
      dueDate: due(n),
      totalAmount: round2(total),
      principalComponent: round2(principal),
      interestComponent: round2(interest),
      balance: round2(Math.max(0, balance)),
      status,
    });
  };

  let balance = loan.principal;
  const initialPaid = loan.initialPaidEmis || 0;
  for (let n = 1; n <= initialPaid && n <= MAX_SCHEDULE_ROWS; n++) {
    const interest = balance * r;
    const principal = Math.min(emi - interest, balance);
    balance -= principal;
    push(n, principal + interest, principal, interest, balance, 'PAID');
  }

  const emiPayments = (loan.payments || []).filter(p => p.kind === 'EMI');
  const legacyPaid = Math.max(0, (loan.paidEmis || 0) - emiPayments.length);
  let n = initialPaid;
  for (let i = 0; i < legacyPaid; i++) {
    n++;
    const interest = balance * r;
    const principal = Math.min(emi - interest, balance);
    balance -= principal;
    push(n, principal + interest, principal, interest, balance, 'PAID');
  }
  for (const p of emiPayments) {
    n++;
    balance -= p.principalPaid;
    push(n, p.amount, p.principalPaid, p.interestPaid, balance, 'PAID');
  }

  if (loan.status === 'CLOSED') return rows;

  balance = loan.outstandingPrincipal;
  while (balance > 0.005 && n < MAX_SCHEDULE_ROWS) {
    n++;
    const interest = balance * r;
    const principal = Math.min(Math.max(emi - interest, 0), balance);
    const isFinal = emi - interest <= 0 || principal >= balance - 0.005;
    const settled = isFinal ? balance : principal;
    balance -= settled;
    push(n, settled + interest, settled, interest, balance, 'PENDING');
    if (emi - interest <= 0) break;
  }
  return rows;
}

// ============================================
// Effective rate (XIRR) – used to include fees
// ============================================

export interface CashFlow {
  date: string | Date;
  amount: number;
}

/** Annualised effective rate (%) for a set of dated cash flows, or null if none exists. */
export function xirr(flows: CashFlow[]): number | null {
  if (flows.length < 2) return null;
  const t0 = toDayNumber(flows[0].date);
  const npv = (rate: number) =>
    flows.reduce((sum, f) => sum + f.amount / Math.pow(1 + rate, (toDayNumber(f.date) - t0) / 365), 0);

  let lo = -0.99;
  let hi = 10;
  let fLo = npv(lo);
  const fHi = npv(hi);
  if (!Number.isFinite(fLo) || !Number.isFinite(fHi) || fLo * fHi > 0) return null;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    const fMid = npv(mid);
    if (Math.abs(fMid) < 1e-7) return round2(mid * 100);
    if (fLo * fMid < 0) {
      hi = mid;
    } else {
      lo = mid;
      fLo = fMid;
    }
  }
  return round2(((lo + hi) / 2) * 100);
}

// ============================================
// Daily-accrual ledger (BULLET / YEARLY_INTEREST / OVERDRAFT)
// ============================================

export interface LedgerPosition {
  principal: number;
  accruedInterest: number;
  interestPaid: number;
  totalDue: number;
}

/** Simple interest per day on actual/365 basis. */
export function dailyInterest(balance: number, annualRatePercent: number, days: number): number {
  if (days <= 0 || balance <= 0) return 0;
  return (balance * annualRatePercent * days) / (100 * 365);
}

/**
 * Replays the ledger up to `asOf`. Interest accrues daily on the running principal;
 * recorded payments clear accrued interest first, then principal; draws raise the principal.
 */
export function computeLedgerPosition(loan: Loan, asOf: string | Date): LedgerPosition {
  const asOfDay = toDayNumber(asOf);
  const events = [...(loan.payments || [])]
    .filter(p => toDayNumber(p.date) <= asOfDay)
    .sort((a, b) => toDayNumber(a.date) - toDayNumber(b.date));

  let balance = loan.principal;
  let accrued = 0;
  let interestPaid = 0;
  let cursor = toDayNumber(loan.startDate);

  for (const p of events) {
    const day = toDayNumber(p.date);
    accrued += dailyInterest(balance, loan.interestRate, day - cursor);
    cursor = Math.max(cursor, day);
    accrued = Math.max(0, accrued - p.interestPaid);
    interestPaid += p.interestPaid;
    balance = Math.max(0, balance - p.principalPaid);
  }
  accrued += dailyInterest(balance, loan.interestRate, asOfDay - cursor);

  const principal = round2(balance);
  const accruedInterest = round2(accrued);
  return { principal, accruedInterest, interestPaid: round2(interestPaid), totalDue: round2(principal + accruedInterest) };
}

/** Allocates a payment on the ledger: interest first, then principal. Anything above the dues is not applied. */
export function allocateLedgerPayment(
  loan: Loan,
  amount: number,
  date: string | Date
): { interest: number; principal: number; applied: number } {
  const pos = computeLedgerPosition(loan, date);
  const interest = round2(Math.min(amount, pos.accruedInterest));
  const principal = round2(Math.min(amount - interest, pos.principal));
  return { interest, principal: Math.max(0, principal), applied: round2(interest + Math.max(0, principal)) };
}

export function isLedgerMode(mode?: LoanRepaymentMode): boolean {
  return mode === 'BULLET' || mode === 'YEARLY_INTEREST' || mode === 'OVERDRAFT';
}

export interface LoanDue {
  kind: 'INTEREST' | 'MATURITY' | 'RENEWAL';
  date: string;
  amount: number;
  overdue: boolean;
}

/** Next payable item for a ledger-mode loan. */
export function getNextLedgerDue(loan: Loan, asOf: string | Date = new Date()): LoanDue | null {
  if (loan.status === 'CLOSED') return null;
  const maturity = loan.maturityDate || addMonths(loan.startDate, loan.tenureMonths).toISOString();
  const today = toDayNumber(asOf);
  const overdue = today > toDayNumber(maturity);

  if (loan.repaymentMode === 'YEARLY_INTEREST') {
    const dates: Date[] = [];
    for (let y = 1; addMonths(loan.startDate, y * 12) < new Date(maturity) && y < 60; y++) {
      dates.push(addMonths(loan.startDate, y * 12));
    }
    const upcoming = dates.find(d => toDayNumber(d) >= today);
    if (upcoming) {
      const pos = computeLedgerPosition(loan, upcoming);
      return { kind: 'INTEREST', date: upcoming.toISOString(), amount: pos.accruedInterest, overdue: false };
    }
  }

  const target = overdue ? asOf : maturity;
  const pos = computeLedgerPosition(loan, target);
  return {
    kind: loan.repaymentMode === 'OVERDRAFT' ? 'RENEWAL' : 'MATURITY',
    date: new Date(maturity).toISOString(),
    amount: pos.totalDue,
    overdue,
  };
}

// ============================================
// Gold valuation & LTV
// ============================================

export const goldPurity = (karat: number): number => Math.min(Math.max(karat, 0), 24) / 24;

/** Total fine (24K-equivalent) grams of the items still pledged. */
export function pledgedFineGrams(items: GoldItem[]): number {
  return items
    .filter(i => !i.released)
    .reduce((sum, i) => sum + (i.netWeightGrams || 0) * goldPurity(i.karat), 0);
}

export function calculateGoldValue(items: GoldItem[], ratePerGram24K: number): number {
  return round2(pledgedFineGrams(items) * (ratePerGram24K || 0));
}

/** RBI slab: 85% up to ₹2.5L, 80% up to ₹5L, 75% above. */
export function getLtvCapPercent(loanAmount: number): number {
  if (loanAmount <= 250_000) return 85;
  if (loanAmount <= 500_000) return 80;
  return 75;
}

/** Largest loan the slab rules allow against the given gold value. */
export function maxEligibleLoan(goldValue: number): number {
  if (goldValue <= 0) return 0;
  const slab1 = Math.min(goldValue * 0.85, 250_000);
  const slab2 = goldValue * 0.8 > 250_000 ? Math.min(goldValue * 0.8, 500_000) : 0;
  const slab3 = goldValue * 0.75 > 500_000 ? goldValue * 0.75 : 0;
  return round2(Math.max(slab1, slab2, slab3));
}

export function calculateLtvPercent(totalDue: number, goldValue: number): number {
  if (goldValue <= 0) return totalDue > 0 ? Infinity : 0;
  return round2((totalDue / goldValue) * 100);
}

/** 24K gold rate at which LTV reaches the cap (the lender may issue an auction notice). */
export function calculateMarginCallRate(totalDue: number, items: GoldItem[], ltvCapPercent: number): number {
  const grams = pledgedFineGrams(items);
  if (grams <= 0 || ltvCapPercent <= 0) return 0;
  return round2(totalDue / ((ltvCapPercent / 100) * grams));
}

export type GoldRiskLevel = 'SAFE' | 'WARNING' | 'BREACH';

export interface GoldSnapshot {
  pledgedValue: number;
  principal: number;
  accruedInterest: number;
  totalDue: number;
  ltvPercent: number;
  ltvCapPercent: number;
  marginCallRate: number;
  /** % the gold price can fall before the LTV cap is hit (negative once breached) */
  priceDropHeadroomPercent: number;
  risk: GoldRiskLevel;
}

export function getGoldSnapshot(loan: Loan, asOf: string | Date = new Date()): GoldSnapshot | null {
  const gold = loan.goldDetails;
  if (!gold) return null;

  let principal = loan.outstandingPrincipal;
  let accruedInterest = 0;
  if (isLedgerMode(loan.repaymentMode)) {
    const pos = computeLedgerPosition(loan, asOf);
    principal = pos.principal;
    accruedInterest = pos.accruedInterest;
  }
  const totalDue = round2(principal + accruedInterest);
  const pledgedValue = calculateGoldValue(gold.items, gold.ratePerGram24K);
  const ltvPercent = calculateLtvPercent(totalDue, pledgedValue);
  const marginCallRate = calculateMarginCallRate(totalDue, gold.items, gold.ltvCapPercent);
  const headroom =
    gold.ratePerGram24K > 0 && marginCallRate > 0
      ? round2((1 - marginCallRate / gold.ratePerGram24K) * 100)
      : 100;

  let risk: GoldRiskLevel = 'SAFE';
  if (ltvPercent > gold.ltvCapPercent) risk = 'BREACH';
  else if (ltvPercent >= gold.ltvCapPercent - 5) risk = 'WARNING';

  return {
    pledgedValue,
    principal,
    accruedInterest,
    totalDue,
    ltvPercent,
    ltvCapPercent: gold.ltvCapPercent,
    marginCallRate,
    priceDropHeadroomPercent: headroom,
    risk,
  };
}

/** Value of gold still pledged on active gold loans (counted as an asset in net worth). */
export function calculatePledgedGoldValue(loans: Loan[]): number {
  return round2(
    loans
      .filter(l => !l.isArchived && l.status !== 'CLOSED' && l.goldDetails)
      .reduce((sum, l) => sum + calculateGoldValue(l.goldDetails!.items, l.goldDetails!.ratePerGram24K), 0)
  );
}

export function simulateGoldPriceDrop(loan: Loan, dropPercent: number): GoldSnapshot | null {
  if (!loan.goldDetails) return null;
  const gold: GoldLoanDetails = {
    ...loan.goldDetails,
    ratePerGram24K: loan.goldDetails.ratePerGram24K * (1 - dropPercent / 100),
  };
  return getGoldSnapshot({ ...loan, goldDetails: gold });
}

// ============================================
// Cost projection (preview before creating a loan)
// ============================================

export interface LoanCostInput {
  principal: number;
  annualRatePercent: number;
  tenureMonths: number;
  startDate: string | Date;
  mode: LoanRepaymentMode;
  fees?: LoanFees;
}

export interface LoanCostProjection {
  emi?: number;
  totalInterest: number;
  totalPayable: number;
  totalFees: number;
  netDisbursed: number;
  maturityDate: string;
  effectiveAprPercent: number | null;
}

export function projectLoanCost(input: LoanCostInput): LoanCostProjection | null {
  const { principal, annualRatePercent, tenureMonths, startDate, mode } = input;
  if (!(principal > 0) || !(tenureMonths > 0) || annualRatePercent < 0) return null;

  const fees = totalFees(input.fees);
  const maturity = addMonths(startDate, tenureMonths);
  const flows: CashFlow[] = [{ date: startDate, amount: principal - fees }];
  let totalInterest = 0;
  let emi: number | undefined;

  if (mode === 'EMI') {
    emi = calculateEmi(principal, annualRatePercent, tenureMonths);
    const r = annualRatePercent / 12 / 100;
    let balance = principal;
    for (let n = 1; n <= tenureMonths; n++) {
      const interest = balance * r;
      const principalPart = n === tenureMonths ? balance : Math.min(emi - interest, balance);
      balance -= principalPart;
      totalInterest += interest;
      flows.push({ date: addMonths(startDate, n), amount: -(principalPart + interest) });
    }
  } else if (mode === 'YEARLY_INTEREST') {
    let cursor: Date = new Date(startDate);
    for (let y = 1; ; y++) {
      const next = addMonths(startDate, y * 12);
      const isLast = next >= maturity;
      const end = isLast ? maturity : next;
      const interest = dailyInterest(principal, annualRatePercent, daysBetween(cursor, end));
      totalInterest += interest;
      flows.push({ date: end, amount: -(interest + (isLast ? principal : 0)) });
      cursor = end;
      if (isLast) break;
    }
  } else {
    totalInterest = dailyInterest(principal, annualRatePercent, daysBetween(startDate, maturity));
    flows.push({ date: maturity, amount: -(principal + totalInterest) });
  }

  return {
    emi,
    totalInterest: round2(totalInterest),
    totalPayable: round2(principal + totalInterest + fees),
    totalFees: fees,
    netDisbursed: round2(principal - fees),
    maturityDate: maturity.toISOString(),
    effectiveAprPercent: xirr(flows),
  };
}

// ============================================
// Aggregates used by the UI
// ============================================

export function summarizePayments(payments: LoanPayment[] = []) {
  return payments.reduce(
    (acc, p) => ({
      interestPaid: round2(acc.interestPaid + p.interestPaid),
      principalPaid: round2(acc.principalPaid + Math.max(0, p.principalPaid)),
      drawn: round2(acc.drawn + (p.kind === 'DRAW' ? p.amount : 0)),
    }),
    { interestPaid: 0, principalPaid: 0, drawn: 0 }
  );
}
