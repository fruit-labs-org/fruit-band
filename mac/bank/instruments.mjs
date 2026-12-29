// Which free recordings each instrument is built from. Every source is CC0 (public domain).
// kind: ring = rings out (piano, bells), hold = held note that is looped, drum = pad plays to its end.
const V = 'sgossner/VCSL@master', O = 'sgossner/VSCO-2-CE@master'
const Z = n => `sfzinstruments/${n}`, F = n => `freepats/${n}@main`
const ring = (repo, match, o = {}) => ({ kind: 'ring', parts: [{ repo, match, ...o }], max: 7, rel: .25, ...o })
const hold = (repo, match, o = {}) => ({ kind: 'hold', parts: [{ repo, match, ...o }], max: 3.7, rel: .16, ...o })
// A pad: file pattern, how many loudness layers, how many takes of each.
const pad = (repo, match, o = {}) => ({ repo, match, ...o })
const X = n => `x/${n}` // Cut by cut.py from the recordings in src/raw.
const drum = (n, o = {}) => k => pad(X(n), new RegExp(`^p${String(k).padStart(2, '0')}_vl`), o)
const K = Z('virtuosity_drums'), oh = s => pad(K, new RegExp(`Samples/oh/${s}_vl\\d+(_rr\\d+)?\\.flac$`)), hand = s => pad(K, new RegExp(`Samples/perc/mid/${s}`))
export const INSTRUMENTS = {
  0: ring(V, /Steinway B\/Sus\/.*_vl(\d)_rr1/, { gap: 3, max: 7.5, rel: .3 }),
  1: ring(V, /Upright Piano, Knight\/Sustains\/Player_vl(\d)_rr1/, { gap: 4, max: 6, rel: .28, dark: 2600 }),
  2: ring(V, /TX81Z\/FM Piano\/.*_vl(\d)/, { gap: 5, max: 6, rel: .2 }),
  3: ring(V, /Harpsichord, Flemish\/Sustains\/Low\/.*_rr1/, { max: 6, rel: .12 }),
  4: ring(X('celesta'), /^[A-G]#?\d\.wav/, { gap: 2, max: 5, rel: .5 }),
  5: hold(V, /Pipe Organ\/Loud\/Rode_Man3Open/, { gap: 3, rel: .3 }),
  7: hold(X('harmonium'), /^[A-G]/, { max: 5.5, rel: .1 }),
  8: hold(F('button-accordion-HN'), /^Button Accordion HN [A-G]#?\d\.flac$/, { rel: .1 }),
  9: ring(Z('karoryfer.shinyguitar'), /Samples\/acoustic\/[a-g]b?\d_vl(\d)_rr[12]_1/, { gap: 4, max: 4.5, rel: .15, takes: 2 }),
  10: ring(F('electric-guitar-FSBS-clean'), /samples\/bridge\/[A-G]#?\d_s\d(_soft)?_0[12]\.flac/, { gap: 3, max: 5, rel: .12, takes: 2, order: ['_soft', ''] }),
  11: ring(F('electric-guitar-FSBS-dist1'), /samples\/bridge\/[A-G]#?\d_s\d(_soft)?_01\.flac/, { max: 5.5, rel: .1, takes: 1, order: ['_soft', ''] }),
  12: ring(Z('karoryfer.black-and-blue-basses'), /babyblue\/reg\/babyblue_[a-g]b?\d_(mp|f|ff)_rr[12]\.wav/, { gap: 3, max: 4.5, rel: .1, takes: 2, order: ['mp', 'f', 'ff'] }),
  13: ring(F('ukulele1'), /samples\/[A-G]#?\d\.flac/, { max: 4, rel: .12 }),
  14: ring(V, /Concert Harp\/KSHarp_[A-G]#?\d_(mf|f)1\.wav/, { max: 7, rel: .9, order: ['mf', 'f'] }),
  15: ring(X('sitar'), /^[A-G]/, { max: 5, rel: .5 }),
  16: ring(X('veena'), /^[A-G]/, { max: 5.5, rel: .5, takes: 2 }),
  17: ring(Z('ganjo'), /Banjo_Common - [A-G]#?\d(_2)?\.wav/, { max: 4, rel: .1, takes: 2 }),
  18: ring(X('oud'), /^[A-G]/, { max: 4, rel: .3, sharp: { 48: 12 } }),
  19: ring(V, /Dan Tranh\/Normal\/[A-G]#?\d_(mf|f|ff)_1/, { max: 5, rel: .4, order: ['mf', 'f', 'ff'] }),
  22: hold(O, /Solo Violin\/Arco Vib\/.*_(p|f)\.wav/, { order: ['p', 'f'] }),
  23: hold(Z('karoryfer-bigcat.cello'), /Samples\/sus\/[A-G]b?\d_(p|mf|f)_[gd]\.wav/, { order: ['p', 'mf', 'f'], rel: .2 }),
  24: hold(O, /Solo Contrabass\/SusVib\/.*_v(\d)_rr1/, { rel: .2 }),
  25: { kind: 'hold', max: 4.5, rel: .35, wide: 1, parts: [
    { repo: O, match: /Cello Section\/susvib\/susvib_[A-G]#?\d_v(\d)_1/, top: 54 },
    { repo: O, match: /Viola Section\/susvib\/.*_v(\d)_1/, top: 64 },
    { repo: O, match: /Violin Section\/susVib\/.*_v(\d)/ }] },
  26: hold(Z('aliexpress-erhu'), /Samples\/sus\/.*_rr1/, { rel: .14 }),
  28: hold(O, /Flute\/susvib\/.*_v1_1/, { rel: .14 }),
  29: hold(X('bansuri'), /^[A-G]/, { max: 5, rel: .14 }),
  30: hold(X('shakuhachi'), /^[A-G]/, { max: 5, rel: .16 }),
  31: hold(X('panflute'), /^[A-G]/, { max: 4.5, rel: .12 }),
  32: hold(V, /Ocarina, Typical\/Sustains\/SusVib/, { rel: .1 }),
  // 33: the free tin whistle recordings are too uneven; it stays calculated.
  // 33: hold(X('whistle'), /^[A-G]/, { max: 1, rel: .08 }),
  34: hold(O, /Clarinet\/susLong\/.*_v(\d)_rr1/, { rel: .12 }),
  35: hold(O, /Oboe\/Vib\/.*_v(\d)_Main/, { rel: .12 }),
  36: hold(V, /Tenor Saxophone\/Non-Vibrato\/.*_vl(\d)_rr1/, { gap: 2, rel: .12 }),
  39: hold(F('bagpipe'), /^samples\/[A-G]#?\d_31\.flac/, { rel: .06 }),
  40: hold(V, /Special20-C\/Sustains\/Vib/, { rel: .1 }),
  41: hold(O, /Trumpet\/susvib\/.*_v(\d)_rr1/, { rel: .13 }),
  42: hold(O, /Tenor Trombone\/sus\/.*_v(\d)_1/, { rel: .15 }),
  43: hold(O, /F Horn\/sus\/.*_v([123])_1/, { rel: .2 }),
  44: hold(O, /Tuba\/sus\/.*_v(\d)_rr1/, { rel: .16 }),
  45: { kind: 'hold', max: 8, rel: .25, free: 1, parts: [{ repo: V, match: /Didgeridoo1_Sus2_Main/ }] },
  46: ring(V, /Marimba\/Marimba_hit_Outrigger_.*_(soft|med|loud)_01/, { max: 4, rel: .6, order: ['soft', 'med', 'loud'] }),
  47: ring(V, /Xylophone\/Medium Mallets\/.*_(pp|ff)_01/, { max: 2.5, rel: .5, order: ['pp', 'ff'] }),
  48: ring(V, /Vibraphone\/Soft Mallets\/.*_v(\d)_rr1/, { max: 6, rel: .35 }),
  49: ring(V, /Glockenspiel\/glock_(soft|medium|loud)_.*_01/, { max: 5, rel: .8, order: ['soft', 'medium', 'loud'] }),
  50: ring(V, /Tubular Bells 1\/chimes_.*_ff_rr1|Tubular Bells 1\/chimes_.*_ff_rr2/, { max: 7, rel: 1.2, takes: 1, bell: 1 }),
  51: ring(X('musicbox'), /^[A-G]/, { max: 5, rel: 1.2 }),
  52: ring(V, /Kalimba, Kenya\/.*_vl3/, { max: 4, rel: .5 }),
  53: ring(X('steelpan'), /_vl(\d)/, { gap: 2, max: 3, rel: .5 }),
  54: ring(F('hang-D-minor'), /samples\/(?:[A-G]b?\d)_0[13]\.flac/, { max: 5, rel: .8, takes: 2 }),
  55: ring(X('gamelan'), /^[A-G]/, { max: 7, rel: 1.5, bells: 1 }),
  56: ring(X('bowl'), /^[A-G]/, { max: 9, rel: 2.5, bells: 1 }),
  57: ring(X('khim'), /^[A-G]/, { max: 5.5, rel: .8 }),
  58: hold(X('choir'), /^[A-G]/, { max: 4.6, rel: .3 }),
  62: { kind: 'drum', max: 3.2, takes: 3, pads: [
    pad(K, /Samples\/oh\/kick\/.*snoff.*_vl\d+(_rr\d+)?\.flac$/, { also: 'kickmic' }), pad(K, /Samples\/oh\/snare\/oh_snare_center_vl\d+(_rr\d+)?\.flac$/, { also: 'snaremic' }), oh('hh/oh_hh_closed'), oh('hh/oh_hh_open'),
    oh('ltom/oh_ltom_center'), { ...oh('ltom/oh_ltom_center'), tune: 4 }, oh('htom/oh_htom_center'), oh('crash/oh_crash_crash'), oh('ride/oh_ride_ride'), oh('snare/oh_snare_crossstick'), pad(F('world-percussion'), /samples\/HandClap\/01_0\d\.flac/), oh('hh/oh_hh_pedal')] },
  63: { kind: 'drum', max: 4, takes: 2, pads: ['Kick06', 'Snare09', 'ClosedHiHat01-01', 'OpenHiHat02-01', 'LowTom02-01', 'MidTom02-01', 'HighTom02-01', 'Cymbal01-0', null, null, 'Clap01', 'Shaker04']
    .map(n => n && pad(F('synthesizer-percussion'), new RegExp(`samples/${n}`))) },
  64: { kind: 'drum', max: 3.6, takes: 3, pads: Array.from({ length: 12 }, (_, k) => drum('tabla')(k)) },
  65: { kind: 'drum', max: 2, takes: 3, pads: Array.from({ length: 12 }, (_, k) => drum('mridangam')(k)) },
  66: { kind: 'drum', max: 3, takes: 3, pads: [
    hand('tumba/Tumba_24_HitN_'), hand('conga/Conga_22_HitN_'), hand('conga/Conga_17_HitHM1_'), hand('bongol/BongoL_Hit1_'), hand('bongoh/BongoH_Hit1_'), pad(K, /Samples\/perc\/oh\/timbales\/timb14_vl\d_rr\d/),
    hand('cowbell/Cowbell1_Normal'), hand('claves/Claves1_Hit'), hand('shaker/LShaker_Shake1D_'), hand('guiro/Guiro_Fast_'), hand('agogo/Agogo_High'), hand('agogo/Agogo_Low')] },
  // The parts of these sets that no free recording exists for come from the nearest real drum: toms for the dunun family, a large Chinese dagu for the taiko.
  67: { kind: 'drum', max: 2.2, takes: 3, pads: [...[0, 1, 2, 3].map(drum('djembe')), pad(V, /Tom 2\/Mallet\/TomL_HitM_v/), pad(V, /Tom 1\/Mallet\/TomH_HitM_v/), { ...pad(V, /Tom 1\/Mallet\/TomH_HitM_v/), tune: 5 },
    hand('agogo/Agogo_Low'), hand('agogo/Agogo_High'), hand('shaker/LShaker_Shake1D_'), null, pad(V, /Slit Drum\/LogDrumLo_/)] },
  68: { kind: 'drum', max: 3.6, takes: 2, pads: [...[0, 1, 2].map(drum('taiko')), pad(V, /Rope Tension\/Hi\/RopeSnare_hi_sn_Main_vl/), ...[4, 5, 6, 7].map(drum('taiko')), pad(V, /Triangles\/Legacy\/2\/triangle2_hit_mp/), pad(V, /Gong 1\/gong_(mf|f)\.wav/), hand('claves/Claves1_Hit'), pad(V, /Bass Drum 1\/BDrumNew_hit_v/)] },
  69: { kind: 'drum', max: 2.2, takes: 3, pads: [...[0, 1, 2, 3].map(drum('dhol')), null, drum('dhol')(5), pad(V, /Frame Drum\/HDrumL_Hit_/), pad(V, /Frame Drum\/HDrumS_Hit_/), pad(V, /Frame Drum\/HDrumL_HitMuted/), pad(V, /Finger Cymbals\//), pad(F('world-percussion'), /samples\/HandClap\/01_0\d\.flac/), pad(V, /Sleigh Bells\/Sleighbells_Hit/)] },
}
