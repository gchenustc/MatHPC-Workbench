import {requireCp2kOccupancy} from './site-occupancy.mjs';
import {cellFromParameters} from './vasp.mjs';
import {coordinateTransform} from './geometry-edit.mjs';
import {elementStyle} from './visual/elements.mjs';
import {decimalFormatter} from './precision.mjs';

const bohr=.529177210903;
const numeric=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eEdD][+-]?\d+)?$/;
const num=value=>numeric.test(value ?? '') ? Number(value.replace(/[dD]/g,'e')) : NaN;
const element=value=>{
  const style=elementStyle(value);
  return style.z ? style.symbol : undefined;
};
const lines=text=>String(text).replace(/^\uFEFF/,'').split(/\r\n|\n|\r/);
const words=line=>[...line.matchAll(/"([^"]*)"|'([^']*)'|([^\s#!]+)/g)].map(match=>match[1] ?? match[2] ?? match[3]);
function strip(line) {
  const token=/("(?:\\.|[^"])*"|'(?:\\.|[^'])*')|([!#].*$)/g;
  return line.replace(token,(all,quote)=>quote ?? '').trim();
}

// CP2K's input parser reads a trailing, unquoted backslash as a
// continuation marker, not a token in the keyword's value list.
function hasContinuation(text) {
  if (!text.endsWith('\\')) return false;
  let quote;
  for (let i=0; i<text.length-1; i++) {
    const ch=text[i];
    if (quote) {
      if (ch==='\\') i++;
      else if (ch===quote) quote=undefined;
    } else if (ch==='"' || ch==="'") quote=ch;
  }
  return !quote;
}
function* logicalLines(text) {
  let pending;
  const missing=start=>Error('CP2K 输入第 '+(start+1)+' 行的续行缺少后续内容。');
  for (const [index,raw] of lines(text).entries()) {
    const value=strip(raw);
    if (!value) continue;
    if (pending && /^[&@]/.test(value)) throw missing(pending.index);
    const continued=hasContinuation(value);
    if (continued) {
      pending ??= {index,raw,parts:[]};
      pending.parts.push(value.slice(0,-1).trimEnd());
    } else if (pending) {
      pending.parts.push(value);
      yield {index:pending.index,raw:pending.raw,value:pending.parts.join(' ')};
      pending=undefined;
    } else yield {index,raw,value};
  }
  if (pending) throw missing(pending.index);
}
const section=(node,name)=>node?.sections.find(child=>child.name===name);
const sections=(node,name)=>node?.sections.filter(child=>child.name===name) ?? [];
const keyword=(node,...names)=>node?.rows.findLast(row=>names.includes(row[0].toUpperCase()))?.slice(1) ?? [];
const repeated=(node,name)=>(node?.rows ?? []).filter(row=>row[0].toUpperCase()===name).map(row=>row.slice(1));
export function cp2kKindLibraries(node) {
  const elementName=keyword(node,'ELEMENT','ELEMENT_SYMBOL');
  const bases=repeated(node,'BASIS_SET').map(args=>({
    type:args.length>1 ? args[0].toUpperCase() : 'ORB',
    name:args.length===1 || args.length===2 || args.length===3 && /^(?:GTO|STO)$/i.test(args[1]) ? args.at(-1) : undefined
  }));
  const potential=keyword(node,'POTENTIAL','POT');
  const potentialName=potential.length<=2 ? potential.at(-1) : undefined;
  const file=keyword(node,'POTENTIAL_FILE_NAME')[0];
  return {elementName,element:element(elementName[0] ?? node.args[0]),bases,potentialName,
    potentialFile:file==='-' ? undefined : file};
}
function multiplier(unit) {
  const key=String(unit || 'angstrom').toLowerCase().replace(/[\[\]]/g,'');
  if (['angstrom','ang','a'].includes(key)) return 1;
  if (['bohr','au','a.u.'].includes(key)) return bohr;
  if (key==='nm') return 10;
  throw Error('未识别的 CP2K 长度单位 '+key+'。');
}
function quantities(fields,count) {
  const copy=fields.slice();
  const scale=copy[0]?.startsWith('[') ? multiplier(copy.shift()) : 1;
  const values=copy.slice(0,count).map(num);
  if (values.length!==count || !values.every(Number.isFinite)) throw Error('晶胞长度或向量不完整。');
  return values.map(n=>n*scale);
}
function cellGeometry(node) {
  if (!node) return null;
  const abc=keyword(node,'ABC'), vectors=['A','B','C'].map(key=>keyword(node,key));
  const angles=node.rows.findLast(row=>/^(?:ALPHA_BETA_GAMMA|ANGLES)$/i.test(row[0]))?.slice(1) ?? [];
  let cell;
  if (vectors.some(v=>v.length)) {
    if (!vectors.every(v=>v.length) || abc.length) throw Error('CP2K 晶胞向量 A/B/C 不完整，或与 ABC 同时定义。');
    cell=vectors.map(row=>quantities(row,3));coordinateTransform(cell);
  } else if (abc.length) {
    const values=angles[0]?.startsWith('[') ? angles.slice(1) : angles;
    if (angles[0]?.startsWith('[') && !/^\[(?:deg|degree)\]$/i.test(angles[0])) throw Error('未识别的 CP2K 晶胞角度单位。');
    if (angles.length && (values.length!==3 || !values.map(num).every(Number.isFinite))) throw Error('CP2K 晶胞须提供三个有限的角度。');
    cell=cellFromParameters(...quantities(abc,3),...(values.length ? values.map(num) : [90,90,90]));
  }
  const periodic=(keyword(node,'PERIODIC')[0] || 'XYZ').toUpperCase();
  if (!/^(?:NONE|XYZ|XY|XZ|YZ|X|Y|Z)$/.test(periodic)) throw Error('未识别的 CP2K 周期边界 '+periodic+'。');
  return {cell,pbc:['X','Y','Z'].map(key=>periodic.includes(key) && periodic!=='NONE'),file:keyword(node,'CELL_FILE_NAME')[0]};
}

export function parseCp2kInputTree(source,{locations}={}) {
  const root={name:'',rows:[],sections:[]}, stack=[root], warnings=[];
  for (const {index:i,value:text} of logicalLines(source)) {
    if (text.startsWith('@') || /\$\{[^}]+\}/.test(text)) {
      warnings.push('存在未展开的 CP2K 预处理指令或变量。');
      continue;
    }
    const row=words(text);
    let parent=stack.at(-1);
    if (/^&end$/i.test(row[0])) {
      if (stack.length===1 || row[1] && row[1].toUpperCase()!==parent.name)
        throw Error('CP2K 输入第 '+(i+1)+' 行结束节与起始节不一致。');
      stack.pop();
    } else if (/^&[a-z0-9_]+$/i.test(row[0])) {
      const child={name:row[0].slice(1).toUpperCase(),args:row.slice(1),rows:[],sections:[]};
      locations?.set(child,i);
      parent.sections.push(child);stack.push(child);
    } else {
      locations?.set(row,i);
      parent.rows.push(row);
    }
  }
  if (stack.length>1) throw Error('CP2K 输入的 &'+stack.at(-1).name+' 尚未闭合。');
  return {root,warnings:[...new Set(warnings)]};
}
function atomRows(node,kinds,geometry,bare=false) {
  if (!node) return [];
  const scaled=node.rows.findLast(row=>row[0].toUpperCase()==='SCALED');
  const value=(scaled?.[1] ?? 'TRUE').replace(/^\.(.+)\.$/,'$1');
  if (scaled && !/^(?:T|TRUE|YES|ON|1|F|FALSE|NO|OFF|0)$/i.test(value)) throw Error('CP2K SCALED 需要有效的逻辑值。');
  const fractional=Boolean(scaled && /^(?:T|TRUE|YES|ON|1)$/i.test(value));
  const scale=fractional ? 1 : multiplier(keyword(node,'UNIT')[0]);
  const transform=fractional && geometry?.cell ? coordinateTransform(geometry.cell) : null;
  if (fractional && !transform) throw Error('分数坐标需要完整晶胞。');
  const coords=node.rows.filter(row=>bare || !/^(?:SCALED|UNIT)$/i.test(row[0]));
  const output=[];
  if (coords.length>100_000) throw Error('结构超过 100,000 个原子。');
  for (const [i,row] of coords.entries()) {
    const kind=row[0], symbol=kinds.get(kind.toUpperCase()) ?? element(kind) ?? element(/^[A-Za-z]{1,2}(?=[_-]|\d)/.exec(kind)?.[0]);
    const position=row.slice(1,4).map(num);
    if (position.length!==3 || !position.every(Number.isFinite) || bare && (row.length!==4 || !element(kind))) {
      if (bare) return [];
      throw Error('&COORD 中第 '+(i+1)+' 个原子缺少有效的三维坐标。');
    }
    output.push({id:i+1,element:symbol ?? 'X',...(kind!==symbol && {label:kind}),
      position:transform ? transform.toCartesian(position) : position.map(n=>n*scale)});
  }
  return output;
}
function fixedRules(root,warnings) {
  const motion=section(root,'MOTION'), constraint=section(motion,'CONSTRAINT') ?? section(root,'CONSTRAINT');
  const result=[];
  for (const item of [...sections(constraint,'FIXED_ATOMS'),...sections(root,'FIXED_ATOMS')]) {
    const mode=(keyword(item,'COMPONENTS_TO_FIX')[0] || 'XYZ').toUpperCase();
    if (!/^(?:X|Y|Z|XY|XZ|YZ|XYZ)$/.test(mode)) throw Error('未识别的 COMPONENTS_TO_FIX '+mode+'。');
    if (section(item,'RESTRAINT') || item.rows.some(row=>/^(?:MOLNAME|MOL_PART)$/i.test(row[0]))) {
      warnings.push('分子选择或谐和约束需要结合拓扑解析，本次未将其标为固定。');continue;
    }
    const terms=item.rows.filter(row=>row[0].toUpperCase()==='LIST').flatMap(row=>row.slice(1).join(' ').split(/[\s,]+/));
    const ranges=[];
    for (const term of terms) {
      const m=/^(\d+)(?:\.\.(\d+))?$/.exec(term);
      if (!m || +m[1]<1 || +(m[2]||m[1])<+m[1] || !Number.isSafeInteger(+(m[2]||m[1])))
        throw Error('FIXED_ATOMS 的 LIST 含无法解析的原子编号 '+term+'。');
      ranges.push([+m[1],+(m[2]||m[1])]);
    }
    if (ranges.length) result.push({mode,ranges});
  }
  return result;
}

// Keep the two FORCES print keys separate: one is a trajectory and one is
// FORCE_EVAL output. The energy print key lives under MOTION/MD instead.
function generatorOutputs(motion,force,dft) {
  const read=(parent,names)=>Object.fromEntries(names.flatMap(name=>{
    const block=section(section(parent,'PRINT'),name);
    if (!block) return [];
    return [[name,{level:block.args[0]?.toUpperCase(),rows:block.rows,each:section(block,'EACH')?.rows ?? []}]];
  }));
  return {
    motion:{...read(motion,['TRAJECTORY','VELOCITIES','CELL','FORCES','STRESS','RESTART','RESTART_HISTORY']),
      ...read(section(motion,'MD'),['ENERGY'])},
    main:read(force,['FORCES','STRESS_TENSOR']),
    population:read(dft,['MULLIKEN','HIRSHFELD'])
  };
}

// A comparison belongs to this open input only. Do not include its original
// text in worker messages, saved settings, templates, or exported projects.
const sourceBySettings=new WeakMap();
export const cp2kInputSource=settings=>sourceBySettings.get(settings);
export async function loadCp2kModelWithSource(input,read) {
  let main;
  const expanded=await expandCp2kInput(input,read,{onFile:(path,text)=>{if (path===input) main=text;}});
  const model=readCp2kInput(expanded,{allowBare:/\.inc$/i.test(input)});
  const processed=/^\s*@(SET|INCLUDE)\s+/im.test(main);
  const text=processed ? expanded : main;
  sourceBySettings.set(model.settings,{name:input.split('/').at(-1),text,processed});
  return model;
}

// Only lift reviewed scalar fields into the form. Arbitrary source text, in
// particular thermostat state, must never become a generated directive.
const falseLogical=/^(?:OFF|FALSE|F|NO|0|\.FALSE\.)$/i;
const trueLogical=/^(?:ON|TRUE|T|YES|1|\.TRUE\.)$/i;
const enabledSection=node=>Boolean(node && !falseLogical.test(node.args[0] ?? ''));
function extraRows(node,allowed) {
  if (!node) return false;
  const seen=new Set();
  for (const [name] of node.rows) {
    const key=name.toUpperCase();
    if (!allowed.includes(key) || seen.has(key)) return true;
    seen.add(key);
  }
  return false;
}

function generatorDispersion(xc,functional) {
  const groups=sections(xc,'VDW_POTENTIAL'), group=groups[0];
  if (!group) return {};
  const pairs=sections(group,'PAIR_POTENTIAL'), pair=pairs[0];
  const style=keyword(group,'POTENTIAL_TYPE','DISPERSION_FUNCTIONAL')[0]?.toUpperCase() || 'NONE';
  const model=keyword(pair,'TYPE')[0]?.toUpperCase() || 'DFTD3';
  const ref=keyword(pair,'REFERENCE_FUNCTIONAL')[0]?.toUpperCase();
  const supported=groups.length===1 && style==='PAIR_POTENTIAL' && pairs.length===1 &&
    ['DFTD3','DFTD3(BJ)'].includes(model) && ['PBE','BLYP'].includes(functional?.toUpperCase());
  const mismatch=!supported || ref!==functional?.toUpperCase() ||
    extraRows(group,['POTENTIAL_TYPE','DISPERSION_FUNCTIONAL']) ||
    extraRows(pair,['TYPE','REFERENCE_FUNCTIONAL','PARAMETER_FILE_NAME']) || group.sections.length!==1 ||
    pair?.sections.length;
  return {
    dispersion:supported,dispersionModel:supported ? model : undefined,
    dispersionFile:supported ? keyword(pair,'PARAMETER_FILE_NAME')[0] || 'DISPERSION_PARAMETERS' : undefined,
    // NONE without a dormant pair is simply disabled.
    reviewDispersion:Boolean(mismatch && !(groups.length===1 && style==='NONE' && !group.sections.length))
  };
}


// Lift only the explicit, one-shot CUBE presets. An arbitrary FILENAME,
// EACH, HOMO_LIST, print level or spin-specific ADDED_MOS must stay in
// the original project instead of being silently narrowed to this form.
function generatorRealSpaceCubes(force,dft,scf,runType,unexpanded) {
  const prints=sections(dft,'PRINT');
  const collect=name=>prints.flatMap(print=>sections(print,name));
  const mo=collect('MO_CUBES'),elf=collect('ELF_CUBE');
  if (!mo.length && !elf.length) return {};
  const rows=(node,key)=>repeated(node,key);
  const bounded=(line,min,max,isInteger=true)=>{
    if (!Array.isArray(line) || line.length!==1) return undefined;
    const token=line[0];
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[ed][+-]?\d+)?$/i.test(token)) return undefined;
    const value=num(token);
    return Number.isFinite(value) && value>=min && value<=max && (!isInteger || Number.isSafeInteger(value)) ? value : undefined;
  };
  const scalar=(node,key,fallback,min,max,isInteger=true)=>{
    const lines=rows(node,key);
    if (!lines.length) return fallback;
    return lines.length===1 ? bounded(lines[0],min,max,isInteger) : undefined;
  };
  const sample=node=>{
    const lines=rows(node,'STRIDE');
    if (!lines.length) return [2,2,2];
    if (lines.length!==1 || ![1,3].includes(lines[0].length)) return null;
    const values=lines[0].map(token=>bounded([token],1,64));
    if (values.some(value=>value===undefined)) return null;
    return values.length===1 ? Array(3).fill(values[0]) : values;
  };
  const off=list=>list.length===1 && list[0].args.length===1 &&
    list[0].args[0].toUpperCase()==='OFF' && !list[0].rows.length && !list[0].sections.length;
  // Neither an explicit 1x1x1 Monkhorst mesh nor a general user k-point list
  // proves that CP2K used the legacy real Γ path. Do not reinterpret them.
  const explicitK=sections(dft,'KPOINTS');
  const k=explicitK[0];
  const plainGamma=!k || explicitK.length===1 && !k.args.length && !k.sections.length &&
    k.rows.length===1 && k.rows[0].length===2 && k.rows[0][0].toUpperCase()==='SCHEME' &&
    k.rows[0][1].toUpperCase()==='NONE';
  const method=keyword(force,'METHOD'),qsMethods=repeated(section(dft,'QS'),'METHOD');
  const supported=!unexpanded && prints.length===1 && plainGamma &&
    (!method.length || method.length===1 && ['QUICKSTEP','QS'].includes(method[0].toUpperCase())) &&
    (!qsMethods.length || qsMethods.length===1 && qsMethods[0].length===1 && qsMethods[0][0].toUpperCase()==='GPW') &&
    (!runType || ['ENERGY','ENERGY_FORCE'].includes(runType)) &&
    !sections(scf,'SMEAR').some(enabledSection);
  const isSimple=(list,allowed)=>supported && list.length===1 && list[0].args.length===1 &&
    list[0].args[0].toUpperCase()==='ON' && !list[0].sections.length && !extraRows(list[0],allowed);
  const model={};
  if (mo.length && !off(mo)) {
    const nHomo=scalar(mo[0],'NHOMO',1,0,200),nLumo=scalar(mo[0],'NLUMO',0,0,200);
    const added=scalar(scf,'ADDED_MOS','',0,10000);
    const strides=sample(mo[0]),write=rows(mo[0],'WRITE_CUBE');
    if (isSimple(mo,['NHOMO','NLUMO','WRITE_CUBE','STRIDE']) && !sections(scf,'OT').some(enabledSection) &&
        (!write.length || !write[0].length || write[0].length===1 && trueLogical.test(write[0][0])) &&
        strides && nHomo!=null && nLumo!=null && nHomo+nLumo>0 && added!==undefined &&
        (!(added>0) || added>=nLumo)) {
      model.mo={nHomo,nLumo,added,strides};
    } else model.reviewMo=true;
  }
  if (elf.length && !off(elf)) {
    const strides=sample(elf[0]),densityCutoff=scalar(elf[0],'DENSITY_CUTOFF',1e-10,0,1,false);
    if (isSimple(elf,['STRIDE','DENSITY_CUTOFF']) && strides && densityCutoff!==undefined) {
      model.elf={strides,densityCutoff};
    } else model.reviewElf=true;
  }
  return Object.keys(model).length ? {realSpaceCubes:model} : {};
}

function generatorOptimization(node,runType) {
  if (!node) return {};
  const type=keyword(node,'TYPE')[0]?.toUpperCase();
  const supported=runType==='CELL_OPT' ? !type || type==='DIRECT_CELL_OPT' : !type || type==='MINIMIZATION';
  const optimizer=keyword(node,'OPTIMIZER','MINIMIZER')[0]?.toUpperCase() || 'BFGS';
  const bfgs=sections(node,'BFGS'), lbfgs=sections(node,'LBFGS');
  return {
    bfgsTrustRadius:supported && optimizer==='BFGS' ? keyword(bfgs[0],'TRUST_RADIUS').join(' ') : '',
    lbfgsHistory:supported && optimizer==='LBFGS' ? keyword(lbfgs[0],'MAX_H_RANK').join(' ') : '',
    reviewOptimization:Boolean(!supported || bfgs.length>1 || lbfgs.length>1 ||
      bfgs.length && optimizer!=='BFGS' || lbfgs.length && optimizer!=='LBFGS' ||
      extraRows(bfgs[0],['TRUST_RADIUS']) || extraRows(lbfgs[0],['MAX_H_RANK']) ||
      bfgs[0]?.sections.length || lbfgs[0]?.sections.length)
  };
}

function generatorVibration(root,dft,runType,cell) {
  if (runType!=='VIBRATIONAL_ANALYSIS') return {};
  const blocks=sections(root,'VIBRATIONAL_ANALYSIS'), block=blocks[0];
  const moments=sections(section(dft,'PRINT'),'MOMENTS');
  const intensity=block?.rows.findLast(([name])=>name.toUpperCase()==='INTENSITIES');
  const token=intensity?.[1] ?? 'TRUE';
  const ir=Boolean(intensity && trueLogical.test(token));
  const moment=moments[0], periodic=keyword(moment,'PERIODIC')[0];
  // Project-side print levels, periodic dipoles, and arbitrary MOMENTS options
  // are not the isolated-molecule preset and must not be moved to a new path.
  const simple=moments.length===1 && trueLogical.test(moment.args[0] ?? '') &&
    falseLogical.test(periodic ?? '') && !extraRows(moment,['PERIODIC']) && !moment.sections.length;
  const molecular=cell && !cell.pbc?.some(Boolean);
  const generatedIr=Boolean(ir && simple && molecular);
  const review=blocks.length>1 || extraRows(block,['DX','INTENSITIES','FULLY_PERIODIC']) ||
    intensity && !trueLogical.test(token) && !falseLogical.test(token) ||
    ir && !generatedIr || !ir && moments.some(enabledSection);
  return {vibrationDx:keyword(block,'DX').join(' '),vibrationIr:generatedIr,reviewVibration:Boolean(review)};
}
function generatorTuning(dft,grid,scf,mixing,thermostat) {
  const qs=section(dft,'QS'),ot=section(scf,'OT'),outer=section(scf,'OUTER_SCF'),nose=section(thermostat,'NOSE');
  const scalar=(node,...keys)=>keyword(node,...keys).join(' ');
  const extra=(node,allowed)=>{
    if (!node) return false;
    const seen=new Set();
    for (const [name,...values] of node.rows) {
      const key=name.toUpperCase();
      if (!allowed.includes(key) || !values.length || seen.has(key)) return true;
      seen.add(key);
    }
    return node.sections.length>0;
  };
  const type=keyword(thermostat,'TYPE')[0]?.toUpperCase() || (nose ? 'NOSE' : undefined);
  const method=keyword(mixing,'METHOD')[0]?.toUpperCase();
  const tuning={
    ngrids:scalar(grid,'NGRIDS'),progressionFactor:scalar(grid,'PROGRESSION_FACTOR'),
    epsDefault:scalar(qs,'EPS_DEFAULT'),epsPgfOrb:scalar(qs,'EPS_PGF_ORB'),epsGvgRspace:scalar(qs,'EPS_GVG_RSPACE','EPS_GVG'),
    thermostatType:type,outerScf:enabledSection(outer)
  };
  if (enabledSection(ot)) Object.assign(tuning,{
    otMinimizer:scalar(ot,'MINIMIZER') || 'CG',otLineSearch:scalar(ot,'LINESEARCH','LINE_SEARCH'),
    otPreconditioner:scalar(ot,'PRECONDITIONER') || 'FULL_KINETIC',otEnergyGap:scalar(ot,'ENERGY_GAP')
  });
  if (enabledSection(mixing)) {
    tuning.mixingMethod=method || 'DIRECT_P_MIXING';
    if (method==='PULAY_MIXING') Object.assign(tuning,{
      pulayHistory:scalar(mixing,'NPULAY','NBUFFER','NBROYDEN','NMULTISECANT'),
      pulayAlpha:scalar(mixing,'PULAY_ALPHA'),pulayBeta:scalar(mixing,'PULAY_BETA')
    });
  }
  if (tuning.outerScf) Object.assign(tuning,{
    outerMaxScf:scalar(outer,'MAX_SCF') || '50',outerEpsScf:scalar(outer,'EPS_SCF') || '1e-5'
  });
  if (type==='NOSE') Object.assign(tuning,{
    noseLength:scalar(nose,'LENGTH'),noseMts:scalar(nose,'MTS','MULTIPLE_TIME_STEPS','MULT_T_STEPS'),
    noseTime:scalar(nose,'TIMECON')
  });
  tuning.review=Boolean(
    [[dft,'MGRID'],[dft,'QS'],[scf,'OT'],[scf,'MIXING'],[scf,'OUTER_SCF'],[thermostat,'NOSE']]
      .some(([parent,key])=>sections(parent,key).length>1) ||
    extra(grid,['CUTOFF','REL_CUTOFF','RELATIVE_CUTOFF','NGRIDS','PROGRESSION_FACTOR']) ||
    extra(qs,['METHOD','EPS_DEFAULT','EPS_PGF_ORB','EPS_GVG_RSPACE','EPS_GVG']) ||
    (scalar(qs,'METHOD') && scalar(qs,'METHOD').toUpperCase()!=='GPW') ||
    extra(outer,['EPS_SCF','MAX_SCF']) || extra(ot,['MINIMIZER','LINESEARCH','LINE_SEARCH','PRECONDITIONER','ENERGY_GAP']) ||
    extra(mixing,['METHOD','ALPHA','NBROYDEN','NBUFFER','NPULAY','NMULTISECANT',...(method==='PULAY_MIXING' ? ['PULAY_ALPHA','PULAY_BETA'] : [])]) ||
    (mixing && (!enabledSection(mixing) || enabledSection(ot))) ||
    extra(nose,['LENGTH','MTS','MULTIPLE_TIME_STEPS','MULT_T_STEPS','TIMECON']) || (nose && type!=='NOSE') ||
    thermostat?.rows.some(([key])=>key.toUpperCase()!=='TYPE') ||
    thermostat?.sections.some(node=>node.name!==type));
  return tuning;
}

export function readCp2kInput(text,{allowBare=false}={}) {
  const {root,warnings}=parseCp2kInputTree(text);
  const force=sections(root,'FORCE_EVAL');
  const systems=[...force.flatMap(node=>sections(node,'SUBSYS')),...sections(root,'SUBSYS')];
  if (systems.length>1) throw Error('输入含多个 SUBSYS，请打开其中明确的坐标文件或单独的 SUBSYS 片段。');
  const subsys=systems[0] || root;
  const cell=cellGeometry(section(subsys,'CELL'));
  const topology=section(subsys,'TOPOLOGY');
  const mol=keyword(topology,'MULTIPLE_UNIT_CELL');
  const copies=mol.length ? mol : keyword(section(subsys,'CELL'),'MULTIPLE_UNIT_CELL');
  const replicated=copies.some(n=>num(n)!==1);
  if (replicated) warnings.push('输入设置了 MULTIPLE_UNIT_CELL，需选择 CP2K 已展开的实际坐标才能映射固定编号。');
  const kindSettings=sections(subsys,'KIND').map(node=>({node,...cp2kKindLibraries(node)}));
  const kinds=new Map(kindSettings.map(kind=>[kind.node.args[0]?.toUpperCase(),kind.element]));
  const coord=section(subsys,'COORD');
  const atoms=coord ? atomRows(coord,kinds,cell) :
    allowBare && root.sections.length===0 && !warnings.length ? atomRows(root,kinds,cell,true) : [];
  const coordinate=keyword(topology,'COORD_FILE_NAME')[0];
  const format=(keyword(topology,'COORD_FILE_FORMAT')[0] || '').toUpperCase();
  const global=section(root,'GLOBAL'), motion=section(root,'MOTION'), md=section(motion,'MD');
  const dft=section(force[0],'DFT'), grid=section(dft,'MGRID'), scf=section(dft,'SCF');
  const smear=section(scf,'SMEAR'), mixing=section(scf,'MIXING'), thermostat=section(md,'THERMOSTAT'), barostat=section(md,'BAROSTAT');
  const xc=section(dft,'XC');
  const xcFunctional=section(xc,'XC_FUNCTIONAL'), pbe=section(xcFunctional,'PBE'), xwpbe=section(xcFunctional,'XWPBE');
  const hf=section(xc,'HF'), interaction=section(hf,'INTERACTION_POTENTIAL');
  const kernel=keyword(interaction,'POTENTIAL_TYPE')[0]?.toUpperCase();
  const scaleX=num(keyword(pbe,'SCALE_X')[0]);
  const exactFraction=num(keyword(hf,'FRACTION')[0])===.25;
  const knownHse=kernel==='SHORTRANGE' && scaleX===0 && num(keyword(interaction,'OMEGA')[0])===.11 &&
    num(keyword(xwpbe,'OMEGA')[0])===.11 && num(keyword(xwpbe,'SCALE_X')[0])===-.25 && num(keyword(xwpbe,'SCALE_X0')[0])===1 &&
    xcFunctional.sections.length===2;
  const longRange=section(xcFunctional,'PBE_HOLE_T_C_LR');
  const knownPbe0=scaleX===.75 && (kernel==='COULOMB' && xcFunctional.sections.length===1 ||
    kernel==='TRUNCATED' && xcFunctional.sections.length===2 && num(keyword(longRange,'SCALE_X')[0])===.25 &&
    keyword(longRange,'CUTOFF_RADIUS').join(' ')===keyword(interaction,'CUTOFF_RADIUS').join(' '));
  const hybrid=exactFraction && num(keyword(pbe,'SCALE_C')[0])===1 &&
    (knownHse ? 'HSE06' : knownPbe0 ? 'PBE0' : undefined);
  const basisFiles=repeated(dft,'BASIS_SET_FILE_NAME');
  const on=value=>/^(?:T|TRUE|YES|ON|1|\.TRUE\.)$/i.test(value ?? '');
  const runType=keyword(global,'RUN_TYPE')[0]?.toUpperCase();
  const optimization=['CELL_OPT','GEO_OPT'].includes(runType) ? section(motion,runType) : undefined;
  const cellOpt=runType==='CELL_OPT' ? optimization : undefined;
  const keepAngles=cellOpt?.rows.findLast(row=>row[0].toUpperCase()==='KEEP_ANGLES');
  const stepStart=num(keyword(md,'STEP_START_VAL')[0]), startTime=keyword(md,'TIME_START_VAL');
  const scale={'[fs]':1,'[ps]':1000,'[as]':.001};
  const timeStart=startTime[0]?.startsWith('[') ? num(startTime[1])*scale[startTime[0].toLowerCase()] : num(startTime[0]);
  const settings={runType:keyword(global,'RUN_TYPE')[0],ensemble:keyword(md,'ENSEMBLE')[0],
    stepStart:Number.isSafeInteger(stepStart) ? stepStart : undefined,timeStart:Number.isFinite(timeStart) ? timeStart : undefined,
    project:keyword(global,'PROJECT_NAME')[0] ?? keyword(global,'PROJECT')[0],
    cutoff:keyword(grid,'CUTOFF').join(' '),relativeCutoff:keyword(grid,'REL_CUTOFF','RELATIVE_CUTOFF').join(' '),
    epsScf:keyword(scf,'EPS_SCF').join(' '),kpoints:keyword(section(dft,'KPOINTS'),'SCHEME').join(' '),
    functional:hybrid || xcFunctional?.args.join(' '),customHybrid:Boolean(hf && !hybrid),print:keyword(global,'PRINT_LEVEL')[0],
    charge:keyword(dft,'CHARGE')[0],multiplicity:keyword(dft,'MULTIPLICITY')[0],
    basisFile:basisFiles[0]?.[0],auxBasisFile:basisFiles[1]?.[0],potentialFile:keyword(dft,'POTENTIAL_FILE_NAME')[0],
    admm:Boolean(section(dft,'AUXILIARY_DENSITY_MATRIX_METHOD')),hfxTable:keyword(interaction,'T_C_G_DATA')[0],
    hfxRadius:keyword(interaction,'CUTOFF_RADIUS').join(' '),hfxMemory:keyword(section(hf,'MEMORY'),'MAX_MEMORY')[0],
    hfxScreen:keyword(section(hf,'SCREENING'),'EPS_SCHWARZ')[0],
    tuning:generatorTuning(dft,grid,scf,mixing,thermostat),
    solver:enabledSection(section(scf,'OT')) ? 'ot' : 'diagonalization',
    maxScf:keyword(scf,'MAX_SCF')[0],steps:keyword(md,'STEPS')[0],
    timestep:keyword(md,'TIMESTEP').join(' '),temperature:keyword(md,'TEMPERATURE').join(' '),
    pressure:(runType==='CELL_OPT' ? keyword(cellOpt,'EXTERNAL_PRESSURE') : keyword(barostat,'PRESSURE')).join(' '),
    pressureTolerance:keyword(cellOpt,'PRESSURE_TOLERANCE').join(' '),cellConstraint:keyword(cellOpt,'CONSTRAINT')[0],
    keepAngles:keepAngles && on(keepAngles[1] ?? 'TRUE'),
    thermostatTime:keyword(section(thermostat,'CSVR'),'TIMECON').join(' '),
    barostatTime:keyword(barostat,'TIMECON').join(' '),thermostatType:keyword(thermostat,'TYPE')[0],
    thermostatState:Boolean(section(section(thermostat,'CSVR'),'THERMOSTAT_ENERGY')),
    barostatState:Boolean(section(barostat,'VELOCITY') || keyword(barostat,'VELOCITY').length),
    unrestricted:on(keyword(dft,'UKS')[0]),
    smearing:enabledSection(smear) && keyword(smear,'METHOD')[0]?.toUpperCase()==='FERMI_DIRAC',
    electronicTemperature:keyword(smear,'ELECTRONIC_TEMPERATURE').join(' '),
    addedMos:keyword(scf,'ADDED_MOS')[0],mixingAlpha:keyword(mixing,'ALPHA')[0],broydenHistory:keyword(mixing,'NBROYDEN','NBUFFER','NPULAY','NMULTISECANT')[0],
    ...generatorDispersion(xc,hybrid || xcFunctional?.args[0]),
    ...generatorOptimization(optimization,runType),
    ...generatorVibration(root,dft,runType,cell),
    ...generatorRealSpaceCubes(force[0],dft,scf,runType,warnings.length>0),
    optimizer:keyword(optimization,'OPTIMIZER','MINIMIZER')[0],iterations:keyword(optimization,'MAX_ITER')[0],
    maxDr:keyword(optimization,'MAX_DR').join(' '),rmsDr:keyword(optimization,'RMS_DR').join(' '),
    maxForce:keyword(optimization,'MAX_FORCE').join(' '),rmsForce:keyword(optimization,'RMS_FORCE').join(' '),
    outputs:generatorOutputs(motion,force[0],dft),
    kinds:kindSettings.map(({node,elementName,bases,potentialName,potentialFile})=>{
      const plusU=section(node,'DFT_PLUS_U');
      const basis=bases.findLast(row=>['ORB','ORBITAL'].includes(row.type))?.name;
      const auxBasis=bases.findLast(row=>row.type==='AUX_FIT')?.name;
      return [node.args[0],elementName,basis ? [basis] : [],potentialName ? [potentialName] : [],
        {auxBasis,potentialFile,magnetization:keyword(node,'MAGNETIZATION')[0],orbital:keyword(plusU,'L')[0],u:keyword(plusU,'U_MINUS_J').join(' ')}];
    })};
  const dynamicCell=/CELL_OPT/i.test(settings.runType ?? '') || /NPT|NPH/i.test(settings.ensemble ?? '');
  const velocities=section(subsys,'VELOCITY');
  const velocityRows=velocities?.rows.filter(row=>row[0].toUpperCase()!=='UNIT') ?? [];
  const hasVelocities=Boolean(atoms.length && velocityRows.length===atoms.length &&
    velocityRows.every(row=>row.length===3 && row.every(value=>Number.isFinite(num(value)))));
  return {atoms,cell,coordinate,format,fixed:fixedRules(root,warnings),settings,warnings,replicated,dynamicCell,hasVelocities};
}

export function cp2kOutputSchedule(text) {
  const {root}=parseCp2kInputTree(text);
  const motion=section(root,'MOTION'), md=section(motion,'MD'), printing=section(motion,'PRINT');
  const forced=section(section(root,'FORCE_EVAL'),'PRINT');
  const stride=block=>{
    const each=section(block,'EACH');
    return ['MD','GEO_OPT','CELL_OPT','QS_SCF'].flatMap(kind=>{
      const item=keyword(each,kind)[0];
      return /^\d+$/.test(item ?? '') ? [{kind,steps:+item}] : [];
    });
  };
  return [
    ['轨迹',section(printing,'TRAJECTORY')],['速度轨迹',section(printing,'VELOCITIES')],['晶胞',section(printing,'CELL')],
    ['力轨迹',section(printing,'FORCES')],['应力轨迹',section(printing,'STRESS')],
    ['热力学',section(section(md,'PRINT'),'ENERGY')],['结构重启',section(printing,'RESTART')],['历史重启快照',section(printing,'RESTART_HISTORY')],
    ['主日志原子力',section(forced,'FORCES')]
  ].filter(([,block])=>block).map(([name,block])=>({name,level:block.args[0] || undefined,
    ...(keyword(block,'FORMAT')[0] && {format:keyword(block,'FORMAT')[0]}),
    ...(keyword(block,'UNIT')[0] && {unit:keyword(block,'UNIT')[0]}),
    filename:keyword(block,'FILENAME')[0],last:keyword(block,'ADD_LAST')[0],each:stride(block)}));
}

export async function expandCp2kInput(path,read,{maxDepth=12,maxChars=8_000_000,onFile,onLine}={}) {
  const variables=new Map(), active=new Set(), parts=[], base=path.slice(0,path.lastIndexOf('/')+1);
  let length=0;
  const replace=value=>value.replace(/\$\{(\w+)\}|\$(\w+)/g,(all,one,two)=>variables.get(one ?? two) ?? all);
  async function expand(file,depth) {
    if (active.has(file) || depth>maxDepth) throw Error('CP2K 输入的 @INCLUDE 循环或层级过深。');
    const content=await read(file);
    length+=content.length;if (length>maxChars) throw Error('CP2K 输入和包含文件超过读取上限。');
    onFile?.(file,content);
    active.add(file);
    for (const {index,raw,value:line} of logicalLines(content)) {
      const directive=/^@(SET|INCLUDE)\s+(.+)$/i.exec(line);
      if (directive?.[1].toUpperCase()==='SET') {
        const [name,...fields]=words(directive[2]);
        if (name) variables.set(name,replace(fields.join(' ')));
      } else if (directive?.[1].toUpperCase()==='INCLUDE') {
        const [child]=words(replace(directive[2]));
        if (!child || child.startsWith('/') || child.includes('\\') || child.split('/').some(part=>part==='..' || !part) || child.includes('$'))
          throw Error('无法从当前目录读取 @INCLUDE '+(child ?? '')+'。请打开包含完整坐标的输入或重启文件。');
        await expand(base+child.replace(/^\.\//,''),depth+1);
      } else if (line.startsWith('@')) {
        throw Error('该输入含 '+words(line)[0]+'。请打开已展开的输入或重启文件。');
      } else {
        const expanded=replace(line);
        if (/\$\{[^}]+\}|\$\w+/.test(expanded)) throw Error('CP2K 输入存在未定义变量。');
        parts.push(expanded);
        onLine?.({file,index,raw,expanded});
      }
    }
    active.delete(file);
  }
  await expand(path,0);
  return parts.join('\n');
}

export function cp2kInitialSource(model) {
  if (!model.atoms?.length) throw Error('该 CP2K 输入没有内嵌坐标。');
  const raw={atoms:model.atoms,units:'angstrom',origin:[0,0,0],pbc:[false,false,false]};
  const reference={model,expected:model.atoms.map(atom=>atom.element),initial:true};
  return {count:1,format:'cp2k-input',units:'angstrom',warnings:[],explicitIds:true,constraintBasis:'lattice',cp2kSettings:model.settings,getFrame:index=>{
    if (index!==0) throw RangeError('该输入只包含一帧结构。');
    return decorateCp2kFrame(raw,reference);
  }};
}
function cp2kTime(frame) {
  if (Number.isFinite(frame.time)) return frame.time;
  const match=/^\s*i\s*=\s*\d+\s*,\s*time\s*=\s*([^,]+)/i.exec(frame.title ?? '');
  return num(match?.[1].trim());
}
export function prepareCp2kReference(reference) {
  const cells=new Map();
  for (const row of reference.cells ?? []) cells.set(row.step,cells.has(row.step) ? null : row);
  return {...reference,lookupCell:step=>cells.get(step)};
}
export function decorateCp2kFrame(frame,reference) {
  const {model,expected,initial,trustOrder}=reference;
  const current=reference.lookupCell?.(frame.step);
  const time=cp2kTime(frame);
  const matchedCell=current?.cellVectors && Number.isFinite(time) && Math.abs(time-current.time)<=.000501;
  const atomOrder=expected?.length===frame.atoms.length && frame.atoms.every((atom,i)=>atom.element===expected[i] && atom.element!=='X');
  const warnings=[...new Set([...(frame.warnings ?? []),...model.warnings])];
  let cell=frame.cell ?? null;
  if (matchedCell) cell=current.cellVectors;
  else if (!cell && (!model.dynamicCell || initial)) cell=model.cell?.cell ?? null;
  if (!cell && model.dynamicCell && !initial) warnings.push('当前步未匹配到变晶胞记录。');
  if (!cell && model.cell?.file) warnings.push('输入引用外部晶胞文件 CELL_FILE_NAME '+model.cell.file+'，当前结构尚未载入该晶胞。');
  const pbc=cell && model.cell ? model.cell.pbc : frame.pbc;
  let atoms=frame.atoms;
  if (model.fixed.length) {
    if (!cell || (expected ? !atomOrder : !trustOrder) || model.replicated) {
      warnings.push('CP2K 固定编号需要晶胞和已匹配的原子顺序。当前帧未应用固定标记。');
    } else if (model.fixed.some(rule=>rule.ranges.some(([,last])=>last>atoms.length))) {
      warnings.push('CP2K 固定编号超出当前坐标的原子数。当前帧未应用固定标记。');
    } else {
      const masks=Array.from({length:atoms.length},()=>[true,true,true]);
      for (const {mode,ranges} of model.fixed) for (const [first,last] of ranges)
        for (let i=first-1;i<last;i++) for (const [axis,key] of ['X','Y','Z'].entries()) if (mode.includes(key)) masks[i][axis]=false;
      atoms=atoms.map((atom,i)=>({...atom,movable:masks[i]}));
    }
  }
  return {...frame,atoms,cell,pbc,pbcKnown:cell && model.cell ? [true,true,true] : frame.pbcKnown,
    units:frame.units || 'angstrom',warnings};
}

export function useCp2kXyzCell(frame,{matchedCell,initialCell}={}) {
  const vectors=matchedCell ?? (!frame.cell && initialCell?.vectors);
  if (!vectors) return frame;
  try {coordinateTransform(vectors);} catch (_) {return frame;}
  if (!matchedCell && initialCell.referenceOnly) return {...frame,referenceCell:vectors,
    warnings:[...(frame.warnings ?? []),'初始晶胞仅作显示参考。此帧缺少已确认的实际晶胞。']};
  const pbcKnown=frame.cell ? frame.pbcKnown : [false,false,false];
  return {...frame,cell:vectors,referenceCell:undefined,pbcKnown,warnings:matchedCell ? frame.warnings :
    [...(frame.warnings ?? []),'当前 XYZ 使用关联计算的初始晶胞。']};
}

// COORD always uses kind names, even without a separate -kind.inc. A main
// input can define only one element for a given case-insensitive name.
// Keep the existing stricter spelling check when we write the KIND blocks.
export function registerCp2kCoordKind(kinds,atom,symbol,includeKinds,index) {
  const label=atom.label && /^[A-Za-z][\w+-]*$/.test(atom.label) ? atom.label : symbol;
  const key=label.toUpperCase(),first=kinds.get(key);
  if (!first) kinds.set(key,{label,symbol,index});
  else if (first.symbol!==symbol || (includeKinds && first.label!==label)) return {label,conflict:first};
  return {label};
}

export function exportCp2kPair(frame,{precision,constraintBasis,includeCell=true,includeFixed=true,includeKinds=false,scaled=false}={}) {
  if (!frame?.atoms?.length || frame.units && frame.units!=='angstrom') throw Error('CP2K 导出需要长度单位明确的结构。');
  requireCp2kOccupancy(frame);
  const n=decimalFormatter(precision);
  let transform;
  if (scaled) {
    try {transform=coordinateTransform(frame.cell,frame.origin);}
    catch {throw Error('分数坐标导出需要有效的晶胞。');}
  }
  const masks=new Map();
  let constrained=0;
  const aligned=frame.cell?.every((v,i)=>v.every((value,j)=>i===j || Math.abs(value)<1e-9));
  for (const [i,atom] of frame.atoms.entries()) if (atom.movable?.some(value=>value===false)) {
    constrained++;
    if (!includeFixed) continue;
    const axes=['X','Y','Z'].filter((_,k)=>atom.movable[k]===false).join('');
    if (axes.length<3 && constraintBasis!=='lattice' && !aligned)
      throw Error('部分笛卡尔固定轴与 CP2K 分数坐标不等价。请使用晶格轴约束，或导出原约束格式。');
    if (!frame.cell) throw Error('导出 CP2K 固定原子需要晶胞。');
    if (!masks.has(axes)) masks.set(axes,[]);
    masks.get(axes).push(i+1);
  }
  const structure=['! Include inside &SUBSYS'];
  if (frame.cell && includeCell) {
    const known=frame.pbcKnown;
    if (known?.some(value=>value!==true)) throw Error('请先确认三个方向的周期边界。');
    const periodic=['X','Y','Z'].filter((_,i)=>frame.pbc?.[i]).join('') || 'NONE';
    structure.push('&CELL',...frame.cell.map((v,i)=>'  '+'ABC'[i]+' [angstrom] '+v.map(n).join(' ')),
      '  PERIODIC '+periodic,'&END CELL');
  }
  structure.push('&COORD',scaled ? '  SCALED TRUE' : '  UNIT ANGSTROM');
  const kinds=new Map();
  for (const atom of frame.atoms) {
    const symbol=element(atom.element);
    if (!symbol) throw Error('请先补齐未识别的原子元素。');
    const {label,conflict}=registerCp2kCoordKind(kinds,atom,symbol,includeKinds);
    if (conflict) throw Error('CP2K KIND 标签存在冲突，请先统一标签与元素。');
    const position=transform ? transform.toFractional(atom.position) : atom.position;
    structure.push('  '+label+' '+position.map(n).join(' '));
  }
  structure.push('&END COORD','');
  const fixed=['! Include inside &MOTION / &CONSTRAINT'];
  for (const [axis,ids] of masks) {
    fixed.push('&FIXED_ATOMS','  COMPONENTS_TO_FIX '+axis);
    for (let i=0;i<ids.length;i+=16) fixed.push('  LIST '+ids.slice(i,i+16).join(' '));
    fixed.push('&END FIXED_ATOMS');
  }
  fixed.push('');
  const warnings=[];
  if (!frame.cell) warnings.push('当前结构没有晶胞，导出的片段需要与算例的 &CELL 一同使用。');
  if (scaled && !includeCell) warnings.push('使用分数坐标时，主输入中的 &CELL 必须与工作台晶胞一致。');
  if (scaled && frame.origin?.some(value=>value!==0)) warnings.push('分数坐标使用工作台晶胞原点；CP2K 读入后以零为晶胞原点。');
  if (!includeFixed && constrained) warnings.push('已关闭固定原子片段，导出文件省略 '+constrained+' 个原子的固定约束。');
  if (frame.atoms.some(atom=>atom.force || atom.moment!==undefined)) warnings.push('逐原子力和磁矩可从计算分析单独导出。');
  const files=[{suffix:'.inc',text:structure.join('\n')}];
  const review=[['.inc',includeCell && frame.cell ? '坐标和晶胞，放入 &SUBSYS' : '仅坐标，放入 &SUBSYS'],
    ['坐标表示',scaled ? '分数坐标 (SCALED TRUE)' : '笛卡尔坐标 (Å)']];
  if (includeFixed) {
    files.push({suffix:'-fixed.inp',text:fixed.join('\n')});
    review.push(['-fixed.inp',constrained ? '放入 &MOTION / &CONSTRAINT；固定原子数：'+constrained : '当前结构无固定原子']);
  }
  if (includeKinds) {
    const lines=['! Merge into &SUBSYS; supply method-specific parameters.'];
    for (const {label,symbol} of kinds.values()) lines.push('&KIND '+label,'  ELEMENT '+symbol,'&END KIND');
    files.push({suffix:'-kind.inc',text:lines.join('\n')+'\n'});
    review.push(['-kind.inc','原子种类与元素映射，合并到 &SUBSYS 的 KIND；基组和赝势按算例补齐。']);
  }
  return {files,review,warnings};
}
