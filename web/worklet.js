// Runs the Blood engine on the browser's audio thread.
class Swara extends AudioWorkletProcessor {
  constructor({ processorOptions }) {
    super()
    const { exports: x } = new WebAssembly.Instance(new WebAssembly.Module(processorOptions.wasm), {})
    x.__wasm_call_ctors?.()
    this.x = x
    const size = x.sw_size()
    this.e = x.blood_alloc(size, 16) >>> 0
    new Uint8Array(x.memory.buffer, this.e, size).fill(0)
    x.sw_init(this.e)
    this.l = x.blood_alloc(512, 16) >>> 0
    this.r = x.blood_alloc(512, 16) >>> 0
    this.st = x.blood_alloc(32, 16) >>> 0
    this.words = 8000 * 4
    this.data = x.blood_alloc(this.words * 4, 16) >>> 0
    this.version = 0
    this.tick = 0
    this.dead = false
    this.port.onmessage = ({ data }) => this.guard(() => this.receive(data))
    this.port.postMessage({ ready: true })
  }
  guard(fn) {
    if (this.dead) return
    try { fn() } catch (err) { this.dead = true; this.port.postMessage({ error: String(err) }) }
  }
  receive(m) {
    if (m.call) return this.x[m.call](this.e, ...m.args)
    new Uint32Array(this.x.memory.buffer, this.data, m.words.length).set(m.words)
    if (m.kind === 'notes') this.x.sw_write_notes(this.e, this.data, m.words.length)
    if (m.kind === 'beat') this.x.sw_beat(this.e, m.on, this.data, m.words.length)
  }
  process(_, [out]) {
    this.guard(() => {
      const n = out[0].length, x = this.x
      x.sw_render(this.e, this.l, n, this.r, n)
      out[0].set(new Float32Array(x.memory.buffer, this.l, n))
      out[1]?.set(new Float32Array(x.memory.buffer, this.r, n))
      if (++this.tick % 6) return
      x.sw_status(this.e, this.st, 8)
      const status = new Float32Array(x.memory.buffer.slice(this.st, this.st + 32))
      let notes
      if (status[3] !== this.version) {
        this.version = status[3]
        const count = x.sw_read_notes(this.e, this.data, this.words)
        notes = new Uint32Array(x.memory.buffer.slice(this.data, this.data + count * 16))
      }
      this.port.postMessage({ status, notes })
    })
    return !this.dead
  }
}
registerProcessor('swara', Swara)
