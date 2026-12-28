// A group runs independent tasks. It never mixes the gradients of different
// calculators, changes a reference energy, or transfers an evolved geometry.
import {calculatorFrame,potentials} from './energy-calculator.mjs';
import {resultSettings,resultDigest} from './potential-results.mjs';
import {completeVelocities,hasFrameVelocities,needVelocities,velocityFrame} from './potential-velocity.mjs';
import {ensembleVelocityFrame} from './potential-ensemble-settings.mjs';
import {fail} from './potential-study.mjs';
import {selection} from './potential-reference-data.mjs';
import {catalogue as reference} from './potential-reference-catalogue.mjs';
import {catalogue as thermal} from './potential-thermal-phonon-catalogue.mjs';

const externalData=mode=>reference[mode]?.extra==='data'||thermal[mode]?.extra==='data';

export const pendingLimit=16;
// Compare the public data, independent of the order in which a solver
// serialized fields. Lists (site ids, trajectory stages, ...) remain ordered.
function same(a,b){
  if(a===b)return true;
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  if(Array.isArray(a))return a.length===b.length&&a.every((v,i)=>same(v,b[i]));
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&same(a[k],b[k]));
}
const finite=v=>typeof v==='number'&&Number.isFinite(v);
export const terminalState=s=>!['queued','running'].includes(s);

function controls(s){
  // The private payload may carry an input handle, a file name, velocities,
  // constraint caches or reference data. Only export the public settings.
  const {model,payload,checkpoint,output,comparison,charge=0,multiplicity=1,...rest}=s;
  if(s.mode==='referenceRegions')delete rest.holdoutGroup;
  // Each pressure point reuses the enclosing calculator. Its id is not a user control.
  if(Array.isArray(rest.optimizers))rest.optimizers=rest.optimizers.map(x=>x.model===model?controls(x):x);
  return resultSettings({...rest,...(charge||multiplicity!==1?{charge,multiplicity}:{})});
}
function controlsMismatch(){
  throw Object.assign(Error('此模型的计算参数与共同输入不一致。请核对原始设置，重新计算。'),{
    code:'comparisonInput',english:'Calculation settings differ from the shared input. Check the original settings and run the calculation again.'
  });
}
function checkControls(shared,s){
  const expected=shared.settings,actual=controls(s);
  if(!expected.dataDigest&&Object.hasOwn(actual,'dataDigest')&&externalData(expected.mode)){
    // Older comparisons did not store a reference digest in shared/input.
    // The individual results must still agree on the data and held-out id.
    if(!/^[0-9a-f]{64}$/.test(actual.dataDigest))controlsMismatch();
    delete actual.dataDigest;
    if(expected.mode==='referenceRegions'){
      if(!!actual.heldGroupId!==!!expected.holdoutGroup)controlsMismatch();
      delete actual.heldGroupId;
      actual.holdoutGroup=expected.holdoutGroup;
    }
  }
  if(!same(expected,actual))controlsMismatch();
}
export function sharedFrame(f){
  const clean=calculatorFrame(f);
  for(const [i,a] of clean.atoms.entries()){
    const mask=f.atoms[i].movable;
    if(Array.isArray(mask)&&mask.length===3)a.movable=mask.map(Boolean);
  }
  return clean;
}
function velocityConflict(){
  fail('任务初速度与所选结构不一致。请重新选择结构并检查单位和去质心设置。',
    'Starting velocities differ from the selected structure. Reselect the structure and check the units and drift setting.');
}
// Basic MD and protocols apply drift removal inside their integrator.
// Ensemble MD receives an already prepared payload. Check that representation
// explicitly, before any member is registered or written to the job journal.
export function checkedVelocityStart(frame,s,{journal=false,shared}={}){
  if(s.start!=='velocities')return null;
  const ensemble=s.mode==='ensembleRun'||s.mode==='trajectoryWatch';
  const supplied=s.payload?.frame;
  if(!supplied||!completeVelocities(supplied)||
     (!ensemble&&supplied.velocityUnit!=='angstrom/fs')||
     (ensemble&&supplied.velocityUnit!=null&&supplied.velocityUnit!=='angstrom/fs')||
     !sameGeometry(calculatorFrame(frame),calculatorFrame(supplied)))velocityConflict();

  // Older job journals retained the integrator payload but only the input
  // geometry. Keep that distinction on retry. A drift-corrected payload
  // cannot be promoted to a record of the user's original velocities.
  const legacy=journal&&!frame.velocityUnit&&!hasFrameVelocities(frame);
  const source=legacy?null:velocityFrame(frame);
  if(source)needVelocities(source);
  let raw=source;
  if(shared){
    const v=shared.velocities;
    if(shared.settings.start!==s.start||Boolean(shared.settings.removeDrift)!==Boolean(s.removeDrift)||
        !sameGeometry(shared.frames[0],sharedFrame(frame))||!Array.isArray(v)||v.length!==frame.atoms.length||
        source&&!source.atoms.every((a,i)=>equalArray(a.velocity,v[i])))velocityConflict();
    if(legacy)raw={...frame,velocityUnit:'angstrom/fs',atoms:frame.atoms.map((a,i)=>({...a,velocity:v[i]}))};
  }
  if(raw&&(!completeVelocities(raw)||raw.atoms.some(a=>Math.hypot(...a.velocity)>10)))velocityConflict();
  const expected=raw&&ensemble?ensembleVelocityFrame(raw,s.removeDrift===true):raw;
  if(expected?!expected.atoms.every((a,i)=>equalArray(a.velocity,supplied.atoms[i].velocity)):
      supplied.atoms.some(a=>Math.hypot(...a.velocity)>10))velocityConflict();
  return {source,prepared:expected??supplied};
}
export function prepareComparison(settings,frames,output){
  if(!Array.isArray(settings)||settings.length<2||settings.length>pendingLimit)
    fail('请选择 2 到 16 个势。','Select 2 to 16 models.');
  const first=settings[0],ids=new Set(),common=controls(first);
  const models=settings.map(s=>{
    if(!Object.hasOwn(potentials,s.model)||ids.has(s.model)||s.model==='both'||s.partner||
        !common.mode||!same(common,controls(s))||s.holdoutGroup!==first.holdoutGroup||
        externalData(common.mode)&&(typeof first.payload!=='string'||first.payload!==s.payload))
      fail('请选择不同的势，并保持任务、参数和初态一致。','Use distinct models and identical tasks, settings and initial conditions.');
    ids.add(s.model);
    const {id,name,version,digest:sha256,tag}=potentials[s.model];
    return {id,name,version,sha256,tag};
  });
  const shared={settings:common,frames:frames.map(sharedFrame),output:resultSettings(output??{level:'standard'})};
  if(first.start==='velocities'){
    for(const s of settings){
      const {source}=checkedVelocityStart(frames[0],s);
      shared.velocities??=source.atoms.map(a=>a.velocity.slice());
    }
  }
  // Never export a raw config_type label. Match the numbered group in the
  // result and record the digest of the same reference text for all members.
  if(first.mode==='referenceRegions'&&first.holdoutGroup)
    common.heldGroupId=selection(first).rows.find(r=>r.held).group;
  const group={id:crypto.randomUUID(),created:new Date().toISOString(),models,mode:first.mode};
  return {group,shared};
}
export function comparisonDataDigest(s){
  return resultDigest(new TextEncoder().encode(s.payload));
}

export function checkSharedLink(packet,digest){
  if(packet.settings.comparison?.inputDigest!==digest)controlsMismatch();
}
export function sharedDigest(shared){
  return resultDigest(new TextEncoder().encode(JSON.stringify(shared)));
}
const equalArray=(a,b)=>a!=null&&b!=null&&a.length===b.length&&a.every((n,i)=>n===b[i]);
export function sameSites(f,g){
  return f.atoms.length===g.atoms.length&&f.atoms.every((a,i)=>a.element===g.atoms[i].element&&String(a.id)===String(g.atoms[i].id));
}
export function sameConditions(a,b){
  return (a.charge??0)===(b.charge??0)&&(a.multiplicity??1)===(b.multiplicity??1)&&equalArray(a.frame.pbc,b.frame.pbc);
}
export function sameGeometry(f,g){
  return sameSites(f,g)&&equalArray(f.origin,g.origin)&&equalArray(f.pbc,g.pbc)&&
    (f.cell==null?g.cell==null:g.cell?.length===3&&f.cell.every((v,i)=>equalArray(v,g.cell[i])))&&
    f.atoms.every((a,i)=>equalArray(a.position,g.atoms[i].position));
}
export function checkGroupFrames(shared,input){
  const {frame,initial,frames,settings}=input,expected=shared.frames,derived=settings.payload?.frames;
  // The selected structure and the first member of a batch must denote the
  // same start. Compare fixed axes as well as coordinates. Raw velocities
  // have their own checks before the trajectory integrator is prepared.
  if(!expected?.length||!same(expected[0],sharedFrame(frame))||
      initial&&!same(expected[0],initial)||!same(expected,frames??[expected[0]])||
      derived&&(!Array.isArray(derived)||derived.length!==expected.length||
        !derived.every((f,i)=>sameGeometry(expected[i],f))))
    fail('结构或原子约束与共同输入不一致。请按原顺序重新选择结构。',
      'Structures or atomic constraints differ from the shared input. Select the original structures in order.');
}
export async function checkGroupRetry(group,shared,input,sibling){
  const {settings:s,parents,output}=input,m=group.models[group.index],installed=potentials[s.model];
  if(!m||!installed||m.id!==s.model||m.sha256!==installed.digest||m.version!==installed.version||m.tag!==installed.tag)
    fail('模型版本与分组不一致。请选择原版本或新建任务。','The model revision differs from the group. Select the original version or start a new job.');
  if(!shared||group.mode!==s.mode||sibling&&!same(shared,sibling))controlsMismatch();
  checkGroupFrames(shared,input);
  const actual=controls({...s,parents}),expected=shared.settings;
  if(externalData(s.mode)){
    if(typeof s.payload!=='string')controlsMismatch();
    if(expected.dataDigest){
      actual.dataDigest=await comparisonDataDigest(s);
      if(s.mode==='referenceRegions'&&s.holdoutGroup)
        actual.heldGroupId=selection(s).rows.find(r=>r.held).group;
    }else if(s.mode==='referenceRegions')actual.holdoutGroup=s.holdoutGroup;
  }
  if(!same(expected,actual)||!same(shared.output,resultSettings(output??{level:'standard'})))controlsMismatch();
  if(s.mode==='variableCellPath'){
    // Endpoints are pre-mapped to the initial cell. Rebuild that mapping
    // from the verified endpoints instead of trusting a stale cached path.
    const path=await import('./potential-transport-path.mjs');
    const mapped=path.settings(input.frame,{...s,task:s.mode},{frames:input.frames});
    if(!same(s.payload,mapped.payload))controlsMismatch();
  }
}
export function checkMember(group,shared,index,p){
  const m=group.models[index],v=p?.models?.[0];
  const link=p?.settings?.comparison;
  if(!m||!v||link?.groupId!==group.id||link?.index!==index||p.models.length!==1||m.id!==v.id||m.sha256!==v.sha256||m.version!==v.version||
      (p.settings.model!=null&&p.settings.model!==m.id)||
      m.tag!==v.tag||!same(p.settings.parents,shared.settings.parents)||p.settings.mode!==group.mode||!sameGeometry(shared.frames[0],p.initial))
    fail('分组与单势结果的版本、任务或起点不一致。','Model revision, task or starting geometry does not match the group.');
  const raw=p.tables?.input_velocities?.rows;
  // An older v1 member may lack the raw table. It cannot attest the imported
  // values, but still has a separate step-zero trajectory to inspect.
  if((shared.settings.start==='velocities'||p.settings.start==='velocities'||raw)&&(
    p.settings.start!==shared.settings.start||Boolean(p.settings.removeDrift)!==Boolean(shared.settings.removeDrift)||
    !Array.isArray(shared.velocities)||raw&&(
      raw.length!==shared.velocities.length||!raw.every(([site,...v],i)=>site===i+1&&equalArray(v,shared.velocities[i])))))
    velocityConflict();
  checkControls(shared,p.settings);
}
function startVelocities(members){
  // Only label velocities as shared if all available time-zero frames agree.
  const first=members[0]?.rows[0];
  if(!first||first.step!==0||first.timeFs!==0||!completeVelocities(first.frame))return {};
  const velocities=first.frame.atoms.map(a=>a.velocity);
  const matches=members.every(p=>{
    const r=p.rows[0];
    return r.step===0&&r.timeFs===0&&sameGeometry(first.frame,r.frame)&&completeVelocities(r.frame)&&
      r.frame.atoms.every((a,i)=>equalArray(a.velocity,velocities[i]));
  });
  return matches?{initialVelocities:velocities}:{velocityMismatch:true};
}
export function maxForce(r){
  let result=0;
  for(const v of r.forces)result=Math.max(result,Math.hypot(...v));
  return result;
}
// Per-atom vector RMS. The reference is always the first selected model.
// Do not compare forces after structures have followed different trajectories.
export function forceRms(r,reference){
  if(!reference||!sameConditions(r,reference)||!sameGeometry(r.frame,reference.frame))return null;
  let sum=0;
  for(const [i,v] of r.forces.entries())for(let k=0;k<3;k++)sum+=(v[k]-reference.forces[i][k])**2;
  return Math.sqrt(sum/r.forces.length);
}

export function summarizeComparison(batch){
  const {group,shared,entries}=batch;
  const reference=entries[0]?.state==='done'?entries[0].packet?.rows[0]:null;
  const firstInput=entries.find(e=>e.state==='done'&&e.packet)?.packet.settings;
  const rows=entries.map(({state,packet:p},index)=>{
    const model=group.models[index];
    const info={index,state,model};
    if(state!=='done'||!p)return info;
    checkMember(group,shared,index,p);
    if(externalData(group.mode)&&(p.settings.dataDigest!==firstInput.dataDigest||
        p.settings.heldGroupId!==firstInput.heldGroupId))controlsMismatch();
    const first=p.rows[0],last=p.rows.at(-1),n=last.frame.atoms.length;
    const one=p.segments.length===1,changed=one&&p.rows.length>1&&sameSites(first.frame,last.frame)&&sameConditions(first,last);
    const instant=finite(last.timeFs);
    return {...info,frames:p.rows.length,segments:p.segments.length,status:one?p.segments[0].status:null,
      initialForceRms:forceRms(first,reference),firstMaxForce:maxForce(first),lastMaxForce:maxForce(last),
      energyPerAtom:last.energy/n,deltaPerAtom:changed?(last.energy-first.energy)/n:null,
      pressure:instant?last.instantPressure:last.pressure,temperature:last.temperature,timeFs:last.timeFs,
      volumePerAtom:finite(last.volume)?last.volume/n:null};
  });
  const available=entries.flatMap(e=>e.state==='done'&&e.packet?[e.packet]:[]);
  return {rows,...startVelocities(available)};
}
