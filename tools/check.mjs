// Checks the sequencer, recorder, beat grid, pedal and mixer. Run: node tools/check.mjs
import { open, rms } from './engine.mjs'
let bad = 0
const ok = (name, pass, got) => { if (!pass) bad++; console.log(`${pass ? 'ok  ' : 'FAIL'} ${name}${got === undefined ? '' : '  [' + got + ']'}`) }
const BPM = 120, BEAT = 0.5   // seconds per beat
const fresh = async (o = {}) => {
  const g = await open(), { x, e } = g
  x.sw_song(e, BPM, o.bars ?? 1, o.loop ?? 0, 0, o.snap ?? 0, 0)
  x.sw_sound(e, 0.8, 0, 0)
  for (let i = 1; i <= 8; i++) x.sw_track(e, i, 0, 1, 0, 0)
  g.notes = () => { const p = x.blood_alloc(32000 * 4, 16) >>> 0, n = x.sw_read_notes(e, p, 32000), a = new Uint32Array(x.memory.buffer, p, n * 4), out = []
    for (let i = 0; i < n; i++) out.push([...a.slice(i * 4, i * 4 + 4)]); return out }
  g.write = list => { const w = list.flat(); x.sw_write_notes(e, g.words(w), w.length) }
  return g
}
const level = ([l], a, b) => rms(l, Math.round(a * 48000), Math.round(b * 48000))

{ const g = await fresh(); g.write([[480, 240, 60 + 256, 100], [1440, 240, 64 + 256, 100]])
  g.x.sw_play(g.e, 1, 0, 0, 0); const a = g.render(2.5)
  ok('silence before the first note', level(a, 0, .48) < 1e-4, level(a, 0, .48).toExponential(1))
  ok('note on beat 2 sounds', level(a, .5, .6) > .005, level(a, .5, .6).toFixed(4))
  ok('stops at the end without repeat', g.status()[1] === 0, g.status().slice(0, 2)) }
{ const g = await fresh({ loop: 1 }); g.write([[0, 240, 60 + 256, 100]])
  g.x.sw_play(g.e, 1, 0, 0, 0); const a = g.render(4.4)
  ok('repeats at the start of the bar', level(a, 2, 2.1) > level(a, 1.8, 1.95) * 2)
  ok('still playing after two rounds', g.status()[1] === 1) }
{ const g = await fresh({ loop: 1, snap: 120 }); g.x.sw_play(g.e, 1, 1, 3, 0)
  g.render(.52); g.x.sw_on(g.e, 0, 67, .8); g.render(.4); g.x.sw_off(g.e, 0, 67); g.render(.2)
  const n = g.notes(); ok('recording keeps one note', n.length === 1, JSON.stringify(n))
  ok('snapped to beat 2, track 3', n[0]?.[0] === 480 && n[0]?.[2] === 67 + 3 * 256)
  ok('length is about 0.4 s', Math.abs(n[0]?.[1] - 384) < 60, n[0]?.[1])
  g.render(1); ok('recording goes on after the loop', g.status()[2] === 1)
  g.x.sw_on(g.e, 0, 72, .5); g.render(.1); g.x.sw_play(g.e, 0, 0, 0, 0); g.render(.1)
  const m = g.notes(); ok('a held note is closed on stop', m.length === 2 && m.every(v => v[1] > 0), JSON.stringify(m)) }
{ const g = await fresh(); g.x.sw_play(g.e, 1, 1, 1, 1); g.render(.1); const s = g.status()
  ok('count-in starts four beats early', s[0] < -1500 && s[0] >= -1920, s[0]); g.render(2); ok('then the song starts', g.status()[0] > 0, g.status()[0]) }
{ const g = await fresh(); const cells = Array(128).fill(0); cells[4] = 120
  g.x.sw_beat(g.e, 1, g.words(cells), 128); g.x.sw_play(g.e, 1, 0, 0, 0); const a = g.render(1)
  ok('beat step 5 lands on beat 2', level(a, 0, .48) < 1e-4 && level(a, .5, .56) > .01, level(a, .5, .56).toFixed(4)) }
{ const g = await fresh(); g.x.sw_track(g.e, 1, 0, 1, 1, 0); g.write([[0, 480, 60 + 256, 100]]); g.x.sw_play(g.e, 1, 0, 0, 0)
  ok('muted track is silent', level(g.render(.5), 0, .5) < 1e-5) }
{ const held = async p => { const g = await fresh(); g.x.sw_pedal(g.e, p); g.x.sw_on(g.e, 0, 60, .8); g.render(.2); g.x.sw_off(g.e, 0, 60); return level(g.render(1.2), .9, 1.1) }
  const [on, off] = [await held(1), await held(0)]; ok('pedal holds the note', on > off * 5, `${on.toFixed(4)} / ${off.toFixed(4)}`) }
{ const g = await fresh(); for (let t = 1; t <= 8; t++) for (let i = 0; i < 4; i++) g.x.sw_on(g.e, t, 40 + t * 5 + i * 4, 1)
  const [l, r] = g.render(1); let peak = 0, nan = 0; for (const v of [...l, ...r]) { peak = Math.max(peak, Math.abs(v)); if (!Number.isFinite(v)) nan++ }
  ok('32 loud notes do not clip', peak <= 1 && !nan, peak.toFixed(3)) }

// ---- Used by the Mac app ----
{ const g = await fresh({ bars: 4 }); g.write([[0, 240, 60 + 256, 100], [1920, 240, 60 + 256, 100]])
  g.x.sw_cycle(g.e, 1, 1920, 3840); g.x.sw_seek(g.e, 1920); g.x.sw_play(g.e, 1, 0, 0, 0); g.render(2.1); const p = g.status()[0]
  ok('cycle turns back to its own start', p > 1920 && p < 2300, p); const a = g.render(4); ok('cycle goes on without repeat', g.status()[1] === 1) }
{ const g = await fresh({ bars: 4 }); g.write([[960, 240, 60 + 256, 100]]); g.x.sw_seek(g.e, 1920); g.x.sw_play(g.e, 1, 1, 1, 2)
  g.render(.1); const s = g.status(); ok('count-in from the middle', s[0] >= 0 && s[0] < 300, s[0])
  g.render(2); ok('then goes on from there', g.status()[0] > 1920, g.status()[0]); g.x.sw_play(g.e, 0, 0, 0, 0); ok('nothing recorded by the count-in', g.notes().length === 1) }
{ const g = await fresh({ bars: 2 }), N = 4800, pool = g.x.blood_alloc(48000 * 4, 16) >>> 0
  new Float32Array(g.x.memory.buffer, pool, 48000).fill(.5)
  g.x.sw_clips(g.e, g.words([960, 100, 24000, 2]), 4); g.x.sw_play(g.e, 1, 0, 0, 0)
  const l = g.x.blood_alloc(N * 4, 16) >>> 0, r = g.x.blood_alloc(N * 4, 16) >>> 0, out = []
  for (let i = 0; i < 20; i++) { g.x.sw_render_mix(g.e, l, N, r, N, pool, 48000); out.push(...new Float32Array(g.x.memory.buffer, l, N)) }
  const first = out.findIndex(v => Math.abs(v) > .2), last = out.findLastIndex(v => Math.abs(v) > .2)
  ok('a recording starts on its beat', Math.abs(first - 48095) < 60, first); ok('and lasts as long as it is', Math.abs(last - first - 24000) < 200, last - first)
  let jump = 0; for (let i = first + 200; i < last - 200; i++) jump = Math.max(jump, Math.abs(out[i] - out[i - 1])); ok('without gaps', jump < .001, jump) }
{ const g = await fresh(); g.x.sw_do(g.e, 1, 0, 60, 0, 0, .8, 0, 0); g.render(.2); const p = g.x.blood_alloc(88, 16) >>> 0; g.x.sw_levels(g.e, p, 22)
  const v = new Float32Array(g.x.memory.buffer, p, 22); ok('meters follow the playing track only', v[0] > .01 && v[1] === 0 && v[20] > .01, v[0].toFixed(3)) }
// ---- Mixing. The limiter looks 95 samples ahead, so everything arrives that much later.
async function clip(make, set, secs = 3) {
  const g = await fresh({ bars: 4 }), n = 48000 * secs, pool = g.x.blood_alloc(n * 4, 16) >>> 0
  new Float32Array(g.x.memory.buffer, pool, n).set(Float32Array.from({ length: n }, (_, i) => make(i)))
  g.x.sw_sound(g.e, 1, 0, 0); g.x.sw_track(g.e, 2, 0, 1, 0, 0); g.x.sw_clips(g.e, g.words([0, 0, n, 2]), 4)
  const knob = (k, v) => g.x.sw_do(g.e, 13, 2, k, 0, 0, v, 0, 0); set?.(g, knob); g.x.sw_play(g.e, 1, 0, 0, 0)
  const N = 480, l = g.x.blood_alloc(N * 4, 16) >>> 0, r = g.x.blood_alloc(N * 4, 16) >>> 0, L = [], R = []
  for (let i = 0; i < secs * 100; i++) { g.x.sw_render_mix(g.e, l, N, r, N, pool, n); L.push(...new Float32Array(g.x.memory.buffer, l, N)); R.push(...new Float32Array(g.x.memory.buffer, r, N)) }
  const m = g.x.blood_alloc(16, 16) >>> 0; g.x.sw_loudness(g.e, m, 4); return { L, R, g, meter: [...new Float32Array(g.x.memory.buffer, m, 4)] }
}
const tone = (f, a) => i => a * Math.sin(2 * Math.PI * f * i / 48000), power = (a, from = 48000, to = a.length) => { let s = 0; for (let i = from; i < to; i++) s += a[i] ** 2; return 10 * Math.log10(s / (to - from) + 1e-20) }
{ const { meter: m } = await clip(tone(997, .1)); ok('a tone at -20 dB measures -20 LUFS, now and on average', Math.abs(m[0] + 20) < .15 && Math.abs(m[2] + 20) < .15, m.map(v => v.toFixed(2))) }
{ const flat = power((await clip(tone(60, .1))).L), up = power((await clip(tone(60, .1), (g, k) => k(2, 6))).L), hi = power((await clip(tone(10000, .1), (g, k) => k(5, -6))).L), mid = power((await clip(tone(1000, .1), (g, k) => k(3, 6))).L)
  ok('bass, treble and mid knobs do what they say', Math.abs(up - flat - 6) < 1.2 && Math.abs(hi - flat + 6) < 1.5 && Math.abs(mid - flat - 6) < .5, [up - flat, hi - flat, mid - flat].map(v => v.toFixed(1))) }
{ const low = power((await clip(tone(40, .1), (g, k) => k(1, 160))).L); ok('low cut removes rumble', low < -40, low.toFixed(1)) }
{ const loudSoft = i => tone(400, i < 72000 ? .5 : .05)(i), d = a => power(a, 48000, 70000) - power(a, 110000, 140000), a = d((await clip(loudSoft)).L), b = d((await clip(loudSoft, (g, k) => k(6, 1))).L); ok('the compressor evens out loud and soft', a - b > 6, [a, b].map(v => v.toFixed(1))) }
{ const { L } = await clip(i => tone(400, i < 72000 ? .3 : .002)(i), (g, k) => k(0, .5)); ok('the gate shuts out room noise and lets the voice in', power(L, 100000) < -80 && power(L, 48000, 70000) > -15, [power(L, 100000), power(L, 48000, 70000)].map(v => v.toFixed(0))) }
{ const { L, R } = await clip(i => i < 200 ? .5 : 0, (g, k) => { k(9, 1); g.x.sw_do(g.e, 14, 0, 0, 0, 0, .5, .5, 0) }), at = L.findIndex((v, i) => i > 2000 && Math.abs(v) > .02), at2 = R.findIndex((v, i) => i > 2000 && Math.abs(v) > .02); ok('echo falls on the half beat, then on the other side', Math.abs(at - 12095) < 40 && Math.abs(at2 - 24095) < 40, [at, at2]) }
{ const { L } = await clip(tone(400, .1), g => { g.x.sw_curves(g.e, g.words([0, 2, 1000, 1920, 2, 0]), 6) }); const a = power(L, 4800, 9600), b = power(L, 48000, 52800), c = power(L, 100000, 104800); ok('a volume line fades the track', Math.abs(a - b - 5.2) < .6 && c < -90, [a, b, c].map(v => v.toFixed(1))) }
{ const { L, meter: m } = await clip(tone(200, .9), g => g.x.sw_do(g.e, 15, 0, 0, 0, 0, 12, 0, 0)); let p = 0; for (const v of L) p = Math.max(p, Math.abs(v)); ok('pushed 12 dB, the limiter still holds the ceiling', p < .9 && m[3] < -10, [p.toFixed(3), m[3].toFixed(1)]) }
{ const { L } = await clip(tone(400, .2), g => g.x.sw_pieces(g.e, g.words([0, 0, 96000, 2, 48000, 24000, 500, 0]), 8)), a = power(L, 2400, 4800), b = power(L, 50000, 70000), c = power(L, 90000, 95000); ok('a recording fades in and out, at half its loudness', b > -24 && b < -22 && a < b - 15 && c < b - 12, [a, b, c].map(v => v.toFixed(1))) }
console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0)
