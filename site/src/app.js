const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)], root = document.documentElement
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches
// ---- light and dark
const saved = (() => { try { return localStorage.theme } catch { return '' } })(); if (saved) root.dataset.theme = saved
const dark = () => root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme:dark)').matches
const mark = () => root.classList.toggle('isdark', dark()); mark(); matchMedia('(prefers-color-scheme:dark)').addEventListener('change', mark)
$('.theme')?.addEventListener('click', () => { root.dataset.theme = dark() ? 'light' : 'dark'; try { localStorage.theme = root.dataset.theme } catch {} mark() })

if ($('.hero')) {
  // ---- the engine: started by the first key or click, recordings arrive when an instrument is chosen
  let ctx, node, starting; const have = new Map(), slot = new Map(), wait = {}, begun = {}; let level = 0, plays = 0
  const start = () => starting ??= (async () => {
    ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' }); ctx.resume()
    const [wasm] = await Promise.all([fetch('/assets/engine.wasm').then(r => { if (!r.ok) throw Error('engine'); return r.arrayBuffer() }), ctx.audioWorklet.addModule('/assets/worklet.js')])
    node = new AudioWorkletNode(ctx, 'band', { numberOfInputs: 0, outputChannelCount: [2], processorOptions: { wasm } }); node.connect(ctx.destination)
    node.onprocessorerror = () => { $('#tip').textContent = 'The sound stopped. Load the page again.' }; node.port.onmessage = ({ data: d }) => { if (d.level !== undefined) level = d.level; if (d.loaded !== undefined) wait[d.loaded]?.(); if (d.begun) begun[d.id]?.(d.begun) }
    call('sw_sound', .8, .5, 0)
  })().catch(e => { starting = undefined; $('#tip').textContent = 'The sound could not start here. Try a newer browser.'; throw e })
  const call = (name, ...args) => node.port.postMessage({ call: name, args })
  const files = {}, fetched = id => files[id] ??= Promise.all([fetch(`/assets/bank/${id}.json`).then(r => r.json()), fetch(`/assets/bank/${id}.pcm`).then(r => r.arrayBuffer())]).catch(e => { delete files[id]; throw e })
  /** Makes an instrument ready and gives its track. */
  const ready = id => { if (!have.has(id)) have.set(id, (async () => { await start(); const [zones, bank] = await fetched(id); const t = slot.size; slot.set(id, t); const done = new Promise(r => wait[id] = r); node.port.postMessage({ bank, zones, inst: id }, [bank]); await done; call('sw_track', t, id, 1, 0, 0); return t })().catch(e => { have.delete(id); throw e })); return have.get(id) }
  const play = async (notes, after = .06) => { const id = ++plays, t = new Promise(r => begun[id] = r); node.port.postMessage({ play: notes, wait: after, id }); return t }

  // ---- the stage
  const COL = { 13: ['#E63E72', '#0B3C5D'], 53: ['#0086A8', '#FF2E93'], 29: ['#0B8A63', '#F4FF61'], 15: ['#D9480F', '#3B0A45'], 26: ['#C40026', '#F9C80E'], 16: ['#6D28D9', '#FFB020'], 46: ['#1D4ED8', '#7CF5FF'], 14: ['#1F2937', '#7CF5FF'], 8: ['#0B7A3B', '#FFB3D1'], 54: ['#9D3BD0', '#FFE14D'] }
  const hero = $('.hero'), disc = $('#disc'), pic = $('#disc img'), tip = $('#tip'), picks = $$('.picks button'); let cur = picks[0], base = 60
  const lands = from => $$('.lands p').forEach(p => p.textContent = (from + '  ').repeat(Math.max(4, Math.ceil(60 / from.length)) * 2 >> 1 << 1))
  const show = b => { cur = b; const id = +b.dataset.id; picks.forEach(q => { q.setAttribute('aria-checked', q === b); q.tabIndex = q === b ? 0 : -1 }); const [a, c] = COL[id]; hero.style.setProperty('--c1', a); hero.style.setProperty('--c2', c); hero.style.setProperty('--t2', [1, 3, 5].reduce((s, i, k) => s + parseInt(c.slice(i, i + 2), 16) * [.3, .59, .11][k], 0) > 140 ? '#141417' : '#fff'); pic.src = `/assets/art/${id}.svg`; $('#name').textContent = b.dataset.name; disc.classList.remove('swap'); void disc.offsetWidth; disc.classList.add('swap'); lands(b.dataset.from)
    const lo = +b.dataset.low, hi = +b.dataset.high; base = 60; while (base + 12 > hi) base -= 12; while (base < lo) base += 12 }
  const choose = async (b, sound) => { let_go(); show(b); if (!sound) return; b.classList.add('wait'); try { const t = await ready(+b.dataset.id); if (cur === b) [0, 4, 7, 12].forEach((k, i) => setTimeout(() => cur === b && strike('hint' + i, k, .7, 260), i * 110)) } catch { tip.textContent = 'This instrument did not arrive. Press it again.' } finally { b.classList.remove('wait') } }
  picks.forEach((b, i) => { b.addEventListener('click', () => choose(b, true)); b.addEventListener('keydown', e => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); const n = picks[(i + d + picks.length) % picks.length]; n.focus(); choose(n, true) } }) })
  tip.textContent = 'Press the letters A to L, or tap the keys.'
  const held = new Map(), balls = [], waves = []
  async function strike(from, step, vel = .85, off) {
    const id = +cur.dataset.id, was = held.get(from); if (was) release(from)
    const me = { step, k: base + step }; held.set(from, me); const el = $(`[data-k="${step}"]`); el?.classList.add('on'); hit(step)
    try { if (!slot.has(id) || !have.has(id)) { cur.classList.add('wait'); try { await ready(id) } finally { cur && picks.forEach(b => b.classList.remove('wait')) } } const t = slot.get(id); if (held.get(from) !== me && !off) return; me.t = t; call('sw_on', t, me.k, vel) } catch { return }
    if (off) setTimeout(() => held.get(from) === me && release(from), off)
  }
  function release(from) { const h = held.get(from); if (!h) return; held.delete(from); if (h.t !== undefined) call('sw_off', h.t, h.k); if (![...held.values()].some(o => o.step === h.step)) $(`[data-k="${h.step}"]`)?.classList.remove('on') }
  function let_go() { [...held.keys()].forEach(release) }
  const CODE = { KeyA: 0, KeyW: 1, KeyS: 2, KeyE: 3, KeyD: 4, KeyF: 5, KeyT: 6, KeyG: 7, KeyY: 8, KeyH: 9, KeyU: 10, KeyJ: 11, KeyK: 12, KeyO: 13, KeyL: 14, KeyP: 15, Semicolon: 16, Quote: 17 }
  let seen = true; new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (!seen) let_go() }, { threshold: .15 }).observe(hero)
  addEventListener('keydown', e => { const k = CODE[e.code]; if (k === undefined || e.repeat || e.metaKey || e.ctrlKey || e.altKey || !seen || /INPUT|TEXTAREA/.test(e.target.tagName)) return; e.preventDefault(); strike(e.code, k, e.shiftKey ? 1 : .85) })
  addEventListener('keyup', e => release(e.code)); addEventListener('blur', let_go)
  const keys = $('#keys'), under = e => document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-k]')
  keys.addEventListener('pointerdown', e => { const b = under(e); if (!b) return; e.preventDefault(); keys.setPointerCapture(e.pointerId); strike('p' + e.pointerId, +b.dataset.k) })
  keys.addEventListener('pointermove', e => { const h = held.get('p' + e.pointerId); if (!h) return; const b = under(e); if (b && +b.dataset.k !== h.step) strike('p' + e.pointerId, +b.dataset.k) })
  for (const n of ['pointerup', 'pointercancel']) keys.addEventListener(n, e => release('p' + e.pointerId))
  $$('.k button').forEach(b => b.addEventListener('click', e => { if (e.detail === 0) strike('enter', +b.dataset.k, .85, 400) }))
  // strings and balls
  const cv = $('#strings'), g = cv.getContext('2d'); let w = 0, h = 0, s = 1; const fit = () => { s = Math.min(2, devicePixelRatio); w = hero.clientWidth; h = hero.clientHeight; cv.width = w * s; cv.height = h * s; draw() }
  const hit = step => { const t = performance.now(); waves.push({ t, step }); if (waves.length > 12) waves.shift(); if (!calm) balls.push({ t, step, a: Math.random() - .5 }); wake() }
  let running = false; const wake = () => { if (!running && !calm) { running = true; requestAnimationFrame(loop) } }, loop = () => { draw(); const t = performance.now(); while (balls.length && t - balls[0].t > 1300) balls.shift(); if (seen && (waves.some(q => t - q.t < 2400) || balls.length)) requestAnimationFrame(loop); else { running = false; disc.style.transform = pic.style.transform = '' } }
  function draw() {
    const t = performance.now(), dr = disc.getBoundingClientRect(), hr = hero.getBoundingClientRect(), cy = dr.top - hr.top + dr.height / 2, c2 = getComputedStyle(hero).getPropertyValue('--c2'); g.setTransform(s, 0, 0, s, 0, 0); g.clearRect(0, 0, w, h)
    let e = 0; for (const q of waves) e = Math.max(e, Math.exp(-(t - q.t) / 170))
    for (let j = 0; j < 4; j++) { g.beginPath(); const y = cy + (j - 1.5) * dr.height * .22; for (let x = 0; x <= w; x += 12) { let d = 0; const u = x / w; for (const q of waves) { const a = (t - q.t) / 1000 - j * .02; if (a > 0) d += w * .02 * Math.exp(-a * 2.7) * Math.min(1, a * 50) * Math.sin(Math.PI * u) * Math.sin(Math.PI * (2 + q.step % 5) * u + q.step) * Math.cos(a * (30 + q.step * 1.7)) } x ? g.lineTo(x, y + d) : g.moveTo(x, y + d) } g.lineWidth = Math.max(2, w / 640); g.globalAlpha = .85; const col = j % 2 ? c2.trim() : '#ffffff'; if (w > 760) { const f = g.createLinearGradient(w * .4, 0, w * .56, 0); f.addColorStop(0, col + '00'); f.addColorStop(1, col); g.strokeStyle = f } else g.strokeStyle = col; g.stroke() }
    for (const q of waves) { const a = (t - q.t) / 700; if (a > 1) continue; g.globalAlpha = .4 * (1 - a); g.lineWidth = w / 260; g.strokeStyle = '#fff'; g.beginPath(); g.arc(dr.left - hr.left + dr.width / 2, cy, dr.width / 2 * (1 + (1 - (1 - a) ** 3) * .8), 0, 7); g.stroke() }
    g.globalAlpha = 1; const N = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'], ky = keys.getBoundingClientRect()
    for (const b of balls) { const a = (t - b.t) / 1300, el = $(`[data-k="${b.step}"]`)?.getBoundingClientRect(); if (!el || !el.width || a > 1) continue; const x = el.left - hr.left + el.width / 2 + b.a * w * .1 * a, y = ky.top - hr.top - (1 - (1 - a) ** 3) * h * .2, r = Math.min(1, a * 9) * w * .017 + 8; g.globalAlpha = 1 - Math.max(0, a - .6) / .4; g.fillStyle = ['#FF7A1A', '#B8F028', '#FF6FB5', '#FFD21F', '#5CC8FF', '#FF3B4E', '#fff'][b.step % 7]; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.fillStyle = '#141417'; g.font = `800 ${r}px "DM Sans"`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(N[b.step % 12], x, y + r * .06) }
    g.globalAlpha = 1; if (!calm) { disc.style.transform = `scale(${1 + e * .04})`; pic.style.transform = `translateY(${-e * 4}%) rotate(${e * 4}deg)` }
  }
  show(picks[0]); new ResizeObserver(fit).observe(hero)

  // ---- the film
  const reel = $('#reel'), screen = $('.screen'); $('#bigplay').addEventListener('click', () => { reel.controls = true; reel.play() }); reel.addEventListener('play', () => { screen.classList.add('playing'); stopAll() }); reel.addEventListener('ended', () => { screen.classList.remove('playing'); reel.controls = false; reel.load() })

  // ---- radio chips
  const chips = (box, fn) => { const l = [...box.querySelectorAll('[role=radio]')]; const set = b => { l.forEach(q => { q.setAttribute('aria-checked', q === b); q.tabIndex = q === b ? 0 : -1 }); fn(+b.dataset.id, b) }; l.forEach((b, i) => { b.tabIndex = i ? -1 : 0; b.addEventListener('click', () => set(b)); b.addEventListener('keydown', e => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); const n = l[(i + d + l.length) % l.length]; n.focus(); set(n) } }) }) }
  const busy = (b, on) => b.setAttribute('aria-busy', on)

  // ---- beats
  const KIT = { 64: [['Dha', 7, '9000400040004000'], ['Na', 0, '0060006000600066'], ['Tin', 1, '0000005000000050'], ['Ge', 4, '0000000700070000'], ['Te', 2, '0404000404040040']], 67: [['Bass', 0, '9000000090000000'], ['Tone', 1, '0060060000600600'], ['Slap', 2, '0009000000090009'], ['Bell', 7, '5050050505050050'], ['Shaker', 9, '4242424242424242']], 63: [['Kick', 0, '9000900090009006'], ['Snare', 1, '0000900000009000'], ['Hi-hat', 2, '4040404040404044'], ['Open', 3, '0050005000500050'], ['Clap', 10, '0000600000006000']] }
  const CC = ['#FF5D6C', '#FFD21F', '#5CC8FF', '#B8F028', '#FF9BCB'], grid = $('#grid'), go = $('#go'), bpm = $('#bpm'); let kit = 64, on = false, cells = {}, next = 0, at = 0, tick
  const icon = go.querySelector('svg').innerHTML, build = () => { cells[kit] ??= KIT[kit].map(r => [...r[2]].map(Number)); grid.innerHTML = ''; KIT[kit].forEach(([n], r) => { const row = Object.assign(document.createElement('div'), { className: 'row' }); row.style.setProperty('--c', CC[r]); row.append(Object.assign(document.createElement('span'), { textContent: n })); cells[kit][r].forEach((v, i) => { const b = document.createElement('button'); b.type = 'button'; b.setAttribute('aria-label', `${n}, step ${i + 1}`); b.setAttribute('aria-pressed', !!v); b.onclick = async () => { const c = cells[kit][r]; c[i] = c[i] ? 0 : 8; b.setAttribute('aria-pressed', !!c[i]); if (c[i] && !on) { const k = kit, t = await ready(k); play([{ t: 0, track: t, k: KIT[k][r][1], v: .85 }], .01) } }; row.append(b) }); grid.append(row) }) }; build()
  // Notes go to the audio thread a little ahead of time, so the beat never waits for the page.
  const feed = () => { const st = 60 / bpm.value / 4; while (at < ctx.currentTime + .22) { const i = next % 16, t = slot.get(kit); const l = cells[kit].flatMap((c, r) => c[i] ? [{ t: 0, track: t, k: KIT[kit][r][1], v: c[i] / 9 }] : []); if (l.length) play(l, Math.max(0, at - ctx.currentTime)); const shown = i; setTimeout(() => { if (on) $$('.row').forEach(r => [...r.children].slice(1).forEach((b, k) => b.classList.toggle('now', k === shown))) }, (at - ctx.currentTime + (ctx.outputLatency || 0)) * 1000); at += st; next++ } }
  const beat = async want => { if (want === on) return; if (want) { stopAll(); busy(go, true); try { await ready(kit) } catch { busy(go, false); return } busy(go, false); on = true; next = 0; at = ctx.currentTime + .08; tick = setInterval(feed, 60); feed() } else { on = false; clearInterval(tick); setTimeout(() => $$('.now').forEach(b => b.classList.remove('now')), 260) } go.querySelector('span').textContent = on ? 'Stop' : 'Play'; go.querySelector('svg').innerHTML = on ? '<rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor"/>' : icon }
  go.addEventListener('click', () => beat(!on)); bpm.addEventListener('input', () => $('#bpmv').textContent = bpm.value); chips($('#beat .chips'), async (id, b) => { b.classList.add('wait'); try { await ready(id); kit = id; build(); await beat(true) } finally { b.classList.remove('wait') } })
  new IntersectionObserver(([e]) => { if (!e.isIntersecting && on) beat(false) }).observe($('#beat'))
  function stopAll() { if (on) beat(false); if (!reel.paused && document.activeElement !== reel) reel.pause() }

  // ---- the visitor's own system comes first
  { const u = navigator.userAgent, os = /iPhone|iPad|Android/.test(u) || (/Mac/.test(u) && navigator.maxTouchPoints > 1) ? '' : /Windows/.test(u) ? 'windows' : /Mac/.test(u) ? 'mac' : /Linux/.test(u) ? 'linux' : '', c = os && $(`.os [data-os=${os}]`)
    if (c) { c.classList.add('mine'); $('#mine span').textContent = 'Download for ' + c.querySelector('h3').textContent } }

  // ---- studio pictures
  const tabs = $$('[role=tab]'), pick = b => tabs.forEach(q => { const y = q === b; q.setAttribute('aria-selected', y); q.tabIndex = y ? 0 : -1; $('#' + q.getAttribute('aria-controls')).hidden = !y }); tabs.forEach((b, i) => { b.tabIndex = i ? -1 : 0; b.addEventListener('click', () => pick(b)); b.addEventListener('keydown', e => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { const n = tabs[(i + d + tabs.length) % tabs.length]; n.focus(); pick(n) } }) })
  const big = $('#big'), inside = big.querySelector('div'), open = n => { inside.replaceChildren(n); big.showModal() }; big.addEventListener('click', e => { if (e.target === big || e.target.closest('.x')) big.close() })
  $$('.shot').forEach(b => b.addEventListener('click', () => open(Object.assign(new Image, { src: `/assets/shots/${dark() ? 'dark' : 'light'}-${b.dataset.big}.jpg`, alt: b.querySelector('img').alt }))))

  // ---- all instruments
  const items = $$('#list li'), fam = $$('#fam button'), sift = () => { const q = $('#q').value.trim().toLowerCase(), f = fam.find(b => b.getAttribute('aria-pressed') === 'true').dataset.f; let n = 0; items.forEach(l => { const y = (f === 'All' || l.dataset.f === f) && l.dataset.s.includes(q); l.hidden = !y; n += y }); $('#none').hidden = n > 0 }
  $('#q').addEventListener('input', sift); fam.forEach(b => b.addEventListener('click', () => { fam.forEach(q => q.setAttribute('aria-pressed', q === b)); sift() }))
  $$('#list button').forEach(b => b.addEventListener('click', () => { const d = Object.assign(document.createElement('div'), { className: 'one' }), p = t => Object.assign(document.createElement('p'), { textContent: t }), stage = picks.find(q => q.dataset.id === b.dataset.id); d.append(Object.assign(new Image, { src: `/assets/art/${b.dataset.id}.svg`, alt: '' }), Object.assign(document.createElement('h3'), { textContent: b.querySelector('b').textContent }), p(b.querySelector('span').textContent), p(b.dataset.about), p(b.dataset.real === '1' ? 'Plays real recordings.' : 'Calculated by our sound engine.')); if (stage) { const a = Object.assign(document.createElement('button'), { className: 'btn', textContent: 'Play it here', type: 'button' }); a.onclick = () => { big.close(); scrollTo({ top: 0 }); choose(stage, true) }; d.append(a) } open(d) }))

  // ---- the agent writes
  const ASK = 'In Fruit Band, write a calm song in D minor', ask = $('#ask'), lanes = $('#lanes'), NOTES = [[14, '#5CC8FF', [[0, 2, 1], [1, 3.5, 1], [2, 5, 1], [3, 6, 1], [4, 7, 1], [5, 6, 1], [6, 5, 1], [7, 3.5, 1], [8, 1, 1], [9, 2.6, 1], [10, 4, 1], [11, 5, 1], [12, 6, 1], [13, 5, 1], [14, 4, 1], [15, 2.6, 1]]], [23, '#FF6FB5', [[0, 4, 4], [4, 6, 2], [6, 5, 2], [8, 4, 3], [11, 3, 1], [12, 2, 4]]], [25, '#B8F028', [[0, 2, 7.8], [0, 4, 7.8], [0, 6, 7.8], [8, 1, 7.8], [8, 3, 7.8], [8, 5, 7.8]]]]
  for (const [id, c, l] of NOTES) { const d = Object.assign(document.createElement('div'), { className: 'lane' }); d.append(Object.assign(new Image, { src: `/assets/art/${id}.svg`, alt: '' })); for (const [x, y, n] of l) { const u = document.createElement('u'); u.style.cssText = `left:calc(var(--l) + (98% - var(--l)) * ${x / 16});width:calc((98% - var(--l)) * ${n / 16 - .006});top:${84 - y * 11}%;background:${c};transition-delay:${x * 90}ms`; d.append(u) } lanes.append(d) }
  let wrote; const write = () => { clearInterval(wrote); $$('.lane u').forEach(u => u.classList.remove('in')); if (calm) { ask.textContent = ASK; $$('.lane u').forEach(u => u.classList.add('in')); return } let i = 0; wrote = setInterval(() => { ask.textContent = ASK.slice(0, ++i); if (i >= ASK.length) { clearInterval(wrote); $$('.lane u').forEach(u => u.classList.add('in')) } }, 42) }
  new IntersectionObserver(([e]) => { if (e.isIntersecting) write() }, { threshold: .35 }).observe($('#agents'))
}
