import fs from 'node:fs'
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads'
import {real,feats,dist,f0,D} from './feat.mjs'
import {open} from '../../tools/engine.mjs'
export const FIELDS='kind,set,gain,send,atk,rel,t60,tilt,hard,air,det,trem,trem_hz,damp,pick,buzz,drive,base,f1,g1,f2,g2,f3,g3,width,cut,dec,sus,vib,vib_hz,vib_in,swell,scoop,oct'.split(',')
export const DEF=[0,0,1,.22,.002,.25,3,.5,.5,0,0,0,5,.3,.2,0,0,1,0,0,0,0,0,0,.3,9000,.3,.85,0,5.2,.35,.3,0,1]
const src=fs.readFileSync(new URL('../../src/patches.blood',import.meta.url),'utf8')
const KIND={PLUCK:1,BLOWN:2,DRUM:3}
export const rowsOf=t=>Object.fromEntries([...t.matchAll(/^\s+(\d+) => Patch \{ (.*?) \},/gm)].map(m=>[m[1],Object.fromEntries(m[2].split(', ').map(x=>{const[k,v]=x.split(': ');return[k,KIND[v]??+v]}))]))
export const P0=rowsOf(src)
// id: bank, program, notes
export const REF={0:[0,0,[33,45,57,69,81]],1:[0,2,[45,57,69]],2:[0,4,[45,57,69]],3:[0,6,[45,57,69]],4:[0,8,[72,84]],5:[0,19,[48,60,72]],6:[0,16,[48,60,72]],7:[0,20,[55,64,74]],8:[0,21,[55,66,76]],9:[0,25,[45,55,64]],10:[0,27,[45,55,64]],11:[0,30,[45,55,64]],12:[0,33,[31,40,48]],13:[0x800,24,[62,69,76]],14:[0,46,[48,60,72]],15:[0,104,[50,60,70]],17:[0,105,[55,64,72]],19:[0,107,[55,64,76]],22:[0,40,[60,69,79]],23:[0,42,[43,52,62]],24:[0,43,[31,38,46]],25:[0,48,[50,62,74]],28:[0,73,[65,74,84]],30:[0,77,[62,70,79]],31:[0,75,[62,72,80]],32:[0,79,[65,74]],34:[0,71,[55,65,77]],35:[0,68,[62,70,79]],36:[0,65,[55,63,72]],38:[0,111,[62,70,79]],39:[0,109,[60,67,74]],40:[0,22,[62,69,77]],41:[0,56,[60,67,76]],42:[0,57,[45,54,62]],43:[0,60,[45,55,65]],44:[0,58,[32,40,48]],46:[0,12,[52,64,76]],47:[0,13,[67,79]],48:[0,11,[57,67,79]],49:[0,9,[79,91]],50:[0,14,[60,69]],51:[0,10,[67,79]],52:[0,108,[60,72]],53:[0,114,[60,69,79]],57:[0,15,[57,67,79]],58:[0,52,[55,64,74]],
 // for the new ones
 b_nylon:[0,24,[45,55,64],9],b_12:[0x800,25,[45,55,64],9],b_mando:[0x1000,25,[60,69,79],9],b_jazz:[0,26,[45,55,64],10],b_hawaii:[0x800,26,[50,60,72],10],b_abass:[0,32,[31,38,46],12],b_fless:[0,35,[31,40,48],12],b_clav:[0,7,[45,57,69],3],b_honky:[0,3,[45,57,69],0],b_viola:[0,41,[52,62,72],22],b_trem:[0,44,[50,62,74],25],b_pizz:[0,45,[50,62,74],9],b_fiddle:[0,110,[60,69,79],22],b_picc:[0,72,[79,88],28],b_rec:[0,74,[65,74,84],32],b_bottle:[0,76,[55,67],31],b_eh:[0,69,[57,65,74],35],b_bsn:[0,70,[40,50,60],35],b_ssax:[0,64,[62,70,79],36],b_bsax:[0,67,[42,50,60],36],b_mute:[0,59,[60,67,76],41],b_brass:[0,61,[50,60,70],41],b_band:[0,23,[55,66,76],8],b_sham:[0,106,[55,64,72],17],b_ep2:[0,5,[45,57,69],2],b_taisho:[0x800,107,[55,64,76],19],b_ooh:[0,53,[57,65,74],58],b_it:[0x800,21,[55,66,76],8]}
const SEARCH={ // lo, hi, log?
 1:{t60:[.5,16,1],hard:[.1,1],damp:[.02,.6,1],pick:[.04,.5],f1:[70,900,1],g1:[0,3],f2:[250,3200,1],g2:[0,3]},
 2:{base:[.02,1.2,1],f1:[90,2200,1],g1:[0,4],f2:[400,4200,1],g2:[0,4],f3:[1200,8000,1],g3:[0,4],width:[.1,1,1],cut:[600,16000,1],swell:[0,1.2]},
 0:{t60:[.3,16,1],hard:[.05,1],tilt:[.2,1]}}
export async function rig(){const g=await open(),{x,e}=g,ptr=x.blood_alloc(FIELDS.length*4,16)>>>0
  x.sw_sound(e,1,0,0);x.sw_track(e,11,0,1,0,0)
  return(p,note,secs=.75)=>{const u=new Uint32Array(x.memory.buffer,ptr,FIELDS.length),f=new Float32Array(x.memory.buffer,ptr,FIELDS.length)
    FIELDS.forEach((k,i)=>{const v=p[k]??DEF[i];if(i<2)u[i]=v;else f[i]=v});x.sw_trial(e,ptr);x.sw_quiet(e);g.render(.3);x.sw_on(e,11,note,.8);const [l,r]=g.render(secs);x.sw_off(e,11,note);return l.map((v,i)=>v+r[i])}}
const still=p=>({...p,vib:0,trem:0,scoop:0,det:p.kind===2?0:Math.min(p.det||0,2)})
export function refs(k){let[b,pr,notes]=REF[k];const lo=Math.min(...notes)-5,hi=Math.max(...notes)+7
  const roots=[...new Set(D.ins.find(i=>i.bank===b&&i.prog===pr).regs.filter(r=>r.vhi>=100&&r.vlo<=110).map(r=>(r.ws||D.waves[r.w].ws).root))].filter(n=>n>=lo&&n<=hi);if(roots.length)notes=roots.length>5?roots.filter((_,i)=>i%2===0):roots
  return notes.map(n=>{const r=real(b,pr,n);const F=feats(r.a,f0(n),r.top);F.note=n;F.top=r.top;F.loopAt=r.loopAt;return F})}
if(process.argv[1].endsWith('fit.mjs')&&isMainThread){
  // node fit.mjs 0 = compare only; node fit.mjs 450 [ids...] = fit, saved after each instrument, finished ones are skipped
  const FILE=new URL('fitted.json',import.meta.url),steps=+process.argv[2]||0,done=steps&&fs.existsSync(FILE)?JSON.parse(fs.readFileSync(FILE)):{}
  const only=process.argv.slice(3),keys=Object.keys(REF).filter(k=>(!only.length||only.includes(k))&&!done[k]),W=Math.min(6,keys.length),out={...done};let i=0
  await Promise.all(Array.from({length:W},()=>new Promise((ok,no)=>{const w=new Worker(new URL(import.meta.url),{workerData:+(process.argv[2]||0)});const nx=()=>i<keys.length?w.postMessage(keys[i++]):(w.terminate(),ok());w.on('error',no);w.on('message',m=>{out[m.k]=m;if(steps){fs.writeFileSync(FILE,JSON.stringify(out,null,1));console.log('saved',m.k,m.d0.toFixed(1),'->',m.d1.toFixed(1))}nx()});nx()})))
  for(const k of keys)console.log(k.padEnd(9),D.ins.find(x=>x.bank===REF[k][0]&&x.prog===REF[k][1]).name.trim().padEnd(14),out[k].d0.toFixed(1).padStart(5),'->',out[k].d1.toFixed(1).padStart(5),'att',out[k].att.map(a=>a.toFixed(3)).join('/'),out[k].alt)
}else if(!isMainThread){
  const play=await rig()
  parentPort.on('message',k=>{
    const base=P0[REF[k][3]??k],R=refs(k),kind=base.kind||0
    if(kind!==2)for(const r of R)if(r.loopAt<.62)r.w2=r.w2.map(()=>NaN)
    const cost=p=>{let s=0;for(const r of R)s+=dist(r,feats(play(still(p),r.note,.68),f0(r.note),r.top));return s/R.length}
    const d0=cost(base);let best={...base},bd=d0,alt=base.set||0
    if(workerData){
      const S=SEARCH[kind],ks=Object.keys(S),sets=kind===2?[...new Set([base.set||0,0,1,2,5])]:[base.set]
      let seed=1;const rnd=()=>{seed=seed*16807%2147483647;return seed/2147483647}
      const enc=(p)=>ks.map(n=>{const[a,b,l]=S[n];const v=Math.min(b,Math.max(a,p[n]??DEF[FIELDS.indexOf(n)]));return l?Math.log(v/a)/Math.log(b/a):(v-a)/(b-a)})
      const dec=(x,s)=>{const p={...base,set:s};ks.forEach((n,i)=>{const[a,b,l]=S[n],t=Math.min(1,Math.max(0,x[i]));p[n]=l?a*(b/a)**t:a+(b-a)*t});return p}
      for(const s of sets){let x=enc(base),c=cost(dec(x,s)),sig=.35
        for(let r=0;r<40;r++){const y=x.map(()=>rnd()),cy=cost(dec(y,s));if(cy<c){c=cy;x=y}}
        for(let i=0;i<workerData;i++){const m=rnd()<.5?1:.35,y=x.map(v=>rnd()<m?v+sig*(rnd()+rnd()+rnd()-1.5):v),cy=cost(dec(y,s));if(cy<c){c=cy;x=y;sig=Math.min(.5,sig*1.25)}else sig=Math.max(.02,sig*.985)}
        if(c<bd){bd=c;best=dec(x,s);alt=s}}
    }
    parentPort.postMessage({k,d0,d1:bd,best,alt,att:R.map(r=>r.att)})})
}
