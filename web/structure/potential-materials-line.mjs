// Two independently sampled NPT phases and a predictor/corrector step for
// Gibbs-Duhem integration. See https://doi.org/10.1080/08927029708024137
import {sampleEnsemble} from './potential-ensemble.mjs';
import {append,blocks,GPa,mean,nextSeed,stderr} from './potential-finite-t-common.mjs';
import {correlation} from './potential-finite-t-thermal.mjs';
import {fail} from './potential-study.mjs';
import {guardBudget} from './potential-materials-common.mjs';

export function linePlan(frames,s){
  if(!s.verified)fail('请先独立核实两相共存起点。','Independently verify the coexistence anchor before proceeding.');
  if(s.tauFs<s.dt)fail('温浴时间不能小于时间步。','Thermostat time must be at least one time step.');
  if(frames.some(f=>f.atoms.length<2))fail('每相至少需要两个原子。','Use at least two atoms per phase.');
  const end=s.anchorT+s.intervals*s.advanceT;
  if(!s.advanceT||end<1||end>5000)fail('温度增量须非零，终点在 1 至 5000 K 内。','Use a nonzero temperature increment and finish within 1–5000 K.');
  if(s.burn>=s.steps||Math.floor(s.steps/s.barostatInterval)<=Math.floor(s.burn/s.barostatInterval))
    fail('舍弃初段后需保留体积试探。','Keep at least one volume trial after equilibration.');
  const n=frames[0].atoms.length+frames[1].atoms.length,k=2*s.intervals+1,
    work=k*(1+s.steps+Math.floor(s.steps/s.barostatInterval));
  guardBudget(n*work,2*k,n*k);
  if(k*Math.floor((s.steps-s.burn)/s.block)>40000)
    fail('统计块记录过多，请增大块长度。','Increase the block size to limit the number of saved blocks.');
  return 2*work;
}
const quadrature=(a,b)=>a==null||b==null?null:Math.hypot(a,b);

export function slopeOf(a,b,T,floor,previous){
  const dV=b.v-a.v,dH=b.h-a.h,uncertainty=quadrature(a.seV,b.seV);
  let stop=0;
  if(Math.abs(dV)<floor)stop=1;
  else if(!a.accepted||!b.accepted)stop=2;
  else if(uncertainty!==null&&Math.abs(dV)<=2*uncertainty)stop=3;
  else if(previous!=null&&previous*dV<=0)stop=4;
  const slope=stop?null:GPa*dH/(T*dV);
  // H and V in one phase are correlated. Estimate the variance of the
  // linearized ratio within each block before combining independent phases.
  const error=p=>stderr(p.bH.map((h,i)=>GPa/(T*dV)*(h-dH/dV*p.bV[i])));
  const seSlope=stop?null:quadrature(error(a),error(b));
  return {dV,dH,uncertainty,slope,seSlope,stop};
}
export async function integrateLine(s,sample,onStop){
  let state=await sample(s.anchorT,s.anchorP,0,0);
  const accepted=[{...state,predicted:null,correction:null}];
  if(state.stop){onStop(state.stop);return accepted;}
  const allowed=p=>Number.isFinite(p)&&Math.abs(p)<=1000;
  for(let step=1;step<=s.intervals;step++){
    const T=s.anchorT+step*s.advanceT;
    const predicted=state.P+s.advanceT*state.slope;
    if(!allowed(predicted)){onStop(5);break;}
    const forecast=await sample(T,predicted,step,1,state.dV);
    if(forecast.stop){onStop(forecast.stop);break;}
    const P=state.P+s.advanceT*(state.slope+forecast.slope)/2;
    if(!allowed(P)){onStop(5);break;}
    const next=P===predicted?forecast:await sample(T,P,step,2,state.dV);
    if(next.stop){onStop(next.stop);break;}
    // The corrected pressure also depends on the predictor's slope.
    accepted.push({...next,resolved:next.resolved&&forecast.resolved,predicted,correction:P-predicted});
    state=next;
  }
  return accepted;
}

export async function line(ctx,frames){
  const {s,api,signal,warn}=ctx;
  const phases=api.table('clapeyron_phases',['frame','state_id','phase','trial_seed','target_K','target_GPa','T_K','mean_pressure_GPa',
    'production_steps','volume_trials','accepted_moves','enthalpy_eV_atom','v_A3_atom','h_se_eV_atom','v_se_A3_atom','blocks','resolved']);
  const blockRows=api.table('clapeyron_blocks',['frame','state_id','phase','block_index','enthalpy_eV_atom','v_A3_atom']);
  const observations=api.table('clapeyron_samples',['frame','partner_frame','state_id','step','line_stage','target_K','target_GPa',
    'delta_H_eV_atom','volume_gap_A3_atom','gap_se_A3_atom','dP_dT_GPa_K','slope_se_GPa_K','line_stop']);
  const route=api.table('coexistence_line',['frame','partner_frame','step','target_K','target_GPa','predicted_GPa',
    'correction_GPa','delta_H_eV_atom','volume_gap_A3_atom','dP_dT_GPa_K','slope_se_GPa_K','resolved']);
  warn('matAnchor');
  if(frames[0].atoms.length!==frames[1].atoms.length)warn('matSizeBias');
  let id=0;
  async function phase(index,T,P){
    const f=frames[index],n=f.atoms.length,seed=nextSeed(s,2*(id-1)+index);
    const H=[],V=[],temperatures=[],pressures=[];
    let accepted=0,trials=0;
    const last=await sampleEnsemble(f,{
      model:s.model,seed,ensemble:'npt',temperature:T,thermostat:'langevin',tauFs:s.tauFs,pressureGPa:P,barostat:'mc',volumeStep:s.volumeStep,
      barostatInterval:s.barostatInterval,steps:s.steps,equilibration:s.burn,dt:s.dt
    },{signal,evaluate:x=>api.predict(x,{pressureGPa:P,temperature:T}),onStep:r=>{
      if(r.stage!==2)return;
      H.push((r.totalEnergy+P*r.volume/GPa)/n);V.push(r.volume/n);
      temperatures.push(r.temperature);
      if(r.instantPressure!==null)pressures.push(r.instantPressure);
      if(r.volumeMove)trials++;
      if(r.volumeMove===1)accepted++;
    }});
    const frame=append(api,[last]),h=mean(H),v=mean(V);
    const bH=blocks(H,s.block),bV=blocks(V,s.block),seV=stderr(bV),seH=stderr(bH);
    const resolved=accepted>0&&correlation(H,s.block).ok&&correlation(V,s.block).ok;
    if(!resolved)warn('matShortLine');
    phases.push([frame,id,index+1,seed,T,P,mean(temperatures),mean(pressures),H.length,trials,accepted,h,v,seH,seV,bH.length,+resolved]);
    for(let i=0;i<bH.length;i++)blockRows.push([frame,id,index+1,i+1,bH[i],bV[i]]);
    return {frame,h,v,seV,bH,bV,accepted,resolved};
  }
  const result=await integrateLine(s,async(T,P,step,stage,previous)=>{
    id++;
    const a=await phase(0,T,P),b=await phase(1,T,P);
    const out=slopeOf(a,b,T,s.volumeFloor,previous);
    const {dH,dV,uncertainty,slope,seSlope,stop}=out;
    observations.push([a.frame,b.frame,id,step,stage,T,P,dH,dV,uncertainty,slope,seSlope,stop]);
    return {...out,a,b,T,P,step,resolved:a.resolved&&b.resolved&&!stop};
  },stop=>warn(['','matVolumeFloor','matNoVolumeMove','matVolumeError','matVolumeSign','matPressureLimit'][stop]));
  let resolved=true;
  for(const r of result){
    resolved=resolved&&r.resolved;
    route.push([r.a.frame,r.b.frame,r.step,r.T,r.P,r.predicted,r.correction,r.dH,r.dV,r.slope,r.seSlope,+resolved]);
  }
}
