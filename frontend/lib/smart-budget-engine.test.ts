import { describe, expect, it } from 'vitest';
import type { Budget, Category, Transaction } from './db-types';
import {
  addMonthsToYearMonth,
  buildSmartTemplates,
  calculateSmartBudgetSnapshot,
  getEffectiveOccurrenceAmount,
  getExpectedReserveBalance,
  getIncomeMonthlyEquivalent,
  getMonthlyReserve,
  getNextMonthOccurrence,
  isItemDueInMonth,
  simulateSmartBudget,
  suggestOccasionRangeFromTransactions,
  syncSmartBudgetTotals,
} from './smart-budget-engine';

const sampleCategories: Category[] = [
  {
    id: 'cat-groceries',
    name: 'Groceries',
    type: 'EXPENSE',
    householdId: 'h1',
    subCategories: [
      { id: 'sub-veg', name: 'Vegetables' },
      { id: 'sub-fruits', name: 'Fruits' },
      { id: 'sub-nonveg', name: 'Non-Veg' },
    ],
  },
  { id: 'cat-utilities', name: 'Utilities', type: 'EXPENSE', householdId: 'h1' },
  { id: 'cat-insurance', name: 'Insurance', type: 'EXPENSE', householdId: 'h1' },
  { id: 'cat-salary', name: 'Salary', type: 'INCOME', householdId: 'h1' },
];

const createUserScenarioBudget = (refDate = new Date('2026-12-15')): Budget => {
  const tpl = buildSmartTemplates(sampleCategories, refDate).find(
    (t) => t.id === 'salaried-freelance-household',
  )!;
  return {
    id: 'b-smart-1',
    name: 'My Smart Household Plan',
    budgetMode: 'RECURRING',
    budgetStrategy: 'SMART',
    status: 'ACTIVE',
    householdId: 'h1',
    smartIncomeSources: tpl.incomeSources,
    smartItems: tpl.items,
    smartSettings: tpl.settings,
    ...syncSmartBudgetTotals(tpl.items),
  };
};

describe('smart-budget-engine', () => {
  it('computes exact monthly reserves for user scenario (conservative default)', () => {
    const budget = createUserScenarioBudget(new Date('2026-12-15'));
    const eb = budget.smartItems!.find((i) => i.id === 'sink-eb')!;
    const lic = budget.smartItems!.find((i) => i.id === 'sink-lic')!;

    expect(getEffectiveOccurrenceAmount(eb)).toBe(5000);
    expect(getEffectiveOccurrenceAmount(eb, 'AVERAGE')).toBe(4000);
    expect(getEffectiveOccurrenceAmount(eb, 'MINIMUM')).toBe(3000);

    expect(getMonthlyReserve(eb)).toBe(2500);
    expect(getMonthlyReserve(eb, 'AVERAGE')).toBe(2000);
    expect(getMonthlyReserve(lic)).toBe(3667);
    expect(getIncomeMonthlyEquivalent(budget.smartIncomeSources![0])).toBe(100000);
  });

  it('produces exact bucket totals, dual savings, stress-test and safe-to-spend snapshot for user scenario', () => {
    const refDate = new Date('2026-12-15');
    const budget = createUserScenarioBudget(refDate);
    const snap = calculateSmartBudgetSnapshot(budget, [], sampleCategories, refDate);

    // Income
    expect(snap.expectedIncomeTotal).toBe(130000);
    expect(snap.guaranteedIncomeTotal).toBe(100000);
    expect(snap.variableIncomeTotal).toBe(30000);

    // Buckets (EMIs in DEBT, Gold/SIP in INVESTMENT)
    expect(snap.fixedTotal).toBe(17000); // 16k rent + 1k internet
    expect(snap.debtTotal).toBe(46000); // 30k home loan + 16k personal loan
    expect(snap.variableTotal).toBe(8000); // 2k + 2k + 2k + 2k
    expect(snap.sinkingReserveTotal).toBe(6167); // 2500 + 3667
    expect(snap.investmentTotal).toBe(20000); // Gold & SIP goal
    expect(snap.livingExpenseOutflow).toBe(31167); // 17k + 8k + 6167
    expect(snap.monthlyPlannedOutflow).toBe(97167); // 31167 + 46k + 20k

    // Dual Savings (Full Income ₹130,000)
    expect(snap.projectedCashSavedFull).toBe(32833); // 130k - 97,167
    expect(snap.projectedRealSavingsFull).toBe(52833); // 32,833 cash + 20,000 invested
    expect(snap.projectedSurplusFull).toBe(32833);

    // Base Salary Stress Test (₹100,000 covers mandatory 77,167 -> safe!)
    expect(snap.projectedCashSavedBaseOnly).toBe(2833); // 100k - 97,167
    expect(snap.projectedRealSavingsBaseOnly).toBe(22833); // 2,833 cash + 20k invested
    expect(snap.isBaseIncomeSelfSufficient).toBe(true);
    expect(snap.fixedToGuaranteedPct).toBe(63); // (17k fixed + 46k debt) / 100k
  });

  it('handles periodic due dates across year boundaries and detects overlapping spike months', () => {
    const refDate = new Date('2026-12-15');
    const budget = createUserScenarioBudget(refDate);

    // EB next due in 2027-01 (every 2 months: Jan, Mar, May, Jul...)
    const eb = budget.smartItems!.find((i) => i.id === 'sink-eb')!;
    expect(isItemDueInMonth(eb, '2027-01')).toBe(true);
    expect(isItemDueInMonth(eb, '2027-02')).toBe(false);
    expect(isItemDueInMonth(eb, '2027-03')).toBe(true);

    // LIC next due in 2027-02 (every 3 months: Feb, May, Aug, Nov)
    const lic = budget.smartItems!.find((i) => i.id === 'sink-lic')!;
    expect(isItemDueInMonth(lic, '2027-02')).toBe(true);
    expect(isItemDueInMonth(lic, '2027-05')).toBe(true);

    // May 2027 should be a spike month with BOTH EB (₹5,000) + LIC (₹11,000) = ₹16,000!
    const snap = calculateSmartBudgetSnapshot(budget, [], sampleCategories, refDate);
    const may2027 = snap.forecast.find((m) => m.yearMonth === '2027-05');
    expect(may2027).toBeDefined();
    expect(may2027!.sinkingBillsDue).toBe(16000);
    expect(may2027!.isSpikeMonth).toBe(true);
    expect(may2027!.totalCashOutflow).toBe(107000); // 17k fixed + 46k debt + 8k var + 16k sinking + 20k inv
    expect(may2027!.dueBillNames).toContain('EB Electricity Bill');
    expect(may2027!.dueBillNames).toContain('LIC Fixed Plan');

    // Reserve pool stays >= 0 across the entire 12-month horizon
    expect(snap.forecast.every((m) => m.reservePoolBalance >= -1)).toBe(true);
  });

  it('matches split grocery transactions and reports EB buffer savings accurately', () => {
    const refDate = new Date('2027-01-15'); // EB due month!
    const budget = createUserScenarioBudget(new Date('2026-12-15'));

    const txs: Transaction[] = [
      {
        id: 'tx-sal',
        amount: 100000,
        type: 'INCOME',
        description: 'Monthly Salary Credit',
        date: '2027-01-01T10:00:00Z',
        accountId: 'acc1',
        householdId: 'h1',
        categoryId: 'cat-salary',
      },
      {
        id: 'tx-supermarket',
        amount: 4500,
        type: 'EXPENSE',
        description: 'Supermarket Run',
        date: '2027-01-05T10:00:00Z',
        accountId: 'acc1',
        householdId: 'h1',
        isSplit: true,
        splits: [
          { id: 's1', amount: 1500, categoryId: 'cat-groceries', subCategoryId: 'sub-veg', note: 'tomato onion' },
          { id: 's2', amount: 1200, categoryId: 'cat-groceries', subCategoryId: 'sub-fruits', note: 'apples' },
          { id: 's3', amount: 1800, categoryId: 'cat-groceries', subCategoryId: 'sub-nonveg', note: 'chicken egg' },
        ],
      },
      {
        id: 'tx-eb',
        amount: 3600,
        type: 'EXPENSE',
        description: 'TNEB Electricity Bill',
        date: '2027-01-10T10:00:00Z',
        accountId: 'acc1',
        householdId: 'h1',
        categoryId: 'cat-utilities',
      },
    ];

    const snap = calculateSmartBudgetSnapshot(budget, txs, sampleCategories, refDate);

    expect(snap.actualIncomeReceived).toBe(100000);
    expect(snap.variableItems.find((x) => x.item.id === 'var-vegetables')?.actualSpent).toBe(1500);
    expect(snap.variableItems.find((x) => x.item.id === 'var-fruits')?.actualSpent).toBe(1200);
    expect(snap.variableItems.find((x) => x.item.id === 'var-nonveg')?.actualSpent).toBe(1800);

    const ebSnap = snap.sinkingItems.find((x) => x.item.id === 'sink-eb')!;
    expect(ebSnap.isDueThisMonth).toBe(true);
    expect(ebSnap.actualSpent).toBe(3600);
    expect(ebSnap.status).toBe('SAVED_BUFFER');
    expect(ebSnap.varianceFromCeiling).toBe(1400); // 5000 - 3600 buffer saved!
    expect(snap.unplannedExpenses.amount).toBe(0);
    expect(snap.insights.some((i) => i.id === 'buffer-sink-eb')).toBe(true);
  });

  it('computes expected sinking reserve balance accurately mid-cycle', () => {
    const lic = {
      id: 'lic',
      name: 'LIC',
      bucket: 'SINKING' as const,
      amountMode: 'EXACT' as const,
      amount: 11000,
      cadenceMonths: 3 as const,
      nextDueMonth: '2027-03',
    };

    expect(getExpectedReserveBalance(lic, '2027-01').expectedSaved).toBe(3667);
    expect(getExpectedReserveBalance(lic, '2027-02').expectedSaved).toBe(7333);
    expect(getExpectedReserveBalance(lic, '2027-03').expectedSaved).toBe(11000);
  });

  it('runs interactive What-If simulation accurately', () => {
    const budget = createUserScenarioBudget(new Date('2026-12-15'));

    // What if freelance drops to ₹0, groceries +25%, EB uses AVERAGE?
    const res = simulateSmartBudget(budget, {
      variableIncomeFactor: 0,
      variableExpenseFactor: 1.25,
      rangeStrategy: 'AVERAGE',
      extraMonthlyGoal: 15000,
    });

    expect(res.income).toBe(100000);
    expect(res.fixed).toBe(17000);
    expect(res.debt).toBe(46000);
    expect(res.variable).toBe(10000); // 8000 * 1.25
    expect(res.sinkingReserve).toBe(5667); // EB avg 2000 + LIC 3667
    expect(res.investment).toBe(20000);
    expect(res.surplus).toBe(1333); // 100k - (17k + 46k + 10k + 5667 + 20k)
    expect(res.realSavings).toBe(21333); // 20k inv + 1333 cash left
    expect(res.isSafe).toBe(false);
    expect(res.afterGoalLeftover).toBe(-13667);
  });

  it('tracks DEBT and INVESTMENT buckets separately with inverted GOAL_MET status and dual live savings', () => {
    const refDate = new Date('2026-12-15');
    const budget = createUserScenarioBudget(refDate);
    const txs: Transaction[] = [
      { id: 'i1', amount: 100000, type: 'INCOME', description: 'Salary', date: '2026-12-01T10:00:00Z', accountId: 'a1', householdId: 'h1', categoryId: 'cat-salary' },
      { id: 'd1', amount: 30000, type: 'DEBT', description: 'Home Loan EMI', date: '2026-12-05T10:00:00Z', accountId: 'a1', householdId: 'h1' },
      { id: 'v1', amount: 22000, type: 'INVESTMENT', description: 'Gold coin & SIP', date: '2026-12-08T10:00:00Z', accountId: 'a1', householdId: 'h1' },
      { id: 'e1', amount: 16000, type: 'EXPENSE', description: 'House Rent', date: '2026-12-02T10:00:00Z', accountId: 'a1', householdId: 'h1' },
    ];

    const snap = calculateSmartBudgetSnapshot(budget, txs, sampleCategories, refDate);
    const goldSnap = snap.investmentItems.find((x) => x.item.id === 'inv-gold-sip')!;
    const emiSnap = snap.debtItems.find((x) => x.item.id === 'fix-home-loan')!;

    expect(goldSnap.actualSpent).toBe(22000);
    expect(goldSnap.status).toBe('GOAL_MET'); // exceeding goal is a win!
    expect(emiSnap.actualSpent).toBe(30000);
    expect(emiSnap.status).toBe('PAID');

    // Live dual savings:
    //   Cash left = 100k - 16k expense - 30k debt - 22k investment = 32k (32%)
    //   Real savings = 32k cash + 22k invested = 54k (54%)
    expect(snap.liveCashSaved).toBe(32000);
    expect(snap.liveCashSavingsRatePct).toBe(32);
    expect(snap.liveRealSavings).toBe(54000);
    expect(snap.liveRealSavingsRatePct).toBe(54);
  });

  it('handles addMonthsToYearMonth cleanly across year boundaries', () => {
    expect(addMonthsToYearMonth('2026-12', 1)).toBe('2027-01');
    expect(addMonthsToYearMonth('2026-12', 3)).toBe('2027-03');
    expect(addMonthsToYearMonth('2027-01', -1)).toBe('2026-12');
  });

  it('tracks special occasions with runway-aware catch-up math, tag priority, and quiet vs heavy months', () => {
    const budget: Budget = {
      id: 'b-occ',
      name: 'Occasion Plan',
      budgetMode: 'RECURRING',
      budgetStrategy: 'SMART',
      status: 'ACTIVE',
      householdId: 'h1',
      smartIncomeSources: [
        {
          id: 'inc-1',
          name: 'Salary',
          expectedAmount: 100000,
          isGuaranteed: true,
          frequency: 'MONTHLY',
        },
      ],
      smartItems: [
        {
          id: 'fix-rent',
          name: 'Rent',
          bucket: 'FIXED',
          amountMode: 'EXACT',
          amount: 20000,
          cadenceMonths: 1,
        },
        {
          id: 'var-dining',
          name: 'Groceries & Dining',
          bucket: 'VARIABLE',
          amountMode: 'EXACT',
          amount: 8000,
          cadenceMonths: 1,
          categoryId: 'cat-groceries',
        },
        {
          id: 'bill-lic',
          name: 'LIC',
          bucket: 'SINKING',
          amountMode: 'EXACT',
          amount: 12000,
          cadenceMonths: 12,
          nextDueMonth: '2027-08',
        },
        {
          id: 'occ-valentine',
          name: "Valentine's Day",
          bucket: 'SINKING',
          itemKind: 'OCCASION',
          amountMode: 'RANGE',
          amount: 6000,
          minAmount: 3000,
          maxAmount: 6000,
          rangeStrategy: 'CONSERVATIVE',
          cadenceMonths: 12,
          nextDueMonth: '2027-02',
          reserveBalanceOffset: 0,
          matchTags: ["Valentine's Day"],
        },
        {
          id: 'occ-diwali',
          name: 'Diwali',
          bucket: 'SINKING',
          itemKind: 'OCCASION',
          amountMode: 'RANGE',
          amount: 24000,
          minAmount: 12000,
          maxAmount: 24000,
          rangeStrategy: 'CONSERVATIVE',
          cadenceMonths: 12,
          nextDueMonth: '2027-10',
          isVariableDate: true,
          reserveBalanceOffset: 0,
          matchTags: ['Diwali'],
        },
      ],
    };

    // Jan 2027: Valentine's Day is next month (2 months incl. Jan & Feb) with ₹0 saved!
    const janSnap = calculateSmartBudgetSnapshot(budget, [], sampleCategories, new Date('2027-01-10'));
    // Legacy SINKING bill without itemKind stays in sinkingBillItems
    expect(janSnap.sinkingBillItems.map((i) => i.item.id)).toEqual(['bill-lic']);
    expect(janSnap.occasionItems.map((i) => i.item.id)).toEqual(['occ-valentine', 'occ-diwali']);

    const valJan = janSnap.occasionItems.find((i) => i.item.id === 'occ-valentine')!;
    expect(valJan.monthlyPlanned).toBe(500); // steady 12-mo reserve
    expect(valJan.reserveSavedSoFar).toBe(0); // honest explicit offset
    expect(valJan.runwayMonthlyNeeded).toBe(3000); // ₹6,000 / 2 months (Jan + Feb)
    expect(valJan.isCatchUpRequired).toBe(true);
    expect(janSnap.insights.some((ins) => ins.id === 'occasion-soon-occ-valentine')).toBe(true);

    // Forecast intensity: Feb = HEAVY (Valentine's), Mar = QUIET (0 occasions), Oct = PEAK (Diwali ₹24k)
    const febM = janSnap.forecast.find((m) => m.yearMonth === '2027-02')!;
    const marM = janSnap.forecast.find((m) => m.yearMonth === '2027-03')!;
    const octM = janSnap.forecast.find((m) => m.yearMonth === '2027-10')!;
    expect(febM.occasionSpendDue).toBe(6000);
    expect(febM.monthIntensity).toBe('HEAVY');
    expect(marM.occasionSpendDue).toBe(0);
    expect(marM.monthIntensity).toBe('QUIET');
    expect(octM.occasionSpendDue).toBe(24000);
    expect(octM.monthIntensity).toBe('PEAK');

    // March 2027: Quiet month insight fires!
    const marSnap = calculateSmartBudgetSnapshot(budget, [], sampleCategories, new Date('2027-03-10'));
    expect(marSnap.isQuietMonth).toBe(true);
    expect(marSnap.insights.some((ins) => ins.id === 'occasion-quiet-month')).toBe(true);

    // Feb 2027: A dinner tagged "Valentine's Day" inside cat-groceries matches OCCASION, NOT variable!
    const febTxs: Transaction[] = [
      {
        id: 'tx-val-dinner',
        amount: 4500,
        type: 'EXPENSE',
        description: 'Special Dinner',
        date: '2027-02-14T20:00:00Z',
        accountId: 'a1',
        householdId: 'h1',
        categoryId: 'cat-groceries',
        tags: ["Valentine's Day"],
      },
    ];
    const febSnap = calculateSmartBudgetSnapshot(budget, febTxs, sampleCategories, new Date('2027-02-15'));
    const valFeb = febSnap.occasionItems.find((i) => i.item.id === 'occ-valentine')!;
    expect(valFeb.actualSpent).toBe(4500);
    expect(valFeb.status).toBe('SAVED_BUFFER'); // ₹4,500 vs ₹6,000 ceiling
    expect(valFeb.varianceFromCeiling).toBe(1500);
    expect(febSnap.actualVariableSpent).toBe(0); // zero double-counting!
  });

  it('suggests next occurrence month and learns occasion ranges from past tagged transactions', () => {
    const ref = new Date('2027-01-15');
    expect(getNextMonthOccurrence(1, ref)).toBe('2027-02'); // Feb upcoming this year
    expect(getNextMonthOccurrence(0, ref)).toBe('2027-01'); // Jan current month
    expect(getNextMonthOccurrence(1, new Date('2027-03-15'))).toBe('2028-02'); // Next year

    const historyTxs: Transaction[] = [
      {
        id: 'h1',
        amount: 12000,
        type: 'EXPENSE',
        description: 'Festive clothes',
        date: '2026-10-25T10:00:00Z',
        accountId: 'a1',
        householdId: 'h1',
        tags: ['Diwali'],
      },
      {
        id: 'h2',
        amount: 6000,
        type: 'EXPENSE',
        description: 'Sweets and crackers',
        date: '2026-10-29T10:00:00Z',
        accountId: 'a1',
        householdId: 'h1',
        tags: ['Deepavali'],
      },
    ];
    const suggestion = suggestOccasionRangeFromTransactions(['Diwali', 'Deepavali'], historyTxs, ref);
    expect(suggestion).not.toBeNull();
    expect(suggestion!.totalSpent).toBe(18000);
    expect(suggestion!.count).toBe(2);
    expect(suggestion!.yearLabel).toBe('2026');
    expect(suggestion!.suggestedMin).toBeLessThan(18000);
    expect(suggestion!.suggestedMax).toBeGreaterThan(18000);
  });
});
