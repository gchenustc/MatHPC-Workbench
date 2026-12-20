// Store source IDs independently of the solver's row order. A label never runs a job.
import {insist,bounded,frameOf,decimal,args,DFT,SUB,SCF,one,get,child,only,sourceGrid} from './cp2k-lab-source.mjs';
import {framePatch} from './cp2k-lab-materials.mjs';
import {forComparison,solverChecks} from './cp2k-lab-convergence.mjs';
import {reparse} from './cp2k-lab-experiments.mjs';
import {digest} from './cp2k-lab-scans.mjs';
import {buildVaspProject,speciesPlan} from './vasp-project.mjs';
import {atomicWeight} from './atomic-weights.mjs';
import {writeLammps} from './md.mjs';
import {cross,dot,norm} from './periodic-distance.mjs';
import {checkFrame,matrix} from './cp2k-lab-sampling.mjs';

const number=x=>+x.toPrecision(15),unit=v=>v.map(x=>x/norm(v));
export function restricted(frame){
  const [a,b]=frame.cell,x=unit(a),z=unit(cross(a,b)),y=cross(z,x),axes=[x,y,z];
  const turn=v=>axes.map(e=>number(dot(e,v)));
  const cell=frame.cell.map((v,i)=>turn(v).map((n,k)=>i<k?0:n));
  insist(matrix(cell)&&cell.every((v,i)=>v[i]>1e-6),'旋转后的盒子退化。','Degenerate restricted box.');
  return {cell,axes,positions:frame.atoms.map(a=>turn(a.position))};
}
function prediction(job,model,options){
  const {frame,id}=job,{cell,positions}=restricted(frame),types=speciesPlan(frame).map(g=>g.element);
  insist(frame.pbc.every(Boolean),'预测脚本要求三个方向均为周期性。','The prediction script requires three periodic directions.');
  const atoms=frame.atoms.map((a,i)=>({id:i+1,element:a.element,type:types.indexOf(a.element)+1,mass:atomicWeight.get(a.element),position:positions[i]}));
  const data=writeLammps({atoms,cell,origin:[0,0,0],pbc:frame.pbc,units:'angstrom',sourceUnits:'metal'});
  let ff;
  if(model==='lj'){
    const [e,s,c]=['epsilon','sigma','radius'].map((key,i)=>bounded(options[key]??[.01,2,5][i],.000001,1000));
    ff=['# Synthetic LJ control only. Replace before scientific use.','pair_style lj/cut '+c,'pair_coeff * * '+e+' '+s];
  }else{
    const file=options.modelFile||'frozen_model.pb';
    insist(/^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,90}$/.test(file),'请提供简单的模型文件名。','Use a simple model filename.');
    const style=({deepmd:'deepmd','eam/alloy':'eam/alloy',tersoff:'tersoff',sw:'sw'})[model];
    insist(typeof style==='string','未知相互作用。','Unknown interaction.');
    ff=style==='deepmd'?['# Match model type_map to this exact order. Load the DeepMD plugin if needed.','pair_style deepmd '+file,'pair_coeff * *']:
      ['pair_style '+style,'pair_coeff * * '+file+' '+types.join(' ')];
  }
  const stress=Array.from({length:6},(_,i)=>'$(c_wb['+(i+1)+']:%.16g)').join(' ');
  const script=['# '+id+' · type order '+types.join(' '),'units metal','atom_style atomic','boundary p p p','read_data wb.data',...ff,
    'compute wb all pressure NULL virial','thermo_style custom step pe '+Array.from({length:6},(_,i)=>'c_wb['+(i+1)+']').join(' '),
    'run 0','write_dump all custom '+id+'.dump id type x y z fx fy fz modify units yes sort id format float %.16g',
    'print "WB_PRESSURE '+id+' '+model+' metal virial '+stress+'"',''].join('\n');
  return [['predict/wb.data',data],['predict/in.validate',script]];
}
// Compare declared quantities with printed evidence, never with the name of a log.
function cp2kSettings(p){
  const dft=only(p,DFT),grid=child(dft,'MGRID'),scf=only(p,SCF),k=child(dft,'KPOINTS');
  const explicit=(node,...names)=>{
    const row=one(node,...names);
    return row?bounded(get(node,...names),-1e10,1e10):null;
  };
  const ry=(...keys)=>{
    const a=args(one(grid,...keys));
    if(!a.length)return null;
    const scale=a.length===1?1:({ry:1,rydberg:1,ha:2,hartree:2,au:2,'a.u.':2,ev:2/27.211386245988})[a[0].toLowerCase().slice(1,-1)];
    insist(a.length<=2&&Number.isFinite(scale),'请核对网格截断能单位。','Check the cutoff units.');
    return scale*bounded(a.at(-1),1e-9,1e10);
  };
  const scheme=args(one(k,'SCHEME')),type=scheme[0]?.toUpperCase();
  const mesh=!k||type==='GAMMA'?'gamma':type==='MONKHORST-PACK'?scheme.slice(1).join('x'):null;
  const kinds=sourceGrid(p,SUB+'/KIND').map(n=>({
    name:n.args[0],basis:args(n.rows.find(x=>x.key==='BASIS_SET'&&(args(x).length===1||/^ORB$/i.test(args(x)[0])))).at(-1),
    potential:get(n,'POTENTIAL','POTENTIAL_NAME')
  }));
  return {charge:explicit(dft,'CHARGE'),mult:explicit(dft,'MULTIPLICITY'),eps:explicit(scf,'EPS_SCF'),
    cutoff:ry('CUTOFF'),relative:ry('REL_CUTOFF','RELATIVE_CUTOFF'),mesh,kinds,
    xc:child(child(dft,'XC'),'XC_FUNCTIONAL')?.args[0]?.toUpperCase()};
}
const groupName=g=>/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,39}$/.test(g);
export function assertJob(job){
  const {frame,id,engine,order,family,group,model}=job||{};
  insist(/^WBL\d{4,6}$/.test(id)&&['cp2k','vasp'].includes(engine)&&typeof group==='string'&&groupName(group)&&
    /^[a-f0-9]{64}$/.test(family)&&['none','lj','sw','eam/alloy','tersoff','deepmd'].includes(model),'无效的构型清单。','Invalid configuration manifest.');
  const e=job.expected;
  insist(typeof job.stress==='boolean'&&e&&(engine==='vasp'?job.stress&&Number.isFinite(e.encut)&&
    Array.isArray(e.mesh)&&e.mesh.length===3&&e.mesh.every(n=>Number.isInteger(n)&&n>=1&&n<=999):Array.isArray(e.kinds)&&e.kinds.length),
    '清单缺少必要的参考计算条件。','Missing required reference settings in the manifest.');
  checkFrame(frame);
  const expected=engine==='vasp'?speciesPlan(frame).flatMap(g=>g.indices):frame.atoms.map((_,i)=>i);
  insist(Array.isArray(order)&&order.length===expected.length&&expected.every((v,i)=>v===order[i])&&
    (engine!=='vasp'||frame.pbc.every(Boolean)),'原子映射或周期性与引擎不一致。','The site mapping or periodicity does not match the engine.');
  return job;
}
export async function readJobs(records){
  const jobs=[],ids=new Set();
  for(const {text} of records){
    const parsed=JSON.parse(text);
    insist(parsed.format==='WB-labels-1'&&Array.isArray(parsed.jobs)&&parsed.jobs.length,'请选择本工具的标注清单。','Choose a label manifest generated here.');
    for(const job of parsed.jobs){
      const {hash,...body}=job;
      insist(hash===await digest(JSON.stringify(body))&&!ids.has(job.id)&&jobs.length<5000,
        '清单摘要不匹配、ID 重复或超过 5000 个构型。','Digest mismatch, duplicate ID or more than 5,000 configurations.');
      jobs.push(assertJob(job));ids.add(job.id);
    }
  }
  return jobs;
}
export const jobFile=jobs=>JSON.stringify({format:'WB-labels-1',jobs},null,1)+'\n';
export async function labelBatch(p,frames,options={}){
  const {engine='cp2k',model='none',stress=true,group='run1'}=options;
  const start=bounded(options.start??1,1,999000,true),ref=engine==='cp2k'?frameOf(p):null;
  insist(frames.length&&frames.length<=240&&frames.reduce((s,f)=>s+f.atoms.length,0)<=100000&&groupName(group),
    '请选 1–240 帧、最多 10 万个位点，来源名用字母、数字和短横线。','Select 1–240 frames, at most 100,000 atoms in total. Use a short alphanumeric group name.');
  const settings=ref?{source:[...p.files],entry:p.main,stress}:
    {job:'static',meshMode:'manual',mesh:String(options.mesh??'1 1 1').trim().split(/[x\s,]+/).map(decimal),encut:bounded(options.encut??520,1,10000),writeCharge:false,writeWave:false};
  insist(ref||settings.mesh.length===3,'请给出三个 k 点分量。','Supply three mesh components.');
  const family=await digest(JSON.stringify(settings)),jobs=[],sets=[];
  const expected=ref?cp2kSettings(p):{mesh:settings.mesh,encut:settings.encut};
  for(const [i,original] of frames.entries()){
    const id='WBL'+String(start+i).padStart(4,'0');
    const {atoms,cell,pbc,step,index}=checkFrame(original),src=atoms.map(a=>({id:a.id,element:a.element,position:a.position}));
    const frame={cell,pbc,origin:[0,0,0],atoms:src,units:'angstrom',index:index??i,step:Number.isFinite(step)?step:null};
    const order=ref?atoms.map((_,j)=>j):speciesPlan(frame).flatMap(g=>g.indices);
    const job=assertJob({id,group,frame,engine,family,order,model,expected,stress:!!stress||!ref});
    let files;
    if(ref){
      insist(atoms.length===ref.atoms.length&&atoms.every((a,j)=>a.element===ref.atoms[j].element),
        '模板元素顺序不同，请先对齐 CP2K 模板。','Align the element order with the CP2K template first.');
      const copy={...frame,atoms:src.map((a,j)=>({...ref.atoms[j],position:a.position}))};
      const op=framePatch(p,copy,{project:id});
      files=forComparison(p,op,stress);
      const parsed=await reparse(p,files);
      insist(!parsed.error&&!solverChecks(parsed).length,'请先核对 CP2K 求解器与输入语法。','Check solver settings and CP2K syntax first.');
      insist(![...files.keys()].some(k=>/^POTCAR(?:\.|$)/i.test(k.split('/').at(-1))),
        '不能在输入中打包势文件。','Potential files cannot be bundled.');
    }else{
      const v=buildVaspProject(frame,{...settings,system:id});
      files=new Map(v.files.map(f=>[f.name,f.text]));
    }
    if(model!=='none'){
      const entries=prediction(job,model,options);
      job.predictor=await digest(entries[1][1].replaceAll(id,'WBL'));
      for(const [key,text] of entries){
        insist(!files.has(key),'预测文件名冲突。','Duplicate prediction filename.');
        files.set(key,text);
      }
    }
    job.hash=await digest(JSON.stringify(job));
    const name=id+'.json';
    insist(!files.has(name),'清单重名。','Duplicate manifest name.');
    files.set(name,jobFile([job]));
    jobs.push(job);sets.push([id,files]);
  }
  return {jobs,sets};
}
