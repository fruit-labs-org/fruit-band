// The only place with addresses. Nothing is published yet: confirm all three before the first deploy.
export const REPO = 'https://github.com/fruit-labs-org/fruit-band'
export const SITE = 'https://band.fruitlabs.online'
export const VERSION = '0.2.0'
// [key, name, needs, [[button, file in release/]...], the first start]
export const GET = [
  ['mac', 'Mac', 'Apple silicon or Intel, macOS 15 or newer', [['Download for Mac', `Fruit-Band-${VERSION}-mac.zip`]], 'Open the zip and move Fruit Band to Applications. Apple has not notarised it yet, so your Mac asks you once: go to System Settings, Privacy & Security, and press Open Anyway.'],
  ['windows', 'Windows', 'Windows 10 or 11, 64-bit', [['Download for Windows', `Fruit-Band-${VERSION}-windows-setup.exe`]], 'Open the setup. It is not signed yet, so Windows may stop it once: press More info, then Run anyway. It needs no administrator.'],
  ['linux', 'Linux', 'Ubuntu 22.04, Debian 12 or newer, 64-bit', [['Download .deb', `fruit-band_${VERSION}_amd64.deb`], ['Other Linux, .tar.gz', `Fruit-Band-${VERSION}-linux-x64.tar.gz`]], 'Open the .deb with your software app. From the .tar.gz, run ./install.sh. It installs for you only.'],
]
export const FILE = f => `${REPO}/releases/download/v${VERSION}/${f}`
