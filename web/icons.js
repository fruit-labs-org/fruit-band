// Every picture in Swara is drawn here as SVG. Instruments use a 64x64 box, controls a 24x24 box.

const wrap = (body, turn = 0) => `<svg viewBox="0 0 64 64" aria-hidden="true">${turn ? `<g transform="rotate(${turn} 32 32)">${body}</g>` : body}</svg>`
const box = (x, y, w, h, r, f, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${f}" ${extra}/>`
const dot = (x, y, r, f, extra = '') => `<circle cx="${x}" cy="${y}" r="${r}" fill="${f}" ${extra}/>`
const oval = (x, y, a, b, f, extra = '') => `<ellipse cx="${x}" cy="${y}" rx="${a}" ry="${b}" fill="${f}" ${extra}/>`
const shape = (d, f, extra = '') => `<path d="${d}" fill="${f}" ${extra}/>`
const line = (d, c, w = 1.5, extra = '') => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`
const many = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join('')

const WOOD = '#b9743a', DARK = '#5b3320', PALE = '#e6bd84', BLACK = '#24201f', IVORY = '#f6f1e6', STEEL = '#b9c4c9', IRON = '#7b888f', GOLD = '#e2ab3c', DEEP = '#b57f1f', RED = '#b8322b'

const strings = (n, x, w, y1, y2, c = '#f4ead8') => many(n, i => line(`M${x - w / 2 + (n > 1 ? i * w / (n - 1) : w / 2)} ${y1}V${y2}`, c, .7))

const BODY = {
  guitar: 'M32 28c-7 0-9 3-9 7 0 3 2 4 2 6 0 3-5 4-5 11 0 7 6 10 12 10s12-3 12-10c0-7-5-8-5-11 0-2 2-3 2-6 0-4-2-7-9-7z',
  violin: 'M32 27c-6 0-8 3-8 7 0 3 2 3 3 5 1 3-1 4-3 5-2 1-3 3-3 7 0 7 5 10 11 10s11-3 11-10c0-4-1-6-3-7-2-1-4-2-3-5 1-2 3-2 3-5 0-4-2-7-8-7z',
  electric: 'M27 34c-3-5-8-4-7 1 1 4 3 5 2 9-1 5-3 7-2 11 1 5 7 7 12 6s11-2 12-7c1-4-2-6-2-10s4-8 2-12c-2-3-5 0-8 3z',
  pear: 'M32 22c-3 7-12 14-12 26 0 8 5 13 12 13s12-5 12-13c0-12-9-19-12-26z',
  round: 'M32 33a14 14 0 1 0 .01 0z',
  half: 'M18 46a14 14 0 0 0 28 0c0-9-6-14-14-14s-14 5-14 14z',
}
/** Any instrument with a neck: body shape, colours, neck and strings. */
function lute({ body = 'guitar', wood = WOOD, top = PALE, neck = DARK, hole = 0, n = 6, long = 6, wide = 5, pegs = 3, frets = 5, extra = '', turn = 42, head = DARK, fs = 0 }) {
  const bridge = 54
  return wrap(
    box(32 - wide / 2, long, wide, 40 - long, 1, neck) +
    many(frets, i => box(32 - wide / 2, long + 7 + i * 4, wide, .7, 0, '#d9c7a4')) +
    shape(BODY[body], wood) +
    `<g transform="translate(32 45) scale(.86) translate(-32 -45)">${shape(BODY[body], top)}</g>` +
    (body !== 'electric' ? '' : box(27, 40, 10, 2.6, 1, BLACK) + box(27, 46, 10, 2.6, 1, BLACK)) +
    (wide ? box(32 - wide / 2, 28, wide, hole ? 9 : 5, 0, neck) : '') +
    (hole ? dot(32, 41, hole, BLACK) + dot(32, 41, hole + .9, 'none', `stroke="${wood}" stroke-width=".8"`) : '') +
    (fs ? line('M27 41c-2 2 1 5-1 8M37 41c2 2-1 5 1 8', BLACK, 1.3) : '') +
    box(27, bridge, 10, 2.2, 1, DARK) +
    strings(n, 32, wide - 1.4, long + 1, bridge) +
    shape(`M${32 - wide / 2 - 1} ${long}l1-6h${wide}l1 6z`, head) +
    many(pegs, i => dot(32 - wide / 2 - 2.4, long - 1 - i * 2.2 + 1, 1.2, IVORY) + dot(32 + wide / 2 + 2.4, long - 1 - i * 2.2 + 1, 1.2, IVORY)) + extra, turn)
}
const bow = line('M50 8C56 22 56 42 50 58', DARK, 1.8) + line('M50 8V58', IVORY, 1)

/** A straight pipe with finger holes. */
function pipe({ c = STEEL, d = IRON, len = 54, w = 6, holes = 6, bands = 0, bell = 0, lip = 0, turn = 45, extra = '' }) {
  const y = 32 - len / 2
  return wrap((bell ? shape(`M${32 - w / 2} ${y + len - 12}h${w}l${bell} 12h${-w - bell * 2}z`, c) + oval(32, y + len, w / 2 + bell, 1.8, d) : '') +
    box(32 - w / 2, y, w, len - (bell ? 10 : 0), w / 2.4, c) + box(32 + w / 2 - 1.6, y + 1, 1.2, len - (bell ? 14 : 3), .6, d, 'opacity=".5"') +
    many(holes, i => dot(32, y + len * .38 + i * (len * .075), 1.35, BLACK)) +
    many(bands, i => box(31.4 - w / 2, y + 5 + i * (len / bands - 1), w + 1.2, 2, .6, d)) +
    (lip ? oval(32, y + 9, 1.6, 2.4, BLACK) : '') + extra, turn)
}
/** Tuned bars on a frame. */
const bars = (c, d, n = 7, tubes = '') => wrap((tubes ? many(n, i => box(9 + i * (46 / n) + 1, 32, 46 / n - 3, 20 - i * 1.7, 1.4, tubes)) : line('M8 50L20 40M56 50L44 40', DARK, 2.4)) +
  shape('M6 24L58 28V31L6 27z', DARK) + shape('M6 42L58 38V35L6 39z', DARK) +
  many(n, i => box(9 + i * (46 / n), 17 + i * 1.5, 46 / n - 1.6, 31 - i * 3, 1.4, c) + dot(9 + i * (46 / n) + (46 / n - 1.6) / 2, 21 + i * 1.4, .7, d)) +
  line('M40 5L30 19', PALE, 1.6) + dot(29.5, 20, 3, RED))
/** A drum seen from slightly above. */
const drum = ({ x = 32, y = 22, r = 17, h = 24, c = RED, skin = IVORY, rim = STEEL, taper = 0, lace = 0, eye = 0, foot = '' }) =>
  foot + shape(`M${x - r} ${y}V${y + h - 4}Q${x - r + taper} ${y + h + r * .36} ${x} ${y + h + r * .36}T${x + r - taper} ${y + h - 4}L${x + r} ${y}z`, c) +
  (lace ? line(`M${x - r} ${y + 3}` + many(6, i => `L${x - r + (i + .5) * r / 3} ${y + h + (i % 2 ? 0 : 1)}L${x - r + (i + 1) * r / 3} ${y + 5}`), PALE, 1.1) : '') +
  oval(x, y, r, r * .36, rim) + oval(x, y - .5, r - 1.6, r * .3, skin) + (eye ? oval(x, y - .5, r * .42, r * .13, BLACK) : '')
const cymbal = (x, y, r) => line(`M${x} ${y}V58`, IRON, 1.5) + oval(x, y, r, r * .24, GOLD) + oval(x, y - .8, r * .3, r * .1, DEEP)

const whiteKeys = (x, y, w, h, n) => box(x, y, w, h, 1, IVORY) + many(n - 1, i => box(x + (i + 1) * w / n - .3, y, .6, h, 0, '#8b8579')) +
  many(n, i => [0, 1, 3, 4, 5].includes(i % 7) && i < n - 1 ? box(x + (i + 1) * w / n - w / n * .3, y, w / n * .6, h * .6, .4, BLACK) : '')
const upright = (c, top, extra = '') => wrap(box(9, 12, 46, 26, 2, c) + box(12, 15, 40, 14, 1, top) + box(6, 36, 52, 6, 1.5, c) + whiteKeys(9, 34, 46, 7, 12) + box(9, 42, 4, 14, 1, c) + box(51, 42, 4, 14, 1, c) + box(14, 42, 36, 9, 0, top) + line('M29 55h6', GOLD, 2) + extra)
const synth = (c, knobs, screen) => wrap(box(4, 20, 56, 26, 3, c) + whiteKeys(8, 31, 48, 12, 14) + many(5, i => dot(30 + i * 5.5, 25.5, 1.8, knobs)) + box(9, 23, 14, 5, 1, screen))

export const instrumentArt = [
  // Keys
  wrap(shape('M8 34C8 20 14 9 30 9c12 0 10 11 17 14 6 3 9 5 9 11z', BLACK) + shape('M12 31C13 20 18 12 29 12c9 0 8 11 15 14 4 2 7 3 8 5z', DEEP) + strings(9, 27, 24, 17, 31, '#f4dfa8') + line('M44 30L52 8', IRON, 1.2) + box(6, 33, 52, 8, 2, BLACK) + whiteKeys(9, 34.5, 46, 6.5, 14) + box(10, 41, 4, 15, 1, BLACK) + box(50, 41, 4, 15, 1, BLACK) + box(30, 41, 3, 13, 1, BLACK) + line('M27 55h9', GOLD, 2)),
  upright('#7a4a2b', '#5b3320', line('M20 19h24', '#d9c7a4', 1)),
  wrap(box(5, 21, 54, 18, 4, '#2d2b30') + box(5, 21, 54, 5, 3, RED) + whiteKeys(9, 29, 46, 9, 14) + line('M14 39L9 58M50 39L55 58', STEEL, 2.2) + dot(12, 23.5, 1.2, IVORY) + dot(17, 23.5, 1.2, IVORY)),
  wrap(shape('M6 33L10 26 54 11 58 14 57 34z', '#2f6b4f') + shape('M12 29L52 15 53 31 12 31z', GOLD) + strings(10, 32, 36, 20, 31, '#fff6da') + box(6, 33, 40, 7, 1.5, '#2f6b4f') + many(12, i => box(8.5 + i * 3, 34.5, 2.6, 5, .3, BLACK) + (i % 7 !== 2 && i % 7 !== 6 ? box(10.6 + i * 3, 34.5, 1.5, 3, .2, IVORY) : '')) + line('M12 40V57M42 40V57M54 34V57', '#c98d3e', 3)),
  wrap(box(12, 13, 40, 27, 3, '#4c6f91') + box(15, 16, 34, 13, 2, '#7ea3c4') + many(8, i => box(17 + i * 4, 18, 2.6, 9 - i * .6, .8, IVORY)) + box(9, 37, 46, 7, 2, '#3a5875') + whiteKeys(12, 38, 40, 5.4, 10) + box(13, 44, 4, 13, 1, '#3a5875') + box(47, 44, 4, 13, 1, '#3a5875')),
  wrap(many(9, i => { const h = [30, 25, 20, 16, 13, 16, 20, 25, 30][i]; return box(8 + i * 5.4, 38 - h, 4.4, h, 2, i % 2 ? STEEL : '#d8dfe2') + shape(`M${8.7 + i * 5.4} 34h3l-1.5-3z`, BLACK) }) + box(6, 37, 52, 20, 2, DARK) + whiteKeys(14, 41, 36, 4, 12) + whiteKeys(14, 46, 36, 4, 12) + many(4, i => dot(10, 41 + i * 3, 1, IVORY) + dot(54, 41 + i * 3, 1, IVORY))),
  wrap(box(8, 14, 48, 34, 2, '#8a4f2a') + whiteKeys(13, 27, 38, 5, 14) + whiteKeys(13, 34, 38, 5, 14) + many(9, i => box(14 + i * 4.1, 17, 2.4, 7, .6, [IVORY, RED, IVORY, BLACK][i % 4])) + box(12, 48, 4, 10, 1, DARK) + box(48, 48, 4, 10, 1, DARK) + box(8, 42, 48, 3, 0, DARK)),
  wrap(shape('M10 18L54 14V30H10z', '#7c2f24') + many(6, i => line(`M12 ${27 - i * 2}L52 ${26 - i * 2.2}`, '#c9564a', 1)) + box(7, 29, 50, 22, 2, WOOD) + box(7, 29, 50, 7, 2, DARK) + many(6, i => dot(13 + i * 7.6, 32.5, 1.8, IVORY)) + whiteKeys(10, 39, 44, 10, 14)),
  wrap(shape('M22 12L42 16V50L22 54z', '#2b2b2f') + many(6, i => line(`M${24 + i * 3.2} ${13 + i * .6}V${53 - i * .6}`, i % 2 ? '#d9584c' : '#efe6d6', 1.5)) + box(6, 10, 17, 44, 3, RED) + `<g transform="rotate(90 14.5 32)">${whiteKeys(-4.5, 25, 38, 9, 10)}</g>` + box(41, 14, 17, 38, 3, RED) + many(12, i => dot(46 + (i % 3) * 4, 21 + Math.floor(i / 3) * 7, 1.4, IVORY))),
  // Plucked strings
  lute({ hole: 4.2 }),
  lute({ body: 'electric', wood: '#2f7f8f', top: '#3d9caf', neck: '#c98d4e', head: '#c98d4e', wide: 4.4, extra: dot(38, 53, 1.2, IVORY) + dot(41, 50, 1.2, IVORY) }),
  wrap(shape('M32 32L46 62 37 59 32 48 27 59 18 62z', RED) + shape('M32 36L42 58 37 56 32 45 27 56 22 58z', '#d9493f') + box(30, 4, 4, 38, 1, BLACK) + many(7, i => box(30, 9 + i * 3.6, 4, .6, 0, IVORY)) + shape('M28.5 6L32-3l3.5 9z', RED) + strings(4, 32, 2.6, 5, 48) + box(28, 42, 8, 2.4, 1, BLACK) + box(28, 47, 8, 2, 1, STEEL), 42),
  lute({ body: 'electric', wood: '#8c3b2a', top: '#b2543a', n: 4, wide: 4.4, long: 2, pegs: 2, frets: 7, neck: DARK }),
  lute({ wood: '#a5632f', top: '#d79a57', n: 4, long: 14, hole: 3.6, pegs: 2, frets: 3 }),
  wrap(line('M16 56C12 30 14 12 22 8c10-4 14 8 28 4', GOLD, 4.4) + shape('M14 57L50 12l3 2L24 58z', DEEP) + many(9, i => line(`M${20 + i * 3.4} ${[12, 9.5, 10, 12, 13.6, 14.4, 14.6, 14, 13.4][i]}V${53 - i * 4.4}`, IVORY, .9)) + box(11, 55, 17, 4, 2, DEEP)),
  lute({ body: 'round', wood: '#a4561f', top: '#d08a3d', n: 5, wide: 6, long: 1, frets: 8, pegs: 4, neck: '#8a4a1f', extra: oval(32, 11, 5, 6, '#a4561f') + many(3, i => dot(37.6, 16 + i * 5, 1.1, IVORY)) + box(28, 51, 8, 3, .6, IVORY) }),
  lute({ body: 'round', wood: '#7c3b1c', top: '#b06a32', n: 4, wide: 6, long: 2, frets: 9, pegs: 2, neck: '#c88b45', extra: oval(32, 9, 6.6, 6, '#d5a255') + dot(32, 9, 2, '#7c3b1c') + dot(27, 42, .9, BLACK) + dot(37, 42, .9, BLACK) }),
  lute({ body: 'round', wood: STEEL, top: IVORY, n: 5, wide: 4.2, long: 2, frets: 7, pegs: 2, extra: many(12, i => dot(32 + 13 * Math.cos(i * .5236), 47 + 13 * Math.sin(i * .5236), 1, IRON)) }),
  lute({ body: 'pear', wood: DARK, top: '#cf924e', n: 5, wide: 4, long: 14, frets: 0, hole: 4, pegs: 0, extra: shape('M30 14l-9-8 2-3 11 8z', DARK) + many(3, i => line(`M${23 + i * 2.6} ${3.4 + i * 2.2}l2-3`, IVORY, 1.2)) }),
  wrap(shape('M4 40L56 18l4 6L10 50z', '#b5763c') + shape('M4 40l6 10-1 4-7-10z', DARK) + many(6, i => line(`M${8 + i * .9} ${41 + i * 1.5}L${55 + i * .7} ${20 + i * .9}`, IVORY, .7)) + many(6, i => shape(`M${17 + i * 6.4} ${41 - i * 3.6}l2-6 3 5z`, IVORY)) + line('M12 50l1 7M56 27l1 7', DARK, 2.4)),
  lute({ body: 'pear', wood: '#6d3a20', top: '#d9a869', n: 4, wide: 4.6, long: 10, frets: 4, pegs: 2, neck: '#6d3a20', extra: many(6, i => box(27, 33 + i * 2.6, 10, .9, .4, '#7a4a2b')) }),
  wrap(box(30.4, 3, 3.2, 40, 1, DARK) + many(6, i => box(29.6, 7 + i * 4, 4.8, 1.4, .6, IVORY)) + many(5, i => line(`M31 ${8 + i * 4}L${25 + i} 46M33 ${8 + i * 4}L${39 - i} 46`, IVORY, .6)) + shape('M15 44a17 16 0 0 0 34 0z', '#c98d3e') + oval(32, 44, 17, 6, IVORY) + line('M24 34V52M40 34V52', DARK, 2) + box(29, 42, 6, 5, .6, DARK) + many(9, i => dot(16.6 + i * 3.85, 47.6 + Math.sin(i / 8 * 3.14) * 3.2, .7, GOLD))),
  // Bowed strings
  lute({ body: 'violin', wood: '#7e3a18', top: '#b85f28', n: 4, wide: 3.6, long: 10, frets: 0, pegs: 2, neck: BLACK, fs: 1, turn: 30, extra: bow }),
  lute({ body: 'violin', wood: '#6b2f16', top: '#a04d22', n: 4, wide: 3.6, long: 8, frets: 0, pegs: 2, neck: BLACK, fs: 1, turn: 0, extra: line('M32 60v4', IRON, 1.6) + `<g transform="rotate(62 32 44) translate(-16 8)">${bow}</g>` }),
  lute({ body: 'violin', wood: '#4a2413', top: '#7c4222', n: 4, wide: 4, long: 5, frets: 0, pegs: 2, neck: BLACK, fs: 1, turn: 0, extra: line('M32 60v4', IRON, 1.6) }),
  wrap(`<g transform="translate(-13 4) scale(.8)">${lute({ body: 'violin', wood: '#6b2f16', top: '#a04d22', n: 4, wide: 3.6, long: 8, frets: 0, pegs: 2, neck: BLACK, fs: 1, turn: 0 }).replace(/<\/?svg[^>]*>/g, '')}</g><g transform="translate(28 14) scale(.68)">${lute({ body: 'violin', wood: '#7e3a18', top: '#c46a30', n: 4, wide: 3.6, long: 8, frets: 0, pegs: 2, neck: BLACK, fs: 1, turn: 0 }).replace(/<\/?svg[^>]*>/g, '')}</g>`),
  wrap(box(30.6, 5, 2.8, 42, 1.2, DARK) + line('M26 10h8M26 16h8', DARK, 2.6) + line('M31.4 12V44M32.6 17V44', IVORY, .7) + shape('M24 42h16l2 14H22z', '#7e3a18') + oval(32, 42, 8, 2.4, '#8f9a5b') + bow, 14),
  wrap(shape('M24 10h16v16c0 4-3 5-3 9s6 6 6 14c0 8-22 8-22 0 0-8 6-10 6-14s-3-5-3-9z', '#8a4a22') + shape('M24 36c2 4 14 4 16 0 1 5 2 8 2 12 0 6-20 6-20 0 0-4 1-7 2-12z', '#ead8b4') + strings(3, 32, 5, 10, 50) + many(4, i => dot(21.5, 12 + i * 4, 1.4, IVORY) + dot(42.5, 12 + i * 4, 1.4, IVORY)) + box(28, 48, 8, 2, 1, DARK) + `<g transform="translate(3 0)">${bow}</g>`, 10),
  // Flutes
  pipe({ len: 58, w: 5, holes: 0, bands: 3, lip: 1, extra: many(8, i => dot(32, 26 + i * 3.7, 1.9, '#e4ebee', `stroke="${IRON}" stroke-width=".7"`)) }),
  pipe({ c: '#d9a557', d: '#a9742b', len: 58, w: 6.4, holes: 6, lip: 1, extra: box(28.4, 6, 7.2, 1.6, .5, RED) + box(28.4, 52, 7.2, 1.6, .5, RED) + box(28.4, 49, 7.2, .9, .4, RED) }),
  pipe({ c: '#c9973f', d: '#8b5f1f', len: 54, w: 7, holes: 4, bands: 3, bell: 1.5, extra: shape('M28.5 5h7l-1.6 4h-3.8z', IVORY) }),
  wrap(many(10, i => box(7 + i * 5, 12, 4.4, 40 - i * 3, 2.2, i % 2 ? '#c98d3e' : '#dda656') + oval(9.2 + i * 5, 13.6, 1.5, 1, DARK)) + shape('M5 20L58 18v3.4L5 23.6z', RED) + shape('M5 28L58 24v3L5 31.4z', RED)),
  wrap(shape('M8 34c0-9 10-15 24-13 6-9 11-10 15-7 3 3 0 7-5 10 9 3 14 8 14 14 0 8-11 13-24 13S8 45 8 34z', '#4b7f8c') + shape('M12 34c1-6 9-10 19-9', 'none', 'stroke="#7fb3bf" stroke-width="2" stroke-linecap="round"') + many(4, i => dot(22 + i * 7, 33 + (i % 2) * 2, 2, BLACK)) + many(3, i => dot(25 + i * 7, 42, 1.7, BLACK)) + dot(45, 17, 1.3, BLACK)),
  pipe({ c: '#d7b24a', d: '#8f6d18', len: 50, w: 4.6, holes: 6, extra: box(29, 7, 6, 11, 2, '#2f7a4d') + box(30.6, 14, 2.8, 1.6, .3, BLACK) }),
  // Reeds and brass
  pipe({ c: BLACK, d: '#55504e', len: 56, w: 5.4, holes: 0, bell: 3.6, bands: 4, extra: many(7, i => dot(32, 20 + i * 4, 1.7, STEEL)) + shape('M30 4h4v5h-4z', '#4a4441') + line('M35.4 22v22', STEEL, 1) }),
  pipe({ c: '#3b2119', d: '#7a5a4a', len: 52, w: 4.6, holes: 0, bell: 2.6, bands: 3, extra: many(8, i => dot(32 + (i % 2) * 1.6, 18 + i * 3.6, 1.5, STEEL)) + line('M32 6V1', PALE, 1.8) }),
  wrap(line('M20 9c6-3 10 0 10 6v26c0 14 20 14 20 1v-8', GOLD, 6.5) + shape('M43 36L59 31 53 46C50 50 45 48 46.6 42z', GOLD) + shape('M45.6 36L59 31l-1.6 4L47 40z', DEEP) + line('M20 9l-7 3', BLACK, 3.4) + many(5, i => dot(30, 18 + i * 5.4, 2.5, '#fff0c4', `stroke="${DEEP}" stroke-width=".9"`)) + line('M35 18v20', DEEP, 1.4)),
  pipe({ c: '#3a221a', d: '#6b4332', len: 58, w: 4.6, holes: 7, bell: 7, extra: shape('M28 47L20.4 61h23.2L36 47z', GOLD) + oval(32, 61, 11.6, 2.4, DEEP) + line('M32 4V0', PALE, 2) + oval(32, 5, 4, 1.1, IVORY) }),
  pipe({ c: '#8a4a22', d: '#5b3320', len: 50, w: 4.6, holes: 7, bell: 5.6, extra: shape('M28.6 45L22 57h20l-6.6-12z', STEEL) + oval(32, 57, 10, 2.2, IRON) + line('M32 8V3', PALE, 2) + oval(32, 9, 3.6, 1, IVORY) }),
  wrap(line('M30 34L22 6M36 32L36 4M42 34L51 8', BLACK, 3.2) + many(3, i => line(['M24.2 14l-1-4', 'M36 12V8', 'M48.4 16l1.4-4'][i], IVORY, 3.8)) + shape('M12 42c0-10 12-14 24-13 14 1 20 6 19 14-1 9-12 12-23 12S12 51 12 42z', '#a8322d') + line('M17 34c8 8 26 12 37 8M13 44c10 8 24 11 36 7M28 29c-4 8-4 18 0 26M42 30c-3 8-3 16-1 24', '#2f6b4f', 1.8) + line('M15 45L4 58', BLACK, 3) + line('M14 34L6 26', BLACK, 2.6)),
  wrap(box(5, 20, 54, 24, 5, STEEL) + box(5, 28, 54, 8, 0, '#7a2a22') + many(10, i => box(8 + i * 4.9, 29.4, 3.4, 5.2, .6, BLACK)) + line('M12 24.4h40M12 40h40', '#e7edef', 1.4) + dot(8, 24, 1, IRON) + dot(56, 24, 1, IRON)),
  wrap(line('M6 28h38', GOLD, 4) + shape('M42 26c6 0 10-3 16-9v24c-6-6-10-9-16-9z', GOLD) + oval(58, 29, 2.4, 12, DEEP) + line('M16 28c-6 0-6 13 0 13h24c7 0 7-13 0-13', GOLD, 3.2) + many(3, i => box(22 + i * 6, 19, 4, 20, 1.6, '#f0c868') + box(23.4 + i * 6, 15, 1.4, 5, 0, STEEL) + dot(24 + i * 6, 14.6, 1.9, IVORY)) + box(2, 25.4, 5, 5.2, 1.4, STEEL)),
  wrap(line('M4 24h34M8 40h40', GOLD, 3) + line('M8 40C1 40 1 24 8 24', GOLD, 3) + line('M48 40c8 0 8-16 0-16', GOLD, 3) + shape('M34 22.6c8 0 14-3 22-11v25c-8-8-14-11-22-11z', GOLD) + oval(57, 24, 2.4, 12.6, DEEP) + line('M20 24v16M26 24v16', DEEP, 2) + box(1, 21.4, 4, 5, 1.4, STEEL)),
  wrap(dot(30, 30, 15, 'none', `stroke="${GOLD}" stroke-width="4.4"`) + dot(30, 30, 8, 'none', `stroke="${DEEP}" stroke-width="3"`) + shape('M33 42c6-1 9-4 12-9l15 13c-6 9-14 13-24 13 1-6 1-12-3-17z', GOLD) + line('M60 46c-6 9-14 13-24 13', DEEP, 2.4) + line('M17 22L6 10', GOLD, 3) + dot(5.4, 9.4, 2.4, STEEL) + many(3, i => dot(24 + i * 5, 30, 1.9, IVORY))),
  wrap(shape('M20 6h28c-4 5-6 9-6 16H26c0-7-2-11-6-16z', GOLD) + oval(34, 6, 14, 3, DEEP) + line('M34 20v26c0 12-20 12-20 0V30c0-6 12-6 12 0v14', GOLD, 6) + line('M34 34h9c6 0 6 14 0 14h-9', GOLD, 3.4) + many(3, i => box(35.4 + i * 4.4, 26, 3, 14, 1.2, '#f0c868') + dot(36.9 + i * 4.4, 25, 1.7, IVORY)) + line('M14 34L7 26', GOLD, 2.4) + dot(6.4, 25.4, 2.2, STEEL)),
  wrap(shape('M28.6 2h6l2.4 54c0 4-10 4-10 0z', '#9a5326') + many(4, i => shape(`M${28.2 - i * .3} ${10 + i * 12}h${7.4 + i * .7}l.3 4h${-8 - i * .7}z`, ['#e9c46a', RED, IVORY, '#2b2b2f'][i])) + many(9, i => dot(30 + (i % 2) * 3.6, 19 + i * 4, .8, IVORY)) + oval(32, 56.6, 5, 1.8, BLACK), 48),
  // Bells and mallets
  bars('#a34f2b', '#5b2714', 7, '#d9a441'),
  bars('#d9a869', '#7a4a2b', 8),
  bars('#d8dfe2', IRON, 7, '#9aa7ad'),
  wrap(box(5, 16, 54, 34, 3, '#33507a') + many(9, i => box(8.5 + i * 5.3, 20 + i * .9, 4.1, 26 - i * 1.9, 1, '#e8eef0') + dot(10.5 + i * 5.3, 23 + i * .9, .7, IRON)) + line('M50 7L38 24', PALE, 1.6) + dot(37.6, 24.6, 2.6, GOLD)),
  wrap(line('M7 10h50M9 10v48M55 10v48M5 58h9M50 58h9', '#6b3f26', 3) + many(8, i => box(13 + i * 5, 13, 3.4, 40 - i * 3.2, 1.6, i % 2 ? '#d3a136' : GOLD)) + line('M58 24L48 32', PALE, 1.8) + box(44, 29.6, 6, 4.4, 1.4, BLACK, 'transform="rotate(-38 47 32)"')),
  wrap(shape('M10 27L50 27 56 20 16 20z', '#d27a82') + box(10, 27, 40, 24, 2, '#b9505c') + shape('M50 27L56 20V44L50 51z', '#93394a') + box(15, 32, 30, 11, 2, BLACK) + box(16.4, 34, 27, 5, 2.4, GOLD) + many(10, i => dot(18 + (i * 7) % 24, 35 + (i % 3) * 1.5, .6, BLACK)) + many(9, i => line(`M${17.6 + i * 3} 42.6v-3`, STEEL, 1.4)) + line('M54 34h5v-6', IRON, 2) + dot(59, 27, 2.2, IVORY)),
  wrap(shape('M12 14c12-5 28-5 40 0l-3 40c-10 5-24 5-34 0z', '#a5632f') + dot(32, 43, 5.4, BLACK) + box(14, 23, 36, 3, 1.4, DARK) + many(9, i => { const h = 19 - Math.abs(i - 4) * 2.4; return box(15.6 + i * 3.7, 15, 2.6, h, 1.2, '#dfe6e8') })),
  wrap(line('M16 42l-5 16M48 42l5 16', IRON, 2) + shape('M7 25c0 14 11 22 25 22s25-8 25-22z', '#a5b1b7') + oval(32, 25, 25, 10, '#e4eaec') + oval(32, 26, 21.5, 7.6, '#c3ced3') + oval(20, 24, 6, 2.6, '#edf2f3', `stroke="${IRON}" stroke-width=".8"`) + oval(33, 21.6, 6, 2, '#edf2f3', `stroke="${IRON}" stroke-width=".8"`) + oval(45, 25, 5.4, 2.4, '#edf2f3', `stroke="${IRON}" stroke-width=".8"`) + oval(32, 29.6, 7, 2.6, '#edf2f3', `stroke="${IRON}" stroke-width=".8"`)),
  wrap(shape('M4 34C8 18 20 13 32 13s24 5 28 21C52 48 42 52 32 52S12 48 4 34z', '#6a5a4f') + oval(32, 33, 28, 9, '#8b776a') + shape('M4 34C8 18 20 13 32 13s24 5 28 21c-6 6-16 9-28 9S10 40 4 34z', '#8b776a') + oval(32, 20, 7, 3.2, '#b09a8a') + many(6, i => { const a = Math.PI * (.08 + i * .168); return oval(32 - 20 * Math.cos(a), 26 + 9.6 * Math.sin(a), 4.2, 2.3, '#5a4a40') + oval(32 - 20 * Math.cos(a), 25.6 + 9.6 * Math.sin(a), 2.2, 1.1, '#a18c7d') })),
  wrap(shape('M6 44c0-6 6-8 6-14h40c0 6 6 8 6 14v7H6z', RED) + shape('M10 47h44v4H10z', GOLD) + many(6, i => box(10 + i * 7.6, 22, 6, 16, 1.4, i % 2 ? DEEP : GOLD) + dot(13 + i * 7.6, 30, 1.4, '#ffe6a6')) + shape('M8 22c-4-4-2-10 3-11 0 4 2 6 5 7zM56 22c4-4 2-10-3-11 0 4-2 6-5 7z', GOLD)),
  wrap(oval(32, 53, 18, 4, '#7c2f58') + shape('M9 27c1 17 10 25 23 25s22-8 23-25z', DEEP) + shape('M9 27c1 17 10 25 23 25-8-5-12-13-12-25z', GOLD) + oval(32, 27, 23, 6.6, '#8a5f12') + oval(32, 27, 23, 6.6, 'none', `stroke="${GOLD}" stroke-width="2.2"`) + line('M60 8L50 26', DARK, 4) + line('M56.6 14L53 20.6', RED, 4.6)),
  wrap(shape('M14 20h36l10 28H4z', '#8a4a22') + shape('M17 23h30l7.6 22H9.4z', '#c98a4b') + many(8, i => line(`M${15.6 - i * .75} ${25 + i * 2.6}H${48.4 + i * .75}`, IVORY, .8)) + many(4, i => dot(20 - i * 1.5, 26 + i * 5, 1.3, DARK) + dot(43 + i * 1.8, 26 + i * 5, 1.3, DARK)) + line('M22 8L30 30M42 8L36 34', PALE, 1.8)),
  // Voice and synth
  wrap(many(3, i => { const x = [17, 47, 32][i], y = [22, 22, 18][i], c = ['#3e6c8f', '#7c4b86', '#b8463e'][i], s = ['#8a5a3c', '#e3b48c', '#c68b5f'][i]; return shape(`M${x - 12} 58c0-16 4-22 12-22s12 6 12 22z`, c) + shape(`M${x - 4} 37l4 6 4-6z`, IVORY) + dot(x, y + 6, 8, s) + shape(`M${x - 8} ${y + 5}c0-10 16-10 16 0-4-3-12-3-16 0z`, BLACK) + oval(x, y + 9.6, 2, 2.6, '#5a1f1f') })),
  synth('#2b2f3a', '#f0a13c', '#5fd0c0'),
  synth('#e7e2d6', '#7c6fd1', '#b9a8f0'),
  synth('#1f3a34', '#e25a4a', '#f2d36b'),
  // Drums
  wrap(cymbal(11, 14, 10) + cymbal(53, 12, 10) + drum({ x: 22, y: 20, r: 8.5, h: 11, c: '#c23b32' }) + drum({ x: 42, y: 20, r: 8.5, h: 11, c: '#c23b32' }) + dot(32, 44, 15, '#a52d26') + dot(32, 44, 12.6, IVORY) + dot(32, 44, 4, '#c23b32') + drum({ x: 11, y: 38, r: 9, h: 10, c: STEEL, rim: IRON }) + drum({ x: 53, y: 38, r: 9, h: 14, c: '#c23b32' })),
  wrap(box(5, 11, 54, 42, 4, '#26282d') + many(16, i => box(9 + (i % 8) * 5.9, 38 + Math.floor(i / 8) * 6.4, 4.6, 4.6, .8, ['#d9493f', '#ef8d32', '#f2cf4f', IVORY][Math.floor((i % 8) / 2)])) + many(10, i => dot(12 + (i % 5) * 7, 18 + Math.floor(i / 5) * 9, 2.3, i % 3 ? IVORY : '#ef8d32')) + box(46, 15, 10, 7, 1, '#c8412f') + box(46, 25, 10, 6, 1, '#4a4e57')),
  wrap(drum({ x: 45, y: 28, r: 12, h: 22, c: '#9a5a2c', rim: PALE, eye: 1, taper: -1.5, lace: 1 }) + drum({ x: 19, y: 25, r: 15, h: 24, c: STEEL, rim: PALE, eye: 1, taper: 5 })),
  wrap(shape('M9 24C22 14 42 14 55 24V42C42 52 22 52 9 42z', '#8a4520') + many(9, i => line(`M10 ${25 + i * 2}C24 ${17 + i * 3.6} 40 ${17 + i * 3.6} 54 ${25 + i * 2}`, i % 2 ? '#c98d4e' : '#5b2c14', 1)) + oval(9, 33, 4.4, 10, IVORY) + oval(9, 33, 2, 4.6, BLACK) + oval(55, 33, 4, 10, PALE) + oval(55, 33, 1.6, 4, '#a8874e')),
  wrap(drum({ x: 20, y: 15, r: 11, h: 34, c: '#c4752f', taper: 4, rim: GOLD }) + box(9.4, 26, 21, 2.4, 0, GOLD) + drum({ x: 45, y: 18, r: 11, h: 32, c: '#a8322d', taper: 4, rim: GOLD }) + box(34.4, 29, 21, 2.4, 0, GOLD) + line('M12 50l-3 9M28 50l3 9M38 50l-3 9M52 50l3 9', IRON, 1.8)),
  wrap(shape('M14 16c0 16 9 18 12 26 1 5-1 12-3 16h18c-2-4-4-11-3-16 3-8 12-10 12-26z', '#7c4222') + line('M14 19l7 13 5-12 6 14 6-14 5 12 7-13', PALE, 1.4) + line('M22 33h20M25 38h14', RED, 2) + oval(32, 16, 18, 6, DARK) + oval(32, 15.4, 16, 4.8, IVORY)),
  wrap(line('M12 58L24 40M52 58L40 40', '#7a3a1f', 4) + dot(32, 30, 23, '#a8322d') + dot(32, 30, 18.6, IVORY) + many(18, i => dot(32 + 20.8 * Math.cos(i * .349), 30 + 20.8 * Math.sin(i * .349), 1, GOLD)) + shape('M32 20a10 10 0 0 1 8.7 15A5 5 0 0 0 32 30a5 5 0 0 1-8.7-5A10 10 0 0 1 32 20z', BLACK) + shape('M23.3 35A10 10 0 0 0 40.7 35 5 5 0 0 0 32 30a5 5 0 0 1-8.7 5z', RED)),
  wrap(shape('M12 18C24 12 40 12 52 18V44C40 50 24 50 12 44z', '#d2872f') + line('M14 20l9 25 9-28 9 28 9-25', IVORY, 1.5) + oval(12, 31, 5, 13, IVORY) + oval(52, 31, 5, 13, PALE) + oval(12, 31, 5, 13, 'none', `stroke="${RED}" stroke-width="1.8"`) + oval(52, 31, 5, 13, 'none', `stroke="${RED}" stroke-width="1.8"`) + line('M4 54c4-4 8-6 6-16', DARK, 2.4) + line('M60 54L54 38', PALE, 1.8)),
  wrap(shape('M18 34a10 10 0 0 1 2-19 13 13 0 0 1 24 2 9 9 0 0 1 2 17z', '#a9c3d2') + line('M22 40l-3 8M32 40l-3 8M42 40l-3 8', '#3f86b5', 2.6) + dot(50, 14, 6, '#f2b632') + shape('M4 58c8-6 14 2 22-3s14 3 34-3v9H4z', '#3b8a63')),
  wrap(shape('M8 26h48v28a3 3 0 0 1-3 3H11a3 3 0 0 1-3-3z', '#2c2e33') + `<g transform="rotate(-12 8 24)">${box(8, 14, 48, 10, 1.6, '#2c2e33') + many(4, i => shape(`M${13 + i * 12} 14h6l-5 10h-6z`, IVORY))}</g>` + shape('M27 34l14 7.6-14 7.6z', '#ef8d32')),
]

const ui = (d, extra = '') => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d ? `<path d="${d}"/>` : ''}${extra}</svg>`
const solid = d => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="${d}"/></svg>`

export const icons = {
  play: solid('M7 4.6v14.8c0 .9 1 1.4 1.7.9l11-7.4c.7-.4.7-1.4 0-1.8l-11-7.4c-.7-.5-1.7 0-1.7.9z'),
  stop: solid('M7.5 5.5h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2z'),
  record: solid('M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14z'),
  start: ui('M19 5v14L8 12zM5 5v14'),
  undo: ui('M4 9h10a5.5 5.5 0 0 1 0 11h-3M4 9l4.5-4.5M4 9l4.5 4.5'),
  redo: ui('M20 9H10a5.5 5.5 0 0 0 0 11h3M20 9l-4.5-4.5M20 9l-4.5 4.5'),
  metronome: ui('M8.5 3.5h7L19 20.5H5zM12 15l6-9M6.2 15h11.6'),
  loop: ui('M17 2.5l3 3-3 3M4 11.5v-2a4 4 0 0 1 4-4h12M7 21.5l-3-3 3-3M20 12.5v2a4 4 0 0 1-4 4H4'),
  search: ui('M20 20l-4.4-4.4', '<circle cx="10.8" cy="10.8" r="6.3"/>'),
  minus: ui('M6 12h12'), plus: ui('M12 6v12M6 12h12'), close: ui('M6 6l12 12M18 6L6 18'), check: ui('M5 12.5l4.5 4.5L19 7.5'),
  up: ui('M6 14.5l6-6 6 6'), down: ui('M6 9.5l6 6 6-6'),
  sound: ui('M4 9.5v5h3.5L12 18.5v-13L7.500 9.500zM15.500 9a4 4 0 0 1 0 6M18 6.500a7.700 7.700 0 0 1 0 11'),
  mute: ui('M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM16 9.500l5 5M21 9.500l-5 5'),
  solo: ui('M4 15v-2.500a8 8 0 0 1 16 0V15M4 15.500a2 2 0 0 1 4 0v2.500a2 2 0 0 1-4 0zM16 15.500a2 2 0 0 1 4 0v2.500a2 2 0 0 1-4 0z'),
  swap: ui('M4 8h14M14.500 4.500L18 8l-3.500 3.500M20 16H6M9.500 12.500L6 16l3.500 3.500'),
  trash: ui('M4.500 7h15M9 7V4.500h6V7M6.500 7l.8 12.500h9.400L17.500 7M10 10.500v5.500M14 10.500v5.500'),
  pencil: ui('M4.500 19.500l1-4.500L16 4.500l3.500 3.500L9 18.500zM13.500 7l3.500 3.500'),
  file: ui('M6 3.500h8l4.500 4.500v12.500H6zM14 3.500V8h4.500'),
  folder: ui('M3.500 6.500h6l2 2.500h9v10.500h-17z'),
  save: ui('M12 4v11M7.500 10.500L12 15l4.500-4.500M4.500 19.500h15'),
  wave: ui('M3 12h1.500M7 8v8M10 4.500v15M13 9v6M16 6v12M19 10v4M21.500 12h-.5'),
  moon: ui('M19.500 14.500A8 8 0 0 1 9.500 4.500a8 8 0 1 0 10 10z'),
  sun: ui('M12 2.500v2M12 19.500v2M2.500 12h2M19.500 12h2M5.300 5.300l1.400 1.400M17.300 17.300l1.400 1.400M5.300 18.700l1.400-1.400M17.300 6.700l1.400-1.400', '<circle cx="12" cy="12" r="4"/>'),
  keys: ui('M3.500 5.500h17v13h-17zM9.200 11.500v7M14.800 11.500v7M7.700 5.500v6h3v-6M13.300 5.500v6h3v-6'),
  drum: ui('M4 8.500v7.500c0 2 3.600 3.500 8 3.500s8-1.500 8-3.500V8.500M7.500 11.500L10 19M16.500 11.500L14 19', '<ellipse cx="12" cy="8.500" rx="8" ry="3.500"/>'),
  notes: ui('M4 6.500h6M12 10.500h7M7 14.500h5M14 18.500h6'),
  tracks: ui('M4 6h9M16 6h4M4 12h5M12 12h8M4 18h12M19 18h1'),
  learn: ui('M12 6.500C10 5 7 4.500 3.500 4.500v13.500c3.500 0 6.500.5 8.500 2 2-1.500 5-2 8.500-2V4.500C17 4.500 14 5 12 6.500zM12 6.500V20'),
  pedal: ui('M8 3.500h8M12 3.500v5M8.500 8.500h7l1.500 9.500a2.500 2.500 0 0 1-2.500 2.500h-5A2.500 2.500 0 0 1 7 18z'),
  plug: ui('M9 3.500V8M15 3.500V8M6.500 8h11v3.500a5.500 5.500 0 0 1-11 0zM12 17v3.500'),
  help: ui('M9.500 9.500a2.500 2.500 0 1 1 3.600 2.300c-.8.400-1.100 1-1.100 1.900M12 16.700v.1', '<circle cx="12" cy="12" r="8.700"/>'),
  ear: ui('M7 9.500a5 5 0 0 1 10 0c0 4-3.500 4.500-3.500 7.500a3 3 0 0 1-5.500 1.500M10 10a2 2 0 0 1 4 0c0 1.500-1.500 1.800-1.500 3'),
}

const fx = (d, extra = '') => ui(d, extra)
/** One drawing per pad of the two sound-effect kits. */
export const effectArt = {
  70: [
    fx('M7 14a4 4 0 0 1 .5-8 5 5 0 0 1 9.500 1 3.500 3.500 0 0 1 0 7zM8 17l-1 3M12.500 17l-1 3M17 17l-1 3'), fx('M7 13a4 4 0 0 1 .5-8 5 5 0 0 1 9.500 1 3.500 3.500 0 0 1 0 7M12.500 10L9.500 15h4L11 20.500'),
    fx('M3 9h10a2.500 2.500 0 1 0-2.500-2.500M3 13h15a2.500 2.500 0 1 1-2.500 2.500M3 17h7a2 2 0 1 1-2 2'), fx('M2.500 17c3 0 3-2 6-2s3 2 6 2 3-2 6.500-2M4 12c0-5 4-7.500 8-7 4 .5 5 4 3 5.500-1.500 1-3-.5-2-2'),
    fx('M4 13c0-5 4-7.500 8-7.500 3 0 4.500 2 4.500 4L21 11l-4.500 1c0 5-4 7-8 7L4 21l1.500-4.500A7 7 0 0 1 4 13zM13 9v.1'), fx('M7 14c0-3 2.500-5 6-5s5.500 1.500 5.500 4-2 4-5.500 4H9a2.500 2.500 0 0 1-2-3zM10 17l-2.500 3M14 17l2.500 3M18 11l3-5M17 10l1-5M12 9l-3-3-3 5'),
    fx('M12 3c1 4 5.500 5.500 5.500 11a5.500 5.500 0 0 1-11 0c0-2.500 1.500-3.500 2-5.500 1.500 1 2 2 2 3.500C12.500 10 12.500 6 12 3z'), fx('M12 3.500c3 4.500 5.500 7 5.500 10.500a5.500 5.500 0 0 1-11 0c0-3.500 2.500-6 5.500-10.500zM9.500 14.500a2.500 2.500 0 0 0 2 2.500'),
    fx('M8 3c-3 4 4 6 1 10s1 5-1 8M15 3c-3 4 4 6 1 10s1 5-1 8'), fx('M6 4.500l2.500 2h7L18 4.500V14a6 6 0 0 1-12 0zM12 12l-1 1.500h2zM9.500 20v1M14.500 20v1', '<circle cx="9.300" cy="10" r="1.700"/><circle cx="14.700" cy="10" r="1.700"/>'),
    fx('M4 14c0-4 3.500-6 8-6s8 2 8 6-3.500 5-8 5-8-1-8-5zM7.500 14.500c3 1.500 6 1.500 9 0', '<circle cx="7.500" cy="7.500" r="2.200"/><circle cx="16.500" cy="7.500" r="2.200"/>'), fx('M12 20C6 15.500 3.500 12.500 3.500 9A4.500 4.500 0 0 1 12 7a4.500 4.500 0 0 1 8.500 2c0 3.500-2.500 6.500-8.500 11zM4.500 12h4l1.500-3 2.500 5.500 1.500-2.500h5'),
  ],
  71: [
    fx('M3 8c6-3 12-3 18 0M5 12.500c4-2 9-2 13 0M8 17c2.500-1 5.500-1 8 0'), fx('M12 3v9M8.500 9L12 12.500 15.500 9M3.500 17h17M6.500 20.500h11M4 13l2 1.500M20 13l-2 1.500'),
    fx('M3 20C11 19 16 14 19.500 5M14.500 6l5-1.500L21 9.500'), fx('M3 4C11 5 16 10 19.500 19M14.500 18l5 1.500L21 14.500'),
    fx('M3 14.500l8-3M14 10.300l7-2.800M3 19l4-1.500M13 15.500l5-2M8 7.500l5-2'), fx('M12 8v8M10 9.500h3a1.500 1.500 0 0 1 0 3h-2M10 14.500h4', '<circle cx="12" cy="12" r="8.500"/>'),
    fx('M4 19h5M15 19h5M6.500 16C7 9 9 6 12 6s5 3 5.500 9M14.500 12.500l3 3 3-3'), fx('M13 3L5.500 13.500H11L10 21l8-11h-5.500z'),
    fx('M7 18v-5a5 5 0 0 1 10 0v5M5 18h14v2.500H5zM12 3v2M4.500 6L6 7.500M19.500 6L18 7.500M2.500 12h2M19.500 12h2'), fx('M12 3l1.800 4.700L18 5l-.7 5L22 11.500l-4.500 2 2 5-5-1.500L12 21.500 10 17l-5 2 1.500-5.500L2 11.500l4.700-1.300L6 5l4.300 2.700z'),
    fx('M12 6.500a5.500 5.500 0 0 1 5.500 5.500', '<circle cx="12" cy="12" r="8.500"/><circle cx="12" cy="12" r="2.200"/>'), fx('M8.500 20.500L5 14l2-1 2 2.500V6.500a1.300 1.300 0 0 1 2.600 0V12M11.600 7.500a1.300 1.300 0 0 1 2.600 0V12M14.200 9a1.300 1.300 0 0 1 2.600 0v6c0 3.500-2 5.500-5 5.500M19.500 4.500l1.500-1M20 8h1.500M17 3.500L17.500 2'),
  ],
}
