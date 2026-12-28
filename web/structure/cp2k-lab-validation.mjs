// Internal convention: eV, Å, and GPa positive in compression (potential contribution).
import {insist,decimal,bounded} from './cp2k-lab-source.mjs';
import {matrix,vec} from './cp2k-lab-sampling.mjs';
import {confirmedBlock} from './vasp-scf-check.mjs';
import {cp2kProbeTables} from './cp2k-output.mjs';
import {observedSettings} from './cp2k-lab-experiments.mjs';
import {methodCheck} from './cp2k-lab-evidence.mjs';
import {assertJob,restricted} from './cp2k-lab-labels.mjs';
import {parseLammps} from './md.mjs';
import {speciesPlan} from './vasp-project.mjs';
import {add,sub,norm,dot,nearestImageSolver} from './periodic-distance.mjs';

export const hartree=27.211386245988,bohr=.529177210903;
const scale=(v,s)=>v.map(x=>x*s),mm=(a,b)=>a.map(v=>transpose(b).map(w=>dot(v,w))),transpose=a=>a[0].map((_,i)=>a.map(v=>v[i]));
const equal=(a,b,tol)=>a.length===b.length&&a.every((v,i)=>Math.abs(v-b[i])<=tol);
const six=([x,y,z,xy,xz,yz],factor)=>[[x,xy,xz],[xy,y,yz],[xz,yz,z]].map(row=>scale(row,factor));
const numbers=line=>String(line??'').trim().split(/\s+/).map(decimal);
function checkGeometry(frame,cell,xyz,cellTol,siteTol){
  insist(matrix(cell)&&equal(frame.cell.flat(),cell.flat(),cellTol),
    '晶胞与选中帧不符。','Cell differs from the selected frame.');
  const solve=nearestImageSolver(frame.cell,frame.pbc);
  insist(xyz.length===frame.atoms.length&&frame.atoms.every((a,i)=>vec(xyz[i])&&solve(sub(xyz[i],a.position))?.length<=siteTol),
    '坐标或原子映射不匹配。','Mismatched geometry or atom mapping.');
}
function verifyCP2K(expected,r) {
  const {conditions:c}=r,actual=observedSettings(r);
  const exact=(key,v)=>v==null||c[key]?.length===1&&decimal(c[key][0].split(' ').at(-1))===v;
  const sameGrid=k=>expected[k]==null||Math.abs(expected[k]-r.grid[k])<=(r.resolution[k]??0)+1e-8;
  const compatible=(name,got)=>{
    if(!name)return true;
    const a=name.toUpperCase(),b=got?.toUpperCase();
    return a===b||b?.replace(/-Q\d+$/,'')===a;
  };
  const sameBasis=expected.kinds.every(k=>{
    const i=c.kind.findIndex(x=>x.split(' ')[3]?.toUpperCase()===k.name.toUpperCase());
    return i>=0&&compatible(k.basis,actual.names[i])&&compatible(k.potential,c.potential[i]?.split(' ').at(-1));
  });
  const sameXC=expected.xc!=='PBE'||c.xc.some(s=>/\bPBE:/i.test(s));
  insist(sameBasis&&sameXC&&sameGrid('cutoff')&&sameGrid('relative')&&exact('charge',expected.charge)&&exact('multiplicity',expected.mult)&&
    (!expected.mesh||actual.mesh===expected.mesh||expected.mesh==='gamma'&&actual.mesh==='1x1x1')&&
    (expected.eps==null||Math.abs(expected.eps-actual.eps)<=Math.abs(actual.eps)*.00501),
    '日志中的网格、SCF、体系或方法与标注模板不一致。','Grid, SCF, system or method differs from the labeling template.');
}
function cp2k(job,text){
  const r=cp2kProbeTables(text),{frame}=job,c=r.conditions;
  insist(r.single&&r.runType==='ENERGY_FORCE'&&r.project===job.id&&!r.aborted&&
    /^ *ENERGY\|.*\[(?:hartree|a\.u\.)\]/im.test(text)&&r.geometry.length===frame.atoms.length,
    '需要项目编号一致且成功收敛的 CP2K 单点力日志。','Expected one converged CP2K ENERGY_FORCE job with the same project ID.');
  insist(r.geometry.every((a,i)=>a.id===i+1&&frame.atoms[i].element===a.element)&&
    r.forces.length===r.geometry.length&&r.forces.every((f,i)=>f.id===i+1&&vec(f.vector)&&(f.element==='?'||f.element===r.geometry[i].element)),
    'CP2K 缺失元素、原子编号或完整的原子单位力。','CP2K elements, indices or forces in atomic units are missing.');
  checkGeometry(frame,r.cell,r.geometry.map(a=>a.position),5.001e-4,2e-6);
  const conditions={...c,grid:r.grid};
  const check=methodCheck(c,c);
  insist(check.state==='consistent'&&Number.isFinite(r.grid.cutoff)&&Number.isFinite(r.grid.relative)&&!r.grid.conflict,
    'CP2K 计算条件不完整，无法确认标签来源。','Incomplete CP2K settings. Cannot verify the labeling method.');
  verifyCP2K(job.expected,r);
  return {forces:r.forces.map(a=>scale(a.vector,hartree/bohr)),stress:r.stress,energy:r.energy*hartree,conditions};
}
function vasp(job,text){
  const {frame,order,id}=job,lines=text.split(/\r\n?|\n/).map(s=>s.trim()),groups=speciesPlan(frame);
  const pick=rx=>lines.find(l=>rx.test(l))||'';
  const exact=(rx,v)=>pick(rx).match(rx)?.[1]===String(v);
  const titles=lines.filter(l=>/^TITEL\s*=/.test(l)),elements=lines.filter(l=>/^VRHFIN\s*=/.test(l)).map(l=>l.split('=')[1].split(':')[0].trim());
  const counts=numbers(pick(/^ions per type\s*=/).split('=')[1]);
  const index=lines.findIndex(l=>/^POSITION\s+TOTAL-FORCE\s+\(eV\/Angst\)/i.test(l));
  const isStatic=exact(/^SYSTEM\s*=\s*(\S+)\s*$/,id)&&exact(/^NSW\s*=\s*(\d+)/,0)&&exact(/^ISIF\s*=\s*(\d+)/,2);
  insist(isStatic&&index>0&&lines.filter(l=>/TOTAL-FORCE\s+\(/.test(l)).length===1&&
    lines.filter(l=>/^vasp\.\d/i.test(l)).length===1&&confirmedBlock(lines.slice(0,index),lines.slice(0,index).join('\n'))&&
    lines.some((l,i)=>i>index&&/^Elapsed time \(sec\):\s*[\d.]+/.test(l)),
    '需要编号一致、达到 EDIFF 且正常结束的 VASP 静态 OUTCAR。','Expected one matching static OUTCAR with EDIFF reached and normal termination.');
  insist(elements.length===groups.length&&counts.length===groups.length&&titles.length===groups.length&&
    groups.every((g,i)=>elements[i]===g.element&&counts[i]===g.count),
    'OUTCAR 中的元素或数量与 POSCAR 排序不符。','OUTCAR species or counts differ from POSCAR order.');
  const ci=lines.slice(0,index).findLastIndex(l=>/^direct lattice vectors\s+reciprocal lattice vectors/i.test(l));
  const cell=lines.slice(ci+1,ci+4).map(l=>numbers(l).slice(0,3)),xyz=[],forces=[];
  insist(ci>=0&&/^-+$/.test(lines[index+1])&&/^-+$/.test(lines[index+2+order.length]),'力或晶胞表不完整。','Truncated lattice or force block.');
  for(const [row,i] of order.entries()){
    const a=numbers(lines[index+2+row]);
    insist(a.length===6&&a.every(Number.isFinite),'力表有缺失列。','Missing force columns.');
    xyz[i]=a.slice(0,3);forces[i]=a.slice(3);
  }
  checkGeometry(frame,cell,xyz,1e-6,2e-5);
  const after=lines.slice(index+2+order.length).find(l=>/^free\s+energy\s+TOTEN\s*=/.test(l));
  const energy=decimal(after?.match(/=\s*(\S+)\s+eV/i)?.[1]);
  const raw=numbers(lines.slice(0,index).findLast(l=>/^in kB\s/.test(l))?.replace(/^in kB\s+/,''));
  // Derived lattice lengths and symmetry-reduced point counts vary between frames.
  const tag=k=>{
    const rx=new RegExp('\\b'+k+'\\s*=\\s*([^;\\s]+)');
    return pick(rx).match(rx)?.[1];
  };
  const keys=['ENCUT','ISPIN','EDIFF','ISMEAR','SIGMA','NELECT','GGA','PREC','LREAL','LHFCALC','METAGGA','LSORBIT','ISYM','IVDW','LDAU','HFSCREEN'];
  const conditions={version:pick(/^vasp\./i).split(/\s+/)[0],titles,...Object.fromEntries(keys.map(k=>[k,tag(k)]))};
  const n=decimal(tag('NKPTS')),at=lines.findIndex(l=>/^k-points in reciprocal lattice and weights/i.test(l));
  const {mesh,encut}=job.expected;
  const points=lines.slice(at+1,at+1+n).map(numbers);
  const onMesh=points.every(a=>a.length===4&&a[3]>=0&&a.every(Number.isFinite)&&
    mesh.every((m,k)=>Math.abs(a[k]*m-Math.round(a[k]*m))<=m*5.1e-8));
  const size=mesh.reduce((x,y)=>x*y,1);
  const weights=lines.findIndex(l=>/^Following reciprocal coordinates:/i.test(l));
  const rawWeights=weights>=0?lines.slice(weights+2,weights+2+n).map(numbers):[];
  // VASP rounds normalized weights to only three decimals, including zeros on dense meshes.
  const gamma=points.findIndex(a=>a.slice(0,3).every(x=>Math.abs(x)<1e-7));
  const weightOK=gamma>=0&&(weights>=0?rawWeights.length===n&&rawWeights.every((a,i)=>a.length===4&&Number.isInteger(a[3])&&a[3]>=1&&
    equal(a.slice(0,3),points[i].slice(0,3),1e-6)&&Math.abs(a[3]/size-points[i][3])<=.00051)&&
    rawWeights[gamma][3]===1&&rawWeights.reduce((s,a)=>s+a[3],0)===size:
    size<=30&&Math.abs(points[gamma][3]-1/size)<=.00051&&Math.abs(points.reduce((s,a)=>s+a[3],0)-1)<=.00051*n);
  insist(keys.slice(0,9).every(k=>conditions[k])&&Math.abs(decimal(tag('ENCUT'))-encut)<=.050001&&decimal(tag('ISPIN'))===1&&
    decimal(tag('ISMEAR'))===0&&Math.abs(decimal(tag('SIGMA'))-.05)<1e-7&&Math.abs(decimal(tag('EDIFF'))-1e-6)<1e-12&&
    /^F/i.test(tag('LREAL'))&&/^acc/i.test(tag('PREC'))&&!['LHFCALC','LDAU','LSORBIT'].some(k=>/^T/i.test(tag(k)))&&
    Number.isSafeInteger(n)&&n>=1&&n<=size&&at>=0&&points.length===n&&onMesh&&
    weightOK,
    'VASP 计算条件不完整或与静态标注不符。','Incomplete VASP settings or a mismatch with the static labeling job.');
  // OUTCAR orders the shear terms xy, yz, zx.
  const [x,y,z,xy,yz,xz]=raw;
  return {forces,stress:raw.length===6?six([x,y,z,xy,xz,yz],.1):null,energy,conditions};
}
export function referenceLabel(job,text){
  assertJob(job);
  const r=job.engine==='cp2k'?cp2k(job,text):vasp(job,text);
  insist(Number.isFinite(r.energy)&&r.forces.length===job.frame.atoms.length&&r.forces.every(vec)&&(!r.stress||matrix(r.stress))&&
    (!job.stress||matrix(r.stress)),'能量、力或要求的应力不完整。','Energy, forces or requested stress are incomplete.');
  return {...r,job,source:job.engine};
}
export function predictedLabel(job,dump,log=''){
  assertJob(job);
  const {id,frame,model}=job;
  const data=parseLammps(dump,'lammps-dump'),f=data.getFrame(0),groups=speciesPlan(frame);
  insist(model!=='none'&&data.count===1&&f.step===0&&f.explicitIds&&f.sourceUnits==='metal'&&f.forceUnit==='eV/Å'&&
    f.pbc.every(Boolean)&&f.pbcKnown?.every(Boolean)&&!data.warnings.some(w=>/Incomplete trailing/i.test(w))&&norm(f.origin)<1e-8,
    '要求单帧、周期边界、metal 单位、步号 0 和显式 ID 的预测 dump。','Expected one periodic step-0 prediction with metal units and explicit IDs.');
  const {cell,positions,axes}=restricted(frame);
  checkGeometry({cell,pbc:frame.pbc,atoms:positions.map(position=>({position}))},f.cell,f.atoms.map(a=>a.position),1e-7,1e-6);
  insist(f.atoms.every((a,i)=>Number(a.id)===i+1&&vec(a.force)&&groups[a.type-1]?.element===frame.atoms[i].element&&
    (a.element==='X'||a.element===frame.atoms[i].element)),'预测的原子类型、顺序或力分量不符。','Predicted species, order or forces do not match.');
  let stress;
  if(log){
    const rows=log.split(/\r?\n/).map(l=>l.trim()).filter(l=>l.startsWith('WB_PRESSURE '));
    const a=rows[0]?.split(/\s+/)??[],v=a.slice(5).map(decimal);
    insist(rows.length===1&&a.slice(1,5).join(' ')===[id,model,'metal','virial'].join(' ')&&v.length===6&&v.every(Number.isFinite),
      '只比较同一算例的维里压力，不能用含动能的温压表替代。','Use the matching virial pressure record without kinetic energy.');
    stress=mm(mm(transpose(axes),six(v,1e-4)),axes);
  }
  return {job,source:model,forces:mm(f.atoms.map(a=>a.force),axes),stress};
}
const stats=values=>({mae:values.reduce((s,x)=>s+Math.abs(x),0)/values.length,
  rmse:Math.sqrt(values.reduce((s,x)=>s+x*x,0)/values.length),max:values.reduce((s,x)=>Math.max(s,Math.abs(x)),0)});
export function forceErrors(ref,pred){
  const {job}=ref;
  insist(job.hash&&job.hash===pred.job?.hash&&ref.forces.length===job.frame.atoms.length&&ref.forces.length===pred.forces.length&&
    pred.forces.every(vec)&&ref.forces.every(vec),'两组力来自不同构型或映射。','Different configuration or mapping.');
  const rows=ref.forces.map((v,i)=>{
    const a=job.frame.atoms[i],delta=sub(pred.forces[i],v);
    return {index:i,id:a.id,element:a.element,ref:v,pred:pred.forces[i],delta,error:norm(delta)};
  });
  const species=[...new Set(rows.map(x=>x.element))].map(element=>({element,...stats(rows.filter(x=>x.element===element).flatMap(r=>r.delta))}));
  const tensor=matrix(ref.stress)&&matrix(pred.stress)?pred.stress.map((v,i)=>sub(v,ref.stress[i])):null;
  const stress=tensor?stats([tensor[0][0],tensor[1][1],tensor[2][2],tensor[0][1],tensor[0][2],tensor[1][2]]):null;
  return {job,rows,species,force:stats(rows.flatMap(x=>x.delta)),atom:stats(rows.map(x=>x.error)),tensor,stress,ref,pred,
    worst:rows.reduce((a,b)=>a.error>=b.error?a:b)};
}
export function localError(result,{index=result.worst.index,radius=3,factor=1,threshold=.2}={}){
  const {job:{frame},rows}=result;
  index=bounded(index,0,rows.length-1,true);radius=bounded(radius,.01,100);factor=bounded(factor,0,5000);threshold=bounded(threshold,1e-10,1e8);
  const solve=nearestImageSolver(frame.cell,frame.pbc),pos=frame.atoms[index].position;
  const neighbors=rows.filter(r=>r.index!==index).map(r=>({...r,distance:solve(sub(frame.atoms[r.index].position,pos))?.length}))
    .filter(r=>r.distance<=radius).sort((a,b)=>a.distance-b.distance);
  const colors=rows.map(r=>r.error>=threshold?'#d94334':r.error>=.5*threshold?'#e6a036':'#15978b');
  const vectors=rows.filter(r=>r.error>0).sort((a,b)=>b.error-a.error).slice(0,500).map(r=>{
    const from=frame.atoms[r.index].position;
    return {from,to:add(from,scale(r.delta,factor)),color:colors[r.index]};
  });
  return {neighbors,colors,vectors:factor?vectors:[],exceed:rows.filter(r=>r.error>=threshold).length};
}
