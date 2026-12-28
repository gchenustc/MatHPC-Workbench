// Every sample and force is evaluated against the PRE-deposition history.
// Deposits at multiples of pace act from the next half kick onward.
import {coordinate,derivatives,cvUnit} from './potential-bias-cv.mjs';
export const KB=8.617333262145e-5;
export const sum=a=>a.reduce((s,x)=>s+x,0);
export function logSum(a){
  let max=-Infinity;
  for(const x of a)if(x>max)max=x;
  if(max===-Infinity)return max;
  let total=0;
  for(const x of a)total+=Math.exp(x-max);
  return max+Math.log(total);
}
export function weights(log){
  const z=logSum(log);
  return log.map(x=>Math.exp(x-z));
}
export function effective(w){return sum(w)**2/sum(w.map(x=>x*x));}
export function emptyHistory(){return {kernels:[],logNorm:0,logWeights:0};}
const opes=s=>s.method==='opes'||s.method==='explore';
function exponent(x,c,sigma){
  let d=0;
  for(let i=0;i<x.length;i++)d+=((x[i]-c[i])/sigma[i])**2;
  return -.5*d;
}
// OPES (arXiv:1909.07250, eqs. 7-8) with fixed bandwidth and without
// compression. Z is the KDE averaged at all kernel centers. Constant
// Gaussian prefactors cancel. Store log(sum_j sum_i w_i G_ij) to permit
// exact O(n) incremental normalization and restart without underflow.
export function deposit(h,s,x,prior,step){
  const kT=KB*s.temperature,n=h.kernels.length;
  const kernel={step,x:[...x],height:null,logW:null,logZ:null};
  if(opes(s)){
    kernel.logW=s.method==='explore'?0:prior/kT;
    const terms=[kernel.logW];
    if(n)terms.push(h.logNorm);
    for(const k of h.kernels){
      const e=exponent(x,k.x,s.sigma);
      terms.push(k.logW+e,kernel.logW+e);
    }
    h.logNorm=logSum(terms);
    h.logWeights=n?logSum([h.logWeights,kernel.logW]):kernel.logW;
    kernel.logZ=h.logNorm-Math.log(n+1)-h.logWeights;
  }else{
    kernel.height=s.height*(s.method==='wt'?Math.exp(-prior/(kT*(s.gamma-1))):1);
  }
  h.kernels.push(kernel);
  return kernel;
}
export function adaptive(h,s,x){
  let energy=0;
  const slopes=x.map(()=>0),n=h.kernels.length;
  if(!n)return {energy,slopes};
  if(opes(s)){
    // OPES Explore estimates the target distribution directly. Unweighted
    // kernels, prefactor gamma-1 instead of 1-1/gamma (JCTC 2022).
    const a=(s.method==='explore'?s.gamma-1:1-1/s.gamma)*KB*s.temperature;
    const log=h.kernels.map(k=>exponent(x,k.x,s.sigma)+k.logW+Math.log(n)-h.logNorm);
    const l=logSum([...log,-s.barrier/a]);
    energy=a*l;
    h.kernels.forEach((k,j)=>{
      const t=a*Math.exp(log[j]-l);
      for(let i=0;i<x.length;i++)slopes[i]-=t*(x[i]-k.x[i])/s.sigma[i]**2;
    });
  }else for(const k of h.kernels){
    const v=k.height*Math.exp(exponent(x,k.x,s.sigma));
    energy+=v;
    for(let i=0;i<x.length;i++)slopes[i]-=v*(x[i]-k.x[i])/s.sigma[i]**2;
  }
  return {energy,slopes};
}
export function bias(f,s,h,restraint){
  const coords=s.cvs.map(cv=>coordinate(f,cv)),x=coords.map(q=>q.value);
  const {energy:potential,slopes}=adaptive(h,s,x);
  let wall=0,spring=0;
  if(restraint){
    for(const [i,center] of restraint.centers.entries()){
      const dx=x[i]-center;
      spring+=.5*restraint.springs[i]*dx*dx;
      slopes[i]+=restraint.springs[i]*dx;
    }
  }
  if(s.walls){
    const dx=x[0]-Math.max(s.lower,Math.min(s.upper,x[0]));
    wall=.5*s.wallK*dx*dx;slopes[0]+=s.wallK*dx;
  }
  return {x,potential,wall,spring,energy:potential+wall+spring,slopes,...derivatives(f,coords,slopes)};
}
export function gridAxis(values,bins,pad=0){
  let lo=Infinity,hi=-Infinity;
  for(const x of values){lo=Math.min(lo,x);hi=Math.max(hi,x);}
  if(hi===lo)pad=Math.max(pad,1e-6);
  lo-=pad;hi+=pad;
  const dx=(hi-lo)/bins;
  return {lo,hi,dx,bins,bin:x=>Math.max(0,Math.min(bins-1,Math.floor((x-lo)/dx))),center:i=>lo+(i+.5)*dx};
}
function grid(axes){
  return axes.reduce((p,a)=>p.flatMap(x=>Array.from({length:a.bins},(_,i)=>[...x,a.center(i)])),[[]]);
}
export function axesNames(s){return s.cvs.map((cv,i)=>'cv'+(i+1)+'_'+cvUnit(cv));}
export function historyTable(api,s,h){
  const out=api.table(opes(s)?'opes_kernels':'hills',['step',...axesNames(s),...axesNames(s).map(v=>'sigma_'+v),
    ...(opes(s)?['log_kernel_weight','log_Z_unit_height']:['height_eV'])]);
  for(const k of h.kernels)out.push([k.step,...k.x,...s.sigma,...(opes(s)?[k.logW,k.logZ]:[k.height])]);
}
export function surface(api,s,h,samples,warn){
  historyTable(api,s,h);
  const names=axesNames(s),kT=KB*s.temperature;
  const active=samples.filter(p=>p.step>s.burn);
  if(!active.length){warn('biasShort');return;}
  const axes=s.cvs.map((cv,i)=>gridAxis(active.map(p=>p.x[i]),s.bins));
  const gw=grid(axes),density=gw.map(()=>({hits:0,first:0,last:0,weight:0,early:0,late:0,frame:null,best:Infinity}));
  // Tiwary-Parrinello c(t) for WT: midpoint rule on ONE fixed domain,
  // expanded four sigma outside the trajectory. Integrate incrementally.
  // A static wall remains part of the target; unbias only the adaptive term.
  let pts=[],V=[],off=0,next=0;
  if(s.method==='wt'){
    const quad=s.cvs.map((_,i)=>{
      const range=gridAxis([...samples,...h.kernels].map(p=>p.x[i]),1,4*s.sigma[i]);
      const n=Math.ceil(4*range.dx/s.sigma[i]),limit=s.cvs.length===1?1024:128;
      if(n>limit)warn('biasCoarseGrid');
      const bins=Math.min(limit,n);
      return {bins,center:j=>range.lo+(j+.5)*range.dx/bins};
    });
    api.table('bias_quadrature',['axis','min','max','bins']).push(...quad.map((q,i)=>[i+1,q.center(-.5),q.center(q.bins-.5),q.bins]));
    pts=grid(quad);V=pts.map(()=>0);
  }
  for(const [j,p] of active.entries()){
    if(s.method==='wt'){
      let changed=false;
      while(next<h.kernels.length&&h.kernels[next].step<p.step){
        const k=h.kernels[next++];
        for(let i=0;i<pts.length;i++)V[i]+=k.height*Math.exp(exponent(pts[i],k.x,s.sigma));
        changed=true;
      }
      if(changed){
        const t=V.map(v=>v/((s.gamma-1)*kT));
        off=kT*(logSum(t.map(x=>x*s.gamma))-logSum(t));
      }
    }
    p.offset=off;
    p.logW=(p.potential-off)/kT;
    const id=axes.reduce((a,q,i)=>a*s.bins+q.bin(p.x[i]),0),bin=density[id];
    const d=p.x.reduce((z,x,i)=>z+((x-gw[id][i])/axes[i].dx)**2,0);
    if(d<bin.best){bin.best=d;bin.frame=p.frame;}
    bin.hits++;bin[j<active.length/2?'first':'last']++;
    p.bin=bin;
  }
  // Ordinary MetaD has no WT offset. Show -V at sampled bins and history
  // only, never label exp(beta V) as a normalized unbiased weight.
  const reweight=s.method!=='meta';
  const w=reweight?weights(active.map(p=>p.logW)):null;
  if(w){
    const wt=api.table('bias_weights',['frame','step','bias_eV','WT_offset_eV','log_weight','normalized_weight']);
    active.forEach((p,i)=>{
      p.bin.weight+=w[i];
      p.bin[i<active.length/2?'early':'late']+=w[i];
      wt.push([p.frame,p.step,p.potential,s.method==='wt'?p.offset:null,p.logW,w[i]]);
    });
  }
  const fes=api.table('bias_surface',['frame',...names,'hits','early_hits','late_hits','hill_F_eV','weighted_F_eV']);
  const hills=gw.map((x,i)=>!opes(s)&&density[i].hits&&h.kernels.length?
    -adaptive(h,s,x).energy*(s.method==='wt'?s.gamma/(s.gamma-1):1):null);
  const min=Math.min(...hills.filter(v=>v!==null)),max=Math.max(...density.map(b=>b.weight));
  density.forEach((b,i)=>fes.push([b.frame,...gw[i],b.hits,b.first,b.last,
    hills[i]===null?null:hills[i]-min,b.weight>0?kT*(Math.log(max)-Math.log(b.weight)):null]));
  if(w){
    // Use the same reference bin in both halves. A bin absent from one
    // half cannot give an early/late drift estimate.
    const block=api.table('bias_blocks',['frame',...names,'reference','early_F_eV','late_F_eV','late_minus_early_eV']);
    const shared=density.filter(b=>b.early>0&&b.late>0);
    const ref=shared.reduce((r,b)=>!r||b.weight>r.weight?b:r,null);
    if(shared.length<2)warn('biasShort');
    density.forEach((b,i)=>{
      const rel=key=>ref&&b[key]>0?kT*(Math.log(ref[key])-Math.log(b[key])):null;
      const a=rel('early'),z=rel('late');
      block.push([b.frame,...gw[i],+(ref===b),a,z,a!==null&&z!==null?z-a:null]);
    });
  }
  const ess=w?effective(w):null;
  const diag=api.table('bias_support',['samples','kernels_total','occupied','grid_cells','weight_ESS','max_weight','wall_hits','round_trips']);
  let start,side,trips=0;
  for(const p of active){
    const mark=s.walls?(p.x[0]<=s.lower?-1:p.x[0]>=s.upper?1:0):0;
    if(!mark)continue;
    if(!start)start=mark;
    if(side&&mark!==side&&mark===start)trips++;
    side=mark;
  }
  diag.push([active.length,h.kernels.length,density.filter(b=>b.hits).length,density.length,ess,
    w?Math.max(...w):null,active.filter(p=>p.wall>0).length,s.walls?trips:null]);
  if(!h.kernels.length||active.length<100||(w&&ess<50)||s.walls&&!trips)warn('biasShort');
}
