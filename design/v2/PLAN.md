# Version 2 plan

State and next steps are in `/MEMORY.md`. This file holds the details.

## Files here
| File | What it is |
| --- | --- |
| `rows.mjs`, `tribes.mjs` | 184 + 111 new pitched instruments |
| `names.mjs` | Checks both lists: counts, repeated names, missing drawing helpers |
| `dls.mjs` | Reads the instrument bank that ships with macOS (235 instruments, 495 recordings), for measuring only |
| `feat.mjs` | Loudness of each harmonic, attack, and the difference between two sounds in dB |
| `fit.mjs` | Compares (`node fit.mjs 0`) or fits (`node fit.mjs 450 [ids]`) our patches to the recordings |
| `pitch.mjs`, `peaks.mjs` | Check the recordings' pitch; list the partials of bells and bars |
| `logo/` | Logo draft; `make.mjs` draws it, `v.html` previews it |

## Instrument rows
`[name, family, from, low, high, about, base id, changes, icon, look]`
- `base id`: an existing row in `patches.blood` to start from. `changes`: fields to replace. `kind` may be a word (`'BLOWN'`).
- `icon`: a JS expression, as text, using the helpers in `web/icons.js`.
- `look`: which picture the stage shows: `grand upright bars bell organ bellows neck:strings:colour[:0 = no frets] open:colour[:bridges] bow:strings:colour pipe brass horn wave voice`. The first 72 need a look too; it replaces `TUBES`, `BARS` and `HEADS` in `app.js`.

Icon helpers still to write: `strings2(n,x1,x2,y1,y2)`, `squeeze(c,d,hex)`, `zither(c,top,n,bridge|0,trapezoid?,extra)`, `harp(c,d,n)`, `lyre(c,skin,n)`, `spike(c,skin,n,extra)`, `mouthorgan(bowl,pipes)`, `horn(c,d)`, `bell(c,d,handle)`, `singer(shirt,skin,count)`, `mbow(wood,gourd)` (musical bow), `jaw(c)` (jaw harp). Check that `lute`, `pipe` and `bars` accept every option the rows pass.

New `BODY` shapes for `lute`:
- tri `M32 30L17 57h30z`
- drop `M32 36c-3 4-9 8-9 14 0 6 4 9 9 9s9-3 9-9c0-6-6-10-9-14z`
- moon `M32 26a16 16 0 1 0 .01 0z`
- square `M23 34h18c2 0 3 1 3 3v17c0 2-1 3-3 3H23c-2 0-3-1-3-3V37c0-2 1-3 3-3z`
- long `M28 22h8c4 6 5 14 5 24 0 8-4 13-9 13s-9-5-9-13c0-10 1-18 5-24z`
- eight `M32 27c-6 0-8 3-8 7 0 3 3 4 3 6 0 3-7 5-7 11s6 8 12 8 12-2 12-8-7-8-7-11c0-2 3-3 3-6 0-4-2-7-8-7z`
- big `M32 24c-9 0-11 4-11 9 0 3 2 4 2 6 0 3-7 5-7 12 0 7 7 10 16 10s16-3 16-10c0-7-7-9-7-12 0-2 2-3 2-6 0-5-2-9-11-9z`

New tables in `patches.blood` (set numbers are separate for struck and blown sounds):
- `mode`: 13 church bell (0.5, 1, 1.2, 1.5, 2, 2.5, 3, 4), 14 bronze gong, 15 glass (1, 2.32, 4.25, 6.63), 17 digital bell (1, 3.5, 5.1, 7), 18 steel reed, 19 handbell, 20 timpani (1, 1.5, 1.99, 2.44, 2.89)
- `harmonic`: 9 soft double reed, 10 square (odd, 1/k), 11 almost a sine, 12 mellow (1/k^1.6), 14 buzzing bamboo flute

## Ids
- 0 to 71 stay as they are (kits are 62 to 71). New pitched instruments follow from 72: rows, then tribes, to 366. New kits after that.
- Replace every `id >= 62` test with `is_kit(id)` in Blood, and with the family (`Drums`, `Sound effects`) in the page.
- `swara_tests.blood`, `tools/survey.mjs` and `tools/level.mjs` have 72 and 62 written in; read the counts from the catalogue instead.
- Generator output: Blood rows, catalogue rows, `instrumentArt`, and a new `web/atlas.js` (look per id, world region per place, with a check that no place is missing).

## New kits, 12 pads each
Jazz Brushes, House, Orchestra Percussion, South Indian (Ghatam, Kanjira, Thavil), North Indian (Pakhawaj, Dholak), Middle East (Darbuka, Riq, Daf), Samba, Cajon and Flamenco, Afro-Cuban Bata, Chinese Opera, Samul Nori, Bodhran and Europe, Native American and Arctic, Nigerian (Udu, Shekere, Talking Drum), Beatbox, Kitchen, City and Machines (effects), Animals (effects).
The user asked for every nation, tribe and culture: look for gaps after this, by region. Say plainly that no list holds literally every instrument.

## Matching the sounds
- `REF` in `fit.mjs` links our ids to recordings. 28 extra entries starting `b_` are references for new instruments (viola, bassoon, bandoneon and others); their last number is the base row.
- First comparison, average difference in dB: best were Glockenspiel 5.5, Marimba 5.8, Oboe 6.3, Trumpet 6.6. Worst were Santur 23.9, Harp 23.2, Fingered Bass 22.0, Tuba 22.0, Trombone 19.9, Steel Drums 17.0, Music Box 16.6, Harpsichord 16.1. Piano was 13.2.
- `fit.mjs` now measures at the pitches where each recording was made, so its numbers differ a little from those (Trumpet starts at 10.3).
- It fits tone and decay, not attack: it prints the real attack times (`att`, seconds), to be set by hand. Bars and bells also need their `mode` tables corrected from `node peaks.mjs`.
- A lower number is closer, but only listening settles it. Tell the user which instruments had no recording to compare with: nearly all of `tribes.mjs`.
- Measure only. Do not copy or ship Apple's recordings. Downloading other recordings needs the user's yes, with file, source and size.

## Font, colours, logo
- Already on this Mac, so no download: Manrope, with its licence, in `~/Developer/dynamicdost-commerce/node_modules/.pnpm/@fontsource-variable+manrope@5.3.2/node_modules/@fontsource-variable/manrope`. Bricolage Grotesque is in `~/Developer/srikanth-3d-portfolio/dist/assets`, but no licence file was found beside it. No font is chosen yet.
- Logo colours, a possible start for the palette: `#07263C` ground; `#17B8A6 #1E9FD6 #5B7CF0 #F6B12D #F78B3A #F0606A #DB4A93` for the seven notes.
- The logo is a draft: check it at 16 to 32 px, then replace `web/logo.svg`.

## Piano
- Real sizes: octave 164 to 165 mm, white key 23.5 by about 150 mm, black key about 13.7 by 90 to 95 mm. So black is 0.58 of a white key wide and 0.63 as long.
- Black key centres, moved from the line between two white keys, in white-key widths: C# -0.097, D# +0.097, F# -0.146, G# 0, A# +0.146 (worked out from equal key tails, not measured).
- Glossy fallboard with gold lettering, red felt, cheek blocks, bevelled black keys. Behind it the inside of a grand: gold plate, copper bass strings, hammers and dampers that move with the keys.
- Three pedals. Top notes, from about 90, have no dampers. An 88-key strip to move the playing range. Dark naturals for harpsichord, clavichord and fortepiano.

## Views
Play, Studio, Instruments, Learn; at the bottom on phones. Instruments has search, families, world regions with counts, favourites, recents and a listen button; choosing one returns to the view before. Song setup and files only in the Studio.

## Accessibility
- Settings: text size, key labels (computer keys, note names, Sa Re Ga Ma, Do Re Mi, none), keys on screen (fit, big, all 88), high contrast, less motion, hold notes, one-finger chords, ignore double presses, one-hand layouts, spoken notes, flash on the beat, vibration, reset.
- Skip link, piano reachable by arrow keys with key names, live announcements, proper tabs, note editing by keyboard, targets of at least 44 px, forced colours.
- Fix Space and Enter on focused buttons. Drop focus only after a pointer click.

## Recorder
- Each take makes a region on a timeline: move, trim, split, duplicate, loop, delete, zoom.
- Cycle range (needs a new engine call), merge or replace, and quantise, transpose and loudness per region afterwards.
- 16 tracks (engine ids 1 to 8 and 12 to 19; `TRACKS` is 12 now) with volume, pan, reverb, mute, solo and record arm.
- Microphone tracks with waveforms, kept in IndexedDB and included in the WAV export.

## User's standard for the page
Designed for 2560 px first (Safari), then laptop and phone. No empty space, no tiny text, nothing covering content. Floating bars, dark mode with its switch in the footer, spinners and never skeletons, real buttons, few clicks.
