#!/bin/sh
# Builds Fruit Band for Windows and Linux into pc/build/out. Blood compiles here; Docker links it.
# DOCKER="docker --context NAME" uses another computer's Docker.
set -e
cd "$(dirname "$0")"
P=$PWD/build; B=~/.blood/bin/blood; export BLOOD_LLVM_BIN=${BLOOD_LLVM_BIN:-/opt/homebrew/opt/llvm@22/bin}
mkdir -p "$P/wrap" "$P/linux" "$P/data/art"; cp keep-objects.sh "$P/wrap/clang"
[ -f "../mac/build/Fruit Band.app/Contents/Resources/bank.i16" ] || { echo "run mac/build.sh first: it makes the recordings and pictures"; exit 1; }
clang -fobjc-arc art.m -framework AppKit -o "$P/art"
"$P/art" "../mac/build/Fruit Band.app/Contents/Resources/art" "$P/data/art" 256; "$P/art" ../mac/icon.svg "$P/data/logo.png" 256
# half FOLDER PACKAGE PREFIX NAME
half() {
    rm -rf "$P/win/$4"; mkdir -p "$P/win/$4"
    (cd "$1"; $B build "$2" --emit staticlib --rt-prefix "$3" --emit-header "$P/$4.h" --target linux-x64 -o "$P/linux/lib$4.a" >"$P/$4-linux.log" 2>&1) || { cat "$P/$4-linux.log"; return 1; }
    # The last step of a Windows build always "fails" here: keep-objects.sh takes its files and Docker links them.
    (cd "$1"; KEEP="$P/win/$4" BLOOD_CC="$P/wrap/clang" $B build "$2" --emit cdylib --rt-prefix "$3" --target x86_64-pc-windows-msvc -o "$P/$4.dll" >"$P/$4-win.log" 2>&1) || true
    [ -f "$P/win/$4/link.txt" ] || { cat "$P/$4-win.log"; return 1; }
}
half .. swara swe engine & a=$!; half ../mac swara_mac swa app & b=$!; wait $a; wait $b
rm -rf "$P/out"
${DOCKER:-docker} build --progress plain -o "$P/out" . >"$P/docker.log" 2>&1 || { grep -E "rror|undefined" "$P/docker.log" | head -20; exit 1; }
cp -R "$P/data/." "$P/out/data/"; cp -c "../mac/build/Fruit Band.app/Contents/Resources/bank.i16" "../mac/build/Fruit Band.app/Contents/Resources/zones.bin" "$P/out/data/"; cp ../LICENSE ../CREDITS.md "$P/out/data/licences/"; ls "$P/out"
[ "$1" != pack ] || ./pack.sh
