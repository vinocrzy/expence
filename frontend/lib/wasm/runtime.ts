/**
 * runtime.ts
 *
 * Shared Blood WebAssembly linear-memory helpers for PocketTogether.
 * Every Blood module built with `--target wasm32-unknown-unknown --emit cdylib`
 * exports: `memory`, `__wasm_call_ctors` (optional), `blood_alloc`, `blood_free`.
 */

export interface BloodWasmBaseExports {
  memory: WebAssembly.Memory;
  __wasm_call_ctors?: () => void;
  blood_alloc: (size: number, align: number) => number;
  blood_free: (ptr: number, size: number) => void;
}

export function instantiateBloodWasm<T extends BloodWasmBaseExports>(
  bytes: BufferSource,
  imports: WebAssembly.Imports = {},
): T {
  const mod = new WebAssembly.Module(bytes);
  const instance = new WebAssembly.Instance(mod, imports);
  const exports = instance.exports as unknown as T;
  if (typeof exports.__wasm_call_ctors === 'function') {
    exports.__wasm_call_ctors();
  }
  return exports;
}

export function createLazyWasmLoader<T extends BloodWasmBaseExports>(defaultUrl: string) {
  let cached: T | null = null;
  let pending: Promise<T | null> | null = null;

  return {
    async load(url: string = defaultUrl): Promise<T | null> {
      if (cached) return cached;
      if (typeof window === 'undefined' || typeof WebAssembly === 'undefined') {
        return null;
      }
      if (!pending) {
        pending = (async () => {
          try {
            const res = await fetch(url);
            if (!res.ok) return null;
            const exports = instantiateBloodWasm<T>(await res.arrayBuffer());
            cached = exports;
            return exports;
          } catch {
            return null;
          }
        })();
      }
      return pending;
    },
    get(): T | null {
      return cached;
    },
    set(instance: T | null): void {
      cached = instance;
      pending = null;
    },
  };
}

export function withWasmAlloc<T>(
  wasm: BloodWasmBaseExports,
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

export function writeWasmBytes(
  wasm: BloodWasmBaseExports,
  ptr: number,
  data: Uint8Array,
): void {
  if (data.byteLength === 0) return;
  new Uint8Array(wasm.memory.buffer).set(data, ptr);
}

export function readWasmBytesCopy(
  wasm: BloodWasmBaseExports,
  ptr: number,
  len: number,
): Uint8Array {
  if (len === 0) return new Uint8Array(0);
  return new Uint8Array(wasm.memory.buffer).slice(ptr, ptr + len);
}

export const toPaise = (value: number | undefined | null): bigint => {
  const n = Number(value);
  if (!Number.isFinite(n)) return BigInt(0);
  return BigInt(Math.round(n * 100));
};

export const fromPaise = (paise: bigint): number => Number(paise) / 100;

export const fromPaiseRound2 = (paise: bigint): number =>
  Math.round(Number(paise)) / 100;
