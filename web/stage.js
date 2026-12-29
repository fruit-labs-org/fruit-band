// The moving picture above the keys: strings swing, holes close, bars ring, notes rise.
const TAU = Math.PI * 2
// Real trumpet fingering, going down from concert B flat.
const VALVES = ['', '2', '1', '12', '23', '', '2', '1', '', '2', '1', '12']

export function createStage(canvas, view) {
  const g = canvas.getContext('2d')
  let W = 0, H = 0, live = []
  const fit = () => {
    const d = Math.min(devicePixelRatio || 1, 2), b = canvas.getBoundingClientRect()
    W = b.width; H = b.height
    canvas.width = Math.round(W * d); canvas.height = Math.round(H * d); g.setTransform(d, 0, 0, d, 0, 0)
  }
  new ResizeObserver(fit).observe(canvas); fit()
  const now = () => performance.now() / 1000
  const round = (x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); }

  function ribbons(t, c) {
    for (const n of live) {
      const k = view.keyBox(n.note); if (!k) continue
      const speed = H * .42, bottom = H - (n.off ? (t - n.off) * speed : 0), top = H - (t - n.on) * speed
      g.globalAlpha = (.35 + n.vel * .65) * Math.max(0, Math.min(1, bottom / (H * .6)))
      g.fillStyle = c
      round(k.x + 2, top, k.w - 4, Math.max(bottom - top, 4), Math.min(6, k.w / 3)); g.fill()
    }
    g.globalAlpha = 1
  }

  function strings(t, c, inst, bowed) {
    const n = bowed ? 4 : 6, x0 = W * .04, x1 = W * .96, top = H * .2, gap = H * .6 / (n - 1)
    const low = Math.max(inst.low, 28), step = Math.max(4, Math.round((inst.high - low) / (n + 1)))
    g.fillStyle = '#3a2116'; round(x0 - 10, top - gap * .55, x1 - x0 + 20, gap * (n - 1) + gap * 1.1, 10); g.fill()
    const fret = f => x0 + (x1 - x0) * 1.12 * (1 - 2 ** (-f / 12))
    g.fillStyle = 'rgba(230,205,160,.34)'
    if (!bowed) for (let f = 1; f < 20; f++) if (fret(f) < x1 - 20) g.fillRect(fret(f), top - gap * .55, 2, gap * (n - 1) + gap * 1.1)
    const on = Array(n).fill(null)
    for (const e of live) { const s = Math.max(0, Math.min(n - 1, Math.floor((e.note - low) / step))); on[s] = e }
    for (let s = 0; s < n; s++) {
      const y = top + gap * (n - 1 - s), e = on[s]
      const from = e ? Math.min(fret(Math.max(0, e.note - low - s * step)) - (e.note > low + s * step ? 6 : 0), x1 - 60) : x0
      const age = e ? t - e.on : 9, swing = !e ? 0 : bowed ? (e.off ? Math.exp(-(t - e.off) * 9) : 1) * 5 : Math.exp(-age * (e.off ? 3.4 : 1.3)) * 11
      const a = swing * (e?.vel || 0) * Math.sin(t * 74 + s)
      g.strokeStyle = e && swing > .3 ? c : 'rgba(236,224,200,.75)'; g.lineWidth = 1 + (n - s) * .45
      g.beginPath(); g.moveTo(x0, y); g.lineTo(from, y); g.quadraticCurveTo((from + x1) / 2, y + a * 2, x1, y); g.stroke()
      if (e && !e.off) { g.fillStyle = c; g.beginPath(); g.arc(Math.max(from - 2, x0 + 4), y, Math.min(9, gap * .36), 0, TAU); g.fill() }
      if (e && bowed && !e.off) {
        const bx = x1 - W * .12, slide = Math.sin(age * 3.2) * H * .16
        g.strokeStyle = '#efe4cd'; g.lineWidth = 3; g.beginPath(); g.moveTo(bx - 12, y - H * .3 + slide); g.lineTo(bx + 12, y + H * .3 + slide); g.stroke()
        g.strokeStyle = '#8a4a22'; g.lineWidth = 4; g.beginPath(); g.moveTo(bx - 4, y - H * .31 + slide); g.lineTo(bx + 21, y + H * .3 + slide); g.stroke()
      }
    }
  }

  function wind(t, c, inst, brass) {
    const e = live.findLast(n => !n.off) || live.at(-1), on = e && !e.off
    const y = H * .5, h = Math.min(H * .2, 44), x0 = W * .06, x1 = W * .74
    const metal = brass ? '#d9a63c' : inst.tube || '#c9964a'
    if (e) {
      const len = Math.max(16, 2600 / (440 * 2 ** ((e.note - 69) / 12)) * 14), power = on ? 1 : Math.exp(-(t - e.off) * 7)
      g.strokeStyle = c; g.lineWidth = 3
      for (let i = 0; i < 9; i++) {
        const d = ((t * 150 + i * len) % (len * 9)), a = power * Math.max(0, 1 - d / (W * .22))
        if (a <= 0) continue
        g.globalAlpha = a * e.vel; g.beginPath(); g.arc(x1 - 6, y, 26 + d, -.62, .62); g.stroke()
      }
      g.globalAlpha = 1
    }
    g.fillStyle = metal
    round(x0, y - h / 2, x1 - x0, h, h / 2); g.fill()
    if (brass) { g.beginPath(); g.moveTo(x1 - W * .16, y - h / 2); g.quadraticCurveTo(x1 - 20, y - h / 2, x1, y - H * .36); g.lineTo(x1, y + H * .36); g.quadraticCurveTo(x1 - 20, y + h / 2, x1 - W * .16, y + h / 2); g.fill()
      g.fillStyle = '#9b7120'; g.beginPath(); g.ellipse(x1, y, 9, H * .36, 0, 0, TAU); g.fill() }
    g.fillStyle = 'rgba(255,255,255,.22)'; round(x0 + 8, y - h * .36, x1 - x0 - W * .17, h * .16, 4); g.fill()
    if (brass) {
      const press = on ? VALVES[(22 - e.note % 12) % 12] : ''
      for (let i = 0; i < 3; i++) { const x = x0 + W * (.2 + i * .075), down = press.includes(i + 1) ? h * .5 : 0
        g.fillStyle = '#b98a2a'; round(x, y - h * 1.1, W * .045, h * 2.2, 8); g.fill()
        g.fillStyle = down ? c : '#f4ecd8'; round(x + 3, y - h * 1.75 + down, W * .045 - 6, h * .3, 6); g.fill(); g.fillRect(x + W * .0225 - 3, y - h * 1.6 + down, 6, h * .5 - down * .8) }
    } else {
      const holes = 7, place = on ? ((e.note - inst.low) % 12 + 12) % 12 : 11, shut = on ? Math.round(holes - place * holes / 12) : 0
      for (let i = 0; i < holes; i++) { const x = x0 + (x1 - x0) * (.3 + i * .092)
        g.fillStyle = '#1c1512'; g.beginPath(); g.arc(x, y, h * .22, 0, TAU); g.fill()
        if (i < shut) { g.fillStyle = c; g.beginPath(); g.arc(x, y, h * .34, 0, TAU); g.fill() } }
      g.fillStyle = '#1c1512'; g.beginPath(); g.ellipse(x0 + (x1 - x0) * .1, y, h * .3, h * .18, 0, 0, TAU); g.fill()
    }
  }

  function mallets(t, c, inst) {
    const hit = new Map(live.map(n => [n.note, n]))
    const [lo, hi] = view.range()
    g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(0, H * .3, W, 5); g.fillRect(0, H * .74, W, 5)
    for (let n = lo; n <= hi; n++) {
      const k = view.keyBox(n); if (!k) continue
      const e = hit.get(n), age = e ? t - e.on : 9, p = (n - lo) / (hi - lo), glow = Math.exp(-age * 2.4), h = H * (.78 - p * .34) * (k.black ? .6 : 1)
      const y = (H - h) / 2 - (k.black ? H * .1 : 0) + Math.sin(age * 40) * Math.exp(-age * 9) * 6
      g.fillStyle = inst.bar || '#c7d2d6'; g.globalAlpha = n < inst.low || n > inst.high ? .25 : k.black ? .7 : .92
      round(k.x + 2, y, k.w - 4, h, 4); g.fill()
      if (glow > .02) { g.globalAlpha = glow; g.fillStyle = c; round(k.x + 2, y, k.w - 4, h, 4); g.fill()
        g.strokeStyle = c; g.lineWidth = 2; g.globalAlpha = glow * .6; g.beginPath(); g.arc(k.x + k.w / 2, H / 2, 12 + age * 90, 0, TAU); g.stroke() }
      g.globalAlpha = 1
    }
  }

  return {
    on(note, vel) { live = live.filter(n => n.note !== note || n.off); live.push({ note, vel, on: now() }) },
    off(note) { for (const n of live) if (n.note === note && !n.off) n.off = now() },
    clear() { live = [] },
    draw(inst, color) {
      const t = now()
      live = live.filter(n => t - (n.off || t) < 3).slice(-60)
      g.clearRect(0, 0, W, H)
      if (!W || !H) return
      const f = inst.family
      if (f === 'Plucked strings') strings(t, color, inst, false)
      else if (f === 'Bowed strings') strings(t, color, inst, true)
      else if (f === 'Flutes') wind(t, color, inst, false)
      else if (f === 'Reeds and brass') wind(t, color, inst, /Trumpet|Trombone|Horn|Tuba/.test(inst.name))
      else if (f === 'Bells and mallets') mallets(t, color, inst)
      else ribbons(t, color)
    },
  }
}
