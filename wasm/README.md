# Blood + WebAssembly Modules (`wasm/`)

Experimental Blood WebAssembly sidecar engines for PocketTogether.
Kept separate from `frontend/` so Next.js 16 (Webpack), `@serwist/next`, Docker, and Netlify never require the Blood compiler at deploy time.

## Layout

- `smart-budget/` — Pure numeric & forecasting kernel (first PoC)
- `pantry/` — Phase 2 (freshness/unit-price insights, then UTF-8 grocery parser)
- `scripts/` — Build helper scripts copying compiled `.wasm` files into `frontend/public/wasm/`

## Toolchain Setup (WSL2 / Ubuntu 24.04)

```bash
sudo apt update && sudo apt install -y clang lld
curl -fsSL https://blood-lang.org/install.sh | sh
export PATH="$HOME/.blood/bin:$PATH"

blood --version
wasm-ld --version
```

## Design Rules

- **Keep `householdId` untouched** on the TypeScript/PouchDB side.
- Use fixed-width little-endian structs (`i64` paise, `i32` month indices, `u8` enums).
- Every Wasm module has a TypeScript fallback in `frontend/lib/wasm/` and shadow-mode Vitest parity tests against the existing pure TS engines.
