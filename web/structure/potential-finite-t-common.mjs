import {sampleEnsemble} from './potential-ensemble.mjs';
import {KB} from './potential-ensemble-bath.mjs';
import {pressureFactor} from './energy-calculator.mjs';
import {dot,cross,sub,add} from './periodic-distance.mjs';
import {fail,number} from './potential-study.mjs';

export {KB,pressureFactor as GPa};
export const sum=x=>x.reduce((a,b)=>a+b,0);
export const mean=x=>x.length?sum(x)/x.length:null;
export const scale=(x,a)=>x.map(v=>v*a);
export const volume=f=>Math.abs(dot(cross(f.cell[0],f.cell[1]),f.cell[2]));
export function variance(x){
  const m=mean(x);
  return mean(x.map(v=>(v-m)**2));
}
export function stderr(x){
  return x.length>=4&&x.every(Number.isFinite)?Math.sqrt(variance(x)/(x.length-1)):null;
}
export function blocks(values,size,fn=mean){
  return Array.from({length:Math.floor(values.length/size)},(_,i)=>fn(values.slice(i*size,(i+1)*size)));
}
export function list(x,lo,hi,limit=16,unique=true){
  const parts=x.trim().split(/[\s,]+/);
  if(parts.length>limit||parts.some(t=>!/^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(t)))
    fail('请用空格或逗号分隔有限数值，检查列表长度。','Separate finite numbers with spaces or commas and check the list length.');
  const a=parts.map(t=>number(Number(t),lo,hi,'数值','Value'));
  if(unique&&new Set(a).size!==a.length)fail('请移除重复数值。','Remove duplicate entries.');
  return a;
}
export function change(f,fn){
  return {...f,cell:f.cell.map(fn),atoms:f.atoms.map(a=>({...a,position:add(f.origin,fn(sub(a.position,f.origin)))}))};
}
export const scaled=(f,V)=>change(f,x=>scale(x,Math.cbrt(V/volume(f))));
export const nextSeed=(s,i)=>(s.seed+Math.imul(i,0x9e3779b9))>>>0;
export function observed(sample){
  const {step,timeFs,temperature,kineticEnergy,totalEnergy,targetTemperature,targetPressure,instantPressure,enthalpy,stage,volumeMove}=sample;
  return [{...sample.prediction,frame:sample.frame},
    {step,timeFs,temperature,kineticEnergy,totalEnergy,targetTemperature,targetPressure,instantPressure,enthalpy,stage,volumeMove}];
}
export function append(api,samples,status='completed'){
  const pairs=samples.map(observed);
  return api.segment(pairs.map(a=>a[0]),pairs.map(a=>a[1]),status);
}
// Store the physical result only. The optional alternate evaluator is used
// for coupling-parameter windows; the caller must restore the physical row.
export function runner(api,s,options,warn){
  let batch=0;
  return {api,s,warn,options,
    async sample(f,temperature,P,onStep,override={},evaluate=api.predict){
      const seed=nextSeed(s,batch++);
      return sampleEnsemble(f,{model:s.model,charge:s.charge,multiplicity:s.multiplicity,seed,
        temperature,ensemble:P==null?'nvt':'npt',pressureGPa:P??undefined,
        barostat:'mc',volumeStep:s.volumeStep??1,barostatInterval:s.barostatInterval??5,
        steps:s.steps,equilibration:s.burn,dt:s.dt,...override},
        {signal:options.signal,evaluate:frame=>evaluate(frame),onStep});
    }
  };
}
export function sameSites(a,b){
  return a.atoms.length===b.atoms.length&&a.atoms.every((x,i)=>
    String(x.id)===String(b.atoms[i].id)&&x.element===b.atoms[i].element);
}
export function ensureStress(r){
  if(!r.stress)fail('此任务要求模型提供全局应力。','A full stress tensor is required.');
  return r;
}
