import fs from 'node:fs'
const X=256,Y=282,f=n=>+n.toFixed(1),pt=(r,a)=>[X+r*Math.sin(a),Y-r*Math.cos(a)]
// A ring slice with straight, parallel gaps and rounded corners.
const slice=(a,half,r0,r1,gap,c0,c1)=>{const e=(r,s,cut=0)=>{const w=r*Math.tan(half)-gap;return[s*(w-cut),r]}
 const rot=([x,r])=>{const R=Math.hypot(x,r);const t=a+Math.atan2(x,r);return pt(R,t).map(f).join(' ')}
 const p=(s,r,d)=>{const w=(half-gap/r-d/r)*s;return pt(r,a+w).map(f).join(' ')}
 const q=(s,r,dr)=>pt(r+dr,a+s*(half-gap/(r+dr))).map(f).join(' ')
 return`M${q(-1,r0,c0)}L${q(-1,r1,-c1)}Q${p(-1,r1,0)} ${p(-1,r1,c1)}A${r1} ${r1} 0 0 1 ${p(1,r1,c1)}Q${p(1,r1,0)} ${q(1,r1,-c1)}L${q(1,r0,c0)}Q${p(1,r0,0)} ${p(1,r0,c0)}A${r0} ${r0} 0 0 0 ${p(-1,r0,c0)}Q${p(-1,r0,0)} ${q(-1,r0,c0)}Z`}
const D=Math.PI/180,st=36*D,C=['#17B8A6','#1E9FD6','#5B7CF0','#F6B12D','#F78B3A','#F0606A','#DB4A93']
const white=c=>C.map((k,i)=>`<path d="${slice((i-3)*st,st/2,78,212,4.5,9,26)}" fill="${c||k}"/>`).join('')
const black=c=>`<path d="${[0,1,3,4,5].map(i=>slice((i-2.5)*st,8.6*D,146,226,0,10,2)).join('')}" fill="${c}"/>`
const dot=c=>`<circle cx="${X}" cy="${Y}" r="46" fill="${c}"/>`
const svg=(b,extra='')=>`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"${extra}>${b}</svg>`
fs.writeFileSync('logo.svg',svg(`<rect width="512" height="512" rx="118" fill="#07263C"/>${white()}${black('#07263C')}${dot('#fff')}`))
fs.writeFileSync('mono.svg',svg(`${white('#07263C')}${black('#E6EEF3')}${dot('#07263C')}`))
