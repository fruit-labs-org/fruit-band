// node site/serve.mjs: the built website on http://localhost:5199, with the same headers and 404 as Cloudflare.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'
const out = new URL('./out/', import.meta.url).pathname, T = { html: 'text/html; charset=utf-8', css: 'text/css', js: 'text/javascript', json: 'application/json', svg: 'image/svg+xml', jpg: 'image/jpeg', wasm: 'application/wasm', woff2: 'font/woff2', mp4: 'video/mp4', m4a: 'audio/mp4', txt: 'text/plain', xml: 'application/xml' }
const csp = fs.readFileSync(out + '_headers', 'utf8').match(/Content-Security-Policy: (.*)/)[1]
http.createServer((q, r) => {
  let f = path.normalize(path.join(out, decodeURIComponent(new URL(q.url, 'http://x').pathname))); if (!f.startsWith(out)) f = out; if (f.endsWith('/')) f += 'index.html'
  const ok = fs.existsSync(f) && fs.statSync(f).isFile(); if (!ok) f = out + '404.html'; const size = fs.statSync(f).size, h = { 'Content-Type': T[f.split('.').pop()] ?? 'application/octet-stream', 'Content-Security-Policy': csp, 'Accept-Ranges': 'bytes' }, m = /bytes=(\d*)-(\d*)/.exec(q.headers.range ?? '')
  if (ok && m) { const a = m[1] ? +m[1] : 0, b = m[2] ? Math.min(+m[2], size - 1) : size - 1; r.writeHead(206, { ...h, 'Content-Range': `bytes ${a}-${b}/${size}`, 'Content-Length': b - a + 1 }); return fs.createReadStream(f, { start: a, end: b }).pipe(r) }
  r.writeHead(ok ? 200 : 404, { ...h, 'Content-Length': size }); fs.createReadStream(f).pipe(r)
}).listen(5199, '127.0.0.1', () => console.log('http://localhost:5199'))
