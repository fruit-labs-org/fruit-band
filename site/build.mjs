// node site/build.mjs: writes the whole website to site/out. Needs mac/bank/out (recordings), mac/build (art) and the pictures in site/media.
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { open } from '../tools/engine.mjs'
import * as conf from './config.mjs'
import { page, credits, missing } from './pages.mjs'
const here = new URL('.', import.meta.url).pathname, root = here + '../', out = here + 'out/', A = out + 'assets/'
fs.rmSync(out, { recursive: true, force: true }); for (const d of ['assets/art', 'assets/bank', 'assets/shots']) fs.mkdirSync(out + d, { recursive: true })
const { x } = await open(), p = x.blood_alloc(1 << 16, 16) >>> 0, n = x.sw_book(p, 1 << 16)
const book = JSON.parse(new TextDecoder().decode(new Uint8Array(x.memory.buffer, p, n))), parts = root + 'mac/bank/out/parts/'
const all = book.instruments.map((q, id) => ({ id, ...q, real: fs.existsSync(`${parts}${id}.json`) })).slice(0, 70)
export const STAGE = [13, 53, 29, 15, 26, 16, 46, 14, 8, 54], KITS = [64, 67, 63]
for (const id of [...STAGE, ...KITS]) {
  fs.writeFileSync(`${A}bank/${id}.json`, JSON.stringify(JSON.parse(fs.readFileSync(`${parts}${id}.json`)).map(z => z.map(v => +(+v).toPrecision(9)))))
  fs.copyFileSync(`${parts}${id}.pcm`, `${A}bank/${id}.pcm`)
}
for (const { id } of all) fs.copyFileSync(`${root}mac/build/Fruit Band.app/Contents/Resources/art/${id}.svg`, `${A}art/${id}.svg`)
fs.copyFileSync(root + 'web/swara.wasm', A + 'engine.wasm'); fs.copyFileSync(root + 'web/dmsans.woff2', A + 'dmsans.woff2'); fs.copyFileSync(root + 'mac/icon.svg', A + 'icon.svg')
for (const f of ['worklet.js', 'app.js', 'site.css']) fs.copyFileSync(here + 'src/' + f, A + f)
for (const f of fs.readdirSync(here + 'media')) fs.copyFileSync(here + 'media/' + f, A + (/^(dark|light)-/.test(f) ? 'shots/' : '') + f)
const src = fs.readFileSync(root + 'src/voice.blood', 'utf8').split('\n'), at = src.findIndex(l => l.includes('the buzz of a sitar')) // real lines from the engine
if (at < 0) throw Error('the sitar lines left voice.blood: pick another example for the Blood section')
const code = src.slice(at, at + 6).map(l => l.replace(/^ {8}/, '').replace(/^(\/\/ .*?): /, '$1:\n// ')).join('\n')
const ctx = { ...conf, code, all, stage: STAGE.map(i => all[i]), kits: KITS.map(i => all[i]), size: f => { const p = here + '../release/' + f; return fs.existsSync(p) ? Math.round(fs.statSync(p).size / 1e6) + '\u00a0MB' : '' } }
fs.writeFileSync(out + 'index.html', page(ctx)); fs.mkdirSync(out + 'credits'); fs.writeFileSync(out + 'credits/index.html', credits(ctx, fs.readFileSync(root + 'CREDITS.md', 'utf8'))); fs.writeFileSync(out + '404.html', missing(ctx))
fs.writeFileSync(out + '_headers', `/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n  X-Frame-Options: DENY\n  Content-Security-Policy: default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self'\n/assets/bank/*\n  Cache-Control: public, max-age=604800\n/assets/art/*\n  Cache-Control: public, max-age=604800\n`)
fs.writeFileSync(out + 'robots.txt', `User-agent: *\nAllow: /\nSitemap: ${conf.SITE}/sitemap.xml\n`)
fs.writeFileSync(out + 'sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${conf.SITE}/</loc></url><url><loc>${conf.SITE}/credits/</loc></url></urlset>\n`)
const big = execFileSync('find', [out, '-type', 'f', '-size', '+25600k']).toString().trim(); if (big) throw Error('Cloudflare takes files up to 25 MB: ' + big)
console.log('site/out', execFileSync('du', ['-sh', out]).toString().split('\t')[0])
