# Fruit Band

A music studio for Mac, Windows and Linux. Play 70 instruments from around the world with the letters of your keyboard or a MIDI keyboard, record your voice, and turn them into a song. 60 of them play real recordings.

![Fruit Band](site/media/light-keys.jpg)

## What it does

- **Play**: letters, MIDI keyboards, chords, scales and ragas
- **Record**: your voice or an instrument through the microphone, with takes
- **Arrange**: tracks, parts, note editor, 12 drum pads, 22 beats, 14 templates
- **Mix**: effects, room, echo, volume lines
- **Share**: WAV, M4A, stems, MIDI, and 15, 30 or 60 second cuts
- **AI agents**: a local MCP server, off until you switch it on in Settings

## Install

Take the file for your computer from Releases.

- **Mac** (Apple silicon or Intel, macOS 15 or newer): open the zip and move Fruit Band to Applications. It is not notarised by Apple yet, so the first time go to System Settings, Privacy & Security, and press Open Anyway.
- **Windows** (10 or 11, 64-bit): open the setup. It is not signed yet, so press More info, then Run anyway, if Windows stops it.
- **Linux** (Ubuntu 22.04, Debian 12 or newer): install the `.deb`, or unpack the `.tar.gz` and run `./install.sh`.

On Windows and Linux the app does not yet work with screen readers.

## Build

You need [Blood](https://blood-lang.org) 0.0.26 in `~/.blood/bin`, Node 22 or newer, and Apple's command line tools. For the web engine also Homebrew's `llvm@22` and `lld@22`.

```sh
mac/build.sh            # mac/build/Fruit Band.app
mac/build.sh install    # also into /Applications
pc/build.sh pack        # Windows and Linux, into release/ (needs Docker, makensis and llvm-ar)
```

The recordings are too large for this repository. Take `bank.i16` and `zones.bin` from the released app (`Contents/Resources`) and put them in `mac/bank/out`. Without them the app still works and calculates every sound.

## Test

```sh
~/.blood/bin/blood test
(cd mac && ~/.blood/bin/blood test)
node tools/check.mjs
```

## Website

```sh
./build.sh && node site/build.mjs   # site/out
node site/serve.mjs                 # http://localhost:5199
cd site && npx wrangler deploy      # Cloudflare
```

Names, address and version are in `site/config.mjs`.

## Layout

| Folder | What |
| --- | --- |
| `src` | the sound engine, in Blood |
| `mac` | the Mac app |
| `pc` | Windows and Linux |
| `site` | the website |
| `web` | Swara, the first version, in the browser |

The recordings are CC0. [CREDITS.md](CREDITS.md) names the people who made them.

## Licence

The code is [MIT](LICENSE).
