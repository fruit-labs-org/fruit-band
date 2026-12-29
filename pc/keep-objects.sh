#!/bin/sh
# Stands in for clang in a Windows build of Blood on another system: compiles as usual, and keeps the object files of the last step, which is linked elsewhere.
for a in "$@"; do case "$a" in @*.rsp) tr ' ' '\n' < "${a#@}" | tr -d '"' | while read -r f; do case "$f" in *.o|*.obj|*.res|*.def) [ -f "$f" ] && cp "$f" "$KEEP/";; esac; done; cp "${a#@}" "$KEEP/link.txt"; exit 1;; esac; done
exec "${BLOOD_LLVM_BIN:-/opt/homebrew/opt/llvm@22/bin}/clang" "$@"
