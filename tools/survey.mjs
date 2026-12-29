// Measures loudness/peak/pitch/release of every instrument, in 4 parallel parts, then the processor load on its own.
// Run: node tools/survey.mjs
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { open, rms, loud, cents } from './engine.mjs'
const f = n => 440 * 2 ** ((n - 69) / 12)
const part = process.argv[2]
if (part === undefined) {
  const outs = await Promise.all([0, 1, 2, 3].map(i => new Promise((done, fail) => {
    let out = ''; const c = spawn(process.execPath, [fileURLToPath(import.meta.url), i], { stdio: ['ignore', 'pipe', 'inherit'] })
    c.stdout.on('data', d => { out += d }); c.on('close', code => code ? fail(new Error('part ' + i + ' failed')) : done(out))
  })))
  console.log(outs.join('').trim().split('\n').sort((a, b) => parseInt(a) - parseInt(b)).join('\n'))
}
else for (let id = +part; id < 72; id += 4) {
  const row = [id]
  const kit = id >= 62
  for (const n of kit ? [0, 1, 3, 7, 11] : [36, 48, 60, 72, 84]) {
    const { x, e, render } = await open()
    x.sw_track(e, 0, id, 1, 0, 0); x.sw_sound(e, 1, 0, 0); x.sw_on(e, 0, n, 0.8)
    const [L] = render(1.2); x.sw_off(e, 0, n); const [T] = render(1.2)
    const bad = L.some(v => !Number.isFinite(v)); let pk = 0; for (const v of L) pk = Math.max(pk, Math.abs(v))
    row.push(`${loud(L).toFixed(3)}/${pk.toFixed(2)}` + (kit ? '' : `/${cents(L, f(n), 12000, 24000)}c/rel${rms(T, 48000).toFixed(4)}`) + (bad ? ' NaN!' : ''))
  }
  console.log(row.join('  '))
}
if (part !== undefined) process.exit()
const { x, e, render, status } = await open()
for (const [name, id] of [['piano', 0], ['strings', 25], ['sitar', 15]]) {
  x.sw_quiet(e); render(3); x.sw_track(e, 0, id, 1, 0, 0)
  for (let i = 0; i < 16; i++) x.sw_on(e, 0, 36 + i * 3, 0.8)
  const t = performance.now(); render(2); console.log(name, '16 notes:', ((performance.now() - t) / 20).toFixed(1) + '% of one core', status()[6])
}
