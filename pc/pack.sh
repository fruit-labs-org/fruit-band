#!/bin/sh
# Makes the installers from pc/build/out into release/: Windows setup, Linux .deb and .tar.gz. Needs makensis and llvm-ar.
set -e
cd "$(dirname "$0")"
V=0.2.0; O=${OUT:-$PWD/build/out}; R=${RELEASE:-$PWD/../release}; T=$(mktemp -d); AR=${BLOOD_LLVM_BIN:-/opt/homebrew/opt/llvm@22/bin}/llvm-ar
[ -f "$O/data/bank.i16" ] || { echo "the recordings are missing in $O/data"; exit 1; }
mkdir -p "$R" "$T/deb/opt/fruit-band" "$T/deb/usr/bin" "$T/deb/usr/share/applications" "$T/deb/usr/share/icons/hicolor/256x256/apps" "$T/tar/fruit-band"
export COPYFILE_DISABLE=1; TAR="tar --no-xattrs --no-mac-metadata --uid 0 --gid 0 --uname root --gname root"
desktop() { printf '[Desktop Entry]\nType=Application\nName=Fruit Band\nComment=Play, sing, record and mix music\nExec=%s %%F\nIcon=%s\nCategories=AudioVideo;Audio;Music;Sequencer;Midi;\nMimeType=audio/midi;audio/x-midi;\nStartupWMClass=online.fruitlabs.band\n' "$1" "$2"; }
# Linux
for d in "$T/deb/opt/fruit-band" "$T/tar/fruit-band"; do cp "$O/linux/fruit-band" "$d/"; cp -cR "$O/data" "$d/"; chmod 755 "$d/fruit-band"; done
ln -s /opt/fruit-band/fruit-band "$T/deb/usr/bin/fruit-band"; cp build/i256.png "$T/deb/usr/share/icons/hicolor/256x256/apps/online.fruitlabs.band.png"
desktop /opt/fruit-band/fruit-band online.fruitlabs.band > "$T/deb/usr/share/applications/online.fruitlabs.band.desktop"
mkdir "$T/control"; printf 'Package: fruit-band\nVersion: %s\nArchitecture: amd64\nMaintainer: Fruit Labs <noreply@fruitlabs.online>\nInstalled-Size: %s\nDepends: libc6 (>= 2.35), libgl1, libasound2 | libasound2t64\nRecommends: ffmpeg, pipewire-pulse | pulseaudio\nSection: sound\nPriority: optional\nHomepage: https://band.fruitlabs.online\nDescription: Music studio with 70 instruments from around the world\n Play with letters or a MIDI keyboard, record your voice, arrange, mix and share.\n' $V "$(du -sk "$T/deb" | cut -f1)" > "$T/control/control"
printf '2.0\n' > "$T/debian-binary"; (cd "$T/control"; $TAR -czf ../control.tar.gz ./control); (cd "$T/deb"; $TAR -czf ../data.tar.gz ./opt ./usr)
rm -f "$R/fruit-band_${V}_amd64.deb"; (cd "$T"; "$AR" --format=gnu rcS "$R/fruit-band_${V}_amd64.deb" debian-binary control.tar.gz data.tar.gz)
cp build/i256.png "$T/tar/fruit-band/icon.png"; cat > "$T/tar/fruit-band/install.sh" <<'I'
#!/bin/sh
# Installs Fruit Band for this user only. Remove it with: ./install.sh remove
D=${XDG_DATA_HOME:-$HOME/.local/share}; A=$D/fruit-band-app
if [ "$1" = remove ]; then rm -rf "$A" "$D/applications/online.fruitlabs.band.desktop" "$HOME/.local/bin/fruit-band"; echo "Fruit Band is removed. Your songs are kept."; exit; fi
set -e; cd "$(dirname "$0")"; rm -rf "$A"; mkdir -p "$A" "$D/applications" "$HOME/.local/bin"; cp -R fruit-band data icon.png install.sh "$A/"; ln -sf "$A/fruit-band" "$HOME/.local/bin/fruit-band"
sed "s#@A@#$A#g" fruit-band.desktop > "$D/applications/online.fruitlabs.band.desktop"; echo "Fruit Band is installed. Find it in your applications."
I
chmod 755 "$T/tar/fruit-band/install.sh"; desktop '"@A@/fruit-band"' '@A@/icon.png' > "$T/tar/fruit-band/fruit-band.desktop"
(cd "$T/tar"; $TAR -czf "$R/Fruit-Band-$V-linux-x64.tar.gz" fruit-band)
# Windows
makensis -V2 -DVERSION=$V -DFROM="$O" -DICON="$PWD/fruit-band.ico" -DOUT="$R/Fruit-Band-$V-windows-setup.exe" setup.nsi
rm -rf "$T"; ls -la "$R"
