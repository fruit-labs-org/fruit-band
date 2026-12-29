# Swara

Virtual instruments in the browser, played from the computer keyboard, so anyone can compose without buying instruments.
The sound engine is written in Blood (https://blood-lang.org) and compiled to WebAssembly.

## Layout
- `src/*.blood`: the engine. `patches.blood` (72 instruments as numbers), `drums.blood` (10 kits), `voice.blood` (struck, plucked, blown, drum), `engine.blood` (mixer, sequencer, recorder, exports), `verb.blood`, `catalog.blood` (names, scales, ragas, tunes, chord names, WAV samples), `loudness.blood` (generated).
- `web/`: the page. Plain HTML, CSS and JS modules, no build step. `worklet.js` runs the engine on the audio thread.
- `mac/`: Fruit Band, the Mac app for Apple silicon and Intel (`mac/build.sh`, `install` for /Applications, `quick` without Intel; `one-object.sh` is the Intel trick). `pc/`: its Windows and Linux shell (`DOCKER="docker --context NAME" pc/build.sh pack` makes the installers in `release/`).
- `tools/`: Node scripts that measure and test the compiled engine.
- `design/v2/`: working material for version 2 (new instruments, sound matching, logo). `PLAN.md` there is the full plan. Not served.

## Commands
- Build: `./build.sh` (writes `web/swara.wasm`)
- Run: `node serve.mjs`, then http://localhost:5190
- Test: `~/.blood/bin/blood test` and `node tools/check.mjs`
- After changing a patch or a drum: `./build.sh && node tools/level.mjs && ./build.sh`

## Needs
Blood 0.0.26 in `~/.blood/bin`, Homebrew `llvm@22` and `lld@22`. Apple's clang cannot make WebAssembly.

## Rules
- An instrument is one row in `patches.blood` and one in `catalog.blood`, in the same order, plus an icon in `web/icons.js`.
- The engine always runs at 48000 Hz, in steps of 32 samples. No allocation while rendering.
- C symbols exported from Blood start with `sw_` (see `package.blood`).
- Web page: every sound is calculated. Mac app (`mac/`, Fruit Band): packed CC0 recordings from `mac/bank/`; other recordings are only measured, never copied or shipped.
- `sw_trial` lets a script play an unbuilt `Patch` on track 11. It is for tools only; the page does not use it.
