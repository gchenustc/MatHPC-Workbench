import {descriptors,coordinate,novelty,radialCount} from './potential-bias-cv.mjs';
import {resultPrediction} from './potential-results.mjs';
import {symmetricEigen} from './potential-spectrum.mjs';
import {fail} from './potential-study.mjs';
import {dot,sub} from './periodic-distance.mjs';

function lagged(x,lag){
  const d=x[0].length,n=x.length-lag,mean=Array(d).fill(0);
  const C=mean.map(()=>mean.slice()),Ct=mean.map(()=>mean.slice());
  for(let t=0;t<n;t++)for(let j=0;j<d;j++)mean[j]+=(x[t][j]+x[t+lag][j])/(2*n);
  for(let t=0;t<n;t++){
    const a=sub(x[t],mean),b=sub(x[t+lag],mean);
    for(let i=0;i<d;i++)for(let j=0;j<d;j++){
      C[i][j]+=(a[i]*a[j]+b[i]*b[j])/(2*n);
      Ct[i][j]+=(a[i]*b[j]+b[i]*a[j])/(2*n);
    }
  }
  return {C,Ct,mean};
}
// Reversible linear time-lagged independent component analysis. Whiten
// only training modes resolved relative to the largest training variance.
// Never pool time-lagged pairs across runs or optimize on holdout frames.
export function tica(x,lag){
  const {C,Ct,mean}=lagged(x,lag);
  const modes=symmetricEigen(C),floor=Math.max(1e-20,modes.values.at(-1)*1e-8);
  const B=modes.vectors.flatMap((r,i)=>modes.values[i]>floor?[r.map(v=>v/Math.sqrt(modes.values[i]))]:[]);
  if(!B.length)fail('训练描述符无可分辨涨落，请检查邻域和轨迹。','No resolved training variance. Check the neighborhood and trajectories.');
  const matrix=B.map(u=>B.map(v=>dot(u,Ct.map(a=>dot(a,v)))));
  for(let i=0;i<B.length;i++)for(let j=0;j<i;j++)matrix[i][j]=matrix[j][i]=.5*(matrix[i][j]+matrix[j][i]);
  const slow=symmetricEigen(matrix);
  const coeff=mean.map((_,i)=>dot(slow.vectors.at(-1),B.map(r=>r[i])));
  return {mean,coeff,lambda:slow.values.at(-1),rank:B.length};
}
function corr(x,lag){
  const {C,Ct}=lagged(x.map(v=>[v]),lag);
  return C[0][0]>1e-20?Ct[0][0]/C[0][0]:null;
}
export async function learn(api,s,p,warn,options){
  const {lag,descriptor:cv,bandwidth}=s;
  const progress=n=>{options.signal?.throwIfAborted?.();options.progress?.({step:n,count:p.rows.length,fraction:n/p.rows.length});};
  const train=p.rows.slice(0,p.segments[0].count);
  const data=[],refs=[];
  // Deterministic even subsample of TRAINING environments for bounded KDE.
  const centers=train[0].frame.atoms.filter(a=>!cv.central||cv.central===a.element).length;
  const count=centers*train.length,max=Math.min(512,count);
  let seen=0;
  for(const [i,o] of train.entries()){
    const {groups,avg}=descriptors(o.frame,cv);data.push(avg);
    for(const {y} of groups)if(seen++===Math.floor((refs.length+.5)*count/max))refs.push(y);
    if(i%10===0)options.signal?.throwIfAborted?.();
  }
  const fit=tica(data,lag);
  api.table('tica_coefficients',['component','training_mean','coefficient'])
    .push(...fit.mean.map((v,i)=>[i+1,v,fit.coeff[i]]));
  api.table('entropy_reference',Array.from({length:radialCount},(_,i)=>'radial_'+(i+1))).push(...refs);
  const replay=api.table('bias_replay',['frame','split','coordination','tica','local_surprise_mean_nat','local_surprise_max_nat']);
  const validation=api.table('bias_validation',['split','frames','lag_fs','r_coordination','r_tica','r_entropy','training_rank','training_lambda']);
  for(const [j,seg] of p.segments.entries()){
    const series=[],points=[],features=[[],[],[]];
    for(let t=0;t<seg.count;t++){
      const i=seg.start+t,r=resultPrediction(p,i),{groups,avg}=descriptors(r.frame,cv);
      const h=groups.map(({y})=>novelty(y,refs,bandwidth).value);
      const z=[coordinate(r.frame,{kind:'coordination',...cv}).value,dot(sub(avg,fit.mean),fit.coeff),
        h.reduce((a,b)=>a+b,0)/h.length];
      z.forEach((v,k)=>features[k].push(v));
      replay.push([i,j+1,...z,Math.max(...h)]);
      series.push(r);points.push({...p.rows[i],stage:j+1});
      progress(i+1);
    }
    validation.push([j+1,seg.count,lag*s.dt,...features.map(a=>corr(a,lag)),fit.rank,fit.lambda]);
    api.segment(series,points);
  }
  warn('biasLearn');
}
