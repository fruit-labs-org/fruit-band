// Which computer key plays what. Keys are named by position, so every keyboard layout works.
const LOW = ['KeyZ', 'KeyS', 'KeyX', 'KeyD', 'KeyC', 'KeyV', 'KeyG', 'KeyB', 'KeyH', 'KeyN', 'KeyJ', 'KeyM', 'Comma', 'KeyL', 'Period', 'Semicolon', 'Slash']
const HIGH = ['KeyQ', 'Digit2', 'KeyW', 'Digit3', 'KeyE', 'KeyR', 'Digit5', 'KeyT', 'Digit6', 'KeyY', 'Digit7', 'KeyU', 'KeyI', 'Digit9', 'KeyO', 'Digit0', 'KeyP', 'BracketLeft', 'Equal', 'BracketRight']
export const ROWS = [
  ['KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB', 'KeyN', 'KeyM', 'Comma', 'Period', 'Slash'],
  ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon'],
  ['KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'KeyY', 'KeyU', 'KeyI', 'KeyO', 'KeyP'],
]
export const PAD_KEYS = ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'KeyY']
export const CHORD_KEYS = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7']

const PIANO = new Map([...LOW.map((c, i) => [c, i]), ...HIGH.map((c, i) => [c, 12 + i])])
const SIGNS = { Comma: ',', Period: '.', Slash: '/', Semicolon: ';', BracketLeft: '[', BracketRight: ']', Equal: '=' }
let local = null
navigator.keyboard?.getLayoutMap?.().then(m => { local = m }).catch(() => {})
export const keyLabel = code => (local?.get(code) || SIGNS[code] || code.replace(/^(Key|Digit)/, '')).toUpperCase()

const degree = (steps, d) => 12 * Math.floor(d / steps.length) + steps[d % steps.length]

/** Notes for a key, or null. `base` is the note of the lowest key. */
export function notesFor(code, { mode, base, root, steps }) {
  if (mode === 'pads') { const p = PAD_KEYS.indexOf(code); return p < 0 ? null : [p] }
  if (mode === 'piano') return PIANO.has(code) ? [base + PIANO.get(code)] : null
  for (let r = 0; r < 3; r++) { const i = ROWS[r].indexOf(code); if (i >= 0) return [base + root + 12 * r + degree(steps, i)] }
  const c = CHORD_KEYS.indexOf(code)
  return c < 0 ? null : chordNotes(c, base + root, steps)
}
export function chordNotes(c, tonic, steps) {
  // Scales with fewer or more than seven notes borrow their chords from plain major or minor.
  const s = steps.length === 7 ? steps : steps.includes(4) ? [0, 2, 4, 5, 7, 9, 11] : [0, 2, 3, 5, 7, 8, 10]
  return [degree(s, c) - 12, degree(s, c), degree(s, c + 2), degree(s, c + 4)].map(n => tonic + n)
}
export function labels(state) {
  const out = new Map()
  const codes = state.mode === 'piano' ? [...HIGH, ...LOW] : state.mode === 'pads' ? PAD_KEYS : [...ROWS[2], ...ROWS[1], ...ROWS[0]]
  for (const c of codes) { const [n] = notesFor(c, state) || []; if (n !== undefined && !out.has(n)) out.set(n, keyLabel(c)) }
  return out
}
