// Zwanzig, J. Chem. Phys. 22, 1420 (1954), doi:10.1063/1.1740409.
// https://docs.lammps.org/compute_fep.html
// Model and target energies refer to exactly the same stored configuration.
import {KB} from './potential-ensemble-bath.mjs';
import {budget,ensure,numericRows,retain,sameSites} from './potential-kinetics-common.mjs';

function bathTemperature(settings,stage){
  const {mode,temperature,ensemble,stages}=settings;
  if(mode==='nvt'||(mode==='ensembleRun'&&ensemble==='nvt'&&stage===2))return temperature;
  if(['protocol','anneal','quench','ramp'].includes(mode)){
    const part=stages?.[stage-1];
    if(part?.mode==='nvt'&&part.temperature===part.endTemperature)return part.temperature;
  }
  return null;
}

export function prepare(f,s,packet){
  ensure(s.verified,'请先核对快照、能量单位、基准和采样独立性。','Verify the snapshots, energy units, reference and sample independence.');
  const input=numericRows(s.targetRows,4,10000);
  ensure(input.length>=2,'请提供至少两行对应同一轨迹的单点数据。','Enter at least two matching snapshots from one trajectory.');
  const rows=[],delta=[],targets=[],geometries=new Set();
  const {mode,dt:timeStep}=packet.settings;
  const fixed=mode==='nvt'||mode==='ensembleRun';
  ensure(Number.isFinite(timeStep)&&timeStep>0&&packet.initial?.atoms?.length,
    '原结果缺少有效时间步或初始构型。','The source lacks a valid time step or initial structure.');
  let temperature,interval;
  for(const [i,[index,step,modelEnergy,target]] of input.entries()){
    const r=packet.rows[index];
    ensure(Number.isSafeInteger(index)&&index>=0&&r?.index===index&&r.step===step&&Number.isSafeInteger(step)&&step>=0&&
      Number.isFinite(r.timeFs)&&r.timeFs>=0&&Math.abs(r.timeFs-step*timeStep)<=1e-8*Math.max(1,r.timeFs)&&
      Number.isFinite(r.energy)&&Math.abs(r.energy-modelEnergy)<=1e-6,
      '请核对第 '+(i+1)+' 条的原帧索引、步号、时间和体系总势能。','Check the frame index, step, time and total model potential energy of entry '+(i+1)+'.');
    const first=rows[0]??r;
    if(!i)temperature=bathTemperature(packet.settings,r.stage);
    ensure(Number.isFinite(temperature)&&temperature>=.001&&temperature<=10000&&r.targetTemperature===temperature&&
      r.stage===first.stage&&r.segment===first.segment&&r.modelId===first.modelId&&
      r.modelId===packet.settings.model&&r.modelId===s.model&&
      r.charge===first.charge&&r.multiplicity===first.multiplicity&&sameSites(first.frame,r.frame)&&
      (i>0||sameSites(packet.initial,r.frame,fixed)),
      '只接受同一模型、同一段恒温 NVT 的等胞快照。系综任务请选生产段。','Use one fixed-cell, constant-temperature NVT segment with the same model. For ensemble runs use production frames.');
    if(i){
      const last=rows[i-1],dt=r.timeFs-last.timeFs,ds=step-last.step;
      interval??={dt,ds};
      ensure(index>last.index&&ds>0&&dt>0&&ds===interval.ds&&Math.abs(dt-interval.dt)<=1e-8*interval.dt,
        '帧索引须递增，步号和物理时间均须等间隔。','Use increasing frame indices with equally spaced steps and times.');
    }
    // Distinct frame numbers and velocities need not mean distinct positional
    // samples. An exact copy cannot count as a new independent single point.
    const key=JSON.stringify(r.frame.atoms.map(a=>a.position));
    ensure(!geometries.has(key),'第 '+(i+1)+' 条快照的坐标与前面重复。请选取独立构型。',
      'Entry '+(i+1)+' repeats an earlier geometry. Choose independent configurations.');
    geometries.add(key);
    rows.push(r);delta.push(target-r.energy);targets.push(target);
  }
  // Reserve room for observations, independent DAT tables and XYZ in the archive.
  budget(rows.length*(rows[0].frame.atoms.length+6)<=85000);
  return {rows,targets,delta,temperature};
}

const sum=xs=>xs.reduce((a,b)=>a+b,0);
export function execute({plan,api,s,packet,notes}){
  const {rows,delta,targets,temperature}=plan,n=rows.length,kT=KB*temperature;
  retain(api,packet,rows);
  const summary=api.table('fep_summary',['temperature_K','sample_count','effective_count','effective_fraction','largest_weight',
    'largest_block','eligible','correction_eV','correction_eV_atom','omit_shift_eV']);
  const samples=api.table('fep_samples',['frame','input_index','step','time_fs','model_eV','target_eV','delta_eV','weight_fraction','block']);
  const blocks=api.table('fep_blocks',['block','sample_count','weight_fraction','omit_correction_eV']);
  // Subtracting the smallest ΔU makes at least one weight exactly one. This
  // works also for a large shift of the target energy zero, of either sign.
  const low=Math.min(...delta),raw=delta.map(d=>Math.exp(-(d-low)/kT)),total=sum(raw);
  const weights=raw.map(x=>x/total),largest=Math.max(...weights);
  const effective=Math.min(n,1/sum(weights.map(w=>w*w))),nb=Math.min(n,s.blocks);
  const count=Array(nb).fill(0),mass=Array(nb).fill(0);
  for(const [i,r] of rows.entries()){
    const block=Math.floor(i*nb/n);
    count[block]++;mass[block]+=weights[i];
    samples.push([i,r.index,r.step,r.timeFs,r.energy,targets[i],delta[i],weights[i],block+1]);
  }
  const maxBlock=Math.min(1,Math.max(...mass));
  // A single time block carrying almost all weight invalidates a delete-
  // block comparison even if its individual samples pass all other tests.
  const ok=effective+1e-10>=s.minEffective&&effective/n+1e-12>=s.minFraction&&
    largest<=s.maxWeight+1e-12&&maxBlock<=.9+1e-12;
  const correction=ok?low-kT*Math.log(total/n):null;
  let sensitivity=0;
  for(let i=0;i<nb;i++){
    const omit=ok?low-kT*Math.log(total*(1-mass[i])/(n-count[i])):null;
    blocks.push([i+1,count[i],mass[i],omit]);
    if(ok)sensitivity=Math.max(sensitivity,Math.abs(omit-correction));
  }
  summary.push([temperature,n,effective,effective/n,largest,maxBlock,+ok,correction,
    ok?correction/rows[0].frame.atoms.length:null,ok?sensitivity:null]);
  notes.add('fep_one_way');
  if(!ok)notes.add('fep_overlap');
  if(nb!==s.blocks||n<2*nb)notes.add('fep_small_blocks');
}
