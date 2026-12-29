// Plays every recorded instrument through the engine and measures tuning, loudness, steadiness and clicks.
import fs from 'node:fs'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { open, rms, loud, cents } from '../../tools/engine.mjs'
import { INSTRUMENTS } from './instruments.mjs'
const here = new URL('.', import.meta.url).pathname, SR = 48000, N = 480
const RANGE = {}; for (const [i, m] of [...fs.readFileSync(here + '../../src/catalog.blood', 'utf8').matchAll(/c\.push\(info\("([^"]+)", "[^"]+", "[^"]+", (\d+), (\d+),/g)].entries()) RANGE[i] = [m[1], +m[2], +m[3]]
if (isMainThread) {
  const only = process.argv.slice(2), ids = (only.length ? only : Object.keys(INSTRUMENTS)); let i = 0, bad = 0; const said = {}
  await Promise.all(Array.from({ length: Math.min(6, ids.length) }, () => new Promise((ok, no) => { const w = new Worker(new URL(import.meta.url)); const next = () => i < ids.length ? w.postMessage(ids[i++]) : (w.terminate(), ok()); w.on('message', m => { said[m.id] = m; next() }); w.on('error', no); next() })))
  for (const k of Object.keys(said).sort((a, b) => a - b)) { console.log(said[k].text); bad += said[k].bad }
  console.log(bad ? `${bad} to look at` : 'all good')
} else parentPort.on('message', async id => {
  const [name, lo, hi] = RANGE[id], ins = INSTRUMENTS[id], z = JSON.parse(fs.readFileSync(`${here}out/parts/${id}.json`)), pcm = fs.readFileSync(`${here}out/parts/${id}.pcm`)
  const { x, e } = await open(), p = x.blood_alloc(pcm.length, 16) >>> 0; new Uint8Array(x.memory.buffer, p, pcm.length).set(pcm)
  const t = x.blood_alloc(z.length * 64, 16) >>> 0, dv = new DataView(x.memory.buffer, t, z.length * 64); z.forEach((q, k) => q.forEach((v, j) => j >= 11 && j <= 13 ? dv.setFloat32(k * 64 + j * 4, v, true) : dv.setUint32(k * 64 + j * 4, v, true)))
  const l = x.blood_alloc(N * 4, 16) >>> 0, r = x.blood_alloc(N * 4, 16) >>> 0
  const play = (note, vel, secs, off = 99) => { x.sw_init(e); new Uint8Array(x.memory.buffer, e, x.sw_size()).fill(0); x.sw_init(e); x.sw_zones(e, t, z.length); x.sw_track(e, 0, +id, 1, 0, 0); x.sw_sound(e, 1, 0, 0); x.sw_send(e, 0, 0); x.sw_on(e, 0, note, vel); const out = new Float32Array(secs * SR)
    for (let b = 0; b * N < out.length; b++) { if (b === Math.round(off * 100)) x.sw_off(e, 0, note); x.sw_render_bank(e, l, N, r, N, l, 0, p, pcm.length / 2); const a = new Float32Array(x.memory.buffer, l, N), c = new Float32Array(x.memory.buffer, r, N); for (let i = 0; i < N; i++) out[b * N + i] = (a[i] + c[i]) / 2 } return out }
  const said = [], drum = ins.kind === 'drum', notes = drum ? [...Array(12).keys()].filter(n => z.some(q => q[1] === n)) : Array.from({ length: 7 }, (_, i) => Math.round(lo + (hi - lo) * i / 6)), L = []
  let bad = 0; const flaw = s => { bad++; said.push('  !! ' + s) }
  for (const n of notes) {
    const a = play(n, .8, 2, 1.4), v = loud(a); L.push(v); if (!(v > .005)) flaw(`${n} is silent`)
    if (!drum) { const f = 440 * 2 ** ((n - 69) / 12), q = [], from = ins.kind === 'hold' ? 24000 : 6000; const c = cents(a, f, from, f < 90 ? 32768 : 16384, f < 200 ? 4 : 2); if (Math.abs(c) > 14) flaw(`${n} is ${Math.round(c)} cents off`)
      let jump = 0; for (let i = 72000; i < a.length; i++) jump = Math.max(jump, Math.abs(a[i] - a[i - 1])); if (jump > .3 * Math.max(...a.slice(60000, 68000).map(Math.abs)) + .01) flaw(`${n} clicks when let go`) }
    if (ins.kind === 'hold') { const b = play(n, .7, 7), e2 = Array.from({ length: 55 }, (_, i) => rms(b, 48000 + i * 4800, 52800 + i * 4800)), d = 20 * Math.log10(Math.max(...e2) / Math.min(...e2)); if (d > 9) flaw(`${n} swings ${d.toFixed(0)} dB while held`)
      let j = 0, k = 0, m2 = 0; for (let i = 48001; i < b.length; i++) { const d2 = Math.abs(b[i] - 2 * b[i - 1] + b[i - 2]); m2 += d2; if (d2 > j) { j = d2; k = i } } if (j > 30 * m2 / (b.length - 48001) + .01) flaw(`${n} clicks at ${(k / SR).toFixed(2)} s`) }
  }
  const soft = loud(play(notes[3 % notes.length], .3, 1)), mid = L.slice().sort((a, b) => a - b)[L.length >> 1], spread = 20 * Math.log10(Math.max(...L) / Math.min(...L)); if (!drum && spread > 12) flaw(`notes differ by ${spread.toFixed(0)} dB`); if (soft > .75 * L[3 % notes.length]) flaw('soft is not soft')
  parentPort.postMessage({ id, bad, text: `${String(id).padStart(3)} ${name.padEnd(18)} loud ${mid.toFixed(3)}  spread ${spread.toFixed(0)} dB  soft ${(20 * Math.log10(soft / L[3 % notes.length])).toFixed(0)} dB${said.length ? '\n' + said.join('\n') : ''}` })
})
