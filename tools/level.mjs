// Measures every instrument and rewrites src/loudness.blood so all sound equally loud.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import fs from 'node:fs'
import { open, loud } from './engine.mjs'
const TOTAL = 72, KIT = 62, WORKERS = 4
const file = new URL('../src/loudness.blood', import.meta.url)
if (isMainThread) {
  const old = Object.fromEntries([...fs.readFileSync(file, 'utf8').matchAll(/^\s+(\d+) => ([\d.]+),/gm)].map(m => [m[1], +m[2]]))
  const parts = await Promise.all(Array.from({ length: WORKERS }, (_, w) => new Promise((ok, no) => {
    const t = new Worker(new URL(import.meta.url), { workerData: w }); t.on('message', ok); t.on('error', no) })))
  const got = Object.assign({}, ...parts), rows = []
  for (let i = 0; i < TOTAL; i++) rows.push(`        ${i} => ${Math.min(4, (old[i] ?? 0.5) * (i >= KIT ? 0.2 : 0.11) / got[i]).toFixed(3)},`)
  fs.writeFileSync(file, `namespace swara

/// Makes every instrument equally loud. Written by tools/level.mjs.
pub fn loudness(id: u32) -> f32 {
    match id {
${rows.join('\n')}
        _ => 0.5,
    }
}
`)
  console.log(rows.map(r => r.trim()).join(' '))
} else {
  const out = {}
  for (let id = workerData; id < TOTAL; id += WORKERS) {
    const v = []
    for (const n of id >= KIT ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] : [48, 55, 60, 67, 72]) {
      const { x, e, render } = await open()
      x.sw_track(e, 0, id, 1, 0, 0); x.sw_sound(e, 1, 0, 0); x.sw_on(e, 0, n, 0.8); v.push(loud(render(0.9)[0]))
    }
    v.sort((a, b) => b - a)
    out[id] = id >= KIT ? (v[0] + v[1] + v[2]) / 3 : v.reduce((a, b) => a + b) / v.length
  }
  parentPort.postMessage(out)
}
