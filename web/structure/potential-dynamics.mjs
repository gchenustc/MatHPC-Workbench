import {calculatorFrame,checkModel} from './energy-calculator.mjs';
import {checkEvolutionFrame,evolutionSettings,runEvolution,inputVelocities,targetAt} from './energy-evolution.mjs';
import {baseSettings,choice,fail,number} from './potential-study.mjs';
import {coordinateTransform} from './geometry-edit.mjs';
import {dot,sub} from './periodic-distance.mjs';

// Stored MD frames keep their site order and boundary conditions. A volume
// proposal scales all lattice vectors together, including in tilted cells.
export function sameDynamicsLayout(base,f){
  return f.atoms.length===base.atoms.length&&f.pbc.every((v,i)=>v===base.pbc[i])&&
    f.atoms.every((a,i)=>a.id===base.atoms[i].id&&a.element===base.atoms[i].element);
}
export function matchesDynamicsCell(base,cell,scale=1){
  if(base==null)return cell==null;
  return base.every((row,i)=>row.every((v,k)=>Math.abs(v*scale-cell?.[i]?.[k])<=1e-10+1e-12*Math.abs(v*scale)));
}
// Initial kinetic temperature and measured pressure are valid in NVE. Bath
// targets and barostat trials are evidence of a different ensemble.
export function uncoupledDynamics(s,rows){
  return s.tauFs==null&&s.endTemperature==null&&s.pressureGPa==null&&s.endPressure==null&&
    s.thermostat==null&&s.barostat==null&&s.barostatInterval==null&&s.volumeStep==null&&
    rows.every(r=>r.targetTemperature==null&&r.targetPressure==null&&r.volumeMove==null);
}

export const protocols={
  ramp:['dynamics','升温或降温','Heat or cool','线性改变热浴温度，跟踪实际温度。','Ramp the bath temperature and track the measured temperature.'],
  anneal:['dynamics','退火','Anneal','升温、保温，再缓慢降温。全程沿用上一段速度。','Heat, hold and cool with continuous velocities.'],
  load:['dynamics','动态加压或卸压','Dynamic pressure ramp','NPT 下线性改变目标压力。','Ramp the target pressure during NPT dynamics.'],
  quench:['dynamics','熔化与淬火初筛','Melt and quench screen','升温、保温、快冷，记录均方位移。短程轨迹不能确认熔点。','Heat, hold, quench and track displacement. Short trajectories cannot establish a melting point.'],
  protocol:['dynamics','多阶段动力学','Multi-stage dynamics','自定每一段系综和温压。只在第一段分配初始速度。','Customize the stages. Velocities are initialized once.']
};
function plan(v){
  const {task,temperature=300,steps=25,peakTemperature=1500,endTemperature=600,startPressure=0,endPressure=10,holdSteps=25,coolSteps=25}=v;
  if(task==='protocol')return v.stages;
  const ensemble=task==='load'?'npt':choice(v.ensemble??'nvt',['nvt','npt']);
  const pressure=v.pressureGPa??0;
  const thermal=(steps,temperature,endTemperature)=>({ensemble,steps,temperature,endTemperature,
    ...(ensemble==='npt'?{startPressure:pressure,endPressure:pressure}:{})});
  if(task==='ramp')return [thermal(steps,temperature,endTemperature)];
  if(task==='load')return [{...thermal(steps,temperature,temperature),startPressure,endPressure}];
  if(peakTemperature<=Math.max(temperature,endTemperature))fail('峰值温度须高于两端温度。','The peak temperature must exceed both endpoints.');
  return [thermal(steps,temperature,peakTemperature),thermal(holdSteps,peakTemperature,peakTemperature),
    thermal(coolSteps,peakTemperature,endTemperature)];
}
// Share numeric schedule checks with the preview. Frame and model checks
// remain mandatory at launch, even when the schedule was previewed earlier.
function normalizeProtocol(v,base,check){
  const stages=plan(v);
  if(!Array.isArray(stages)||stages.length<(v.task==='protocol'?2:1)||stages.length>12)
    fail('请设置 2 至 12 个阶段。','Define 2 to 12 stages.');
  let total=0;
  function stageSettings(row,i){
    if(!row||typeof row!=='object')fail('请填写阶段设置。','Fill in the stage settings.');
    const mode=choice(row.ensemble,['nve','nvt','npt']);
    const temperature=mode==='nve'?(i||v.start==='velocities'?0:
      number(v.initialK??row.temperature,0,5000,'初速温度','Initial velocity temperature')):
      number(row.temperature,.001,5000,'起始目标温度','Initial bath target');
    const steps=number(row.steps,1,500,'阶段步数','Stage steps',true);
    const pressureGPa=mode==='npt'?number(row.startPressure,-1000,1000,'起始压力','Initial pressure'):undefined;
    const controls=evolutionSettings({...base,mode,steps,temperature,dt:v.dt??.5,seed:v.seed??1,tauFs:row.tauFs??v.tauFs??100,
      pressureGPa,barostatInterval:row.barostatInterval??v.barostatInterval??Math.min(5,steps),volumeStep:row.volumeStep??v.volumeStep??1});
    check?.(controls);
    const stage={mode,steps,temperature};
    if(mode!=='nve'){
      stage.tauFs=controls.tauFs;
      stage.endTemperature=number(row.endTemperature,.001,5000,'目标温度','Target temperature');
    }
    if(mode==='npt')Object.assign(stage,{barostatInterval:controls.barostatInterval,volumeStep:controls.volumeStep,
      pressureGPa,
      endPressure:number(row.endPressure,-1000,1000,'终点压力','Final pressure')});
    total+=steps;
    return stage;
  }
  const normalized=stages.map((row,i)=>{
    try{return stageSettings(row,i);}
    catch(error){
      if(v.task==='protocol'){
        const message=error.english??error.message;
        error.english='Stage '+(i+1)+' · '+message;
        error.message='第 '+(i+1)+' 段 · '+error.message;
      }
      throw error;
    }
  });
  const output={stages:normalized,dt:v.dt??.5,seed:v.seed??1,steps:total};
  if(v.start!=='velocities'&&v.initialK!==undefined)
    output.initialK=number(v.initialK,0,5000,'初速温度','Initial velocity temperature');
  return output;
}
// Only templates create links. Imported plans keep the exact independent
// values supplied by the file, even when consecutive endpoints coincide.
export function editableStages(v){
  choice(v.task,['anneal','quench']);
  const {stages}=normalizeProtocol(v);
  return stages.map((s,i)=>({
    ensemble:s.mode,steps:s.steps,temperature:s.temperature,endTemperature:s.endTemperature,
    startPressure:s.pressureGPa??0,endPressure:s.endPressure??0,
    linkT:i>0,holdT:s.temperature===s.endTemperature,
    linkP:i>0,holdP:s.mode==='npt'&&s.pressureGPa===s.endPressure
  }));
}
export function protocolSettings(frame,v){
  const s=baseSettings(frame,v),f=calculatorFrame(frame);
  Object.assign(s,normalizeProtocol(v,s,controls=>{
    checkModel(f,s.model,controls);checkEvolutionFrame(frame,controls);
  }));
  checkEvolutionFrame(frame,s);
  if(v.start==='velocities'){
    inputVelocities(frame,v);
    Object.assign(s,{start:'velocities',removeDrift:v.removeDrift===true,payload:{frame:v.payload?.frame??frame}});
  }
  return s;
}
export function mdControls(v,base){
  const controls=['steps','dt','temperature','endTemperature','seed','tauFs','pressureGPa','endPressure','barostatInterval','volumeStep'];
  const input=Object.fromEntries(controls.filter(k=>v[k]!==undefined).map(k=>[k,v[k]]));
  const mode=choice(v.ensemble??'nve',['nve','nvt','npt']);
  if(v.start!=='velocities'&&v.initialK!==undefined)input[mode==='nve'?'temperature':'initialK']=v.initialK;
  if(mode==='nve'&&v.start==='velocities')input.temperature=0;
  return evolutionSettings({...base,mode,...input});
}

// Ranges are integration steps, excluding the shared start frame. Time
// boundaries use the global step to match record() even for fractional dt.
export function dynamicsPlan(v){
  let schedule;
  if(v.task==='md'){
    const p=mdControls(v);
    schedule={dt:p.dt,steps:p.steps,stages:[{...p,endTemperature:p.endTemperature??p.temperature,endPressure:p.endPressure??p.pressureGPa}]};
  }else{
    choice(v.task,Object.keys(protocols));
    schedule=normalizeProtocol(v);
  }
  const {dt,steps}=schedule;
  let offset=0;
  const stages=schedule.stages.map((p,i)=>{
    const firstStep=offset+1,startFs=offset*dt;
    const trials=p.mode==='npt'?Math.floor(p.steps/p.barostatInterval):0;
    const last=trials?trials*p.barostatInterval:null;
    const trial=last===null?null:{step:offset+last,localStep:last,...targetAt(p,last)};
    offset+=p.steps;
    return {stage:i+1,mode:p.mode,steps:p.steps,firstStep,lastStep:offset,startFs,endFs:offset*dt,durationFs:p.steps*dt,
      start:i?'previous':v.start==='velocities'?'velocities':'fresh',
      bath:p.mode==='nve'?null:[p.temperature,p.endTemperature],
      pressure:p.mode==='npt'?[p.pressureGPa,p.endPressure]:null,
      trials,lastTrial:trial,missesEndPressure:!!trial&&last!==p.steps&&p.pressureGPa!==p.endPressure};
  });
  const first=schedule.stages[0];
  const drawK=v.start==='velocities'?null:schedule.initialK??first.initialK??first.temperature;
  return {steps,dt,durationFs:steps*dt,drawK,stages};
}
export function temperatureSchedule(s){
  const result=[];
  s.stages.forEach((p,i)=>{
    for(let step=i?1:0;step<=p.steps;step++){
      result.push({...p,dt:s.dt,stage:i+1,localStep:step,...targetAt(p,step)});
    }
  });
  return result;
}
export function meanDisplacement(first,f){
  const transform=first.pbc.every(Boolean)?coordinateTransform(f.cell,f.origin):null;
  const ref=transform&&coordinateTransform(first.cell,first.origin);
  return f.atoms.reduce((acc,a,i)=>{
    const p=transform?ref.toCartesian(transform.toFractional(a.position)):a.position;
    const d=sub(p,first.atoms[i].position);
    return acc+dot(d,d);
  },0)/f.atoms.length;
}
export async function runProtocol(frame,s,options={}){
  const schedule=temperatureSchedule(s);
  // One integrator state for the entire protocol, including the hidden random
  // stream. Transitions never rescale the previous velocities to the new bath.
  const init={...s,...s.stages[0]};
  const {predictions,series}=await runEvolution(frame,init,{...options,schedule});
  const stages={columns:['frame','stage','first_step','last_step','time_fs','mean_K','mean_P_GPa','volume_acceptance'],rows:[]};
  const displacement={columns:['frame','time_fs','MSD_A2','stage','bath_K','pressure_GPa'],rows:[]};
  const start=predictions[0].frame;
  series.forEach((p,i)=>displacement.rows.push([i,p.timeFs,meanDisplacement(start,predictions[i].frame),p.stage,p.targetTemperature,p.targetPressure]));
  for(let i=0;i<s.stages.length;i++){
    const points=series.filter(p=>p.stage===i+1&&p.step>0),last=points.at(-1);
    const moves=points.filter(p=>p.volumeMove);
    const mean=key=>points.every(p=>Number.isFinite(p[key]))?points.reduce((sum,p)=>sum+p[key],0)/points.length:null;
    stages.rows.push([last.step,i+1,points[0].step,last.step,last.timeFs,mean('temperature'),mean('instantPressure'),
      moves.length?moves.filter(p=>p.volumeMove>0).length/moves.length:null]);
  }
  const {payload,...settings}=s;
  return {settings,series:[predictions],summaries:[{points:series,status:'completed'}],tables:{stages,displacement}};
}
