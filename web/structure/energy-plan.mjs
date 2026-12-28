import {calculate,calculatorFrame,checkModel,modelOptions,energyTable,potentials,pressureFactor} from './energy-calculator.mjs';
import {evolutionSettings,isEvolution,runEvolution} from './energy-evolution.mjs';
import {supported} from './nep89.mjs';

// These are reusable trial inputs, not claims about the stable phase or
// pressure reached by a material. The actual pressure is always calculated.
const defaults={model:'nep89',mode:'single',minPercent:90,maxPercent:110,steps:9,externalGPa:0};
const preset=values=>Object.freeze({...defaults,...values});
export const presets=Object.freeze({
  quick:preset({}),bulk:preset({model:'mattersim'}),compare:preset({model:'both'}),
  volume:preset({mode:'scan'}),pressure:preset({mode:'scan',model:'mattersim',
    minPercent:60,maxPercent:100,steps:9,externalGPa:100}),
  extreme:preset({mode:'scan',model:'mattersim',minPercent:40,maxPercent:100,steps:13,externalGPa:500})
});
export const calculatorElements=supported.join(' ');
const format='MatHPC-Energy-1';
const evolutionFormat='MatHPC-Evolution-1';
const valid=(value,min,max)=>Number.isFinite(value)&&value>=min&&value<=max;
function check(ok,message,english){
  if(!ok)throw Object.assign(Error(message),{english});
}

export function modelIds({model,firstModel='nep89',secondModel='mattersim'}){
  return model==='both'?[firstModel,secondModel]:[model];
}
export function settings(input){
  const {model,mode,minPercent:lo,maxPercent:hi,steps,externalGPa:p}=input??{};
  const ids=modelIds(input??{}),params={};
  for(const id of ids)Object.assign(params,modelOptions(id,input));
  if(ids.length===2){
    check(ids[0]!==ids[1],'请选择两个不同的势函数版本。','Choose two different potential versions.');
    check(!!potentials[ids[0]].molecular===!!potentials[ids[1]].molecular,
      '请比较采用相同电荷和自旋条件的势函数。','Compare models using the same charge and spin inputs.');
    if(Object.hasOwn(input,'firstModel')||Object.hasOwn(input,'secondModel')){
      params.firstModel=ids[0];params.secondModel=ids[1];
    }
  }
  check(mode==='single'||mode==='scan','请选择单点或体积扫描。','Choose a single point or volume scan.');
  check(valid(p,-1000,1000),'外压须为 −1000 至 1000 GPa 之间的有限数值。','Enter an external pressure from −1000 to 1000 GPa.');
  // Always validate the entire saved profile, including inactive fields.
  check(valid(lo,10,300)&&valid(hi,10,300)&&lo<hi,
    '体积范围须在 10% 到 300% 之间，起点小于终点。','Volume limits must increase and lie between 10% and 300%.');
  check(Number.isInteger(steps)&&valid(steps,3,31),'扫描点数须为 3 到 31 的整数。','Use an integer from 3 to 31 for the number of samples.');
  check((hi-lo)/(steps-1)>=0.00001,'相邻体积点至少相差 0.00001 个百分点。','Separate volume points by at least 0.00001 percentage points.');
  return {model,mode,minPercent:lo,maxPercent:hi,steps,externalGPa:p,...params};
}
function boundary(pbc){
  check(Array.isArray(pbc)&&pbc.length===3&&[0,1,2].every(i=>typeof pbc[i]==='boolean'),
    '请确认三个方向的周期边界。','Confirm the three periodic flags.');
  return pbc.slice();
}
export function saveSettings(input,pbc){
  if(isEvolution(input?.mode))return JSON.stringify({format:evolutionFormat,...evolutionSettings(input),pbc:boundary(pbc)},null,2)+'\n';
  return JSON.stringify({format,...settings(input),pbc:boundary(pbc)},null,2)+'\n';
}
export function readSettings(text){
  let input;
  if(typeof text==='string'&&text.length<16384)try{input=JSON.parse(text.replace(/^\uFEFF/,''));}catch{}
  if(input?.format===evolutionFormat){
    const normalized=evolutionSettings(input),fields=Object.keys(normalized);
    check(fields.every(k=>Object.hasOwn(input,k))&&Object.keys(input).length===fields.length+2,
      '请选择完整的计算器优化或动力学参数文件。','Choose a complete relaxation or dynamics profile exported by this calculator.');
    return {...normalized,pbc:boundary(input.pbc)};
  }
  const normalized=input?.format===format&&settings(input);
  check(normalized&&Object.keys(normalized).every(k=>Object.hasOwn(input,k))&&Object.keys(input).length===Object.keys(normalized).length+2,
    '请选择由计算器导出的参数 JSON，仅接受计算设置。','Choose a parameter JSON exported by this calculator. Only calculation settings are accepted.');
  return {...normalized,pbc:boundary(input.pbc)};
}
export function volumeFrame(f,percent){
  check(f.cell&&f.pbc.every(Boolean),'体积扫描需要三轴周期晶胞。','Volume scans require a 3D periodic cell.');
  check(valid(percent,10,300),'体积比例超出范围。','Volume fraction out of range.');
  if(percent===100)return f;
  const scale=Math.cbrt(percent/100);
  return {...f,cell:f.cell.map(row=>row.map(x=>scale*x)),atoms:f.atoms.map(a=>({...a,
    position:a.position.map((x,k)=>f.origin[k]+scale*(x-f.origin[k]))}))};
}
export function compareForces(a,b){
  check(a.forces.length===b.forces.length&&a.frame.atoms.every((atom,i)=>{
    const other=b.frame.atoms[i];
    return other&&atom.id===other.id&&atom.element===other.element&&atom.position.every((x,k)=>x===other.position[k]);
  })&&JSON.stringify([a.frame.cell,a.pbc])===JSON.stringify([b.frame.cell,b.pbc]),
    '仅同一构型可比较逐原子力。','Force comparison requires the same ordered geometry, cell and boundaries.');
  const norms=a.forces.map((force,i)=>Math.hypot(...force.map((x,k)=>x-b.forces[i][k])));
  const max=Math.max(...norms);
  return {rms:Math.sqrt(norms.reduce((s,x)=>s+x*x,0)/norms.length),max,index:norms.indexOf(max),norms,
    pressure:Number.isFinite(a.pressure)&&Number.isFinite(b.pressure)?Math.abs(a.pressure-b.pressure):null};
}

export function sampling(input){
  const cfg=settings(input);
  if(cfg.mode==='single')return [100];
  const {minPercent:lo,maxPercent:hi,steps}=cfg;
  return Array.from({length:steps},(_,i)=>i===steps-1?hi:lo+(hi-lo)*i/(steps-1));
}

// H is evaluated at the imposed *external* pressure. Internal pressure uses
// only the virial, with neither kinetic nor finite-temperature contributions.
export function describeSeries(series,externalGPa){
  const points=series.map(r=>({
    percent:r.percent,volume:r.volume,energy:r.energy,perAtom:r.meanEnergy,
    pressure:r.pressure,enthalpy:r.volume==null?null:r.energy+externalGPa*r.volume/pressureFactor,
    maxForce:r.maxForce,rmsForce:r.rmsForce,warnings:[...r.warnings]
  }));
  // Volumes increase from left to right. Flag a pressure rise on expansion,
  // without classifying a phase or discarding a physical or model instability.
  const rises=[];
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i],gain=b.pressure-a.pressure;
    if(b.volume>a.volume&&gain>1e-6+1e-10*Math.max(Math.abs(a.pressure),Math.abs(b.pressure))){
      rises.push({left:i-1,right:i,gain});
      for(const endpoint of [a,b])if(!endpoint.warnings.includes('pressure_rise'))endpoint.warnings.push('pressure_rise');
    }
  }
  if(points.length===1)return {points,best:0,edge:false,bracket:false,rises};
  const best=points.reduce((j,p,i)=>p.enthalpy<points[j].enthalpy?i:j,0);
  const bracket=points.some((p,i)=>i>0&&p.pressure<=externalGPa&&points[i-1].pressure>=externalGPa);
  return {points,best,edge:!best||best===points.length-1,bracket,rises};
}

export function checkWorkload(n,cfg){
  const samples=cfg.mode==='scan'?cfg.steps:1;
  check(n*samples*(cfg.model==='both'?2:1)<=90000,
    '本次计算累计超过 90,000 个位点，请减少采样点、模型或原子数。','Over 90,000 site evaluations. Reduce the point, model or atom count.');
}

export async function runCalculator(frame,input,{progress,boundary='frame',signal,evaluate}={}){
  if(isEvolution(input?.mode)){
    const {predictions,series,settings,status,extxyz,dat}=await runEvolution(frame,input,{progress,boundary,signal,evaluate});
    return {settings,samples:series.map(x=>x.step),series:[predictions],comparisons:[],
      summaries:[{points:series,rises:[]}],evolution:{status,extxyz,dat}};
  }
  const cfg=settings(input),geometry=calculatorFrame(frame,boundary);
  const {model,mode,externalGPa}=cfg,periodic=geometry.pbc.every(Boolean);
  check(periodic||mode==='single'&&externalGPa===0,
    '体积扫描和外压仅用于三轴周期模型。请先确认边界，或使用零外压单点。','Volume scans and external pressure require 3D periodicity. Check the boundaries or run a zero-pressure single point.');
  checkWorkload(geometry.atoms.length,cfg);
  const ids=modelIds(cfg),samples=sampling(cfg);
  for(const id of ids)checkModel(geometry,id,cfg);
  const series=ids.map(()=>[]),comparisons=[],count=samples.length*ids.length;
  let step=0;
  // Finish one series before loading another large checkpoint.
  for(let m=0;m<ids.length;m++){
    for(let i=0;i<samples.length;i++){
      const percent=samples[i],structure=mode==='single'?geometry:volumeFrame(geometry,percent);
      const id=ids[m],label=potentials[id].name;
      let result;
      try{
        result=await calculate(structure,{...cfg,model:id,progress:fraction=>progress?.({fraction:(step+fraction)/count,
          step:step+1,count,percent,label})});
      }catch(e){
        const prefix=label+' · '+Number(percent.toFixed(6))+'% · ';
        throw Object.assign(Error(prefix+e.message),{english:prefix+(e.english||e.message)});
      }
      result.percent=percent;
      series[m].push(result);
      step++;
    }
  }
  if(ids.length===2)series[0].forEach((r,i)=>comparisons.push(compareForces(r,series[1][i])));
  const maxGap=comparisons.length>1?comparisons.reduce((best,d,k)=>d.pressure>comparisons[best].pressure?k:best,0):null;
  return {settings:cfg,samples,series,comparisons,maxGap,summaries:series.map(v=>describeSeries(v,externalGPa))};
}

export function scanTable(run){
  const lines=['# input '+saveSettings(run.settings,run.series[0][0].pbc).trim().replace(/\s+/g,''),
    '# isotropic_volume_scan fixed_fractional_coordinates unrelaxed static_pressure compression_positive',
    '# H_eV = E_eV + external_GPa * V_A3 / '+pressureFactor+' ; compare energies only within one model',
    '# model\tV_over_V0_percent\tV_A3\tenergy_eV\teV_per_atom\tP_GPa\tH_eV\tFmax_eV_per_A\tFrms_eV_per_A\twarnings'];
  for(const [m,summary] of run.summaries.entries()){
    const tag=potentials[run.series[m][0].modelId].tag;
    for(const {left,right,gain} of summary.rises)lines.push(
      '# pressure_rise '+tag+' V_over_V0_percent '+run.samples[left]+' '+run.samples[right]+' increase_GPa '+gain);
    for(const p of summary.points)lines.push([tag,p.percent,p.volume,p.energy,p.perAtom,p.pressure,p.enthalpy,
      p.maxForce,p.rmsForce,p.warnings.join(',')||'-'].join('\t'));
  }
  if(run.comparisons.length){
    if(run.maxGap!=null)lines.push('# largest_abs_dP_GPa '+run.comparisons[run.maxGap].pressure+' V_over_V0_percent '+run.samples[run.maxGap]);
    lines.push('# two_model_difference\tV_over_V0_percent\tRMS_dF_eV_per_A\tmax_dF_eV_per_A\tmax_index\tabs_dP_GPa');
    run.comparisons.forEach((p,i)=>lines.push(['difference',run.samples[i],p.rms,p.max,p.index+1,p.pressure??'NA'].join('\t')));
  }
  return lines.join('\n')+'\n';
}
export function pointTable(run,m,i,ref){
  const r=run.series[m][i],settings=run.settings,summary=run.summaries[m].points[i],diff=run.comparisons[i];
  const head=['# input '+saveSettings(settings,r.pbc).trim().replace(/\s+/g,'')];
  if(run.evolution){
    head.push('# step '+summary.step);
    if(summary.timeFs!=null)head.push('# time_fs '+summary.timeFs,'# kinetic_energy_eV '+summary.kineticEnergy,
      '# total_energy_eV '+summary.totalEnergy,(settings.mode==='nve'?'# energy_drift_eV ':'# energy_change_eV ')+summary.energyDrift,
      '# instantaneous_temperature_K '+summary.temperature);
    if(summary.instantPressure!=null)head.push('# instantaneous_pressure_GPa '+summary.instantPressure);
    if(summary.targetTemperature!=null)head.push('# target_temperature_K '+summary.targetTemperature);
    if(summary.targetPressure!=null)head.push('# target_pressure_GPa '+summary.targetPressure);
    return head.join('\n')+'\n'+energyTable(r,ref);
  }
  head.push('# V_over_V0_percent '+r.percent);
  if(r.volume!=null)head.push('# external_pressure_GPa '+settings.externalGPa,'# static_enthalpy_eV '+summary.enthalpy);
  if(summary.warnings.includes('pressure_rise'))head.push('# pressure_rise adjacent pressure increases with volume');
  if(diff)head.push('# '+modelIds(settings).map(id=>potentials[id].tag).join('_vs_')+' rms_dF_eV_per_A '+diff.rms+' max_dF_eV_per_A '+diff.max+
    ' max_index '+(diff.index+1)+' abs_dP_GPa '+(diff.pressure??'NA'));
  return head.join('\n')+'\n'+energyTable(r,ref);
}
