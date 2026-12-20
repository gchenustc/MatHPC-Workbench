// One-dimensional binned WHAM. The bias uses CP2K's K (x - target)^2 convention.
// Adjacent overlaps diagnose coverage, the complete overlap graph determines identifiability.
import {insist,bounded,decimal} from './cp2k-lab-source.mjs';
const gas=.00831446261815324,hartree=2625.4996394799,bohr=.529177210903;
export function windowsFromRows(text,{warmup=0,thin=1,unit='A',column=3}={}){
  warmup=bounded(warmup,0,1e9,true);thin=bounded(thin,1,1e9,true);column=bounded(column,3,128,true);
  const map=new Map();
  for(const [i,line] of text.split(/\r\n?|\n/).entries()){
    const raw=line.split('#')[0].trim();
    if(!raw)continue;
    const fields=raw.split(/[,\s]+/),center=decimal(fields[0]),k=decimal(fields[1]),x=decimal(fields[column-1]);
    insist(Number.isFinite(center)&&Number.isFinite(k)&&k>0&&Number.isFinite(x),
      '请按窗口中心、K、样本值逐行填写。错误行 '+(i+1),'Use center, K and sample value per line. Invalid row '+(i+1));
    if(!map.has(center))map.set(center,{center,k,samples:[],count:0});
    const w=map.get(center);
    insist(w.k===k,'同一中心出现不同的 K。','Conflicting K for one center.');
    if(w.count++>=warmup&&(w.count-warmup-1)%thin===0)w.samples.push(x);
  }
  return [...map.values()].sort((a,b)=>a.center-b.center);
}
const logsum=a=>{
  let m=-Infinity;
  for(const x of a)if(x>m)m=x;
  if(!Number.isFinite(m))return m;
  let s=0;
  for(const x of a)s+=Math.exp(x-m);
  return m+Math.log(s);
};
function solve(hist,bias,rt,maxIter,tol){
  const n=hist.length,b=hist[0].length,totals=hist.map(h=>h.reduce((s,x)=>s+x,0)),logN=totals.map(Math.log);
  const counts=Array.from({length:b},(_,i)=>hist.reduce((s,h)=>s+h[i],0));
  const overlap=hist.map((h,k)=>hist.map((v,l)=>v.reduce((s,x,j)=>s+Math.min(x/totals[l],h[j]/totals[k]),0)));
  const connected=new Set([0]);
  for(const j of connected)overlap[j].forEach((r,i)=>{if(r>0)connected.add(i);});
  const base={counts,totals,overlap,connected:connected.size===n};
  if(!base.connected||totals.includes(0))return {...base,converged:false,iterations:0};
  let f=totals.map(()=>0),logP=[];
  const work=new Float64Array(n),terms=new Float64Array(b);
  for(let iteration=1;iteration<=maxIter;iteration++){
    for(let j=0;j<b;j++){
      if(!counts[j]){logP[j]=-Infinity;continue;}
      for(let i=0;i<n;i++)work[i]=logN[i]+f[i]-bias[i][j];
      logP[j]=Math.log(counts[j])-logsum(work);
    }
    const z=logsum(logP);logP=logP.map(p=>p-z);
    const next=bias.map(row=>{
      for(let j=0;j<b;j++)terms[j]=logP[j]-row[j];
      return -logsum(terms);
    });
    let delta=0;
    for(let i=0;i<n;i++)delta=Math.max(delta,Math.abs(next[i]-f[i]));
    f=next;
    if(delta<=tol){
      const peak=Math.max(...logP);
      return {...base,converged:true,iterations:iteration,delta,probability:logP.map(Math.exp),
        pmf:logP.map(v=>Number.isFinite(v)?(peak-v)*rt:null)};
    }
  }
  return {...base,converged:false,iterations:maxIter};
}
export function wham(windows,{bins=48,temperature=300,blocks=5,unit='A',kUnit='au',minOverlap=.1,limit=3000,tolerance=1e-8}={}){
  bins=bounded(bins,4,300,true);temperature=bounded(temperature,1,1e6);
  blocks=bounded(blocks,0,20,true);limit=bounded(limit,1,10000,true);
  tolerance=bounded(tolerance,1e-12,.01);minOverlap=bounded(minOverlap,.00001,1);
  const n=windows.length,rt=gas*temperature;
  insist(['A','deg','1'].includes(unit)&&['au','kj','half'].includes(kUnit)&&
    n>=2&&n<=64&&blocks!==1,'需要 2–64 窗口，分块数用 0 或 2–20。','Use 2–64 windows and 0 or 2–20 blocks.');
  insist(n*bins*(blocks+1)*limit<=1.3e8,'请调低分箱、分块或迭代上限。','Reduce bins, blocks or iteration limit.');
  const w=[...windows].sort((a,b)=>a.center-b.center);
  let lo=Infinity,hi=-Infinity;
  for(const [i,a] of w.entries()){
    insist(Number.isFinite(a.center)&&Math.abs(a.center)<1e8&&a.k>0&&a.k<1e9&&(!i||a.center!==w[i-1].center)&&
      a.samples.length&&a.samples.every(v=>Number.isFinite(v)&&Math.abs(v)<1e8),
      '缺少窗口数据、中心重复或参数无效。','Missing samples, repeated centers or invalid parameters.');
    for(const x of a.samples){if(x<lo)lo=x;if(x>hi)hi=x;}
  }
  insist(hi>lo,'样本无变化。','The sample range is zero.');
  const dx=(hi-lo)/bins,x=Array.from({length:bins},(_,i)=>lo+(i+.5)*dx);
  const factor=unit==='A'?1/bohr:unit==='deg'?Math.PI/180:1;
  const coeff=kUnit==='au'?hartree*factor**2:kUnit==='half'?.5:1;
  const bias=w.map(v=>x.map(c=>coeff*v.k*(c-v.center)**2/rt));
  const hist=drop=>w.map(v=>{
    const h=Array(bins).fill(0);
    v.samples.forEach((z,i)=>{
      if(drop==null||Math.floor(i*blocks/v.samples.length)!==drop)h[Math.min(bins-1,Math.floor((z-lo)/dx))]++;
    });
    return h;
  });
  const all=hist(null),result=solve(all,bias,rt,limit,tolerance),edges=w.slice(1).map((a,i)=>{
    const overlap=result.overlap[i][i+1];
    return {a:w[i].center,b:a.center,overlap,suggest:overlap<minOverlap?(a.center+w[i].center)/2:null};
  });
  const reference=result.pmf?.findIndex(p=>p===0),replicas=[];
  if(result.converged&&blocks>=2&&w.every(v=>v.samples.length>=2*blocks)){
    for(let k=0;k<blocks;k++){
      const r=solve(hist(k),bias,rt,limit,tolerance);
      if(r.converged&&r.pmf[reference]!=null)replicas.push(r.pmf.map(p=>p==null?null:p-r.pmf[reference]));
    }
  }
  const rows=x.map((v,i)=>{
    let error=null;
    if(blocks&&replicas.length===blocks&&replicas.every(r=>r[i]!=null)){
      const m=replicas.reduce((s,r)=>s+r[i],0)/blocks;
      error=Math.sqrt((blocks-1)/blocks*replicas.reduce((s,r)=>s+(r[i]-m)**2,0));
    }
    return {x:v,count:result.counts[i],p:result.probability?.[i],energy:result.pmf?.[i],error};
  });
  return {...result,rows,edges,centers:w.map(a=>a.center),hist:all,blocks,replicates:replicas.length,dx,reference};
}
