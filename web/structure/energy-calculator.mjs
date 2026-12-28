import {cross,dot,isAngstrom} from './periodic-distance.mjs';
import {coordinateTransform} from './geometry-edit.mjs';
import {boundaryAxes,neighborTable} from './local-order.mjs';
import {supported,loadNEP89,nep89Kernel,modelName} from './nep89.mjs';

import {matterKernel,loadMatter,loadMatter5,matterName} from './mattersim.mjs';
import {elementStyle} from './visual/elements.mjs';
import {cspElements} from './potential-csp-index.mjs';
import {dpaElements} from './potential-dpa-index.mjs';
import {sourceFor} from './potential-sources.mjs';

function modelEntry(id,name,tag,cutoff,load,run,options={}){
  const version=sourceFor(id);
  return Object.freeze({id,name,tag,cutoff,load,run,version:version.version,digest:version.sha256,
    maxAtoms:10000,siteEnergies:true,elements:supported,...options});
}
function graph(id,name,tag,orb=false){
  if(id.startsWith('mace'))return modelEntry(id,name,tag,6,
    async progress=>(await import('./potential-mace.mjs')).loadMace(id,progress),
    async(...args)=>(await import('./potential-mace.mjs')).maceKernel(...args),{graph:true,maxAtoms:256});
  const load=async report=>(await import('./potential-runtime.mjs')).loadGraphModel(id,report);
  if(id.startsWith('csp'))return modelEntry(id,name,tag,6,load,async(...args)=>(await import('./potential-csp.mjs')).cspKernel(...args),
    {graph:true,maxAtoms:128,elements:cspElements(id)});
  if(id.startsWith('dpa'))return modelEntry(id,name,tag,6,load,async(...args)=>(await import('./potential-dpa.mjs')).dpaKernel(...args),
    {graph:true,maxAtoms:128,elements:dpaElements(id)});
  if(id==='chgnet')return modelEntry(id,name,tag,6,load,async(...args)=>(await import('./potential-chgnet.mjs')).chgnetKernel(...args),
    {graph:true,maxAtoms:256,magneticMoments:true});
  const run=async (...args)=>orb?(await import('./orb.mjs')).orbKernel(...args):(await import('./tuga.mjs')).tugaKernel(...args);
  return modelEntry(id,name,tag,orb?6:8,load,run,{graph:true,maxAtoms:256,siteEnergies:!orb,molecular:id==='orbmol'});
}
const matter=async (...args)=>({energies:matterKernel(...args)});
const officialModels=Object.freeze({
  nep89:modelEntry('nep89',modelName,'NEP89_20250409',6,loadNEP89,null,{angular:5}),
  mattersim:modelEntry('mattersim',matterName,'MatterSim_1M_v1.0.0',5,loadMatter,matter,{angular:4}),
  ms5:modelEntry('ms5','MatterSim · 5M v1.0.0','MatterSim_5M_v1.0.0',5,loadMatter5,matter,{angular:4,maxAtoms:2500}),
  macemp:graph('macemp','MACE-MP-0 · small','MACE_MP_0_small'),
  macempa:graph('macempa','MACE-MPA-0 · medium','MACE_MPA_0_medium'),
  maceomat:graph('maceomat','MACE-OMAT-0 · small','MACE_OMAT_0_small'),
  macematpes:graph('macematpes','MACE-MatPES-0 · PBE','MACE_MatPES_0_PBE'),
  csp6:graph('csp6','OpenCSP-L6','OpenCSP_L6'),
  csp12:graph('csp12','OpenCSP-L12','OpenCSP_L12'),
  csp24:graph('csp24','OpenCSP-L24','OpenCSP_L24'),
  dpa33omat:graph('dpa33omat','DPA-3.3 · OMat24','DPA_3.3_1M_Omat24'),
  dpa33csp:graph('dpa33csp','DPA-3.3 · OpenCSP','DPA_3.3_1M_MPGen_OpenCSP'),
  dpa32omat:graph('dpa32omat','DPA-3.2 · OMat24','DPA_3.2_5M_OMat24'),
  dpa32csp:graph('dpa32csp','DPA-3.2 · OpenCSP','DPA_3.2_5M_MPGen_OpenCSP'),
  chgnet:graph('chgnet','CHGNet · MPtrj','CHGNet_0.3.0_MPtrj'),
  tuga3d:graph('tuga3d','Tuga-FF · MatPES-3D','Tuga-FF_v1_MatPES-3D'),
  tuga:graph('tuga','Tuga-FF · MatPES-all','Tuga-FF_v1_MatPES-all'),
  tugamp:graph('tugamp','Tuga-FF · MP','Tuga-FF_v1_MP'),
  orbmpa:graph('orbmpa','Orb-v3 · MPA','Orb_v3_conservative_inf_MPA_20250404',true),
  orbomat:graph('orbomat','Orb-v3 · OMat','Orb_v3_conservative_inf_OMat_20250404',true),
  orbmol:graph('orbmol','OrbMol · OMol','OrbMol_v3_conservative_OMol_20250820',true)
});
export let potentials=officialModels;
// Local files use the same preflight and gradient path as the fixed models.
// Keep the download catalogue immutable. No local text supplies executable code.
export function setCustomModels(sources){
  const next={...officialModels};
  for(const source of sources){
    const {id,name,version,tag,cutoff,angular,elements,sha256:digest}=source;
    if(!/^local-[0-9a-f]{32}$/.test(id)||!elements.every(e=>supported.includes(e)))continue;
    let pending;
    const load=()=>pending??=import('./potential-custom.mjs').then(m=>m.loadCustom(source)).catch(e=>{pending=null;throw e;});
    const run=(weights,...args)=>weights.kernel(weights.data,...args);
    next[id]=Object.freeze({id,name,version,tag,cutoff,angular,elements,digest,load,run,local:true,
      maxAtoms:10000,siteEnergies:true,source});
  }
  potentials=sources.length?Object.freeze(next):officialModels;
}
export const pressureFactor=160.2176634;

const xyz=[0,1,2],zero=()=>[0,0,0],finite=v=>Number.isFinite(v)&&Math.abs(v)<1e10;
const vector=v=>Array.isArray(v)&&v.length===3&&xyz.every(i=>finite(v[i]));
const validAxes=v=>Array.isArray(v)&&v.length===3&&xyz.every(i=>typeof v[i]==='boolean');
const axesText=pbc=>pbc.map(x=>x?'T':'F').join(' ');
export const maxSites=10000;
const knownElements=new Set(supported);
function insist(ok,zh,en,code){
  if(!ok)throw Object.assign(Error(zh),{english:en,...(code?{code}:{})});
}

// Fail before reading model files or running any calculation. The supported
// element set is an adapter limit, never inferred from embedding row count.
export function modelOptions(model,{charge=0,multiplicity=1}={}){
  insist(typeof model==='string'&&Object.hasOwn(potentials,model),'请选择受支持的势函数版本。','Choose a supported potential version.');
  if(!potentials[model].molecular){
    insist(charge===0&&multiplicity===1,'该版本不接收电荷或自旋条件，请选择分子势。','This version does not accept charge or spin inputs. Choose a molecular potential.');
    return {};
  }
  insist(Number.isSafeInteger(charge)&&Math.abs(charge)<=50,'分子总电荷须为 −50 到 50 的整数。','Total molecular charge must be an integer from −50 to 50.');
  insist(Number.isSafeInteger(multiplicity)&&multiplicity>=1&&multiplicity<=100,
    '自旋多重度须为 1 到 100 的整数。','Spin multiplicity must be an integer from 1 to 100.');
  return {charge,multiplicity};
}
export function checkModel(frame,model,settings={}){
  const options=modelOptions(model,settings),p=potentials[model];
  const {pbc,atoms}=frame;
  insist(atoms.length<=p.maxAtoms,p.name+' 在本机最多支持 '+p.maxAtoms+' 个原子，请减小体系或选择轻量势。',
    p.name+' accepts up to '+p.maxAtoms+' atoms locally. Use a smaller structure or a lightweight model.');
  const missing=[...new Set(atoms.filter(a=>!p.elements.includes(a.element)).map(a=>a.element))].join(', ');
  insist(!missing,p.name+' 不支持这些元素 '+missing+'。请改选模型。',p.name+' does not support '+missing+'. Choose another model.');
  if(p.molecular){
    insist(!pbc.some(Boolean),'OrbMol 用于非周期分子，请先核对边界或改用材料势。',
      'OrbMol requires a nonperiodic molecule. Check the boundaries or choose a materials model.');
    const ne=atoms.reduce((s,a)=>s+elementStyle(a.element).z,0)-options.charge;
    insist(ne>=1&&options.multiplicity<=ne+1&&(ne+1-options.multiplicity)%2===0,
      '电荷对应 '+ne+' 个电子，请核对自旋多重度。偶数电子选奇数，奇数电子选偶数。',
      'Check spin multiplicity for '+ne+' electrons. Use an odd multiplicity for even electrons, and vice versa.');
  }
  const mode=settings.mode??(settings.task==='md'?settings.ensemble:settings.task);
  if(mode==='magnetic')insist(p.magneticMoments,'该模型不输出位点磁矩，请改用 CHGNet。','Select CHGNet for site magnetic moments.');
  if(mode==='scan'||mode==='npt')
    insist(pbc.every(Boolean),'体积扫描和恒压动力学需要三轴周期晶胞。非周期体系请改用单点或定容动力学。',
      'Volume scans and NPT require full periodicity. For open boundaries, use single point or fixed-volume MD.','boundary');
  return options;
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
  if(!current||!reference||current.model!==reference.model||current.modelDigest!==reference.modelDigest||current.charge!==reference.charge||current.multiplicity!==reference.multiplicity||current.composition!==reference.composition||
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
export async function calculate(frame,{boundary='frame',model='nep89',progress,...settings}={}){
  insist(typeof model==='string'&&Object.hasOwn(potentials,model),'请选择此计算器支持的势函数。','Choose a potential supported by this calculator.');
  const potential=potentials[model];
  const f=calculatorFrame(frame,boundary),{atoms,pbc,cell}=f,n=atoms.length;
  const options=checkModel(f,model,settings);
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
  try{weights=await potential.load(v=>progress?.(.16+.04*v));}
  catch(e){if(e?.english)throw e;insist(false,'无法校验势文件。请在势函数中心检查该版本或重新获取。','Cannot verify this model. Check the version or get it again from the model library.');}
  const forces=atoms.map(zero),strain=xyz.map(zero),warnings=new Set();
  let minDistance=Infinity,energies,magmoms;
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
  let energy;
  if(potential.run){
    const input=potential.graph?species.map(e=>elementStyle(e).z):species;
    ({energies,energy,magmoms}=await potential.run(weights,input,getShell,gradient,v=>progress?.(.2+.8*v),warnings,options));
  }else{
    const kernel=nep89Kernel(weights,species);
    energies=atoms.map((_,i)=>{
      if(!(i%32))progress?.(.2+.8*i/n);
      return kernel(i,getShell(i),(edge,dx,dy,dz)=>gradient(i,edge,dx,dy,dz));
    });
  }
  if(potential.magneticMoments)insist(magmoms?.length===n&&magmoms.every(v=>finite(v)&&v>=0),
    '磁矩预测含无效值。','Invalid magnetic moment prediction.');
  energy??=energies.reduce((s,v)=>s+v,0);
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
  return {frame:f,model:potential.name,modelId:model,modelDigest:potential.digest,
    ...(potential.local?{modelTag:potential.tag,modelVersion:potential.version}:{}),...options,composition:composition(f),pbc,energy,energies,...(magmoms?{magmoms:Array.from(magmoms)}:{}),meanEnergy:energy/n,forces,magnitudes,
    maxForce,maxIndex:magnitudes.indexOf(maxForce),rmsForce,netForce,volume,stress,pressure,
    minDistance:Number.isFinite(minDistance)?minDistance:null,warnings:[...warnings]};
}

// ASE expects energy in eV, positions in Å and Cartesian tensile stress in
// eV/Å³. Do not project the forces onto the structure's editing constraints.
export function energyXyz(r,{step,timeFs}={}){
  const {atoms,origin,cell,pbc}=r.frame;
  const velocity=timeFs!=null;
  // Some ExtXYZ readers store integer properties as int32. Keep large tags
  // verbatim alongside unambiguous new row IDs in that case.
  const longIds=atoms.some(a=>+a.id>2147483647);
  const header=['Properties=species:S:1:pos:R:3:id:I:1:forces:R:3'+(r.energies?':energies:R:1':'')+(r.magmoms?':moment_abs_muB:R:1':'')+(velocity?':velocity:R:3':'')+(longIds?':source_id:S:1':''),
    'pbc="'+axesText(pbc)+'"','energy='+r.energy,'model="'+(r.modelTag??potentials[r.modelId].tag)+'"','force_units="eV/Angstrom"','length_units=angstrom'];
  if(r.modelDigest)header.push('model_sha256='+r.modelDigest);
  if(r.charge!=null)header.push('charge='+r.charge,'multiplicity='+r.multiplicity);
  if(step!=null)header.push('step='+step);
  if(velocity)header.push('time_fs='+timeFs,'velocity_units="Angstrom/fs"');
  if(cell)header.push('Lattice="'+cell.flat().join(' ')+'"');
  if(origin.some(x=>x!==0))header.push('Origin="'+origin.join(' ')+'"');
  if(r.stress)header.push('stress="'+r.stress.flat().join(' ')+'"');
  return [atoms.length,header.join(' '),...atoms.map((a,i)=>
    [a.element,...a.position,longIds?i+1:a.id,...r.forces[i],...(r.energies?[r.energies[i]]:[]),...(r.magmoms?[r.magmoms[i]]:[]),...(velocity?a.velocity:[]),...(longIds?[a.id]:[])].join(' ')),''].join('\n');
}

export function energyTable(r,reference){
  const {atoms,cell,origin,pbc}=r.frame,delta=energyDifference(r,reference);
  const header=['model '+(r.modelTag??potentials[r.modelId].tag),r.charge!=null?'prediction molecular charge '+r.charge+' multiplicity '+r.multiplicity+' unprojected_forces':'prediction geometry_only unprojected_forces',
    'pbc '+axesText(pbc),'origin_A '+origin.join(' '),'composition '+r.composition,
    'potential_energy_eV '+r.energy,'energy_per_atom_eV '+r.meanEnergy,
    'max_force_eV_per_A '+r.maxForce,'rms_force_norm_eV_per_A '+r.rmsForce,
    'net_force_eV_per_A '+r.netForce.join(' ')];
  if(r.modelDigest)header.push('model_sha256 '+r.modelDigest);
  if(cell)header.push('lattice_vectors_A '+cell.flat().join(' '));
  if(r.stress)header.push('stress_eV_per_A3_tension_positive_xx_xy_xz_yx_yy_yz_zx_zy_zz '+r.stress.flat().join(' '),
    'potential_pressure_GPa '+r.pressure);
  if(delta!=null)header.push('reference_energy_eV '+reference.energy,'delta_energy_eV '+delta);
  if(r.warnings.length)header.push('warnings '+r.warnings.join(' '));
  header.push('index\tid\telement\tx_A\ty_A\tz_A\t'+(r.energies?'site_eV\t':'')+(r.magmoms?'moment_abs_muB\t':'')+'Fx_eV_per_A\tFy_eV_per_A\tFz_eV_per_A\tF_norm_eV_per_A');
  return [...header.map(line=>'# '+line),...atoms.map((a,i)=>
    [i+1,a.id,a.element,...a.position,...(r.energies?[r.energies[i]]:[]),...(r.magmoms?[r.magmoms[i]]:[]),...r.forces[i],r.magnitudes[i]].join('\t')),''].join('\n');
}
