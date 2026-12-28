// Derived tasks retain small, path-free references to immediate inputs. A
// recorded frame starts a new task. It does not restore any integrator state.
import {calculatorFrame,potentials} from './energy-calculator.mjs';
import {comparabilityKey} from './potential-comparison-energy.mjs';
import {sameSites,sameConditions,maxForce} from './potential-comparison.mjs';
import {fail} from './potential-study.mjs';
import {restraintEvidence} from './potential-md-energy.mjs';
import {matchesDynamicsCell,uncoupledDynamics} from './potential-dynamics.mjs';

export function frameParent(packet,index,scope='frame'){
  const row=packet.rows[index],segment=packet.segments[row?.segment];
  const model=packet.models.find(m=>m.id===row?.modelId);
  if(!Number.isSafeInteger(index)||!row||!segment||!model||!(['frame','result'].includes(scope)||(scope==='input'&&index===0&&packet.tables?.input_velocities)))
    fail('找不到原始结果帧。','Original result frame not found.');
  return {job:packet.id,mode:packet.settings.mode,scope,frame:index+1,segment:row.segment+1,
    step:row.step,timeFs:row.timeFs,status:segment.status,model:model.id,sha256:model.sha256};
}
export function compatibleRevision(model){
  const p=Object.hasOwn(potentials,model?.id)&&potentials[model.id];
  return !!p&&p.digest===model.sha256&&p.version===model.version&&p.tag===model.tag;
}

export function frozenPair(left,right){
  const inputs=[left,right].map(({packet,index})=>{
    const parent=frameParent(packet,index);
    const r=packet.rows[index];
    return {frame:calculatorFrame(r.frame),parent,key:comparabilityKey(r),charge:r.charge??0,multiplicity:r.multiplicity??1};
  });
  if(left.packet===right.packet&&left.index===right.index)
    fail('请选择两个不同的帧。','Choose two different frames.');
  if(inputs[0].key!==inputs[1].key)
    fail('组成、周期边界、电荷和多重度须匹配。','Match the composition, boundary conditions, charge and multiplicity.');
  return inputs;
}

// Summaries are segment-local, never across restarts or distinct calculators.
// All limits, when supplied, are user choices. No threshold proves stability.
export function segmentDiagnostics(packet,index){
  const parent=frameParent(packet,index),s=packet.segments[parent.segment-1];
  const rows=packet.rows.slice(s.start,s.start+s.count),first=rows[0],last=rows.at(-1);
  const finite=Number.isFinite,metrics=[],seen=new Set();
  const homogeneous=rows.every(r=>sameSites(first.frame,r.frame)&&sameConditions(first,r));
  function range(key,unit,get,kind='max'){
    let min,max,sum=0,count=0;
    for(const r of rows){
      const v=get(r);
      if(!finite(v))continue;
      if(!min||min.value>v)min={value:v,index:r.index};
      if(!max||max.value<v)max={value:v,index:r.index};
      sum+=v;count++;
    }
    if(count)metrics.push({key,unit,min,max,count,mean:sum/count,kind});
  }
  range('minimum','Å',r=>r.minDistance,'min');
  range('force','eV/Å',maxForce);
  range('net','eV/Å',r=>{
    const net=[0,0,0];
    for(const f of r.forces)for(let k=0;k<3;k++)net[k]+=f[k];
    return Math.hypot(...net);
  });
  range('residual','eV/Å',r=>r.residual);
  range('temperature','K',r=>r.temperature);
  range('pressure','GPa',r=>r.instantPressure);
  range('volume','Å³/atom',r=>finite(r.volume)?r.volume/r.frame.atoms.length:null);
  const nve=packet.settings.mode==='nve'||packet.settings.mode==='ensembleRun'&&packet.settings.ensemble==='nve';
  const evidence=restraintEvidence(packet);
  if(nve&&uncoupledDynamics(packet.settings,rows)&&evidence?.valid!==false&&homogeneous&&rows.length>=2&&
      rows.every((r,i)=>matchesDynamicsCell(first.frame.cell,r.frame.cell)&&finite(r.totalEnergy)&&finite(r.timeFs)&&
      (!i||r.timeFs>rows[i-1].timeFs))){
    const total=r=>evidence?evidence.byFrame.get(r.index):r.totalEnergy;
    range('energy','meV/atom',r=>1000*Math.abs(total(r)-total(first))/r.frame.atoms.length);
  }
  for(const r of rows)for(const code of r.warnings)seen.add(code);
  const warnings=rows.filter(r=>r.warnings.length).map(r=>r.index);
  return {status:s.status,count:s.count,segment:s.segment,metrics,homogeneous,first:first.index,last:last.index,
    ...(evidence?{restraintStatus:evidence.valid?'verified':'unverified'}:{}),
    warnings,codes:[...seen],uncertain:!['completed','converged'].includes(s.status)};
}
export function checkDiagnostic(metric,limit){
  if(limit==null||limit==='')return null;
  if(!Number.isFinite(limit)||metric.key!=='pressure'&&limit<0)
    fail('请检查限值和单位。','Check the limit and unit.');
  const v=metric[metric.kind];
  return {exceeded:metric.kind==='min'?v.value<limit:v.value>limit,index:v.index};
}
