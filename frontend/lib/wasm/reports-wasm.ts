/**
 * reports-wasm.ts
 *
 * Thin Blood Wasm adapter for report aggregation & RFC 4180 CSV escaping.
 * Preserves `householdId` on every caller context object.
 */

import type { Transaction } from '../db-types';
import {
  createLazyWasmLoader,
  fromPaiseRound2,
  readWasmBytesCopy,
  toPaise,
  withWasmAlloc,
  writeWasmBytes,
  type BloodWasmBaseExports,
} from './runtime';

export interface ReportsWasmExports extends BloodWasmBaseExports {
  rp_aggregate_summary: (rowsPtr: number, rowsLen: number, outPtr: number, outLen: number) => number;
  rp_group_by_month: (rowsPtr: number, rowsLen: number, outPtr: number, outLen: number) => number;
  rp_group_by_category: (
    rowsPtr: number,
    rowsLen: number,
    filterType: number,
    outPtr: number,
    outLen: number,
  ) => number;
  rp_escape_csv_cell: (inPtr: number, inLen: number, outPtr: number, outLen: number) => number;
}

const loader = createLazyWasmLoader<ReportsWasmExports>('/wasm/reports.wasm');
export const loadReportsWasm = loader.load;
export const getReportsWasm = loader.get;

export const REPORT_TX_STRIDE = 24;
export const REPORT_SUMMARY_BYTES = 80;
export const REPORT_MONTH_STRIDE = 48;
export const REPORT_CAT_STRIDE = 24;

export const TX_TYPE_CODE: Record<string, number> = {
  INCOME: 0,
  EXPENSE: 1,
  INVESTMENT: 2,
  DEBT: 3,
  TRANSFER: 4,
};

export function encodeReportRows(
  transactions: Transaction[],
  unaccountableCategoryIds: Set<string>,
): { bytes: Uint8Array; categoryIds: string[] } {
  const catToIdx = new Map<string, number>();
  const categoryIds: string[] = [];
  const getCatIdx = (id?: string) => {
    const key = id || 'uncategorized';
    const existing = catToIdx.get(key);
    if (existing !== undefined) return existing;
    const idx = categoryIds.length;
    categoryIds.push(key);
    catToIdx.set(key, idx);
    return idx;
  };

  const flat: Array<{
    amount: number;
    monthIdx: number;
    dayNum: number;
    catIdx: number;
    typeCode: number;
    unacc: number;
  }> = [];

  for (const t of transactions) {
    const d = new Date(t.date);
    const monthIdx = Number.isNaN(d.getTime()) ? 0 : d.getFullYear() * 12 + d.getMonth();
    const dayNum = Number.isNaN(d.getTime()) ? 0 : Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000);
    const typeCode = TX_TYPE_CODE[t.type] ?? 1;

    if (t.isSplit && t.splits && t.splits.length > 0) {
      for (const s of t.splits) {
        flat.push({
          amount: s.amount,
          monthIdx,
          dayNum,
          catIdx: getCatIdx(s.categoryId),
          typeCode,
          unacc: s.categoryId && unaccountableCategoryIds.has(s.categoryId) ? 1 : 0,
        });
      }
    } else {
      flat.push({
        amount: t.amount,
        monthIdx,
        dayNum,
        catIdx: getCatIdx(t.categoryId),
        typeCode,
        unacc: t.categoryId && unaccountableCategoryIds.has(t.categoryId) ? 1 : 0,
      });
    }
  }

  const buf = new ArrayBuffer(flat.length * REPORT_TX_STRIDE);
  const dv = new DataView(buf);
  flat.forEach((r, i) => {
    const b = i * REPORT_TX_STRIDE;
    dv.setBigInt64(b + 0, toPaise(r.amount), true);
    dv.setInt32(b + 8, r.monthIdx, true);
    dv.setInt32(b + 12, r.dayNum, true);
    dv.setInt32(b + 16, r.catIdx, true);
    dv.setUint8(b + 20, r.typeCode);
    dv.setUint8(b + 21, r.unacc);
  });

  return { bytes: new Uint8Array(buf), categoryIds };
}

export interface ReportsSummaryWasmResult {
  totalIncome: number;
  totalExpense: number;
  totalInvestment: number;
  totalDebt: number;
  netCashFlow: number;
  netAfterAllocations: number;
  savingsRatePct: number;
  includedCount: number;
  excludedCount: number;
  expenseCount: number;
}

export function aggregateReportSummaryWasm(
  householdId: string,
  transactions: Transaction[],
  unaccountableCategoryIds: Set<string>,
  wasm: ReportsWasmExports,
): { householdId: string; summary: ReportsSummaryWasmResult } {
  const { bytes } = encodeReportRows(transactions, unaccountableCategoryIds);
  return withWasmAlloc(wasm, bytes.byteLength, (rPtr) =>
    withWasmAlloc(wasm, REPORT_SUMMARY_BYTES, (outPtr) => {
      writeWasmBytes(wasm, rPtr, bytes);
      const rc = wasm.rp_aggregate_summary(rPtr, bytes.byteLength, outPtr, REPORT_SUMMARY_BYTES);
      if (rc !== 0) throw new Error(`rp_aggregate_summary failed: ${rc}`);
      const out = readWasmBytesCopy(wasm, outPtr, REPORT_SUMMARY_BYTES);
      const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
      return {
        householdId,
        summary: {
          totalIncome: fromPaiseRound2(dv.getBigInt64(0, true)),
          totalExpense: fromPaiseRound2(dv.getBigInt64(8, true)),
          totalInvestment: fromPaiseRound2(dv.getBigInt64(16, true)),
          totalDebt: fromPaiseRound2(dv.getBigInt64(24, true)),
          netCashFlow: fromPaiseRound2(dv.getBigInt64(32, true)),
          netAfterAllocations: fromPaiseRound2(dv.getBigInt64(40, true)),
          savingsRatePct: Number(dv.getBigInt64(48, true)) / 100,
          includedCount: Number(dv.getBigInt64(56, true)),
          excludedCount: Number(dv.getBigInt64(64, true)),
          expenseCount: Number(dv.getBigInt64(72, true)),
        },
      };
    }),
  );
}
