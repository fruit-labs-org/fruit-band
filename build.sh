#!/bin/sh
# Compiles the Blood engine to WebAssembly.
set -e
cd "$(dirname "$0")"
export BLOOD_CC="${BLOOD_CC:-/opt/homebrew/opt/llvm@22/bin/clang}"
export BLOOD_WASM_LD="${BLOOD_WASM_LD:-/opt/homebrew/opt/lld@22/bin/wasm-ld}"
"$HOME/.blood/bin/blood" build swara --target wasm32-unknown-unknown --emit cdylib -o web/swara.wasm
ls -l web/swara.wasm | awk '{print $5 " bytes"}'
