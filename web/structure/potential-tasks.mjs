import {defectTasks,defectSettings} from './potential-defects.mjs';
import {vibrationTasks,vibrationSettings} from './potential-vibrations.mjs';
import {pathTasks,pathSettings} from './potential-paths.mjs';
import {mechanicalTasks,mechanicsSettings} from './potential-mechanics.mjs';
// One task definition drives the full workbench and contextual quick actions.
// Inactive fields are discarded, including numbers left unfinished in another task.
import {presets,settings as staticSettings,checkWorkload} from './energy-plan.mjs';
import {isEvolution} from './energy-evolution.mjs';
import {calculatorFrame,potentials} from './energy-calculator.mjs';
import {optimizerSettings} from './potential-optimization.mjs';
import {constrainedSettings} from './potential-rattle.mjs';
import {pressureSettings,pressureTasks} from './potential-pressure.mjs';
import {mdControls,protocolSettings,protocols} from './potential-dynamics.mjs';
import {researchTasks,methodSettings} from './potential-research.mjs';
import {needVelocities} from './potential-velocity.mjs';
import {referencePreflight} from './potential-reference-data.mjs';
import {firstMismatch,slotReason} from './potential-model-match.mjs';

export const groups=[
  ['energy','能量与优化','Energy & relaxation'],
  ['dynamics','分子动力学','Dynamics'],
  ['enhanced','增强采样与自由能','Enhanced sampling & free energy'],
  ['thermal','温度性质','Thermal properties'],
  ['alloy','合金与相变','Alloys & transitions'],
  ['transport','输运与局域结构','Transport & local structure'],
  ['evaluation','模型评估','Model evaluation'],
  ['electronic','电子性质','Electronic properties'],
  ['pressure','高压与相变','Pressure & phases'],
  ['vibration','声子与热力学','Phonons & thermal'],
  ['elastic','力学性质','Mechanics'],
  ['defect','缺陷与界面','Defects & surfaces'],
  ['path','反应与扩散','Reactions & diffusion']
];
export const tasks={
  single:['energy','单点能量与力','Single point','在原始几何上预测能量和力。','Evaluate energy and forces on fixed coordinates.'],
  relax:['energy','结构优化','Relaxation','逐步降低残余力，保留初始结构。','Reduce residual forces and retain the starting geometry.'],
  magnetic:['electronic','位点磁矩大小','Site magnetic moments','CHGNet 预测每个原子的磁矩大小。无自旋正负、能带、带隙或电子态密度。','CHGNet predicts moment magnitudes by site. Spin signs, bands, gaps and electronic DOS are unavailable.'],
  ...pressureTasks,
  scan:['pressure','体积扫描','Volume scan','保持分数坐标，比较各个体积的能量。','Keep fractional coordinates fixed while changing volume.'],
  md:['dynamics','分子动力学','Molecular dynamics','初速只分配一次。NVT 和 NPT 下，起止温度相同则保持目标不变，不同则逐步升降。NPT 压力同理。','Set velocities once. For NVT or NPT, equal temperatures keep a constant target. Different values give a linear ramp. NPT pressure works the same way.'],
  ...protocols,
  ...mechanicalTasks,
  ...pathTasks,
  ...vibrationTasks,
  ...defectTasks,
  ...researchTasks
};
export function fail(zh,en){throw Object.assign(Error(zh),{english:en});}
export function readTask(values,frame,extra={}){
  const {task,ensemble='nve',model,secondModel,charge,multiplicity}=values;
  const mode=task==='md'?ensemble:task;
  const both=values.compare&&['single','scan'].includes(mode);
  if(!Object.hasOwn(tasks,task)||task==='md'&&!['nve','nvt','npt'].includes(mode))fail('请选择计算任务。','Select a task.');
  if(Object.hasOwn(researchTasks,task)){
    const s=methodSettings(frame,values,extra);
    if(['modelSpread','modelCalibration','referenceRegions'].includes(task))(extra.referenceCheck??referencePreflight())(s);
    return s;
  }
  const f=calculatorFrame(frame);
  const frames=extra.frames?.length?extra.frames.map(x=>x===frame?f:calculatorFrame(x)):[f];
  const mismatch=firstMismatch({...values,mode},frames);
  if(mismatch)throw mismatch;
  const selected=both?{model:'both',firstModel:model,secondModel}:{model,...(potentials[model]?.molecular?{charge,multiplicity}:{})};
  if(mode==='magnetic')return {mode,model};
  if(mode==='relax')return optimizerSettings(frame,{...values,...selected});
  if(Object.hasOwn(pressureTasks,task))return pressureSettings(frame,{...values,bases:extra.bases},extra);
  const imported=values.start==='velocities'&&(task==='md'||Object.hasOwn(protocols,task));
  if(imported)needVelocities(frame);
  const initial=imported?{start:'velocities',removeDrift:values.removeDrift===true,payload:{frame}}:{};
  if(Object.hasOwn(protocols,task))return protocolSettings(frame,{...values,...initial});
  if(Object.hasOwn(mechanicalTasks,task))return mechanicsSettings(frame,values);
  if(Object.hasOwn(pathTasks,task))return pathSettings(frame,values,extra.frames);
  if(Object.hasOwn(vibrationTasks,task))return vibrationSettings(frame,values);
  if(Object.hasOwn(defectTasks,task))return defectSettings(frame,values,extra.frames);
  if(isEvolution(mode)){
    const s={...mdControls(values,selected),...initial};
    return constrainedSettings(frame,s,values);
  }
  const s=staticSettings({...presets.quick,...selected,mode,
    ...(mode==='scan'?{minPercent:values.minPercent,maxPercent:values.maxPercent,steps:values.points,externalGPa:values.externalGPa}:{})});
  checkWorkload(f.atoms.length,s);
  if(mode==='scan'&&values.eos&&values.eos!=='off'){
    if(!['birch','vinet'].includes(values.eos)||s.steps<4)fail('拟合状态方程至少需要 4 个采样点。','An EOS fit needs at least four samples.');
    s.eos=values.eos;
  }
  return s;
}
// A model picker sees an immutable snapshot of the form. Reuse checks across
// search terms and catalog redraws, but never across successive dialog opens.
// A strict match must also pass task-specific checks (including derived cells
// and sampled reference frames) without changing any of the other controls.
export function taskModelReview(values,extra,key='model'){
  const frames=extra.frames??[],simple=new Map(),strict=new Map();
  const context={...extra,referenceCheck:extra.referenceCheck??referencePreflight()};
  return (id,full=false)=>{
    if(!simple.has(id))simple.set(id,slotReason(values,frames,key,id));
    if(!full||!frames.length||simple.get(id))return simple.get(id);
    if(!strict.has(id)){
      try{
        readTask({...values,[key]:id},frames[0],context);
        strict.set(id,null);
      }catch(e){strict.set(id,e);}
    }
    return strict.get(id);
  };
}
export const taskText=(key,english)=>tasks[['nve','nvt','npt'].includes(key)?'md':key]?.[english?2:1]??key;
