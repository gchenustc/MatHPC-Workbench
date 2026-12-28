// Keep input validation identical for interactive preflight, queued work and
// replay. Every derived choice is rebuilt in the worker from the raw controls.
import {calculatorFrame,checkModel,potentials} from './energy-calculator.mjs';
import {baseSettings,choice,fail,formula,freeFrame,number,requireBulk} from './potential-study.mjs';
import {firstMismatch} from './potential-model-match.mjs';
import {catalogue} from './potential-materials-fields.mjs';
import {context,guardBudget,relaxationConfig,requireOrigin} from './potential-materials-common.mjs';
import {hopping,searchPlan} from './potential-materials-search.mjs';
import {hull,hullPlan} from './potential-materials-hull.mjs';
import {bracketPlan,brackets} from './potential-materials-bracket.mjs';
import {line,linePlan} from './potential-materials-line.mjs';
import {sizesPlan,bindingPlan,sizeSeries,binding} from './potential-materials-defects.mjs';
import {shape,shapeGeometry} from './potential-materials-wulff.mjs';
import {slip,slipPlan} from './potential-materials-slip.mjs';
export {catalogue};

function controls(v,fields){
  const draft=Object.fromEntries(fields.map(f=>[f.key,v[f.key]===undefined?f.value:v[f.key]])),record={};
  for(const {key,value,min,max,step,options,when,label,lines} of fields){
    if(when&&!when(draft))continue;
    const x=draft[key];
    if(options){
      const choices=options.map(o=>o[0]);
      if(key==='partner'||key==='third')for(const p of Object.values(potentials))if(p.local)choices.push(p.id);
      record[key]=choice(x,choices);
    }else if(typeof value==='number')record[key]=number(x,min,max,...label,step===1);
    else if(typeof value==='boolean'){
      if(typeof x!=='boolean')fail('请核对确认选项。','Check the confirmation setting.');
      record[key]=x;
    }else{
      if(typeof x!=='string'||x.length>2048||/[\u0000-\u0008\u000b-\u001f<>\\/:]/.test(x.replaceAll('\r\n','\n'))||
         !lines&&/[\r\n]/.test(x))fail('请检查输入字段，避免路径和特殊字符。','Check inputs and avoid paths or special characters.');
      record[key]=x.replaceAll('\r\n','\n').trim();
    }
  }
  return record;
}
function pressures(frames,s){
  let evaluations=1;
  if(s.mode==='pressureHull')hullPlan(frames,s);
  else evaluations=bracketPlan(s);
  for(const model of s.models??[s.model])for(const f of frames){
    checkModel(f,model,s);
    relaxationConfig(f,s,s.grid?.[0]??s.pressureGPa,model);
  }
  const sites=frames.reduce((t,f)=>t+f.atoms.length,0)*evaluations,stored=frames.length*evaluations;
  guardBudget(sites*(1+s.steps),stored,sites);
  return stored*(1+s.steps);
}
const plans={
  minimaHopping:searchPlan,pressureHull:pressures,phaseBracket:pressures,coexistenceLine:linePlan,
  defectConvergence:sizesPlan,vacancyBinding:bindingPlan,wulffShape(f,s){
    guardBudget(f.atoms.length,1,f.atoms.length);
    shapeGeometry(f,s);
    return 1;
  },slipBarrier:slipPlan
};
const methods={
  minimaHopping:hopping,pressureHull:hull,phaseBracket:brackets,coexistenceLine:line,
  defectConvergence:sizeSeries,vacancyBinding:binding,wulffShape:shape,slipBarrier:slip
};
function prepare(frame,v,extra){
  const mode=choice(v.task,Object.keys(catalogue)),spec=catalogue[mode];
  const f=calculatorFrame(frame);
  if(!['wulffShape','slipBarrier'].includes(mode))freeFrame(frame);
  if(!['minimaHopping','slipBarrier'].includes(mode))requireBulk(f);
  const s={...baseSettings(f,v),...controls(v,spec.fields)};
  let input=f;
  if(spec.extra==='frames'){
    const multi=mode==='pressureHull';
    if(!Array.isArray(extra.frames)||extra.frames.length<2||extra.frames.length>(multi?64:2))
      fail(multi?'请选 2 至 64 个候选相。':'请依次选择两个相。',multi?'Select 2–64 candidate phases.':'Select two phases in order.');
    const frames=Array.from(extra.frames,x=>{
      const clean=calculatorFrame(x);
      freeFrame(x);requireBulk(clean);
      return clean;
    });
    requireOrigin(f,frames[0]);
    if(!multi&&formula(frames[0])!==formula(frames[1]))
      fail('两相须有相同的最简组成。','Both phases must have the same reduced composition.');
    const problem=firstMismatch(s,frames);
    if(problem)throw problem;
    input=frames;
  }
  const work=plans[mode](input,s);
  return {s,work,input};
}
// Geometry previews do not require weights, a model capability check or an
// energy prediction. Use the same plane, symmetry and condition controls.
export function previewGeometry(frame,v={}){
  const f=calculatorFrame(frame);
  requireBulk(f);
  const s=controls(v,catalogue.wulffShape.fields);
  return {s,geometry:shapeGeometry(f,s)};
}
export function settings(frame,v,extra={}){
  const {s,input}=prepare(frame,v,extra);
  return Array.isArray(input)?{...s,payload:{frames:input}}:s;
}
export async function run(frame,config,options={}){
  options.signal?.throwIfAborted?.();
  const {s,input,work}=prepare(frame,{...config,task:config.mode},config.payload??{frames:options.frames});
  const ctx=context(s,options,work);
  if(s.cellMode==='volume')ctx.warn('matIsotropic');
  await methods[s.mode](ctx,input);
  return ctx.finish();
}
