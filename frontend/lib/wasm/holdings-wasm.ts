/**
 * holdings-wasm.ts
 *
 * Thin Blood Wasm adapter for Indian equity delivery charges and FIFO tax-lot
 * accounting (`holdings.wasm`, IT Act Sec. 45(2A)).
 * `householdId` stays untouched on the caller side.
 */

import type { Exchange, StockTransaction, TransactionType } from '../portfolio/types';
import {
  createLazyWasmLoader,
  fromPaise,
  readWasmBytesCopy,
  withWasmAlloc,
  writeWasmBytes,
  type BloodWasmBaseExports,
} from './runtime';

export interface HoldingsWasmExports extends BloodWasmBaseExports {
  hl_indian_delivery_charges: (
    txType: number,
    exchange: number,
    quantity: number,
    price: number,
    brokerageRatePct: number,
    brokerageCap: number,
    dpCharge: number,
    isEtf: number,
    outPtr: number,
    outLen: number,
  ) => number;
  hl_compute_fifo_symbol: (
    txsPtr: number,
    txsLen: number,
    asOfDay: number,
    outPtr: number,
    outLen: number,
  ) => number;
}

const loader = createLazyWasmLoader<HoldingsWasmExports>('/wasm/holdings.wasm');
export const loadHoldingsWasm = loader.load;
export const getHoldingsWasm = loader.get;

const STOCK_TX_CODE: Record<TransactionType, number> = {
  BUY: 0,
  RIGHTS: 1,
  BONUS: 2,
  SPLIT: 3,
  DIVIDEND: 4,
  SELL: 5,
};

const EXCHANGE_CODE: Record<Exchange, number> = {
  NSE: 0,
  BSE: 1,
};

const STOCK_TX_STRIDE = 32;
const HOLDINGS_OUT_BYTES = 80;
const CHARGES_OUT_BYTES = 64;

const toDayNum = (dateStr: string): number => {
  const d = dateStr.slice(0, 10);
  const ms = Date.parse(`${d}T00:00:00Z`);
  return Number.isNaN(ms) ? 0 : Math.floor(ms / 86_400_000);
};

export interface HoldingsFifoSummaryWasm {
  openQty: number;
  avgBuyPrice: number;
  openCost: number;
  realisedPnL: number;
  realisedPnLNet: number;
  totalCharges: number;
  dividendsReceived: number;
  stcgQty: number;
  ltcgQty: number;
  openLotCount: number;
}

export function computeIndianChargesWasm(
  type: TransactionType,
  exchange: Exchange,
  quantity: number,
  price: number,
  wasm: HoldingsWasmExports,
  options: { brokerageRatePercent?: number; brokerageCap?: number; dpCharge?: number; isEtf?: boolean } = {},
) {
  return withWasmAlloc(wasm, CHARGES_OUT_BYTES, (outPtr) => {
    const rc = wasm.hl_indian_delivery_charges(
      STOCK_TX_CODE[type] ?? 0,
      EXCHANGE_CODE[exchange] ?? 0,
      quantity,
      price,
      options.brokerageRatePercent ?? 0,
      options.brokerageCap ?? -1,
      options.dpCharge ?? 15.93,
      options.isEtf ? 1 : 0,
      outPtr,
      CHARGES_OUT_BYTES,
    );
    if (rc !== 0) throw new Error(`hl_indian_delivery_charges failed: ${rc}`);
    const out = readWasmBytesCopy(wasm, outPtr, CHARGES_OUT_BYTES);
    const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
    return {
      brokerage: fromPaise(dv.getBigInt64(0, true)),
      stt: fromPaise(dv.getBigInt64(8, true)),
      exchangeTxnCharge: fromPaise(dv.getBigInt64(16, true)),
      sebiCharge: fromPaise(dv.getBigInt64(24, true)),
      stampDuty: fromPaise(dv.getBigInt64(32, true)),
      gst: fromPaise(dv.getBigInt64(40, true)),
      dpCharge: fromPaise(dv.getBigInt64(48, true)),
      total: fromPaise(dv.getBigInt64(56, true)),
    };
  });
}

export function computeFifoSymbolWasm(
  txs: StockTransaction[],
  asOfDate: string,
  wasm: HoldingsWasmExports,
): HoldingsFifoSummaryWasm {
  const buf = new ArrayBuffer(txs.length * STOCK_TX_STRIDE);
  const dv = new DataView(buf);
  txs.forEach((tx, i) => {
    const b = i * STOCK_TX_STRIDE;
    dv.setInt32(b + 0, toDayNum(tx.date), true);
    dv.setUint8(b + 4, STOCK_TX_CODE[tx.type] ?? 0);
    dv.setUint8(b + 5, EXCHANGE_CODE[tx.exchange] ?? 0);
    dv.setFloat64(b + 8, tx.quantity, true);
    dv.setFloat64(b + 16, tx.price, true);
    dv.setFloat64(b + 24, tx.charges ?? 0, true);
  });
  const bytes = new Uint8Array(buf);

  return withWasmAlloc(wasm, bytes.byteLength, (inPtr) =>
    withWasmAlloc(wasm, HOLDINGS_OUT_BYTES, (outPtr) => {
      writeWasmBytes(wasm, inPtr, bytes);
      const rc = wasm.hl_compute_fifo_symbol(
        inPtr,
        bytes.byteLength,
        toDayNum(asOfDate),
        outPtr,
        HOLDINGS_OUT_BYTES,
      );
      if (rc !== 0) throw new Error(`hl_compute_fifo_symbol failed: ${rc}`);
      const out = readWasmBytesCopy(wasm, outPtr, HOLDINGS_OUT_BYTES);
      const odv = new DataView(out.buffer, out.byteOffset, out.byteLength);
      return {
        openQty: Number(odv.getBigInt64(0, true)) / 1000,
        avgBuyPrice: fromPaise(odv.getBigInt64(8, true)),
        openCost: fromPaise(odv.getBigInt64(16, true)),
        realisedPnL: fromPaise(odv.getBigInt64(24, true)),
        realisedPnLNet: fromPaise(odv.getBigInt64(32, true)),
        totalCharges: fromPaise(odv.getBigInt64(40, true)),
        dividendsReceived: fromPaise(odv.getBigInt64(48, true)),
        stcgQty: Number(odv.getBigInt64(56, true)) / 1000,
        ltcgQty: Number(odv.getBigInt64(64, true)) / 1000,
        openLotCount: Number(odv.getBigInt64(72, true)),
      };
    }),
  );
}
