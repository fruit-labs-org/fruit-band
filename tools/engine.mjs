// Runs the compiled Blood engine in Node, for measuring and testing.
import fs from 'node:fs'
const url = new URL('../web/swara.wasm', import.meta.url)
const module = await WebAssembly.compile(fs.readFileSync(url))
export async function open() {
  const { exports: x } = await WebAssembly.instantiate(module, {})
  x.__wasm_call_ctors?.()
  const size = x.sw_size()
  const e = x.blood_alloc(size, 16) >>> 0
  new Uint8Array(x.memory.buffer, e, size).fill(0)
  x.sw_init(e)
  const N = 128, l = x.blood_alloc(N * 4, 16) >>> 0, r = x.blood_alloc(N * 4, 16) >>> 0
  const st = x.blood_alloc(64, 16) >>> 0
  const render = secs => {
    const blocks = Math.ceil(secs * 48000 / N), L = new Float32Array(blocks * N), R = new Float32Array(blocks * N)
    for (let b = 0; b < blocks; b++) {
      x.sw_render(e, l, N, r, N)
      L.set(new Float32Array(x.memory.buffer, l, N), b * N); R.set(new Float32Array(x.memory.buffer, r, N), b * N)
    }
    return [L, R]
  }
  const words = arr => { const p = x.blood_alloc(arr.length * 4, 16) >>> 0; new Uint32Array(x.memory.buffer, p, arr.length).set(arr); return p }
  const status = () => { x.sw_status(e, st, 8); return [...new Float32Array(x.memory.buffer, st, 8)] }
  return { x, e, render, words, status, size }
}
export const rms = (a, from = 0, to = a.length) => { let s = 0; for (let i = from; i < to; i++) s += a[i] * a[i]; return Math.sqrt(s / (to - from)) }
/** Loudness with low bass counted less, as the ear does. */
export function loud(a) {
  let y = 0, x1 = 0, best = 0; const k = Math.exp(-2 * Math.PI * 150 / 48000), b = new Float32Array(a.length)
  for (let i = 0; i < a.length; i++) { y = k * (y + a[i] - x1); x1 = a[i]; b[i] = y + a[i] * 0.25 }
  for (let i = 0; i + 9600 <= a.length; i += 2400) best = Math.max(best, rms(b, i, i + 9600))
  return best
}
/** Pitch near `f`, by scanning for the strongest match of a windowed sine sum. */
export function cents(a, f, from, len, harmonics = 1) {
  let best = -1, at = 0
  const power = c => { let tot = 0
    for (let h = 1; h <= harmonics; h++) { const w = 2 * Math.PI * f * h * 2 ** (c / 1200) / 48000; let re = 0, im = 0
      for (let i = 0; i < len; i++) { const g = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / len); re += a[from + i] * g * Math.cos(w * i); im += a[from + i] * g * Math.sin(w * i) }
      tot += re * re + im * im } return tot }
  for (let c = -60; c <= 60; c += 4) { const p = power(c); if (p > best) { best = p; at = c } }
  for (let c = at - 4; c <= at + 4; c += 0.5) { const p = power(c); if (p > best) { best = p; at = c } }
  return at
}
