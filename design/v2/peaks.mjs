import {real,f0,D} from './feat.mjs'
const L=16384
function spec(a,s){const re=new Float64Array(L),im=new Float64Array(L);for(let i=0;i<L;i++)re[i]=(a[s+i]||0)*(.5-.5*Math.cos(2*Math.PI*i/L));
 for(let i=1,j=0;i<L;i++){let b=L>>1;for(;j&b;b>>=1)j^=b;j^=b;if(i<j)[re[i],re[j]]=[re[j],re[i]]}
 for(let n=2;n<=L;n<<=1){const w=-2*Math.PI/n;for(let i=0;i<L;i+=n)for(let k=0;k<n/2;k++){const c=Math.cos(w*k),q=Math.sin(w*k),p=i+k,o=p+n/2,x=re[o]*c-im[o]*q,y=re[o]*q+im[o]*c;re[o]=re[p]-x;im[o]=im[p]-y;re[p]+=x;im[p]+=y}}
 return Array.from({length:L/2},(_,i)=>10*Math.log10(re[i]**2+im[i]**2+1e-9))}
for(const[n,b,p,note]of[['EP1',0,4,60],['Celesta',0,8,77],['Marimba',0,12,62],['Xylo',0,13,72],['Vibes',0,11,64],['Glock',0,9,85],['Glock',0,9,91],['Tubular',0,14,72],['Church',0x800,14,60],['Carillon',0x900,14,60],['MusicBox',0,10,82],['Kalimba',0,108,70],['Steel',0,114,71],['Timp',0,47,43],['Tinkle',0,112,84],['Agogo',0,113,60],['Bowed glass',0,92,60]]){
 const roots=D.ins.find(i=>i.bank===b&&i.prog===p).regs.map(r=>(r.ws||D.waves[r.w].ws).root);const r=real(b,p,note),S=spec(r.a,600),f=f0(note),pk=[];const m=Math.max(...S)
 for(let i=6;i<L/2-2;i++)if(S[i]>S[i-1]&&S[i]>=S[i+1]&&S[i]>S[i-3]&&S[i]>S[i+3]&&S[i]>m-42)pk.push([(i*48000/L/f).toFixed(2),(S[i]-m).toFixed(0)])
 console.log(n,note,'roots',[...new Set(roots)].join(','),pk.filter(x=>+x[1]>-42).slice(0,16).map(x=>x.join(':')).join(' '))}
