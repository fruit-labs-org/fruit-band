// Writes the instrument drawings as SVG files, for the app bundle: node art.mjs FOLDER
// The flat drawings of web/icons.js get light, metal and wood here; the stringed instruments are drawn anew, true to their proportions.
import fs from 'node:fs'
import { instrumentArt } from '../web/icons.js'

const rgb = h => { h = h.replace('#', ''); if (h.length === 3) h = [...h].map(c => c + c).join(''); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)) }
const mix = (a, b, t) => { const x = rgb(a), y = rgb(b); return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('') }
const lift = (c, t) => mix(c, '#ffffff', t), sink = (c, t) => mix(c, '#1a0d08', t)
const METAL = ['#b9c4c9', '#7b888f', '#e2ab3c', '#d8dfe2', '#a5b1b7', '#e4eaec', '#c3ced3', '#d7b24a', '#f0c868', '#9aa7ad']

/** Turns every plain fill of a drawing into lit material. */
function lit(svg) {
  const defs = new Map()
  const grad = (kind, c) => {
    const key = kind + c
    if (!defs.has(key)) {
      const id = 'g' + defs.size, m = METAL.includes(c), stops = list => list.map(([o, k]) => `<stop offset="${o}" stop-color="${k}"/>`).join('')
      const across = m ? stops([[0, sink(c, .3)], [.22, lift(c, .75)], [.45, c], [.8, sink(c, .28)], [1, lift(c, .1)]]) : stops([[0, sink(c, .18)], [.28, lift(c, .24)], [.6, c], [1, sink(c, .34)]])
      const body = m ? stops([[0, lift(c, .7)], [.35, c], [.62, sink(c, .25)], [1, lift(c, .15)]]) : stops([[0, lift(c, .26)], [.45, c], [1, sink(c, .3)]])
      defs.set(key, [id, kind === 'ball' ? `<radialGradient id="${id}" cx=".36" cy=".3" r=".78">${stops([[0, lift(c, m ? .85 : .5)], [.45, c], [1, sink(c, .36)]])}</radialGradient>`
        : `<linearGradient id="${id}" ${kind === 'pipe' ? 'x1="0" y1="0" x2="1" y2="0"' : kind === 'slab' ? 'x1="0" y1="0" x2="0" y2="1"' : 'x1=".15" y1="0" x2=".7" y2="1"'}>${kind === 'pipe' ? across : body}</linearGradient>`])
    }
    return `url(#${defs.get(key)[0]})`
  }
  let out = svg.replace(/<(rect|circle|ellipse|path)\b([^>]*)\/>/g, (all, tag, rest) => {
    const fill = rest.match(/fill="(#[0-9a-fA-F]{3,6})"/)?.[1].toLowerCase()
    if (fill) {
      const num = k => +(rest.match(new RegExp(`\\b${k}="([-\\d.]+)"`))?.[1] ?? 0)
      const small = tag === 'rect' ? Math.min(num('width'), num('height')) < 1 : tag === 'circle' ? num('r') < .8 : false
      if (small) return all
      const kind = tag === 'circle' ? 'ball' : tag === 'rect' ? num('height') > num('width') * 1.25 ? 'pipe' : 'slab' : 'body'
      return `<${tag}${rest.replace(/fill="[^"]*"/, `fill="${grad(kind, fill)}"`)}/>`
    }
    const c = rest.match(/stroke="(#[0-9a-fA-F]{3,6})"/)?.[1], w = +(rest.match(/stroke-width="([\d.]+)"/)?.[1] ?? 0)
    // Thick lines are tubes and rods: dark edge, body, and a line of light.
    if (c && w >= 2.2) { const at = (k, n) => `<${tag}${rest.replace(/stroke="[^"]*"/, `stroke="${k}"`).replace(/stroke-width="[^"]*"/, `stroke-width="${n.toFixed(2)}"`)}/>`; return at(sink(c, .38), w) + at(c, w * .72) + at(lift(c, .5), w * .24) }
    return all
  })
  return out.replace(/(<svg[^>]*>)/, `$1<defs>${[...defs.values()].map(d => d[1]).join('')}</defs>`)
}

// ---- Stringed instruments, drawn upright around x = 0, the body from y = 0 downwards, in a box of 128 ---------
const many = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join('')
const box = (x, y, w, h, r, f, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${f}" ${extra}/>`
const dot = (x, y, r, f, extra = '') => `<circle cx="${x}" cy="${y}" r="${r}" fill="${f}" ${extra}/>`
const oval = (x, y, a, b, f, extra = '') => `<ellipse cx="${x}" cy="${y}" rx="${a}" ry="${b}" fill="${f}" ${extra}/>`
const shape = (d, f, extra = '') => `<path d="${d}" fill="${f}" ${extra}/>`
const line = (d, c, w = 1.5, extra = '') => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`
const page = (body, turn = 0, x = 64, y = 64, size = 1) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><g transform="translate(${x} ${y}) rotate(${turn}) scale(${size})">${body}</g></svg>`
/** A closed outline from its left half: a start point and curves of six numbers each. */
function both(x0, y0, curves) {
  let d = `M${x0} ${y0}`, at = [x0, y0]; const back = []
  for (const c of curves) { d += `C${c.join(' ')}`; back.unshift([-c[2], c[3], -c[0], c[1], -at[0], at[1]]); at = [c[4], c[5]] }
  if (at[0]) d += `L${-at[0]} ${at[1]}`
  return d + back.map(c => `C${c.join(' ')}`).join('') + 'z'
}
const GUITAR = both(0, 0, [[-13, 0, -17, 5, -17, 13], [-17, 20, -12.5, 23, -12.5, 28], [-12.5, 33, -21.5, 36, -21.5, 46], [-21.5, 56, -12, 61, 0, 61]])
const VIOLIN = both(0, 0, [[-9, 0, -14.500, 2, -14.500, 9], [-14.500, 14, -13, 16, -12, 18.500], [-16, 18, -15, 20.500, -12, 22], [-9, 25, -9, 30, -12, 33.500], [-15, 35, -16, 37.500, -12.500, 37], [-14, 40, -18, 42, -18, 49], [-18, 57, -10, 60.500, 0, 60.500]])
const STRAT = 'M-4 6C-5-2-12-10-17-5C-20-1-15 6-15.500 13C-16 21-21 27-21 39C-21 53-12 61 0 61C13 61 21 54 21 41C21 29 15 23 15 15C15 9 19 5 16 1C12-3 7 2 4 6z'
const PRECISION = 'M-4 6C-6-4-14-14-19-9C-22-4-15 5-16 14C-17 22-21 28-21 39C-21 53-12 61 0 61C13 61 21 54 21 41C21 29 15 23 16 15C16 9 20 7 17 2C13-2 7 2 4 6z'
const PEAR = both(0, -4, [[-3, 6, -20, 16, -20, 38], [-20, 53, -10, 60, 0, 60]])
const BOWL = both(0, 6, [[-6, 10, -20, 14, -20, 34], [-20, 51, -10, 58, 0, 58]])

const threads = (n, w0, y0, w1, y1, c = '#fbf3e0', t = .55) => many(n, i => { const k = n > 1 ? i / (n - 1) - .5 : 0; return line(`M${(k * w0).toFixed(2)} ${y0}L${(k * w1).toFixed(2)} ${y1}`, c, t) })
/** Body, face and a line of binding between them. */
const belly = (d, side, face, edge = '#f3e3c0') => shape(d, side) + `<g transform="translate(0 30.500) scale(.93) translate(0 -30.500)">${shape(d, edge)}</g><g transform="translate(0 30.500) scale(.895) translate(0 -30.500)">${shape(d, face)}</g>`
const grain = (n, w, y0, y1, c) => many(n, i => line(`M${((i + .5) / n - .5) * w} ${y0}V${y1}`, c, .35, 'opacity=".35"'))
const gloss = (d, o = .16) => `<g transform="translate(-3 24) scale(.6 .62) translate(0 -26)" opacity="${o}">${shape(d, 'white')}</g>`
const neck = (y0, y1, w, c, frets, mark = 1) => box(-w / 2, y0, w, y1 - y0, .8, c) + many(frets, i => { const y = y1 - (y1 - y0 - 1) * Math.pow(.944, 0) * (1 - (1 - Math.pow(.9439, i + 1)) / (1 - Math.pow(.9439, frets + 1))); return box(-w / 2, (y0 + (y1 - y0) - (y - y0)).toFixed(2), w, .6, 0, '#e8d9b0') + (mark && [2, 4, 6, 8, 11].includes(i) ? dot(0, (y0 + (y1 - y0) - (y - y0) - 2).toFixed(2), .8, '#f6f1e6') : '') })
const pegs = (n, y, step, w, c = '#e4eaec') => many(n, i => many(2, s => { const k = s ? 1 : -1; return line(`M${k * w} ${y + i * step}h${k * 2.4}`, '#7b888f', 1) + oval(k * (w + 3.8), y + i * step, 1.700, 1.300, c) }))
const fholes = '<g>' + many(2, s => `<g transform="scale(${s ? -1 : 1} 1)">${line('M-6.500 24.500c-2.400 1-1.600 4.500-.6 6.500s1 5.500-1.400 6', '#1c100b', 1.300)}${dot(-6.200, 25, 1, '#1c100b')}${dot(-8.200, 36.600, 1, '#1c100b')}</g>`) + '</g>'

const acoustic = (side, face, n, size, dark = '#4a2a18') => belly(GUITAR, side, face) + grain(9, 30, 8, 56, '#8a5a2a') + gloss(GUITAR) +
  dot(0, 22, 7.600, '#3a2113') + dot(0, 22, 6.500, '#120c0a') + `<circle cx="0" cy="22" r="8.700" fill="none" stroke="#6b3a1c" stroke-width=".7"/>` + (n > 4 ? shape('M4 25c5-2 9 1 10 6s-2 9-6 8-6-6-4-14z', '#3a1c12', 'opacity=".85"') : '') +
  neck(n > 4 ? -46 : -34, 15, 6.200, dark, n > 4 ? 14 : 10) + box(-8, 43, 16, 3.400, 1.400, '#3a2113') + box(-5, 43.600, 10, 1, .4, '#f6f1e6') +
  threads(n, 4, n > 4 ? -46 : -34, 6, 44) + `<g transform="translate(0 ${n > 4 ? -46 : -34})">${shape('M-3.200 0L-4.800-15Q0-17.500 4.800-15L3.200 0z', side)}${box(-3.200, -.8, 6.400, 1.400, .4, '#f6f1e6')}${pegs(n / 2, -12.500, n > 4 ? 4 : 6, 4.300)}</g>`
const electric = (d, c, guard, n, long, maple, bass) => shape(d, sinkOf(c)) + `<g transform="translate(0 30) scale(.95) translate(0 -30)">${shape(d, c)}</g>` + gloss(d, .2) +
  shape('M-6 12C-13 13-13 24-11 34C-9 44 2 40 8 47C15 52 17 44 13 38C9 31 12 22 6 12z', guard) + neck(-long, 13, n > 4 ? 6 : 6.400, maple, bass ? 16 : 18) +
  (bass ? box(-6, 24, 6.400, 4.400, 1.400, '#1c1a1c') + box(0, 28, 6.400, 4.400, 1.400, '#1c1a1c') : many(3, i => box(-5.500, 18 + i * 8, 11, 3.400, 1.700, '#1c1a1c') + many(6, k => dot(-3.800 + k * 1.500, 19.700 + i * 8, .5, '#e4eaec')))) +
  box(-6, bass ? 43 : 41, 12, 5, 1, '#d8dfe2') + threads(n, 4, -long, n > 4 ? 6.500 : 7, bass ? 45 : 43, '#f4f6f7', bass ? .85 : .55) + dot(10.500, 40.500, 1.800, '#f6f1e6') + dot(13, 46, 1.800, '#f6f1e6') +
  `<g transform="translate(0 ${-long})">${shape('M-3.200 0C-4-3-5-5-4.600-9C-4-14-2-20 2-21C6-21.500 7-17 5-15C4-9 4-4 3.200 0z', maple)}${box(-3.200, -.8, 6.400, 1.300, .4, '#f6f1e6')}${many(n, i => line(`M${-4 + i * (n > 4 ? .5 : .8)} ${-4 - i * (n > 4 ? 2.600 : 4)}h-3`, '#b9c4c9', 1) + oval(-8 + i * (n > 4 ? .5 : .8), -4 - i * (n > 4 ? 2.600 : 4), 1.700, 1.200, '#d8dfe2'))}</g>`
function sinkOf(c) { return sink(c, .35) }
const bowed = (side, face, long, pin = 0) => belly(VIOLIN, side, face, sink(face, .35)) + gloss(VIOLIN, .2) + fholes + shape('M-2.800 -' + long + 'h5.600L4 24h-8z', '#1c1a1c') +
  shape('M-3.400 40h6.800L2 57h-4z', '#241a16') + box(-6, 31.500, 12, 1.900, .8, '#e6bd84') + threads(4, 3.600, -long, 6, 40, '#f4f1ea', .5) +
  `<g transform="translate(0 ${-long})">${shape('M-2.800 0L-2.400-11h4.800L2.800 0z', side)}${dot(0, -13, 3.700, side)}${dot(0, -13, 1.800, sink(side, .4))}${many(2, i => line(`M-2 ${-3 - i * 4.500}h-5.500M2 ${-5 - i * 4.500}h5.500`, '#1c1a1c', 1.700))}</g>` + (pin ? line(`M0 60V${60 + pin}`, '#7b888f', 1.600) : '')
const stick = (x, y0, y1, turn) => `<g transform="translate(${x} 0) rotate(${turn})">${line(`M0 ${y0}C3.500 ${y0 + 22} 3.500 ${y1 - 22} 0 ${y1}`, '#6b3216', 2.300)}${line(`M-2.200 ${y0 + 1}V${y1 - 5}`, '#f8f4ea', 1.300)}${box(-3.600, y1 - 9, 4, 6, 1, '#1c1a1c')}</g>`

const sitar = shape(both(0, -6, [[-5, 2, -21, 8, -21, 30], [-21, 48, -10, 55, 0, 55]]), '#7a3412') + shape(both(0, 0, [[-5, 6, -17.500, 12, -17.500, 30], [-17.500, 45, -9, 51, 0, 51]]), '#cf8a3e') +
  many(2, s => `<g transform="scale(${s ? -1 : 1} 1)">${line('M-13 20c3 3 3 8 0 11', '#f6e7c4', 1)}${dot(-10, 38, 1.200, '#5b2710')}${dot(-12, 25.500, 1, '#5b2710')}</g>`) + dot(0, 46, 1.300, '#5b2710') +
  box(-4.600, -86, 9.200, 98, 1.600, '#9a4a1c') + box(-3.600, -84, 7.200, 95, 1, '#b8652c') + many(16, i => line(`M-5.200 ${6 - i * 5}C-3 ${4.200 - i * 5} 3 ${4.200 - i * 5} 5.200 ${6 - i * 5}`, '#f0c868', 1.500)) +
  oval(0, -80, 9.500, 10.500, '#a4561f') + box(-3.600, -92, 7.200, 24, 1, '#b8652c') + line('M-9-80c4 5 14 5 18 0', '#6e3110', .9) + threads(6, 5, -88, 7, 40, '#fff4d8', .5) + box(-6.500, 36, 13, 4, 1, '#f6f1e6') +
  many(5, i => line(`M4.600 ${-58 + i * 11}h5`, '#7a3412', 1.500) + dot(11, -58 + i * 11, 2, '#f6f1e6')) + many(2, i => line(`M-3 ${-90 + i * 6}h-7`, '#7a3412', 1.700) + dot(-11.500, -90 + i * 6, 2.300, '#f6f1e6') + line(`M3 ${-88 + i * 6}h7`, '#7a3412', 1.700) + dot(11.500, -88 + i * 6, 2.300, '#f6f1e6'))
// The veena lies on its side: great bowl right, long fretted neck, second gourd below, dragon's head left.
const veena = oval(-31, 17, 13.500, 13, '#c98a3e') + oval(-31, 6, 5, 3, '#8a5a1f') + many(5, i => line(`M${-40 + i * 4.500} ${8 + Math.abs(i - 2) * 1.500}Q${-37.500 + i * 3.200} 18 ${-34 + i * 1.500} 29`, '#8a5a1f', .6)) +
  shape('M14-9C22-22 56-22 59 2C61 24 44 33 33 31C20 29 12 14 14 5z', '#7c3b1c') + shape('M17-7C25-17 52-17 55 0C55 5 20 8 17 3z', '#c07a3c') + many(6, i => line(`M${22 + i * 6} 5Q${24 + i * 5} 20 ${30 + i * 2} 30`, '#5b2710', .7)) +
  shape('M-52-8L22-7V5L-52 4z', '#8f4a20') + box(-52, -8, 74, 3.400, .8, '#2b1a12') + many(20, i => box(-50 + i * 3.500, -10.200, 1.300, 3.600, .5, '#f0c868')) + box(-52, 1, 74, 1, 0, '#f6e7c4') +
  many(4, i => line(`M-52 ${-11.200 + i * .9}L47 ${-13.200 + i * 1.400}`, '#fff6dc', .5)) + box(40, -14, 8, 7, 1, '#f6f1e6') + dot(27, -4, 1.400, '#3a1c10') + dot(35, -5, 1.400, '#3a1c10') +
  many(4, i => line(`M${-49 + i * 6}-9V-17`, '#5b2710', 1.700) + dot(-49 + i * 6, -18, 2.100, '#f6f1e6')) +
  shape('M-50-8C-60-9-60 2-56 8C-53 14-57 18-61 17C-61 22-54 24-49 19C-45 14-47 8-46 4z', '#e2ab3c') + dot(-55, 1, 1.200, '#b8322b') + line('M-61 17c2-1 4-1 5 1', '#7a4a10', .9) + line('M-54-5c3 1 5 4 5 8', '#a8741c', 1)

const drawn = {
  9: page(acoustic('#9a5526', '#e3b36e', 6, 1), 42, 56, 71, 1),
  10: page(electric(STRAT, '#1f8fa6', '#f3efe4', 6, 50, '#d99f5a'), 42, 55, 72, .98),
  11: page(`${shape('M-3 2L-25 58Q-19 62-12 58L0 34L12 58Q19 62 25 58L3 2z', '#7d1712')}${shape('M-2 4L-22.500 56Q-18 59-13 56L0 30L13 56Q18 59 22.500 56L2 4z', '#d8362c')}${shape('M0 14L-7 34 0 26 7 34z', '#f3efe4')}${neck(-50, 18, 6, '#2b1a14', 18)}${box(-5.500, 19, 11, 3.400, 1, '#1c1a1c')}${box(-5.500, 25, 11, 3.400, 1, '#1c1a1c')}${box(-5, 32, 10, 3, 1, '#d8dfe2')}${threads(6, 4, -50, 6, 33, '#f4f6f7')}<g transform="translate(0 -50)">${shape('M-3 0L-6-12 0-22 6-12 3 0z', '#d8362c')}${box(-3.200, -.8, 6.400, 1.300, .4, '#f6f1e6')}${pegs(3, -13, 4, 4.500)}</g>`, 42, 58, 68, .88),
  12: page(electric(PRECISION, '#c2582f', '#2a2322', 4, 58, '#c98d4e', 1), 42, 58, 73, .94),
  13: page(acoustic('#a5632f', '#dca25a', 4, 1), 38, 58, 62, 1.120),
  15: page(sitar, 38, 42, 83, .74),
  16: page(veena, -14, 64, 66, 1),
  17: page(dot(0, 36, 22.500, '#7b888f') + dot(0, 36, 21, '#d8dfe2') + dot(0, 36, 18.500, '#f8f3e6') + many(16, i => { const a = i * Math.PI / 8; return box(-1, -1.800, 2, 3.600, .6, '#7b888f', `transform="translate(${(21.700 * Math.cos(a)).toFixed(2)} ${(36 + 21.700 * Math.sin(a)).toFixed(2)}) rotate(${i * 22.500 + 90})"`) }) + neck(-52, 17, 5.600, '#3a2014', 18) + box(-6, 42, 12, 2.600, .8, '#8a4a22') + box(-3.500, 54, 7, 4, 1, '#b9c4c9') + threads(5, 3.800, -52, 6, 54, '#ece7da') + line('M-3-22h-4', '#7b888f', 1) + dot(-8, -22, 1.700, '#f6f1e6') + `<g transform="translate(0 -52)">${shape('M-3 0L-5.500-8-3.500-11-4.500-17Q0-20 4.500-17L3.500-11 5.500-8 3 0z', '#5b3320')}${pegs(2, -14, 6.500, 4)}${dot(0, -9, 1.500, '#f6f1e6')}</g>`, 42, 56, 70, 1),
  18: page(belly(PEAR, '#6b3216', '#d79a55') + grain(8, 30, 10, 55, '#8a5a2a') + gloss(PEAR) + dot(0, 24, 7.500, '#5b2710') + dot(0, 24, 6.300, '#1c100b') + many(8, i => line(`M0 24L${(6 * Math.cos(i * .785)).toFixed(2)} ${(24 + 6 * Math.sin(i * .785)).toFixed(2)}`, '#d79a55', .8)) + dot(-8, 37, 2.300, '#1c100b') + dot(8, 37, 2.300, '#1c100b') + box(-3, -30, 6, 44, .8, '#1f1411') + box(-9, 47, 18, 3, 1.200, '#3a2113') + threads(6, 4, -30, 9, 47) + `<g transform="translate(0 -30) rotate(-62)">${shape('M-3 2L-2.400-24Q0-26 2.400-24L3 2z', '#7c3b1c')}${many(5, i => line(`M-2 ${-4 - i * 4}h-5.500M2 ${-6 - i * 4}h5.500`, '#1f1411', 1.500))}</g>`, 38, 56, 58, 1.120),
  20: page(belly(PEAR, '#5b2c17', '#e0b277') + grain(8, 30, 10, 55, '#a5763f') + shape('M-3 6L-3.600-34h7.200L3 6z', '#5b2c17') + many(4, i => box(-4.500, -30 + i * 8, 9, 4.600, 1.200, '#f3ead6')) + many(9, i => box(-6 - i * .25, 4 + i * 3.800, 12 + i * .5, 1.300, .5, '#8a5a2a')) + box(-8, 45, 16, 3.400, 1.200, '#6b3a1c') + threads(4, 5, -34, 8, 46) + `<g transform="translate(0 -34)">${shape('M-3.600 0L-3-14C-6-18-3-23 0-24C3-23 6-18 3-14L3.600 0z', '#5b2c17')}${dot(0, -18, 1.900, '#f3ead6')}${many(2, i => line(`M-3 ${-4 - i * 6}h-7M3 ${-4 - i * 6}h7`, '#2b1610', 2))}</g>`, 30, 60, 60, 1.100),
  22: page(`<g>${bowed('#7e3214', '#c4662c', 32)}</g>${stick(31, -44, 60, 0)}`, 24, 53, 58, 1.020),
  23: page(`${bowed('#6b2a12', '#ad5424', 36, 12)}${stick(0, -46, 46, 0).replace('translate(0 0) rotate(0)', 'translate(4 34) rotate(68)')}`, 0, 64, 54, .92),
  24: page(`${belly(both(0, 0, [[-3, 4, -14, 5, -14.500, 14], [-14.500, 18, -12.500, 20, -11, 22.500], [-9.500, 26, -9.500, 31, -12, 34.500], [-15, 38, -20, 42, -20, 50], [-20, 58, -10, 61.500, 0, 61.500]]), '#47200f', '#86431f', '#2b130a')}${fholes}${shape('M-2.600-40h5.200L3.600 24h-7.200z', '#1c1a1c')}${shape('M-3.400 41h6.800L2 58h-4z', '#241a16')}${box(-6, 32, 12, 1.900, .8, '#d9b27a')}${threads(4, 3.600, -40, 6, 41, '#e8e2d4', .7)}<g transform="translate(0 -40)">${shape('M-2.800 0L-3-12h6L2.800 0z', '#47200f')}${dot(0, -14, 3.500, '#5e2c14')}${many(2, i => line(`M-3 ${-4 - i * 5}h-4M3 ${-4 - i * 5}h4`, '#e2ab3c', 1.600) + dot(-8, -4 - i * 5, 1.500, '#e2ab3c') + dot(8, -4 - i * 5, 1.500, '#e2ab3c'))}</g>${line('M0 61V70', '#7b888f', 1.700)}`, 0, 64, 57, .98),
  25: page(`<g transform="translate(-34 8) scale(.78)">${bowed('#5e240f', '#a14b20', 36, 10)}</g><g transform="translate(33 14) scale(.62)">${bowed('#7e3214', '#cf7434', 32)}</g><g transform="translate(2 -4) scale(.7)">${bowed('#6b2a12', '#b95c28', 34)}</g>`, 0, 64, 48, .98),
  26: page(`${line('M0-52V44', '#3a1c12', 3.600)}${line('M-1.200-34V40M1.200-28V40', '#f4f1ea', .6)}${line('M-3-44h-10M-3-34h-10', '#3a1c12', 3)}${dot(-14, -44, 2.400, '#f3ead6')}${dot(-14, -34, 2.400, '#f3ead6')}${shape('M0-52C1-58 7-59 9-55', 'none', 'stroke="#3a1c12" stroke-width="3" stroke-linecap="round"')}${line('M-3-14h6', '#d8362c', 2.400)}${shape('M-13 36L-11 58H11L13 36z', '#7c2f16')}${shape('M-13 36L-13 42 13 42 13 36z', '#51200f')}${oval(0, 36, 13, 4.200, '#a9a06b')}${many(7, i => line(`M${-9 + i * 3} 34.500l1.500 2.500`, '#5f5a38', .7))}${box(-3, 34, 6, 2, .8, '#e6bd84')}${stick(21, -30, 58, 0)}`, 14, 60, 62, 1),
  27: page(`${shape(both(-9, -40, [[-9, -40, -10, -22, -10, -6], [-10, 2, -7, 6, -9, 12], [-11, 18, -17, 24, -17, 40], [-17, 52, -9, 56, 0, 56]]), '#7c3a18')}${shape(both(-6.500, -37, [[-6.500, -37, -7.500, -20, -7.500, -4], [-7.500, 2, -6, 4, -6, 6]]), '#a85a28')}${shape(both(-6, 12, [[-9, 18, -14.500, 26, -14.500, 40], [-14.500, 50, -8, 53, 0, 53]]), '#efe0bf')}${shape('M-5-52L-9-40H9L5-52Q0-58-5-52z', '#5b2710')}${line('M-3.500-49Q0-53 3.500-49', '#e2ab3c', 1.300)}${threads(3, 7, -40, 6, 46, '#fff6dc', .9)}${many(9, i => dot(6.500, -30 + i * 4, .8, '#f0c868'))}${many(3, i => line(`M-9 ${-46 + i * 6}h-6M9 ${-46 + i * 6}h6`, '#3a1c10', 2) + dot(-16, -46 + i * 6, 2, '#f3ead6') + dot(16, -46 + i * 6, 2, '#f3ead6'))}${many(6, i => line(`M10 ${-20 + i * 4}h4`, '#3a1c10', 1) + dot(15, -20 + i * 4, 1.200, '#f3ead6'))}${box(-6, 32, 12, 2.600, 1, '#8a5a2a')}${stick(31, -44, 54, 0)}`, 10, 56, 63, .98),
}

export const art = instrumentArt.map((svg, i) => lit(drawn[i] ?? svg.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ')))
if (process.argv[2]) {
  fs.mkdirSync(process.argv[2], { recursive: true })
  art.forEach((svg, i) => fs.writeFileSync(`${process.argv[2]}/${i}.svg`, svg))
}
