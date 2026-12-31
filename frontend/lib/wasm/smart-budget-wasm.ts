/**
 * smart-budget-wasm.ts
 *
 * Lazy WebAssembly loader & SSR-safe adapter for the Blood `smart_budget` kernel.
 * Falls back transparently to the pure TypeScript engine when Wasm is unavailable
 * (e.g., SSR, disabled, or before `.wasm` is built).
 *
 * `householdId` is preserved intact on every input/output context object.
 */

import type {
  Budget,
  SmartBudgetItem,
  SmartIncomeSource,
  SmartRangeStrategy,
} from '../db-types';
import {
  addMonthsToYearMonth,
  getEffectiveOccurrenceAmount,
  getExpectedReserveBalance,
  getIncomeMonthlyEquivalent,
  getMonthlyReserve,
  getMonthsUntilNextDue,
  isItemDueInMonth,
  toYearMonth,
  yearMonthIndex,
} from '../smart-budget-engine';
import {
  AMOUNT_MODE_CODE,
  decodeBudgetSummary,
  decodeItemSnapshots,
  decodeMonthForecasts,
  encodeStrategyOverride,
  fromPaiseRoundedRupee,
  INCOME_FREQ_CODE,
  ITEM_SNAPSHOT_STRIDE,
  MONTH_FORECAST_STRIDE,
  packBudgetForWasm,
  RANGE_STRATEGY_CODE,
  SUMMARY_OUT_BYTES,
  toPaise,
  UNSET_MONTH_IDX,
  type DecodedBudgetSummary,
  type DecodedItemSnapshot,
  type DecodedMonthForecast,
} from './smart-budget-codec';

// ── Wasm Exports Interface (matches blood guide ffi) ─────────────────────────

export interface SmartBudgetWasmExports {
  memory: WebAssembly.Memory;
  __wasm_call_ctors?: () => void;
  blood_alloc: (size: number, align: number) => number;
  blood_free: (ptr: number, size: number) => void;
  sb_income_monthly_equiv: (expectedPaise: bigint, freqMonths: number) => bigint;
  sb_effective_occurrence: (
    amountMode: number,
    amountPaise: bigint,
    minPaise: bigint,
    maxPaise: bigint,
    strategy: number,
  ) => bigint;
  sb_monthly_reserve: (
    amountMode: number,
    amountPaise: bigint,
    minPaise: bigint,
    maxPaise: bigint,
    strategy: number,
    cadenceMonths: number,
  ) => bigint;
  sb_months_until_due: (
    curMonthIdx: number,
    nextDueMonthIdx: number,
    cadenceMonths: number,
  ) => number;
  sb_is_due_in_month: (
    targetMonthIdx: number,
    nextDueMonthIdx: number,
    cadenceMonths: number,
    anchorFallbackIdx: number,
  ) => number;
  sb_expected_reserve_saved: (
    amountMode: number,
    amountPaise: bigint,
    minPaise: bigint,
    maxPaise: bigint,
    strategy: number,
    cadenceMonths: number,
    curMonthIdx: number,
    nextDueMonthIdx: number,
  ) => bigint;
  sb_compute_forecast: (
    incomesPtr: number,
    incomesLen: number,
    itemsPtr: number,
    itemsLen: number,
    refMonthIdx: number,
    horizonMonths: number,
    strategyOverride: number,
    summaryPtr: number,
    summaryLen: number,
    itemsOutPtr: number,
    itemsOutLen: number,
    forecastPtr: number,
    forecastLen: number,
  ) => number;
  sb_optimize_sinking_monthly: (
    itemsPtr: number,
    itemsLen: number,
    refMonthIdx: number,
    horizonMonths: number,
    strategyOverride: number,
  ) => bigint;
  sb_monte_carlo_surplus: (
    incomesPtr: number,
    incomesLen: number,
    itemsPtr: number,
    itemsLen: number,
    trials: number,
    seed: bigint,
    outPtr: number,
    outLen: number,
  ) => number;
}

// ── Loader (Browser + Node/Vitest compatible) ────────────────────────────────

let cachedExports: SmartBudgetWasmExports | null = null;
let loadPromise: Promise<SmartBudgetWasmExports | null> | null = null;

export function instantiateSmartBudgetWasm(
  bytes: BufferSource,
): SmartBudgetWasmExports {
  const mod = new WebAssembly.Module(bytes);
  const instance = new WebAssembly.Instance(mod, {});
  const exports = instance.exports as unknown as SmartBudgetWasmExports;
  if (typeof exports.__wasm_call_ctors === 'function') {
    exports.__wasm_call_ctors();
  }
  return exports;
}

/**
 * Loads `/wasm/smart_budget.wasm` lazily in the browser.
 * Returns `null` during SSR or if the artifact cannot be fetched/instantiated.
 */
export async function loadSmartBudgetWasm(
  url: string = '/wasm/smart_budget.wasm',
): Promise<SmartBudgetWasmExports | null> {
  if (cachedExports) return cachedExports;
  if (typeof window === 'undefined' || typeof WebAssembly === 'undefined') {
    return null;
  }
  if (!loadPromise) {
    loadPromise = (async () => {
      try {
        const res = await fetch(url);
        if (!res.ok) return null;
        const bytes = await res.arrayBuffer();
        const exports = instantiateSmartBudgetWasm(bytes);
        cachedExports = exports;
        return exports;
      } catch {
        return null;
      }
    })();
  }
  return loadPromise;
}

export function setSmartBudgetWasmInstance(exports: SmartBudgetWasmExports | null): void {
  cachedExports = exports;
  loadPromise = null;
}

export function isSmartBudgetWasmReady(): boolean {
  return cachedExports !== null;
}

// ── Scratch Memory Helper ────────────────────────────────────────────────────

function withAlloc<T>(
  wasm: SmartBudgetWasmExports,
  size: number,
  fn: (ptr: number) => T,
): T {
  const allocSize = Math.max(1, size);
  const ptr = wasm.blood_alloc(allocSize, 16) >>> 0;
  if (ptr === 0) {
    throw new Error(`Blood Wasm blood_alloc(${allocSize}, 16) returned NULL`);
  }
  try {
    return fn(ptr);
  } finally {
    wasm.blood_free(ptr, allocSize);
  }
}

function writeBytes(
  wasm: SmartBudgetWasmExports,
  ptr: number,
  data: Uint8Array,
): void {
  if (data.byteLength === 0) return;
  new Uint8Array(wasm.memory.buffer).set(data, ptr);
}

function readBytesCopy(
  wasm: SmartBudgetWasmExports,
  ptr: number,
  len: number,
): Uint8Array {
  if (len === 0) return new Uint8Array(0);
  // Copy out before blood_free() so callers get an owned Uint8Array
  return new Uint8Array(wasm.memory.buffer).slice(ptr, ptr + len);
}

// ── Public High-Level API (Preserves householdId!) ───────────────────────────

export interface SmartBudgetWasmForecastResult {
  engine: 'wasm' | 'ts-fallback';
  householdId: string;
  budgetId: string;
  refYearMonth: string;
  summary: DecodedBudgetSummary;
  items: DecodedItemSnapshot[];
  forecast: Array<DecodedMonthForecast & { yearMonth: string }>;
}

/**
 * Computes Smart Budget summary, per-item snapshots, and N-month horizon forecast.
 * Uses the Blood Wasm kernel when loaded; otherwise falls back cleanly to TS.
 */
export function computeSmartBudgetForecastWasm(
  budget: Budget,
  refDate: Date = new Date(),
  horizonMonths: number = 12,
  strategyOverride?: SmartRangeStrategy,
  explicitWasm?: SmartBudgetWasmExports | null,
): SmartBudgetWasmForecastResult {
  const wasm = explicitWasm === undefined ? cachedExports : explicitWasm;
  const refYM = toYearMonth(refDate);
  const refIdx = yearMonthIndex(refYM) ?? 0;

  if (!wasm) {
    return computeFallbackTS(budget, refYM, refIdx, horizonMonths, strategyOverride);
  }

  const env = packBudgetForWasm(budget);
  const itemsOutLen = env.itemCount * ITEM_SNAPSHOT_STRIDE;
  const forecastOutLen = horizonMonths * MONTH_FORECAST_STRIDE;

  return withAlloc(wasm, env.incomes.byteLength, (incomesPtr) =>
    withAlloc(wasm, env.items.byteLength, (itemsPtr) =>
      withAlloc(wasm, SUMMARY_OUT_BYTES, (summaryPtr) =>
        withAlloc(wasm, itemsOutLen, (itemsOutPtr) =>
          withAlloc(wasm, forecastOutLen, (forecastOutPtr) => {
            writeBytes(wasm, incomesPtr, env.incomes);
            writeBytes(wasm, itemsPtr, env.items);

            const rc = wasm.sb_compute_forecast(
              incomesPtr,
              env.incomes.byteLength,
              itemsPtr,
              env.items.byteLength,
              refIdx,
              horizonMonths,
              encodeStrategyOverride(strategyOverride),
              summaryPtr,
              SUMMARY_OUT_BYTES,
              itemsOutPtr,
              itemsOutLen,
              forecastOutPtr,
              forecastOutLen,
            );
            if (rc !== 0) {
              throw new Error(`sb_compute_forecast failed with code ${rc}`);
            }

            const summary = decodeBudgetSummary(
              readBytesCopy(wasm, summaryPtr, SUMMARY_OUT_BYTES),
            );
            const items = decodeItemSnapshots(
              readBytesCopy(wasm, itemsOutPtr, itemsOutLen),
              env.itemCount,
            );
            const rawForecast = decodeMonthForecasts(
              readBytesCopy(wasm, forecastOutPtr, forecastOutLen),
              horizonMonths,
            );

            return {
              engine: 'wasm',
              householdId: env.householdId,
              budgetId: env.budgetId,
              refYearMonth: refYM,
              summary,
              items,
              forecast: rawForecast.map((row, idx) => ({
                ...row,
                yearMonth: addMonthsToYearMonth(refYM, idx),
              })),
            };
          }),
        ),
      ),
    ),
  );
}

// ── Scalar Convenience Wrappers (for Learning & Shadow Parity Checks) ────────

export function incomeMonthlyEquivWasm(
  source: SmartIncomeSource,
  wasm: SmartBudgetWasmExports,
): number {
  const paise = wasm.sb_income_monthly_equiv(
    toPaise(source.expectedAmount),
    INCOME_FREQ_CODE[source.frequency] || 1,
  );
  return fromPaiseRoundedRupee(paise);
}

export function effectiveOccurrenceWasm(
  item: SmartBudgetItem,
  strategyOverride: SmartRangeStrategy | undefined,
  wasm: SmartBudgetWasmExports,
): number {
  const strategy = strategyOverride ?? item.rangeStrategy ?? 'CONSERVATIVE';
  const paise = wasm.sb_effective_occurrence(
    AMOUNT_MODE_CODE[item.amountMode] ?? 0,
    toPaise(item.amount),
    toPaise(item.minAmount ?? item.amount),
    toPaise(item.maxAmount ?? item.minAmount ?? item.amount),
    RANGE_STRATEGY_CODE[strategy] ?? 0,
  );
  return fromPaiseRoundedRupee(paise);
}

export function monthlyReserveWasm(
  item: SmartBudgetItem,
  strategyOverride: SmartRangeStrategy | undefined,
  wasm: SmartBudgetWasmExports,
): number {
  const strategy = strategyOverride ?? item.rangeStrategy ?? 'CONSERVATIVE';
  const paise = wasm.sb_monthly_reserve(
    AMOUNT_MODE_CODE[item.amountMode] ?? 0,
    toPaise(item.amount),
    toPaise(item.minAmount ?? item.amount),
    toPaise(item.maxAmount ?? item.minAmount ?? item.amount),
    RANGE_STRATEGY_CODE[strategy] ?? 0,
    Math.max(1, item.cadenceMonths || 1),
  );
  return fromPaiseRoundedRupee(paise);
}

export function expectedReserveSavedWasm(
  item: SmartBudgetItem,
  currentYM: string,
  strategyOverride: SmartRangeStrategy | undefined,
  wasm: SmartBudgetWasmExports,
): number {
  const strategy = strategyOverride ?? item.rangeStrategy ?? 'CONSERVATIVE';
  const curIdx = yearMonthIndex(currentYM) ?? 0;
  const dueIdx = item.nextDueMonth ? (yearMonthIndex(item.nextDueMonth) ?? UNSET_MONTH_IDX) : UNSET_MONTH_IDX;
  const paise = wasm.sb_expected_reserve_saved(
    AMOUNT_MODE_CODE[item.amountMode] ?? 0,
    toPaise(item.amount),
    toPaise(item.minAmount ?? item.amount),
    toPaise(item.maxAmount ?? item.minAmount ?? item.amount),
    RANGE_STRATEGY_CODE[strategy] ?? 0,
    Math.max(1, item.cadenceMonths || 1),
    curIdx,
    dueIdx,
  );
  return fromPaiseRoundedRupee(paise);
}

export const MONTE_CARLO_OUT_BYTES = 32;

export interface SmartBudgetStressLabResult {
  engine: 'wasm' | 'ts-fallback';
  householdId: string;
  budgetId: string;
  trials: number;
  elapsedMs: number;
  /** Minimum flat monthly sinking-fund contribution so reserve never drops below ₹0 */
  minSinkingMonthly: number;
  /** Monthly surplus percentiles across variable income & range expenses */
  p10Surplus: number;
  p50Surplus: number;
  p90Surplus: number;
  /** Percentage of simulated months with net surplus >= ₹0 (0..100) */
  positiveRatePct: number;
}

/**
 * Runs the Blood Wasm Sinking-Fund Optimizer (exact binary search) and
 * deterministic Monte Carlo stress test in a single call, returning live timing.
 * Falls back cleanly to a minimal TS estimator if Wasm is unavailable.
 */
export function runSmartBudgetStressLab(
  budget: Budget,
  refDate: Date = new Date(),
  options: {
    horizonMonths?: number;
    strategyOverride?: SmartRangeStrategy;
    trials?: number;
    seed?: bigint;
  } = {},
  explicitWasm?: SmartBudgetWasmExports | null,
): SmartBudgetStressLabResult {
  const wasm = explicitWasm === undefined ? cachedExports : explicitWasm;
  const horizonMonths = Math.max(1, options.horizonMonths ?? 12);
  const trials = Math.max(100, options.trials ?? 5000);
  const seed = options.seed ?? BigInt(20261230);
  const refIdx = yearMonthIndex(toYearMonth(refDate)) ?? 0;
  const strategyCode = encodeStrategyOverride(options.strategyOverride);
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();

  if (!wasm) {
    const rawItems = (budget.smartItems ?? []).filter((i) => i.bucket !== 'INVESTMENT');
    const fallbackOpt = rawItems
      .filter((i) => i.bucket === 'SINKING')
      .reduce((sum, i) => sum + getMonthlyReserve(i, options.strategyOverride), 0);
    const snap = computeFallbackTS(
      budget,
      toYearMonth(refDate),
      refIdx,
      horizonMonths,
      options.strategyOverride,
    );
    const dt = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
    return {
      engine: 'ts-fallback',
      householdId: budget.householdId,
      budgetId: budget.id,
      trials: 0,
      elapsedMs: dt,
      minSinkingMonthly: fallbackOpt,
      p10Surplus: snap.summary.projectedSurplusBaseOnly,
      p50Surplus: snap.summary.projectedSurplusFull,
      p90Surplus: snap.summary.projectedSurplusFull,
      positiveRatePct: snap.summary.projectedSurplusBaseOnly >= 0 ? 100 : 50,
    };
  }

  const env = packBudgetForWasm(budget);
  return withAlloc(wasm, env.incomes.byteLength, (incomesPtr) =>
    withAlloc(wasm, env.items.byteLength, (itemsPtr) =>
      withAlloc(wasm, MONTE_CARLO_OUT_BYTES, (outPtr) => {
        writeBytes(wasm, incomesPtr, env.incomes);
        writeBytes(wasm, itemsPtr, env.items);

        const optPaise = wasm.sb_optimize_sinking_monthly(
          itemsPtr,
          env.items.byteLength,
          refIdx,
          horizonMonths,
          strategyCode,
        );
        if (optPaise < BigInt(0)) {
          throw new Error(`sb_optimize_sinking_monthly failed with ${optPaise}`);
        }

        const rc = wasm.sb_monte_carlo_surplus(
          incomesPtr,
          env.incomes.byteLength,
          itemsPtr,
          env.items.byteLength,
          trials,
          seed,
          outPtr,
          MONTE_CARLO_OUT_BYTES,
        );
        if (rc !== 0) {
          throw new Error(`sb_monte_carlo_surplus failed with code ${rc}`);
        }

        const outBytes = readBytesCopy(wasm, outPtr, MONTE_CARLO_OUT_BYTES);
        const view = new DataView(outBytes.buffer, outBytes.byteOffset, outBytes.byteLength);
        const dt = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;

        return {
          engine: 'wasm',
          householdId: env.householdId,
          budgetId: env.budgetId,
          trials,
          elapsedMs: dt,
          minSinkingMonthly: fromPaiseRoundedRupee(optPaise),
          p10Surplus: fromPaiseRoundedRupee(view.getBigInt64(0, true)),
          p50Surplus: fromPaiseRoundedRupee(view.getBigInt64(8, true)),
          p90Surplus: fromPaiseRoundedRupee(view.getBigInt64(16, true)),
          positiveRatePct: Number(view.getBigInt64(24, true)) / 100,
        };
      }),
    ),
  );
}

// ── TypeScript Fallback (SSR / Missing Wasm) ─────────────────────────────────

function computeFallbackTS(
  budget: Budget,
  refYM: string,
  refIdx: number,
  horizonMonths: number,
  strategyOverride?: SmartRangeStrategy,
): SmartBudgetWasmForecastResult {
  const sources = budget.smartIncomeSources ?? [];
  const rawItems = (budget.smartItems ?? []).filter((i) => i.bucket !== 'INVESTMENT');

  let guaranteedIncomeTotal = 0;
  let variableIncomeTotal = 0;
  for (const s of sources) {
    const monthly = getIncomeMonthlyEquivalent(s);
    if (s.isGuaranteed) guaranteedIncomeTotal += monthly;
    else variableIncomeTotal += monthly;
  }
  const expectedIncomeTotal = guaranteedIncomeTotal + variableIncomeTotal;

  let fixedTotal = 0;
  let variableTotal = 0;
  let sinkingReserveTotal = 0;
  let runningReserve = 0;

  const items: DecodedItemSnapshot[] = rawItems.map((item) => {
    const effectiveOccurrence = getEffectiveOccurrenceAmount(item, strategyOverride);
    const monthlyReserve = getMonthlyReserve(item, strategyOverride);
    const expected = getExpectedReserveBalance(item, refYM, strategyOverride);
    const monthsUntilDue = getMonthsUntilNextDue(item, refYM);
    const isDueThisMonth = isItemDueInMonth(item, refYM, refYM);

    if (item.bucket === 'FIXED' || item.bucket === 'DEBT') fixedTotal += monthlyReserve;
    else if (item.bucket === 'VARIABLE') variableTotal += monthlyReserve;
    else {
      sinkingReserveTotal += monthlyReserve;
      const priorSlices = Math.max(0, (item.cadenceMonths || 1) - monthsUntilDue - 1);
      const priorSaved =
        (item.cadenceMonths || 1) > 1
          ? Math.round((effectiveOccurrence * priorSlices) / item.cadenceMonths)
          : 0;
      runningReserve += priorSaved + (item.reserveBalanceOffset ?? 0);
    }

    return {
      effectiveOccurrence,
      monthlyReserve,
      expectedReserveSaved: expected.expectedSaved,
      monthsUntilDue,
      isDueThisMonth,
    };
  });

  const monthlyPlannedOutflow = fixedTotal + variableTotal + sinkingReserveTotal;
  const projectedSurplusFull = expectedIncomeTotal - monthlyPlannedOutflow;
  const projectedSurplusBaseOnly = guaranteedIncomeTotal - monthlyPlannedOutflow;
  const fixedToGuaranteedPct =
    guaranteedIncomeTotal > 0
      ? Math.round((fixedTotal / guaranteedIncomeTotal) * 10000) / 100
      : 0;

  const forecast: Array<DecodedMonthForecast & { yearMonth: string }> = [];
  for (let m = 0; m < horizonMonths; m++) {
    const ym = addMonthsToYearMonth(refYM, m);
    let fixedOutflow = 0;
    let variableOutflow = 0;
    let periodicDueOutflow = 0;
    let sinkingContrib = 0;
    let dueCount = 0;

    for (const item of rawItems) {
      const occ = getEffectiveOccurrenceAmount(item, strategyOverride);
      const due = isItemDueInMonth(item, ym, refYM);
      if ((item.bucket === 'FIXED' || item.bucket === 'DEBT') && due) fixedOutflow += occ;
      else if (item.bucket === 'VARIABLE' && due) variableOutflow += occ;
      else if (item.bucket === 'SINKING') {
        sinkingContrib += Math.round(occ / Math.max(1, item.cadenceMonths || 1));
        if (due) {
          periodicDueOutflow += occ;
          dueCount += 1;
        }
      }
    }
    runningReserve = runningReserve + sinkingContrib - periodicDueOutflow;
    forecast.push({
      yearMonth: ym,
      monthIdx: refIdx + m,
      dueCount,
      expectedIncome: expectedIncomeTotal,
      fixedOutflow,
      variableOutflow,
      periodicDueOutflow,
      runningReserveBalance: runningReserve,
    });
  }

  return {
    engine: 'ts-fallback',
    householdId: budget.householdId,
    budgetId: budget.id,
    refYearMonth: refYM,
    summary: {
      expectedIncomeTotal,
      guaranteedIncomeTotal,
      variableIncomeTotal,
      fixedTotal,
      variableTotal,
      sinkingReserveTotal,
      monthlyPlannedOutflow,
      projectedSurplusFull,
      projectedSurplusBaseOnly,
      fixedToGuaranteedPct,
    },
    items,
    forecast,
  };
}
