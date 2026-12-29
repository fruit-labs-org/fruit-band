// Packs a recording to about a third, in blocks that open on their own (src/tape.blood reads them).
// Each block: two weights that guess the next number from the last two, the step size, the last two numbers, then what the guess missed in `bits` bits.
const B = 64
const clamp = (v, a, b) => v < a ? a : v > b ? b : v
/** Packs with the fewest bits that keep the noise `want` dB below the sound around it. */
export function pack(x, n, ch, want = 56) {
  let r; for (let bits = 4; bits <= 9; bits++) { r = squeeze(x, n, ch, bits); if (r.clean >= want) break }
  return r
}
function squeeze(x, n, ch, bits) {
  const size = 4 + bits * 4, blocks = Math.floor(n / B) + 1, out = new Int16Array(blocks * ch * size), half = 1 << (bits - 1), q = new Int32Array(B), y = new Int32Array(B), best = new Int32Array(B), v = new Int32Array(B)
  const near = []; // Noise against loudness, over stretches the ear hears as one moment.
  let err = 0, pow = 0
  for (let b = 0; b < blocks; b++) {
    for (let c = 0; c < ch; c++) {
      const at = i => { const j = b * B + i; return j < 0 || j >= n ? 0 : x[j * ch + c] }
      for (let i = 0; i < B; i++) v[i] = at(i)
      const p1 = at(-1), p2 = at(-2); let r0 = 1, r1 = 0, r2 = 0, c1 = 0, c2 = 0
      for (let i = 0; i < B; i++) { const a = v[i], d = i ? v[i - 1] : p1, e = i > 1 ? v[i - 2] : i ? p1 : p2; r0 += d * d; r1 += d * e; r2 += e * e; c1 += a * d; c2 += a * e }
      r2 += 1; const det = r0 * r2 - r1 * r1, g1 = det > r0 * r2 * 1e-9 ? (c1 * r2 - c2 * r1) / det : c1 / r0, g2 = det > r0 * r2 * 1e-9 ? (c2 * r0 - c1 * r1) / det : 0
      let low = Infinity, A = 0, W = 0, S = 0
      for (const [f1, f2] of [[g1, g2], [0, 0], [c1 / r0, 0], [1.9, -.92]]) {
        const a = clamp(Math.round(f1 * 16384), -32768, 32767), w = clamp(Math.round(f2 * 512), -1023, 1023)
        let top = 0; { let h1 = p1, h2 = p2; for (let i = 0; i < B; i++) { top = Math.max(top, Math.abs(v[i] - ((a * h1 + w * 32 * h2) >> 14))); h2 = h1; h1 = v[i] } }
        let s0 = 0; while (s0 < 14 && (half << s0) - (1 << s0 >> 1) <= top) s0++
        for (let s = Math.max(0, s0 - 1); s <= Math.min(14, s0 + 1); s++) {
          let h1 = p1, h2 = p2, e2 = 0
          for (let i = 0; i < B; i++) { const g = (a * h1 + w * 32 * h2) >> 14, k = clamp(Math.round((v[i] - g) / (1 << s)), -half, half - 1), z = clamp(g + (k << s), -32768, 32767); q[i] = k; h2 = h1; h1 = z; e2 += (v[i] - z) ** 2; if (e2 >= low) break }
          if (e2 < low) { low = e2; A = a; W = w; S = s; best.set(q) }
        }
      }
      let o = (b * ch + c) * size; out[o] = A; out[o + 1] = W * 32 | S; out[o + 2] = p2; out[o + 3] = p1; o += 4
      let hold = 0, have = 0; for (let i = 0; i < B; i++) { hold |= (best[i] + half) << have; have += bits; while (have >= 16) { out[o++] = hold & 65535; hold >>>= 16; have -= 16 } }
      err += low; for (let i = 0; i < B; i++) pow += v[i] * v[i]
    }
    if (b % 24 === 23 || b === blocks - 1) { if (pow > 0) near.push([10 * Math.log10((pow + 1) / (err + 1e-3)), pow]); err = pow = 0 }
  }
  // The loudest moment sets what can be heard: a stretch 40 dB below it may be 40 dB nearer to its own noise, less a third to stay safe.
  const top = near.reduce((a, p) => Math.max(a, p[1]), 1), all = near.map(([d, p]) => d + Math.min(30, 6.7 * Math.log10(top / p))).sort((a, b) => a - b)
  return { data: out, bits, clean: all[Math.floor(all.length * .03)] ?? 99 }
}
