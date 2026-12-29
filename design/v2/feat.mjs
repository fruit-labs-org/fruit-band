import {load} from './dls.mjs'
export const D=load()
export const f0=n=>440*2**((n-69)/12)
export function resample(a,from,to){const r=from/to,n=Math.floor(a.length/r)-2,o=new Float32Array(Math.max(n,0));for(let i=0;i<n;i++){const x=i*r,k=x|0,f=x-k;o[i]=a[k]*(1-f)+a[k+1]*f}return o}
/** Real recording near its own pitch, at 48 kHz, its loop repeated to `secs`. */
export function real(bank,prog,note,secs=1.4){
  const I=D.ins.find(i=>i.bank===bank&&i.prog===prog)
  const regs=I.regs.filter(r=>r.vhi>=100&&r.vlo<=110)
  const g=regs.find(r=>note>=r.lo&&note<=r.hi)||regs[0],w=D.waves[g.w],ws=g.ws||w.ws,a=D.pcm(w)
  const ratio=2**((note-ws.root+ws.fine/100)/12)*w.rate/48000   // DLS fine tune is added to playback pitch
  const n=Math.floor(secs*48000),o=new Float32Array(n);let x=0
  for(let i=0;i<n;i++){if(ws.loop&&x>=ws.loop[0]+ws.loop[1])x-=ws.loop[1];const k=x|0;if(k+1>=a.length)break;const f=x-k;o[i]=a[k]*(1-f)+a[k+1]*f;x+=ratio}
  return{a:o,rate:w.rate*ratio*48000/w.rate/1, top:Math.min(20000,48000*ratio*.47),loopAt:ws.loop?ws.loop[0]/ratio/48000:secs,root:ws.root,lo:g.lo,hi:g.hi}
}
const onset=a=>{let m=0;for(const v of a)m=Math.max(m,Math.abs(v));for(let i=0;i<a.length;i++)if(Math.abs(a[i])>m*.02)return i;return 0}
/** Loudness in dB of each harmonic in a window, found near its place. */
export function harm(a,f,at,len,N,top){const out=[];const s=Math.round(at*48000),L=Math.round(len*48000)
  const p=(w)=>{let re=0,im=0,c=1,q=0;const cw=Math.cos(w),sw=Math.sin(w);for(let i=0;i<L;i++){const g=(.5-.5*Math.cos(2*Math.PI*i/L))*(a[s+i]||0);re+=g*c;im+=g*q;const t=c*cw-q*sw;q=c*sw+q*cw;c=t}return re*re+im*im}
  for(let h=1;h<=N;h++){const x=f*h;if(x>top){out.push(NaN);continue}let b=0;const st=Math.max(.8/len/x,.0012);for(let k=-3;k<=3;k++)b=Math.max(b,p(2*Math.PI*x*(1+k*st)/48000));out.push(10*Math.log10(b/L/L+1e-14))}return out}
export function feats(a,f,top,N=24){const o=onset(a)/48000
  const w1=harm(a,f,o+.03,.14,N,top),w2=harm(a,f,o+.42,.2,N,top)
  let m=0;const env=[];for(let i=0;i+240<48000*1.2;i+=240){let s=0;for(let j=0;j<240;j++)s+=(a[i+j]||0)**2;env.push(Math.sqrt(s/240))}
  m=Math.max(...env);const t10=env.findIndex(v=>v>m*.1),t90=env.findIndex(v=>v>m*.85)
  return{w1,w2,att:(t90-t10)*.005+.0025}}
/** Average difference in dB, louder harmonics counting more. */
export function dist(r,m){let e=0,W=0;const pk=Math.max(...r.w1.filter(Number.isFinite)),pm=Math.max(...m.w1.filter(Number.isFinite))
  const lv=(a,b,p,q,g)=>{for(let i=0;i<a.length;i++){if(!Number.isFinite(a[i])||!Number.isFinite(b[i]))continue;const x=Math.max(a[i]-p,-60),y=Math.max(b[i]-q,-60);const w=g*Math.max(.04,(60+Math.max(x,y))/60)**1.6;e+=w*Math.min(Math.abs(x-y),30);W+=w}}
  lv(r.w1,m.w1,pk,pm,1);lv(r.w2,m.w2,pk,pm,.8)
  return e/W}
