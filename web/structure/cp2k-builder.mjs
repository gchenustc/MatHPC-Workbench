import {cp2kKinds} from './cp2k-basis.mjs';
import {exportCp2kPair} from './cp2k-input.mjs';
import {coordinateTransform} from './geometry-edit.mjs';
import {checkedCp2kPath,cp2kCollectiveText} from './cp2k-workflows.mjs';
import {cp2kMotionOutputs,cp2kMotionPrintKeys,cp2kPrintActive,cp2kPrintLevels,cp2kRestartReview,parseCp2kBandPath} from './cp2k-delivery.mjs';
import {cross,dot,norm} from './visual/bonds.mjs';

const validToken=/^[\w.+-]+$/;
const axisKeys=['X','Y','Z'];
const cellConstraints=['NONE','X','Y','Z','XY','XZ','YZ'];
const bohrAngstrom=.529177210903, hartreeEv=27.211386245988;
const pressureBar={bar:1,kbar:1000,pa:1e-5,kpa:.01,mpa:10,gpa:10000,atm:1.01325};
const energyRy={ry:1,rydberg:1,hartree:2,ha:2,au:2,'a.u.':2,ev:2/hartreeEv};
const timeFs={fs:1,ps:1000,as:.001};
const lengthBohr={bohr:1,au:1,'a.u.':1,angstrom:1/bohrAngstrom,ang:1/bohrAngstrom,nm:10/bohrAngstrom};
const lengthAngstrom={bohr:bohrAngstrom,au:bohrAngstrom,'a.u.':bohrAngstrom,angstrom:1,ang:1,nm:10};
const forceAtomic={au:1,'a.u.':1};
for (const [energy,toRy] of Object.entries(energyRy)) for (const [length,toBohr] of Object.entries(lengthBohr)) {
  const factor=toRy/(2*toBohr);
  for (const unit of [energy+'/'+length,energy+'*'+length+'^-1',length+'^-1*'+energy]) forceAtomic[unit]=factor;
}
const section=(name,body)=>['&'+name,...body.map(line=>'  '+line),'&END '+name.split(' ')[0]];
const number=(value,label,min,max,integer=false)=>{
  if (value==='' || value==null || !Number.isFinite(+value) || +value<min || +value>max || integer && !Number.isSafeInteger(+value))
    throw Error(label+'必须是 '+min+' 至 '+max+' 之间的'+(integer ? '整数。' : '数值。'));
  return +value;
};
const isAligned=cell=>cell.every((v,i)=>v.every((component,j)=>i===j || Math.abs(component)<1e-9));
const lengths=frame=>frame.cell?.map(v=>Math.hypot(...v));
export const cp2kKindLabel=atom=>atom.label && /^[A-Za-z][\w+-]*$/.test(atom.label) ? atom.label : atom.element;
const quoted=s=>'"'+s+'"';
const runTypes=['ENERGY','ENERGY_FORCE','GEO_OPT','CELL_OPT','MD','VIBRATIONAL_ANALYSIS'];
const ensembles=['NVE','NVT','NPT_I','NPT_F'];
const functionals=['PBE','BLYP','PADE','PBE0','HSE06'];
export const cp2kIsHybrid=value=>value==='PBE0' || value==='HSE06';

export function cp2kGeometryKinds(frame) {
  const kinds=new Map();
  for (const atom of frame.atoms) {
    const name=cp2kKindLabel(atom);
    if (!atom.element || atom.element==='X' || !name) throw Error('结构含未映射元素，请先补齐元素。');
    const previous=kinds.get(name);
    if (previous && previous.element!==atom.element) throw Error('种类 '+name+' 被用于不同元素，请调整其标签。');
    if (previous) previous.count++;
    else kinds.set(name,{name,element:atom.element,count:1});
  }
  return [...kinds.values()];
}
export function suggestedCp2kBox(frame) {
  const existing=lengths(frame);
  if (existing) return existing;
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
  for (const atom of frame.atoms) for (let i=0;i<3;i++) {
    min[i]=Math.min(min[i],atom.position[i]);max[i]=Math.max(max[i],atom.position[i]);
  }
  return min.map((x,i)=>Math.max(12,Math.ceil(max[i]-x+12)));
}
// Optional controls deliberately omit unspecified keywords so opening the new
// panels does not change an existing Workbench calculation or its ZIP bytes.
const tuningDefaults={
  dispersionModel:'DFTD3(BJ)',bfgsTrustRadius:'',lbfgsHistory:'',
  ngrids:'',progressionFactor:'',epsDefault:'',epsPgfOrb:'',epsGvgRspace:'',
  otMinimizer:'DIIS',otLineSearch:'',otPreconditioner:'FULL_SINGLE_INVERSE',otEnergyGap:'',otGapUnit:'Ha',
  outerScf:false,outerEpsScf:1e-6,outerMaxScf:10,
  mixingMethod:'BROYDEN_MIXING',pulayAlpha:0,pulayBeta:1,pulayHistory:4,
  thermostatType:'CSVR',noseLength:3,noseMts:2,noseTime:1000
};
const realSpaceDefaults={
  moCubes:false,moHomo:1,moLumo:1,moAddedMos:'',moStrideX:2,moStrideY:2,moStrideZ:2,
  elfCube:false,elfStrideX:2,elfStrideY:2,elfStrideZ:2,elfDensityCutoff:1e-10
};
const choices={
  dispersionModel:['DFTD3(BJ)','DFTD3'],
  otMinimizer:['CG','DIIS'],otLineSearch:['','2PNT','3PNT','GOLD'],
  otPreconditioner:['FULL_ALL','FULL_SINGLE_INVERSE','FULL_KINETIC'],
  otGapUnit:['Ha','eV'],mixingMethod:['BROYDEN_MIXING','PULAY_MIXING'],thermostatType:['CSVR','NOSE']
};

function restoreTuning(options,source) {
  if (!source) return;
  options.reviewTuning=Boolean(source.review) || typeof source!=='object' || Array.isArray(source);
  for (const key of Object.keys(tuningDefaults)) {
    const raw=source[key];
    if (raw==null || raw==='') continue;
    if (key==='outerScf') {
      if (typeof raw!=='boolean') options.reviewTuning=true;
      options[key]=raw===true;
    }
    else if (choices[key]) {
      const value=typeof raw==='string' && choices[key].find(name=>name.toUpperCase()===raw.toUpperCase());
      if (value) options[key]=value;
      else options.reviewTuning=true;
    } else {
      const value=['number','string'].includes(typeof raw) ? withUnit(raw,key==='noseTime' ? timeFs : {}) : NaN;
      if (!Number.isFinite(value)) {
        options.reviewTuning=true;
        options.unconverted=true;
        options[key]='';
      } else if (key==='otEnergyGap' && value<0) {
        // The engine's negative sentinel requests the preconditioner's default.
        options[key]='';
      } else options[key]=value;
    }
  }
  if (options.otMinimizer!=='CG' && options.otLineSearch ||
      options.otPreconditioner==='FULL_KINETIC' && options.otEnergyGap!=='' ||
      options.thermostatType==='NOSE' && options.ensemble!=='NVT') options.reviewTuning=true;
  if (options.ensemble!=='NVT') options.thermostatType='CSVR';
}

export function defaultCp2kOptions(frame,project='structure',previous) {
  const known=frame.cell && (!frame.pbcKnown || frame.pbcKnown.every(Boolean));
  const periodic=known ? axisKeys.filter((_,i)=>frame.pbc?.[i]).join('') || 'NONE' : frame.cell ? '' : 'NONE';
  const options={...tuningDefaults,...realSpaceDefaults,project:(previous?.project || project).replace(/[^\w.-]/g,'_').replace(/^[^a-z\d]+/i,'').slice(0,56) || 'structure',
    run:'ENERGY_FORCE',print:'MEDIUM',periodic,box:suggestedCp2kBox(frame),functional:'PBE',
    solver:'diagonalization',cutoff:350,relativeCutoff:50,epsScf:1e-6,maxScf:100,charge:0,multiplicity:1,
    kpoints:[1,1,1],basisFile:'BASIS_MOLOPT',potentialFile:'GTH_POTENTIALS',overrides:Object.create(null),
    admm:false,auxBasisFile:'BASIS_ADMM',hfxMemory:512,hfxScreen:1e-8,hfxRadius:'',hfxTable:'t_c_g.dat',
    addedMos:20,smearing:false,electronicTemperature:300,unrestricted:false,mixingAlpha:.4,broydenHistory:8,
    dispersion:false,dispersionFile:'dftd3.dat',collective:[],restartFile:'',wavefunction:'',restartPositions:false,
    restartCell:false,restartVelocities:false,restartCounters:false,restartThermostat:false,restartBarostat:false,
    optimizer:'BFGS',iterations:100,maxForce:4.5e-4,rmsForce:3e-4,maxDr:.003,rmsDr:.0015,
    steps:1000,timestep:.5,ensemble:'NVT',temperature:300,thermostatTime:100,pressure:1,barostatTime:1000,
    stride:10,printForce:false,printStress:false,printTraj:true,printEnergy:true,printCell:true,
    trajectoryFormat:'inherit',printVelocity:false,
    printRestart:true,printRestartHistory:false,printIntervals:{printRestart:20,printRestartHistory:100},
    poisson:'AUTO',keepAngles:false,cellConstraint:'NONE',pressureTolerance:100,
    mulliken:false,hirshfeld:false,pdos:false,cube:false,espCube:false,cubeStride:2,
    band:false,bandPath:'',bandPoints:20,bandMos:0,precision:10,vibrationDx:.01,vibrationIr:false};
  if (!previous) return options;
  const values={run:previous.runType,ensemble:previous.ensemble,print:previous.print,functional:previous.functional,
    optimizer:previous.optimizer,cellConstraint:previous.cellConstraint};
  const allowed={run:runTypes,ensemble:ensembles,
    print:['SILENT','LOW','MEDIUM','HIGH','DEBUG'],functional:functionals,optimizer:['BFGS','LBFGS','CG'],cellConstraint:cellConstraints};
  for (const [key,value] of Object.entries(values)) if (allowed[key].includes(value?.toUpperCase())) options[key]=value.toUpperCase();
  restoreTuning(options,previous.tuning);
  if (previous.realSpaceCubes) {
    const {mo,elf,reviewMo,reviewElf}=previous.realSpaceCubes;
    if (mo) {
      options.moCubes=true;options.moHomo=mo.nHomo;options.moLumo=mo.nLumo;
      options.moAddedMos=mo.added;
      axisKeys.forEach((axis,index)=>{options['moStride'+axis]=mo.strides[index];});
    }
    if (elf) {
      options.elfCube=true;options.elfDensityCutoff=elf.densityCutoff;
      axisKeys.forEach((axis,index)=>{options['elfStride'+axis]=elf.strides[index];});
    }
    options.reviewMoCubes=Boolean(reviewMo);
    options.reviewElfCube=Boolean(reviewElf);
  }
  for (const key of ['reviewDispersion','reviewOptimization','reviewVibration']) options[key]=previous[key]===true;
  if (typeof previous.vibrationIr==='boolean') options.vibrationIr=previous.vibrationIr;
  if (previous.dispersionModel!=null) {
    if (choices.dispersionModel.includes(previous.dispersionModel)) options.dispersionModel=previous.dispersionModel;
    else {
      options.dispersion=false;
      options.reviewDispersion=true;
    }
  }
  if (previous.keepAngles!=null) options.keepAngles=previous.keepAngles;
  if (previous.outputs) restorePrintOptions(options,previous.outputs);
  for (const key of ['basisFile','potentialFile','solver','dispersionFile','unrestricted','smearing','auxBasisFile','admm','hfxTable'])
    if (previous[key]) options[key]=previous[key];
  if (previous.dispersion===true && !(previous.dispersionModel!=null &&
      !choices.dispersionModel.includes(previous.dispersionModel))) options.dispersion=true;
  for (const key of ['epsScf','charge','multiplicity','maxScf','steps','iterations','addedMos','mixingAlpha','broydenHistory','hfxMemory','hfxScreen']) {
    const value=previous[key];
    if (value==null || value==='') continue;
    const parsed=['string','number'].includes(typeof value) ? withUnit(value,{}) : NaN;
    if (Number.isFinite(parsed)) options[key]=parsed;
    else if (['epsScf','maxScf','mixingAlpha','broydenHistory'].includes(key)) {
      options.reviewTuning=options.unconverted=true;
      options[key]='';
    }
  }
  for (const [key,units] of [['cutoff',energyRy],['relativeCutoff',energyRy],['temperature',{k:1}],['timestep',timeFs],
    ['electronicTemperature',{k:1}],['thermostatTime',timeFs],['barostatTime',timeFs],
    ['pressure',pressureBar],['pressureTolerance',pressureBar],['maxDr',lengthBohr],['rmsDr',lengthBohr],
    ['maxForce',forceAtomic],['rmsForce',forceAtomic],['hfxRadius',{angstrom:1,bohr:bohrAngstrom}],
    ['vibrationDx',lengthBohr],['bfgsTrustRadius',lengthAngstrom],['lbfgsHistory',{}]]) {
    if (previous[key]==null || previous[key]==='') continue;
    const value=withUnit(previous[key],units);
    if (Number.isFinite(value)) options[key]=value;
    else {
      // A pressure tensor or unknown unit must not silently become a preset scalar.
      options[key]='';
      options.unconverted=true;
    }
  }
  const kpoints=/^MONKHORST-PACK\s+(\d+)\s+(\d+)\s+(\d+)$/i.exec(previous.kpoints ?? '');
  if (kpoints) options.kpoints=kpoints.slice(1).map(Number);
  const labels=new Set(frame.atoms.map(cp2kKindLabel));
  const originalKinds=new Map((previous.kinds ?? []).map(row=>[row[0]?.toUpperCase(),row]));
  for (const name of labels) {
    const original=originalKinds.get(name?.toUpperCase());
    if (!original) continue;
    const [,,basis,potential,kind]=original;
    const u=withUnit(kind?.u,{ev:1,hartree:hartreeEv,ha:hartreeEv,au:hartreeEv,'a.u.':hartreeEv,ry:hartreeEv/2},hartreeEv);
    if (kind?.u && !Number.isFinite(u)) options.unconverted=true;
    options.overrides[name]={basis:basis[0],potential:potential[0],potentialFile:kind?.potentialFile,
      auxBasis:kind?.auxBasis,magnetization:kind?.magnetization?.replace(/[dD]/,'e'),
      orbital:kind?.orbital,...(Number.isFinite(u) && {u})};
  }
  return options;
}
function withUnit(value,units,defaultScale=1) {
  const match=/^(?:\[([^\]]+)\]\s*)?([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eEdD][+-]?\d+)?)$/.exec(value ?? '');
  return match ? +match[2].replace(/[dD]/,'e')*(match[1] ? units[match[1].toLowerCase().replace(/\s/g,'')] : defaultScale) : NaN;
}

// Used for numeric comparisons only. Unknown unit combinations remain visible
// as written instead of being treated as equal to the schema default.
const unitFamilies=[energyRy,pressureBar,timeFs,lengthBohr,forceAtomic];
export function cp2kScalarInUnit(value,unit) {
  const normalized=unit?.toLowerCase().replace(/\s/g,'') ?? '';
  const units=unitFamilies.find(map=>Object.hasOwn(map,normalized)) ?? {[normalized]:1};
  return withUnit(value,units,units[normalized])/units[normalized];
}

function restorePrintOptions(options,outputs) {
  options.sourceOutputs=outputs;
  options.sourceRun=options.run;
  const active=block=>cp2kPrintActive(block,options.print);
  if (options.run==='MD' && !outputs.motion.VELOCITIES && ['HIGH','DEBUG'].includes(options.print)) {
    options.printVelocity=true;
    options.printIntervals.printVelocity=1;
  }
  for (const [flag,key] of cp2kMotionPrintKeys) {
    const block=outputs.motion[key];
    if (!block) continue;
    const step=block.each.findLast(row=>row[0].toUpperCase()===options.run)?.[1];
    // CP2K 9.1 defaults in MOTION/PRINT/*/EACH differ for restart files.
    const fallback=key==='RESTART_HISTORY' && options.run!=='CELL_OPT' ? 500 :
      key==='RESTART' && options.run==='MD' ? 20 : 1;
    options[flag]=cp2kPrintActive(block,options.print,key) && Number(step)!==0;
    if (step!=null || options[flag]) options.printIntervals[flag]=step==null || Number(step)===0 ? fallback : Number(step);
  }
  for (const [flag,main,key] of [['printForce','mainForce','FORCES'],['printStress','mainStress','STRESS_TENSOR']]) {
    if (['MD','GEO_OPT','CELL_OPT'].includes(options.run)) {
      if (active(outputs.main[key])!==options[flag]) options[main]=active(outputs.main[key]);
    } else if (outputs.main[key]) options[flag]=active(outputs.main[key]);
  }
  for (const flag of ['mulliken','hirshfeld']) options[flag]=active(outputs.population[flag.toUpperCase()]);
}

// Carry over recognized PRINT metadata without copying arbitrary input lines.
// A changed switch or interval in the form always takes precedence.
function printBlock(key,enabled,source,o,warnings,interval) {
  const lines=[],each=[];
  const override=key==='TRAJECTORY' && o.trajectoryFormat && o.trajectoryFormat!=='inherit';
  if (override) lines.push('FORMAT '+o.trajectoryFormat);
  let zeroInterval=false,originalInterval;
  const skip=()=>warnings.push('部分输出选项未导入，请在项目编辑器中核对原始 PRINT 设置。');
  for (const [name,...values] of source?.rows ?? []) {
    const keyword=name.toUpperCase(), [value]=values;
    if (override && keyword==='FORMAT') continue;
    if (override && (o.trajectoryFormat==='PDB' ? keyword==='PRINT_ATOM_KIND' : /^CHARGE_/.test(keyword))) {
      skip();continue;
    }
    if (keyword==='FILENAME' && values.length===1 && !/["\x00-\x1f]/.test(value)) {
      lines.push(keyword+' '+quoted(value));
    } else if (/^(?:ADD_LAST|COMMON_ITERATION_LEVELS|LOG_PRINT_KEY|UNIT|FORMAT|CHARGE_OCCUP|CHARGE_BETA|CHARGE_EXTENDED|PRINT_ATOM_KIND|BACKUP_COPIES|SPLIT_RESTART_FILE|NDIGITS|COMPONENTS|__CONTROL_VAL)$/.test(keyword) &&
      values.length<=1 && values.every(item=>/^[\w.+*/^-]+$/.test(item))) lines.push([keyword,...values].join(' '));
    else skip();
  }
  for (const [name,...values] of source?.each ?? []) {
    const keyword=name.toUpperCase();
    if (!/^[A-Z_]+$/.test(keyword) || values.length!==1 || !/^\d+$/.test(values[0])) {skip();continue;}
    if (interval!=null && keyword===o.run) {
      originalInterval=Number(values[0]);
      if (enabled) continue;
      zeroInterval=originalInterval===0;
    }
    each.push(keyword+' '+values[0]);
  }
  if (interval!=null && enabled) each.push(o.run+' '+number(interval,'输出间隔 '+key,1,10000000,true));
  if (each.length) lines.push(...section('EACH',each));
  // EACH MD 0 may still be paired with ADD_LAST. Keep the original section
  // active in this case until the user selects a positive interval.
  const originalActive=cp2kPrintActive(source,o.print,interval==null ? undefined : key);
  const active=enabled || (zeroInterval && originalActive);
  const preserve=source && cp2kPrintLevels.includes(source.level) && originalActive===active;
  const level=preserve ? source.level : active ? 'ON' : 'OFF';
  // If a bare print section is edited, use the explicit ON switch from the
  // generator instead of relying on the original implicit print level.
  const keepImplicit=source && !source.level && active===originalActive &&
    (!active || interval==null || zeroInterval || +interval===originalInterval);
  return section(keepImplicit ? key : key+' '+level,lines);
}

export function cp2kLibraryFor(symbol,functional) {
  const [basis=[],functionalPotentials={}]=cp2kKinds[symbol] ?? [];
  const potentials=functionalPotentials[cp2kIsHybrid(functional) ? 'PBE' : functional] ?? [];
  const potential=potentials.find(name=>basis.some(b=>b.endsWith(name.match(/-q\d+$/)?.[0] ?? 'no-valence'))) ?? potentials[0];
  const eligible=basis.filter(name=>name.endsWith(potential?.match(/-q\d+$/)?.[0] ?? 'no-valence'));
  const preferred=eligible.find(name=>name.startsWith('DZVP-MOLOPT-SR-')) ??
    eligible.find(name=>name.startsWith('DZVP-MOLOPT-')) ?? eligible[0];
  return {basis,potentials,potential:potential ?? '',preferred:preferred ?? ''};
}

export function cp2kAuxiliaryNames(element,potential,file) {
  const reference={H:1,C:4,N:5,O:6,Si:4}[element];
  const q=Number(/-q(\d+)$/i.exec(potential ?? '')?.[1]);
  if (!reference || reference!==q) return [];
  const name=file?.trim().split('/').at(-1);
  if (name==='BASIS_ADMM') return ['cFIT3','FIT3'];
  return name==='BASIS_ADMM_UZH' && ['H','C','N'].includes(element) ?
    ['admm-dz-q'+q,'admm-dzp-q'+q,'admm-tzp-q'+q,'admm-tz2p-q'+q] : [];
}

export function cp2kHybridRadiusLimit(cell) {
  if (!cell) return undefined;
  return Math.min(...cell.map((vector,i)=>{
    const normal=cross(cell[(i+1)%3],cell[(i+2)%3]);
    return Math.abs(dot(vector,normal))/norm(normal)/2;
  }));
}

function hybridXC(o,cell,warnings) {
  const hse=o.functional==='HSE06';
  const periodicPbe0=!hse && o.periodic==='XYZ';
  const functional=section('XC_FUNCTIONAL',[
    ...section('PBE',['SCALE_X '+(hse ? 0 : .75),'SCALE_C 1']),
    ...(hse ? section('XWPBE ON',['SCALE_X -0.25','SCALE_X0 1','OMEGA 0.11']) : [])
  ]);
  let potential=['POTENTIAL_TYPE COULOMB'];
  if (hse) potential=['POTENTIAL_TYPE SHORTRANGE','OMEGA 0.11'];
  if (periodicPbe0) {
    const limit=cp2kHybridRadiusLimit(cell);
    const automatic=o.hfxRadius==null || o.hfxRadius==='';
    const radius=number(automatic ? Math.floor(Math.min(6,limit*.9)*1000)/1000 : o.hfxRadius,
      'HF 截断半径',.001,100000);
    if (radius>=limit) throw Error('PBE0 的 HF 截断半径必须小于最短晶胞面间距的一半。');
    functional.splice(-1,0,...section('PBE_HOLE_T_C_LR',['SCALE_X 0.25','CUTOFF_RADIUS [angstrom] '+radius]).map(line=>'  '+line));
    potential=['POTENTIAL_TYPE TRUNCATED','CUTOFF_RADIUS [angstrom] '+radius,
      'T_C_G_DATA '+quoted(checkedCp2kPath(o.hfxTable,'截断库文件路径'))];
    if (automatic) warnings.push('PBE0 使用按晶胞估算的截断半径，请核对交换能对半径的收敛。');
  }
  return [...functional,...section('HF',['FRACTION 0.25',
    ...section('SCREENING',['EPS_SCHWARZ '+number(o.hfxScreen,'EPS_SCHWARZ',1e-16,.1),'SCREEN_ON_INITIAL_P FALSE']),
    ...section('MEMORY',['MAX_MEMORY '+number(o.hfxMemory,'HF 内存',1,1048576,true)]),
    ...section('INTERACTION_POTENTIAL',potential)
  ])];
}
function templateFrame(frame,options) {
  let cell=frame.cell,offset=(frame.origin ?? [0,0,0]).map(n=>-n);
  if (!cell) {
    const box=options.box.map((value,i)=>number(value,'晶胞 '+axisKeys[i],1,100000));
    if (box.length!==3) throw Error('请输入三个晶胞边长。');
    const lower=[Infinity,Infinity,Infinity],upper=[-Infinity,-Infinity,-Infinity];
    for (const atom of frame.atoms) for (let i=0;i<3;i++) {
      lower[i]=Math.min(lower[i],atom.position[i]);upper[i]=Math.max(upper[i],atom.position[i]);
    }
    if (box.some((n,i)=>n<=upper[i]-lower[i])) throw Error('新晶胞需要容纳结构在三个方向上的尺寸。');
    cell=box.map((n,i)=>box.map((_,j)=>i===j ? n : 0));
    offset=box.map((n,i)=>(n-lower[i]-upper[i])/2);
  }
  coordinateTransform(cell);
  const atoms=frame.atoms.map(atom=>({...atom,position:atom.position.map((n,i)=>n+offset[i])}));
  const pbc=axisKeys.map(key=>options.periodic!=='NONE' && options.periodic.includes(key));
  return {...frame,cell,atoms,pbc,pbcKnown:[true,true,true],origin:[0,0,0]};
}
// Machine-readable field and independent translations let the dialog locate
// errors without guessing a field from a localized, sometimes reused keyword.
const messages={
  dispersionMethod:['D3 色散预设只支持 PBE 或 BLYP；其他方法请在项目编辑器核对配置。',
    'The D3 preset supports PBE and BLYP only. Use the project editor for other methods.'],
  dispersionFile:['CP2K 9.1 的 D3 文件路径须是无空格、引号或其他特殊分隔符的单个标记。推荐用项目内短文件名。',
    'CP2K 9.1 needs a single D3 file path with no spaces, quotes or special separators. Prefer a short project-relative filename.'],
  dispersionReview:['原输入的色散模式、参考泛函或自定义参数超出表单覆盖范围。请对照原文，需原样保留时请用项目编辑器。',
    'The source dispersion model, reference functional or custom parameters exceed this form. Compare the original or keep it in the project editor.'],
  optimizerReview:['原输入的优化模式或子节超出此最小化预设。请在项目编辑器保留自定义优化参数。',
    'The source optimization mode or subsection exceeds this minimization preset. Use the project editor to retain custom optimization settings.'],
  vibrationReview:['原输入的振动参数或 INTENSITIES／MOMENTS 组合超出无周期分子的表单覆盖范围。需原样保留时请用项目编辑器。',
    'The source vibrational controls or INTENSITIES/MOMENTS combination exceed the isolated-molecule preset. Use the project editor to retain them.'],
  review:['部分原始网格、SCF 或恒温器选项超出生成器预设。导出前请对照原输入，需原样保留时请用项目编辑器。',
    'Some source grid, SCF or thermostat options are outside the presets. Compare the original before export; use the project editor to keep them.'],
  progression:['PROGRESSION_FACTOR 需大于 1，且至少使用两层网格。',
    'PROGRESSION_FACTOR must exceed 1 and requires at least two grids.'],
  outer:['此预设要求外层 EPS_SCF 不大于内层 EPS_SCF。','Set outer EPS_SCF no higher than inner EPS_SCF for this preset.'],
  gap:['FULL_SINGLE_INVERSE 使用低于 0.05 Ha 的 ENERGY_GAP 可能不稳定。请核对预条件器或能隙。',
    'An ENERGY_GAP below 0.05 Ha may destabilize FULL_SINGLE_INVERSE. Check the gap or preconditioner.'],
  nose:['此 NOSE 预设仅用于新建 NVT 热浴。请关闭继承恒温器状态和继续原 MD，或用项目编辑器核对完整链状态。',
    'NOSE here requires a new NVT bath. Disable thermostat-state inheritance and MD continuation, or review the complete chain in the project editor.'],
  noseTime:['NOSE 的 TIMECON 不大于 MD 步长，请检查热浴耦合和积分稳定性。',
    'NOSE TIMECON is no longer than one MD step. Check bath coupling and integration stability.'],
  reviewMoCubes:['未导入原文件的 MO_CUBES 设置。此表单无法无损表示它；请在 CP2K 项目编辑器中核对原文件。',
    'Original MO_CUBES settings were not imported. This form cannot represent them without loss; review the original in the CP2K project editor.'],
  reviewElfCube:['未导入原文件的 ELF_CUBE 设置。此表单无法无损表示它；请在 CP2K 项目编辑器中核对原文件。',
    'Original ELF_CUBE settings were not imported. This form cannot represent them without loss; review the original in the CP2K project editor.'],
  realSpaceScope:['实空间 CUBE 预设仅用于 Quickstep/GPW 的 Γ 点单点，不使用展宽。请关闭对应输出或调整 k 点和占据。',
    'Real-space CUBE presets use a Γ-point Quickstep/GPW single point without smearing. Turn off the output or adjust the k mesh and occupations.'],
  moSolver:['前线轨道 CUBE 预设需要对角化；可更改求解器或关闭此项。',
    'The frontier orbital CUBE preset requires diagonalization. Change solver or turn off this output.'],
  moCounts:['HOMO 和 LUMO 数量不能同时为 0。','HOMO and LUMO counts cannot both be zero.'],
  moAddedMos:['非零 ADDED_MOS 至少要覆盖所请求的 LUMO 数。留空让 9.1 在 SCF 后求取空轨道。',
    'Nonzero ADDED_MOS must be at least the requested LUMO count. Leave it blank for the CP2K 9.1 post-SCF virtual-orbital solve.'],
  badSelection:['请检查所选的 CP2K 9.1 参数。','Check the selected CP2K 9.1 option.']
};
export function cp2kTuningEnglish(text) {
  return Object.values(messages).find(([zh])=>zh===text)?.[1];
}
function tuningError(key,[zh,en]) {
  throw Object.assign(Error(zh),{cp2kField:key,english:en});
}
function selected(o,key) {
  const value=o[key]===undefined ? tuningDefaults[key] : o[key];
  if (!choices[key].includes(value)) tuningError(key,messages.badSelection);
  return value;
}
function tuningNumber(o,key,name,min,max,integer=false) {
  const value=o[key]===undefined ? tuningDefaults[key] ?? realSpaceDefaults[key] : o[key];
  if ((typeof value!=='number' && !(typeof value==='string' &&
      /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[Ee][-+]?\d+)?$/.test(value.trim()))) ||
      !Number.isFinite(+value) || +value<min || +value>max || integer && !Number.isSafeInteger(+value))
    tuningError(key,[name+' 必须是 '+min+' 至 '+max+' 之间的'+(integer ? '整数。' : '数值。'),
      name+' must be '+(integer ? 'an integer' : 'a number')+' from '+min+' to '+max+'.']);
  return +value;
}
const hasValue=value=>value!=='' && value!==undefined;
export const cp2kCanSetRealSpaceCubes=run=>['ENERGY','ENERGY_FORCE'].includes(run);

function realSpaceCubes(o,hasKMesh) {
  // Retain dormant draft values in other tasks, but never serialize them.
  if (!cp2kCanSetRealSpaceCubes(o.run) || !o.moCubes && !o.elfCube) return {};
  if (hasKMesh || o.smearing) tuningError(o.moCubes ? 'moCubes' : 'elfCube',messages.realSpaceScope);
  const stride=prefix=>axisKeys.map(axis=>tuningNumber(o,prefix+'Stride'+axis,'STRIDE '+axis,1,64,true));
  const result={};
  if (o.moCubes) {
    if (o.solver!=='diagonalization') tuningError('moCubes',messages.moSolver);
    const nHomo=tuningNumber(o,'moHomo','NHOMO',0,200,true);
    const nLumo=tuningNumber(o,'moLumo','NLUMO',0,200,true);
    if (!nHomo && !nLumo) tuningError('moHomo',messages.moCounts);
    const added=hasValue(o.moAddedMos) ? tuningNumber(o,'moAddedMos','ADDED_MOS',0,10000,true) : undefined;
    if (added>0 && added<nLumo) tuningError('moAddedMos',messages.moAddedMos);
    result.mo={nHomo,nLumo,added,strides:stride('mo')};
  }
  if (o.elfCube) result.elf={
    strides:stride('elf'),densityCutoff:tuningNumber(o,'elfDensityCutoff','DENSITY_CUTOFF',0,1)
  };
  return result;
}

function gridAndPrecision(o) {
  const grid=[],qs=[];
  if (hasValue(o.ngrids)) grid.push('NGRIDS '+tuningNumber(o,'ngrids','NGRIDS',1,16,true));
  if (hasValue(o.progressionFactor)) {
    const factor=tuningNumber(o,'progressionFactor','PROGRESSION_FACTOR',1,10);
    if (factor<=1 || +o.ngrids===1) tuningError('progressionFactor',messages.progression);
    grid.push('PROGRESSION_FACTOR '+factor);
  }
  for (const [key,name] of [['epsDefault','EPS_DEFAULT'],['epsPgfOrb','EPS_PGF_ORB'],['epsGvgRspace','EPS_GVG_RSPACE']]) {
    if (hasValue(o[key])) qs.push(name+' '+tuningNumber(o,key,name,1e-30,.1));
  }
  return {grid,qs};
}
function solverSections(o,warnings) {
  const lines=[];
  if (o.solver==='ot') {
    const minimizer=selected(o,'otMinimizer'),pre=selected(o,'otPreconditioner');
    const ot=['MINIMIZER '+minimizer,'PRECONDITIONER '+pre];
    if (minimizer==='CG' && selected(o,'otLineSearch')) ot.push('LINESEARCH '+o.otLineSearch);
    if (pre!=='FULL_KINETIC' && hasValue(o.otEnergyGap)) {
      // CP2K 9.1's scalar OT/ENERGY_GAP takes a bare number in atomic units.
      const unit=selected(o,'otGapUnit');
      const gap=tuningNumber(o,'otEnergyGap','ENERGY_GAP ('+unit+')',1e-12,10000)/(unit==='eV' ? hartreeEv : 1);
      ot.push('ENERGY_GAP '+gap);
      if (pre==='FULL_SINGLE_INVERSE' && gap<.05) warnings.push(messages.gap[0]);
    }
    lines.push(...section('OT',ot));
  } else {
    const method=selected(o,'mixingMethod');
    const mixing=['METHOD '+method,'ALPHA '+tuningNumber(o,'mixingAlpha','ALPHA',.00001,1)];
    if (method==='PULAY_MIXING') mixing.push(
      'NPULAY '+tuningNumber(o,'pulayHistory','NPULAY',1,1000,true),
      'PULAY_ALPHA '+tuningNumber(o,'pulayAlpha','PULAY_ALPHA',0,1),
      'PULAY_BETA '+tuningNumber(o,'pulayBeta','PULAY_BETA',0,1));
    else mixing.push('NBROYDEN '+tuningNumber(o,'broydenHistory','NBROYDEN',1,1000,true));
    lines.push(...section('DIAGONALIZATION',['ALGORITHM STANDARD']),...section('MIXING',mixing));
  }
  if (o.outerScf!==undefined && typeof o.outerScf!=='boolean')
    tuningError('outerScf',['外层自洽开关必须是布尔值。','The outer SCF switch must be a boolean.']);
  if (o.outerScf) {
    const eps=tuningNumber(o,'outerEpsScf','OUTER_SCF / EPS_SCF',1e-14,.1);
    if (eps>+o.epsScf) tuningError('outerEpsScf',messages.outer);
    lines.push(...section('OUTER_SCF',['EPS_SCF '+eps,
      'MAX_SCF '+tuningNumber(o,'outerMaxScf','OUTER_SCF / MAX_SCF',1,10000,true)]));
  }
  return lines;
}

function thermostatSection(o,warnings) {
  if (o.run!=='MD') return [];
  const type=selected(o,'thermostatType');
  if (type==='NOSE') {
    if (o.ensemble!=='NVT' || o.restartThermostat || o.restartMode==='continue') tuningError('thermostatType',messages.nose);
    const tau=tuningNumber(o,'noseTime','NOSE / TIMECON (fs)',.001,1000000);
    if (tau<=+o.timestep) warnings.push(messages.noseTime[0]);
    return section('THERMOSTAT',['TYPE NOSE',...section('NOSE',[
      'LENGTH '+tuningNumber(o,'noseLength','NOSE / LENGTH',1,100,true),
      'MTS '+tuningNumber(o,'noseMts','NOSE / MTS',1,100,true),
      'TIMECON [fs] '+tau])]);
  }
  if (o.ensemble==='NVE') return [];
  return section('THERMOSTAT',['TYPE CSVR',
    ...section('CSVR',['TIMECON [fs] '+number(o.thermostatTime,'恒温时间常数',.001,1000000)])]);
}

export function buildCp2kInput(frame,options,{constraintBasis}={}) {
  if (!frame?.atoms?.length || frame.units && frame.units!=='angstrom') throw Error('请选择长度单位明确的结构。');
  const o=options, warnings=[];
  if (o.reviewTuning) warnings.push(messages.review[0]);
  if (o.reviewDispersion) warnings.push(messages.dispersionReview[0]);
  if (o.reviewOptimization) warnings.push(messages.optimizerReview[0]);
  if (o.reviewVibration) warnings.push(messages.vibrationReview[0]);
  if (o.reviewMoCubes) warnings.push(messages.reviewMoCubes[0]);
  if (o.reviewElfCube) warnings.push(messages.reviewElfCube[0]);
  const original=o.sourceRun===o.run ? o.sourceOutputs : undefined;
  const mainForce=original ? o.mainForce ?? o.printForce : o.printForce;
  const mainStress=original ? o.mainStress ?? o.printStress : o.printStress;
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(o.project)) throw Error('项目名以字母或数字开头，可使用 . _ -。');
  if (!runTypes.includes(o.run)) throw Error('请选择计算任务。');
  if (!['LOW','MEDIUM','HIGH','SILENT','DEBUG'].includes(o.print)) throw Error('请选择输出级别。');
  if (!functionals.includes(o.functional)) throw Error('请选择泛函。');
  if (!['NONE','X','Y','Z','XY','XZ','YZ','XYZ'].includes(o.periodic)) throw Error('请确认周期边界。');
  if (!['diagonalization','ot'].includes(o.solver)) throw Error('请选择 SCF 求解器。');
  if (!ensembles.includes(o.ensemble)) throw Error('请选择 MD 系综。');
  const npt=o.run==='MD' && ['NPT_I','NPT_F'].includes(o.ensemble);
  if (o.run==='CELL_OPT' || npt) {
    if (o.periodic!=='XYZ') throw Error('此处的晶胞优化和 NPT 预设要求三维周期体系。');
  }
  const k=o.kpoints.map((n,i)=>number(n,'k 点 '+axisKeys[i],1,64,true));
  const km=k.some(n=>n>1);
  const hybrid=cp2kIsHybrid(o.functional), admm=hybrid && o.admm;
  if (hybrid && (!['ENERGY','ENERGY_FORCE'].includes(o.run) || km || o.band || o.smearing || !['NONE','XYZ'].includes(o.periodic)))
    throw Error('CP2K 9.1 的杂化预设用于 Γ 点分子或三维周期单点，需关闭展宽和能带路径。');
  if (k.length!==3 || k.some((n,i)=>n>1 && !o.periodic.includes(axisKeys[i]))) throw Error('非周期方向的 k 点数要设为 1。');
  const cubes=realSpaceCubes(o,km);
  if (km && o.solver==='ot') throw Error('此版本的 k 点预设需要使用对角化。');
  if (km && o.pdos) throw Error('此处的 9.1 PDOS 预设使用 Γ 点，请关闭 PDOS 或将 k 点设为 1 × 1 × 1。');
  if (![o.basisFile,o.potentialFile,...(admm ? [o.auxBasisFile] : [])].every(s=>typeof s==='string' && s.trim() && !/["\x00-\x1f]/.test(s)))
    throw Error('请输入有效的基组和赝势文件路径。');
  const geometry=templateFrame(frame,o);
  if (o.periodic!=='XYZ' && !isAligned(geometry.cell)) throw Error('本版本的非周期或部分周期预设使用沿笛卡尔轴的正交晶胞。请在结构工作台调整晶胞。');
  const kinds=cp2kGeometryKinds(geometry);
  let electrons=0,electronsKnown=true;
  let initialSpin=false;
  const kindBlocks=[];
  const appliedKinds=[];
  for (const kind of kinds) {
    const library=cp2kLibraryFor(kind.element,o.functional);
    const entry=o.overrides[kind.name] ?? {};
    const potential=entry.potential || library.potential,basis=entry.basis || library.preferred;
    if (![potential,basis].every(name=>typeof name==='string' && validToken.test(name))) throw Error('请给 '+kind.name+' 选择或填写基组与赝势。');
    const family=/^GTH-(PBE|BLYP|PADE)(?:-q\d+)?$/i.exec(potential)?.[1];
    if (family && family.toUpperCase()!==(hybrid ? 'PBE' : o.functional)) throw Error(kind.name+' 的 GTH 赝势与所选泛函不一致。');
    const q=potential.match(/-q(\d+)$/i)?.[1], bq=basis.match(/-q(\d+)$/i)?.[1];
    if (q && bq && +q!==+bq) throw Error(kind.name+' 的基组和赝势价电子数不一致。');
    if (!q) electronsKnown=false;
    else electrons+=Number(q)*kind.count;
    if (!library.basis.includes(basis) || !library.potentials.includes(potential))
      warnings.push(kind.name+' 使用自定义基组或赝势，请核对目标机器的数据文件。');
    const kindBody=['ELEMENT '+kind.element,'BASIS_SET '+(admm ? 'ORB ' : '')+basis,'POTENTIAL '+potential];
    const potentialFile=entry.potentialFile?.trim();
    if (potentialFile && potentialFile!=='-') {
      if (potentialFile.length>1024 || /["\x00-\x1f]/.test(potentialFile)) throw Error('请输入有效的基组和赝势文件路径。');
      kindBody.push('POTENTIAL_FILE_NAME '+quoted(potentialFile));
    }
    if (admm) {
      const auxiliary=entry.auxBasis;
      if (!auxiliary || !validToken.test(auxiliary)) throw Error('请为 '+kind.name+' 填写 ADMM 辅助基组。');
      const aq=auxiliary.match(/-q(\d+)$/i)?.[1];
      if (q && aq && +q!==+aq) throw Error(kind.name+' 的 ADMM 辅助基组和赝势价电子数不一致。');
      kindBody.push('BASIS_SET AUX_FIT '+auxiliary);
    }
    appliedKinds.push({...kind,basis,potential});
    if (entry.magnetization!=null && entry.magnetization!=='') {
      const magnetization=number(entry.magnetization,kind.name+' 初始磁化',-100,100);
      initialSpin ||= magnetization!==0;
      kindBody.push('MAGNETIZATION '+magnetization);
    }
    if (entry.u!=null && entry.u!=='') kindBody.push(...section('DFT_PLUS_U',[
      'L '+number(entry.orbital,kind.name+' 轨道角动量 L',0,3,true),
      'U_MINUS_J [eV] '+number(entry.u,kind.name+' U−J',-100,100)]));
    kindBlocks.push(...section('KIND '+kind.name,kindBody));
  }
  const charge=number(o.charge,'总电荷',-100000,100000,true), multiplicity=number(o.multiplicity,'自旋多重度',1,999,true);
  if (admm && (multiplicity!==1 || o.unrestricted || initialSpin))
    throw Error('此 ADMM 预设仅用于闭壳层单点。其他自旋设置可在项目编辑器定制。');
  if (electronsKnown && (electrons-charge<multiplicity-1 || (electrons-charge-(multiplicity-1))%2!==0))
    throw Error('价电子数、总电荷与自旋多重度不相容。');
  const cutoff=number(o.cutoff,'CUTOFF',1,10000),relCutoff=number(o.relativeCutoff,'REL_CUTOFF',1,10000);
  const wavefunction=o.wavefunction && checkedCp2kPath(o.wavefunction,'波函数文件路径');
  if (wavefunction && /\s/.test(wavefunction))
    throw Error('CP2K 9.1 的波函数续跑请使用无空白的 .wfn 路径，可先复制或链接为简短文件名。');
  const scf=['SCF_GUESS '+(wavefunction ? 'RESTART' : 'ATOMIC'),
    'EPS_SCF '+number(o.epsScf,'EPS_SCF',1e-14,.1),'MAX_SCF '+number(o.maxScf,'MAX_SCF',1,10000,true)];
  if (o.smearing) {
    if (o.solver==='ot') throw Error('费米展宽需要使用对角化。');
    scf.push('ADDED_MOS '+number(o.addedMos,'额外轨道数',1,100000,true),...section('SMEAR ON',[
      'METHOD FERMI_DIRAC','ELECTRONIC_TEMPERATURE [K] '+number(o.electronicTemperature,'电子展宽温度',.01,1000000)]));
  }
  if (cubes.mo?.added!==undefined) scf.push('ADDED_MOS '+cubes.mo.added);
  scf.push(...solverSections(o,warnings));
  const {grid,qs}=gridAndPrecision(o);
  const poisson=o.poisson && o.poisson!=='AUTO' ? o.poisson :
    o.periodic==='XYZ' ? 'PERIODIC' : o.periodic==='NONE' ? 'MT' : 'ANALYTIC';
  const validPoisson=o.periodic==='XYZ' ? ['PERIODIC'] :
    o.periodic==='NONE' ? ['MT','ANALYTIC','MULTIPOLE'] : ['ANALYTIC',...(o.periodic.length===2 ? ['MT'] : [])];
  if (!validPoisson.includes(poisson)) throw Error('所选 Poisson 求解器与周期方向不相容。');
  if (poisson==='MT' && axisKeys.some((axis,i)=>{
    if (o.periodic.includes(axis)) return false;
    let lo=Infinity,hi=-Infinity;
    for (const atom of geometry.atoms) {lo=Math.min(lo,atom.position[i]);hi=Math.max(hi,atom.position[i]);}
    return Math.hypot(...geometry.cell[i])<=2*(hi-lo);
  })) warnings.push('MT 求解器需要充足真空；至少一个非周期方向的盒长未超过原子跨度的两倍，电子密度所需空间还会更大。');
  const xc=hybrid ? hybridXC(o,geometry.cell,warnings) : section('XC_FUNCTIONAL '+o.functional,[]);
  if (o.dispersion) {
    if (!['PBE','BLYP'].includes(o.functional)) tuningError('dispersionModel',messages.dispersionMethod);
    const model=selected(o,'dispersionModel');
    let path;
    try {path=checkedCp2kPath(o.dispersionFile,'D3 数据文件路径');}
    catch {tuningError('dispersionFile',messages.dispersionFile);}
    // Unlike the basis and potential paths, the 9.1 D3 parameter reader
    // truncates a quoted filename to blanks, even for "dftd3.dat".
    if (/[\s\\;[\]$@&<>|]/u.test(path)) tuningError('dispersionFile',messages.dispersionFile);
    xc.push(...section('VDW_POTENTIAL',['POTENTIAL_TYPE PAIR_POTENTIAL',...section('PAIR_POTENTIAL',[
      'TYPE '+model,'REFERENCE_FUNCTIONAL '+o.functional,'PARAMETER_FILE_NAME '+path])]));
  }
  const dft=[...new Set([o.basisFile,...(admm ? [o.auxBasisFile] : [])].map(name=>'BASIS_SET_FILE_NAME '+quoted(name.trim()))),
    'POTENTIAL_FILE_NAME '+quoted(o.potentialFile.trim()),
    'CHARGE '+charge,'MULTIPLICITY '+multiplicity,...(multiplicity>1 || o.unrestricted || initialSpin ? ['UKS TRUE'] : []),
    ...(wavefunction ? ['WFN_RESTART_FILE_NAME '+wavefunction] : []),
    ...section('QS',['METHOD GPW',...qs]),...section('POISSON',['PERIODIC '+o.periodic,'PSOLVER '+poisson]),
    ...section('MGRID',['CUTOFF [Ry] '+cutoff,'REL_CUTOFF [Ry] '+relCutoff,...grid]),
    ...section('XC',xc),...section('SCF',scf),
    ...(admm ? section('AUXILIARY_DENSITY_MATRIX_METHOD',['METHOD BASIS_PROJECTION','ADMM_PURIFICATION_METHOD NONE',
      'EXCH_CORRECTION_FUNC PBEX']) : [])];
  if (km) dft.push(...section('KPOINTS',['SCHEME MONKHORST-PACK '+k.join(' ')]));
  const printDFT=[];
  const vibration=o.run==='VIBRATIONAL_ANALYSIS';
  if (vibration && o.vibrationIr) {
    if (o.periodic!=='NONE') throw Error('此 IR 输入预设用于无周期分子。周期体系请在项目编辑器中配置。');
    printDFT.push(...section('MOMENTS ON',['PERIODIC FALSE']));
  }
  for (const flag of ['mulliken','hirshfeld']) {
    const name=flag.toUpperCase(), source=original?.population[name];
    if (o[flag] || source) printDFT.push(...printBlock(name,o[flag],source,o,warnings));
  }
  if (o.pdos) printDFT.push(...section('PDOS ON',['NLUMO '+(o.solver==='ot' ? 0 : -1)]));
  if (o.cube || o.espCube) {
    const stride=number(o.cubeStride ?? 2,'CUBE 网格间隔',1,64,true);
    for (const [enabled,name] of [[o.cube,'E_DENSITY_CUBE'],[o.espCube,'V_HARTREE_CUBE']]) {
      if (enabled) printDFT.push(...section(name+' ON',['STRIDE '+[stride,stride,stride].join(' ')]));
    }
  }
  if (cubes.mo) printDFT.push(...section('MO_CUBES ON',[
    'NHOMO '+cubes.mo.nHomo,'NLUMO '+cubes.mo.nLumo,'STRIDE '+cubes.mo.strides.join(' '),'WRITE_CUBE TRUE']));
  if (cubes.elf) printDFT.push(...section('ELF_CUBE ON',[
    'STRIDE '+cubes.elf.strides.join(' '),'DENSITY_CUTOFF '+cubes.elf.densityCutoff]));
  if (o.band) {
    if (!['ENERGY','ENERGY_FORCE'].includes(o.run) || o.solver==='ot' || o.periodic==='NONE')
      throw Error('能带路径需要有周期边界的对角化单点计算。');
    const points=number(o.bandPoints,'每段能带点数',2,1000,true);
    const path=parseCp2kBandPath(o.bandPath,o.periodic);
    printDFT.push(...section('BAND_STRUCTURE',[
      'FILE_NAME '+o.project+'-bands.bs','ADDED_MOS '+number(o.bandMos,'能带额外空轨道数',0,10000,true),
      ...path.flatMap(([from,to])=>section('KPOINT_SET',['UNITS B_VECTOR','NPOINTS '+points,
        'SPECIAL_POINT '+from.join(' '),'SPECIAL_POINT '+to.join(' ')]))]));
  }
  if (printDFT.length) dft.push(...section('PRINT',printDFT));
  const pair=exportCp2kPair({...geometry,atoms:geometry.atoms.map(({force,moment,...atom})=>atom)},{
    precision:number(o.precision,'坐标小数位数',0,16,true),constraintBasis});
  const fragment=file=>file.text.trimEnd().split('\n').filter(line=>!line.startsWith('!'));
  const collective=cp2kCollectiveText(geometry,o.collective ?? []);
  const geometryLines=fragment(pair.files[0]);
  const forceEval=['METHOD QUICKSTEP',...section('DFT',dft),
    ...section('SUBSYS',[...geometryLines,...kindBlocks,...collective.definitions])];
  const stress=mainStress || o.printStress || o.run==='CELL_OPT' || npt;
  if (hybrid && stress) throw Error('杂化单点预设不生成解析应力。请在项目编辑器核对所需方法。');
  if (stress && o.periodic!=='XYZ') throw Error('本生成器的解析应力选项用于三维周期体系。');
  if (stress) forceEval.splice(1,0,'STRESS_TENSOR ANALYTICAL');
  if (mainForce || mainStress || original?.main.FORCES || original?.main.STRESS_TENSOR) forceEval.push(...section('PRINT',[
    ...printBlock('FORCES',mainForce,original?.main.FORCES,o,warnings),
    ...printBlock('STRESS_TENSOR',mainStress,original?.main.STRESS_TENSOR,o,warnings)]));
  const result=['! MatHPC Workbench | CP2K 9.1 Quickstep',...section('GLOBAL',['PROJECT '+o.project,'RUN_TYPE '+o.run,'PRINT_LEVEL '+o.print]),
    '',...section('FORCE_EVAL',forceEval)];
  const motion=[],fixed=fragment(pair.files[1]);
  const moving=['GEO_OPT','CELL_OPT','MD'].includes(o.run);
  if (vibration) {
    result.push('',...section('VIBRATIONAL_ANALYSIS',[
      'DX [bohr] '+number(o.vibrationDx ?? .01,'有限差分位移',1e-5,1),
      ...(o.periodic==='XYZ' ? ['FULLY_PERIODIC TRUE'] : []),
      ...(o.vibrationIr ? ['INTENSITIES TRUE'] : []),
      ...section('PRINT',section('MOLDEN_VIB ON',[]))]));
    if (o.epsScf>1e-8) warnings.push('振动频率对力的精度敏感。可复核结构是否为驻点，并考虑收紧 EPS_SCF 到 1e-8。');
  }
  if (collective.constraints.length && !moving) throw Error('集体约束适用于几何优化、晶胞优化和 MD。');
  const thermostat=thermostatSection(o,warnings);
  const restartReview=cp2kRestartReview(o,geometry);
  warnings.push(...restartReview.warnings);
  if (restartReview.error) throw Error(restartReview.error);
  if (o.restartFile) {
    const selection=[['RESTART_POS',o.restartPositions],['RESTART_CELL',o.restartCell],
      ['RESTART_VEL',o.restartVelocities],['RESTART_COUNTERS',o.restartCounters],['RESTART_THERMOSTAT',o.restartThermostat],
      ['RESTART_BAROSTAT',o.restartBarostat]];
    if (!selection.some(([,enabled])=>enabled)) throw Error('至少选择一项要从 .restart 继承的数据。');
    if (o.run!=='MD' && (o.restartVelocities || o.restartCounters)) throw Error('速度和步数续用仅用于 MD。');
    if (o.restartThermostat && (o.run!=='MD' || o.ensemble==='NVE')) throw Error('恒温器续用需要 NVT 或 NPT。');
    if (o.restartBarostat && !npt) throw Error('恒压器续用需要 NPT。');
    const restart=checkedCp2kPath(o.restartFile,'重启文件路径');
    result.push('',...section('EXT_RESTART',['RESTART_FILE_NAME '+(/\s/.test(restart) ? quoted(restart) : restart),
      'RESTART_DEFAULT FALSE',...selection.filter(([,enabled])=>enabled).map(([key])=>key+' TRUE')]));
  }
  const outputSchedule=cp2kMotionOutputs(o);
  if (moving) {
    const print=({key,enabled,interval})=>printBlock(key,enabled,original?.motion[key],o,warnings,interval);
    const motionPrint=outputSchedule.filter(row=>row.key!=='ENERGY' && !row.implicit).flatMap(print);
    if (o.run==='MD') {
      const md=['ENSEMBLE '+o.ensemble,'STEPS '+number(o.steps,'MD 步数',1,100000000,true),
        'TIMESTEP [fs] '+number(o.timestep,'时间步长',.00001,10000),'TEMPERATURE [K] '+number(o.temperature,'温度',1,1000000)];
      md.push(...thermostat);
      if (npt) md.push(...section('BAROSTAT',['PRESSURE [bar] '+number(o.pressure,'外压',-100000000,100000000),
        'TIMECON [fs] '+number(o.barostatTime,'恒压时间常数',.001,10000000)]));
      md.push(...section('PRINT',print(outputSchedule.find(row=>row.key==='ENERGY'))));
      motion.push(...section('MD',md));
    } else {
      if (!['BFGS','LBFGS','CG'].includes(o.optimizer)) throw Error('请选择优化器。');
      const opt=['OPTIMIZER '+o.optimizer,'MAX_ITER '+number(o.iterations,'优化步数',1,10000000,true),
        'MAX_DR '+number(o.maxDr,'最大位移阈值',1e-10,10),'RMS_DR '+number(o.rmsDr,'RMS 位移阈值',1e-10,10),
        'MAX_FORCE '+number(o.maxForce,'最大梯度阈值',1e-10,10),'RMS_FORCE '+number(o.rmsForce,'RMS 梯度阈值',1e-10,10)];
      if (o.run==='CELL_OPT') {
        const cellConstraint=o.cellConstraint || 'NONE';
        if (!cellConstraints.includes(cellConstraint)) throw Error('请选择有效的晶胞分量约束。');
        opt.push('EXTERNAL_PRESSURE [bar] '+number(o.pressure,'外压',-100000000,100000000),
          'PRESSURE_TOLERANCE [bar] '+number(o.pressureTolerance ?? 100,'压力容差',1e-6,100000000),
          'CONSTRAINT '+cellConstraint,'KEEP_ANGLES '+(o.keepAngles ? 'TRUE' : 'FALSE'));
      }
      if (o.optimizer==='BFGS' && hasValue(o.bfgsTrustRadius)) {
        opt.push(...section('BFGS',['TRUST_RADIUS [angstrom] '+tuningNumber(o,'bfgsTrustRadius','TRUST_RADIUS (Å)',.0001,10)]));
      }
      if (o.optimizer==='LBFGS' && hasValue(o.lbfgsHistory)) {
        opt.push(...section('LBFGS',['MAX_H_RANK '+tuningNumber(o,'lbfgsHistory','MAX_H_RANK',1,1000,true)]));
      }
      motion.push(...section(o.run,opt));
    }
    motion.push(...section('PRINT',motionPrint));
  }
  if (npt || o.run==='CELL_OPT') {
    const positions=outputSchedule.find(row=>row.key==='TRAJECTORY'), cell=outputSchedule.find(row=>row.key==='CELL');
    if (positions.enabled && cell.enabled && positions.interval%cell.interval)
      warnings.push('变胞轨迹的晶胞间隔应整除位置轨迹间隔，否则部分位置帧可能没有同期晶胞。');
    if (positions.enabled && !cell.enabled) warnings.push('变胞轨迹缺少逐帧晶胞输出。');
    if (positions.addLast && !cell.addLast && (!cell.enabled || cell.interval>1))
      warnings.push('变胞轨迹尝试追加末步，但晶胞未配置同步追加，请核对实际输出步号。');
  }
  const constraints=moving ? [...fixed,...collective.constraints] : [];
  if (constraints.length) motion.push(...section('CONSTRAINT',constraints));
  if (fixed.length && !moving) warnings.push(vibration ? '振动预设使用当前结构的全部原子，固定标记未写入。' :
    '当前任务只计算电子结构，固定标记会在选择几何优化或 MD 后写入。');
  if (!frame.cell) warnings.push('已为无晶胞结构生成盒子并将其居中，请核对真空尺寸。');
  if (o.print==='SILENT') warnings.push('SILENT 会省略常用主日志摘要，后续分析可关联独立输出文件。');
  if (o.run==='ENERGY' && o.printForce) warnings.push('静态力需要选择单点能量与力（ENERGY_FORCE）。');
  if (motion.length) result.push('',...section('MOTION',motion));
  return {text:result.join('\n')+'\n',frame:geometry,kinds:appliedKinds,warnings:[...new Set(warnings)],solver:poisson,
    outputSchedule,realSpaceCubes:cubes,mainForce,mainStress,restartReview,fragments:[
      {name:'method.inc',lines:dft,indent:4},{name:'structure.inc',lines:geometryLines,indent:4},
      ...(constraints.length ? [{name:'constraints.inc',lines:constraints,indent:4}] : [])
    ],
    electrons:electronsKnown ? electrons-charge : undefined};
}
