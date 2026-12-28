// Compatibility is a local input check. It never opens a checkpoint or starts
// a model. Keep it separate from training-scope guidance and installation.
import {calculatorAxes,calculatorFrame,checkModel,modelOptions,potentials} from './energy-calculator.mjs';
import {sourceFor} from './potential-sources.mjs';
import {defectTasks} from './potential-defects.mjs';

export const committee=v=>['modelSpread','modelCalibration','phaseBracket','endpointCheck','trajectoryWatch'].includes(v.task??v.mode);
const pair=v=>v.compare&&['single','scan'].includes(v.task??v.mode);
const slotTitle={
  model:['主势','Primary model'],secondModel:['对照势','Comparison model'],
  partner:['第二势','Second model'],third:['第三势','Third model']
};
export const modelSlotName=(key,english)=>slotTitle[key][english?1:0];
export function modelSlots(v){
  if(committee(v))return ['model','partner',...(v.third&&v.third!=='none'?['third']:[])];
  return pair(v)?['model','secondModel']:['model'];
}
function problem(message,english,code='model'){
  return Object.assign(Error(message),{english,code});
}
function blocked(error,key,row=0,withSlot=false){
  const prefix=en=>(withSlot?modelSlotName(key,en)+' · ':'')+(row?(en?'Structure '+row:'结构 '+row)+' · ':'');
  return Object.assign(problem(prefix(false)+error.message,prefix(true)+(error.english||error.message),error.code),
    {modelKey:key,ordinal:row});
}
export function modelReason(id,frame,settings={}){
  if(typeof id!=='string'||!Object.hasOwn(potentials,id))
    return problem('此版本尚无本机计算内核。','No local runtime for this version.');
  const m=potentials[id],source=m.source??sourceFor(id);
  if(m.digest!==source.sha256||m.version!==source.version)
    return problem('模型版本与计算内核不符。','Checkpoint version and local runtime do not match.');
  const task=settings.mode??settings.task;
  if(task==='magnetic'&&!m.magneticMoments)
    return problem('此版本不提供位点磁矩，请选择 CHGNet。','Use CHGNet for site magnetic moments.');
  if((pair(settings)||committee(settings)||Object.hasOwn(defectTasks,task))&&m.molecular)
    return problem('该任务需要材料势。','This task requires a materials model.');
  if(['interstitial','adsorb','adsorb2d'].includes(task)&&frame&&frame.atoms.length>=m.maxAtoms)
    return problem('加入一个原子后超出模型的原子数限制。','One extra atom would exceed the model’s atom limit.');
  if(['substitution','interstitial','adsorb','adsorb2d'].includes(task)&&settings.element&&!m.elements.includes(settings.element))
    return problem('模型不支持新增元素 '+settings.element+'。','Model does not support the added element '+settings.element+'.');
  try{
    if(!frame){modelOptions(id,settings);return null;}
    checkModel(frame.pbc?.length===3?frame:calculatorFrame(frame),id,settings);
    return null;
  }catch(e){return e;}
}
// A replacement may change exactly one field. Never drop a second model,
// a molecular charge or spin input just to make another family fit.
export function slotReason(settings,frames,key,id=settings[key],ordinals){
  const keys=modelSlots(settings),several=keys.length>1;
  if(keys.some(k=>k!==key&&settings[k]===id))
    return blocked(problem('请选择不同的势函数版本。','Choose distinct potential versions.'),key,0,true);
  for(let i=0;i<Math.max(1,frames.length);i++){
    const error=modelReason(id,frames[i],settings);
    if(error)return blocked(error,key,ordinals?.[i]??(frames.length>1?i+1:0),several);
  }
  return null;
}
export function firstMismatch(settings,frames,ordinals){
  const keys=modelSlots(settings);
  // Point to the later duplicate rather than changing the first selection.
  for(let i=1;i<keys.length;i++)
    if(keys.slice(0,i).some(k=>settings[k]===settings[keys[i]]))return slotReason(settings,frames,keys[i]);
  for(const key of keys){
    const error=slotReason(settings,frames,key,settings[key],ordinals);
    if(error)return error;
  }
  return null;
}

// Explain the model's known limits even before a structure is chosen. These
// are input checks only. readTask still owns the complete run preflight.
const bulkTasks=new Set(['scan','pressure','cycle','phases','screen','load','npt','nph',
  'elastic','uniaxial','shear','gamma','phonons','qha','modeSoftening']);
export function modelScope(id,frames=[],v={},reason=null){
  const m=potentials[id],task=v.task??v.mode;
  const add=['interstitial','adsorb','adsorb2d'].includes(task);
  const elements=new Set(),selected=frames.length>0;
  let largest=0,largestIndex=0;
  for(const [i,f] of frames.entries()){
    if(f.atoms.length>largest){largest=f.atoms.length;largestIndex=i+1;}
    for(const a of f.atoms)elements.add(a.element);
  }
  if((add||task==='substitution')&&v.element)elements.add(v.element);
  const missing=[...elements].filter(e=>!m.elements.includes(e));
  const size=largest+Number(add),oversize=size>m.maxAtoms;
  const needsBulk=bulkTasks.has(task)||(['relax','search'].includes(task)&&!!v.cellMode&&v.cellMode!=='fixed')||
    (['md','ensembleRun','ramp','anneal','quench'].includes(task)&&['npt','nph'].includes(v.ensemble))||
    (task==='protocol'&&v.stages?.some(s=>s.ensemble==='npt'));
  const needsOpen=m.molecular||task==='molecular';
  const boundary=needsBulk?(needsOpen?'conflict':'bulk'):needsOpen?'open':'frame';
  const axes=new Set();
  let badBoundary=boundary==='conflict',badFrame=0,unknown=false;
  for(const [i,f] of frames.entries()){
    try{
      const pbc=calculatorAxes(f);
      axes.add(['a','b','c'].filter((_,j)=>pbc[j]).join(''));
      if(needsBulk&&!pbc.every(Boolean)||needsOpen&&pbc.some(Boolean)){
        badBoundary=true;badFrame||=i+1;
      }
    }catch{unknown=true;badFrame||=i+1;}
  }
  const staticIssue=modelReason(id,null,{...v,element:undefined});
  // One rejected species or an oversized frame cannot by itself prove
  // an incompatible method. Do not count the same rejection twice.
  const taskIssue=staticIssue??(!missing.length&&!oversize?reason:null);
  const taskFit=badBoundary||staticIssue?false:!selected||unknown||!task?null:
    taskIssue?false:reason?null:true;
  return {elements:[...elements],missing,elementFit:missing.length?false:selected||null,
    count:size,added:add,largestIndex,sizeFit:selected?!oversize:null,
    boundary,axes:[...axes],badBoundary,badFrame,unknown,taskFit,taskIssue};
}

// Never silently switch a draft to a different calculation after deletion.
// A disabled placeholder keeps the requested id visible until it is replaced.
export function syncCustomOptions(ui,select,preferred=select.value){
  const selected=select.value||preferred;
  for(const option of [...select.options])if(option.value.startsWith('local-'))option.remove();
  for(const m of Object.values(potentials))if(m.local)select.append(new ui.win.Option(m.name,m.id));
  if(selected?.startsWith('local-')&&!Object.hasOwn(potentials,selected)){
    const missing=new ui.win.Option(ui.tr('已移除 · ','Removed · ')+selected.slice(6,14),selected);
    missing.disabled=true;select.append(missing);
  }
  if(selected)select.value=selected;
}
