import {buildCp2kInput,cp2kKindLabel} from './cp2k-builder.mjs';
import {coordinateTransform,knownPeriodicAxes} from './geometry-edit.mjs';
import {nearestImageSolver,sub,norm} from './visual/bonds.mjs';
import {decimalFormatter} from './precision.mjs';

export const hartreeEv=27.211386245988;
const closeCell=(a,b)=>a.every((axis,i)=>axis.every((n,j)=>Math.abs(n-b[i][j])<1e-6));
const unitsValid=frame=>frame?.atoms?.length && (!frame.units || frame.units==='angstrom');
export function prepareCp2kNeb(start,end,{images=7,minimumImage=true,confirmOrder=false}={}) {
  if (!unitsValid(start) || !unitsValid(end)) throw Error('选择长度单位明确的两个端点。');
  if (!Number.isSafeInteger(images) || images<3 || images>32) throw Error('总图像数需要是 3 至 32。');
  if (!start.cell || !end.cell || !closeCell(start.cell,end.cell)) throw Error('此入口使用固定晶胞的 NEB，请先统一两个端点的晶胞。');
  coordinateTransform(start.cell);
  const axes=knownPeriodicAxes(start), finishAxes=knownPeriodicAxes(end);
  if (axes.some((yes,i)=>yes!==finishAxes[i]) || start.pbcKnown?.includes(false) || end.pbcKnown?.includes(false))
    throw Error('请核对两个端点的周期边界。');
  if (start.atoms.length!==end.atoms.length) throw Error('端点原子数不一致。');
  const unique=new Map(end.atoms.map(atom=>[String(atom.id),atom]));
  const uniqueStart=new Set(start.atoms.map(atom=>String(atom.id))).size===start.atoms.length;
  const trustIds=start.explicitIds===true && end.explicitIds===true && unique.size===end.atoms.length && uniqueStart;
  if (!trustIds && !confirmOrder) throw Error('需要确认两个端点的原子顺序一一对应。');
  const solve=nearestImageSolver(start.cell,axes);
  const map=start.atoms.map((atom,i)=>{
    const next=trustIds ? unique.get(String(atom.id)) : end.atoms[i];
    if (!next || next.element!==atom.element || cp2kKindLabel(next)!==cp2kKindLabel(atom))
      throw Error('端点原子 '+(i+1)+' 的元素、KIND 或 ID 对应关系不一致。');
    const delta=sub(sub(next.position,end.origin ?? [0,0,0]),sub(atom.position,start.origin ?? [0,0,0]));
    const image=minimumImage ? solve(delta) : {delta,length:norm(delta),shift:[0,0,0]};
    if (!image || !image.delta.every(Number.isFinite)) throw Error('无法计算端点间的位移。');
    return image;
  });
  const max=map.reduce((greatest,item)=>Math.max(greatest,item.length),0);
  if (!(max>1e-7)) throw Error('两个端点的坐标重合。');
  function frameAt(index) {
    const fraction=index/(images-1);
    return {...start,atoms:start.atoms.map((atom,i)=>({...atom,position:atom.position.map((n,j)=>n+map[i].delta[j]*fraction)}))};
  }
  return {count:images,max,wrapped:map.filter(item=>item.shift?.some(n=>n)).length,frameAt,
    shifted:map.map(item=>item.shift)};
}

export function buildCp2kNeb(start,plan,options,{type='CI-NEB',spring=.02,processors=1,constraintBasis}={}) {
  if (!['IT-NEB','CI-NEB','D-NEB','B-NEB'].includes(type)) throw Error('请选择 BAND 路径方法。');
  if (!Number.isFinite(spring) || spring<=0 || !Number.isSafeInteger(processors) || processors<1 || processors>4096)
    throw Error('弹簧常数需为正数，每个图像的进程数需为 1 至 4096。');
  if (options.restartFile || options.collective?.length) throw Error('请先清除生成器里的结构续跑文件和集体约束，再生成 NEB。');
  if (knownPeriodicAxes(start).some((yes,i)=>yes!==options.periodic.includes('XYZ'[i])))
    throw Error('生成器设置的周期边界与插值端点不同，请在「体系」中统一。');
  const replicaName=i=>'replica-'+String(i+1).padStart(2,'0')+'.xyz';
  const base=buildCp2kInput(start,{...options,run:'ENERGY_FORCE'},{constraintBasis,
    runFiles:[options.project+'.inp','README.txt',...Array.from({length:plan.count},(_,i)=>replicaName(i))]});
  const decimals=decimalFormatter(+options.precision);
  const files=[],replicas=[];
  for (let i=0;i<plan.count;i++) {
    const name=replicaName(i);
    const frame=plan.frameAt(i);
    files.push({name,text:frame.atoms.length+'\nNEB image '+(i+1)+'\n'+frame.atoms.map(atom=>
      cp2kKindLabel(atom)+' '+atom.position.map((n,j)=>decimals(n-(frame.origin?.[j] ?? 0))).join(' ')).join('\n')+'\n'});
    replicas.push('    &REPLICA','      COORD_FILE_NAME '+name,'    &END REPLICA');
  }
  const fixed=new Map();
  for (const [i,atom] of start.atoms.entries()) {
    const axes=['X','Y','Z'].filter((axis,k)=>atom.movable?.[k]===false).join('');
    if (!axes) continue;
    if (!fixed.has(axes)) fixed.set(axes,[]);
    fixed.get(axes).push(i+1);
  }
  const fixedText=fixed.size ? ['  &CONSTRAINT',...[...fixed].flatMap(([axes,atoms])=>[
    '    &FIXED_ATOMS','      COMPONENTS_TO_FIX '+axes,...Array.from({length:Math.ceil(atoms.length/20)},(_,i)=>
      '      LIST '+atoms.slice(i*20,i*20+20).join(' ')),'    &END FIXED_ATOMS'
  ]),'  &END CONSTRAINT'] : [];
  const motion=['&MOTION','  &BAND','    BAND_TYPE '+type,'    NUMBER_OF_REPLICA '+plan.count,
    '    NPROC_REP '+processors,'    K_SPRING '+spring,'    ALIGN_FRAMES FALSE','    ROTATE_FRAMES FALSE',...replicas,
    '    &OPTIMIZE_BAND','      OPTIMIZE_END_POINTS FALSE','    &END OPTIMIZE_BAND',
    '    &ENERGY ON','    &END ENERGY','  &END BAND',...fixedText,
    '  &PRINT','    &TRAJECTORY ON','    &END TRAJECTORY','  &END PRINT','&END MOTION'];
  const text=base.text.replace(/\bRUN_TYPE ENERGY_FORCE\b/,'RUN_TYPE BAND')+'\n'+motion.join('\n')+'\n';
  files.unshift({name:options.project+'.inp',text});
  files.push({name:'README.txt',text:'CP2K 9.1 / '+type+'\n从本目录运行 '+options.project+'.inp。各 replica XYZ 按顺序一一对应。\n' +
    '初始路径采用端点线性插值。查看结果时在 CP2K 计算分析中选择 NEB 能量剖面。\n'});
  return {files,text};
}

export function cp2kNebProfile(band) {
  let distance=0;
  return band.energies.map((energy,i)=>{
    if (i) distance+=band.distances[i-1];
    return {replica:i+1,energy,relative:(energy-band.energies[0])*hartreeEv,distance};
  });
}
