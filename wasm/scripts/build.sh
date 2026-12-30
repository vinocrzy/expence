#!/usr/bin/env bash
set -euo pipefail

export PATH="$HOME/.blood/bin:$PATH"
ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
OUT_DIR="$ROOT_DIR/../frontend/public/wasm"
mkdir -p "$OUT_DIR"

TARGET="${1:-all}"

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

run_if_selected() {
  local dir="$1"
  local pkg="$2"
  if [[ "$TARGET" == "all" || "$TARGET" == "$dir" || "$TARGET" == "$pkg" ]]; then
    if [[ -d "$ROOT_DIR/$dir" ]]; then
      build_module "$dir" "$pkg"
    fi
  fi
}

run_if_selected "smart-budget" "smart_budget"
run_if_selected "pantry" "pantry"
run_if_selected "reports" "reports"
run_if_selected "analytics" "analytics"
run_if_selected "holdings" "holdings"
run_if_selected "loans" "loans"
run_if_selected "smart-add" "smart_add"
