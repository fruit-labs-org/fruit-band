// The Blood engine on the browser's audio thread, with packed recordings that arrive one instrument at a time.
const WORDS = 16, ROOM = 48 << 20 // bytes for all recordings of the page
class Band extends AudioWorkletProcessor {
  constructor({ processorOptions: o }) {
    super()
    const x = this.x = new WebAssembly.Instance(new WebAssembly.Module(o.wasm), {}).exports
    x.__wasm_call_ctors?.()
    const size = x.sw_size()
    this.e = x.blood_alloc(size, 16) >>> 0
    new Uint8Array(x.memory.buffer, this.e, size).fill(0)
    x.sw_init(this.e)
    this.l = x.blood_alloc(512, 16) >>> 0; this.r = x.blood_alloc(512, 16) >>> 0
    this.table = x.blood_alloc(2048 * WORDS * 4, 16) >>> 0
    this.zones = []; this.later = []; this.pool = x.blood_alloc(ROOM, 16) >>> 0; this.used = 0; this.level = 0; this.n = 0
    this.port.onmessage = ({ data }) => this.receive(data)
  }
  receive(m) {
    const x = this.x
    if (m.call) x[m.call](this.e, ...m.args)
    else if (m.clear) this.later = []
    else if (m.play) { const t0 = currentTime + (m.wait ?? .05); this.later.push(...m.play.map(p => ({ ...p, t: t0 + p.t }))); this.later.sort((a, b) => a.t - b.t); this.port.postMessage({ begun: t0, id: m.id }) }
    else if (m.bank) {
      // The recordings lie one after another; the table says where each begins.
      const n = m.bank.byteLength; if (this.used + n > ROOM) return
      new Uint8Array(x.memory.buffer, this.pool + this.used, n).set(new Uint8Array(m.bank))
      for (const z of m.zones) { const c = z.slice(); c[7] += this.used / 2; this.zones.push(c) }
      this.used += n + 15 & ~15
      this.zones.sort((a, b) => a[0] - b[0])
      const d = new DataView(x.memory.buffer, this.table)
      this.zones.forEach((z, k) => z.forEach((v, j) => j >= 11 && j <= 13 ? d.setFloat32((k * WORDS + j) * 4, v, true) : d.setUint32((k * WORDS + j) * 4, v, true)))
      x.sw_zones(this.e, this.table, this.zones.length)
      this.port.postMessage({ loaded: m.inst })
    }
  }
  process(_, [out]) {
    const n = out[0].length, x = this.x, now = currentTime + n / sampleRate
    while (this.later.length && this.later[0].t < now) { const p = this.later.shift(); p.v ? x.sw_on(this.e, p.track, p.k, p.v) : x.sw_off(this.e, p.track, p.k) }
    x.sw_render_bank(this.e, this.l, n, this.r, n, this.l, 0, this.pool, ROOM >> 1)
    const l = new Float32Array(x.memory.buffer, this.l, n), r = new Float32Array(x.memory.buffer, this.r, n)
    out[0].set(l); out[1]?.set(r)
    for (let i = 0; i < n; i += 4) this.level = Math.max(this.level, Math.abs(l[i]))
    if (++this.n % 8 === 0) { this.port.postMessage({ level: this.level }); this.level = 0 }
    return true
  }
}
registerProcessor('band', Band)
