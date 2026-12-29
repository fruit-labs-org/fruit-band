import { openEngine } from './audio.js'
import { icons, instrumentArt, effectArt } from './icons.js'
import { notesFor, chordNotes, labels, keyLabel, PAD_KEYS, CHORD_KEYS } from './keymap.js'
import { createStage } from './stage.js'

const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)]
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n }
const art = (id, cls = 'pic') => `<span class="${cls}">${instrumentArt[id]}</span>`
const paint = (root = document) => root.querySelectorAll('[data-icon]').forEach(n => { n.innerHTML = icons[n.dataset.icon] + n.innerHTML; if (n.title && !n.ariaLabel) n.ariaLabel = n.title; delete n.dataset.icon })
const setIcon = (n, name) => { n.innerHTML = icons[name] }
const clamp = (x, a, b) => Math.max(a, Math.min(b, x))

const PPQ = 480, BAR = PPQ * 4, MAX_TRACKS = 8, KIT = 62
const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']
const noteName = n => NAMES[n % 12] + (Math.floor(n / 12) - 1)
const isBlack = n => [1, 3, 6, 8, 10].includes(n % 12)
const COLORS = { 'Keys': '#4fc3a4', 'Plucked strings': '#e9a13b', 'Bowed strings': '#e07a4f', 'Flutes': '#5db4e0', 'Reeds and brass': '#dfb93f', 'Bells and mallets': '#a792ee', 'Voice and synth': '#ea7fa8', 'Drums': '#ee6a50', 'Sound effects': '#86c95f' }
const SHORT = { 'Plucked strings': 'Plucked', 'Bowed strings': 'Bowed', 'Reeds and brass': 'Reeds, brass', 'Bells and mallets': 'Bells', 'Voice and synth': 'Synth', 'Sound effects': 'Effects' }
const TUBES = { Flute: '#c3cdd1', Shakuhachi: '#c9973f', 'Tin Whistle': '#d7b24a', Ocarina: '#4b7f8c', Clarinet: '#4a4441', Oboe: '#6b4332', Nadaswaram: '#7b4a35', Shehnai: '#9a5a32', Bagpipes: '#6b5a50', Harmonica: '#b9c4c9', Didgeridoo: '#9a5326', Saxophone: '#d9a63c' }
const BARS = { Marimba: '#a9603a', Xylophone: '#d9a869', Kalimba: '#cfd8dc', Handpan: '#8b776a', Gamelan: '#d3a136', 'Tubular Bells': '#d9b04a', 'Singing Bowl': '#c99a35' }

const engine = await openEngine().catch(fail)
const { instruments, scales: allScales, tunes } = engine.book
const scales = allScales.filter(s => s.steps.length < 12)
instruments.forEach((x, id) => Object.assign(x, { id, tube: TUBES[x.name], bar: BARS[x.name], pads: id >= KIT ? x.about.split(',') : null }))
const color = id => COLORS[instruments[id].family]

function fail(err) {
  $('#loading').textContent = 'The sound engine could not start. Please reload, or try a current Chrome, Edge, Firefox or Safari.'
  throw err
}

// ---- What the page remembers ------------------------------------------------------

const read = (k, fallback) => { try { return { ...fallback, ...JSON.parse(localStorage.getItem(k)) } } catch { return fallback } }
const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { toast('This browser has no room left to keep your song. Save it as a file.') } }

const pref = read('swara.pref', { inst: 0, mode: 'piano', octave: 3, root: 0, scale: 0, touch: .75, room: .45, volume: .8, tab: 'tracks', slots: [0, 9, 22, 29, 62, 64] })
const emptyBeat = () => ({ on: false, kit: 62, vol: .9, pads: [0, 1, 2, 3, 10, 4, 6, 7], cells: Array(128).fill(0) })
const emptySong = () => ({ name: 'My song', bpm: 100, bars: 4, snap: 120, swing: 0, metro: true, loop: true, tracks: [], beat: emptyBeat(), notes: [] })
let song = checkSong(read('swara.song', emptySong())) || emptySong()
let selected = null            // the track that Record adds to; null makes a new one
let status = { pos: 0, playing: false, recording: false }
let undoStack = [], redoStack = [], beforeTake = null

/** Accepts only well-formed songs, so a broken file cannot break the page. */
function checkSong(s) {
  try {
    const num = (v, a, b, d) => Number.isFinite(+v) ? clamp(+v, a, b) : d, inst = v => Math.round(num(v, 0, instruments.length - 1, 0))
    if (!Array.isArray(s.tracks) || !Array.isArray(s.notes)) return null
    const tracks = s.tracks.slice(0, MAX_TRACKS).map(t => ({ id: Math.round(num(t.id, 1, 8, 1)), inst: inst(t.inst), vol: num(t.vol, 0, 1.5, 1), muted: !!t.muted, solo: !!t.solo }))
    const ids = new Set(tracks.map(t => t.id)); if (ids.size !== tracks.length) return null
    const b = s.beat || {}
    return {
      name: String(s.name || 'My song').slice(0, 80), bpm: Math.round(num(s.bpm, 30, 260, 100)), bars: Math.round(num(s.bars, 1, 64, 4)), snap: num(s.snap, 0, 480, 120), swing: num(s.swing, 0, .6, 0), metro: !!s.metro, loop: s.loop !== false, tracks,
      beat: { on: !!b.on, kit: Math.max(KIT, inst(b.kit ?? KIT)), vol: num(b.vol, 0, 1.5, .9), pads: Array.from({ length: 8 }, (_, i) => Math.round(num(b.pads?.[i], 0, 11, i))), cells: Array.from({ length: 128 }, (_, i) => Math.round(num(b.cells?.[i], 0, 2, 0))) },
      notes: s.notes.slice(0, 8000).map(n => n.map(Number)).filter(n => n.length === 5 && n.every(v => Number.isInteger(v) && v >= 0) && n[2] < 128 && ids.has(n[3])),
    }
  } catch { return null }
}

// ---- Song and engine --------------------------------------------------------------

// A note is [start, length, pitch, track, loudness].
const packNotes = notes => Uint32Array.from(notes.flatMap(([at, dur, n, t, v]) => [at, dur, n + t * 256, v]))
const packBeat = b => Uint32Array.from(b.cells, (v, i) => v ? b.pads[i >> 4] * 256 + (v === 2 ? 120 : 78) : 0)
const silent = t => t.muted || (song.tracks.some(x => x.solo) && !t.solo)
const trackById = id => song.tracks.find(t => t.id === id)

function sendSetup(call) {
  call('song', song.bpm, song.bars, +song.loop, +song.metro, song.snap, song.swing)
  for (const t of song.tracks) call('track', t.id, t.inst, t.vol, +silent(t), 0)
  call('track', 9, song.beat.kit, song.beat.vol, +(song.tracks.some(x => x.solo)), 0)
}
const sendSound = () => engine.call('sound', pref.volume, pref.room, engine.lag())
function sendSong() { sendSetup(engine.call); engine.beat(+song.beat.on, packBeat(song.beat)) }
const sendNotes = () => engine.notes(packNotes(song.notes))

const snapshot = () => JSON.stringify(song)
function remember(before = snapshot()) { undoStack.push(before); if (undoStack.length > 60) undoStack.shift(); redoStack = []; drawHistory() }
function restore(text) { song = JSON.parse(text); if (!trackById(selected)) selected = null; sendSong(); sendNotes(); keep(); drawSong() }
function undo() { if (status.recording) return; if (undoStack.length) { redoStack.push(snapshot()); restore(undoStack.pop()); drawHistory() } }
function redo() { if (status.recording) return; if (redoStack.length) { undoStack.push(snapshot()); restore(redoStack.pop()); drawHistory() } }
const drawHistory = () => { $('#undo').disabled = !undoStack.length; $('#redo').disabled = !redoStack.length }
let keepTimer
const keep = () => { clearTimeout(keepTimer); keepTimer = setTimeout(() => store('swara.song', song), 300) }
const keepPref = () => store('swara.pref', pref)
/** Changes the song, with undo. */
function edit(change, notesToo) { remember(); change(); sendSong(); if (notesToo) sendNotes(); keep(); drawSong() }

let asked = null   // what we last told the engine; older reports still on their way are skipped
engine.listeners.status = s => {
  if (asked) {
    if ((s[1] === 1) !== asked.playing || (s[2] === 1) !== asked.recording) { if (performance.now() - asked.at < 600) return }
    asked = null
  }
  const was = status
  status = { pos: s[0], playing: s[1] === 1, recording: s[2] === 1, peak: s[5] }
  if (was.playing !== status.playing || was.recording !== status.recording) {
    if (was.recording && !status.recording && beforeTake) endTake()
    drawTransport()
  }
}
engine.listeners.notes = words => {
  const out = []
  for (let i = 0; i < words.length; i += 4) out.push([words[i], words[i + 1], words[i + 2] % 256, words[i + 2] >> 8, words[i + 3] % 256])
  // Only a recording changes notes on the engine's side; anything else is an echo of what we sent.
  if (beforeTake) { song.notes = out; drawLanes(); drawRoll() }
}
engine.listeners.error = msg => { console.error(msg); toast('The sound engine stopped. Reload the page; your song is safe.') }

async function play(record = false) {
  engine.wake()
  if (status.playing && !record) return stop()
  if (record && status.recording) return stop()
  if (record) {
    if (beforeTake) return   // the last take is still being put away
    const before = snapshot()
    if (!armTrack()) return
    beforeTake = before
  }
  sendSound()
  engine.call('play', 1, +record, record ? selected : 0, +record)
  asked = { playing: true, recording: record, at: performance.now() }
  status.playing = true; status.recording = record; drawTransport(); drawSong()
}
const stop = () => engine.call('play', 0, 0, 0, 0)
function endTake() {
  const before = beforeTake
  // The last notes arrive just after the stop.
  setTimeout(() => {
    beforeTake = null
    if (JSON.parse(before).notes.length === song.notes.length) {
      const old = JSON.parse(before); song.tracks = old.tracks; if (!trackById(selected)) selected = null; sendSong()
    } else remember(before)
    keep(); drawSong()
  }, 120)
}
function armTrack() {
  const t = trackById(selected)
  if (t && t.inst === pref.inst) return true
  const free = Array.from({ length: MAX_TRACKS }, (_, i) => i + 1).find(id => !trackById(id))
  if (!free) { toast('A song has 8 tracks. Delete one, or select one to add to it.'); return false }
  song.tracks.push({ id: free, inst: pref.inst, vol: 1, muted: false, solo: false })
  selected = free; sendSong()
  return true
}

// ---- Playing ----------------------------------------------------------------------

const held = new Map()          // key or pointer -> notes it holds
const down = new Map()          // note -> how many are holding it
const drums = () => pref.inst >= KIT
const scaleSteps = () => scales[pref.scale].steps
const mapState = () => ({ mode: drums() ? 'pads' : pref.mode, base: 12 * (pref.octave + 1), root: pref.root, steps: scaleSteps() })
let keyLabels = new Map(), tipGone = false

function strike(note, loud = 0) {
  engine.wake()
  if (note < 0 || note > 127) return
  if (!tipGone) { tipGone = true; $('#tip').style.opacity = 0 }
  const vel = clamp(pref.touch + loud + (Math.random() - .5) * .05, .1, 1)
  engine.call('on', 0, note, vel)
  down.set(note, (down.get(note) || 0) + 1)
  stage.on(note, vel); light(note, true); showChord(); lessonHit(note)
}
function release(note) {
  const n = (down.get(note) || 1) - 1
  if (n > 0) return down.set(note, n)
  down.delete(note); engine.call('off', 0, note); stage.off(note); light(note, false); showChord()
}
function hold(id, notes, loud) { let old = held.get(id); if (old) old.forEach(release); held.set(id, notes); notes.forEach(n => strike(n, loud)) }
function letGo(id) { const n = held.get(id); if (n) { held.delete(id); n.forEach(release) } }
const releaseAll = () => { [...held.keys()].forEach(letGo); setPedal(false); engine.call('bend', 0) }

function light(note, on) {
  const k = drums() ? padEls[note] : keyEls.get(note)
  if (!k) return
  clearTimeout(k.fade)
  if (on) k.classList.add('down')
  else if (drums()) k.fade = setTimeout(() => k.classList.remove('down'), 90)
  else k.classList.remove('down')
}
function showChord() {
  const notes = [...down.keys()].sort((a, b) => a - b), out = $('#chord')
  if (drums() || !notes.length) { out.textContent = ''; return }
  const classes = notes.reduce((m, n) => m | 1 << n % 12, 0)
  out.textContent = (notes.length > 1 && engine.chordName(classes, notes[0] % 12)) || (notes.length === 1 ? noteName(notes[0]) : '')
}
let pedalKey = false, pedalLock = false
function setPedal(key, lock = pedalLock) {
  const was = pedalKey || pedalLock
  pedalKey = key; pedalLock = lock
  if ((key || lock) !== was) engine.call('pedal', +(key || lock))
  $('#pedal').ariaPressed = key || lock
}

const typing = t => t.closest?.('input:not([type=range]):not([type=checkbox]), select, textarea, dialog')
addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && e.code === 'KeyZ' && !typing(e.target)) { e.preventDefault(); return e.shiftKey ? redo() : undo() }
  if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return
  if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) setPedal(true); return }
  if (e.code === 'Enter' && e.target.closest?.('button, a')) return
  const arrows = { ArrowLeft: () => setOctave(pref.octave - 1), ArrowRight: () => setOctave(pref.octave + 1), ArrowUp: () => engine.call('bend', 2), ArrowDown: () => engine.call('bend', -2) }
  if (arrows[e.code] && e.target.type !== 'range') { e.preventDefault(); if (!e.repeat) arrows[e.code](); return }
  if (e.repeat) return
  if (e.code === 'Enter') { e.preventDefault(); return play() }
  if (e.code === 'Backslash') { e.preventDefault(); return play(true) }
  if (e.code === 'Backquote') { e.preventDefault(); const i = pref.slots.indexOf(pref.inst); return choose(pref.slots[(i + 1) % pref.slots.length]) }
  const notes = notesFor(e.code, mapState())
  if (notes) { e.preventDefault(); hold(e.code, notes, e.shiftKey ? .22 : 0) }
})
addEventListener('keyup', e => {
  if (e.code === 'Space') { e.preventDefault(); return setPedal(false) }
  if (e.code === 'ArrowUp' || e.code === 'ArrowDown') engine.call('bend', 0)
  // On a Mac, keys held together with Command never report being let go.
  if (e.key === 'Meta') return releaseAll()
  letGo(e.code)
})
addEventListener('blur', releaseAll)
addEventListener('pointerdown', () => engine.wake(), true)

/** Mouse and touch: press, slide across, let go. Several fingers work at once. */
function touchable(root, find) {
  const over = new Map()
  const move = e => {
    if (!over.has(e.pointerId)) return
    const hit = find(document.elementFromPoint(e.clientX, e.clientY), e)
    if (hit?.note === over.get(e.pointerId)) return
    over.set(e.pointerId, hit?.note)
    hit ? hold('p' + e.pointerId, [hit.note], hit.loud) : letGo('p' + e.pointerId)
  }
  root.addEventListener('pointerdown', e => { if (e.button) return; e.preventDefault(); document.activeElement?.blur?.(); over.set(e.pointerId, null); move(e) })
  addEventListener('pointermove', move)
  const end = e => { if (over.delete(e.pointerId)) letGo('p' + e.pointerId) }
  addEventListener('pointerup', end); addEventListener('pointercancel', end)
}

// ---- Keys and pads ----------------------------------------------------------------

const keyBox = $('#keys'), padBox = $('#pads')
let keyEls = new Map(), padEls = [], boxes = new Map(), range = [21, 108]
const HEADS = { 62: ['#f6f1e6', '#eee6d5', '#8fa0a7'], 63: ['#3a3f49', '#2b2f37', '#ef8d32'], 64: ['#1d1a18', '#eadfc6', '#b98552'], 65: ['#1d1a18', '#e6d6b4', '#6b3a1e'], 66: ['#f2e6cc', '#e6d3ab', '#d0962f'], 67: ['#f4ead3', '#e3d1ab', '#7c4222'], 68: ['#f6f1e6', '#efe5cf', '#a8322d'], 69: ['#f6efdd', '#ead9b5', '#d2872f'] }

function buildKeys() {
  const width = keyBox.clientWidth
  if (!width || drums()) return
  const fits = clamp(Math.floor(width / 34), 14, 52), base = 12 * (pref.octave + 1)
  let lo = 21, hi = 108
  if (fits < 52) {
    const octaves = Math.floor(fits / 7)
    lo = clamp(base - 12 * Math.max(0, Math.round((octaves - 3) / 2)), 24, 108 - octaves * 12); hi = lo + octaves * 12 - 1
  }
  range = [lo, hi]
  const whites = []; for (let n = lo; n <= hi; n++) if (!isBlack(n)) whites.push(n)
  const w = width / whites.length, inScale = new Set(scaleSteps().map(s => (s + pref.root) % 12)), easy = pref.mode === 'easy'
  keyLabels = labels(mapState()); boxes = new Map(); keyEls = new Map()
  const at = new Map(whites.map((n, i) => [n, i * w]))
  keyBox.replaceChildren(...Array.from({ length: hi - lo + 1 }, (_, i) => {
    const n = lo + i, black = isBlack(n), bw = w * .62
    const b = black ? { x: at.get(n - 1) + w - bw / 2 + ([1, 6].includes(n % 12) ? -w * .07 : [3, 10].includes(n % 12) ? w * .07 : 0), w: bw, black } : { x: at.get(n), w }
    boxes.set(n, b)
    const k = el('div', { className: `key ${black ? 'b' : 'w'}${easy && !inScale.has(n % 12) ? ' dim' : ''}` })
    k.dataset.note = n; k.style.left = b.x + 'px'; k.style.width = b.w + 'px'
    if (keyLabels.has(n)) k.append(el('span', { textContent: keyLabels.get(n) }))
    if (!black && (n % 12 === 0 || (w > 44 && keyLabels.has(n)))) k.append(el('small', { textContent: noteName(n) }))
    keyEls.set(n, k)
    return k
  }))
  markLesson()
}
function buildPads() {
  const inst = instruments[pref.inst], fx = effectArt[pref.inst]
  // Rows on screen match rows on the keyboard: Q to Y above, A to H below.
  const order = innerWidth <= 640 ? [...Array(12).keys()] : [6, 7, 8, 9, 10, 11, 0, 1, 2, 3, 4, 5]
  padEls = []
  padBox.replaceChildren(...order.map(i => {
    const p = el('div', { className: 'pad' }); p.dataset.note = i
    const h = HEADS[pref.inst]
    p.innerHTML = fx ? `<span class="fx">${fx[i]}</span>` : `<span class="head-skin" style="--mid:${h[0]};--skin:${h[1]};--rim:${h[2]};${pref.inst === 63 || h[0] === '#1d1a18' ? 'color:#fff' : ''}">${keyLabel(PAD_KEYS[i])}</span>`
    p.append(el('b', { textContent: inst.pads[i] }))
    if (fx) p.append(el('em', { textContent: keyLabel(PAD_KEYS[i]) }))
    padEls[i] = p
    return p
  }))
}
touchable(keyBox, (t, e) => { const k = t?.closest?.('.key'); if (!k) return null; const r = k.getBoundingClientRect(); return { note: +k.dataset.note, loud: ((e.clientY - r.top) / r.height - .6) * .5 } })
touchable(padBox, t => { const p = t?.closest?.('.pad'); return p && { note: +p.dataset.note, loud: 0 } })

const stage = createStage($('#stage'), { keyBox: n => boxes.get(n), range: () => range })
new ResizeObserver(() => { buildKeys(); drawLanes(); drawRoll() }).observe($('.player'))

// ---- Choosing an instrument -------------------------------------------------------

function choose(id, fromTrack = false) {
  releaseAll(); setPedal(false, false)
  pref.inst = id
  if (!fromTrack && trackById(selected)?.inst !== id) selected = null
  if (!pref.slots.includes(id)) pref.slots = [...pref.slots.slice(1), id]
  engine.call('track', 0, id, 1, 0, 0)
  const x = instruments[id]
  // Start in a range that suits the instrument: a tuba low, a glockenspiel high.
  if (id < KIT) { const o = pref.octave, low = 12 * (o + 1); if (low + 24 < x.low || low + 7 > x.high) pref.octave = clamp(Math.round((x.low + x.high) / 24 - 2), 0, 6) }
  document.documentElement.style.setProperty('--c', color(id))
  $('#portrait').innerHTML = instrumentArt[id]
  $('#name').textContent = x.name
  $('#about').textContent = x.pads ? (effectArt[id] ? 'Twelve sounds for films, games and songs.' : `Twelve strokes. ${x.from}.`) : `${x.about} ${x.from}.`
  const pads = drums()
  $('.deck').classList.toggle('drums', pads); keyBox.hidden = pads; padBox.hidden = !pads
  $$('.melodic').forEach(n => { n.hidden = pads || (n.classList.contains('easy') && pref.mode !== 'easy') })
  stage.clear(); stopLesson(); keepPref()
  drawControls(); pads ? buildPads() : buildKeys(); drawList(); drawSlots(); drawTracks(); drawTarget(); drawRoll()
  if (innerWidth > 1080) $('#list [aria-current=true]')?.scrollIntoView({ block: 'nearest' })
}
function setOctave(o) { if (drums()) return; releaseAll(); pref.octave = clamp(o, 0, 6); keepPref(); drawControls(); buildKeys() }
function setMode(m) { releaseAll(); pref.mode = m; keepPref(); $$('.easy').forEach(n => { n.hidden = m !== 'easy' }); drawControls(); buildKeys(); if (m === 'easy') stopLesson() }

let family = 'All'
const families = Object.keys(COLORS)
function row(x, onPick) {
  const b = el('button', { className: 'inst', onclick: () => { onPick(x.id); b.blur() } })
  b.innerHTML = `${art(x.id)}<span><b>${x.name}</b><small>${x.from}</small></span>`
  return b
}
function fillList(box, onPick, current, match = () => true) {
  box.replaceChildren(...families.flatMap(f => {
    const rows = instruments.filter(x => x.family === f && match(x))
    return rows.length ? [el('h3', { textContent: f }), ...rows.map(x => { const r = row(x, onPick); r.ariaCurrent = x.id === current; return r })] : []
  }))
}
function drawList() {
  const box = $('#list'), q = $('#find').value.trim().toLowerCase(), top = box.scrollTop
  fillList(box, choose, pref.inst, x => (family === 'All' || x.family === family) && (!q || `${x.name} ${x.from} ${x.family} ${x.about}`.toLowerCase().includes(q)))
  if (!box.children.length) box.append(el('p', { textContent: 'No instrument matches. Try a country, or clear the search.' }))
  box.scrollTop = top
}
function drawFamilies() {
  $('#families').replaceChildren(...['All', ...families].map(f => { const b = el('button', { textContent: SHORT[f] || f, onclick: () => { family = f; drawFamilies(); drawList(); $('#list').scrollTop = 0 } }); b.ariaPressed = f === family; return b }))
}
function drawSlots() {
  $('#slots').replaceChildren(...pref.slots.map(id => { const b = el('button', { title: instruments[id].name, ariaLabel: instruments[id].name, innerHTML: instrumentArt[id], onclick: () => { choose(id); b.blur() } }); b.ariaCurrent = id === pref.inst; return b }))
}
$('#find').oninput = drawList
$('#find').onkeydown = e => { if (e.key === 'Enter') { $('#list .inst')?.click(); e.target.blur() } if (e.key === 'Escape') { e.target.value = ''; drawList(); e.target.blur() } }

// ---- Controls ---------------------------------------------------------------------

const fill = r => r.style.setProperty('--fill', (r.value - r.min) / (r.max - r.min) * 100 + '%')
function drawControls() {
  $$('#mode button').forEach(b => { b.ariaPressed = b.dataset.mode === pref.mode })
  $('#oct').textContent = 'Octave ' + pref.octave
  $('#root').value = pref.root; $('#scale').value = pref.scale
  for (const k of ['touch', 'room', 'volume']) { $('#' + k).value = pref[k]; fill($('#' + k)) }
  $('#bpm').value = song.bpm; $('#snap').value = song.snap; $('#metro').ariaPressed = song.metro; $('#loop').ariaPressed = song.loop
  if (![...$('#bars').options].some(o => +o.value === song.bars)) $('#bars').append(el('option', { value: song.bars, textContent: song.bars + ' bars' }))
  $('#bars').value = song.bars
}
$('#root').append(...NAMES.map((n, i) => el('option', { value: i, textContent: n })))
$('#scale').append(...scales.map((s, i) => el('option', { value: i, textContent: `${s.name}: ${s.about.toLowerCase()}` })))
$$('#mode button').forEach(b => { b.onclick = () => { setMode(b.dataset.mode); b.blur() } })
$('#root').onchange = e => { pref.root = +e.target.value; e.target.blur(); setMode('easy') }
$('#scale').onchange = e => { pref.scale = +e.target.value; e.target.blur(); setMode('easy') }
$('#octdown').onclick = () => setOctave(pref.octave - 1); $('#octup').onclick = () => setOctave(pref.octave + 1)
$('#pedal').onclick = e => { setPedal(false, !pedalLock); e.currentTarget.blur() }
for (const k of ['touch', 'room', 'volume']) $('#' + k).oninput = e => { pref[k] = +e.target.value; fill(e.target); sendSound(); keepPref() }
const setBpm = v => { song.bpm = clamp(Math.round(v) || song.bpm, 30, 260); $('#bpm').value = song.bpm; sendSong(); keep() }
$$('[data-tempo]').forEach(b => { b.onclick = () => { setBpm(song.bpm + +b.dataset.tempo); b.blur() } })
$('#bpm').onchange = e => { setBpm(+e.target.value); e.target.blur() }
$('#bpm').onkeydown = e => { if (e.key === 'Enter') e.target.blur() }
$('#bars').onchange = e => { const v = +e.target.value; e.target.blur(); if (status.recording) return drawControls(); edit(() => { song.bars = v }) }
$('#snap').onchange = e => { song.snap = +e.target.value; e.target.blur(); sendSong(); keep() }
$('#metro').onclick = e => { song.metro = !song.metro; sendSong(); keep(); drawControls(); e.currentTarget.blur() }
$('#loop').onclick = e => { song.loop = !song.loop; sendSong(); keep(); drawControls(); e.currentTarget.blur() }
$('#play').onclick = e => { e.currentTarget.blur(); play() }
$('#record').onclick = e => { e.currentTarget.blur(); play(true) }
$('#rewind').onclick = e => { e.currentTarget.blur(); engine.call('seek', 0) }
$('#undo').onclick = undo; $('#redo').onclick = redo
function drawTransport() {
  setIcon($('#play'), status.playing ? 'stop' : 'play')
  $('#play').title = $('#play').ariaLabel = status.playing ? 'Stop (Enter)' : 'Play (Enter)'
  document.body.classList.toggle('recording', status.recording)
  $('#record .words').textContent = status.recording ? 'Stop' : 'Record'
  drawTarget()
}
function drawTarget() {
  const t = trackById(selected)
  if (pref.tab === 'beat' && !status.recording) { $('#target').textContent = 'Click for a strong hit, again for soft, again to clear. Drag to paint.'; return }
  if (pref.tab === 'notes' && t && !status.recording) { $('#target').textContent = 'Click to add or remove a note. Drag to move it, or drag its end to make it longer.'; return }
  $('#target').textContent = status.recording ? (status.pos < 0 ? 'Get ready' : 'Recording ' + instruments[pref.inst].name) : t ? `Record adds to track ${song.tracks.indexOf(t) + 1}, ${instruments[t.inst].name}` : `Record makes a new ${instruments[pref.inst].name} track`
}

// ---- Tracks -----------------------------------------------------------------------

const length = () => song.bars * BAR
function pickTrack(t) { selected = t.id; choose(t.inst, true) }
function drawSong() { drawControls(); drawTracks(); drawBeat(); drawRoll(); drawTarget() }

function drawTracks() {
  const box = $('#tab-tracks')
  if (!song.tracks.length && !song.beat.on) {
    const demo = el('button', { className: 'btn', onclick: example }); demo.innerHTML = `<i>${icons.play}</i>Hear an example song`
    const beat = el('button', { className: 'btn quiet', onclick: () => { showTab('beat'); usePreset(0) } }); beat.innerHTML = `<i>${icons.drum}</i>Start with a beat`
    const steps = el('div'); steps.innerHTML = '<h2>Make your first song</h2><ol><li>Pick an instrument and find a few notes you like.</li><li>Press Record. Four clicks count you in.</li><li>Play. It loops, so the next instrument can join in.</li></ol>'
    return box.replaceChildren(el('div', { className: 'empty' }, steps, el('div', { className: 'go' }, demo, beat)))
  }
  const ruler = el('div', { className: 'ruler' }, el('div'), el('div', { className: 'lane', onpointerdown: seek }))
  const every = song.bars > 32 ? 8 : song.bars > 16 ? 4 : song.bars > 8 ? 2 : 1
  for (let b = 0; b < song.bars; b += every) ruler.lastChild.append(Object.assign(el('span', { textContent: b + 1 }), { style: `left:${b / song.bars * 100}%` }))
  const rows = song.tracks.map((t, i) => {
    const r = el('div', { className: 'track' + (t.id === selected ? ' on' : '') }); r.style.setProperty('--c', color(t.inst)); r.dataset.id = t.id
    const who = el('button', { className: 'who', title: 'Play this instrument and add to this track', onclick: () => pickTrack(t) }); who.innerHTML = art(t.inst)
    const ib = (icon, title, onclick, pressed) => { const b = el('button', { className: 'ib', title, ariaLabel: title, innerHTML: icons[icon], onclick }); if (pressed !== undefined) b.ariaPressed = pressed; return b }
    who.ariaLabel = `Track ${i + 1}, ${instruments[t.inst].name}`
    r.append(el('div', { className: 'tools' }, who, el('div', { className: 'mix' }, el('b', { textContent: `${i + 1}. ${instruments[t.inst].name}`, onclick: () => pickTrack(t) }), volume(t)),
      ib('swap', 'Switch the sound', () => openPicker(t)),
      ib('mute', 'Mute', () => edit(() => { t.muted = !t.muted }), t.muted),
      ib('solo', 'Hear only this', () => edit(() => { t.solo = !t.solo }), t.solo),
      ib('pencil', 'Edit the notes', () => { pickTrack(t); showTab('notes') }),
      ib('trash', 'Delete track', () => edit(() => { song.tracks = song.tracks.filter(x => x !== t); song.notes = song.notes.filter(n => n[3] !== t.id); if (selected === t.id) selected = null }, true))),
      el('div', { className: 'lane', onpointerdown: seek }, el('canvas')))
    return r
  })
  if (song.beat.on) {
    const r = el('div', { className: 'track beat' }); r.style.setProperty('--c', color(song.beat.kit))
    const who = el('button', { className: 'who', onclick: () => showTab('beat') }); who.innerHTML = art(song.beat.kit); who.ariaLabel = 'Edit the beat'
    r.append(el('div', { className: 'tools' }, who, el('div', { className: 'mix' }, el('b', { textContent: `Beat: ${instruments[song.beat.kit].name}`, onclick: () => showTab('beat') }), volume(song.beat))), el('div', { className: 'lane', onpointerdown: seek }, el('canvas'))); rows.push(r)
  }
  box.replaceChildren(el('div', { className: 'tracks' }, ruler, ...rows, el('div', { className: 'head-line' })))
  drawLanes()
}
function volume(t) {
  const r = el('input', { type: 'range', min: 0, max: 1.5, step: .01, value: t.vol, title: 'Volume', ariaLabel: 'Volume', oninput: () => { t.vol = +r.value; fill(r); sendSong(); keep() } })
  fill(r); return r
}
function seek(e) { const r = e.currentTarget.getBoundingClientRect(); engine.call('seek', clamp((e.clientX - r.left) / r.width, 0, 1) * length()) }
function prepare(c) {
  const w = c.clientWidth, h = c.clientHeight, d = Math.min(devicePixelRatio || 1, 2)
  c.width = Math.round(w * d); c.height = Math.round(h * d)
  const g = c.getContext('2d'); g.scale(d, d); return [g, w, h]
}
const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim()
function drawLanes() {
  for (const r of $$('#tab-tracks .track')) {
    const c = r.querySelector('canvas'); if (!c?.clientWidth) continue
    const [g, w, h] = prepare(c), L = length()
    g.fillStyle = css('--grid'); for (let b = 1; b < song.bars; b++) g.fillRect(b / song.bars * w, 0, 1, h)
    if (r.classList.contains('beat')) {
      g.fillStyle = color(song.beat.kit)
      for (let b = 0; b < song.bars; b++) song.beat.cells.forEach((v, i) => { if (v) { g.globalAlpha = v === 2 ? 1 : .65; g.fillRect((b + (i % 16) / 16) / song.bars * w, 6 + (i >> 4) * (h - 12) / 8, Math.max(w / song.bars / 16 - 1.5, 1.5), (h - 12) / 8 - 1.5) } })
      continue
    }
    const t = trackById(+r.dataset.id); if (!t) continue
    const mine = song.notes.filter(n => n[3] === t.id), ps = mine.map(n => n[2])
    const lo = Math.min(...ps) - 2, hi = Math.max(...ps) + 2, nh = clamp((h - 10) / (hi - lo + 1), 2.5, 9)
    g.fillStyle = color(t.inst)
    for (const [at, dur, n, , v] of mine) {
      const len = dur || (status.playing ? Math.max(status.pos - at, 40) : 40)
      g.globalAlpha = (silent(t) ? .25 : 1) * (.45 + v / 127 * .55)
      g.beginPath(); g.roundRect(at / L * w + .5, 5 + (hi - n) / (hi - lo + 1) * (h - 10), Math.max(len / L * w - 1, 2.5), nh, 2); g.fill()
    }
  }
}
function openPicker(t) {
  fillList($('#picklist'), id => { $('#picker').close(); swapSound(t, id) }, t.inst, x => (x.id >= KIT) === (t.inst >= KIT))
  $('#picker').showModal()
}
function swapSound(t, id) { edit(() => { t.inst = id }); pickTrack(t) }

// ---- Beat -------------------------------------------------------------------------

// Each line is a drum pad and its 16 steps: x is a hit, X a strong hit.
const PRESETS = [
  ['Rock', 62, 100, { 0: 'X.......X.x.....', 1: '....X.......X...', 2: 'x.x.x.x.x.x.x.x.' }],
  ['Pop', 62, 104, { 0: 'X.....x.X.......', 1: '....X.......X..x', 2: 'x.x.x.x.x.x.x.x.', 3: '..............x.' }],
  ['Slow ballad', 62, 72, { 0: 'X.........x.....', 9: '....x.......x...', 8: 'x...x...x...x...' }],
  ['Reggae', 62, 76, { 0: '........X.......', 9: '........X.......', 2: 'x.x.x.x.x.x.x.x.' }],
  ['Hip hop', 63, 88, { 0: 'X..x......X.....', 1: '....X.......X...', 2: 'x.x.x.xxx.x.x.x.' }],
  ['House', 63, 124, { 0: 'X...X...X...X...', 10: '....X.......X...', 3: '..x...x...x...x.', 11: 'xxxxxxxxxxxxxxxx' }],
  ['Reggaeton', 63, 94, { 0: 'X...X...X...X...', 1: '...x..x....x..x.', 2: 'x.x.x.x.x.x.x.x.' }],
  ['Keherwa, tabla', 64, 92, { 7: 'X...............', 4: '..x.............', 0: '....x...x.....x.', 3: '......x.........', 6: '..........x.....', 8: '............X...' }],
  ['Four beat, mridangam', 65, 88, { 0: 'X.......x.......', 1: '..x.......x.....', 2: '....X.......X...', 3: '......x.......xx' }],
  ['Son clave, latin', 66, 100, { 7: 'X..x..x...X.x...', 0: '......x.......x.', 1: '..x.......x.....', 6: 'x...x...x...x...', 8: 'x.x.x.x.x.x.x.x.' }],
  ['Djembe circle', 67, 104, { 0: 'X.......X..x....', 1: '...x..x......xx.', 2: '....X.......X...', 7: 'x..x..x..x..x.x.' }],
  ['Taiko march', 68, 96, { 0: 'X.....x.X.......', 3: 'x.xxx.xxx.xxx.xx', 4: '....x.......x...' }],
  ['Dhol dance', 69, 108, { 0: 'X.....x.X...x...', 1: '..xx.x....xx..xx', 9: 'x...x...x...x...' }],
]
function usePreset(i) {
  const [, kit, bpm, lines] = PRESETS[i]
  edit(() => {
    const pads = Object.keys(lines).map(Number), rest = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].filter(p => !pads.includes(p))
    const cells = Array(128).fill(0)
    Object.values(lines).forEach((s, r) => [...s].forEach((c, k) => { cells[r * 16 + k] = c === 'X' ? 2 : c === 'x' ? 1 : 0 }))
    Object.assign(song.beat, { on: true, kit, pads: [...pads, ...rest].slice(0, 8), cells })
    if (!song.notes.length) song.bpm = bpm
  })
  if (!status.playing) play()
}
let cellEls = [], brush = null
addEventListener('pointerup', () => { if (brush !== null) { brush = null; drawTracks() } })
function drawBeat() {
  const b = song.beat, box = $('#tab-beat'), kits = instruments.filter(x => x.pads)
  box.style.setProperty('--c', color(b.kit))
  const on = el('button', { className: 'btn quiet', textContent: b.on ? 'Beat is on' : 'Beat is off', onclick: () => edit(() => { b.on = !b.on }) }); on.ariaPressed = b.on
  const preset = el('select', { ariaLabel: 'Ready-made beats', onchange: e => { const v = e.target.value; e.target.blur(); if (v) usePreset(+v) } }, el('option', { value: '', textContent: 'Ready-made beats' }), ...PRESETS.map((p, i) => el('option', { value: i, textContent: p[0] })))
  const kit = el('select', { ariaLabel: 'Drums', onchange: e => { const v = +e.target.value; e.target.blur(); edit(() => { b.kit = v }) } }, ...kits.map(x => el('option', { value: x.id, textContent: x.name, selected: x.id === b.kit })))
  const swing = el('input', { type: 'range', min: 0, max: .6, step: .02, value: song.swing, oninput: () => { song.swing = +swing.value; fill(swing); sendSong(); keep() } }); fill(swing)
  const clear = el('button', { className: 'btn quiet', textContent: 'Clear', onclick: () => edit(() => { b.cells.fill(0) }) })
  const grid = el('div', { className: 'steps' }); cellEls = []
  for (let r = 0; r < 8; r++) {
    grid.append(el('select', { ariaLabel: `Drum for row ${r + 1}`, onchange: e => { const v = +e.target.value; e.target.blur(); edit(() => { b.pads[r] = v }); engine.call('track', 11, b.kit, 1, 0, 0); engine.call('on', 11, v, .8) } }, ...instruments[b.kit].pads.map((p, i) => el('option', { value: i, textContent: p, selected: i === b.pads[r] }))))
    for (let s = 0; s < 16; s++) {
      const k = r * 16 + s, name = `${instruments[b.kit].pads[b.pads[r]]}, step ${s + 1}`
      const set = v => { b.cells[k] = v; c.className = `cell${s % 4 ? '' : ' q'}${v ? ' s' + v : ''}`; c.ariaLabel = name + (v ? v === 2 ? ', strong' : ', on' : ', off'); if (v && !status.playing) { engine.call('track', 11, b.kit, b.vol, 0, 0); engine.call('on', 11, b.pads[r], v === 2 ? .95 : .6) } }
      const save = () => { if (!b.on) { b.on = true; on.textContent = 'Beat is on'; on.ariaPressed = true } sendSong(); keep() }
      const c = el('button', { className: 'cell' })
      c.onpointerdown = e => { e.preventDefault(); c.releasePointerCapture?.(e.pointerId); remember(); brush = [2, 1, 0][b.cells[k]]; set(brush); save() }
      c.onpointerenter = () => { if (brush !== null) { set(brush); save() } }
      c.onclick = e => { if (!e.detail) { remember(); set([2, 1, 0][b.cells[k]]); save() } }
      c.className = `cell${s % 4 ? '' : ' q'}${b.cells[k] ? ' s' + b.cells[k] : ''}`; c.ariaLabel = name + (b.cells[k] ? ', on' : ', off')
      cellEls[k] = c; grid.append(c)
    }
  }
  const label = (t, n) => el('label', { className: 'slide' }, el('span', { textContent: t }), n)
  box.replaceChildren(el('div', { className: 'row' }, on, preset, kit, label('Swing', swing), label('Volume', volume(b)), clear), grid)
}

// ---- Notes ------------------------------------------------------------------------

let roll = null
function drawRoll() {
  const box = $('#tab-notes'); if (box.hidden) return
  const t = trackById(selected)
  if (!t) {
    roll = null
    const b = el('button', { className: 'btn', textContent: `Start a ${instruments[pref.inst].name} track`, onclick: () => { const before = snapshot(); if (armTrack()) { remember(before); keep(); drawSong() } } })
    return box.replaceChildren(el('div', { className: 'empty' }, el('div', {}, el('h2', { textContent: 'Write notes by hand' }), el('p', { className: 'hint', textContent: 'Select a track in the Tracks tab, or start a new one here. No playing needed.' })), b))
  }
  if (!roll?.canvas.isConnected || roll.id !== t.id) {
    const canvas = el('canvas'), line = el('div', { className: 'head-line' }), old = box.scrollTop
    box.replaceChildren(el('div', { className: 'roll' }, canvas, line))
    const pads = t.inst >= KIT, mine = song.notes.filter(n => n[3] === t.id)
    roll = { id: t.id, canvas, line, pads, lo: pads ? 0 : 24, hi: pads ? 11 : 107, rh: pads ? 26 : 18, side: pads ? 112 : 64 }
    wireRoll(roll)
    const mid = mine.length ? mine.reduce((s, n) => s + n[2], 0) / mine.length : 66
    if (!pads) requestAnimationFrame(() => { box.scrollTop = (roll.hi - mid) * roll.rh - box.clientHeight / 2 + 60 }); else box.scrollTop = old
  }
  paintRoll()
}
function paintRoll(ghost) {
  if (!roll?.canvas.isConnected) return
  const { canvas, lo, hi, rh, side, pads, id } = roll, t = trackById(id); if (!t) return
  const width = Math.max($('#tab-notes').clientWidth - 2, side + song.bars * 90), height = (hi - lo + 1) * rh
  canvas.style.width = width + 'px'; canvas.style.height = height + 'px'
  const [g] = prepare(canvas), W = width - side, L = length(), x = v => side + v / L * W, y = n => (hi - n) * rh
  roll.x = x; roll.W = W
  const [grid, strong, sunk, ink] = ['--grid', '--grid-strong', '--sunk', '--ink'].map(css), inScale = new Set(scaleSteps().map(s => (s + pref.root) % 12))
  g.font = '600 13px "DM Sans", sans-serif'; g.textBaseline = 'middle'
  for (let n = lo; n <= hi; n++) {
    const dark = pads ? n % 2 : pref.mode === 'easy' ? !inScale.has(n % 12) : isBlack(n)
    if (dark) { g.fillStyle = sunk; g.fillRect(side, y(n), W, rh) }
    g.fillStyle = grid; g.fillRect(0, y(n) + rh - 1, width, 1)
    if (pads) { g.fillStyle = ink; g.fillText(instruments[t.inst].pads[n], 10, y(n) + rh / 2) }
    else {
      g.fillStyle = '#f3eee2'; g.fillRect(0, y(n), side - 2, rh)
      if (isBlack(n)) { g.fillStyle = '#1d1c1b'; g.fillRect(0, y(n) + 1, side * .58, rh - 2) }
      else if (n % 12 === 0 || n % 12 === 5) { g.fillStyle = '#b9b09c'; g.fillRect(0, y(n) + rh - 1, side - 2, 1) }
      if (n % 12 === 0) { g.fillStyle = '#4a453b'; g.fillText(noteName(n), side - 28, y(n) + rh / 2 + 1) }
    }
  }
  const beat = W / song.bars / 4
  for (let i = 0; i <= song.bars * 16; i++) { if (i % 4 && beat < 60) continue; g.fillStyle = i % 16 ? grid : strong; g.fillRect(side + i * beat / 4, 0, 1, height) }
  for (const n of ghost || song.notes) {
    if (n[3] !== id) continue
    g.globalAlpha = .5 + n[4] / 254; g.fillStyle = color(t.inst)
    g.beginPath(); g.roundRect(x(n[0]) + 1, y(n[2]) + 1, Math.max((n[1] || 60) / L * W - 2, 4), rh - 3, 4); g.fill()
  }
  g.globalAlpha = 1
}
function wireRoll(r) {
  const c = r.canvas, grid = () => song.snap || 60
  const at = e => { const b = c.getBoundingClientRect(); return { t: clamp((e.clientX - b.left - r.side) / r.W, 0, .9999) * length(), n: clamp(r.hi - Math.floor((e.clientY - b.top) / r.rh), r.lo, r.hi), px: e.clientX - b.left } }
  const find = p => song.notes.findLastIndex(n => n[3] === r.id && n[2] === p.n && p.t >= n[0] && p.t < n[0] + Math.max(n[1], 60))
  const hear = n => { engine.wake(); engine.call('track', 11, trackById(r.id).inst, 1, 0, 0); engine.call('on', 11, n, .75); setTimeout(() => engine.call('off', 11, n), 260) }
  let drag = null
  c.onpointermove = e => {
    if (!drag) { const p = at(e), i = find(p); c.style.cursor = p.px < r.side ? 'pointer' : i < 0 ? 'crosshair' : r.x(song.notes[i][0] + song.notes[i][1]) - p.px < 9 ? 'ew-resize' : 'grab'; return }
    const p = at(e), g = grid(), n = drag.note
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) return
    drag.moved = true
    if (drag.end) n[1] = Math.max(g, Math.round((p.t - n[0]) / g) * g)
    else { const was = n[2]; n[0] = clamp(Math.round((drag.at + p.t - drag.t) / g) * g, 0, length() - g); n[2] = p.n; if (n[2] !== was) hear(n[2]) }
    n[1] = Math.min(n[1], length() - n[0]); paintRoll()
  }
  c.onpointerdown = e => {
    if (e.button || status.recording) return
    const p = at(e); if (p.px < r.side) return hear(p.n)
    e.preventDefault(); c.setPointerCapture(e.pointerId)
    const before = snapshot(), i = find(p), g = grid()
    if (i < 0) {
      if (song.notes.length >= 8000) return toast('This song is full: 8,000 notes.')
      const start = Math.floor(p.t / g) * g, note = [start, Math.min(r.pads ? 120 : Math.max(g, 240), length() - start), p.n, r.id, 95]
      song.notes.push(note); hear(p.n); drag = { note, end: !r.pads, fresh: true, before, x: e.clientX, y: e.clientY }
    } else { const note = song.notes[i]; drag = { note, i, at: note[0], t: p.t, end: r.x(note[0] + note[1]) - p.px < 9, before, x: e.clientX, y: e.clientY } }
    paintRoll()
  }
  c.onpointerup = c.onpointercancel = () => {
    if (!drag) return
    if (!drag.fresh && !drag.moved) song.notes.splice(drag.i, 1)
    remember(drag.before); drag = null; sendNotes(); keep(); paintRoll(); drawLanes()
  }
}

// ---- Learn ------------------------------------------------------------------------

const lesson = { tune: 0, at: -1, notes: [], timer: 0, listening: false }
const parse = t => t.notes.split(' ').map(s => s.split(':').map(Number))
function drawLearn() {
  const box = $('#tab-learn'); if (box.hidden) return
  const t = tunes[lesson.tune], notes = parse(t), map = labels({ mode: 'piano', base: 48 })
  const list = el('div', { className: 'tunes' }, ...tunes.map((x, i) => { const b = el('button', { onclick: () => { stopLesson(); lesson.tune = i; drawLearn() } }, x.name, el('small', { textContent: x.from })); b.ariaCurrent = i === lesson.tune; return b }))
  const on = lesson.at >= 0 && !lesson.listening
  const start = el('button', { className: 'btn', textContent: on ? 'Stop' : 'Play it yourself', onclick: () => { start.blur(); on ? stopLesson() : startLesson() } })
  const listen = el('button', { className: 'btn quiet', textContent: lesson.listening ? 'Stop' : 'Listen first', onclick: () => { listen.blur(); lesson.listening ? stopLesson() : listenTune() } })
  const letters = el('div', { className: 'letters' }, ...notes.map(([n], i) => el('span', { textContent: map.get(n), className: i < lesson.at ? 'done' : i === lesson.at ? 'at' : '', title: noteName(n) })))
  box.replaceChildren(el('div', { className: 'lesson' }, list, el('div', { className: 'sheet' }, el('div', { className: 'row', style: 'padding:0' }, start, listen, el('span', { className: 'hint', textContent: 'Press the yellow key. It waits for you, so take your time.' })), letters)))
  box.querySelector('.at')?.scrollIntoView({ block: 'nearest' })
}
function readyLesson() { if (drums()) choose(0); pref.octave = 3; setMode('piano'); lesson.notes = parse(tunes[lesson.tune]); lesson.at = 0; tipGone = true; $('#tip').style.opacity = 0 }
function startLesson() { stopLesson(); readyLesson(); drawLearn(); markLesson() }
function stopLesson() { clearTimeout(lesson.timer); if (lesson.at < 0) return; if (lesson.playing !== undefined) release(lesson.playing); Object.assign(lesson, { at: -1, listening: false, playing: undefined }); markLesson(); drawLearn() }
function markLesson() { keyEls.forEach(k => k.classList.remove('next')); if (lesson.at >= 0 && !lesson.listening) keyEls.get(lesson.notes[lesson.at]?.[0])?.classList.add('next') }
function lessonHit(note) {
  if (lesson.at < 0 || lesson.listening || note !== lesson.notes[lesson.at][0]) return
  if (++lesson.at >= lesson.notes.length) { toast(`You played all of ${tunes[lesson.tune].name}. Well done.`); return stopLesson() }
  markLesson(); drawLearn()
}
function listenTune() {
  stopLesson(); readyLesson(); lesson.listening = true
  const beat = 60000 / tunes[lesson.tune].bpm
  const next = () => {
    if (lesson.playing !== undefined) { release(lesson.playing); lesson.playing = undefined }
    if (lesson.at >= lesson.notes.length) return stopLesson()
    const [n, d] = lesson.notes[lesson.at]; drawLearn(); strike(n); lesson.playing = n
    lesson.timer = setTimeout(() => { release(n); lesson.playing = undefined; lesson.at++; lesson.timer = setTimeout(next, d * beat * .08) }, d * beat * .92)
  }
  next()
}

// ---- Tabs, files, saving ----------------------------------------------------------

function showTab(name) {
  pref.tab = name; keepPref()
  $$('.tabs button').forEach(b => { b.ariaSelected = b.dataset.tab === name })
  $$('.pane').forEach(p => { p.hidden = p.id !== 'tab-' + name })
  if (name !== 'learn') stopLesson()
  drawLanes(); drawRoll(); drawLearn(); drawTarget()
}
$$('.tabs button').forEach(b => { b.onclick = () => { showTab(b.dataset.tab); b.blur() } })

let toastTimer
function toast(text) { const t = $('#toast'); t.textContent = text; t.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 4200) }
function download(blob, name) { const a = el('a', { href: URL.createObjectURL(blob), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 30000) }
const fileName = ext => (song.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'My song') + ext
function loadSong(s) { stop(); const before = snapshot(); song = s; selected = null; remember(before); sendSong(); sendNotes(); engine.call('seek', 0); keep(); drawSong() }

$('#new').onclick = () => { if (status.recording) stop(); loadSong(emptySong()); toast('New song. Undo brings the last one back.') }
$('#save').onclick = () => download(new Blob([snapshot()], { type: 'application/json' }), fileName('.swara.json'))
$('#open').onclick = () => $('#file').click()
$('#file').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return
  let s = null; try { s = checkSong(JSON.parse(await f.text())) } catch {}
  if (!s) return toast('This is not a Swara song file.')
  s.name = f.name.replace(/(\.swara)?\.json$|\.swara$/i, ''); loadSong(s); showTab('tracks')
}
$('#export').onclick = async e => {
  if (!song.notes.length && !song.beat.on) return toast('Record something first, or turn on a beat.')
  const b = e.currentTarget, html = b.innerHTML; b.disabled = true; b.innerHTML = '<span class="spinner"></span><span>Saving 0%</span>'
  try {
    const wav = await engine.record((call, put) => {
      const loop = song.loop, metro = song.metro; song.loop = false; song.metro = false; sendSetup(call); song.loop = loop; song.metro = metro
      call('sound', .8, pref.room, 0)
      const n = packNotes(song.notes), g = packBeat(song.beat)
      call('write_notes', put(n), n.length); call('beat', +song.beat.on, put(g), g.length); call('play', 1, 0, 0, 0)
      return song.bars * 4 * 60 / song.bpm
    }, p => { b.lastElementChild.textContent = `Saving ${Math.round(p * 100)}%` })
    download(wav, fileName('.wav')); toast('Saved. The WAV file opens in any music or video app.')
  } catch (err) { console.error(err); toast('Saving did not work. Please try again.') }
  b.innerHTML = html; b.disabled = false
}

function example() {
  const s = emptySong(); s.name = 'Example'; s.bpm = 92; s.bars = 8; s.metro = false
  s.tracks = [[1, 1, .85], [2, 12, .95], [3, 29, .95], [4, 52, .6]].map(([id, inst, vol]) => ({ id, inst, vol, muted: false, solo: false }))
  const roots = [48, 43, 45, 41, 48, 43, 41, 48], thirds = [[52, 55, 60], [50, 55, 59], [52, 57, 60], [53, 57, 60], [52, 55, 60], [50, 55, 59], [53, 57, 60], [52, 55, 60]]
  roots.forEach((r, b) => {
    for (const n of thirds[b]) s.notes.push([b * BAR, 900, n, 1, 72], [b * BAR + 960, 840, n, 1, 58])
    s.notes.push([b * BAR, 660, r - 12, 2, 92], [b * BAR + 720, 200, r - 12, 2, 70], [b * BAR + 960, 440, r, 2, 84], [b * BAR + 1440, 420, r - 5, 2, 76])
    ;[0, 1, 2, 1].forEach((k, i) => s.notes.push([b * BAR + 240 + i * 480, 220, thirds[b][k] + 24, 4, 52 + i * 4]))
  })
  const tune = [[76, 1], [74, .5], [72, .5], [67, 2], [74, 1], [71, .5], [74, .5], [79, 2], [76, 1], [72, .5], [69, .5], [72, 2], [69, .5], [72, .5], [74, 1], [72, 2], [76, .5], [79, .5], [81, 1], [79, 1], [76, 1], [74, 1.5], [76, .5], [74, 2], [72, .5], [74, .5], [76, 1], [74, .5], [72, .5], [69, 1], [72, 3.5]]
  let at = 0; for (const [n, d] of tune) { s.notes.push([at * PPQ, Math.round(d * PPQ * .94), n, 3, 90]); at += d }
  const [, kit, , lines] = PRESETS[1]
  s.beat = { ...emptyBeat(), on: true, kit, vol: .7, pads: [0, 1, 2, 3, 10, 4, 6, 7] }
  Object.values(lines).forEach((l, r) => [...l].forEach((c, k) => { s.beat.cells[r * 16 + k] = c === 'X' ? 2 : c === 'x' ? 1 : 0 }))
  loadSong(s); play()
}

// ---- Theme, help, MIDI ------------------------------------------------------------

const dark = () => (document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark'
function drawTheme() { $('#theme i').innerHTML = icons[dark() ? 'sun' : 'moon']; $('#theme span').textContent = dark() ? 'Light mode' : 'Dark mode'; drawLanes(); drawRoll() }
$('#theme').onclick = () => { const t = dark() ? 'light' : 'dark'; document.documentElement.dataset.theme = t; try { localStorage.setItem('swara.theme', t) } catch {} drawTheme() }
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', drawTheme)
$('#help').onclick = () => $('#shortcuts').showModal()
$$('dialog').forEach(d => { d.onclick = e => { if (e.target === d) d.close() } })
$('#midi').onclick = async () => {
  if (!navigator.requestMIDIAccess) return toast('This browser cannot use MIDI keyboards. Chrome, Edge and Firefox can.')
  try {
    const access = await navigator.requestMIDIAccess()
    const wire = () => {
      const ins = [...access.inputs.values()]
      ins.forEach(i => { i.onmidimessage = ({ data: [s, n, v] }) => {
        const kind = s & 0xf0, note = drums() ? n % 12 : n
        if (kind === 0x90 && v) hold('m' + n, [note], v / 127 - pref.touch)
        else if (kind === 0x80 || kind === 0x90) letGo('m' + n)
        else if (kind === 0xb0 && n === 64) setPedal(v > 63)
        else if (kind === 0xe0) engine.call('bend', ((v << 7 | n) - 8192) / 4096)
      } })
      $('#midi span').textContent = ins.length ? `MIDI: ${ins.map(i => i.name).join(', ')}` : 'Plug in a MIDI keyboard now'
    }
    access.onstatechange = wire; wire()
  } catch { toast('MIDI was not allowed. You can change that in the browser settings.') }
}

// ---- Drawing loop -----------------------------------------------------------------

let echoed = [], laneTime = 0
function frame(time) {
  const x = instruments[pref.inst]
  if (!drums()) stage.draw(x, color(pref.inst))
  const p = Math.max(status.pos, 0) / length(), beat = Math.floor(status.pos / PPQ)
  $('#clock').textContent = status.pos < 0 ? String(clamp(5 + beat, 1, 4)) : `${Math.floor(beat / 4) + 1}.${beat % 4 + 1}`
  const lane = $('#tab-tracks .ruler .lane'), line = $('#tab-tracks .head-line')
  if (line && lane) line.style.transform = `translateX(${lane.offsetLeft + p * lane.clientWidth}px)`
  if (roll?.canvas.isConnected && roll.x) roll.line.style.transform = `translateX(${roll.x(p * length())}px)`
  const step = status.playing && status.pos >= 0 ? Math.floor(status.pos / 120) % 16 : -1
  if (step !== frame.step) { frame.step = step; cellEls.forEach((c, i) => c.classList.toggle('now', i % 16 === step)) }
  // Show what the recorded tracks are playing on the same keys.
  echoed.forEach(k => k.classList.remove('echo')); echoed = []
  if (status.playing && status.pos >= 0) for (const [at, dur, n, tr] of song.notes) if (status.pos >= at && status.pos < at + dur) {
    const t = trackById(tr); if (!t || silent(t) || (t.inst >= KIT) !== drums() || (drums() && t.inst !== pref.inst)) continue
    const k = drums() ? padEls[n] : keyEls.get(n); if (k) { k.style.setProperty('--e', color(t.inst)); k.classList.add('echo'); echoed.push(k) }
  }
  if (status.recording && time - laneTime > 120) { laneTime = time; drawLanes(); drawTarget() }
  requestAnimationFrame(frame)
}

// ---- Start ------------------------------------------------------------------------

paint()
$('#app').hidden = false
$('#tip').innerHTML = matchMedia('(pointer: coarse)').matches ? '<span>Tap or slide across the keys</span>' : '<span>Press <kbd>Q</kbd> <kbd>W</kbd> <kbd>E</kbd> <kbd>R</kbd> to play</span>'
pref.inst = clamp(pref.inst | 0, 0, instruments.length - 1); pref.scale = clamp(pref.scale | 0, 0, scales.length - 1); pref.slots = pref.slots.filter(i => instruments[i])
drawFamilies(); drawHistory(); drawSong(); showTab(['tracks', 'beat', 'notes', 'learn'].includes(pref.tab) ? pref.tab : 'tracks'); choose(pref.inst); drawTransport(); drawTheme()
sendSound(); sendSong(); sendNotes()
await engine.start().catch(fail)
$('#loading').remove()
document.fonts?.ready.then(buildKeys)
requestAnimationFrame(frame)
// For tests in the browser console.
window.swara = { engine, get song() { return song }, get status() { return status } }
