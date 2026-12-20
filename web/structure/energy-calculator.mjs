import {cross,dot,isAngstrom} from './periodic-distance.mjs';
import {coordinateTransform} from './geometry-edit.mjs';
import {boundaryAxes,neighborTable} from './local-order.mjs';
import {supported,loadNEP89,nep89Kernel,modelName} from './nep89.mjs';

import {matterKernel,loadMatter,matterName} from './mattersim.mjs';

export const potentials=Object.freeze({
  nep89:Object.freeze({name:modelName,tag:'NEP89_20250409',cutoff:6,angular:5,load:loadNEP89}),
  mattersim:Object.freeze({name:matterName,tag:'MatterSim_1M_v1.0.0',cutoff:5,angular:4,load:loadMatter})
});
export const pressureFactor=160.2176634;

const xyz=[0,1,2],zero=()=>[0,0,0],finite=v=>Number.isFinite(v)&&Math.abs(v)<1e10;
const vector=v=>Array.isArray(v)&&v.length===3&&xyz.every(i=>finite(v[i]));
const validAxes=v=>Array.isArray(v)&&v.length===3&&xyz.every(i=>typeof v[i]==='boolean');
const axesText=pbc=>pbc.map(x=>x?'T':'F').join(' ');
export const maxSites=10000;
const knownElements=new Set(supported);
function insist(ok,zh,en){
  if(!ok)throw Object.assign(Error(zh),{english:en});
}

export function calculatorAxes(frame,boundary='frame'){
  if(validAxes(boundary))return boundary.slice();
  const known=!frame?.lammps&&!frame?.pbcKnown||xyz.every(i=>frame?.pbcKnown?.[i]===true);
  const explicit=validAxes(frame?.pbc)||frame?.pbc==null&&!frame?.cell;
  insist(boundary==='open'||boundary==='periodic'||(boundary==='frame'&&known&&explicit),
    '结构的周期边界不明确，请手动指定三个方向。','Select all three boundary flags explicitly. The frame has uncertain periodicity.');
  insist(boundary==='open'||frame?.cell||!(boundary==='periodic'||frame?.pbc?.some(Boolean)),
    '周期边界需要晶胞。','A cell is required for periodic boundaries.');
  return boundaryAxes(frame,boundary);
}

// Copy only model inputs and site identity. Never send a source file, stored
// results, user path, selection or editor state to the computation worker.
export function calculatorFrame(frame,boundary='frame'){
  insist(isAngstrom(frame),'请先确认长度单位为 Å。','Confirm the coordinate units in Å first.');
  const src=frame?.atoms;
  insist(Array.isArray(src)&&src.length&&src.length<=maxSites,
    '单点计算支持 1 到 10,000 个原子。','Use between 1 and 10,000 atoms per single point.');
  const pbc=calculatorAxes(frame,boundary),origin=frame.origin??zero();
  insist(vector(origin),'晶胞原点无效。','Invalid cell origin.');
  let cell=null;
  if(frame.cell!=null||pbc.some(Boolean)){
    let valid=Array.isArray(frame.cell)&&frame.cell.length===3&&xyz.every(i=>vector(frame.cell[i]));
    if(valid)try{coordinateTransform(frame.cell);}catch{valid=false;}
    insist(valid,'请检查晶胞，三个晶格矢量须线性无关。','Check the cell. Three independent lattice vectors are required.');
    cell=frame.cell.map(v=>v.slice());
  }
  const ids=new Set(),auto=src.every(a=>a?.id==null);
  const atoms=src.map((a,i)=>{
    const id=auto?i+1:a?.id;
    insist((typeof id==='string'||Number.isSafeInteger(id))&&/^(0|[1-9]\d{0,18})$/.test(id)&&!ids.has(String(id)),
      '请检查原子 ID，须为唯一非负整数。','Use unique, nonnegative integer atom IDs.');
    ids.add(String(id));
    insist(vector(a?.position),'原子 #'+(i+1)+' 的坐标无效。','Invalid coordinates for atom #'+(i+1)+'.');
    insist((a.occupancy===undefined||a.occupancy===1)&&!a.ghost&&!a.mixed,
      '原子 #'+(i+1)+' 需要完整占位和明确的单一元素。','Atom #'+(i+1)+' needs one real, fully occupied species.');
    const element=a.element;
    insist(knownElements.has(element),'原子 #'+(i+1)+' 的元素未识别或超出模型范围，请核对元素与类型映射。',
      'Unknown or unsupported element at atom #'+(i+1)+'. Check the element and type map.');
    return {id,element,position:a.position.slice()};
  });
  return {units:'angstrom',atoms,origin:origin.slice(),pbc,cell};
}

export function composition(frame){
  const counts=new Map();
  for(const {element} of frame.atoms)counts.set(element,(counts.get(element)||0)+1);
  return [...counts.keys()].sort().map(k=>k+(counts.get(k)>1?counts.get(k):'')).join('');
}

export function energyDifference(current,reference){
  if(!current||!reference||current.model!==reference.model||current.composition!==reference.composition||
      !current.pbc.every((v,i)=>v===reference.pbc[i]))return null;
  return current.energy-reference.energy;
}

function checkShell(warnings,shell,i,potential){
  let min=Infinity,angular=0;
  for(const {r} of shell){
    min=Math.min(min,r);
    if(r<5)angular++;
  }
  insist(min>=.1,'原子 #'+(i+1)+' 的最近距离小于 0.1 Å，请核对坐标与周期边界。',
    'Nearest distance below 0.1 Å at atom #'+(i+1)+'. Check coordinates and periodicity.');
  if(min<.6)warnings.add('close');
  if(min>=potential.cutoff)warnings.add('isolated');
  if(potential===potentials.nep89&&(shell.length>274||angular>158))warnings.add('dense');
  return min;
}

// A single energy derivative on the directed edge i → j acts on both sites.
// With homogeneous strain the image moves with the cell. A self-image thus
// contributes to stress even though its net Cartesian force is exactly zero.
export async function calculate(frame,{boundary='frame',model='nep89',progress}={}){
  insist(typeof model==='string'&&Object.hasOwn(potentials,model),'请选择内置势函数。','Choose a built-in potential.');
  const potential=potentials[model];
  const f=calculatorFrame(frame,boundary),{atoms,pbc,cell}=f,n=atoms.length;
  progress?.(0);
  let neighbors;
  try{neighbors=neighborTable(f,potential.cutoff,pbc,v=>progress?.(.15*v),1024);}
  catch(e){
    if(/重合/.test(e.message))insist(false,'存在重合原子，请检查坐标与周期镜像。',
      'Atoms coincide. Check coordinates and periodic images.');
    insist(false,'近邻搜索失败，请检查晶胞、原子密度或减小体系。','Neighbor search failed. Check the cell and density, or reduce the system size.');
  }
  progress?.(.16);
  let weights;
  try{weights=await potential.load();}
  catch{insist(false,'无法读取或校验内置模型，请检查软件安装。','Cannot load or verify the built-in model. Check the installation.');}
  const forces=atoms.map(zero),strain=xyz.map(zero),warnings=new Set();
  let minDistance=Infinity,energies;
  function getShell(i){
    const shell=neighbors.shell(i);
    minDistance=Math.min(minDistance,checkShell(warnings,shell,i,potential));
    return shell;
  }
  function gradient(i,{x,y,z,j},fx,fy,fz){
    const a=forces[i],b=forces[j];
    if(i!==j){
      a[0]+=fx;a[1]+=fy;a[2]+=fz;
      b[0]-=fx;b[1]-=fy;b[2]-=fz;
    }
    strain[0][0]+=x*fx;strain[0][1]+=x*fy;strain[0][2]+=x*fz;
    strain[1][0]+=y*fx;strain[1][1]+=y*fy;strain[1][2]+=y*fz;
    strain[2][0]+=z*fx;strain[2][1]+=z*fy;strain[2][2]+=z*fz;
  }
  const species=atoms.map(a=>a.element);
  if(model==='mattersim'){
    energies=matterKernel(weights,species,getShell,gradient,v=>progress?.(.2+.8*v));
  }else{
    const kernel=nep89Kernel(weights,species);
    energies=atoms.map((_,i)=>{
      if(!(i%32))progress?.(.2+.8*i/n);
      return kernel(i,getShell(i),(edge,dx,dy,dz)=>gradient(i,edge,dx,dy,dz));
    });
  }
  const energy=energies.reduce((s,v)=>s+v,0);
  const magnitudes=forces.map(v=>Math.hypot(...v)),maxForce=Math.max(...magnitudes);
  const netForce=forces.reduce((sum,v)=>sum.map((x,k)=>x+v[k]),zero());
  const rmsForce=Math.sqrt(magnitudes.reduce((s,m)=>s+m*m,0)/n);
  const volume=pbc.every(Boolean)?Math.abs(dot(cell[0],cross(cell[1],cell[2]))):null;
  const stress=volume==null?null:xyz.map(i=>xyz.map(j=>(strain[i][j]+strain[j][i])/(2*volume)));
  const pressure=stress?-pressureFactor*(stress[0][0]+stress[1][1]+stress[2][2])/3:null;
  insist([energy,maxForce,rmsForce,...netForce,...(stress?[pressure,...stress.flat()]:[])].every(Number.isFinite),
    '结果超出数值范围，请检查原子位置与晶胞。','Result outside numerical range. Check atomic positions and cell.');
  if(pressure>1000)warnings.add('extreme');
  if(!pbc.every(Boolean))warnings.add('nonbulk');
  progress?.(1);
  return {frame:f,model:potential.name,modelId:model,composition:composition(f),pbc,energy,energies,meanEnergy:energy/n,forces,magnitudes,
    maxForce,maxIndex:magnitudes.indexOf(maxForce),rmsForce,netForce,volume,stress,pressure,
    minDistance:Number.isFinite(minDistance)?minDistance:null,warnings:[...warnings]};
}

// ASE expects energy in eV, positions in Å and Cartesian tensile stress in
// eV/Å³. Do not project the forces onto the structure's editing constraints.
export function energyXyz(r){
  const {atoms,origin,cell,pbc}=r.frame;
  // Some ExtXYZ readers store integer properties as int32. Keep large tags
  // verbatim alongside unambiguous new row IDs in that case.
  const longIds=atoms.some(a=>+a.id>2147483647);
  const header=['Properties=species:S:1:pos:R:3:id:I:1:forces:R:3:energies:R:1'+(longIds?':source_id:S:1':''),
    'pbc="'+axesText(pbc)+'"','energy='+r.energy,'model="'+potentials[r.modelId].tag+'"','force_units="eV/Angstrom"','length_units=angstrom'];
  if(cell)header.push('Lattice="'+cell.flat().join(' ')+'"');
  if(origin.some(x=>x!==0))header.push('Origin="'+origin.join(' ')+'"');
  if(r.stress)header.push('stress="'+r.stress.flat().join(' ')+'"');
  return [atoms.length,header.join(' '),...atoms.map((a,i)=>
    [a.element,...a.position,longIds?i+1:a.id,...r.forces[i],r.energies[i],...(longIds?[a.id]:[])].join(' ')),''].join('\n');
}

export function energyTable(r,reference){
  const {atoms,cell,origin,pbc}=r.frame,delta=energyDifference(r,reference);
  const header=['model '+potentials[r.modelId].tag,'prediction geometry_only unprojected_forces',
    'pbc '+axesText(pbc),'origin_A '+origin.join(' '),'composition '+r.composition,
    'potential_energy_eV '+r.energy,'energy_per_atom_eV '+r.meanEnergy,
    'max_force_eV_per_A '+r.maxForce,'rms_force_norm_eV_per_A '+r.rmsForce,
    'net_force_eV_per_A '+r.netForce.join(' ')];
  if(cell)header.push('lattice_vectors_A '+cell.flat().join(' '));
  if(r.stress)header.push('stress_eV_per_A3_tension_positive_xx_xy_xz_yx_yy_yz_zx_zy_zz '+r.stress.flat().join(' '),
    'potential_pressure_GPa '+r.pressure);
  if(delta!=null)header.push('reference_energy_eV '+reference.energy,'delta_energy_eV '+delta);
  if(r.warnings.length)header.push('warnings '+r.warnings.join(' '));
  header.push('index\tid\telement\tx_A\ty_A\tz_A\tsite_eV\tFx_eV_per_A\tFy_eV_per_A\tFz_eV_per_A\tF_norm_eV_per_A');
  return [...header.map(line=>'# '+line),...atoms.map((a,i)=>
    [i+1,a.id,a.element,...a.position,r.energies[i],...r.forces[i],r.magnitudes[i]].join('\t')),''].join('\n');
}
