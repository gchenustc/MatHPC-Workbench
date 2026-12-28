import {linkedMdFields,mdField} from './potential-md-fields.mjs';
import {resultQuantities,resultValue} from './potential-curves.mjs';
import {matchesEnsembleTimeline} from './potential-ensemble-settings.mjs';
import {matchesStartingSites} from './potential-results.mjs';

const basic=new Set(['nve','nvt','npt']);
const protocols=new Set(['anneal','quench','load','ramp','protocol']);
const advanced=new Set(['ensembleRun','trajectoryWatch','seedReplicas']);
const targets=new Map([['targetTemperature','temperature'],['targetPressure','instantPressure']]);
// These curves refer to setpoints, stage aggregates or a sparse set of trials.
// Statistics use the underlying saved observations, never the proposal cadence.
const observedMetrics=new Map([
  ['barostat_trials.instant_GPa','instantPressure'],['barostat_trials.target_GPa','instantPressure'],
  ['displacement.pressure_GPa','instantPressure'],['displacement.bath_K','temperature'],
  ['stages.mean_P_GPa','instantPressure'],['stages.mean_K','temperature']
]);
const traceMetrics=new Map([
  ['temperature_K','temperature'],['pressure_GPa','instantPressure'],['volume_A3','volume'],
  ['kinetic_eV','kineticEnergy'],['total_eV','totalEnergy'],['enthalpy_eV','enthalpy'],
  ['running_K','temperature'],['running_GPa','instantPressure'],['running_A3','volume'],
  ['potential_eV_atom','perAtom'],['running_eV_atom','perAtom']
]);

export function hasDynamicsSeries(packet,segment){
  const mode=packet.settings.mode;
  // The other models in trajectoryWatch only re-evaluate static snapshots.
  return basic.has(mode)||protocols.has(mode)||advanced.has(mode)&&(mode!=='trajectoryWatch'||segment===0);
}

function measuredKey(opt,tr){
  if(observedMetrics.has(opt.metric))return observedMetrics.get(opt.metric);
  const column=opt.metric?.split('.')[1];
  if(column){
    const field=mdField(opt.table,column,tr);
    if(field)return field.observed??field.id;
    if(opt.table==='ensemble_trace'||opt.table==='replica_trace')return traceMetrics.get(column);
  }
  return targets.get(opt.key)??opt.key;
}
function changing(rows,field){
  const value=rows[0][field];
  return rows.some(r=>r[field]!==value);
}

export function matchesDynamicsStart(packet,seg){
  const first=packet.rows[seg.start];
  if(!first)return false;
  if(packet.settings.start==='resume')return matchesEnsembleTimeline(packet);
  return first.step===0&&first.timeFs===0&&(!packet.initial||matchesStartingSites(packet,first.frame));
}

export function dynamicsSections(packet,seg,tr){
  const s=packet.settings,isProtocol=protocols.has(s.mode),isAdvanced=advanced.has(s.mode);
  const start=seg.start,end=seg.start+seg.count,first=packet.rows[start],parts=[];
  const invalid=()=>{throw Error(tr('动力学的时间、原子顺序或阶段不一致。请核对原始结果包。',
    'Check time, atom order and stage boundaries in the original result.'));};
  if(!matchesDynamicsStart(packet,seg))invalid();
  const stages=isProtocol?s.stages:null;
  if(isProtocol&&(!Array.isArray(stages)||!stages.length||stages.length>12||
      stages.some(x=>!basic.has(x?.mode)||!Number.isSafeInteger(x.steps)||x.steps<1)))invalid();
  const ends=[];
  for(const stage of stages??[])ends.push((ends.at(-1)??0)+stage.steps);
  if(isAdvanced&&(!Number.isSafeInteger(s.equilibration)||s.equilibration<0||
      !['nve','nvt','npt','nph'].includes(s.ensemble)))invalid();
  let prev;
  for(let i=start;i<end;i++){
    const r=packet.rows[i];
    if(Number.isFinite(s.dt)&&Math.abs(r.timeFs-r.step*s.dt)>1e-9*Math.max(1,r.timeFs))invalid();
    if(r.segment!==seg.segment||r.modelId!==seg.modelId||r.index!==i||
        !Number.isSafeInteger(r.step)||r.step<0||!Number.isFinite(r.timeFs)||
        prev&&(!(r.timeFs>prev.timeFs)||r.step<=prev.step)||
        r.frame.atoms.length!==first.frame.atoms.length||
        r.frame.atoms.some((a,k)=>a.element!==first.frame.atoms[k].element||a.id!==first.frame.atoms[k].id))invalid();
    const stage=isProtocol?ends.findIndex(last=>r.step<=last)+1:
      isAdvanced?r.step===0?0:r.step<=s.equilibration?1:2:null;
    if(r.stage!==stage||isProtocol&&!stage)invalid();
    prev=r;
    // The initial state and a repeated checkpoint are not integrated samples.
    if(!r.step||i===start&&s.start==='resume')continue;
    const last=parts.at(-1);
    if(!last||last.stage!==stage){
      const control=stages?.[stage-1];
      const ensemble=(control?.mode??(isAdvanced?s.ensemble:s.mode)).toUpperCase();
      const kind=isAdvanced?(stage===1?tr('预平衡','Warm-up'):tr('生产段','Production')):
        isProtocol?tr('阶段 ','Stage ')+stage:'';
      parts.push({stage,control,title:[kind,ensemble].filter(Boolean).join(' · '),rows:[]});
    }
    parts.at(-1).rows.push(r);
  }
  for(const part of parts){
    const {rows,control}=part;
    part.driven=changing(rows,'targetTemperature')||changing(rows,'targetPressure')||
      !!control&&(control.mode!=='nve'&&control.temperature!==control.endTemperature||
        control.mode==='npt'&&control.pressureGPa!==control.endPressure);
    part.production=isAdvanced&&part.stage===2;
  }
  return parts;
}

// Resolve a single model and run. Each stage gets its own time axis, limits
// and source-frame map. Never concatenate saved frames from independent runs.
export function potentialMdStudy(packet,tables,index,opt,tr){
  const active=packet.rows[index],seg=packet.segments[active.segment],s=packet.settings;
  if(!hasDynamicsSeries(packet,active.segment))return null;
  const model=packet.models.find(m=>m.id===seg.modelId),first=packet.rows[seg.start];
  const parts=dynamicsSections(packet,seg,tr);
  if(!parts.length)throw Error(tr('只有起始帧，请多运行几步并保存至少 3 帧。',
    'Only the initial frame was saved. Run more steps and retain at least 3 samples.'));
  const seed=s.mode==='seedReplicas'?s.seedList?.[seg.segment]:s.seed;
  const run=[model.name,tr('运行段 ','Run ')+(seg.segment+1),
    Number.isSafeInteger(seed)?tr('种子 ','Seed ')+seed:''].filter(Boolean).join(' · ');
  const options=parts.map(({title,rows},i)=>[String(i),title+' · '+tr('步 ','Steps ')+rows[0].step+'–'+rows.at(-1).step]);
  const current=parts.findIndex(b=>b.stage===active.stage);
  const selected=current>=0?current:Math.max(0,parts.findIndex(b=>b.stage===2));
  const list=resultQuantities(packet,tr).filter(([id])=>!targets.has(id));
  list.splice(1,0,['perAtom',tr('每原子势能','Potential per atom'),'eV/atom']);
  const {fields,warnings}=linkedMdFields(packet,tables,opt,tr);
  if(opt.comparison?.segment===seg.segment){
    const {field,reference,values}=opt.comparison;
    fields.unshift({field:{...field,comparison:true,reference},get:r=>values.get(r.index)??NaN});
  }
  const requested=measuredKey(opt,tr);
  function select(key,previous){
    const {stage,rows,driven,title}=parts[Number(key)];
    const x=Float64Array.from(rows,r=>r.timeFs),steps=Float64Array.from(rows,r=>r.step);
    const archiveFrames=Int32Array.from(rows,r=>r.index),frames=Int32Array.from(archiveFrames,i=>i+1);
    const channels=[],values=new Map();
    for(const [id,label,unit] of list){
      const y=Float64Array.from(rows,r=>id==='perAtom'?r.energy/r.frame.atoms.length:resultValue(r,first,tables,id)??NaN);
      if(!y.some(Number.isFinite))continue;
      channels.push({id,label,unit,group:tr('常用','Common')});values.set(id,y);
    }
    for(const {field,get} of fields){
      const y=Float64Array.from(rows,get);
      if(!y.some(Number.isFinite))continue;
      channels.push(field);values.set(field.id,y);
    }
    const wanted=previous??requested;
    const initial=[wanted,'temperature','totalEnergy','energy'].find(id=>values.has(id));
    const notes=[tr('仅统计本阶段的已存帧，不含初始帧或续算起点。',
      'Saved samples in this stage only. Initial and restart frames are excluded.')];
    notes.push(...warnings);
    const trials=opt.table==='barostat_trials'&&requested==='instantPressure';
    const redirect=wanted!==initial?tr('本段没有对应的逐帧值，已改选其他物理量。','No matching observations in this stage. Another quantity is selected.'):
      trials&&initial===requested?tr('按本阶段全部已存样本统计瞬时压力，含未试探步。','Instantaneous pressure uses all saved samples in this stage, including steps without a volume trial.'):
      !previous&&(targets.has(opt.key)||observedMetrics.has(opt.metric)||opt.metric?.includes('.running_')||opt.metric?.includes('.external_P_'))?
        tr('已切换到逐帧实测量。','Showing per-frame observations.'):'';
    const source=run+' · '+title;
    const metadata=['model='+seg.modelId,'sha256='+model.sha256,'segment='+seg.segment,
      'seed='+(Number.isSafeInteger(seed)?seed:'unspecified'),
      'stage='+(stage??'none'),'mode='+s.mode,'driven='+Number(driven),
      'archive_frame=zero_based','source_frame=one_based','initial_excluded=1'].join(' ');
    const name='run'+(seg.segment+1)+(stage==null?'':'-stage'+stage);
    return {source,axis:{x,unit:'fs',basis:'file'},channels,initial,notes,driven,
      read:id=>{
        const c=channels.find(c=>c.id===id);
        const link=c.comparison?' quantity='+id+(c.reference!=null?' reference_archive_frame='+c.reference:''):
          c.table?' table='+c.table+' column='+c.column+(c.sign?' sign='+c.sign:''):' quantity='+id;
        return {...c,y:values.get(id),steps,frames,archiveFrames,metadata:metadata+link,
          note:id===initial&&redirect?[redirect,c.note].filter(Boolean).join(' '):c.note,
          fileSuffix:name+'-'+id.replace('.','-'),plotTitle:source};
      },
      frameAt:i=>archiveFrames[i],
      describe:i=>tr('帧 ','Frame ')+frames[i]+tr(' · 步 ',' · step ')+steps[i]};
  }
  return {...select(String(selected)),sections:parts.length>1?{options,selected:String(selected),select}:null};
}
