// Projection onto the fundamental sine mode avoids fitting a single
// exponential to the entire step profile. PRB 94, 054304 (2016).
import {A,avg,budget,controls,det,e,ensure,field,int,kb,line,opt,spec,sum,times} from './potential-transport-common.mjs';
import {calculatorFrame} from './energy-calculator.mjs';
import {sampleEnsemble} from './potential-ensemble.mjs';
import {centerVelocity,kinetic} from './potential-ensemble-bath.mjs';
import {masses} from './potential-ensemble-settings.mjs';
import {baseSettings,freeFrame,requireBulk,study} from './potential-study.mjs';
import {coordinateTransform} from './geometry-edit.mjs';
import {cross,norm,sub} from './periodic-distance.mjs';

const driven=s=>s.method==='nemd';
const task=spec('热扩散与直接热流','Heat relaxation and direct flow',
  '周期长盒，法向按对面间距。预热后 AEMD 两半区调温再自由演化。直接法在两相对薄层定量交换动能。均扣各区质心。小盒、短时或曲线不稳时只看原始结果。请扫长度、分层和驱动幅度。',
  'Use an elongated periodic cell. After preheating either release hot/cold halves or exchange kinetic energy in opposite slabs. Slab COM is removed. Inspect raw curves for short, small or unstable cases. Vary length, binning and drive.',
  [opt('method','方法','Method',[['aemd','AEMD','AEMD'],['nemd','直接热流','Direct flow']]),
    opt('axis','分层晶轴','Fractional direction',[['a','a','a'],['b','b','b'],['c','c','c']]),
    field('temperature','预热温度 (K)','Preheat (K)',300,1,4500),
    field('deltaK','初始温差 (K)','Initial difference (K)',50,.01,8000,{when:s=>!driven(s)}),
    field('capacity','体积热容 (J/m³/K，未知填 0)','Volume heat capacity (J/m³/K, 0 unknown)',0,0,1e9,{when:s=>!driven(s),more:true}),
    field('transfer','每次传热 (eV)','Transfer per exchange (eV)',.001,1e-10,10,{when:driven}),
    int('exchange','每隔几步传热','Exchange stride',10,1,10000,{when:driven}),
    int('warmup','预热步数','Preheat steps',200,1,100000),
    int('steps','测量步数','Measurement steps',500,4,100000),
    int('bins','偶数层数','Even slab count',8,8,64,{more:true}),
    int('saveEvery','采样步距','Record stride',10,1,100000,{more:true}),
    field('dt','步长 (fs)','Step (fs)',.5,.001,2,{more:true}),
    int('seed','种子','Seed',42,0,4294967295,{more:true}),
    field('skip','拟合前跳过比例','Fraction discarded before fit',.25,0,.8,{more:true})]);
delete task.extra;
export const catalogue={heatRelaxation:task};

export function settings(raw,v){
  freeFrame(raw);
  const f=calculatorFrame(raw);
  requireBulk(f);
  const s={...baseSettings(f,v),...controls(task,v)},n=f.atoms.length,d='abc'.indexOf(s.axis);
  ensure(s.bins%2===0&&n>=2*s.bins,'层数须为偶数，每层至少两个原子。','Use an even slab count with at least two atoms per slab.');
  if(driven(s))ensure(s.exchange<=s.steps&&s.steps%s.exchange===0,'测量步数需为传热间隔的整数倍。','Use a multiple of the exchange stride.');
  else ensure(s.deltaK<2*s.temperature,'冷区温度须为正。','The cold region must have positive temperature.');
  const volume=Math.abs(det(f.cell)),area=norm(cross(f.cell[(d+1)%3],f.cell[(d+2)%3]));
  const saved=2+Math.floor((s.steps-1)/s.saveEvery);
  budget(n*(s.warmup+s.steps)<=20000000&&saved*(n*980+8700+s.bins*200)<55*1024**2);
  return {...s,areaA2:area,lengthA:volume/area,axisIndex:d};
}
function regions(frame,s,n=s.bins){
  const to=coordinateTransform(frame.cell,frame.origin).toFractional;
  const groups=times(n,()=>[]);
  frame.atoms.forEach((a,i)=>{
    const u=to(a.position)[s.axisIndex],k=Math.floor((u-Math.floor(u))*n)%n;
    groups[k].push(i);
  });
  return groups;
}
function region(indices,frame,mass){
  ensure(indices.length>1,'温度层少于两个原子，请减小分层数或扩大横截面。','Fewer than two atoms in a slab. Use fewer slabs or a wider cell.');
  const v=indices.map(i=>frame.atoms[i].velocity),m=indices.map(i=>mass[i]),com=centerVelocity(v,m);
  const rel=v.map(w=>sub(w,com)),K=kinetic(rel,m),c=1.5*(v.length-1)*kb;
  return {T:K/c,set(atoms,energy,add){
    const target=add?K+energy:c*energy;
    ensure(K>0&&target>0,'冷热层动能不足，请减小传热量。','Insufficient slab energy. Reduce the transfer.');
    const scale=Math.sqrt(target/K);
    indices.forEach((i,k)=>atoms[i]={...atoms[i],velocity:com.map((x,j)=>x+scale*rel[k][j])});
  }};
}
function condition(frame,mass,s){
  const heat=driven(s),g=regions(frame,s,heat?s.bins:2),atoms=frame.atoms.slice();
  for(const sign of [1,-1]){
    const b=region(g[sign===1?0:g.length/2],frame,mass);
    b.set(atoms,heat?sign*s.transfer:s.temperature+sign*s.deltaK/2,heat);
  }
  return {...frame,atoms};
}
export function decayFit(time,amplitude,L){
  if(time.length<4||amplitude.some(x=>!(x>0)))return null;
  const fit=line(time,amplitude.map(Math.log));
  return {...fit,alpha:-fit.slope*(L/(2*Math.PI))**2*1e-5};
}
function settle(avgT,L){
  const half=avgT.length/2;
  const d=times(half-1,j=>(j+1)*L/avgT.length);
  const fits=[line(d,avgT.slice(1,half)),line(d,avgT.slice(half+1).reverse())];
  return {gradient:-avg(fits.map(t=>t.slope)),fits};
}
export async function run(frame,s,options){
  const api=study(s,options),mass=masses(frame);
  const trace=api.table('heat_relaxation',['frame','time_fs','hot_K','cold_K','difference_K','sine_K','moved_eV','energy_drift_eV']);
  const profile=api.table('heat_layers',['frame','time_fs','slab','center_A','atoms','T_K']);
  const series=[],points=[],temps=[],total=s.warmup+s.steps;
  const progress=at=>info=>options.progress?.({...info,step:at+info.step,count:total,fraction:(at+info.step)/total});
  const initial=await sampleEnsemble(frame,{...s,ensemble:'nvt',steps:s.warmup},{...options,onStep:null,progress:progress(0)});
  const drive=driven(s),chunk=drive?s.exchange:s.steps,L=s.lengthA;
  let next=initial.frame,initialE,maxDrift=0;
  for(let j=0;j<s.steps;j+=chunk){
    const step0=condition(next,mass,s);
    const final=await sampleEnsemble(step0,{...s,ensemble:'nve',start:'velocities',steps:chunk},
      {...options,progress:progress(s.warmup+j),onStep:sample=>{
        const {frame:g,totalEnergy,kineticEnergy,temperature,instantPressure}=sample;
        initialE??=totalEnergy;
        const drift=totalEnergy-initialE,step=j+sample.step,t=step*s.dt;
        maxDrift=Math.max(maxDrift,Math.abs(drift)/mass.length);
        if(j&&sample.step===0||step%s.saveEvery!==0&&step!==s.steps)return;
        const groups=regions(g,s),T=groups.map((q,k)=>{
          const b=region(q,g,mass);
          profile.push([series.length,t,k+1,(k+.5)*L/s.bins,q.length,b.T]);return b.T;
        });
        temps.push(T);
        const half=drive?[T[0],T[s.bins/2]]:regions(g,s,2).map(q=>region(q,g,mass).T);
        const amplitude=2*avg(T.map((x,k)=>x*Math.sin(2*Math.PI*(k+.5)/s.bins)));
        trace.push([series.length,t,...half,half[0]-half[1],amplitude,drive?(j/chunk+1)*s.transfer:null,drift]);
        series.push({...sample.prediction,frame:g});
        points.push({step,timeFs:t,totalEnergy,kineticEnergy,temperature,instantPressure,energyDrift:drift});
      }});
    next=final.frame;
  }
  api.segment(series,points);
  const start=trace.findIndex(r=>r[1]>=s.skip*s.steps*s.dt),window=trace.slice(start);
  const screen=window.length>=24&&s.steps*s.dt>=1000&&L>=50&&maxDrift<.001*kb*s.temperature;
  if(!drive){
    const fit=decayFit(window.map(r=>r[1]),window.map(r=>r[5]),L);
    const ok=screen&&s.deltaK/s.temperature<=.3&&fit?.alpha>0&&fit.r2>=.95;
    api.table('heat_decay',['length_A','max_drift_eV_atom','samples','log_slope_per_fs','r2','passes','alpha_m2_s','k_W_mK'])
      .push([L,maxDrift,window.length,fit?.slope??null,fit?.r2??null,Number(!!ok),ok?fit.alpha:null,ok&&s.capacity?fit.alpha*s.capacity:null]);
  }else{
    const at=temps.slice(start),middle=Math.floor(at.length/2);
    const mean=rows=>times(s.bins,i=>avg(rows.map(t=>t[i])));
    const T=mean(at),{gradient,fits}=settle(T,L),flux=s.transfer*e*1e35/(2*s.areaA2*s.exchange*s.dt);
    const mismatch=gradient>0?Math.abs(fits[0].slope-fits[1].slope)/gradient:null;
    const change=gradient>0&&middle?Math.abs(settle(mean(at.slice(0,middle)),L).gradient-settle(mean(at.slice(middle)),L).gradient)/gradient:null;
    const ok=screen&&gradient>0&&mismatch<.2&&change<.2&&fits.every(q=>q.r2>.9)&&
      (Math.max(...T)-Math.min(...T))/s.temperature<.3;
    api.table('heat_steady',['length_A','area_A2','max_drift_eV_atom','flux_W_m2','slope_plus_K_A','slope_minus_K_A',
      'r2_plus','r2_minus','relative_asymmetry','relative_change','passes','k_W_mK'])
      .push([L,s.areaA2,maxDrift,flux,...fits.map(q=>q.slope),...fits.map(q=>q.r2),mismatch,change,Number(ok),ok?flux/(gradient*1e10):null]);
  }
  return api.finish();
}
