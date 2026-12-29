#!/bin/sh
# Builds "mac/build/Fruit Band.app" for Apple silicon and Intel. `install` also puts it in /Applications, `quick` leaves Intel out.
set -e
cd "$(dirname "$0")"
BLOOD="$HOME/.blood/bin/blood"
APP="build/Fruit Band.app"
mkdir -p build
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"

# Two Blood libraries: the sound engine and the app. Each has its own runtime prefix, so they can live in one program.
(cd .. && "$BLOOD" build swara --emit staticlib --rt-prefix swe --emit-header mac/build/engine.h -o mac/build/libengine.a) & a=$!
"$BLOOD" build swara_mac --emit staticlib --rt-prefix swa --emit-header build/app.h -o build/libapp.a & b=$!
# The same two for Intel. The build "fails" on purpose after it has made the object file, see one-object.sh.
intel() {
    rm -f "$PWD/build/$4.o"
    (cd "$1"; ONE="$HERE/build/$4.o" PATH="$HERE/build/wrap:$PATH" "$BLOOD" build "$2" --emit cdylib --rt-prefix "$3" --target macos-x64 -o "$HERE/build/$4.dylib" >"$HERE/build/$4.log" 2>&1) || true
    [ -f "$HERE/build/$4.o" ] || { cat "$HERE/build/$4.log"; return 1; }
}
HERE=$PWD
if [ "$1" != quick ]; then
    mkdir -p build/wrap; cp one-object.sh build/wrap/clang
    intel .. swara swe engine-intel & d=$!
    intel . swara_mac swa app-intel & e=$!
fi
node art.mjs "$APP/Contents/Resources/art" & c=$!
if [ ! -f build/AppIcon.icns ] || [ icon.svg -nt build/AppIcon.icns ]; then
    clang -fobjc-arc icon.m -framework AppKit -o build/icon
    build/icon icon.svg build/AppIcon.iconset
    iconutil -c icns build/AppIcon.iconset -o build/AppIcon.icns
fi
wait $a; wait $b; wait $c; [ "$1" = quick ] || { wait $d; wait $e; }

# program ARCH OBJECTS...
program() {
    arch=$1; shift
    clang -arch "$arch" -O2 -fobjc-arc -mmacosx-version-min=15.0 -Wno-deprecated-declarations -Ibuild shell.m "$@" \
        -framework AppKit -framework AVFoundation -framework AudioToolbox -framework CoreAudio -framework CoreMIDI \
        -framework CoreText -framework QuartzCore -framework UniformTypeIdentifiers -o "build/program-$arch"
}
program arm64 build/libapp.a build/libengine.a
if [ "$1" = quick ]; then cp build/program-arm64 "$APP/Contents/MacOS/Fruit Band"; else
    program x86_64 build/app-intel.o build/engine-intel.o
    lipo -create build/program-arm64 build/program-x86_64 -output "$APP/Contents/MacOS/Fruit Band"
fi
cp Info.plist "$APP/Contents/"
# The recordings, when they have been built (node bank/fetch.mjs && node bank/build.mjs).
if [ -f bank/out/bank.i16 ]; then cp -c bank/out/bank.i16 bank/out/zones.bin "$APP/Contents/Resources/"; fi
cp build/AppIcon.icns "$APP/Contents/Resources/"
codesign --force --sign - "$APP"
codesign --verify --strict "$APP"
echo "$APP $(du -sh "$APP" | cut -f1)"
if [ "$1" = install ]; then
    rm -rf "/Applications/Fruit Band.app"
    cp -R "$APP" /Applications/
    echo "installed in /Applications"
fi
