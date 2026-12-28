// Each study owns its settings and budgets. The same registration is used by
// the task picker, the preflight checks and the calculation worker.
import * as ensemble from './potential-ensemble.mjs';
import * as pimd from './potential-pimd.mjs';
import * as bias from './potential-bias.mjs';
import * as spectra from './potential-thermal-phonon.mjs';
import * as finite from './potential-finite-t.mjs';
import * as transport from './potential-transport.mjs';

import * as materials from './potential-materials.mjs';
import * as kinetics from './potential-kinetics.mjs';
import * as derivatives from './potential-consistency.mjs';
import * as replicas from './potential-replicas.mjs';
import * as watch from './potential-watch.mjs';
import * as endpoints from './potential-endpoints.mjs';
import * as reference from './potential-reference.mjs';

const modules=[ensemble,pimd,bias,spectra,finite,transport,reference,materials,kinetics,derivatives,endpoints,watch,replicas];
const owner=new Map();
export const methods=Object.create(null);
export const researchTasks=Object.create(null);
for(const mod of modules){
  for(const [key,spec] of Object.entries(mod.catalogue)){
    if(owner.has(key))throw Error('Duplicate method '+key);
    methods[key]=spec;
    owner.set(key,mod);
    researchTasks[key]=[spec.group,...spec.title,...spec.hint];
  }
}
export function methodExtra(v){
  const key=v.task;
  if(key==='ensembleRun'&&!['resume','previous'].includes(v.start))return;
  const extra=methods[key]?.extra;
  return typeof extra==='function'?extra(v):extra;
}
export function needsPotential(v){
  const spec=methods[v.task];
  if(spec?.requiresModel!==undefined)return typeof spec.requiresModel==='function'?spec.requiresModel(v):spec.requiresModel;
  return !['biasLearn','thermalReplay'].includes(v.task);
}
export function methodSettings(frame,v,extra={}){
  const requirement=methodExtra(v);
  if(requirement==='packet'&&!extra.packet?.rows?.length)
    throw Object.assign(Error('请先选择一份计算结果。'),{english:'Choose a calculation result first.'});
  if(requirement==='data'&&!extra.data?.trim())
    throw Object.assign(Error('请先导入所需的数据文件。'),{english:'Import the required data file first.'});
  return owner.get(v.task).settings(frame,v,extra);
}
export function runStudy(frame,s,options){
  return owner.get(s.mode).run(frame,s,options);
}
