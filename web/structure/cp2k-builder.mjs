import {cp2kKinds} from './cp2k-basis.mjs';
import {cp2kBasisName} from './cp2k-basis-index.mjs';
import {cp2kCollectiveGeometry,cp2kProjectionGroups,exportCp2kPair} from './cp2k-input.mjs';
import {cp2kMdVelocity} from './cp2k-md-velocity.mjs';
import {coordinateTransform} from './geometry-edit.mjs';
import {checkedCp2kPath,colvarTypes,cp2kCollectiveText,cp2kDependencies,cp2kScanCases} from './cp2k-workflows.mjs';
import {checkCp2kOutputNames,cp2kDefaultOutputFiles,cp2kMotionOutputs,cp2kMotionPrintKeys,cp2kPrintActive,cp2kPrintLevels,cp2kPrintSource,cp2kRestartReview,parseCp2kBandPath} from './cp2k-delivery.mjs';
import {cross,dot,norm} from './visual/bonds.mjs';
import {isInputTaskAxisKnown} from './input-task-wizard.mjs';

const validToken=/^[\w.+-]+$/;
const axisKeys=['X','Y','Z'];
const cellConstraints=['NONE','X','Y','Z','XY','XZ','YZ'];
const allElectronZ=Object.freeze({H:1,C:6,N:7,O:8});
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
const runTypes=['ENERGY','ENERGY_FORCE','GEO_OPT','CELL_OPT','MD','VIBRATIONAL_ANALYSIS','BSSE'];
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
const electronicDefaults={multipoles:false,momentOrder:1,momentReference:'ZERO',moMolden:false,moldenDigits:9,gapw:false,sccs:false,sccsPermittivity:78.36,slabDipole:false,slabAxis:'Z',slabConfirm:false,totalDos:false,dosDeltaE:.001,dimer:false,dimerDr:.01,dimerVector:'',tddfpt:false,tddfptStates:3,bsseA:'',bsseB:'',bsseNeutral:false};
const choices={
  dispersionModel:['DFTD3(BJ)','DFTD3','INHERIT'],
  otMinimizer:['CG','DIIS'],otLineSearch:['','2PNT','3PNT','GOLD'],
  otPreconditioner:['FULL_ALL','FULL_SINGLE_INVERSE','FULL_KINETIC'],
  otGapUnit:['Ha','eV'],mixingMethod:['BROYDEN_MIXING','PULAY_MIXING','DIRECT_P_MIXING'],thermostatType:['CSVR','NOSE']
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

export function cp2kMotionDefaults(){
  return {iterations:100,maxForce:4.5e-4,steps:1000,timestep:.5,ensemble:'NVT',temperature:300,pressure:1};
}

function restoreCollective(frame,source) {
  if (!Array.isArray(source?.items) || !source.items.length ||
      !source.items.every(item=>item && Object.hasOwn(colvarTypes,item.type)) ||
      frame.units!=='angstrom' || frame.pbcKnown?.some(value=>value!==true) ||
      source.geometry!==cp2kCollectiveGeometry(frame)) return [];
  try {
    // Apply the same atom, geometry and target checks as a new form entry.
    cp2kCollectiveText(frame,source.items);
  } catch {
    // A partial import could renumber the remaining COLVAR references.
    return [];
  }
  return structuredClone(source.items);
}

function poissonChoices(periodic) {
  return periodic==='XYZ' ? ['PERIODIC'] :
    periodic==='NONE' ? ['MT','ANALYTIC','MULTIPOLE'] : ['ANALYTIC',...(periodic.length===2 ? ['MT'] : [])];
}

const analysisReviews=['reviewPoisson','reviewKpoints','reviewPdos','reviewPdosMesh','reviewDensityCubes','reviewBand'];
function restoreAnalysisOptions(options,previous) {
  const {electrostatic,densityCubes,bandOutput}=previous;
  for (const key of analysisReviews)
    if (previous[key]) options[key]=true;
  if (electrostatic && !options.reviewPoisson) {
    if (electrostatic.periodic===options.periodic && poissonChoices(options.periodic).includes(electrostatic.solver))
      options.poisson=electrostatic.solver;
    else options.reviewPoisson=true;
  }
  if (previous.pdos && !options.reviewPdos && !options.reviewPdosMesh) {
    if (!options.reviewLdos && !options.reviewKpoints && options.kpoints.every(n=>n===1) &&
        ['9.1','2026.2'].includes(previous.pdosSyntax)) {
      options.pdos=true;
      options.ldosSyntax=previous.pdosSyntax;
    } else options.reviewPdos=true;
  }
  if (densityCubes && !options.reviewDensityCubes) {
    options.cube=densityCubes.cube===true;
    options.espCube=densityCubes.espCube===true;
    options.cubeStride=densityCubes.cubeStride;
  }
  if (bandOutput && !options.reviewBand) {
    const {path,points,added}=bandOutput;
    const supported=!options.reviewKpoints && cp2kCanSetRealSpaceCubes(options.run) && !cp2kIsHybrid(options.functional) &&
      options.periodic && options.periodic!=='NONE' && options.solver==='diagonalization' &&
      typeof path==='string' && path.length<=6000;
    if (!supported) {options.reviewBand=true;return;}
    try {parseCp2kBandPath(path,options.periodic);}
    catch {options.reviewBand=true;return;}
    Object.assign(options,{band:true,bandPath:path,bandPoints:points,bandMos:added});
  }
}

export function defaultCp2kOptions(frame,project='structure',previous) {
  const known=frame.cell && (!frame.pbcKnown || frame.pbcKnown.every(Boolean));
  const periodic=known ? axisKeys.filter((_,i)=>frame.pbc?.[i]).join('') || 'NONE' : frame.cell ? '' : 'NONE';
  const options={...tuningDefaults,...realSpaceDefaults,...electronicDefaults,project:(previous?.project || project).replace(/[^\w.-]/g,'_').replace(/^[^a-z\d]+/i,'').slice(0,56) || 'structure',
    ...cp2kControlDefaults(),print:'MEDIUM',periodic,box:suggestedCp2kBox(frame),functional:'PBE',
    kpoints:[1,1,1],basisFile:'BASIS_MOLOPT',extraBasisFiles:'',potentialFile:'GTH_POTENTIALS',overrides:Object.create(null),
    admm:false,auxBasisFile:'BASIS_ADMM',hfxMemory:512,hfxScreen:1e-8,hfxRadius:'',hfxTable:'t_c_g.dat',
    addedMos:20,smearing:false,electronicTemperature:300,unrestricted:false,
    dispersion:false,dispersionRef:'',dispersionFile:'dftd3.dat',omitDispersionFile:false,omitDispersionRef:false,collective:[],restartFile:'',wavefunction:'',restartPositions:false,
    restartCell:false,restartVelocities:false,restartCounters:false,restartThermostat:false,restartBarostat:false,
    ...cp2kMotionDefaults(),optimizer:'BFGS',rmsForce:3e-4,maxDr:.003,rmsDr:.0015,
    thermostatTime:100,barostatTime:1000,initialVelocity:'default',velocityPotim:'',
    stride:10,printForce:false,printStress:false,printTraj:true,printEnergy:true,printCell:true,
    trajectoryFormat:'inherit',printVelocity:false,
    printRestart:true,printRestartHistory:false,printIntervals:{printRestart:20,printRestartHistory:100},
    poisson:'AUTO',keepAngles:false,cellConstraint:'NONE',pressureTolerance:100,
    mulliken:false,hirshfeld:false,pdos:false,ldos:false,ldosSyntax:'9.1',ldosGroups:'',ldosComponents:false,cube:false,espCube:false,cubeStride:2,
    band:false,bandPath:'',bandPoints:20,bandMos:0,precision:10,vibrationDx:.01,vibrationIr:false};
  if (!previous) return options;
  const values={run:previous.runType,ensemble:previous.ensemble,print:previous.print,functional:previous.functional,
    optimizer:previous.optimizer,cellConstraint:previous.cellConstraint};
  const allowed={run:runTypes,ensemble:ensembles,
    print:['SILENT','LOW','MEDIUM','HIGH','DEBUG'],functional:functionals,optimizer:['BFGS','LBFGS','CG'],cellConstraint:cellConstraints};
  for (const [key,value] of Object.entries(values)) if (allowed[key].includes(value?.toUpperCase())) options[key]=value.toUpperCase();
  restoreTuning(options,previous.tuning);
  if (previous.reviewFixed) options.reviewFixed=true;
  if (previous.reviewCollective || previous.collective) {
    if (!previous.reviewCollective) options.collective=restoreCollective(frame,previous.collective);
    options.reviewCollective=!options.collective.length;
  }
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
  if (previous.gapw) options.gapw=true;
  if (previous.reviewGapw) options.reviewGapw=true;
  if (previous.sccs) {options.sccs=true;options.sccsPermittivity=previous.sccs.permittivity;}
  if (previous.reviewSccs) options.reviewSccs=true;
  if (previous.slabDipole) Object.assign(options,{slabDipole:true,slabAxis:previous.slabDipole.axis,slabConfirm:true});
  if (previous.reviewSlabDipole) options.reviewSlabDipole=true;
  if (previous.ldos) Object.assign(options,{ldos:true,ldosSyntax:previous.ldos.syntax,ldosGroups:previous.ldos.groups.map(g=>g.join(' ')).join('\n'),ldosComponents:previous.ldos.components});
  if (previous.reviewLdos) options.reviewLdos=true;
  if (previous.totalDos) {options.totalDos=true;options.dosDeltaE=previous.totalDos.delta;}
  if (previous.reviewTotalDos) options.reviewTotalDos=true;
  if (previous.dimer) Object.assign(options,{dimer:true,dimerDr:previous.dimer.dr,dimerVector:previous.dimer.vector});
  if (previous.reviewDimer) options.reviewDimer=true;
  if (previous.tddfpt) {options.tddfpt=true;options.tddfptStates=previous.tddfpt.states;}
  if (previous.reviewTddfpt) options.reviewTddfpt=true;
  if (previous.bsse) Object.assign(options,{bsseA:previous.bsse.a,bsseB:previous.bsse.b,bsseNeutral:true});
  if (previous.reviewBsse) options.reviewBsse=true;
  if (previous.electronicOutputs) {
    const {multipoles,moMolden,reviewMultipoles,reviewMolden}=previous.electronicOutputs;
    if (multipoles) Object.assign(options,{multipoles:true,momentOrder:multipoles.order,momentReference:multipoles.reference});
    if (moMolden) Object.assign(options,{moMolden:true,moldenDigits:moMolden.digits});
    options.reviewMultipoles=Boolean(reviewMultipoles);
    options.reviewMolden=Boolean(reviewMolden);
  }
  for (const key of ['reviewDispersion','reviewOptimization','reviewVibration']) options[key]=previous[key]===true;
  if (typeof previous.vibrationIr==='boolean') options.vibrationIr=previous.vibrationIr;
  options.omitDispersionFile=previous.omitDispersionFile===true;
  options.omitDispersionRef=previous.omitDispersionRef===true;
  if (previous.dispersionRef!=null) options.dispersionRef=previous.dispersionRef;
  if (previous.dispersionScales?.length) options.dispersionScales=previous.dispersionScales;
  if (previous.dispersionModel!=null) {
    if (choices.dispersionModel.includes(previous.dispersionModel)) options.dispersionModel=previous.dispersionModel;
    else {
      options.dispersion=false;
      options.reviewDispersion=true;
    }
  }
  if (previous.keepAngles!=null) options.keepAngles=previous.keepAngles;
  if (previous.outputs) restorePrintOptions(options,previous.outputs);
  for (const key of ['basisFile','extraBasisFiles','potentialFile','solver','dispersionFile','unrestricted','smearing','auxBasisFile','admm','hfxTable'])
    if (previous[key] && !(previous.gapw && ['basisFile','potentialFile'].includes(key))) options[key]=previous[key];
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
  restoreAnalysisOptions(options,previous);
  const labels=new Set(frame.atoms.map(cp2kKindLabel));
  const originalKinds=new Map((previous.kinds ?? []).map(row=>[row[0]?.toUpperCase(),row]));
  for (const name of labels) {
    const original=originalKinds.get(name?.toUpperCase());
    if (!original || previous.gapw) continue;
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
  const moving=['MD','GEO_OPT','CELL_OPT'].includes(options.run);
  if (options.run==='MD' && !outputs.motion.VELOCITIES && ['HIGH','DEBUG'].includes(options.print)) {
    options.printVelocity=true;
    options.printIntervals.printVelocity=1;
  }
  for (const [flag,key] of moving ? cp2kMotionPrintKeys : []) {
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
    if (moving) {
      if (active(outputs.main[key])!==options[flag]) options[main]=active(outputs.main[key]);
    } else {
      // A dormant MOTION block in a single point must never enable a FORCE_EVAL print key.
      options[flag]=outputs.main[key] ? active(outputs.main[key]) : key==='FORCES' && implicitForceTable(options);
    }
  }
  for (const flag of ['mulliken','hirshfeld']) options[flag]=active(outputs.population[flag.toUpperCase()]);
}

function implicitForceTable(o) {
  return o.run==='ENERGY_FORCE' && ['HIGH','DEBUG'].includes(o.print);
}

// Describe CP2K's destination, including exact names and project-dependent prefixes.
// Apply the same token rules used by printBlock below.
function tableDestination(source) {
  const name=source?.rows.findLast(([key,...args])=>key.toUpperCase()==='FILENAME' &&
    args.length===1 && !/["\x00-\x1f]/.test(args[0]))?.[1];
  if (!name || name==='__STD_OUT__') return 'STDOUT';
  return name.startsWith('=') && simplePrintName(name) ? name.slice(1) : 'FILENAME '+name;
}

// Quoting FILENAME can change the destination, even for a plain relative
// directory. Keep simple path components literal and reject ambiguous exact
// names on the first export, rather than creating an unreadable round trip.
const simplePrintName=value=>/^=?[A-Za-z0-9_./+-]+$/.test(value) &&
  !/(?:^=?|\/)\.{0,2}$/.test(value);

// Carry over recognized PRINT metadata without copying arbitrary input lines.
// A changed switch or interval in the form always takes precedence.
function printBlock(key,enabled,source,o,warnings,exactOutputs,interval) {
  const lines=[],each=[];
  let filename,ambiguousName=false;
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
    if (keyword==='FILENAME' && (source.quotedExactName || filename!=null || values.length!==1 ||
      !value || /["\x00-\x1f]/.test(value) || (value.startsWith('=') && !simplePrintName(value)))) {
      ambiguousName=true;
      // Do not emit a reinterpreted name in an inactive block either.
      skip();continue;
    }
    if (keyword==='FILENAME') {
      filename=value;
      // CP2K 2026.2 treats quoted print keys as an empty prefix, including
      // __STD_OUT__. Keep simple literal basenames and exact names unquoted.
      const literal=simplePrintName(value);
      if (!literal) warnings.push('输出文件名含路径、空格或特殊字符，请在运行前核对 FILENAME。部分版本会忽略引号内的文件名。');
      else if (value.replace(/^=?(?:\.\/)*/,'').includes('/'))
        warnings.push('输出名含路径。运行前请确认输出目录已创建且可写。');
      lines.push(keyword+' '+(literal ? value : quoted(value)));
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
  if (active && ambiguousName)
    throw Object.assign(Error(key+' · FILENAME 写法不明确。请在「输出」中使用默认输出名，或在原文件中只保留一个文件名，精确文件名请用不带引号的 =名称。'),
      {code:'cp2kOutputConflict',english:key+' · Ambiguous FILENAME. Select “Use default output names” in Output or keep a single filename in the source. Use unquoted =name for an exact file.'});
  if (active && filename?.startsWith('=')) exactOutputs.push({key,name:filename.slice(1)});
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
  fixedReview:['原输入的 FIXED_ATOMS 固定约束未完整导入。请在 CP2K 项目编辑器中核对原子编号和选择条件。',
    'Some FIXED_ATOMS constraints could not be imported. Check atom indices and selection rules in the CP2K project editor.'],
  collectiveReview:['未导入原输入的 COLVAR / COLLECTIVE 约束。约束写法或当前结构无法确认匹配，请在 CP2K 项目编辑器中核对并保留原约束。',
    'The original COLVAR / COLLECTIVE constraints were not imported. Their syntax or atom mapping could not be verified. Review and retain them in the CP2K project editor.'],
  dispersionMethod:['D3 色散预设只支持 PBE 或 BLYP；其他方法请在项目编辑器核对配置。',
    'The D3 preset supports PBE and BLYP only. Use the project editor for other methods.'],
  dispersionRef:['D3 参考泛函需要一个完整名称。请在项目编辑器中处理复杂表达式。','Enter a single D3 reference functional name. Use the project editor for expressions.'],
  dispersionMismatch:['已保留不同于 XC 的 D3 参考泛函，请核对 REFERENCE_FUNCTIONAL 和自定义系数。','The retained D3 reference differs from XC. Review REFERENCE_FUNCTIONAL and custom scaling.'],
  dispersionInherited:['省略的 D3 参数由目标 CP2K 解释。请在「输入实验室」中核对实际模型、参考泛函和参数文件。','The target CP2K interprets omitted D3 fields. Check its model, reference functional and parameter file in Input Lab.'],
  dispersionScales:['原文的自定义 D3 系数格式不完整，请在项目原文中复核。','Review the custom D3 coefficients in the source project.'],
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
  reviewMultipoles:['未回读原输入的电子多极矩：当前表单不能无损表示原设置。请在 CP2K 项目编辑器核对原文件。',
    'Original electronic multipole settings were not imported. This form cannot represent them without loss; review the original in the CP2K project editor.'],
  reviewMolden:['未回读原输入的电子 MO_MOLDEN：当前表单不能无损表示原设置。请在 CP2K 项目编辑器核对原文件。',
    'Original electronic MO_MOLDEN settings were not imported. This form cannot represent them without loss; review the original in the CP2K project editor.'],
  electronicScope:['此电子输出预设只支持孤立（NONE / MT）、中性、闭壳层 Γ 点无展宽单点。可关闭此输出，或在有关页面调整边界、k 网格与占据。',
    'This electronic output preset requires an isolated (NONE / MT), neutral, closed-shell Γ-point single point without smearing. Turn off the output or adjust the boundary, k mesh and occupations.'],
  moldenSolver:['电子 Molden 需要已有对角化设置，且此预设不包含显式额外空带。不会替你改变求解器或 ADDED_MOS。',
    'Electronic Molden requires existing diagonalization and this preset omits explicitly added virtual orbitals. It will not change the solver or ADDED_MOS.'],
  gapwScope:['GAPW 全电子仅用于 H/C/N/O 中性闭壳层、PBE 或 PADE、NONE / MT 的 Γ 点对角化单点。不支持展宽、续跑或与本组其他电子输出混用。',
    'All-electron GAPW here requires H/C/N/O, neutral closed-shell PBE or PADE, NONE / MT, Γ-point diagonalization and a single point. Smearing, restarts and the other electronic outputs are excluded.'],
  gapwKinds:['GAPW 使用 ALL_BASIS_SETS、DZVP-ALL-PADE 与 POTENTIAL ALL。现有自定义基组/赝势或 KIND 参数不会被覆盖。',
    'GAPW uses ALL_BASIS_SETS, DZVP-ALL-PADE and POTENTIAL ALL. Existing custom basis sets, potentials or KIND parameters are not overwritten.'],
  reviewGapw:['未安全回读原始 GAPW 组合。请在 CP2K 项目编辑器保留原参数，而不是从 GPW 表单重新导出。',
    'The original GAPW combination was not safely imported. Preserve its original settings in the CP2K project editor instead of regenerating it from the GPW form.'],
  sccsScope:['SCCS 水参考要求 PBE / GPW、中性闭壳层、三周期 Γ 点对角化能量单点，无展宽、续跑或未验证的电子输出。',
    'The SCCS water reference requires a 3D-periodic, neutral closed-shell PBE/GPW Γ-point energy calculation with diagonalization; no smearing, restarts or unverified electronic outputs.'],
  reviewSccs:['原 SCCS 选项未无损回读。请查看原输入并在项目编辑器保留其溶剂参数。',
    'The original SCCS settings were not imported without loss. Review the original and retain its solvent parameters in the project editor.'],
  slabScope:['薄膜修正仅用于中性闭壳层 PBE/GPW、三维周期正交晶胞、Γ 对角化单点，无展宽或其它未验证的表面/溶剂设置。',
    'Slab correction requires neutral closed-shell PBE/GPW, a 3D-periodic orthogonal cell and Γ diagonalization for a single point. Smearing and unverified surface/solvent combinations are excluded.'],
  slabConfirm:['请明确确认已指定非对称薄膜的真空法向。软件不根据最长晶轴自动猜测。',
    'Confirm the vacuum normal for the asymmetric slab. The longest lattice dimension is not selected automatically.'],
  slabVacuum:['所选方向未找到足够几何真空间隙。先核对法向和晶胞；通过此检查也不代表真空收敛。',
    'There is not enough geometric vacuum on the selected axis. Verify the direction and cell; passing this check still cannot establish vacuum convergence.'],
  reviewSlabDipole:['原表面偶极修正含表单不支持的设置，请在 CP2K 项目编辑器核对原输入。',
    'The original surface dipole correction contains unsupported settings; review the source in the CP2K project editor.'],
  ldosSyntax:['请选择 CP2K 9.1 或 2026.2 的投影态密度语法。','Choose CP2K 9.1 or 2026.2 syntax for projected DOS.'],
  poissonMismatch:['所选 Poisson 求解器与周期方向不相容。请选择自动或核对周期方向。',
    'The Poisson solver is incompatible with these periodic dimensions. Choose Automatic or check the periodic directions.'],
  pdosMesh:['逐态 PDOS 需要 Γ 点。将 k 点设为 1 × 1 × 1，或关闭 PDOS。在 k 网格上请改用总 DOS。',
    'State-resolved PDOS requires Γ here. Set the mesh to 1 × 1 × 1 or disable PDOS. For a k mesh, use total DOS.'],
  ldosScope:['分组 PDOS 需要 Γ 点中性闭壳层 PBE/GPW 单点对角化。请关闭展宽、外加修正和其他态密度任务。',
    'Grouped PDOS requires a neutral closed-shell Γ-point PBE/GPW single point with diagonalization. Disable smearing, additional corrections and other DOS tasks.'],
  ldosGroups:['按 COORD 顺序输入 1 起算的编号，每组一行。每组最多 128 个不同的有效编号，最多 32 组。',
    'Use one-based COORD indices, one group per line. Supply up to 32 groups of at most 128 distinct, valid indices each.'],
  reviewPoisson:['未还原原文件的静电设置。请核对 CELL 与 POISSON 的周期方向和求解器。',
    'The electrostatic settings could not be restored. Check the CELL and POISSON boundaries and the solver.'],
  reviewKpoints:['原 k 点设置未完整还原。请在项目编辑器中核对采样方式、对称性和网格。',
    'The k-point settings could not be restored in full. Check sampling, symmetry and the grid in the project editor.'],
  reviewPdosMesh:['原文件显式使用 KPOINTS，未恢复投影。在 CP2K 2026.2 中即使写 1 × 1 × 1 也可能只有总 DOS。请用 Γ 点重新启用 PDOS，核对预览中已省略 KPOINTS。',
    'Projections were not restored because the source includes KPOINTS. CP2K 2026.2 may write only total DOS even for explicit 1 × 1 × 1. Enable PDOS at Γ and check that the preview omits KPOINTS.'],
  reviewPdos:['未还原原文件的 PDOS。请核对 k 点、空轨道和输出选项。',
    'PDOS could not be restored. Check k points, unoccupied states and print options.'],
  reviewDensityCubes:['未还原原文件的电子密度或静电势 CUBE。请核对网格间隔和输出选项。',
    'Density or electrostatic potential CUBE output could not be restored. Check the grid strides and print options.'],
  reviewBand:['未还原原文件的能带路径。请核对计算任务、周期方向、路径和输出选项。',
    'The band path could not be restored. Check the task, periodic axes, path and print options.'],
  reviewLdos:['原 LDOS 的分组、坐标或采样设置需要人工核对。请在原项目中确认后再设置分组。',
    'Review the original LDOS groups, coordinates and sampling in the project before re-entering groups.'],
  totalDosScope:['总 DOS 仅用于已定义三维周期和原生 k 网格的 PBE/GPW 闭壳层对角化单点。不得与 Γ-PDOS、分子输出或未验证方法混用。',
    'Total DOS here requires a defined 3D-periodic PBE/GPW closed-shell diagonalization single point with a native k mesh. Do not combine it with Γ-PDOS, molecular outputs or unverified methods.'],
  reviewTotalDos:['原 DOS 含不支持的区间、文件选项或采样设置，请核对原 CP2K 项目。',
    'The original DOS uses unsupported sampling or file settings. Review the source CP2K project.'],
  dimerScope:['Dimer 预设仅用于孤立中性闭壳层 PBE/GPW 的 Γ 点 CG 几何过渡态搜索，无冻结原子、集体约束、续跑或展宽。',
    'This Dimer preset is for an isolated neutral closed-shell PBE/GPW Γ-point transition-state search with CG, no frozen atoms, collective constraints, restarts or smearing.'],
  dimerVector:['按当前坐标原子顺序，每个原子给一行三个有限数；方向不能为零或只有整体平移。',
    'Give three finite Cartesian components per atom in coordinate order. The direction cannot be zero or only an overall translation.'],
  reviewDimer:['未回读不兼容的 Dimer 或其它过渡态选项。请在 CP2K 项目编辑器保留原输入，勿误作普通几何优化。',
    'Incompatible Dimer or other transition-state settings were not imported. Keep the original in the CP2K project editor instead of silently running a minimization.'],
  tdScope:['分子 TDDFPT 预设只用于 H/C/N/O、已知 CP2K 9.1 基组库的孤立中性闭壳层 Γ PBE/GPW 对角化 ENERGY 单点；不组合溶剂或其它未验证的电子输出。',
    'Molecular TDDFPT here requires an isolated neutral closed-shell Γ PBE/GPW ENERGY point with diagonalization and known CP2K 9.1 H/C/N/O basis data. Solvation and untested electronic-output combinations are excluded.'],
  reviewTddfpt:['未回读不兼容 TDDFPT 块：响应泛函、任务或状态参数不能无损映射，请保留原项目。',
    'An incompatible TDDFPT block was not imported: response functional, task or state parameters cannot be mapped without loss. Keep the original project.'],
  bsseScope:['仅支持已确认的两中性闭壳层片段、PBE/GPW、NONE / MT、Γ 对角化；无展宽、续跑、冻结或额外电子输出。',
    'BSSE requires two confirmed neutral closed-shell fragments, PBE/GPW, NONE / MT and Γ diagonalization, without smearing, restarts, frozen atoms or extra electronic outputs.'],
  bsseMembership:['A、B 必须按实际坐标顺序填写 1 基编号，非空、不重叠并恰好覆盖全部原子。',
    'Use one-based coordinate-row indices. Both fragments must be nonempty, disjoint and together cover all atoms.'],
  bsseGhost:['KIND 名称与鬼基组标签冲突或太长。','A KIND name collides with its ghost label or is too long.'],
  reviewBsse:['不能无损回读原 BSSE 片段、鬼基组或参考配置。请保留原 CP2K 项目。',
    'Original BSSE fragments, ghost bases or reference configurations cannot be imported without loss. Keep the original CP2K project.'],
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
  const value=o[key]===undefined ? tuningDefaults[key] ?? realSpaceDefaults[key] ?? electronicDefaults[key] : o[key];
  if ((typeof value!=='number' && !(typeof value==='string' &&
      /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[Ee][-+]?\d+)?$/.test(value.trim()))) ||
      !Number.isFinite(+value) || +value<min || +value>max || integer && !Number.isSafeInteger(+value))
    tuningError(key,[name+' 必须是 '+min+' 至 '+max+' 之间的'+(integer ? '整数。' : '数值。'),
      name+' must be '+(integer ? 'an integer' : 'a number')+' from '+min+' to '+max+'.']);
  return +value;
}
const hasValue=value=>value!=='' && value!==undefined;
export const cp2kCanSetRealSpaceCubes=run=>['ENERGY','ENERGY_FORCE'].includes(run);

// Do not infer physical isolation, occupations or alter the base task on the user's behalf.
export function cp2kElectronicOutputScope(o,{initialSpin=false}={}) {
  const active=cp2kCanSetRealSpaceCubes(o.run);
  const common=active && o.periodic==='NONE' && (!o.poisson || ['AUTO','MT'].includes(o.poisson)) && Array.isArray(o.kpoints) && o.kpoints.length===3 &&
    o.kpoints.every(v=>+v===1) && !o.smearing && !o.unrestricted && !initialSpin &&
    o.charge!=='' && +o.charge===0 && +o.multiplicity===1;
  const extraVirtuals=o.moCubes && hasValue(o.moAddedMos) && +o.moAddedMos!==0;
  return {active,common,molden:common && o.solver==='diagonalization' && !extraVirtuals};
}

function buildElectronicOutputs(o,initialSpin) {
  const scope=cp2kElectronicOutputScope(o,{initialSpin});
  if (!scope.active || !o.multipoles && !o.moMolden) return {};
  const result={};
  if (!scope.common) tuningError(o.multipoles ? 'multipoles' : 'moMolden',messages.electronicScope);
  if (o.multipoles) {
    const reference=o.momentReference ?? electronicDefaults.momentReference;
    if (!['ZERO','COM'].includes(reference)) tuningError('momentReference',messages.badSelection);
    result.multipoles={reference,order:tuningNumber(o,'momentOrder','MAX_MOMENT',1,2,true)};
  }
  if (o.moMolden) {
    if (!scope.molden) tuningError('moMolden',messages.moldenSolver);
    result.moMolden={digits:tuningNumber(o,'moldenDigits','NDIGITS',3,12,true)};
  }
  return result;
}

function slabGeometryGap(frame,index) {
  if (!frame.cell || !isAligned(frame.cell)) return 0;
  const length=Math.abs(frame.cell[index][index]);
  const coords=frame.atoms.map(atom=>((atom.position[index]%length)+length)%length).sort((a,b)=>a-b);
  let gap=(coords[0] ?? 0)+length-(coords.at(-1) ?? length);
  for(let i=1;i<coords.length;i++) gap=Math.max(gap,coords[i]-coords[i-1]);
  return Number.isFinite(gap) && gap>=length/3 ? gap : 0;
}

function dimerDirection(value,atoms) {
  if (typeof value!=='string' || value.length>24000 || atoms<2 || atoms>256) tuningError('dimerVector',messages.dimerVector);
  const rows=value.trim().split(/\s*[;\r\n]+\s*/).map(s=>s.trim().split(/[\s,]+/));
  const decimal=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
  if (rows.length!==atoms || rows.some(row=>row.length!==3 || row.some(x=>!decimal.test(x) || !Number.isFinite(+x) || Math.abs(+x)>10000)))
    tuningError('dimerVector',messages.dimerVector);
  const values=rows.map(row=>row.map(Number));
  const length=Math.hypot(...values.flat());
  if (length<1e-9 || values.every(row=>row.every((x,i)=>Math.abs(x-values[0][i])<=1e-12)))
    tuningError('dimerVector',messages.dimerVector);
  return values.map(row=>row.map(x=>Number((x/length).toPrecision(12))));
}

function bsseMembership(o,n) {
  const read=(value,key)=>{
    if (typeof value!=='string' || value.length>24000) tuningError(key,messages.bsseMembership);
    const raw=value.trim().split(/[\s,]+/), numbers=raw.map(Number);
    if (raw.some((token,i)=>!/^\d+$/.test(token) || numbers[i]<1 || numbers[i]>n) ||
        new Set(numbers).size!==numbers.length) tuningError(key,messages.bsseMembership);
    return numbers.sort((a,b)=>a-b);
  };
  const a=read(o.bsseA,'bsseA'), b=read(o.bsseB,'bsseB');
  if (new Set([...a,...b]).size!==a.length+b.length || a.length+b.length!==n)
    tuningError('bsseB',messages.bsseMembership);
  return {a,b};
}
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

function controlSections(o,warnings,cubes={}) {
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
  return {wavefunction,scf,qs,mgrid:section('MGRID',['CUTOFF [Ry] '+cutoff,'REL_CUTOFF [Ry] '+relCutoff,...grid])};
}

export function cp2kControlDefaults(){
  return {run:'ENERGY_FORCE',solver:'diagonalization',cutoff:350,relativeCutoff:50,epsScf:1e-6,maxScf:100,
    charge:0,multiplicity:1,mixingAlpha:.4,broydenHistory:8};
}

// The include is intentionally supplied outside the export. It contains
// one complete SUBSYS, including the user's CELL, COORD and KIND sections.
export function buildCp2kControls(settings={}) {
  const defaults=cp2kControlDefaults();
  if (Object.keys(settings).some(key=>!Object.hasOwn(defaults,key))) throw Error('Unsupported CP2K control');
  const o={...tuningDefaults,...defaults,...settings};
  if (!['ENERGY','ENERGY_FORCE'].includes(o.run)||!['diagonalization','ot'].includes(o.solver)) throw Error('RUN_TYPE / SCF');
  const warnings=[],{mgrid,scf}=controlSections(o,warnings);
  const charge=number(o.charge,'CHARGE',-100000,100000,true),multiplicity=number(o.multiplicity,'MULTIPLICITY',1,999,true);
  const dft=['BASIS_SET_FILE_NAME "BASIS_MOLOPT"','POTENTIAL_FILE_NAME "GTH_POTENTIALS"',
    'CHARGE '+charge,'MULTIPLICITY '+multiplicity,...(multiplicity>1?['UKS TRUE']:[]),
    ...section('QS',['METHOD GPW']),...mgrid,...section('XC',section('XC_FUNCTIONAL PBE',[])),...section('SCF',scf)];
  const text=['! Supply a complete &SUBSYS with &CELL, &COORD and &KIND in subsystem.inc.',
    ...section('GLOBAL',['PROJECT structure','RUN_TYPE '+o.run,'PRINT_LEVEL MEDIUM']),'',
    ...section('FORCE_EVAL',['METHOD QUICKSTEP',...section('DFT',dft),'@INCLUDE "subsystem.inc"',
      ...(o.run==='ENERGY_FORCE' ? section('PRINT',section('FORCES ON',[])) : [])]),''].join('\n');
  return {files:[{name:'input.inp',text}],warnings};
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
    else if (method==='BROYDEN_MIXING') mixing.push('NBROYDEN '+tuningNumber(o,'broydenHistory','NBROYDEN',1,1000,true));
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

export function buildCp2kInput(frame,options,{constraintBasis,runFiles,isolated=false}={}) {
  if (!frame?.atoms?.length || frame.units && frame.units!=='angstrom') throw Error('请选择长度单位明确的结构。');
  const o=options, warnings=[];
  if (o.reviewTuning) warnings.push(messages.review[0]);
  if (o.reviewFixed) warnings.push(messages.fixedReview[0]);
  if (o.reviewCollective) warnings.push(messages.collectiveReview[0]);
  if (o.reviewDispersion) warnings.push(messages.dispersionReview[0]);
  if (o.reviewOptimization) warnings.push(messages.optimizerReview[0]);
  if (o.reviewVibration) warnings.push(messages.vibrationReview[0]);
  if (o.reviewMoCubes) warnings.push(messages.reviewMoCubes[0]);
  if (o.reviewElfCube) warnings.push(messages.reviewElfCube[0]);
  if (o.reviewMultipoles) warnings.push(messages.reviewMultipoles[0]);
  if (o.reviewMolden) warnings.push(messages.reviewMolden[0]);
  const original=cp2kPrintSource(o),exactOutputs=[];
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
  if (o.reviewGapw) tuningError('gapw',messages.reviewGapw);
  if (o.reviewDimer) tuningError('dimer',messages.reviewDimer);
  if (o.reviewTddfpt) warnings.push(messages.reviewTddfpt[0]);
  if (o.reviewBsse && o.run==='BSSE') tuningError('bsseA',messages.reviewBsse);
  if (o.reviewSccs) warnings.push(messages.reviewSccs[0]);
  if (o.reviewSlabDipole) warnings.push(messages.reviewSlabDipole[0]);
  if (o.reviewLdos) warnings.push(messages.reviewLdos[0]);
  for (const key of analysisReviews)
    if (o[key] && !(key==='reviewPdos' && o.reviewPdosMesh)) warnings.push(messages[key][0]);
  if (o.reviewTotalDos) warnings.push(messages.reviewTotalDos[0]);
  const gapw=Boolean(o.gapw && cp2kCanSetRealSpaceCubes(o.run));
  if (gapw && (!cp2kElectronicOutputScope(o).common || o.solver!=='diagonalization' ||
      !['PBE','PADE'].includes(o.functional) || o.dispersion || o.admm || o.restartFile || o.wavefunction ||
      o.printStress || o.mainStress || o.multipoles || o.moMolden || o.moCubes || o.elfCube || o.pdos ||
      o.cube || o.espCube || o.band || o.mulliken || o.hirshfeld))
    tuningError('gapw',messages.gapwScope);
  const extraFiles=o.extraBasisFiles ?? '';
  if (typeof extraFiles!=='string' || extraFiles.length>12288 || /\r(?!\n)/.test(extraFiles))
    tuningError('extraBasisFiles',['请逐行填写基组文件路径。','Enter one basis file path per line.']);
  const extra=[...new Set(extraFiles.split(/\r?\n/).filter(line=>line.trim()).map(line=>line.trim()))]
    .filter(name=>name!==o.basisFile?.trim?.());
  const customBasis=o.basisFile!=='BASIS_MOLOPT' || extra.length>0;
  if (gapw && (customBasis || o.potentialFile!=='GTH_POTENTIALS' ||
      Object.values(o.overrides).some(row=>row && [
        'basis','potential','potentialFile','auxBasis','magnetization','u','orbital'
      ].some(key=>row[key]!=='' && row[key]!=null))))
    tuningError('gapw',messages.gapwKinds);
  const sccs=o.sccs && o.run==='ENERGY';
  if (sccs && (gapw || o.functional!=='PBE' || km || o.periodic!=='XYZ' ||
      o.poisson && !['AUTO','PERIODIC'].includes(o.poisson) || o.solver!=='diagonalization' ||
      o.smearing || o.unrestricted || o.charge==='' || +o.charge!==0 || +o.multiplicity!==1 ||
      o.restartFile || o.wavefunction || o.printStress || o.mainStress || o.multipoles || o.moMolden ||
      o.moCubes || o.elfCube || o.pdos || o.cube || o.espCube || o.band || o.mulliken || o.hirshfeld))
    tuningError('sccs',messages.sccsScope);
  const sccsPermittivity=sccs ? tuningNumber(o,'sccsPermittivity','RELATIVE_PERMITTIVITY',1,100) : undefined;
  const cubes=realSpaceCubes(o,km);
  if (km && o.solver==='ot') throw Error('此版本的 k 点预设需要使用对角化。');
  if (km && o.pdos) tuningError('pdos',messages.pdosMesh);
  const basisFiles=[...new Set([o.basisFile,...extra,...(admm ? [o.auxBasisFile] : [])])];
  if (basisFiles.length>12)
    tuningError('extraBasisFiles',['基组文件合计最多 12 个，含辅助基组。','Use up to 12 basis files, including auxiliary bases.']);
  for (const [field,files] of [['basisFile',[o.basisFile]],['extraBasisFiles',extra],
    ['potentialFile',[o.potentialFile]],['auxBasisFile',admm ? [o.auxBasisFile] : []]]) {
    if (files.some(s=>typeof s!=='string' || !s.trim() || s.length>1024 || /["'!#$\x00-\x1f\x7f]/.test(s) || /^\s*@/.test(s)))
      tuningError(field,['请输入有效的基组和赝势文件路径。','Enter valid paths to the basis and potential files.']);
  }
  if (customBasis) warnings.push('已引用其他基组库。请在目标机器上准备数据文件，并核对每个 KIND 的基组名称和赝势。');
  const geometry=templateFrame(frame,o);
  const doDimer=o.dimer && o.run==='GEO_OPT';
  if (doDimer && (o.functional!=='PBE' || !cp2kElectronicOutputScope({...o,run:'ENERGY'}).common ||
      o.optimizer!=='CG' || o.restartFile || o.wavefunction || o.dispersion || o.collective?.length ||
      geometry.atoms.some(atom=>atom.movable?.some(flag=>flag===false)) ||
      Object.values(o.overrides).some(row=>row && ((row.magnetization!=null && +row.magnetization!==0) || row.u!=null && row.u!==''))))
    tuningError('dimer',messages.dimerScope);
  const dimer=doDimer ? {dr:tuningNumber(o,'dimerDr','DR [angstrom]',1e-5,.2),direction:dimerDirection(o.dimerVector,geometry.atoms.length)} : undefined;
  const doTddfpt=o.tddfpt && o.run==='ENERGY';
  if (doTddfpt && (!cp2kElectronicOutputScope(o).common || o.solver!=='diagonalization' || o.functional!=='PBE' ||
      gapw || sccs || o.slabDipole || o.totalDos || o.restartFile || o.wavefunction || o.dispersion ||
      o.multipoles || o.moMolden || o.moCubes || o.elfCube || o.cube || o.espCube || o.pdos || o.band ||
      customBasis || o.potentialFile!=='GTH_POTENTIALS'))
    tuningError('tddfpt',messages.tdScope);
  const tddfpt=doTddfpt ? {states:tuningNumber(o,'tddfptStates','NSTATES',1,6,true)} : undefined;
  const doBsse=o.run==='BSSE';
  if (doBsse && (!o.bsseNeutral || !cp2kElectronicOutputScope({...o,run:'ENERGY'}).common ||
      o.functional!=='PBE' || o.solver!=='diagonalization' || customBasis ||
      o.potentialFile!=='GTH_POTENTIALS' || o.restartFile || o.wavefunction || o.printForce || o.printStress ||
      o.mainForce || o.mainStress || o.dispersion || o.collective?.length ||
      geometry.atoms.some(atom=>atom.movable?.some(flag=>flag===false)) ||
      o.cube || o.espCube || o.pdos || o.band || o.mulliken || o.hirshfeld))
    tuningError('bsseNeutral',messages.bsseScope);
  const bsse=doBsse ? bsseMembership(o,geometry.atoms.length) : undefined;
  const correctSlab=o.slabDipole && cp2kCanSetRealSpaceCubes(o.run);
  const sampleDos=o.totalDos && cp2kCanSetRealSpaceCubes(o.run);
  const declared3d=axisKeys.every((_,axis)=>frame.pbc?.[axis]===true && isInputTaskAxisKnown(frame,axis));
  if (sampleDos && (gapw || sccs || correctSlab || o.functional!=='PBE' || !km || o.periodic!=='XYZ' ||
      o.poisson && !['AUTO','PERIODIC'].includes(o.poisson) || o.solver!=='diagonalization' ||
      !declared3d ||
      o.unrestricted || o.charge==='' || +o.charge!==0 || +o.multiplicity!==1 ||
      o.pdos || o.moCubes || o.elfCube || o.multipoles || o.moMolden || o.band))
    tuningError('totalDos',messages.totalDosScope);
  const deltaDos=sampleDos ? tuningNumber(o,'dosDeltaE','DELTA_E',.0001,.1) : undefined;
  const totalDos=sampleDos ? {delta:deltaDos,deltaEv:deltaDos*hartreeEv,kpoints:k} : undefined;
  if (correctSlab && (gapw || sccs || o.functional!=='PBE' || km || o.periodic!=='XYZ' ||
      o.poisson && !['AUTO','PERIODIC'].includes(o.poisson) ||
      !declared3d ||
      !isAligned(geometry.cell) || o.smearing || o.solver!=='diagonalization' ||
      o.charge==='' || +o.charge!==0 || +o.multiplicity!==1 || o.unrestricted || o.dispersion ||
      o.restartFile || o.wavefunction || o.printStress || o.mainStress ||
      o.multipoles || o.moMolden || o.moCubes || o.elfCube || o.pdos || o.band))
    tuningError('slabDipole',messages.slabScope);
  let slabDipole;
  if (correctSlab) {
    if (!axisKeys.includes(o.slabAxis)) tuningError('slabAxis',messages.badSelection);
    if (!o.slabConfirm) tuningError('slabConfirm',messages.slabConfirm);
    const vacuum=slabGeometryGap(geometry,axisKeys.indexOf(o.slabAxis));
    if (vacuum<6 || geometry.atoms.length<2) tuningError('slabAxis',messages.slabVacuum);
    slabDipole={axis:o.slabAxis,vacuum};
  }
  if (o.periodic!=='XYZ' && !isAligned(geometry.cell)) throw Error('本版本的非周期或部分周期预设使用沿笛卡尔轴的正交晶胞。请在结构工作台调整晶胞。');
  const kinds=cp2kGeometryKinds(geometry);
  let electrons=0,electronsKnown=true;
  let initialSpin=false;
  const kindBlocks=[];
  const appliedKinds=[];
  for (const kind of kinds) {
    const library=cp2kLibraryFor(kind.element,o.functional);
    const entry=o.overrides[kind.name] ?? {};
    if (gapw && !Object.hasOwn(allElectronZ,kind.element)) tuningError('gapw',messages.gapwScope);
    const potential=gapw ? 'ALL' : entry.potential || library.potential;
    const basis=gapw ? 'DZVP-ALL-PADE' : entry.basis || library.preferred;
    if (typeof potential!=='string' || !validToken.test(potential) || typeof basis!=='string' || !cp2kBasisName.test(basis))
      throw Error('请给 '+kind.name+' 选择或填写基组与赝势。');
    const family=/^GTH-(PBE|BLYP|PADE)(?:-q\d+)?$/i.exec(potential)?.[1];
    if (family && family.toUpperCase()!==(hybrid ? 'PBE' : o.functional)) throw Error(kind.name+' 的 GTH 赝势与所选泛函不一致。');
    const q=potential.match(/-q(\d+)$/i)?.[1], bq=basis.match(/-q(\d+)$/i)?.[1];
    if (q && bq && +q!==+bq) throw Error(kind.name+' 的基组和赝势价电子数不一致。');
    if (gapw) electrons+=allElectronZ[kind.element]*kind.count;
    else if (!q) electronsKnown=false;
    else electrons+=Number(q)*kind.count;
    if (!gapw && (!library.basis.includes(basis) || !library.potentials.includes(potential)))
      warnings.push(kind.name+' 使用自定义基组或赝势，请核对目标机器的数据文件。');
    const kindBody=['ELEMENT '+kind.element,'BASIS_SET '+(admm ? 'ORB ' : '')+basis,'POTENTIAL '+potential];
    const potentialFile=entry.potentialFile?.trim();
    if (potentialFile && potentialFile!=='-') {
      if (potentialFile.length>1024 || /["\x00-\x1f]/.test(potentialFile)) throw Error('请输入有效的基组和赝势文件路径。');
      kindBody.push('POTENTIAL_FILE_NAME '+quoted(potentialFile));
    }
    if (admm) {
      const auxiliary=entry.auxBasis;
      if (typeof auxiliary!=='string' || !cp2kBasisName.test(auxiliary)) throw Error('请为 '+kind.name+' 填写 ADMM 辅助基组。');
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
  const ghostBlocks=[];
  if (bsse) {
    const labels=new Set(appliedKinds.map(row=>row.name.toUpperCase())), valence=new Map();
    if (!electronsKnown || initialSpin || Object.values(o.overrides).some(e=>e &&
        (e.u!=null && e.u!=='' || Boolean(e.potentialFile)))) tuningError('bsseNeutral',messages.bsseScope);
    for(const kind of appliedKinds) {
      const library=cp2kLibraryFor(kind.element,'PBE');
      if (!['H','C','N','O'].includes(kind.element) || !library.basis.includes(kind.basis) ||
          !library.potentials.includes(kind.potential)) tuningError('bsseNeutral',messages.bsseScope);
      if (kind.name.length>32 || labels.has((kind.name+'_ghost').toUpperCase())) tuningError('bsseA',messages.bsseGhost);
      valence.set(kind.name,+kind.potential.match(/-q(\d+)$/i)[1]);
      ghostBlocks.push(...section('KIND '+kind.name+'_ghost',['ELEMENT '+kind.element,'BASIS_SET '+kind.basis,'GHOST TRUE']));
    }
    for(const group of [bsse.a,bsse.b]){
      const count=group.reduce((n,index)=>n+valence.get(cp2kKindLabel(geometry.atoms[index-1])),0);
      if (!Number.isSafeInteger(count) || count<=0 || count%2) tuningError('bsseNeutral',messages.bsseScope);
    }
  }
  if (admm && (multiplicity!==1 || o.unrestricted || initialSpin))
    throw Error('此 ADMM 预设仅用于闭壳层单点。其他自旋设置可在项目编辑器定制。');
  if (electronsKnown && (electrons-charge<multiplicity-1 || (electrons-charge-(multiplicity-1))%2!==0))
    throw Error('价电子数、总电荷与自旋多重度不相容。');
  if (sccs && initialSpin) tuningError('sccs',messages.sccsScope);
  if (slabDipole && initialSpin) tuningError('slabDipole',messages.slabScope);
  const grouped=o.ldos && cp2kCanSetRealSpaceCubes(o.run);
  if (grouped && (km || gapw || sccs || correctSlab || sampleDos || doTddfpt || o.functional!=='PBE' ||
      o.solver!=='diagonalization' || o.smearing || o.unrestricted || initialSpin || o.band ||
      o.charge==='' || +o.charge!==0 || +o.multiplicity!==1))
    tuningError('ldos',messages.ldosScope);
  const pdosSyntax=o.pdos || grouped ? o.ldosSyntax ?? '9.1' : undefined;
  if (pdosSyntax!==undefined && !['9.1','2026.2'].includes(pdosSyntax)) tuningError('ldosSyntax',messages.ldosSyntax);
  const ldos=grouped ? {syntax:pdosSyntax,groups:cp2kProjectionGroups(o.ldosGroups,geometry.atoms.length),components:Boolean(o.ldosComponents)} : undefined;
  if (ldos && !ldos.groups) tuningError('ldosGroups',messages.ldosGroups);
  if (totalDos && initialSpin) tuningError('totalDos',messages.totalDosScope);
  if (tddfpt && (initialSpin || !electronsKnown || appliedKinds.some(kind=>{
      const stock=cp2kLibraryFor(kind.element,'PBE');
      return !['H','C','N','O'].includes(kind.element) || !stock.basis.includes(kind.basis) ||
        !stock.potentials.includes(kind.potential) || Boolean(o.overrides[kind.name]?.potentialFile) ||
        hasValue(o.overrides[kind.name]?.u);
    }))) tuningError('tddfpt',messages.tdScope);
  const electronicOutputs=buildElectronicOutputs(o,initialSpin);
  const {wavefunction,scf,qs,mgrid}=controlSections(o,warnings,cubes);
  const poisson=o.poisson && o.poisson!=='AUTO' ? o.poisson :
    o.periodic==='XYZ' ? 'PERIODIC' : o.periodic==='NONE' ? 'MT' : 'ANALYTIC';
  if (!poissonChoices(o.periodic).includes(poisson)) tuningError('poisson',messages.poissonMismatch);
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
    const terms=[];
    if (model==='INHERIT' || o.omitDispersionFile || o.omitDispersionRef) warnings.push(messages.dispersionInherited[0]);
    if (model!=='INHERIT') terms.push('TYPE '+model);
    if (!o.omitDispersionRef) {
      // Preserve an explicitly imported reference even after XC changes.
      const ref=o.dispersionRef??'';
      if (typeof ref!=='string' || ref!=='' && !/^[a-zA-Z0-9][a-zA-Z0-9+_.()-]{0,79}$/.test(ref))
        tuningError('dispersionRef',messages.dispersionRef);
      if (ref && ref.toUpperCase()!==o.functional) warnings.push(messages.dispersionMismatch[0]);
      terms.push('REFERENCE_FUNCTIONAL '+(ref||o.functional));
    }
    if (!o.omitDispersionFile) {
      let path;
      try {path=checkedCp2kPath(o.dispersionFile,'D3 数据文件路径');}
      catch {tuningError('dispersionFile',messages.dispersionFile);}
      // Unlike the basis and potential paths, the 9.1 D3 parameter reader
      // truncates a quoted filename to blanks, even for "dftd3.dat".
      if (/[\s\\;[\]$@&<>|]/u.test(path)) tuningError('dispersionFile',messages.dispersionFile);
      terms.push('PARAMETER_FILE_NAME '+path);
    }
    for (const row of o.dispersionScales ?? []) {
      if (!Array.isArray(row) || !/^(D3_SCALING|D3BJ_SCALING)$/i.test(row[0]) ||
          row.length!==(row[0].toUpperCase()==='D3_SCALING'?4:5) ||
          !row.slice(1).every(v=>typeof v==='string' && /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eEdD][+-]?\d+)?$/.test(v) &&
            Number.isFinite(+v.replace(/[dD]/,'e')))) tuningError('dispersionModel',messages.dispersionScales);
      terms.push(row.join(' '));
    }
    xc.push(...section('VDW_POTENTIAL',['POTENTIAL_TYPE PAIR_POTENTIAL',...section('PAIR_POTENTIAL',terms)]));
  }
  const dft=[...new Set((gapw ? ['ALL_BASIS_SETS'] : basisFiles).map(name=>'BASIS_SET_FILE_NAME '+quoted(name.trim()))),
    'POTENTIAL_FILE_NAME '+quoted(gapw ? 'POTENTIAL' : o.potentialFile.trim()),
    'CHARGE '+charge,'MULTIPLICITY '+multiplicity,...(multiplicity>1 || o.unrestricted || initialSpin ? ['UKS TRUE'] : []),
    ...(wavefunction ? ['WFN_RESTART_FILE_NAME '+wavefunction] : []),
    ...section('QS',['METHOD '+(gapw ? 'GAPW' : 'GPW'),...qs]),...section('POISSON',['PERIODIC '+o.periodic,'PSOLVER '+poisson]),
    ...mgrid,
    ...section('XC',xc),...section('SCF',scf),
    ...(admm ? section('AUXILIARY_DENSITY_MATRIX_METHOD',['METHOD BASIS_PROJECTION','ADMM_PURIFICATION_METHOD NONE',
      'EXCH_CORRECTION_FUNC PBEX']) : [])];
  if (slabDipole) dft.push('SURFACE_DIPOLE_CORRECTION TRUE','SURF_DIP_DIR '+slabDipole.axis);
  if (sccs) dft.push(...section('SCCS ON',['METHOD ANDREUSSI','DERIVATIVE_METHOD FFT',
    'RELATIVE_PERMITTIVITY '+sccsPermittivity,'EPS_SCCS 0.001','EPS_SCF 0.3','MIXING 0.6','MAX_ITER 100',
    ...section('ANDREUSSI',['RHO_MIN 0.0001','RHO_MAX 0.001'])]));
  if (km) dft.push(...section('KPOINTS',['SCHEME MONKHORST-PACK '+k.join(' ')]));
  const printDFT=[];
  const vibration=o.run==='VIBRATIONAL_ANALYSIS';
  if (vibration && o.vibrationIr) {
    if (o.periodic!=='NONE') throw Error('此 IR 输入预设用于无周期分子。周期体系请在项目编辑器中配置。');
    printDFT.push(...section('MOMENTS ON',['PERIODIC FALSE']));
  }
  const {multipoles,moMolden}=electronicOutputs;
  if (multipoles) printDFT.push(...section('MOMENTS ON',[
    'PERIODIC FALSE','MAX_MOMENT '+multipoles.order,'REFERENCE '+multipoles.reference,'FILENAME __STD_OUT__']));
  if (moMolden) printDFT.push(...section('MO_MOLDEN ON',[
    'GTO_KIND SPHERICAL','NDIGITS '+moMolden.digits]));
  for (const flag of ['mulliken','hirshfeld']) {
    const name=flag.toUpperCase(), source=original?.population[name];
    if (o[flag] || source) printDFT.push(...printBlock(name,o[flag],source,o,warnings,exactOutputs));
  }
  if (totalDos) printDFT.push(...section('DOS ON',['DELTA_E '+totalDos.delta,'FILENAME DOS']));
  if (o.pdos || ldos) {
    const unified=pdosSyntax==='2026.2';
    printDFT.push(...section(unified ? 'DOS ON' : 'PDOS ON',['NLUMO '+(o.solver==='ot' ? 0 : -1),
      ...(unified ? section('PDOS',[]) : []),
      ...(ldos?.groups ?? []).flatMap(group=>section('LDOS',['LIST '+group.join(' '),...(ldos.components ? ['COMPONENTS TRUE'] : [])]))]));
  }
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
  const initial=cp2kMdVelocity(frame,o);
  const pair=exportCp2kPair({...geometry,atoms:geometry.atoms.map(({force,moment,...atom})=>atom)},{
    precision:number(o.precision,'坐标小数位数',0,16,true),constraintBasis});
  const fragment=file=>file.text.trimEnd().split('\n').filter(line=>!line.startsWith('!'));
  const collective=cp2kCollectiveText(geometry,o.collective ?? []);
  const geometryLines=fragment(pair.files[0]);
  if (initial) geometryLines.push(...section('VELOCITY',initial.rows));
  const tdProperty=tddfpt ? section('PROPERTIES',section('TDDFPT',[
    'NSTATES '+tddfpt.states,'MAX_ITER 100','CONVERGENCE [eV] 0.00001','RKS_TRIPLETS FALSE',
    ...section('XC',['2ND_DERIV_ANALYTICAL TRUE',...section('XC_FUNCTIONAL PBE',[])])])) : [];
  const counterpoise=bsse ? section('BSSE',[
    ...[bsse.a,bsse.b].flatMap(group=>section('FRAGMENT',['LIST '+group.join(' ')])),
    ...[['1 0','1 0'],['0 1','0 1'],['1 1','1 0'],['1 1','0 1'],['1 1','1 1']].flatMap(([glb,sub])=>
      section('CONFIGURATION',['GLB_CONF '+glb,'SUB_CONF '+sub,'CHARGE 0','MULTIPLICITY 1']))
  ]) : [];
  const forceEval=['METHOD QUICKSTEP',...counterpoise,...tdProperty,...section('DFT',dft),
    ...section('SUBSYS',[...geometryLines,...kindBlocks,...ghostBlocks,...collective.definitions])];
  const stress=mainStress || o.printStress || o.run==='CELL_OPT' || npt;
  if (hybrid && stress) throw Error('杂化单点预设不生成解析应力。请在项目编辑器核对所需方法。');
  if (stress && o.periodic!=='XYZ') throw Error('本生成器的解析应力选项用于三维周期体系。');
  if (stress) forceEval.splice(1,0,'STRESS_TENSOR ANALYTICAL');
  if (mainForce || mainStress || original?.main.FORCES || original?.main.STRESS_TENSOR || implicitForceTable(o)) forceEval.push(...section('PRINT',[
    ...printBlock('FORCES',mainForce,original?.main.FORCES,o,warnings,exactOutputs),
    ...printBlock('STRESS_TENSOR',mainStress,original?.main.STRESS_TENSOR,o,warnings,exactOutputs)]));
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
    const print=({key,enabled,interval})=>{
      const source=original?.motion[key];
      return printBlock(key,enabled,source,o,warnings,exactOutputs,interval);
    };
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
      // The transition-state CG implementation supports only 2PNT on both axes.
      if (dimer) {
        const cg=section('CG',section('LINE_SEARCH',['TYPE 2PNT']));
        opt.push(...cg,'TYPE TRANSITION_STATE',...section('TRANSITION_STATE',[
          'METHOD DIMER',...section('DIMER',['DR [angstrom] '+dimer.dr,
            ...section('DIMER_VECTOR',dimer.direction.map(row=>row.join(' '))),
            ...section('ROT_OPT',['OPTIMIZER CG',...cg])])]));
      }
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
  if (o.run==='ENERGY' && o.printForce) warnings.push('单点计算中勾选「计算原子受力」后才能输出原子力。');
  if (motion.length) result.push('',...section('MOTION',motion));
  const text=result.join('\n')+'\n';
  if (exactOutputs.length) {
    const reserved=[...(runFiles ?? [o.project+'.inp']),...cp2kDependencies(text).map(dep=>dep.value),
      ...cp2kDefaultOutputFiles(o.project,outputSchedule)];
    checkCp2kOutputNames(exactOutputs,reserved,{isolated});
  }
  return {text,frame:geometry,kinds:appliedKinds,warnings:[...new Set(warnings)],solver:poisson,
    ...(exactOutputs.length && {exactOutputs}),...(pdosSyntax && {pdosSyntax}),
    forceTable:mainForce && o.run!=='ENERGY' ? tableDestination(original?.main.FORCES) : null,
    stressTable:mainStress && o.run!=='ENERGY' ? tableDestination(original?.main.STRESS_TENSOR) : null,
    ...(initial && {initialVelocity:{unit:initial.unit,count:initial.rows.length,maximum:initial.maximum,potim:initial.potim}}),
    outputSchedule,realSpaceCubes:cubes,electronicOutputs,method:gapw ? 'GAPW' : 'GPW',
    sccs:sccs ? {permittivity:sccsPermittivity} : undefined,slabDipole,totalDos,ldos,dimer,tddfpt,bsse,mainForce,mainStress,restartReview,fragments:[
      {name:'method.inc',lines:dft,indent:4},{name:'structure.inc',lines:geometryLines,indent:4},
      ...(constraints.length ? [{name:'constraints.inc',lines:constraints,indent:4}] : [])
    ],
    electrons:electronsKnown ? electrons-charge : undefined};
}

export function buildCp2kScanFiles(frame,options,scan,{constraintBasis}={}) {
  const cases=cp2kScanCases(options,scan), files=[], encoder=new TextEncoder();
  let size=0;
  for (const row of cases) {
    const runFiles=[row.input,row.output].map(path=>path.slice(row.id.length+1));
    const {text}=buildCp2kInput(frame,{...options,...row},{constraintBasis,runFiles,isolated:true});
    size+=encoder.encode(text).length;
    if (size>60*1024*1024) throw Error('扫描项目超过 60 MiB，请缩小扫描范围。');
    files.push({name:row.input,text});
  }
  files.push({name:'scan.json',text:JSON.stringify({format:'RemoteDrive-Term CP2K scan v1',cases},null,2)+'\n'},
    {name:'README.txt',text:'在各算例目录运行：cp2k.ssmp -i input.inp -o cp2k.out\n所有配套文件按各算例工作目录解析。完成后在 CP2K 计算分析中加载 scan.json。\n'});
  return files;
}
