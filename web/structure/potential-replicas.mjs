import {run as propagate,settings as planEnsemble} from './potential-ensemble.mjs';
import {choice,fail,progressSlice,study} from './potential-study.mjs';
import {mdStatistics} from './md-statistics.mjs';
import {budget} from './potential-watch.mjs';
import {metrics} from './potential-replica-labels.mjs';
export {catalogue} from './potential-replica-labels.mjs';

function seeds(value){
  const terms=Array.isArray(value)?value:typeof value==='string'?value.trim().split(/\s*[,，]\s*|\s+/):[];
  if(terms.length<2||terms.length>8||terms.some(x=>!(typeof x==='number'?Number.isInteger(x):
    typeof x==='string'&&/^\d{1,10}$/.test(x))||+x<0||+x>4294967295))
    fail('请填 2–8 个 0 到 4294967295 的整数，用空格或逗号分开。','Enter 2–8 integer seeds from 0 to 4294967295, separated by spaces or commas.');
  const a=terms.map(Number);
  if(new Set(a).size!==a.length)
    fail('种子不可重复，否则会把重复轨迹计为独立样本。','Use distinct seeds. A repeated run is not an independent sample.');
  return a;
}
export function settings(f,v){
  const seedList=seeds(v.seedList??[13,31,73]);
  choice(v.start??'fresh',['fresh']);
  const s=planEnsemble(f,{...v,seed:seedList[0]});
  if(!((s.initialK??s.temperature)>0))
    fail('多种子采样要求初速温度大于 0 K。请调整「初速温度」。','Choose a positive initial temperature to draw independent velocities. Set Initial T above 0 K.');
  if(s.equilibration>=s.steps)fail('平衡后至少保留一个生产步。','Keep at least one step after equilibration.');
  const kept=2+Math.floor((s.steps-1)/s.saveEvery)+Number(s.equilibration%s.saveEvery!==0);
  budget(f.atoms.length,kept*seedList.length,(s.steps+1)*seedList.length);
  return {...s,mode:'seedReplicas',seedList};
}
function mean(y){
  return y.length?y.reduce((m,v,i)=>m+(v-m)/(i+1),0):null;
}
const sd=(y,m)=>y.length>1?Math.sqrt(y.reduce((s,v)=>s+(v-m)**2,0)/(y.length-1)):null;

// Conservative display gates, not a convergence test. Use the same initial
// positive ACF sequence as the MD analysis page. For unequal halves the
// middle point affects the full estimate, never just one half.
export function diagnose(y){
  const n=y.length,m=mean(y),spread=sd(y,m),half=Math.floor(n/2);
  const early=half?mean(y.slice(0,half)):null,late=half?mean(y.slice(-half)):null;
  const change=half?late-early:null;
  let status=0,g=null,effective=null,se=null;
  if(n<64)status=1;
  else if(spread<=64*Number.EPSILON*Math.max(1,Math.abs(m)))status=2;
  else{
    const r=mdStatistics({x:Float64Array.from({length:n},(_,i)=>i),y},{recommend:false});
    if(r.constant)status=2;
    else if(!Number.isFinite(r.effective)||!(r.g>=1))status=3;
    else{
      g=r.g;effective=r.effective;
      if(effective<20)status=4;
      else se=spread/Math.sqrt(effective);
    }
  }
  return {m,sd:spread,early,late,change,g,effective,se,status,split:se===null?null:+(Math.abs(change)>4*se)};
}
export function across(runs){
  const avgs=runs.map(d=>d.m),m=mean(avgs),spread=sd(avgs,m);
  const range=Math.max(...avgs)-Math.min(...avgs);
  const ready=runs.every(d=>d.status===0);
  let flag=null;
  if(ready){
    flag=0;
    for(const [i,a] of runs.entries())for(const b of runs.slice(i+1))
      if(Math.abs(a.m-b.m)>2*Math.hypot(a.se,b.se))flag=1;
  }
  return {m,spread,range,se:ready&&runs.length>=3?spread/Math.sqrt(runs.length):null,flag};
}

export async function run(f,input,options={}){
  const s=settings(f,input),api=study(s,options),warn=new Set(['replicaCheck']);
  const {seedList,...base}=s,n=seedList.length;
  base.mode='ensembleRun';
  const trace=api.table('replica_trace',['frame','replica_id','seed_id','step','time_fs','stage','temperature_K',
    'potential_eV_atom','pressure_GPa','volume_A3','production_count',...metrics.map(x=>'running_'+x.suffix)]);
  const observed=metrics.map(()=>[]);
  for(const [i,seed] of seedList.entries()){
    const saved=[],streams=metrics.map(()=>[]),averages=metrics.map(()=>null);
    const result=await propagate(f,{...base,seed},{...options,progress:progressSlice(options.progress,i,n),
      async onStep(p){
        const {step,timeFs,stage,temperature,instantPressure,volume}=p;
        const values=[temperature,p.potentialEnergy/f.atoms.length,instantPressure,volume];
        if(stage===2)values.forEach((x,j)=>{
          streams[j].push(x);
          if(x==null)averages[j]=null;
          else if(streams[j].length===1)averages[j]=x;
          else if(averages[j]!=null)averages[j]+=(x-averages[j])/streams[j].length;
        });
        if(!step||step===s.steps||step===s.equilibration||step%s.saveEvery===0)
          saved.push([i+1,seed,step,timeFs,stage,...values,streams[0].length,...averages]);
        await options.onStep?.(p);
      }
    });
    const series=result.series[0],points=result.summaries[0].points;
    const start=api.segment(series,points);
    for(const [j,row] of saved.entries())trace.push([start+j,...row]);
    for(const [j,y] of streams.entries()){
      if(!y.every(Number.isFinite)||j===3&&!['npt','nph'].includes(s.ensemble))continue;
      options.signal?.throwIfAborted();
      const d=diagnose(y);
      observed[j].push({...d,frame:start+series.length-1,seed,id:i+1});
    }
  }
  const columns=['seed_count'],spread=[n];
  for(const [j,{key,suffix}] of metrics.entries()){
    const entries=observed[j];
    if(entries.length!==n)continue;
    const table=api.table('replica_'+key,['frame','replica_id','seed_id','production_count',
      ...['sample_mean','sample_sd','early_mean','late_mean','half_change'].map(k=>k+'_'+suffix),
      'g_steps','effective_count','sample_se_'+suffix,'sampling_status','split_flag']);
    for(const d of entries){
      table.push([d.frame,d.id,d.seed,s.steps-s.equilibration,d.m,d.sd,d.early,d.late,d.change,d.g,d.effective,d.se,d.status,d.split]);
      if(d.status!==0)warn.add('replicaShort');
      if(d.split)warn.add('replicaShift');
    }
    const a=across(entries);
    columns.push(...['seed_mean','seed_range','seed_sd','seed_se'].map(k=>k+'_'+suffix),key+'_shift');
    spread.push(a.m,a.range,a.spread,a.se,a.flag);
    if(a.flag)warn.add('replicaShift');
  }
  api.table('replica_spread',columns).push(spread);
  api.run.summaries[0].points[0].warnings.push(...warn);
  return api.finish();
}
