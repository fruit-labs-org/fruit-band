// Downloads only the recordings that instruments.mjs names, into bank/src. `node fetch.mjs plan` just counts them.
import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { INSTRUMENTS } from './instruments.mjs'
import { noteOf } from './names.mjs'
const run = promisify(execFile), here = new URL('.', import.meta.url).pathname, src = here + 'src/'
fs.mkdirSync(src, { recursive: true })
const trees = {}
async function tree(repo) {
  if (trees[repo]) return trees[repo]
  return trees[repo] = (async () => {
    const [name, want] = repo.split('@'), file = src + name.replace('/', '__') + '.json'
    if (!fs.existsSync(file)) {
      const branch = want ?? (await run('gh', ['api', `repos/${name}`, '-q', '.default_branch'])).stdout.trim()
      const { stdout } = await run('gh', ['api', `repos/${name}/git/trees/${branch}?recursive=1`], { maxBuffer: 1 << 28 })
      const all = JSON.parse(stdout); if (all.truncated) throw Error('list cut short: ' + name)
      fs.writeFileSync(file, JSON.stringify({ branch, files: all.tree.filter(f => f.type === 'blob').map(f => [f.path, f.size]) }))
    }
    return JSON.parse(fs.readFileSync(file))
  })()
}
// Layers: what the pattern's first group caught, softest first.
export const layerOf = (m, order) => { const k = m[1] ?? ''; return order ? order.indexOf(k) : +k || 0 }
const thin = (list, n) => list.length <= n ? list : Array.from({ length: n }, (_, i) => list[Math.round(i * (list.length - 1) / (n - 1))])
export async function plan() {
  const out = {}
  for (const [id, ins] of Object.entries(INSTRUMENTS)) {
    const list = out[id] = []
    for (const [k, p] of (ins.pads ?? ins.parts).entries()) {
      if (!p) continue // This pad stays calculated.
      const name = p.repo.split('@')[0], t = await tree(p.repo)
      let hits = t.files.map(([f, size]) => ({ f, size, m: f.match(p.match) })).filter(h => h.m)
      if (!hits.length) throw Error(`nothing matches for ${id} part ${k}`)
      const local = f => src + name.replace('/', '__') + '/' + f, url = f => `https://raw.githubusercontent.com/${name}/${t.branch}/` + f.split('/').map(encodeURIComponent).join('/')
      if (ins.pads) {
        // At most four loudness layers, each with a few takes.
        const lay = f => { const b = path.basename(f); return +(b.match(/_vl(\d+)/)?.[1] ?? b.match(/_v(\d+)/)?.[1] ?? b.match(/_(\d+)_\d+_rr/)?.[1] ?? 0) }
        const by = {}; for (const h of hits) (by[lay(h.f)] ??= []).push(h)
        for (const [l, key] of thin(Object.keys(by).sort((a, b) => a - b), 4).entries()) for (const h of by[key].slice(0, ins.takes)) {
          const e = { part: k, layer: l, file: local(h.f), url: url(h.f), size: h.size, tune: p.tune ?? 0 }
          if (p.also) { const f2 = h.f.replaceAll('/oh/', `/${p.also}/`).replace('oh_', p.also + '_'), z = t.files.find(x => x[0] === f2); if (z) Object.assign(e, { file2: local(f2), url2: url(f2), size2: z[1] }) }
          list.push(e)
        }
      } else {
        let notes = hits.map(h => ({ ...h, note: ins.free ? 0 : noteOf(h.f), layer: layerOf(h.m, p.order ?? ins.order) })).filter(h => h.note !== null)
        if (ins.gap) { let last = -99; const keep = new Set(); for (const n of [...new Set(notes.map(h => h.note))].sort((a, b) => a - b)) if (n - last >= ins.gap) { keep.add(n); last = n } notes = notes.filter(h => keep.has(h.note)) }
        const seen = {}
        for (const h of notes) { const key = h.note + '/' + h.layer; if ((seen[key] = (seen[key] ?? 0) + 1) > (ins.takes ?? 1)) continue
          list.push({ part: k, layer: h.layer, note: h.note, file: local(h.f), url: url(h.f), size: h.size }) }
      }
    }
  }
  return out
}
if (process.argv[1].endsWith('fetch.mjs')) {
  const p = await plan(), want = new Map()
  for (const [id, l] of Object.entries(p)) { const n = l.reduce((a, e) => a + e.size + (e.size2 ?? 0), 0); console.log(id.padStart(3), String(l.length).padStart(4), 'files', (n / 1e6).toFixed(0).padStart(5), 'MB'); for (const e of l) { want.set(e.file, [e.url, e.size]); if (e.file2) want.set(e.file2, [e.url2, e.size2]) } }
  const todo = [...want].filter(([f, [, size]]) => !(fs.existsSync(f) && fs.statSync(f).size === size))
  console.log(want.size, 'files,', ([...want.values()].reduce((a, e) => a + e[1], 0) / 1e6).toFixed(0), 'MB;', todo.length, 'to get')
  if (process.argv[2] !== 'plan') {
    let i = 0, bad = 0
    await Promise.all(Array.from({ length: 16 }, async () => { while (i < todo.length) { const [f, [u, size]] = todo[i++]; fs.mkdirSync(path.dirname(f), { recursive: true })
      for (let k = 0; ; k++) try { await run('curl', ['-sfL', '--retry', '3', '-o', f, u]); if (fs.statSync(f).size !== size) throw Error('size'); break } catch (e) { if (k > 2) { bad++; console.log('failed', u); break } } } }))
    console.log(bad ? bad + ' failed' : 'all here')
  }
}
