// Mode Grüneisen parameters from finite volume intervals, tracking the
// eigenvectors at a fixed fractional q. See https://phonopy.github.io/phonopy/gruneisen.html
import {atomicWeight} from './atomic-weights.mjs';
import {potentials} from './energy-calculator.mjs';
import {volumeFrame} from './energy-plan.mjs';
import {norm} from './periodic-distance.mjs';
import {checkBudget,fail,linspace,requireBulk} from './potential-study.mjs';
import {finiteDisplacements,validateForces} from './potential-phonons.mjs';
import {budget,check,ensure,numericRows,retain,sameSites} from './potential-kinetics-common.mjs';
import {projection,track} from './potential-kinetics-matching.mjs';

const close=(a,b)=>Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(a),Math.abs(b));
function validQha(ok){
  ensure(ok,'请使用含完整 Γ 点模态、振型和递增体积的单一准谐结果。','Use a single QHA result with complete Γ modes, eigenvectors and increasing volumes.');
}
function preflight(f,packet){
  const {rows,tables,settings,segments,initial}=packet,n=f.atoms.length,m=tables.modes,v=tables.vectors;
  const grid=tables.phonon_mesh,points=settings.mesh**3;
  validQha(settings.mode==='qha'&&segments?.length===1&&settings.points===rows.length&&rows.length>=3&&rows.length<=15&&
    sameSites(f,initial,false)&&Number.isFinite(settings.minPercent)&&Number.isFinite(settings.maxPercent)&&
    settings.minPercent>0&&settings.maxPercent>settings.minPercent&&
    Number.isInteger(settings.mesh)&&settings.mesh>=2&&settings.mesh<=10&&
    grid?.columns.join(' ')==='frame q_index mode frequency_THz qx qy qz'&&grid.rows.length===rows.length*points*3*n&&
    m?.columns.join(' ')==='frame mode frequency_THz wavenumber_cm_1 imaginary rigid'&&
    v?.columns.join(' ')==='frame mode atom dx dy dz'&&m.rows.length===rows.length*3*n&&v.rows.length===m.rows.length*n);
  const percentages=linspace(settings.minPercent,settings.maxPercent,rows.length);
  for(const [i,r] of rows.entries()){
    validQha(r.index===i&&r.modelId===settings.model&&r.segment===0&&sameSites(f,r.frame,false)&&
      Number.isFinite(r.volume)&&r.volume>0&&(!i||r.volume>rows[i-1].volume*(1+1e-9))&&
      Number.isFinite(r.percent)&&close(r.percent,percentages[i])&&close(r.volume/rows[0].volume,r.percent/rows[0].percent));
    const scale=Math.cbrt(r.percent/100);
    validQha(r.frame.cell.every((v,j)=>v.every((x,k)=>close(x,initial.cell[j][k]*scale)))&&
      r.frame.atoms.every((a,j)=>a.position.every((x,k)=>
        close(x-f.origin[k],(initial.atoms[j].position[k]-f.origin[k])*scale))));
    // QHA records the same Γ frequencies in the first mesh block and in
    // the eigenvector table. Require both to refer to the same volume.
    for(let j=0;j<3*n;j++){
      const [frame,index,mode,frequency,...q]=grid.rows[i*points*3*n+j];
      validQha(frame===i&&index===1&&mode===j+1&&q.every(x=>x===0)&&
        Number.isFinite(frequency)&&frequency===m.rows[i*3*n+j][2]);
    }
  }
}

export function prepare(f,s,packet){
  requireBulk(f);
  const n=f.atoms.length;
  budget(n<=64);
  ensure(f.atoms.every(a=>atomicWeight.get(a.element)>0),'缺少标准原子量。','A standard atomic mass is missing.');
  const replay=s.volumeInput==='qha';
  const [q]=replay?[[0,0,0]]:numericRows(s.qPoint,3,1);
  ensure(q?.every(x=>Math.abs(x)<=.5),'请填写三个 −0.5 到 0.5 之间的分数波矢分量。','Enter three fractional q components between −0.5 and 0.5.');
  const gamma=q.every(x=>!x);
  ensure(n>1||!gamma,'单原子晶胞在 Γ 点只有平动，请改用非 Γ 波矢。','A one-site cell has only translations at Γ. Select a nonzero q.');
  if(replay){
    preflight(f,packet);
    return {q,gamma,replay};
  }
  ensure(s.points%2===1,'体积点数请用奇数，以保留中心构型。','Use an odd volume count to retain the central geometry.');
  const N=n*(gamma?1:s.supercell**3),work=s.points*(6*n+1);
  budget(N<=Math.min(512,potentials[s.model].maxAtoms)&&s.points*(3*n)**3<=1.5e8);
  checkBudget(N,s.points,work);
  return {q,gamma,replay,work,percentages:linspace(100-s.spreadPercent,100+s.spreadPercent,s.points)};
}

// The QHA table stores displacement vectors scaled to unit peak amplitude.
// Restore mass weighting and unit length before any overlap calculation.
function replayModes(r,tables){
  const atoms=r.frame.atoms,n=atoms.length,d=3*n;
  const roots=atoms.map(a=>Math.sqrt(atomicWeight.get(a.element))),modes=[];
  for(let i=0;i<d;i++){
    const row=r.index*d+i;
    const [index,mode,frequency,wave,imaginary,rigid]=tables.modes.rows[row];
    validQha(index===r.index&&mode===i+1&&Number.isFinite(frequency)&&Number.isFinite(wave)&&
      close(wave,frequency*1e10/299792458)&&imaginary===+(frequency<0)&&[0,1].includes(rigid)&&(!rigid||frequency===0));
    const weighted=[];
    let amplitude=0;
    for(let j=0;j<n;j++){
      const [frame,m,atom,...v]=tables.vectors.rows[row*n+j];
      validQha(frame===index&&m===mode&&atom===j+1&&v.length===3&&v.every(Number.isFinite));
      if(rigid&&j)validQha(v.every((x,k)=>close(x,weighted[k]/roots[0])));
      amplitude=Math.max(amplitude,norm(v));
      weighted.push(...v.map(x=>x*roots[j]));
    }
    const length=norm(weighted);
    validQha(close(amplitude,1)&&length>1e-12&&Number.isFinite(length));
    const one={mode,frequency,rigid,real:weighted.map(x=>x/length)};
    validQha(modes.every(a=>projection(a,one)<1e-10));
    modes.push(one);
  }
  const internal=modes.filter(m=>!m.rigid);
  validQha(internal.length===d-3);
  return internal;
}

async function calculateModes(frame,plan,s,api,notes){
  let data;
  try{
    const params={mode:'gamma',displacement:s.displacement,...(plan.gamma?{}:{supercell:s.supercell})};
    data=await finiteDisplacements(frame,params,api.predict,notes);
    const raw=plan.gamma?data.modes:data.sample(plan.q,false,true);
    const modes=raw.map((m,i)=>({mode:i+1,frequency:m.frequency,rigid:m.rigid,
      real:m.real??m.vector?.real,imag:m.vector?.imag})).filter(m=>!m.rigid);
    ensure(modes.every(m=>Number.isFinite(m.frequency)&&m.real?.length===3*frame.atoms.length&&
      (!m.imag||m.imag.length===m.real.length)&&close(Math.hypot(norm(m.real),m.imag?norm(m.imag):0),1)),
      '振动模式缺失或未归一。','Missing or unnormalized eigenvectors.');
    return modes;
  }catch(e){
    if(e.problem||e instanceof RangeError)
      fail('声子矩阵计算失败，请检查晶胞、周期重复位点和位移。','Phonon calculation failed. Check the cell, duplicate periodic sites and displacement.');
    throw e;
  }
}

export async function execute({api,s,f,plan,packet,notes,options}){
  const {q,replay}=plan,samples=[],series=[],points=[];
  const percentages=replay?packet.rows.map(r=>r.percent):plan.percentages;
  for(const [i,percent] of percentages.entries()){
    check(options);
    const frame=replay?packet.rows[i].frame:volumeFrame(f,percent);
    const r=replay?packet.rows[i]:await api.predict(frame);
    validateForces(r,f.atoms.length);
    ensure(Number.isFinite(r.volume)&&r.volume>0&&(!i||r.volume>samples[i-1].volume),
      '晶胞体积须为正且递增。','Cell volumes must be positive and increasing.');
    const maxForce=Math.max(...r.forces.map(norm));
    const modes=replay?replayModes(r,packet.tables):await calculateModes(frame,plan,s,api,notes);
    samples.push({modes,volume:r.volume,pressure:r.pressure??null,maxForce});
    if(maxForce>.03)notes.add('mode_residual');
    if(i&&Number.isFinite(r.pressure)&&Number.isFinite(samples[i-1].pressure)&&r.pressure>samples[i-1].pressure)
      notes.add('pressure_rise');
    if(!replay){series.push(r);points.push({step:i,percent});}
  }
  if(replay)retain(api,packet,packet.rows);
  else api.segment(series,points);
  check(options);
  track(samples,s,notes);
  const branches=api.table('mode_tracks',['frame','track','volume_A3','pressure_GPa','mode','frequency_THz','tracked_THz',
    'previous_mode','overlap_squared','order_changed','cluster','mode_gamma','softens','cluster_rank']);
  const groups=api.table('mode_clusters',['frame','cluster','volume_A3','members','minimum_THz','mean_THz','overlap_bound','cluster_gamma','softens']);
  const checks=api.table('mode_checks',['frame','volume_A3','pressure_GPa','max_force_eV_A','qx','qy','qz','minimum_THz',
    'imaginary','near_zero','order_changes','resolved_modes','resolved_clusters']);
  for(const [i,sample] of samples.entries()){
    const {volume,pressure,maxForce,modes}=sample;
    let imaginary=0,soft=0,changes=0,known=0,clusters=0;
    for(const [rank,mode] of modes.entries()){
      const {group,frequency}=mode,single=group.members.length===1;
      if(frequency<-s.cutoffTHz)imaginary++;
      if(Math.abs(frequency)<=s.cutoffTHz)soft++;
      if(mode.changed)changes++;
      const gamma=single?group.gamma:null;
      if(gamma!==null)known++;
      const linked=single&&(group.prev||group.next);
      branches.push([i,single?group.id:null,volume,pressure,mode.mode,frequency,linked?frequency:null,
        mode.previous??null,mode.overlap??null,mode.previous?(mode.changed??0):null,single?null:group.id,gamma,
        gamma===null?null:+(gamma<0),single?null:rank-group.members[0]+1]);
    }
    for(const g of sample.groups)if(g.members.length>1){
      if(g.gamma!==null)clusters++;
      groups.push([i,g.id,volume,g.members.length,g.minimum,g.mean,g.bound??null,g.gamma,g.gamma===null?null:+(g.gamma<0)]);
    }
    if(imaginary||soft)notes.add('mode_unstable');
    checks.push([i,volume,pressure,maxForce,...q,modes[0].frequency,imaginary,soft,changes,known,clusters]);
  }
  notes.add('mode_fixed');
  if(!checks.some(r=>r[11]||r[12]))notes.add('mode_unresolved');
}
