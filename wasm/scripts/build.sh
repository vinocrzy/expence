#!/usr/bin/env bash
set -euo pipefail

export PATH="$HOME/.blood/bin:$PATH"
ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
OUT_DIR="$ROOT_DIR/../frontend/public/wasm"
mkdir -p "$OUT_DIR"

echo "==> Checking & testing Blood smart_budget..."
cd "$ROOT_DIR/smart-budget"
blood check
blood test --engine vm

echo "==> Building smart_budget.wasm (wasm32-unknown-unknown)..."
blood build smart_budget \
  --target wasm32-unknown-unknown \
  --emit cdylib \
  --release \
  -o "$OUT_DIR/smart_budget.wasm"

ls -lh "$OUT_DIR/smart_budget.wasm"
gzip -c "$OUT_DIR/smart_budget.wasm" | wc -c | awk '{printf "    gzipped: %.2f KB\n", $1/1024}'
