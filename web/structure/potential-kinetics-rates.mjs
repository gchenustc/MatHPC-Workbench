// Vineyard (1957), doi:10.1016/0022-3697(57)90059-8. The frequencies
// are cycles per ps. A ratio with one extra positive mode is in THz.
// https://docs.quantumatk.com/tutorials/neb_htst/neb_htst.html
import {atomicWeight} from './atomic-weights.mjs';
import {cross,dot,norm,sub} from './periodic-distance.mjs';
import {potentials} from './energy-calculator.mjs';
import {KB} from './potential-ensemble-bath.mjs';
import {finiteDisplacements,validateForces} from './potential-phonons.mjs';
import {linspace} from './potential-study.mjs';
import {budget,ensure,numericRows,packetInfo,retain,sameSites} from './potential-kinetics-common.mjs';

function rigidCount(f){
  if(f.pbc.every(Boolean))return 3;
  const r=f.atoms.map(a=>sub(a.position,f.atoms[0].position));
  const axis=r.reduce((a,b)=>norm(a)>norm(b)?a:b);
  ensure(norm(axis)>1e-10,'分子位点重合。','Coincident molecular sites.');
  return r.every(v=>norm(cross(axis,v))<=1e-10*norm(axis)**2)?5:6;
}

function pathStations(f,s,packet){
  const {rows,segments,settings,tables}=packet,{model}=packetInfo(packet);
  const potential=potentials[s.model];
  ensure(['neb','cineb'].includes(settings.mode)&&segments.length===1&&segments[0].status==='converged'&&
    rows.length>=3&&rows.length<=41&&settings.images===rows.length&&settings.model===s.model,
    '请选择已收敛的 NEB 或 CI-NEB 结果。','Choose a converged NEB or CI-NEB result.');
  ensure(potential.digest===model.sha256&&model.version===potential.version&&model.tag===potential.tag&&
    rows.every((r,i)=>r.index===i&&r.image===i&&r.segment===0&&r.modelId===s.model&&
      r.charge===rows[0].charge&&r.multiplicity===rows[0].multiplicity&&sameSites(f,r.frame)&&Number.isFinite(r.energy)),
    '原势版本、边界、晶胞或原子顺序不一致。','Inconsistent model version, boundaries, cell or site order.');
  const first=rows[0],last=rows.at(-1),peak=rows.reduce((a,b)=>a.energy>b.energy?a:b);
  // The negative mode is compared to a tangent built from adjacent images.
  // Check the original start, cumulative arc lengths and the convergence
  // evidence before using any of those images.
  const path=tables.path,close=(x,y)=>Number.isFinite(x)&&Math.abs(x-y)<=1e-8*Math.max(1,Math.abs(y));
  let distance=0;
  ensure(sameSites(f,packet.initial)&&first.frame.atoms.every((a,i)=>a.position.every((x,k)=>close(x,packet.initial.atoms[i].position[k])))&&
    Number.isFinite(settings.tolerance)&&settings.tolerance>0&&path?.rows.length===rows.length&&
    path.columns.join(' ')==='frame reaction_A delta_eV energy_eV residual_eV_A climbing'&&
    rows.every((r,i)=>{
      if(i)distance+=norm(r.frame.atoms.flatMap((a,j)=>sub(a.position,rows[i-1].frame.atoms[j].position)));
      const [index,arc,delta,energy,residual,climbing]=path.rows[i];
      return r.step===i&&index===i&&close(arc,distance)&&close(r.reactionDistance,distance)&&
        (!i||distance>rows[i-1].reactionDistance)&&close(delta,r.energy-first.energy)&&energy===r.energy&&
        climbing===+(settings.mode==='cineb'&&i===peak.index)&&residual===r.residual&&
        (i>0&&i<rows.length-1?Number.isFinite(residual)&&residual>=0&&residual<=settings.tolerance:residual===null);
    }),'请核对路径初态、弧长、图像能量和收敛残差。','Check the path start, arc lengths, image energies and convergence residuals.');
  const barrier=tables.barrier;
  const expected=[peak.index,peak.energy-first.energy,peak.energy-last.energy,last.energy-first.energy,1,1];
  ensure(peak.index>0&&peak.index<last.index&&expected[1]>0&&expected[2]>0&&
    rows.filter(r=>Math.abs(r.energy-peak.energy)<1e-10).length===1&&
    barrier?.rows.length===1&&barrier.columns.join(' ')==='frame forward_eV reverse_eV reaction_eV interior converged'&&
    expected.every((value,i)=>Number.isFinite(barrier.rows[0][i])&&Math.abs(barrier.rows[0][i]-value)<1e-8),
    '路径须有唯一内部最高点，且与能垒表一致。','The path needs a unique interior maximum consistent with its barrier table.');
  ensure(rows.slice(1,peak.index+1).every((r,i)=>r.energy>=rows[i].energy-1e-8)&&
    rows.slice(peak.index+1).every((r,i)=>r.energy<=rows[peak.index+i].energy+1e-8),
    '路径含中间谷或多个峰，请拆分为单个跃迁。','Separate multi-barrier paths or intermediate wells into elementary jumps.');
  const left=rows[peak.index-1].frame,right=rows[peak.index+1].frame;
  const tangent=right.atoms.flatMap((a,i)=>sub(a.position,left.atoms[i].position).map(x=>x*Math.sqrt(atomicWeight.get(a.element))));
  ensure(norm(tangent)>1e-10,'峰顶附近路径切线退化。','Degenerate path tangent near the maximum.');
  return {selected:[first,peak,last],tangent};
}

export function prepare(f,s,packet){
  const n=f.atoms.length;
  ensure(n>=2&&(f.pbc.every(Boolean)||!f.pbc.some(Boolean)),
    '至少需要两个原子，并须三轴周期或完全非周期。','Use at least two sites and either full periodicity or an isolated molecule.');
  const temperatures=linspace(s.temperature,s.endK??s.temperature,s.tempPoints);
  if(s.spectra==='manual'){
    ensure(s.verified,'请核对体系、势模型和三个驻点。','Verify the system, potential and three stationary points.');
    const rigid=rigidCount(f),count=3*n-rigid;
    const input=numericRows(s.energyModes,count+1,3);
    ensure(input.length===3,'请依次输入 A、鞍点、B 三行。','Enter three lines in order, A, saddle, B.');
    const manual=input.map(([energy,...frequencies])=>({energy,frequencies,rigid}));
    return {temperatures,manual};
  }
  budget(n<=64);
  ensure(f.atoms.every(a=>atomicWeight.get(a.element)>0),'缺少标准原子量。','A standard atomic mass is missing.');
  return {temperatures,...pathStations(f,s,packet),work:3*(1+6*n)};
}

async function recompute(api,f,s,plan,notes){
  const series=[],points=[],out=[];
  const mode=f.pbc.every(Boolean)?'gamma':'molecular';
  for(const row of plan.selected){
    const r=await api.predict(row.frame);
    validateForces(r,f.atoms.length);
    ensure(r.modelId===s.model&&r.modelDigest===potentials[s.model].digest&&
      Math.abs(r.energy-row.energy)<1e-6&&r.forces.every((u,i)=>u.every((x,k)=>Math.abs(x-row.forces[i][k])<1e-5)),
      '复算能量或力与原路径不一致，请先复核模型和精度。','Recomputed energies or forces differ from the path. Check model and precision.');
    const data=await finiteDisplacements(row.frame,{mode,displacement:s.displacement},api.predict,notes);
    const internal=data.modes.filter(m=>!m.rigid);
    const unstable=internal.filter(m=>m.frequency<-s.cutoffTHz);
    const alignment=out.length===1&&unstable.length===1?
      Math.min(1,(dot(unstable[0].real,plan.tangent)/norm(plan.tangent))**2):null;
    out.push({frame:series.length,input:row.index,energy:r.energy,force:Math.max(...r.forces.map(v=>norm(v))),
      frequencies:internal.map(m=>m.frequency),rigid:data.rigid,mismatch:data.mismatch,alignment});
    series.push(r);points.push({step:row.step,image:row.image,reactionDistance:row.reactionDistance});
  }
  api.segment(series,points);
  return out;
}

function finiteExp(x){
  const value=Math.exp(x);
  return value>0&&value<1e50?value:null;
}

const rateColumns=['temperature_K','forward_eV','reverse_eV','prefactor_A_s_1','prefactor_B_s_1',
  'forward_s_1','reverse_s_1','log10_forward','log10_reverse','eligible'];
const stationColumns=['frame','input_index','station','energy_eV','max_force_eV_A','translations',
  'rotations','internal','imaginary','near_zero','path_overlap','asymmetry_eV_A2','eligible'];
const modeColumns=['frame','station','mode','frequency_THz'];

function spectrum(w,cutoff){
  const imag=w.filter(x=>x< -cutoff).length,soft=w.filter(x=>Math.abs(x)<=cutoff).length;
  const log=w.reduce((sum,x)=>x>cutoff?sum+Math.log(x):sum,0);
  return {imag,soft,log};
}
function rateRow(T,ea,eb,[la,ls,lb]){
  const pa=Math.log(1e12)+la-ls,pb=Math.log(1e12)+lb-ls;
  const forward=pa-ea/(KB*T),reverse=pb-eb/(KB*T);
  return [T,ea,eb,...[pa,pb,forward,reverse].map(finiteExp),forward/Math.LN10,reverse/Math.LN10,1];
}

// A valid archive container need not be a physically consistent study. For
// a new chain, check the stored inputs and reproduce the requested HTST row.
export function checkedRate(packet,rowNumber){
  const {settings:s,tables,rows}=packet;
  const {htst_rates:rates,htst_stationary:checks,htst_modes:modes}=tables;
  const valid=ok=>ensure(ok,'请选择完整且自洽的谐过渡态结果，核对温度行号与正反跃迁速率。',
    'Use a complete, consistent HTST result. Check the temperature row and rates in both directions.');
  const manual=s.spectra==='manual';
  valid(s.mode==='harmonicRate'&&(manual?s.verified===true:s.spectra==='finite'&&
    Number.isFinite(s.forceLimit)&&s.forceLimit>=.00001&&s.forceLimit<=.2)&&
    Number.isFinite(s.temperature)&&s.temperature>=1&&s.temperature<=10000&&
    (s.tempPoints===1?s.endK===undefined:Number.isFinite(s.endK)&&s.endK!==s.temperature&&s.endK>=1&&s.endK<=10000)&&
    Number.isFinite(s.cutoffTHz)&&s.cutoffTHz>=1e-6&&s.cutoffTHz<=2&&rows.length===(manual?1:3)&&
    rows.every(r=>r.modelId===s.model&&sameSites(rows[0].frame,r.frame))&&
    rates?.columns.join(' ')===rateColumns.join(' ')&&checks?.columns.join(' ')===stationColumns.join(' ')&&
    modes?.columns.join(' ')===modeColumns.join(' ')&&checks.rows.length===3&&
    s.tempPoints===rates.rows.length&&rates.rows.length<=101&&rates.rows[rowNumber-1]);
  const f=rows[0].frame,rigid=rigidCount(f),count=3*f.atoms.length-rigid;
  valid(count>0&&modes.rows.length===3*count);
  const logs=[],energies=[];
  for(const [i,row] of checks.rows.entries()){
    const [frame,sourceIndex,station,E,force,translations,rotations,internal,imaginary,zero,overlap,asymmetry,eligible]=row;
    const expected=i===1?1:0;
    valid(eligible===1&&station===i+1&&Number.isFinite(E)&&translations===3&&rotations===rigid-3&&
      internal===count&&imaginary===expected&&zero===0&&frame===(manual?null:i));
    if(manual){
      valid(sourceIndex===null&&force===null&&overlap===null&&asymmetry===null);
    }else{
      const source=rows[i],max=Math.max(...source.forces.map(norm));
      valid(source.image===sourceIndex&&source.step===sourceIndex&&source.energy===E&&
        Number.isFinite(force)&&Math.abs(force-max)<1e-8&&force<=s.forceLimit&&
        (i!==1?overlap===null:Number.isFinite(overlap)&&overlap>=.1&&overlap<=1));
    }
    const frequencies=[];
    for(let j=0;j<count;j++){
      const [ref,id,mode,frequency]=modes.rows[i*count+j];
      valid(frame===ref&&station===id&&mode===j+1&&Number.isFinite(frequency));
      frequencies.push(frequency);
    }
    const {imag,soft,log}=spectrum(frequencies,s.cutoffTHz);
    valid(imag===expected&&!soft);
    logs.push(log);energies.push(E);
  }
  const T=linspace(s.temperature,s.endK??s.temperature,s.tempPoints)[rowNumber-1];
  const ea=energies[1]-energies[0],eb=energies[1]-energies[2];
  valid(Number.isFinite(T)&&T>0&&ea>0&&eb>0);
  const row=rates.rows[rowNumber-1],expected=rateRow(T,ea,eb,logs);
  valid(expected.every((x,i)=>Number.isFinite(x)&&Number.isFinite(row[i])&&Math.abs(x-row[i])<=Math.abs(x)*1e-9)&&
    row[9]===1&&row[5]>0&&row[6]>0);
  return {temperature:T,forward:row[5],reverse:row[6]};
}

export async function execute({api,s,f,packet,plan,notes}){
  const rates=api.table('htst_rates',rateColumns.slice());
  const checks=api.table('htst_stationary',stationColumns.slice());
  const modes=api.table('htst_modes',modeColumns.slice());
  if(plan.manual){
    retain(api,packet,[packet.rows.at(-1)]);
    notes.add('htst_manual');
  }
  const stations=plan.manual??await recompute(api,f,s,plan,notes);
  const [a,saddle,b]=stations;
  const ea=saddle.energy-a.energy,eb=saddle.energy-b.energy;
  let eligible=ea>0&&eb>0;
  if(!eligible)notes.add('htst_barrier');
  const logProducts=[];
  for(const [i,t] of stations.entries()){
    const w=t.frequencies;
    ensure(w.every(Number.isFinite),'频率超出数值范围。','Frequency out of range.');
    const {imag,soft,log}=spectrum(w,s.cutoffTHz);
    const stable=imag===(i===1?1:0)&&soft===0&&w.length===a.frequencies.length;
    const stationary=t.force==null||t.force<=s.forceLimit;
    const aligned=t.alignment==null||t.alignment>=.1;
    if(!stable)notes.add('htst_spectrum');
    if(!stationary)notes.add('htst_forces');
    if(!aligned)notes.add('htst_alignment');
    const valid=stable&&stationary&&aligned;
    eligible&&=valid;
    checks.push([t.frame??null,t.input??null,i+1,t.energy,t.force??null,3,t.rigid-3,w.length,imag,soft,
      t.alignment??null,t.mismatch??null,+valid]);
    w.forEach((x,j)=>modes.push([t.frame??null,i+1,j+1,x]));
    logProducts.push(log);
  }
  for(const T of plan.temperatures){
    if(!eligible){
      rates.push([T,ea,eb,null,null,null,null,null,null,0]);
      continue;
    }
    const row=rateRow(T,ea,eb,logProducts);
    if(row.includes(null))notes.add('htst_range');
    rates.push(row);
  }
  notes.add('htst_classical');
}
