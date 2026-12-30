/**
 * loans-wasm.ts
 *
 * Thin Blood Wasm adapter for EMI, daily interest, XIRR, and prepayment
 * impact simulation (`loans.wasm`).
 */

import type { CashFlow } from '../loan-math';
import { toDayNumber } from '../loan-math';
import {
  createLazyWasmLoader,
  fromPaise,
  readWasmBytesCopy,
  withWasmAlloc,
  writeWasmBytes,
  type BloodWasmBaseExports,
} from './runtime';

export interface LoansWasmExports extends BloodWasmBaseExports {
  ln_calculate_emi: (principal: number, annualRatePct: number, months: number) => number;
  ln_daily_interest: (balance: number, annualRatePct: number, days: number) => number;
  ln_prepayment_impact: (
    principal: number,
    annualRatePct: number,
    tenureMonths: number,
    extraMonthly: number,
    lumpSum: number,
    outPtr: number,
    outLen: number,
  ) => number;
  ln_xirr: (flowsPtr: number, flowsLen: number) => number;
}

const loader = createLazyWasmLoader<LoansWasmExports>('/wasm/loans.wasm');
export const loadLoansWasm = loader.load;
export const getLoansWasm = loader.get;

const CASHFLOW_STRIDE = 16;
const PREPAY_OUT_BYTES = 32;

export function prepaymentImpactWasm(
  principal: number,
  annualRatePct: number,
  tenureMonths: number,
  extraMonthly: number,
  lumpSum: number,
  wasm: LoansWasmExports,
) {
  return withWasmAlloc(wasm, PREPAY_OUT_BYTES, (outPtr) => {
    const rc = wasm.ln_prepayment_impact(
      principal,
      annualRatePct,
      tenureMonths,
      extraMonthly,
      lumpSum,
      outPtr,
      PREPAY_OUT_BYTES,
    );
    if (rc !== 0) throw new Error(`ln_prepayment_impact failed: ${rc}`);
    const out = readWasmBytesCopy(wasm, outPtr, PREPAY_OUT_BYTES);
    const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
    return {
      baseMonths: Number(dv.getBigInt64(0, true)),
      baseInterest: fromPaise(dv.getBigInt64(8, true)),
      newMonths: Number(dv.getBigInt64(16, true)),
      interestSaved: fromPaise(dv.getBigInt64(24, true)),
    };
  });
}

export function xirrWasm(flows: CashFlow[], wasm: LoansWasmExports): number | null {
  if (flows.length < 2) return null;
  const buf = new ArrayBuffer(flows.length * CASHFLOW_STRIDE);
  const dv = new DataView(buf);
  flows.forEach((f, i) => {
    const b = i * CASHFLOW_STRIDE;
    dv.setInt32(b, toDayNumber(f.date), true);
    dv.setFloat64(b + 8, f.amount, true);
  });
  const bytes = new Uint8Array(buf);
  return withWasmAlloc(wasm, bytes.byteLength, (ptr) => {
    writeWasmBytes(wasm, ptr, bytes);
    const res = wasm.ln_xirr(ptr, bytes.byteLength);
    return Number.isFinite(res) ? res : null;
  });
}
