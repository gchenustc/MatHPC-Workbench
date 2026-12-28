import {KB,sum,weights,gridAxis,effective,axesNames} from './potential-bias-history.mjs';
import {random,simulation,control,biasTables} from './potential-bias-dynamics.mjs';
import {linspace} from './potential-study.mjs';


function solve(a,b){
  const n=b.length;
  for(let j=0;j<n;j++){
    let p=j;
    for(let i=j+1;i<n;i++)if(Math.abs(a[i][j])>Math.abs(a[p][j]))p=i;
    if(Math.abs(a[p][j])<1e-13)return;
    [a[p],a[j]]=[a[j],a[p]];[b[p],b[j]]=[b[j],b[p]];
    for(let i=j+1;i<n;i++){
      const c=a[i][j]/a[j][j];
      for(let k=j;k<n;k++)a[i][k]-=c*a[j][k];
      b[i]-=c*b[j];
    }
  }
  for(let j=n-1;j>=0;j--){
    for(let k=j+1;k<n;k++)b[j]-=a[j][k]*b[k];
    b[j]/=a[j][j];
  }
  return b;
}
// Shirts & Chodera, JCP 129 124105. Maximize the reverse logistic
// likelihood. f[0]=0 fixes the gauge. Repeated points permit the same
// equations to solve binned WHAM exactly at bin centers.
export function mbar(reduced,counts,multiplicity=reduced.map(()=>1)){
  const n=counts.length,logN=counts.map(Math.log),N=sum(counts);
  const log=reduced.map(row=>row.map((u,i)=>logN[i]-u));
  function score(f,full){
    const g=counts.map(x=>-x),h=counts.map(()=>new Float64Array(n)),den=[];
    let loss=-sum(f.map((v,i)=>v*counts[i]));
    const z=new Float64Array(n);
    for(let t=0;t<log.length;t++){
      const a=log[t],c=multiplicity[t];
      let max=-Infinity,d=0;
      for(let i=0;i<n;i++)max=Math.max(max,z[i]=a[i]+f[i]);
      for(let i=0;i<n;i++)d+=z[i]=Math.exp(z[i]-max);
      const ld=max+Math.log(d);loss+=c*ld;
      if(!full)continue;
      den.push(ld);
      for(let i=0;i<n;i++)z[i]/=d;
      for(let i=0;i<n;i++){
        const p=z[i]*c;
        g[i]+=p;
        h[i][i]+=p;
        for(let j=0;j<n;j++)h[i][j]-=p*z[j];
      }
    }
    return {loss,g,h,den};
  }
  let f=counts.map(()=>0),err=null;
  for(let it=0;it<100;it++){
    const {loss,g,h,den}=score(f,true);
    err=Math.max(...g.map((v,i)=>Math.abs(v/counts[i])));
    if(err<1e-9)return {f,den,err,it,converged:true};
    const delta=solve(h.slice(1).map(a=>a.slice(1)),g.slice(1));
    if(!delta)break;
    let step=1;
    for(;step>=1e-10;step*=.5){
      const candidate=f.map((v,i)=>i?v-step*delta[i-1]:0);
      if(score(candidate,false).loss<=loss+1e-13*N){f=candidate;break;}
    }
    if(step<1e-10)break;
  }
  return {converged:false,err};
}
function overlap(ids,n){
  const hist=ids.map(list=>{
    const h=new Float64Array(n);
    list.forEach(i=>h[i]+=1/list.length);
    return h;
  });
  return hist.map(a=>hist.map(b=>a.reduce((t,x,k)=>t+Math.min(x,b[k]),0)));
}
function connected(m,min=0){
  const seen=new Set([0]);
  for(const i of seen)m[i].forEach((v,j)=>{if(v>min)seen.add(j);});
  return seen.size===m.length;
}
// Flatten a rectangular grid into scalar histogram indices. Keep actual
// positions in both dimensions for unbinned MBAR and for midpoint WHAM.
export function gridPair(a,b){
  return {
    bins:a.bins*b.bins,
    bin:x=>a.bin(x[0])*b.bins+b.bin(x[1]),
    center:i=>[a.center(Math.floor(i/b.bins)),b.center(i%b.bins)]
  };
}
export function combine(groups,centers,k,kT,axis,method){
  const n=axis.bins,x=groups.flat(),bins=groups.map(a=>a.map(axis.bin));
  const matrix=overlap(bins,n),visits=Array(n).fill(0);
  for(const list of bins)for(const i of list)visits[i]++;
  const result={matrix,visits,connected:connected(matrix)};
  if(!result.connected)return result;
  const indices=visits.map((v,i)=>i).filter(i=>visits[i]);
  const wham=method==='wham';
  const q=wham?indices.map(axis.center):x;
  const energy=(a,c)=>Array.isArray(k)?k[0]*(a[0]-c[0])**2+k[1]*(a[1]-c[1])**2:k*(a-c)**2;
  const u=q.map(a=>centers.map(c=>.5*energy(a,c)/kT)),counts=groups.map(a=>a.length);
  const mult=wham?indices.map(i=>visits[i]):q.map(()=>1);
  const fit=mbar(u,counts,mult);
  result.fit=fit;
  if(!fit.converged)return result;
  // Even a common histogram bin can hide disjoint samples under very
  // stiff restraints. Require a connected graph of posterior overlaps.
  const post=u.map((row,t)=>row.map((v,i)=>Math.exp(fit.f[i]-v-fit.den[t])));
  result.thermal=counts.map((n,i)=>counts.map((m,j)=>
    Math.min(n,m)*sum(post.map((p,t)=>mult[t]*p[i]*p[j]))));
  if(!connected(result.thermal,1e-6)){result.connected=false;return result;}
  const den=new Map(indices.map((i,j)=>[i,fit.den[j]]));
  const w=weights(x.map((a,i)=>-(wham?den.get(axis.bin(a)):fit.den[i])));
  const p=Array(n).fill(0);
  w.forEach((v,j)=>p[axis.bin(x[j])]+=v);
  const max=Math.max(...p);
  return {...result,w,p,pmf:p.map(v=>v>0?kT*(Math.log(max)-Math.log(v)):null)};
}
// Circular block bootstrap within each window, refitting the offsets each
// time. Pointwise limits are relative to one fixed, best populated PMF bin.
function intervals(groups,s,axis,centers,out){
  const rng=random(s.seed^0x1749b9d3),ref=out.p.indexOf(Math.max(...out.p));
  const trials=out.p.map(()=>[]);
  if(!s.repeats||groups[0].length<4*s.block)return trials;
  for(let j=0;j<s.repeats;j++){
    const draw=groups.map(a=>{
      const b=[];
      while(b.length<a.length){
        const start=Math.floor(rng.uniform()*a.length);
        for(let i=0;i<s.block&&b.length<a.length;i++)b.push(a[(start+i)%a.length]);
      }
      return b;
    });
    const trial=combine(draw,centers,s.dim==='two'?[s.spring,s.spring2]:s.spring,KB*s.temperature,axis,s.method);
    if(trial.pmf?.[ref]==null)continue;
    trial.pmf.forEach((v,i)=>{if(v!==null)trials[i].push(v-trial.pmf[ref]);});
  }
  trials.forEach(a=>a.sort((x,y)=>x-y));
  return trials;
}
export async function umbrella(api,frame,s,starts,warn){
  const dual=s.dim==='two',x1=linspace(s.first,s.last,dual?s.windows1:s.windows);
  const centers=dual?x1.flatMap(x=>linspace(s.first2,s.last2,s.windows2).map(y=>[x,y])):x1;
  const springs=dual?[s.spring,s.spring2]:[s.spring],rng=random(s.seed),groups=[],indices=[],record=biasTables(api,s);
  const vector=x=>dual?x:[x];
  const windows=api.table('bias_windows',['frame','window',...axesNames(s),'mean','std','samples','spring_eV_per_CV2',
    ...(dual?['mean2','std2','spring2_eV_per_CV2']:[])]);
  for(const [i,center] of centers.entries()){
    const sim=simulation(api,starts?.[i]??frame,s,rng,{restraint:{centers:vector(center),springs}});
    const c=control(s),x=[];
    await sim.init();
    for(let step=0;step<=s.steps;step++){
      if(step)await sim.advance(step,c);
      sim.record(step,c,i+1);
      record(sim,api.index+step,step,i+1);
      if(step>s.burn){x.push(dual?sim.b.x:sim.b.x[0]);indices.push(api.index+step);}
    }
    function moments(axis){
      const vals=x.map(v=>vector(v)[axis]),avg=sum(vals)/vals.length;
      return [avg,Math.sqrt(sum(vals.map(v=>(v-avg)**2))/vals.length)];
    }
    windows.push([api.index+s.steps,i+1,...vector(center),...moments(0),x.length,s.spring,
      ...(dual?[...moments(1),s.spring2]:[])]);
    groups.push(x);api.segment(sim.series,sim.points);
  }
  const all=groups.flat(),kT=KB*s.temperature;
  const axes=s.cvs.map((_,i)=>gridAxis(all.map(v=>vector(v)[i]),s.bins));
  const axis=dual?gridPair(...axes):axes[0];
  const result=combine(groups,centers,dual?springs:s.spring,kT,axis,s.method);
  const links=api.table('bias_overlap',['window_i','window_j','hist_shared_fraction','adjacent','suggested_midpoint',
    ...(dual?['suggested_midpoint2']:[]),'min_posterior_overlap']);
  result.matrix.forEach((row,i)=>row.forEach((v,j)=>{
    if(j<=i)return;
    const adjacent=dual?(j-i===s.windows2||j-i===1&&j%s.windows2!==0):j-i===1;
    const o=result.thermal?.[i][j]??null;
    const midpoint=vector(centers[i]).map((x,k)=>adjacent&&(v<.1||o!==null&&o<.001)?
      .5*(x+vector(centers[j])[k]):null);
    links.push([i+1,j+1,v,+adjacent,...midpoint,o]);
  }));
  const intervalsByBin=result.pmf?intervals(groups,s,axis,centers,result):[];
  const md=api.table('bias_pmf',['frame',...axesNames(s),'hits','probability','PMF_eV','block_CI025_eV','block_CI975_eV','valid_draws']);
  const reps=Array(axis.bins).fill(null);
  all.forEach((v,i)=>{const b=axis.bin(v);reps[b]??=indices[i];});
  result.visits.forEach((hits,i)=>{
    const vals=intervalsByBin[i]??[];
    const q=p=>vals.length>=Math.max(.8*s.repeats,40)?vals[Math.floor((vals.length-1)*p)]:null;
    md.push([reps[i],...vector(axis.center(i)),hits,result.p?.[i]??null,result.pmf?.[i]??null,q(.025),q(.975),vals.length]);
  });
  const ess=result.w?effective(result.w):null;
  api.table('bias_fit',['connected','solver_converged','iterations','relative_error','weight_ESS','grid_width',...(dual?['grid_width2']:[])])
    .push([+result.connected,+!!result.fit?.converged,result.fit?.it??null,result.fit?.err??null,ess,...axes.map(a=>a.dx)]);
  if(result.w){
    const wt=api.table('bias_weights',['frame','normalized_weight']);
    result.w.forEach((v,i)=>wt.push([indices[i],v]));
    const offset=api.table('bias_offsets',['window','f_relative_eV']);
    result.fit.f.forEach((v,i)=>offset.push([i+1,v*kT]));
  }
  if(!result.connected)warn('biasDisconnected');
  else if(!result.pmf)warn('biasFitFailed');
  if(groups[0].length<4*s.block||ess<50||links.some(a=>a[4]!==null)||md.some(a=>a.at(-6)&&a.at(-3)==null))warn('biasShort');
  warn('biasEstimate');
}
