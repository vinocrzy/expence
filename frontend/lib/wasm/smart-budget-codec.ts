/**
 * smart-budget-codec.ts
 *
 * Binary little-endian codec between PocketTogether's Smart Budget TypeScript
 * types and flat linear-memory buffers for the Blood WebAssembly kernel.
 *
 * Note: `householdId` is intentionally preserved on the TypeScript/PouchDB side
 * (on `Budget`, `Transaction`, `Category`, and `SmartBudgetContext`). Only pure
 * numeric computation fields cross the Wasm boundary.
 */

import type {
  Budget,
  SmartAmountMode,
  SmartBudgetItem,
  SmartCadenceMonths,
  SmartIncomeFrequency,
  SmartIncomeSource,
  SmartItemBucket,
  SmartRangeStrategy,
} from '../db-types';
import { yearMonthIndex } from '../smart-budget-engine';

// ── Scale & Sentinels ────────────────────────────────────────────────────────

/** Fixed-point currency scale: 1 rupee = 100 paise (stored as signed i64). */
export const PAISE_PER_RUPEE = 100;

export const UNSET_MONTH_IDX = -1;
export const NO_STRATEGY_OVERRIDE = -1;

const ZERO = BigInt(0);
const FIFTY = BigInt(50);
const FORTY_NINE = BigInt(49);
const HUNDRED = BigInt(100);

export const toPaise = (rupees: number | undefined | null): bigint => {
  const n = Number(rupees);
  if (!Number.isFinite(n)) return ZERO;
  return BigInt(Math.round(n * PAISE_PER_RUPEE));
};

export const fromPaiseRoundedRupee = (paise: bigint): number => {
  // Exact half-away-from-zero rounding to whole rupee matching Math.round semantics
  if (paise >= ZERO) {
    return Number((paise + FIFTY) / HUNDRED);
  }
  return Number((paise - FORTY_NINE) / HUNDRED);
};

// ── Enum Codes ───────────────────────────────────────────────────────────────

export const INCOME_FREQ_CODE: Record<SmartIncomeFrequency, number> = {
  MONTHLY: 1,
  BI_MONTHLY: 2,
  QUARTERLY: 3,
  HALF_YEARLY: 6,
  YEARLY: 12,
};

// Note: Blood Wasm kernel handles 3 mandatory outflow buckets (FIXED=0, VARIABLE=1, SINKING=2).
// DEBT is mapped to FIXED (0) as a mandatory commitment; INVESTMENT goals are excluded from
// mandatory-bill stress tests so goal targets don't falsely look like fixed bill deficits.
export const ITEM_BUCKET_CODE: Record<SmartItemBucket, number> = {
  FIXED: 0,
  VARIABLE: 1,
  SINKING: 2,
  DEBT: 0,
  INVESTMENT: 0,
};

export const AMOUNT_MODE_CODE: Record<SmartAmountMode, number> = {
  EXACT: 0,
  RANGE: 1,
};

export const RANGE_STRATEGY_CODE: Record<SmartRangeStrategy, number> = {
  CONSERVATIVE: 0,
  AVERAGE: 1,
  MINIMUM: 2,
};

export const encodeStrategyOverride = (
  strategy?: SmartRangeStrategy,
): number => (strategy ? RANGE_STRATEGY_CODE[strategy] : NO_STRATEGY_OVERRIDE);

// ── Struct Byte Strides (8-byte aligned, little-endian) ─────────────────────

export const INCOME_INPUT_STRIDE = 32;
export const ITEM_INPUT_STRIDE = 48;
export const SUMMARY_OUT_BYTES = 80;
export const MONTH_FORECAST_STRIDE = 48;
export const ITEM_SNAPSHOT_STRIDE = 32;

// ── Encoders ─────────────────────────────────────────────────────────────────

/**
 * Packs SmartIncomeSource[] into 32-byte records:
 *   0..7   i64 expectedAmountPaise
 *   8..15  i64 minAmountPaise
 *   16..23 i64 maxAmountPaise
 *   24     u8  frequencyMonths (1 | 2 | 3 | 6 | 12)
 *   25     u8  isGuaranteed (0 | 1)
 *   26     u8  creditDay (0..31)
 *   27..31 u8[5] padding
 */
export function encodeIncomeSources(sources: SmartIncomeSource[]): Uint8Array {
  const buf = new ArrayBuffer(sources.length * INCOME_INPUT_STRIDE);
  const view = new DataView(buf);

  sources.forEach((src, i) => {
    const base = i * INCOME_INPUT_STRIDE;
    view.setBigInt64(base + 0, toPaise(Math.max(0, src.expectedAmount || 0)), true);
    view.setBigInt64(base + 8, toPaise(Math.max(0, src.minAmount ?? 0)), true);
    view.setBigInt64(base + 16, toPaise(Math.max(0, src.maxAmount ?? 0)), true);
    view.setUint8(base + 24, INCOME_FREQ_CODE[src.frequency] || 1);
    view.setUint8(base + 25, src.isGuaranteed ? 1 : 0);
    view.setUint8(base + 26, Math.max(0, Math.min(31, src.creditDay || 0)));
  });

  return new Uint8Array(buf);
}

/**
 * Packs SmartBudgetItem[] into 48-byte records:
 *   0..7   i64 amountPaise
 *   8..15  i64 minAmountPaise
 *   16..23 i64 maxAmountPaise
 *   24..31 i64 reserveBalanceOffsetPaise
 *   32..35 i32 nextDueMonthIdx (-1 if unset)
 *   36     u8  bucket (0=FIXED, 1=VARIABLE, 2=SINKING)
 *   37     u8  amountMode (0=EXACT, 1=RANGE)
 *   38     u8  rangeStrategy (0=CONSERVATIVE, 1=AVERAGE, 2=MINIMUM)
 *   39     u8  cadenceMonths (1 | 2 | 3 | 6 | 12)
 *   40     u8  dueDay (0..31)
 *   41     u8  isEssential (0 | 1)
 *   42..47 u8[6] padding
 */
export function encodeBudgetItems(items: SmartBudgetItem[]): Uint8Array {
  const buf = new ArrayBuffer(items.length * ITEM_INPUT_STRIDE);
  const view = new DataView(buf);

  items.forEach((item, i) => {
    const base = i * ITEM_INPUT_STRIDE;
    const dueIdx = item.nextDueMonth ? yearMonthIndex(item.nextDueMonth) : null;
    const cadence: SmartCadenceMonths =
      item.cadenceMonths === 2 ||
      item.cadenceMonths === 3 ||
      item.cadenceMonths === 6 ||
      item.cadenceMonths === 12
        ? item.cadenceMonths
        : 1;

    view.setBigInt64(base + 0, toPaise(Math.max(0, item.amount || 0)), true);
    view.setBigInt64(base + 8, toPaise(Math.max(0, item.minAmount ?? item.amount ?? 0)), true);
    view.setBigInt64(
      base + 16,
      toPaise(Math.max(0, item.maxAmount ?? item.minAmount ?? item.amount ?? 0)),
      true,
    );
    view.setBigInt64(base + 24, toPaise(item.reserveBalanceOffset ?? 0), true);
    view.setInt32(base + 32, dueIdx ?? UNSET_MONTH_IDX, true);
    view.setUint8(base + 36, ITEM_BUCKET_CODE[item.bucket] ?? 0);
    view.setUint8(base + 37, AMOUNT_MODE_CODE[item.amountMode] ?? 0);
    view.setUint8(base + 38, RANGE_STRATEGY_CODE[item.rangeStrategy ?? 'CONSERVATIVE'] ?? 0);
    view.setUint8(base + 39, cadence);
    view.setUint8(base + 40, Math.max(0, Math.min(31, item.dueDay || 0)));
    view.setUint8(base + 41, item.isEssential ? 1 : 0);
  });

  return new Uint8Array(buf);
}

// ── Decoders ─────────────────────────────────────────────────────────────────

export interface DecodedBudgetSummary {
  expectedIncomeTotal: number;
  guaranteedIncomeTotal: number;
  variableIncomeTotal: number;
  fixedTotal: number;
  variableTotal: number;
  sinkingReserveTotal: number;
  monthlyPlannedOutflow: number;
  projectedSurplusFull: number;
  projectedSurplusBaseOnly: number;
  fixedToGuaranteedPct: number;
}

export function decodeBudgetSummary(bytes: Uint8Array): DecodedBudgetSummary {
  if (bytes.byteLength < SUMMARY_OUT_BYTES) {
    throw new Error(`BudgetSummaryOut too short: ${bytes.byteLength} < ${SUMMARY_OUT_BYTES}`);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const readRupee = (offset: number) =>
    fromPaiseRoundedRupee(view.getBigInt64(offset, true));
  const fixedToGuaranteedBps = view.getBigInt64(72, true);

  return {
    expectedIncomeTotal: readRupee(0),
    guaranteedIncomeTotal: readRupee(8),
    variableIncomeTotal: readRupee(16),
    fixedTotal: readRupee(24),
    variableTotal: readRupee(32),
    sinkingReserveTotal: readRupee(40),
    monthlyPlannedOutflow: readRupee(48),
    projectedSurplusFull: readRupee(56),
    projectedSurplusBaseOnly: readRupee(64),
    fixedToGuaranteedPct: Number(fixedToGuaranteedBps) / 100,
  };
}

export interface DecodedMonthForecast {
  monthIdx: number;
  dueCount: number;
  expectedIncome: number;
  fixedOutflow: number;
  variableOutflow: number;
  periodicDueOutflow: number;
  runningReserveBalance: number;
}

export function decodeMonthForecasts(
  bytes: Uint8Array,
  horizonMonths: number,
): DecodedMonthForecast[] {
  const expected = horizonMonths * MONTH_FORECAST_STRIDE;
  if (bytes.byteLength < expected) {
    throw new Error(`MonthForecastOut too short: ${bytes.byteLength} < ${expected}`);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: DecodedMonthForecast[] = [];

  for (let m = 0; m < horizonMonths; m++) {
    const base = m * MONTH_FORECAST_STRIDE;
    out.push({
      monthIdx: view.getInt32(base + 0, true),
      dueCount: view.getInt32(base + 4, true),
      expectedIncome: fromPaiseRoundedRupee(view.getBigInt64(base + 8, true)),
      fixedOutflow: fromPaiseRoundedRupee(view.getBigInt64(base + 16, true)),
      variableOutflow: fromPaiseRoundedRupee(view.getBigInt64(base + 24, true)),
      periodicDueOutflow: fromPaiseRoundedRupee(view.getBigInt64(base + 32, true)),
      runningReserveBalance: fromPaiseRoundedRupee(view.getBigInt64(base + 40, true)),
    });
  }
  return out;
}

export interface DecodedItemSnapshot {
  effectiveOccurrence: number;
  monthlyReserve: number;
  expectedReserveSaved: number;
  monthsUntilDue: number;
  isDueThisMonth: boolean;
}

export function decodeItemSnapshots(
  bytes: Uint8Array,
  itemCount: number,
): DecodedItemSnapshot[] {
  const expected = itemCount * ITEM_SNAPSHOT_STRIDE;
  if (bytes.byteLength < expected) {
    throw new Error(`ItemSnapshotOut too short: ${bytes.byteLength} < ${expected}`);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: DecodedItemSnapshot[] = [];

  for (let i = 0; i < itemCount; i++) {
    const base = i * ITEM_SNAPSHOT_STRIDE;
    out.push({
      effectiveOccurrence: fromPaiseRoundedRupee(view.getBigInt64(base + 0, true)),
      monthlyReserve: fromPaiseRoundedRupee(view.getBigInt64(base + 8, true)),
      expectedReserveSaved: fromPaiseRoundedRupee(view.getBigInt64(base + 16, true)),
      monthsUntilDue: view.getInt32(base + 24, true),
      isDueThisMonth: view.getUint8(base + 28) === 1,
    });
  }
  return out;
}

// ── Context Helper (Preserves householdId!) ──────────────────────────────────

export interface SmartBudgetWasmEnvelope {
  householdId: string;
  budgetId: string;
  incomes: Uint8Array;
  items: Uint8Array;
  incomeCount: number;
  itemCount: number;
}

export function packBudgetForWasm(budget: Budget): SmartBudgetWasmEnvelope {
  const sources = budget.smartIncomeSources ?? [];
  // Exclude INVESTMENT wealth goals from mandatory-bill Wasm stress lab
  const items = (budget.smartItems ?? []).filter((i) => i.bucket !== 'INVESTMENT');
  return {
    householdId: budget.householdId,
    budgetId: budget.id,
    incomes: encodeIncomeSources(sources),
    items: encodeBudgetItems(items),
    incomeCount: sources.length,
    itemCount: items.length,
  };
}
