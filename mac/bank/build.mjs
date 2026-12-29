// Turns the recordings in bank/src into one sound bank: out/bank.i16 (48 kHz stereo) and out/zones.bin.
// node build.mjs [ids]   With ids, only those are rebuilt; the rest is taken from out/parts.
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { Worker, isMainThread, parentPort } from 'node:worker_threads'
import { INSTRUMENTS } from './instruments.mjs'
import { pack } from './pack.mjs'
const SR = 48000, here = new URL('.', import.meta.url).pathname, parts = here + 'out/parts/'
const db = x => 20 * Math.log10(Math.max(x, 1e-9)), clamp = (v, a, b) => Math.min(b, Math.max(a, v))

function read(file) {
  // Core Audio decodes and converts everything to 48 kHz stereo.
  const tmp = `${parts}tmp-${process.pid}-${Math.random().toString(36).slice(2)}.wav`
  execFileSync('afconvert', ['-f', 'WAVE', '-d', 'LEF32@48000', '-c', '2', '--src-complexity', 'bats', '-r', '127', file, tmp])
  const b = fs.readFileSync(tmp); fs.unlinkSync(tmp)
  let p = 12; while (b.toString('latin1', p, p + 4) !== 'data') p += 8 + b.readUInt32LE(p + 4) + (b.readUInt32LE(p + 4) & 1)
  const n = Math.min(b.readUInt32LE(p + 4), b.length - p - 8) >> 3, l = new Float32Array(n), r = new Float32Array(n)
  for (let i = 0; i < n; i++) { l[i] = b.readFloatLE(p + 8 + i * 8); r[i] = b.readFloatLE(p + 12 + i * 8) }
  return { l, r }
}
const mono = s => s.l.map((v, i) => (v + s.r[i]) / 2)
/// Loudness in blocks of 10 ms.
function envelope(m, size = 480) { const e = new Float32Array(Math.floor(m.length / size)); for (let k = 0; k < e.length; k++) { let s = 0; for (let i = 0; i < size; i++) s += m[k * size + i] ** 2; e[k] = Math.sqrt(s / size) } return e }
/// How loud it feels: the strongest 0.3 s, with bass and very high sound counted less, as the ear does.
function felt(m, from = 0) {
  let lp = 0, hp = 0; const a = 1 - Math.exp(-2 * Math.PI * 180 / SR), f = new Float32Array(Math.min(m.length - from, SR * 3))
  for (let i = 0; i < f.length; i++) { const x = m[from + i]; lp += a * (x - lp); hp = x - lp * .75; f[i] = hp }
  const e = envelope(f), w = 30; let best = 0, s = 0
  for (let k = 0; k < e.length; k++) { s += e[k] ** 2; if (k >= w) s -= e[k - w] ** 2; best = Math.max(best, s / Math.min(k + 1, w)) }
  return Math.sqrt(best)
}
/// How badly the sound repeats after `L` samples: 0 is perfectly periodic.
function misfit(m, at, n, L) {
  const i0 = Math.floor(L), fr = L - i0; let d = 0, e = 0
  for (let i = 0; i < n - 1; i += 2) { const x = m[at + i], j = at + i + i0, y = j + 1 < m.length ? m[j] * (1 - fr) + m[j + 1] * fr : 0; d += (x - y) ** 2; e += x * x + y * y }
  return d / (e + 1e-12)
}
/// Pitch near an expected frequency in any octave: one period decides the octave, many periods the exact tuning.
function pitch(m, at, guess) {
  const n = Math.min(16384, m.length - at) >> 1; if (n < 2048) return null
  const cand = []
  for (let o = -2; o <= 2; o++) { const f = guess * 2 ** o; if (f < 24 || f > 5000 || SR / f > n) continue
    let d = 9; for (let c = -60; c <= 60; c += SR / f < 60 ? 4 : 6) d = Math.min(d, misfit(m, at, n, SR / (f * 2 ** (c / 1200)))); cand.push({ o, d }) }
  if (!cand.length) return null
  // One period fits, and so do two and four, but half a period does not: take the highest octave that still fits.
  const least = Math.min(...cand.map(c => c.d)), got = cand.filter(c => c.d < least + .05 + least * .6).pop(), f = guess * 2 ** got.o, best = [9, 0]
  const mul = Math.max(1, Math.min(Math.floor(n / (SR / f)), Math.round(f / 40)))
  for (let c = -50; c <= 50; c += 1) { let v = 0; for (const k of new Set([1, Math.max(1, mul >> 1), mul])) v += misfit(m, at, n, k * SR / (f * 2 ** (c / 1200))); if (v < best[0]) { best[0] = v; best[1] = c } }
  return { o: got.o, d: got.d, c: best[1] }
}
/// Tuning error against `f` in cents, from the strength of the first harmonics.
function tune(m, f, from, len, harmonics) {
  const x = new Float64Array(len >> 1); for (let i = 0; i < x.length; i++) x[i] = (m[from + 2 * i] + m[from + 2 * i + 1]) * (.5 - .5 * Math.cos(2 * Math.PI * i / x.length))
  const power = c => { let t = 0; for (let h = 1; h <= harmonics; h++) { const w = 4 * Math.PI * f * h * 2 ** (c / 1200) / SR; if (w > 3) break; const k = 2 * Math.cos(w); let a = 0, b = 0; for (let i = 0; i < x.length; i++) { const y = x[i] + k * a - b; b = a; a = y } t += a * a + b * b - k * a * b } return t }
  let best = -1, at = 0; for (let c = -92; c <= 92; c += 4) { const p = power(c); if (p > best) { best = p; at = c } } const mid = at; for (let c = mid - 3; c <= mid + 3; c++) { const p = power(c); if (p > best) { best = p; at = c } } return at
}
/// Many recordings hold nothing above some pitch. Those are stored slower, which loses nothing one can hear and saves the room.
const KEEP = [[24000, 10400], [32000, 14200]]
function enough(l, r, n) {
  const N = 2048, cos = [], W = []; for (let i = 0; i < N; i++) W.push(.5 - .5 * Math.cos(2 * Math.PI * i / N))
  const p = new Float64Array(N / 2), steps = Math.min(24, Math.max(1, Math.floor(n / N))); let top = 1e-9
  for (let q = 0; q < steps; q++) { const at = Math.floor(q ** 1.6 / steps ** 1.6 * Math.max(0, n - N)), re = new Float64Array(N), im = new Float64Array(N); for (let i = 0; i < N; i++) { re[i] = (l[at + i] ?? 0) * W[i]; im[i] = (r[at + i] ?? 0) * W[i] } fft(re, im); for (let k = 0; k < N / 2; k++) { const j = k ? N - k : 0, a = (re[k] ** 2 + im[k] ** 2 + re[j] ** 2 + im[j] ** 2) / 2; if (a > p[k]) p[k] = a } }
  for (const v of p) top = Math.max(top, v)
  for (const [rate, from] of KEEP) { let s = 0; for (let k = Math.ceil(from * N / SR); k < N / 2; k++) s += p[k]; if (s < top * 10 ** -5.6) return rate }
  return SR
}
function fft(re, im) { const n = re.length; for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]];[im[i], im[j]] = [im[j], im[i]] } }
  for (let len = 2; len <= n; len <<= 1) { const w = -2 * Math.PI / len; for (let k = 0; k < len / 2; k++) { const c = Math.cos(w * k), s = Math.sin(w * k); for (let i = k; i < n; i += len) { const j = i + len / 2, a = re[j] * c - im[j] * s, b = re[j] * s + im[j] * c; re[j] = re[i] - a; im[j] = im[i] - b; re[i] += a; im[i] += b } } } }
/// Resamples exactly, with a long smooth filter.
function slower(x, rate) { const f = rate / SR, H = Math.ceil(20 / f), n = Math.floor(x.length * f), out = new Float32Array(n), fc = f * .97; for (let i = 0; i < n; i++) { const c = i / f, a = Math.max(0, Math.ceil(c - H)), b = Math.min(x.length - 1, Math.floor(c + H)); let s = 0; for (let j = a; j <= b; j++) { const t = j - c, w = .5 + .5 * Math.cos(Math.PI * t / H); s += x[j] * w * (t ? Math.sin(Math.PI * fc * t) / (Math.PI * t) : fc) } out[i] = s } return out }

/// Finds two points of a held note that sound alike and blends them, so the loop is not heard.
function loop(s, max) {
  const m = mono(s), e = envelope(m), top = [...e].sort((a, b) => a - b)[Math.floor(e.length * .6)]
  let last = e.length - 1; while (last > 10 && e[last] < top * .6) last--
  let b1 = Math.min((last - 12) * 480, Math.floor(max * SR)); const a0 = Math.floor(Math.min(.55, b1 / SR * .3) * SR)
  if (b1 - a0 < SR * .5) return null
  const W = 2400, X = Math.min(Math.floor((b1 - a0) * .3), 14400); let best = [1e9, 0, 0]
  // Two rounds: coarse over many end points, then exact.
  const cost = (a, b, st) => { let d = 0, x2 = 0, y2 = 0; for (let i = -W; i < W; i += st) { const x = m[a + i] ?? 0, y = m[b + i] ?? 0; d += x * y; x2 += x * x; y2 += y * y } return 1 - d / Math.sqrt(x2 * y2 + 1e-12) + Math.abs(db(Math.sqrt(x2 / (y2 + 1e-12)))) * .02 }
  for (let q = 0; q < 7; q++) { const b = b1 - q * 2205; for (let a = a0 + X; a < b - SR * .6; a += 7) { const c = cost(a, b, 24); if (c < best[0]) best = [c, a, b] } }
  { const [, a1, b] = best; let g = [1e9, a1]; for (let a = a1 - 8; a <= a1 + 8; a++) { const c = cost(a, b, 3); if (c < g[0]) g = [c, a] } best = [g[0], g[1], b] }
  const [c, a, b] = best, alike = clamp(1 - c, 0, 1)
  for (const ch of [s.l, s.r]) {
    const src = ch.slice(a - X, a); for (let i = 0; i < X; i++) { const t = i / X, w = (1 - Math.cos(Math.PI * t)) / 2, n = 1 / Math.sqrt(w * w + (1 - w) ** 2 + 2 * w * (1 - w) * alike); ch[b - X + i] = (ch[b - X + i] * (1 - w) + src[i] * w) * n } }
  return { a, b, alike }
}
/// Players swell and fade over a long note. In the part that repeats that would pump, so hold it level; vibrato is faster and stays.
function hold_level(s, from) {
  const m = mono(s), hop = 480, w = 12000, sq = new Float64Array(m.length + 1); for (let i = 0; i < m.length; i++) sq[i + 1] = sq[i] + m[i] ** 2
  const lev = i => { const a = Math.max(0, i - w), b = Math.min(m.length, i + w); return Math.sqrt((sq[b] - sq[a]) / (b - a)) }, all = []
  for (let i = from; i < m.length; i += hop) all.push(lev(i)); const want = [...all].sort((a, b) => a - b)[Math.floor(all.length * .6)]
  let g = 1; for (let k = 0; k < all.length - 1; k++) { const near = Math.min(1, k * hop / 14400), next = 1 + (clamp(want / Math.max(all[k + 1], 1e-9), .35, 3) - 1) * near; for (let i = 0; i < hop; i++) { const v = g + (next - g) * i / hop, j = from + k * hop + i; s.l[j] *= v; s.r[j] *= v } g = next }
}
function lowpass(s, hz) { const k = 1 - Math.exp(-2 * Math.PI * hz / SR); for (const ch of [s.l, s.r]) { let y = 0, z = 0; for (let i = 0; i < ch.length; i++) { y += k * (ch[i] - y); z += k * (y - z); ch[i] = z } } }

function build(id, list, ins) {
  const z = []
  for (const e of list) {
    const s = read(e.file); if (ins.sharp?.[e.note]) e.nudge = ins.sharp[e.note]
    if (e.file2) { const t = read(e.file2); for (const c of ['l', 'r']) for (let i = 0; i < Math.min(s[c].length, t[c].length); i++) s[c][i] = s[c][i] * .8 + t[c][i] * .7 }
    if (e.tune) { const r = SR / 2 ** (e.tune / 12); s.l = slower(s.l, r); s.r = slower(s.r, r) }
    if (ins.dark) lowpass(s, ins.dark)
    let m = mono(s); const env = envelope(m, 96), peak = env.reduce((a, b) => Math.max(a, b), 0)
    // Start right at the attack: nobody wants to wait for a key. Held notes keep a little of their swell.
    const gate = ins.kind === 'hold' ? .13 : .035; let k = 0; while (k < env.length && env[k] < peak * gate) k++
    const start = Math.max(0, k * 96 - (ins.kind === 'hold' ? 240 : 72)); s.l = s.l.slice(start); s.r = s.r.slice(start); m = m.slice(start)
    const o = { ...e, s, loud: felt(m), loop: null }
    if (ins.kind !== 'drum' && !ins.free && !ins.bells) { const g = 440 * 2 ** ((e.note - 69) / 12); o.p = pitch(m, Math.min(ins.kind === 'hold' ? 14400 : 5000, Math.max(0, m.length - 20000)), g) }
    if (ins.kind === 'hold') { hold_level(s, 9600); o.loop = loop(s, ins.max) }
    z.push(o)
  }
  let note = '', shift = {}
  if (ins.kind !== 'drum' && !ins.free) for (const part of new Set(z.map(o => o.part))) {
    // The whole set shares one octave convention, so let the notes vote.
    const votes = {}; for (const o of z) if (o.part === part && o.p) votes[o.p.o] = (votes[o.p.o] ?? 0) + (o.p.d < .3 ? 1 : .05)
    shift[part] = ins.bells ? 0 : ins.bell ? 1 : +Object.entries(votes).sort((a, b) => b[1] - a[1])[0][0]; note += ` octave${shift[part] >= 0 ? '+' : ''}${shift[part]} of ${JSON.stringify(Object.fromEntries(Object.entries(votes).map(([k, v]) => [k, Math.round(v)])))}`
  }
  const root = o => ins.free ? 38 : o.note + 12 * (shift[o.part] ?? 0)
  // Tuning: each recording's own error in cents, unless the measurement is doubtful.
  for (const o of z) { o.root = ins.kind === 'drum' ? o.part : root(o); o.cents = 0; if (o.p && o.p.o === shift[o.part] && o.p.d < .12 && Math.abs(o.p.c) < 48) o.cents = o.p.c }
  // A second opinion from the spectrum, which also copes with bells and noisy notes.
  if (ins.kind !== 'drum' && !ins.free) for (const o of z) { const m = mono(o.s), f = 440 * 2 ** ((o.root - 69) / 12), len = f < 90 ? 32768 : 16384, from = ins.kind === 'hold' ? 24000 : 6000; if (m.length < from + len) continue
    const c = tune(m, f, from, len, ins.bells ? 1 : f < 200 ? 4 : 2); if (Math.abs(c) < 90) o.cents = Math.abs(c - o.cents) < 6 ? (c + o.cents) / 2 : c }
  if (ins.free) { const p = [...Array(25).keys()].map(i => 30 + i * .5).map(n => { const g = pitch(mono(z[0].s), SR, 440 * 2 ** ((n - 69) / 12)); return g && g.o === 0 ? [g.d, n + g.c / 100] : [9, 0] }).sort((a, b) => a[0] - b[0])[0]; z[0].root = Math.round(p[1]); z[0].cents = (p[1] - Math.round(p[1])) * 100 }
  const zones = [], pcm = []; let at = 0
  const groups = ins.kind === 'drum' ? [...new Set(z.map(o => o.root))].map(r => [r, r, r, z.filter(o => o.root === r)]) : (() => {
    let g = z; if (ins.parts.length > 1) { let low = 0; g = z.filter(o => { const top = ins.parts[o.part].top ?? 127, bottom = o.part ? ins.parts[o.part - 1].top + 1 : 0; return o.root >= bottom - 2 && o.root <= top + 2 }) }
    const roots = [...new Set(g.map(o => o.root))].sort((a, b) => a - b)
    return roots.map((r, i) => [r, i ? Math.floor((roots[i - 1] + r) / 2) + 1 : 0, i < roots.length - 1 ? Math.floor((r + roots[i + 1]) / 2) : 127, g.filter(o => o.root === r)]) })()
  const mid = [...z].map(o => o.loud).sort((a, b) => a - b)[z.length >> 1]
  for (const [r, lo, hi, g] of groups) {
    const layers = [...new Set(g.map(o => o.layer))].map(l => g.filter(o => o.layer === l)).sort((a, b) => a.reduce((s, o) => s + o.loud, 0) / a.length - b.reduce((s, o) => s + o.loud, 0) / b.length)
    layers.forEach((set, i) => { const n = layers.length, vlo = i ? Math.round(127 * (i / n) ** .85) + 1 : 0, vhi = i === n - 1 ? 127 : Math.round(127 * ((i + 1) / n) ** .85)
      set.forEach((o, k) => {
        const { l, r: rr } = o.s, end = o.loop ? o.loop.b + 8 : Math.min(l.length, Math.floor(ins.max * SR)); let frames = end
        if (!o.loop) { const e = envelope(mono({ l: l.subarray(0, end), r: rr.subarray(0, end) })), p = e.reduce((a, b) => Math.max(a, b), 0); let q = e.length - 1; while (q > 8 && e[q] < p * .0007) q--; frames = Math.min(end, (q + 2) * 480) }
        const fade = o.loop ? 0 : Math.min(frames >> 1, SR * (ins.kind === 'drum' ? .15 : .7) | 0), pk = Math.max(1e-6, l.reduce((a, v) => Math.max(a, Math.abs(v)), 0), rr.reduce((a, v) => Math.max(a, Math.abs(v)), 0)), scale = 32000 / pk
        // One microphone gives the same sound left and right: keep it once.
        let apart = 0, all = 1e-9; for (let j = 0; j < frames; j += 3) { apart += (l[j] - rr[j]) ** 2; all += (l[j] + rr[j]) ** 2 }
        const one = apart / all < 2e-4, ch = one ? 1 : 2
        const out = new Int16Array(frames * ch), inn = ins.kind === 'hold' ? 192 : 24
        for (let j = 0; j < frames; j++) { let w = j < inn ? j / inn : 1; if (fade && j > frames - fade) w *= .5 - .5 * Math.cos(Math.PI * (frames - j) / fade); if (o.loop && j >= o.loop.b) { const q = o.loop.a + j - o.loop.b; out[j * ch] = Math.round(l[q] * scale * w); if (!one) out[j * 2 + 1] = Math.round(rr[q] * scale * w); continue } out[j * ch] = Math.round(clamp(l[j] * scale * w, -32767, 32767)); if (!one) out[j * 2 + 1] = Math.round(clamp(rr[j] * scale * w, -32767, 32767)) }
        // Stored no faster than it needs. The loop points land exactly on stored samples.
        const want = enough(l, rr, frames); let put = out, count = frames, la = o.loop?.a ?? 0, lb = o.loop?.b ?? 0, f = 1
        if (want < SR) {
          f = want / SR; let shift = 0; if (o.loop) { f = Math.round((lb - la) * f) / (lb - la); const a2 = Math.round(la * f); shift = la - a2 / f; lb = a2 + Math.round((lb - la) * f); la = a2 }
          const H = Math.ceil(16 / f), fc = f * .96; count = Math.floor((frames - 1 - Math.max(0, shift)) * f); if (o.loop) count = Math.max(count, lb + 4); put = new Int16Array(count * ch)
          for (let i = 0; i < count; i++) { const c = i / f + shift, a = Math.max(0, Math.ceil(c - H)), b = Math.min(frames - 1, Math.floor(c + H)); let s0 = 0, s1 = 0, ws = 0; for (let j = a; j <= b; j++) { const t = j - c, w = (.5 + .5 * Math.cos(Math.PI * t / H)) * (Math.abs(t) > 1e-9 ? Math.sin(Math.PI * fc * t) / (Math.PI * t) : fc); ws += w; s0 += out[j * ch] * w; if (!one) s1 += out[j * 2 + 1] * w } const g = o.loop && b === frames - 1 ? 1 / ws : 1; put[i * ch] = Math.round(clamp(s0 * g, -32767, 32767)); if (!one) put[i * 2 + 1] = Math.round(clamp(s1 * g, -32767, 32767)) }
        }
        // Every note equally loud, but keep a fifth of the natural differences.
        const gain = (.11 / o.loud) * (o.loud / mid) ** (n === 1 ? .2 : .1) / scale
        const pk2 = pack(put, count, ch)
        zones.push([+id, lo, hi, vlo, vhi, k, set.length, at, count, la, lb, r + (o.cents - (o.nudge ?? 0)) / 100 - 12 * Math.log2(f), gain, ins.rel ?? .1, ins.kind === 'drum' ? 1 : 0, (one ? 1 : 0) + pk2.bits * 256])
        pcm.push(Buffer.from(pk2.data.buffer)); at += pk2.data.length }) }) }
  fs.writeFileSync(`${parts}${id}.pcm`, Buffer.concat(pcm)); fs.writeFileSync(`${parts}${id}.json`, JSON.stringify(zones))
  const al = z.filter(o => o.loop).map(o => o.loop.alike), bad = z.filter(o => ins.kind === 'hold' && !o.loop).length, c = z.map(o => Math.abs(o.cents ?? 0))
  const off = z.filter(o => o.p && o.p.o !== shift[o.part]).map(o => o.note)
  return `${String(id).padStart(3)} ${String(zones.length).padStart(4)} zones ${(at * 2 / 1e6).toFixed(1).padStart(6)} MB  roots ${ins.kind === 'drum' ? 'pads ' + groups.length : groups[0][0] + '..' + groups.at(-1)[0]}${note}  tuning up to ${Math.round(Math.max(...c))}c${off.length ? ` other octave: ${off}` : ''}${al.length ? `  loops ${Math.min(...al).toFixed(2)}..${(al.reduce((a, b) => a + b) / al.length).toFixed(2)}${bad ? ' NOLOOP ' + bad : ''}` : ''}`
}

if (isMainThread) {
  fs.mkdirSync(parts, { recursive: true })
  const { plan } = await import('./fetch.mjs'), p = await plan(), only = process.argv.slice(2), ids = Object.keys(p).filter(i => only.length ? only.includes(i) : true).sort((a, b) => p[b].length - p[a].length)
  let i = 0; const said = {}
  await Promise.all(Array.from({ length: Math.min(7, ids.length) }, () => new Promise((ok, no) => { const w = new Worker(new URL(import.meta.url)); const next = () => i < ids.length ? w.postMessage({ id: ids[i], list: p[ids[i++]] }) : (w.terminate(), ok()); w.on('message', m => { said[m.id] = m.text; next() }); w.on('error', no); next() })))
  for (const k of Object.keys(said).sort((a, b) => a - b)) console.log(said[k])
  // Zone: inst lo hi vlo vhi take takes first (in numbers, not frames) frames loop_a loop_b (whole numbers), root gain release (fractions), whole, mono.
  const all = [], fd = fs.openSync(here + 'out/bank.i16', 'w'); let at = 0
  for (const id of Object.keys(INSTRUMENTS)) { if (!fs.existsSync(`${parts}${id}.json`)) { console.log('missing', id); continue } const pcm = fs.readFileSync(`${parts}${id}.pcm`); for (const z of JSON.parse(fs.readFileSync(`${parts}${id}.json`))) { z[7] += at; all.push(z) } fs.writeSync(fd, pcm); at += pcm.length / 2 }
  fs.closeSync(fd); const b = Buffer.alloc(all.length * 64); all.forEach((z, k) => z.forEach((v, j) => j >= 11 && j <= 13 ? b.writeFloatLE(v, k * 64 + j * 4) : b.writeUInt32LE(v, k * 64 + j * 4)))
  fs.writeFileSync(here + 'out/zones.bin', b); console.log(all.length, 'zones,', (at * 2 / 1e6).toFixed(0), 'MB')
} else parentPort.on('message', ({ id, list }) => parentPort.postMessage({ id, text: build(id, list, INSTRUMENTS[id]) }))
