import * as diffusion from './potential-transport-diffusion.mjs';
import * as heat from './potential-transport-heat.mjs';
import * as current from './potential-transport-current.mjs';
import * as liquid from './potential-transport-liquid.mjs';
import * as phases from './potential-transport-phases.mjs';
import * as rings from './potential-transport-rings.mjs';
import * as scattering from './potential-transport-scattering.mjs';
import * as path from './potential-transport-path.mjs';
import {ensure} from './potential-transport-common.mjs';

export const catalogue={};
const owners=new Map();
for(const module of [diffusion,heat,current,liquid,phases,rings,scattering,path]){
  for(const [key,spec] of Object.entries(module.catalogue)){
    catalogue[key]={...spec,requiresModel:spec.extra!=='packet'};
    owners.set(key,module);
  }
}
export function settings(frame,v,extra={}){
  ensure(owners.has(v.task));
  const owner=owners.get(v.task);
  return catalogue[v.task].requiresModel?owner.settings(frame,v,extra):owner.settings(v,extra);
}
export async function run(frame,s,options={}){
  ensure(owners.has(s.mode));
  const owner=owners.get(s.mode);
  return catalogue[s.mode].requiresModel?owner.run(frame,s,options):owner.run(s,options);
}
