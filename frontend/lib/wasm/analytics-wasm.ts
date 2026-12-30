/**
 * analytics-wasm.ts
 *
 * Thin Blood Wasm adapter for heavy numeric analytics kernels (`analytics.wasm`):
 * trailing moving average, day-of-week heatmap, outlier anomaly detection,
 * delta basis points, and financial health score.
 */

import {
  createLazyWasmLoader,
  fromPaise,
  readWasmBytesCopy,
  toPaise,
  withWasmAlloc,
  writeWasmBytes,
  type BloodWasmBaseExports,
} from './runtime';

export interface AnalyticsWasmExports extends BloodWasmBaseExports {
  an_delta_bps: (currentPaise: bigint, previousPaise: bigint) => bigint;
  an_moving_average: (
    valuesPtr: number,
    valuesLen: number,
    window: number,
    outPtr: number,
    outLen: number,
  ) => number;
  an_dow_heatmap: (entriesPtr: number, entriesLen: number, outPtr: number, outLen: number) => number;
  an_detect_anomalies: (
    amountsPtr: number,
    amountsLen: number,
    zTenths: number,
    statsPtr: number,
    statsLen: number,
    outIdxPtr: number,
    outIdxLen: number,
  ) => number;
  an_health_score: (savingsBps: bigint, fixedRatioBps: bigint, budgetAdherenceBps: bigint) => number;
}

const loader = createLazyWasmLoader<AnalyticsWasmExports>('/wasm/analytics.wasm');
export const loadAnalyticsWasm = loader.load;
export const getAnalyticsWasm = loader.get;

export function movingAverageWasm(
  values: number[],
  window: number,
  wasm: AnalyticsWasmExports,
): number[] {
  const buf = new ArrayBuffer(values.length * 8);
  const dv = new DataView(buf);
  values.forEach((v, i) => dv.setBigInt64(i * 8, toPaise(v), true));
  const bytes = new Uint8Array(buf);

  return withWasmAlloc(wasm, bytes.byteLength, (inPtr) =>
    withWasmAlloc(wasm, bytes.byteLength, (outPtr) => {
      writeWasmBytes(wasm, inPtr, bytes);
      const count = wasm.an_moving_average(inPtr, bytes.byteLength, window, outPtr, bytes.byteLength);
      if (count < 0) throw new Error(`an_moving_average failed: ${count}`);
      const out = readWasmBytesCopy(wasm, outPtr, count * 8);
      const odv = new DataView(out.buffer, out.byteOffset, out.byteLength);
      return Array.from({ length: count }, (_, i) => fromPaise(odv.getBigInt64(i * 8, true)));
    }),
  );
}

export function detectAnomaliesWasm(
  amounts: number[],
  zScore: number = 2.0,
  wasm: AnalyticsWasmExports,
): { mean: number; stddev: number; outlierIndices: number[] } {
  const buf = new ArrayBuffer(amounts.length * 8);
  const dv = new DataView(buf);
  amounts.forEach((a, i) => dv.setBigInt64(i * 8, toPaise(a), true));
  const bytes = new Uint8Array(buf);
  const maxOutBytes = Math.max(4, amounts.length * 4);

  return withWasmAlloc(wasm, bytes.byteLength, (inPtr) =>
    withWasmAlloc(wasm, 16, (statsPtr) =>
      withWasmAlloc(wasm, maxOutBytes, (idxPtr) => {
        writeWasmBytes(wasm, inPtr, bytes);
        const found = wasm.an_detect_anomalies(
          inPtr,
          bytes.byteLength,
          Math.max(1, Math.round(zScore * 10)),
          statsPtr,
          16,
          idxPtr,
          maxOutBytes,
        );
        if (found < 0) throw new Error(`an_detect_anomalies failed: ${found}`);
        const statsBytes = readWasmBytesCopy(wasm, statsPtr, 16);
        const sdv = new DataView(statsBytes.buffer, statsBytes.byteOffset, statsBytes.byteLength);
        const idxCount = Math.min(found, amounts.length);
        const idxBytes = readWasmBytesCopy(wasm, idxPtr, idxCount * 4);
        const idv = new DataView(idxBytes.buffer, idxBytes.byteOffset, idxBytes.byteLength);
        return {
          mean: fromPaise(sdv.getBigInt64(0, true)),
          stddev: fromPaise(sdv.getBigInt64(8, true)),
          outlierIndices: Array.from({ length: idxCount }, (_, i) => idv.getInt32(i * 4, true)),
        };
      }),
    ),
  );
}
