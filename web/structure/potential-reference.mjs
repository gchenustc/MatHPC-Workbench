import {catalogue} from './potential-reference-catalogue.mjs';
import {baseSettings,choice,fail,number,study} from './potential-study.mjs';
import {calculatorFrame,potentials} from './energy-calculator.mjs';
import {resultDigest} from './potential-results.mjs';
import {selection} from './potential-reference-data.mjs';
import {firstMismatch} from './potential-model-match.mjs';
import {evaluateRegions,regionCuts} from './potential-regions.mjs';
import {committee} from './potential-committee.mjs';
import {electronic,optical} from './potential-electronic.mjs';
export {catalogue,warningText} from './potential-reference-catalogue.mjs';

export function settings(frame,v,extra={}){
  const mode=choice(v.task,Object.keys(catalogue)),spec=catalogue[mode];
  const s=baseSettings(frame,v);
  for(const field of spec.fields){
    const {key,value,min,max,options,label}=field,x=v[key]===undefined?value:v[key];
    if(options){
      const allowed=options.map(o=>o[0]);
      if(key==='partner'||key==='third')for(const m of Object.values(potentials))if(m.local)allowed.push(m.id);
      s[key]=choice(x,allowed);
    }
    else if(typeof value==='number')s[key]=number(x,min,max,...label,field.step===1);
    else if(key==='verified'){
      if(x!==true)fail('请先核对参考数据并确认。','Check and confirm your reference data first.');
      s[key]=true;
    }else{
      if(typeof x!=='string'||x.length>256||/[\r\n\0]/.test(x))fail('请核对留出来源。','Check the held-out group.');
      s[key]=x.trim();
    }
  }
  if(mode==='referenceRegions'){
    s.pCuts=regionCuts(s.pCuts).join(',');
    s.tCuts=regionCuts(s.tCuts,true).join(',');
  }
  if(spec.group==='evaluation'){
    const error=firstMismatch(s,[calculatorFrame(frame)]);
    if(error)throw error;
  }
  if(mode==='electronicDos'&&s.upper<=s.lower)fail('能窗上限必须大于下限。','The upper energy must exceed the lower energy.');
  if(spec.extra==='packet'){
    if(!extra.packet?.segments?.[s.segment-1])fail('请核对结果包段号。','Check the input segment number.');
  }else if(typeof extra.data!=='string'||!extra.data.trim()||extra.data.length>32*1024**2)
    fail('请导入不超过 32 MiB 的参考文件。','Import a reference file up to 32 MiB.');
  s.payload=extra[spec.extra];
  return s;
}
export async function run(frame,input,options={}){
  const spec=catalogue[choice(input.mode,Object.keys(catalogue))];
  const s=settings(frame,{...input,task:input.mode},{[spec.extra]:input.payload});
  const {payload,holdoutGroup,...record}=s,notes=new Set();
  options.signal?.throwIfAborted();
  if(spec.extra==='packet')record.packetId=payload.id;
  else record.dataDigest=await resultDigest(new TextEncoder().encode(payload));
  const sample=spec.group==='evaluation'?selection(s):null;
  const api=study(record,options,sample?sample.rows.length*sample.models.length:1);
  if(sample){
    if(holdoutGroup)record.heldGroupId=sample.rows.find(r=>r.held).group;
    if(s.mode==='referenceRegions')await evaluateRegions(sample,s,api,notes);
    else await committee(sample,s,api,notes);
    api.run.summaries[0].points[0].warnings=[...notes];
  }else{
    notes.add('ref_electrical');
    (s.mode==='electronicDos'?electronic:optical)(payload,s,api,notes);
    api.segment([await api.predict(calculatorFrame(frame))],[{step:0,warnings:[...notes]}]);
  }
  options.signal?.throwIfAborted();
  return api.finish();
}
