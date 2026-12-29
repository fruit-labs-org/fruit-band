// The note in a file name, as a MIDI number with C4 = 60. Libraries disagree about octaves; build.mjs measures and corrects that.
import path from 'node:path'
const STEP = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }
export function noteOf(file) {
  const b = path.basename(file).replace(/\.\w+$/, '')
  const m = [...b.matchAll(/(?:^|[_ \-])([A-Ga-g])([#b]?)(-?\d)(?=$|[_ v])/g)].pop()
  return m ? 12 * (+m[3] + 1) + STEP[m[1].toLowerCase()] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) : null
}
