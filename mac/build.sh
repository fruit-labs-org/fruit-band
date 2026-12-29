#!/bin/sh
# Builds "mac/build/Fruit Band.app". `./build.sh install` also puts it in /Applications.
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
node art.mjs "$APP/Contents/Resources/art" & c=$!
if [ ! -f build/AppIcon.icns ] || [ icon.svg -nt build/AppIcon.icns ]; then
    clang -fobjc-arc icon.m -framework AppKit -o build/icon
    build/icon icon.svg build/AppIcon.iconset
    iconutil -c icns build/AppIcon.iconset -o build/AppIcon.icns
fi
wait $a; wait $b; wait $c

clang -O2 -fobjc-arc -mmacosx-version-min=15.0 -Wno-deprecated-declarations -Ibuild shell.m build/libapp.a build/libengine.a \
    -framework AppKit -framework AVFoundation -framework AudioToolbox -framework CoreAudio -framework CoreMIDI \
    -framework CoreText -framework QuartzCore -framework UniformTypeIdentifiers -o "$APP/Contents/MacOS/Fruit Band"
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
