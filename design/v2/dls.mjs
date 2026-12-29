// Reads Apple's built-in instrument bank, only to measure real recordings.
import fs from 'node:fs'
export function load(path='/System/Library/Components/CoreAudio.component/Contents/Resources/gs_instruments.dls'){
  const b=fs.readFileSync(path), v=new DataView(b.buffer,b.byteOffset,b.length), id=o=>b.toString('latin1',o,o+4)
  const kids=(o,end)=>{const r=[];while(o+8<=end){const t=id(o),n=v.getUint32(o+4,true);r.push({t:t==='LIST'?id(o+8):t,o:o+8+(t==='LIST'?4:0),end:o+8+n});o+=8+n+(n&1)}return r}
  const top=kids(12,b.length), get=(l,t)=>l.find(c=>c.t===t)
  const waves=kids(get(top,'wvpl').o,get(top,'wvpl').end).map(w=>{const k=kids(w.o,w.end),f=get(k,'fmt '),d=get(k,'data'),s=get(k,'wsmp');
    const bits=v.getUint16(f.o+14,true),rate=v.getUint32(f.o+4,true);let ws=null;if(s)ws=rd(s.o)
    const nm=get(k,'INFO');let name='';if(nm){const i=get(kids(nm.o,nm.end),'INAM');if(i)name=b.toString('latin1',i.o,i.end).replace(/\0.*/,'')}
    return{rate,bits,o:d.o,end:d.end,ws,name}})
  function rd(o){const n=v.getUint32(o+16,true);const r={root:v.getUint16(o+4,true),fine:v.getInt16(o+6,true),gain:v.getInt32(o+8,true)};if(n){const l=o+v.getUint32(o,true);r.loop=[v.getUint32(l+8,true),v.getUint32(l+12,true)]}return r}
  const pt=get(top,'ptbl'), cues=v.getUint32(pt.o+4,true)
  const order=[];{ // map by offset
    const base=get(top,'wvpl').o; const m=new Map();let o=base,i=0;while(o+8<=get(top,'wvpl').end){m.set(o-base,i++);const n=v.getUint32(o+4,true);o+=8+n+(n&1)}
    for(let c=0;c<cues;c++)order.push(m.get(v.getUint32(pt.o+8+c*4,true)))}
  const ins=kids(get(top,'lins').o,get(top,'lins').end).map(i=>{const k=kids(i.o,i.end),h=get(k,'insh'),nm=get(k,'INFO');let name='';if(nm){const x=get(kids(nm.o,nm.end),'INAM');if(x)name=b.toString('latin1',x.o,x.end).replace(/\0.*/,'')}
    const lr=get(k,'lrgn');const regs=kids(lr.o,lr.end).map(r=>{const q=kids(r.o,r.end),rh=get(q,'rgnh'),ws=get(q,'wsmp'),wl=get(q,'wlnk');return{lo:v.getUint16(rh.o,true),hi:v.getUint16(rh.o+2,true),vlo:v.getUint16(rh.o+4,true),vhi:v.getUint16(rh.o+6,true),ws:ws&&rd(ws.o),w:order[v.getUint32(wl.o+8,true)]}})
    return{name,bank:v.getUint32(h.o+4,true),prog:v.getUint32(h.o+8,true),regs}})
  const pcm=w=>{const n=w.bits===16?(w.end-w.o)>>1:w.end-w.o,a=new Float32Array(n);for(let i=0;i<n;i++)a[i]=w.bits===16?v.getInt16(w.o+i*2,true)/32768:(b[w.o+i]-128)/128;return a}
  return{ins,waves,pcm}
}
if(process.argv[1].endsWith('dls.mjs')){const d=load();console.log(d.ins.length,d.waves.length);console.log(d.ins.map(i=>`${i.bank.toString(16)}:${i.prog} ${i.name.trim()}(${i.regs.length})`).join(' | '))}
