import {calculate,calculatorFrame,potentials,pressureFactor} from './energy-calculator.mjs';
import {dot,cross} from './periodic-distance.mjs';
import {fail} from './potential-study.mjs';
import {settings,masses,vector,expectCheckpoint} from './potential-ensemble-settings.mjs';
import {checkState,checksum} from './potential-ensemble-restart.mjs';
import {KB,ACCEL,randomState,randomStream,thermalNoise,kinetic,thermostat,chainState,bathEnergy} from './potential-ensemble-bath.mjs';
import {pressureTensor,trace,loading,barostat,pistonStep} from './potential-ensemble-cell.mjs';
import {recorder,blankStats,update} from './potential-ensemble-statistics.mjs';

export {catalogue,settings} from './potential-ensemble-settings.mjs';

function abort(signal){
  if(signal?.aborted)throw new DOMException('Cancelled','AbortError');
}

export function checkedPrediction(r,f,s){
  const periodic=f.pbc.every(Boolean),[a,b,c]=f.cell??[];
  const volume=periodic?Math.abs(dot(a,cross(b,c))):null;
  const stress=r?.stress??null;
  const invalid=()=>fail('势函数的力、能量或应力无效。请检查结构、模型和单位。',
    'Invalid forces, energy or stress. Check geometry, model and units.');
  if(!Number.isFinite(r?.energy)||Math.abs(r.energy)>1e20||r.forces?.length!==f.atoms.length||
    !Array.isArray(r.forces)||!Array.from(r.forces).every(vector))invalid();
  if(r.modelId&&r.modelId!==s.model||r.modelDigest&&r.modelDigest!==potentials[s.model].digest)invalid();
  if(periodic&&(!(volume>0)||!Number.isFinite(volume)||r.volume!=null&&
      !(Math.abs(r.volume/volume-1)<1e-8)))invalid();
  if(stress){
    if(!periodic||!Array.isArray(stress)||stress.length!==3||!Array.from(stress).every(vector))invalid();
    stress.forEach((row,i)=>row.forEach((x,j)=>{if(Math.abs(x-stress[j][i])>1e-8)invalid();}));
  }else if(s.ensemble==='nph'||s.barostat&&s.barostat!=='mc')
    fail('当前压控需要全局应力张量。','This barostat needs a full global stress tensor.');
  const pressure=stress?-pressureFactor*trace(stress)/3:null;
  return {...r,frame:f,volume,stress,pressure};
}

function observe(r,v,mass,s,state){
  if(!v.every(vector))fail('速度失稳，请减小时间步。','Unstable velocities. Reduce dt.');
  const frame={...r.frame,atoms:r.frame.atoms.map((a,i)=>({...a,velocity:v[i]}))};
  const k=kinetic(v,mass),total=r.energy+k,P=pressureTensor(r,v,mass);
  const {step,chain,eta,volumeMove,logAcceptance}=state;
  const bath=chain?bathEnergy(chain,s.dof,KB*s.temperature):null;
  const piston=s.ensemble==='nph'?s.pistonMass*eta*eta/2:null;
  const load=s.ensemble==='npt'||s.ensemble==='nph'?loading(r,s,state.reference):null;
  const H=load&&s.barostat!=='stress'?total+load.work:null;
  const invariant=s.ensemble==='npt'?null:piston!==null?H+piston:total+(bath??-state.heat);
  if(!(k>=0&&k<1e20&&Number.isFinite(state.heat))||invariant!==null&&!Number.isFinite(invariant))
    fail('动力学超出数值范围，请减小时间步或减弱耦合。','Dynamics out of range. Reduce dt or weaken the coupling.');
  if(step===0){
    state.initialTotal=total;
    state.initialInvariant=invariant;
  }
  return {step,timeFs:step*s.dt,stage:step===0?0:step<=s.equilibration?1:2,
    frame,velocities:v,prediction:r,kineticEnergy:k,totalEnergy:total,potentialEnergy:r.energy,
    temperature:2*k/(s.dof*KB),targetTemperature:s.thermostat?s.temperature:null,
    instantPressure:P?trace(P)/3:null,pressureTensor:P,volume:r.volume,volumeMove,logAcceptance,
    targetPressure:s.barostat==='stress'?null:s.pressureGPa??null,
    externalPressure:load?.pressure??null,externalWork:load?.work??null,
    heat:s.thermostat?state.heat:null,enthalpy:H,bathEnergy:bath,pistonEnergy:piston,
    pistonRate:piston===null?null:eta,invariant,invariantDrift:invariant===null?null:invariant-state.initialInvariant,
    energyDrift:total-state.initialTotal};
}

// Velocity Verlet with the thermostat flow between the two half drifts.
// All positions remain unwrapped. Cell moves keep physical momenta fixed.
async function advance(r,v,mass,s,state,rng,predict){
  if(s.ensemble==='nph')return pistonStep(r,v,mass,s,state,predict);
  const h=s.dt/2,f=r.frame;
  const kick=(w,forces)=>w.map((row,i)=>row.map((x,j)=>x+h*ACCEL*forces[i][j]/mass[i]));
  const mid=kick(v,r.forces);
  const after=s.thermostat?thermostat(mid,mass,s,state,rng):mid;
  const atoms=f.atoms.map((a,i)=>({...a,position:a.position.map((x,j)=>x+h*(mid[i][j]+after[i][j]))}));
  let result=await predict({...f,atoms});
  const velocities=kick(after,result.forces);
  if(s.barostat){
    state.volumeMove=0;
    state.logAcceptance=null;
    if(state.step%s.barostatInterval===0){
      const trial=await barostat(result,s,state,rng,predict);
      result=trial.result;
      state.volumeMove=trial.move;
      state.logAcceptance=trial.logAcceptance;
    }
  }
  return {result,velocities};
}

async function integrate(frame,s,{signal,progress,onStep,evaluate=calculate},record){
  abort(signal);
  const raw=s.payload?.frame??frame,base=calculatorFrame(raw),mass=masses(base);
  const {model,charge,multiplicity}=s;
  async function predict(f){
    abort(signal);
    const r=await evaluate(f,{model,charge,multiplicity,boundary:'frame'});
    abort(signal);
    return checkedPrediction(r,f,s);
  }
  const resume=s.start==='resume';
  if(resume)checkState(s.payload?.checkpoint,s,base.pbc.every(Boolean));
  let r=await predict(base);
  const state=resume?structuredClone(s.payload.checkpoint):{
    version:1,step:0,rng:randomState(s.seed),initialVolume:r.volume,reference:r.volume?base.cell:null,
    heat:0,eta:0,chain:null,trials:0,accepted:0,volumeMove:s.barostat?0:null,logAcceptance:null,stats:blankStats()
  };
  const rng=randomStream(state.rng);
  let v=s.start==='fresh'?thermalNoise(mass,KB*(s.initialK??s.temperature),rng):raw.atoms.map(a=>a.velocity.slice());
  if(!resume&&s.thermostat==='nhc')state.chain=chainState(s,s.dof,rng);
  let sample;
  const progressInterval=Math.max(1,Math.ceil(s.steps/500));
  for(let i=0;i<=s.steps;i++){
    abort(signal);
    if(i){
      state.step++;
      ({result:r,velocities:v}=await advance(r,v,mass,s,state,rng,predict));
    }
    sample=observe(r,v,mass,s,state);
    if(resume&&!i)expectCheckpoint(state.checksum===await checksum(state,s,sample));
    if(i&&sample.stage===2)update(state.stats,sample);
    record?.(sample,state);
    if(onStep)await onStep(sample);
    if(i%progressInterval===0||i===s.steps)
      progress?.({step:i,count:s.steps,fraction:i/s.steps,energy:r.energy,maxForce:r.maxForce,temperature:sample.temperature});
  }
  abort(signal);
  state.checksum=await checksum(state,s,sample);
  abort(signal);
  return {...sample,checkpoint:state};
}

// Streaming interface for thermal and transport studies. Each observation
// (including step zero) is read-only to callers. No trajectory is retained.
export async function sampleEnsemble(frame,values,options={}){
  const s=settings(frame,values,{packet:options.packet},true);
  return integrate(frame,s,options);
}

export async function run(frame,s,options={}){
  const output=recorder(s,options.retainStep);
  const final=await integrate(frame,s,options,output.record);
  return output.finish(final.checkpoint);
}
