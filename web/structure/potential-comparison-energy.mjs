// Only fixed inputs may be compared point-for-point across models. A matching
// step or time in two independently evolved trajectories is not such a match.
import {composition} from './energy-calculator.mjs';
import {sameGeometry} from './potential-comparison.mjs';
import {formula} from './potential-study.mjs';

export function comparabilityKey(r){
  const f=r.frame,q=r.charge??0,m=r.multiplicity??1;
  // Different supercell sizes are comparable per atom in neutral bulk only.
  // For clusters, slabs and charged systems keep the exact atom counts.
  const bulk=f.pbc.every(Boolean)&&q===0&&m===1;
  return [bulk?formula(f):composition(f),f.pbc.join(','),q,m].join('|');
}

export function staticEnergySets({group,shared,entries}){
  const scan=group.mode==='scan';
  if(!scan&&group.mode!=='batch')return [];
  const models=entries.flatMap(({state,packet:p},index)=>state==='done'&&p?
    [{index,model:group.models[index],rows:p.rows}]:[]);
  if(models.length<2)return [];
  const first=models[0].rows;
  if(first.length<2||first.length!==(scan?shared.settings.steps:shared.frames.length)||
      models.some(m=>m.rows.length!==first.length))return [];
  const sets=new Map();
  for(const [index,row] of first.entries()){
    const key=comparabilityKey(row);
    if(scan?!Number.isFinite(row.percent):!sameGeometry(row.frame,shared.frames[index]))return [];
    if(!models.every(({rows})=>sameGeometry(row.frame,rows[index].frame)&&
        comparabilityKey(rows[index])===key&&(!scan||row.percent===rows[index].percent)))return [];
    if(!sets.has(key))sets.set(key,{scan,models,samples:[]});
    sets.get(key).samples.push({index,composition:composition(row.frame),percent:row.percent});
  }
  return [...sets.values()].filter(set=>set.samples.length>1);
}

export function relativeEnergies(set,a,b){
  if(![a,b].every(i=>set.samples.some(s=>s.index===i)))throw new RangeError('Incompatible energy references');
  return set.models.map(({index,model,rows})=>{
    const left=rows[a],right=rows[b],na=left.frame.atoms.length,nb=right.frame.atoms.length;
    const eA=left.energy,eB=right.energy;
    // Subtract before dividing in the usual equal-size case.
    const delta=na===nb?(eB-eA)/na:eB/nb-eA/na;
    return {index,model,a,b,na,nb,eA,eB,delta,meV:1000*delta};
  });
}

// Numerical display guard in meV/atom, never an estimate of model accuracy.
// Keep the raw differences in all tables even when the bars are vanishingly small.
export const displayFloor=1e-6;
export function energyOrder(values){
  const lowerA=values.some(d=>d>displayFloor),lowerB=values.some(d=>d< -displayFloor);
  if(lowerA&&lowerB)return 'mixed';
  if(!lowerA&&!lowerB)return 'near';
  if(values.some(d=>Math.abs(d)<=displayFloor))return 'unclear';
  return lowerA?'A':'B';
}

export function relativeTable(sets,pair){
  if(!sets.length)return null;
  const lines=[['group','member','model_id','reference_frame_A','frame_B','atoms_A','atoms_B',
    'E_A_eV','E_B_eV','E_B_per_atom_minus_E_A_per_atom_meV'].join('\t')];
  for(const [k,set] of sets.entries()){
    const a=pair?.a??set.samples[0].index;
    for(const {index:b} of set.samples){
      if(pair&&b!==pair.b)continue;
      for(const r of relativeEnergies(set,a,b)){
        lines.push([k+1,r.index+1,r.model.id,a+1,b+1,r.na,r.nb,r.eA,r.eB,r.meV].join('\t'));
      }
    }
  }
  return lines.join('\n')+'\n';
}
