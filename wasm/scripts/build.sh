#!/usr/bin/env bash
set -euo pipefail

export PATH="$HOME/.blood/bin:$PATH"
ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
OUT_DIR="$ROOT_DIR/../frontend/public/wasm"
mkdir -p "$OUT_DIR"

build_module() {
  local dir="$1"
  local pkg="$2"
  echo ""
  echo "==> Checking & testing Blood $pkg..."
  cd "$ROOT_DIR/$dir"
  blood check
  blood test --engine vm

  echo "==> Building $pkg.wasm (wasm32-unknown-unknown)..."
  blood build "$pkg" \
    --target wasm32-unknown-unknown \
    --emit cdylib \
    --release \
    -o "$OUT_DIR/$pkg.wasm"

  ls -lh "$OUT_DIR/$pkg.wasm"
  gzip -c "$OUT_DIR/$pkg.wasm" | wc -c | awk '{printf "    gzipped: %.2f KB\n", $1/1024}'
}

build_module "smart-budget" "smart_budget"
build_module "pantry" "pantry"
