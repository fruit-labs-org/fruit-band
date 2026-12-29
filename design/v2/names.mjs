// Checks the two lists of new instruments: count, repeated names, and drawing helpers that icons.js does not have yet.
import fs from 'node:fs'
import {tribes} from './tribes.mjs'
import * as r from './rows.mjs'
const rows=Object.values(r).find(Array.isArray),read=f=>fs.readFileSync(new URL('../../'+f,import.meta.url),'utf8')
const old=[...read('src/catalog.blood').matchAll(/info\("([^"]+)"/g)].map(m=>m[1]),icons=read('web/icons.js')
const all=[...old,...rows.map(x=>x[0]),...tribes.map(x=>x[0])],used=new Set
for(const x of[...rows,...tribes])for(const m of x[8].matchAll(/\b([a-z]\w*)\(/gi))used.add(m[1])
console.log('existing',old.length,'rows',rows.length,'tribes',tribes.length)
console.log('repeated names',all.filter((n,i)=>all.findIndex(a=>a.toLowerCase()===n.toLowerCase())!==i))
console.log('helpers missing in icons.js',[...used].filter(u=>!new RegExp(`(const|function|let)\\s+${u}\\b|\\b${u}\\s*=`).test(icons)))
console.log('families',Object.entries([...rows,...tribes].reduce((a,x)=>(a[x[1]]=(a[x[1]]||0)+1,a),{})))
