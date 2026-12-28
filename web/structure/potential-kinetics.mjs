// Source packets retain their model identity even when no weights are loaded.
import {baseSettings,choice,freeFrame,study} from './potential-study.mjs';
import {calculatorFrame} from './energy-calculator.mjs';
import {resultDigest} from './potential-results.mjs';
import {catalogue} from './potential-kinetics-catalogue.mjs';
import {check,ensure,fields,packetInfo} from './potential-kinetics-common.mjs';
import * as freeEnergyCorrection from './potential-kinetics-fep.mjs';
import * as committor from './potential-kinetics-shooting.mjs';
import * as harmonicRate from './potential-kinetics-rates.mjs';
import * as jumpNetwork from './potential-kinetics-network.mjs';
import * as modeSoftening from './potential-kinetics-modes.mjs';
export * from './potential-kinetics-catalogue.mjs';

const computations={freeEnergyCorrection,committor,harmonicRate,jumpNetwork,modeSoftening};
function validate(frame,v,extra){
  const mode=choice(v.task,Object.keys(catalogue)),spec=catalogue[mode];
  const controls=fields(spec,v);
  const fromResult=(typeof spec.extra==='function'?spec.extra(controls):spec.extra)==='packet';
  const needsModel=typeof spec.requiresModel==='function'?spec.requiresModel(controls):spec.requiresModel;
  const packet=fromResult?extra.packet:null;
  const row=fromResult?packetInfo(packet).row:null;
  const raw=row?.frame??frame;
  if(needsModel)freeFrame(raw);
  const f=calculatorFrame(raw);
  if(row&&needsModel)ensure(!v.model||v.model===row.modelId,
    '请使用原结果记录的势模型。','Use the potential from the original result.');
  const source=row?{task:mode,model:row.modelId,charge:row.charge??0,multiplicity:row.multiplicity??1}:v;
  const model=needsModel?baseSettings(f,source):{mode,model:row.modelId};
  const s={...model,...controls,...(packet?{payload:packet}:{})};
  const method=computations[mode];
  const plan=method.prepare(f,s,packet);
  return {s,f,plan,method,packet};
}
export function settings(frame,v,extra={}){
  return validate(frame,v,extra).s;
}
export async function run(frame,input,options={}){
  check(options);
  const ctx=validate(frame,{...input,task:input.mode},{packet:input.payload});
  const {payload,energyModes,channels,targetRows,...record}=ctx.s;
  if(payload)record.packetId=payload.id;
  const text=energyModes??channels??targetRows;
  if(text)record.dataDigest=await resultDigest(new TextEncoder().encode(text));
  const api=study(record,options,ctx.plan.work??1),notes=new Set();
  check(options);
  await ctx.method.execute({...ctx,api,options,notes});
  check(options);
  if(notes.size){
    // The inspector reads warnings from the active frame, which can be
    // any point in a replay or any trajectory in a shooting experiment.
    // Copy point records because offline studies retain their source rows.
    for(const summary of api.run.summaries)summary.points=summary.points.map(point=>({
      ...point,warnings:[...new Set([...(point.warnings??[]),...notes])]
    }));
  }
  return api.finish();
}
