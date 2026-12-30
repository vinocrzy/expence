import { describe, expect, it } from 'vitest';
import type { Loan } from './db-types';
import {
  addMonths,
  allocateEmiPayment,
  allocateLedgerPayment,
  buildEmiSchedule,
  calculateEmi,
  calculateGoldValue,
  calculateMarginCallRate,
  computeLedgerPosition,
  getGoldSnapshot,
  getNextLedgerDue,
  maxEligibleLoan,
  projectLoanCost,
  xirr,
} from './loan-math';

const baseLoan = (over: Partial<Loan> = {}): Loan => ({
  id: 'l1',
  name: 'Gold',
  principal: 100_000,
  interestRate: 12,
  tenureMonths: 12,
  startDate: '2026-01-01',
  outstandingPrincipal: 100_000,
  status: 'ACTIVE',
  householdId: 'h',
  repaymentMode: 'BULLET',
  payments: [],
  ...over,
});

describe('EMI', () => {
  it('matches the standard reducing-balance EMI', () => {
    expect(calculateEmi(100_000, 12, 12)).toBe(8884.88);
    expect(calculateEmi(120_000, 0, 12)).toBe(10_000);
  });

  it('splits a payment into interest first, then principal', () => {
    expect(allocateEmiPayment(100_000, 12, 8884.88)).toEqual({ interest: 1000, principal: 7884.88 });
  });

  it('projects a shorter schedule after a prepayment', () => {
    const loan = baseLoan({
      repaymentMode: 'EMI',
      emiAmount: 8884.88,
      outstandingPrincipal: 50_000,
      paidEmis: 1,
      payments: [{ id: 'p', date: '2026-02-01', kind: 'PREPAYMENT', amount: 40_000, principalPaid: 40_000, interestPaid: 0 }],
    });
    const rows = buildEmiSchedule(loan);
    expect(rows.filter(r => r.status === 'PAID')).toHaveLength(1);
    const pending = rows.filter(r => r.status === 'PENDING');
    expect(pending.length).toBeLessThan(11);
    expect(pending[pending.length - 1].balance).toBe(0);
  });
});

describe('gold valuation & LTV', () => {
  const items = [{ id: 'a', description: 'Chain', netWeightGrams: 24, karat: 22 }];

  it('values gold by purity', () => {
    expect(calculateGoldValue(items, 10_000)).toBe(220_000);
    expect(calculateGoldValue([{ ...items[0], released: true }], 10_000)).toBe(0);
  });

  it('applies the RBI LTV slabs', () => {
    expect(maxEligibleLoan(100_000)).toBe(85_000);
    expect(maxEligibleLoan(300_000)).toBe(250_000); // 85% would exceed the slab, 80% is below it
    expect(maxEligibleLoan(400_000)).toBe(320_000);
    expect(maxEligibleLoan(1_000_000)).toBe(750_000);
  });

  it('finds the margin-call gold rate', () => {
    // 22K x 24g = 22 fine grams; due 150,000 at 75% cap => 150000 / (0.75 * 22)
    expect(calculateMarginCallRate(150_000, items, 75)).toBe(9090.91);
  });

  it('reports risk and headroom', () => {
    const loan = baseLoan({
      goldDetails: { items, ratePerGram24K: 10_000, rateUpdatedAt: '2026-01-01', ltvCapPercent: 75 },
    });
    const snap = getGoldSnapshot(loan, '2026-01-01')!;
    expect(snap.ltvPercent).toBe(45.45);
    expect(snap.risk).toBe('SAFE');
    const breached = getGoldSnapshot({ ...loan, goldDetails: { ...loan.goldDetails!, ratePerGram24K: 5_000 } }, '2026-01-01')!;
    expect(breached.risk).toBe('BREACH');
  });
});

describe('ledger loans (bullet / yearly / overdraft)', () => {
  it('accrues simple interest daily on actual/365', () => {
    const pos = computeLedgerPosition(baseLoan(), '2026-04-11'); // 100 days
    expect(pos.accruedInterest).toBe(3287.67);
    expect(pos.totalDue).toBe(103_287.67);
  });

  it('applies payments to interest first and keeps accruing on the reduced principal', () => {
    const loan = baseLoan();
    const alloc = allocateLedgerPayment(loan, 10_000, '2026-04-11');
    expect(alloc).toEqual({ interest: 3287.67, principal: 6712.33, applied: 10_000 });

    const after = baseLoan({
      payments: [{ id: 'p', date: '2026-04-11', kind: 'PAYMENT', amount: 10_000, principalPaid: 6712.33, interestPaid: 3287.67 }],
    });
    const pos = computeLedgerPosition(after, '2026-05-11'); // +30 days on 93,287.67
    expect(pos.principal).toBe(93_287.67);
    expect(pos.accruedInterest).toBe(920.1);
  });

  it('does not apply more than what is due', () => {
    expect(allocateLedgerPayment(baseLoan(), 500_000, '2026-01-01').applied).toBe(100_000);
  });

  it('increases principal on overdraft draws', () => {
    const loan = baseLoan({
      repaymentMode: 'OVERDRAFT',
      payments: [{ id: 'd', date: '2026-01-31', kind: 'DRAW', amount: 50_000, principalPaid: -50_000, interestPaid: 0 }],
    });
    expect(computeLedgerPosition(loan, '2026-02-01').principal).toBe(150_000);
  });

  it('shows yearly interest dues before maturity', () => {
    const loan = baseLoan({ repaymentMode: 'YEARLY_INTEREST', tenureMonths: 36, maturityDate: addMonths('2026-01-01', 36).toISOString() });
    const due = getNextLedgerDue(loan, '2026-06-01')!;
    expect(due.kind).toBe('INTEREST');
    expect(due.amount).toBe(12_000);
  });
});

describe('cost projection', () => {
  it('includes fees in the effective APR', () => {
    const noFees = projectLoanCost({ principal: 100_000, annualRatePercent: 12, tenureMonths: 12, startDate: '2026-01-01', mode: 'BULLET' })!;
    const withFees = projectLoanCost({
      principal: 100_000, annualRatePercent: 12, tenureMonths: 12, startDate: '2026-01-01', mode: 'BULLET',
      fees: { processingFee: 1000, gst: 180 },
    })!;
    expect(noFees.totalInterest).toBe(12_000);
    expect(withFees.netDisbursed).toBe(98_820);
    expect(withFees.effectiveAprPercent!).toBeGreaterThan(noFees.effectiveAprPercent!);
  });

  it('computes xirr for a one-year single flow', () => {
    expect(xirr([{ date: '2026-01-01', amount: -100 }, { date: '2027-01-01', amount: 110 }])).toBe(10);
  });
});
