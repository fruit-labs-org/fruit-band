import {real,f0,D} from './feat.mjs'
import {REF} from './fit.mjs'
export function pitch(a,lo,hi){const s=4800,L=9600;let best=0,at=0;const sc=[];for(let lag=Math.floor(48000/hi);lag<=48000/lo;lag++){let c=0,e=0,q=0;for(let i=0;i<L;i+=3){const x=a[s+i],y=a[s+i+lag];c+=x*y;e+=x*x;q+=y*y}const r=c/Math.sqrt(e*q+1e-9);sc.push([lag,r]);if(r>best){best=r;at=lag}}
  const first=sc.find(([l,r],i)=>r>best*.93&&r>=(sc[i-1]?.[1]??-1)&&r>=(sc[i+1]?.[1]??-1));return[48000/(first?.[0]??at),best]}
if(process.argv[1].endsWith('pitch.mjs'))for(const k in REF){const[b,p,ns]=REF[k];console.log(k,D.ins.find(x=>x.bank===b&&x.prog===p).name.trim(),ns.map(n=>{const r=real(b,p,n);const[f,c]=pitch(r.a,f0(n)/4.3,f0(n)*4.3);return`${n}:${(12*Math.log2(f/f0(n))).toFixed(1)}(${c.toFixed(2)}) root${r.root} loop${r.loopAt.toFixed(2)}`}).join('  '))}
