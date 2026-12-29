// Loads the Blood engine twice: once on the audio thread for playing, once here for names, chords and saving.
const RATE = 48000

export async function openEngine() {
  const wasm = await (await fetch('swara.wasm')).arrayBuffer()
  const module = await WebAssembly.compile(wasm)
  const instance = async () => {
    const { exports: x } = await WebAssembly.instantiate(module, {})
    x.__wasm_call_ctors?.()
    return x
  }
  const x = await instance()
  const text = (write, room = 65536) => {
    const p = x.blood_alloc(room, 16) >>> 0
    const n = write(p, room)
    const out = new TextDecoder().decode(new Uint8Array(x.memory.buffer, p, n))
    x.blood_free(p, room)
    return out
  }
  const book = JSON.parse(text((p, n) => x.sw_book(p, n)))
  const listeners = { status() {}, notes() {}, error() {} }
  const waiting = []
  let ctx, node

  async function start() {
    ctx = new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' })
    await ctx.audioWorklet.addModule('worklet.js')
    node = new AudioWorkletNode(ctx, 'swara', { numberOfInputs: 0, outputChannelCount: [2], processorOptions: { wasm } })
    node.port.onmessage = ({ data }) => {
      if (data.status) listeners.status(data.status)
      if (data.notes) listeners.notes(data.notes)
      if (data.error) listeners.error(data.error)
    }
    node.onprocessorerror = () => listeners.error('The audio thread stopped.')
    node.connect(ctx.destination)
    waiting.splice(0).forEach(m => node.port.postMessage(m))
  }
  const send = m => node ? node.port.postMessage(m) : waiting.push(m)

  return {
    book, listeners, start,
    /** Browsers keep sound off until the first key or click. */
    wake: () => { if (ctx && ctx.state !== 'running') ctx.resume() },
    running: () => ctx?.state === 'running',
    lag: () => (ctx?.baseLatency || 0) + (ctx?.outputLatency || 0),
    call: (name, ...args) => send({ call: 'sw_' + name, args }),
    notes: words => send({ kind: 'notes', words }),
    beat: (on, words) => send({ kind: 'beat', on, words }),
    chordName: (classes, bass) => text((p, n) => x.sw_chord_name(classes, bass, p, n), 64),

    /** Plays the whole song into a WAV file, faster than real time. `setup(call, put)` prepares the engine. */
    async record(setup, onProgress) {
      const w = await instance(), size = w.sw_size(), e = w.blood_alloc(size, 16) >>> 0
      new Uint8Array(w.memory.buffer, e, size).fill(0)
      w.sw_init(e)
      const put = words => { const p = w.blood_alloc(Math.max(words.length * 4, 16), 16) >>> 0; new Uint32Array(w.memory.buffer, p, words.length).set(words); return p }
      const seconds = setup((name, ...args) => w['sw_' + name](e, ...args), put)
      const N = 4096, l = w.blood_alloc(N * 4, 16) >>> 0, r = w.blood_alloc(N * 4, 16) >>> 0, out = w.blood_alloc(N * 4, 16) >>> 0
      const blocks = Math.ceil((seconds + 3) * RATE / N), pcm = new Uint8Array(blocks * N * 4)
      let last = performance.now()
      for (let b = 0; b < blocks; b++) {
        w.sw_render(e, l, N, r, N)
        w.sw_pcm(l, N, r, N, Math.min(1, (blocks - b) / 12), out, N * 4)
        pcm.set(new Uint8Array(w.memory.buffer, out, N * 4), b * N * 4)
        if (performance.now() - last > 40) { onProgress(b / blocks); await new Promise(f => setTimeout(f)); last = performance.now() }
      }
      const head = new DataView(new ArrayBuffer(44)), put4 = (at, s) => [...s].forEach((c, i) => head.setUint8(at + i, c.charCodeAt(0)))
      put4(0, 'RIFF'); head.setUint32(4, 36 + pcm.length, true); put4(8, 'WAVEfmt ')
      head.setUint32(16, 16, true); head.setUint16(20, 1, true); head.setUint16(22, 2, true)
      head.setUint32(24, RATE, true); head.setUint32(28, RATE * 4, true); head.setUint16(32, 4, true); head.setUint16(34, 16, true)
      put4(36, 'data'); head.setUint32(40, pcm.length, true)
      return new Blob([head, pcm], { type: 'audio/wav' })
    },
  }
}
